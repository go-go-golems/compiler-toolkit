// spec/main.ts — `npm run spec`: the whole spec suite on the IR interpreter, with pass/fail counts per script.
//
//   npm run spec                      v1 and v2
//   npm run spec -- v1                one suite
//   npm run spec -- v2 table_copy     some scripts of a suite
//   npm run spec -- -v …              print each failure; --notes prints message mismatches and skipped commands
//   npm run spec -- --legalize bounds  run every module after a legalization (mid's legalize.ts)
//   npm run spec -- --roundtrip …     run every valid module after Wasm → mid → Wasm (the structurizer, ctk-backend/wasm),
//                                     on any engine (the interpreter, --native, --a64, --rv32, --rv32-emu)
//   npm run spec -- --native …        compile every module to x86-64 and run the scripts natively (out/native/);
//                                     --checked with explicit bounds checks, --jobs N links at a time (default 4),
//                                     --no-opt without the IR optimizations (also for the RV32 engines); every compile
//                                     runs tk.std.verifySSA (--no-verify skips it)
//   npm run spec -- --a64 …           the same as --native with the AArch64 backend (on an AArch64 machine; --native
//                                     alone uses the machine's own target, --x64 forces x86-64)
//   npm run spec -- --rv32-emu …      compile every module to RV32 and run the scripts on packages/rv32's emulator
//   npm run spec -- --rv32-board …    compile every module to RV32 and run the scripts on the ESP32-P4 over its serial
//                                     console (apps/wasm/p4: the p4wasm firmware's runtime; take the board lease first)
//   npm run spec -- --work DIR …      native builds in DIR (default apps/wasm/out/native): a run of its own, beside
//                                     the tests and other runs that build there
//   npm run spec -- --list-items …    print the items (`v1/address`: suite and script, those the words select), run nothing
//
// For tools/gate (and gated), the job contract of src/items.ts: GATED_ITEMS (a file of items) runs only those scripts;
// GATED_RESULTS gets one line per script, keyed by its suite (`v1`, `v2`), with its assertions' counts: passed, failed,
// and skipped (text-format modules and what the engine does not support).

import { FEATURES, listScripts, outOfScope, runScript } from './runner.ts';
import type { ScriptResult, SpecSuite } from './runner.ts';
import { runScriptNative } from './native.ts';
import { buildHost, hostTarget } from '../native/build.ts';
import { Items, printItems } from '../items.ts';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rv32Engine } from '../rv32/engine.ts';
import { runScriptRv32Emu } from './rv32emu.ts';
import { openBoard, runScriptRv32Board } from './rv32board.ts';

const argv = process.argv.slice(2);
const verbose = argv.includes('-v');
const notes = argv.includes('--notes');
const legalize: string[] = [];
for (let i = argv.indexOf('--legalize'); i >= 0; i = argv.indexOf('--legalize', i + 1)) legalize.push(...argv[i + 1].split(','));
const target = argv.includes('--a64') ? 'a64' : argv.includes('--x64') ? 'x64' : hostTarget();
const native = argv.includes('--native') || argv.includes('--a64') || argv.includes('--x64');
const checked = argv.includes('--checked');
const verify = !argv.includes('--no-verify');
const roundtrip = argv.includes('--roundtrip');
const opt = !argv.includes('--no-opt');
const rv32emu = argv.includes('--rv32-emu');
const rv32board = argv.includes('--rv32-board');
const port = rv32board ? openBoard() : null;
const jobs = argv.includes('--jobs') ? Number(argv[argv.indexOf('--jobs') + 1]) : 4;
const valued = (f: string) => (argv.includes(f) ? resolve(argv[argv.indexOf(f) + 1]) : null);
const words = argv.filter((a, i) => !a.startsWith('-') && !['--legalize', '--jobs', '--work', '--dir'].includes(argv[i - 1]));
const work = valued('--work') ?? join(dirname(fileURLToPath(import.meta.url)), '../../out/native');
/** where a build's shared objects go: x86-64's as before, AArch64's beside them */
const buildDir = (checked: boolean) => join(work, `${target === 'a64' ? 'a64-' : ''}${roundtrip ? 'rt-' : ''}${checked ? 'checked' : 'plain'}`);
const isSuite = (w: string): w is SpecSuite => Object.hasOwn(FEATURES, w);
const suites = words.filter(isSuite);
const only = words.filter(w => !isSuite(w));
const dir = valued('--dir') ?? undefined;
if (!suites.length) suites.push('v1', 'v2');
/** a suite's scripts the words select, outside the scope or not */
const selected = (suite: SpecSuite) => listScripts(suite, dir).filter(s => !only.length || only.includes(s));
if (argv.includes('--list-items')) {
  printItems(suites.flatMap(suite => selected(suite).filter(s => !outOfScope(suite, s)).map(s => `${suite}/${s}`)));
  process.exit(0);
}
const items = Items.fromEnv();
items.unknown(
  suites.flatMap(suite => selected(suite).map(s => `${suite}/${s}`)),
  i => i.split('/')[0]!,
);
const host = native ? buildHost(work) : '';
const engine = argv.includes('--rv32') ? rv32Engine({ opt }) : {}; // --rv32: through RV32 legalization (RV32_STAGE=i64 … stops early)

let failedAny = false;
for (const suite of suites) {
  if (suite === 'eh' && (rv32emu || rv32board || argv.includes('--rv32') || roundtrip))
    throw new Error('the eh suite requires the interpreter or the native backend');
  const scripts = selected(suite).filter(s => items.wants(`${suite}/${s}`));
  const total = { passed: 0, failed: 0, skipped: 0, unsupported: 0, mismatches: 0 };
  const unsupported: string[] = [];
  const outside: string[] = [];
  const failing: string[] = [];
  console.log(`== ${suite}${native ? ` (native ${target}${checked ? ', checked' : ''})` : rv32emu ? ' (rv32 emulator)' : rv32board ? ' (rv32 on the ESP32-P4)' : ''}${roundtrip ? ' (round trip through mid)' : ''}`);
  console.log(
    `${'script'.padEnd(34)} ${'passed'.padStart(7)} ${'failed'.padStart(7)} ${'skipped'.padStart(7)} ${'unsup'.padStart(7)} ${'msg≠'.padStart(5)} ${'ms'.padStart(7)}`,
  );
  for (const name of scripts) {
    const why = outOfScope(suite, name);
    if (why) {
      outside.push(name);
      continue;
    }
    const t0 = performance.now();
    let r: ScriptResult;
    let crashed = false;
    try {
      r = native
        ? await runScriptNative(name, { suite, dir, verbose, checked, work: buildDir(checked), libDir: work, host, jobs, verify, opt, target, roundtrip })
        : rv32emu
          ? runScriptRv32Emu(name, { suite: suite as 'v1' | 'v2', verbose, opt, roundtrip })
          : port
            ? runScriptRv32Board(name, { suite: suite as 'v1' | 'v2', verbose, port, opt })
            : runScript(name, { suite, dir, verbose, legalize, roundtrip, ...engine });
    } catch (e) {
      r = { name, passed: 0, failed: 1, skipped: 0, unsupported: 0, mismatches: 0, failures: [`${name}: ${(e as Error).stack}`], notes: [] };
      crashed = true;
    }
    const ms = Math.round(performance.now() - t0);
    items.record({
      item: `${suite}/${name}`,
      key: suite,
      outcome: crashed ? 'error' : r.failed ? 'fail' : 'pass',
      ms,
      passed: r.passed,
      failed: r.failed,
      skipped: r.skipped + r.unsupported,
      ...(r.failed ? { error: crashed ? r.failures[0]! : r.failures.slice(0, 5).map(f => f.split('\n')[0]).join('\n') } : {}),
    });
    console.log(
      `${name.padEnd(34)} ${String(r.passed).padStart(7)} ${String(r.failed).padStart(7)} ${String(r.skipped).padStart(7)} ${String(r.unsupported).padStart(7)} ${String(r.mismatches).padStart(5)} ${String(ms).padStart(7)}`,
    );
    if (!verbose) for (const f of r.failures.slice(0, 5)) console.log(`    ${f.split('\n')[0]}`);
    if (!verbose && r.failures.length > 5) console.log(`    … ${r.failures.length - 5} more`);
    if (notes) for (const n of r.notes) console.log(`    note: ${n}`);
    total.passed += r.passed;
    total.failed += r.failed;
    total.skipped += r.skipped;
    total.unsupported += r.unsupported;
    if (r.unsupported) unsupported.push(name);
    total.mismatches += r.mismatches;
    if (r.failed) failing.push(name);
  }
  console.log(
    `${suite}: ${total.passed} passed, ${total.failed} failed, ${total.skipped} skipped (text-format modules and unsupported values), ${total.mismatches} refused with another message`,
  );
  if (total.unsupported)
    console.log(`${suite}: ${total.unsupported} unsupported by this engine (modules it refuses and the commands on them), in ${unsupported.length} scripts`);
  console.log(`${suite}: scripts failing: ${failing.length ? failing.join(' ') : 'none'}`);
  if (outside.length) console.log(`${suite}: scripts out of scope (${outside.length}): ${outside.join(' ')}`);
  if (total.failed) failedAny = true;
}
port?.close();
process.exitCode = failedAny ? 1 : 0;
