// cli.ts — `npm run js -- <command> <program.js | program.listing> [function]`: look at each stage of a program.
//
//   bytecode <program.js> [function]   the program's functions as imported from node's listing (all, or one)
//   ir       <program.js> [function]   ign of every translated function, or of one
//   run      <program.js>              interpret the program with the host's values; --check compares with node;
//                                      --compiled runs compiled code first (--engine wasm|native|mid, default wasm);
//                                      --stats counts the calls; --whole compiles the whole program (CTK-JS-003: every
//                                      function, the runtime, the image) and runs it as a WASI command on --engine
//                                      mid|wasm|native (default wasm), with no interpreter; --stats then lists the
//                                      functions compiled and refused (and why). --gc-interval N collects at every
//                                      N-th allocation, --verify-heap checks the heap around each collection (CTK-JS-005)
//   tjs      <program.js> [function]   the integer functions in tjs, after check elimination (--raw: before it);
//                                      --stats: the checks of each function before and after; --generic: the generic
//                                      versions (the speculate-nothing policy) instead
//   mid      <program.js> [function]   the program's module in mid: the function's versions (f, f#int32, f#entry), or
//                                      every function, builtins included; -O runs mid's optimizer first; --raw lowers
//                                      tjs without check elimination; --whole: the whole program's module instead
//                                      (f#call, f#direct), as compileWhole makes it (also for tjs and asm)
//   wasm     <program.js> -o out.wasm  the program's module as WebAssembly
//   trace    <program.js> <mid function> <mid op>   where the first value of that kind in the function came from
//   asm      <program.js> <mid function>   the function's assembler text for this machine (x86-64 or AArch64)
//   call     <program.js> <function> [values…]   call one function on every engine: the ign interpreter, then its
//                                      compiled code on mid's interpreter, WebAssembly and native code (--no-native
//                                      skips it); values are JSON (1.5, true, null) or undefined
//   coverage <program.js>              which functions each policy compiles, and why the others are refused
//   stages   <program.js> [function…] -o FILE   every function after each step of the whole-program compiler (ign,
//                                      tjs, mid and each of mid's passes), keyed by its bytecode instructions, as JSON
//                                      for trace-repl (`ctk-stages/1`, src/stages.ts); without -o, to stdout
//   rtq check|mid [FILE.rtq…]           the runtime language: check its sources, print a builtin's mid (src/rtq/cli.ts)
//   profile <program.js> [-o P.json]   a training run (CTK-JS-014): the program on the ign interpreter with a recorder;
//                                      prints the profile as text, writes it as ctk-js-profile/1 with -o
//   profile show P.json …              profiles as text; `profile merge A.json B.json … -o C.json` merges runs
//   --native-costs                  stages: profile native x64 direct calls under Callgrind and check stdout
//   --profile P.json                   (run --whole, tjs/mid/asm --whole, stages) compile with a profile: the values it
//                                      narrows are speculated, with guards and a generic region (CTK-JS-012 §5.9;
//                                      $CTK_JS_PROFILE when --profile is not given);
//                                      run's --stats says how it matched; --bail all|SEED makes every guard, or about
//                                      one in three, fail (a test of the bailouts); --count-bailouts counts each
//                                      guard's failures (S7) and prints them, with -o Q.json the profile and them merged,
//                                      which the next compile reads: a site that bailed out is not speculated
//   profile wrong P.json smi|heapnumber|seed:N|maps:N -o Q.json   a deliberately wrong profile (adversarialProfile; maps:N wrongMaps)

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { tk } from '@go-go-golems/compiler-toolkit';
import { mid } from '@go-go-golems/ctk-mid';
import { compileMid } from '@go-go-golems/ctk-backend';
import { emitModule, encode } from '@go-go-golems/ctk-backend/wasm';
import { hostTarget } from '@go-go-golems/ctk-run/native';
import { capture } from './capture.ts';
import { printInstr, jumpTarget } from './decode.ts';
import { checkElimination } from './checks.ts';
import { lowerProgram } from './lower.ts';
import { speculate, speculateGeneric } from './speculate.ts';
import { ARITH, checksOf } from './tjs.ts';
import { NO_NATIVE } from '@go-go-golems/ctk-run/instance';
import { importProgram } from './import-program.ts';
import type { Program } from './program.ts';
import { compileSource } from './front/generate.ts';
import { DECLINE, HostRuntime } from './runtime.ts';
import { compileProgram } from './tier.ts';
import type { EngineName, Tier } from './tier.ts';
import { bailoutCounts } from './whole/guards.ts';
import { compileWhole } from './whole/link.ts';
import { runWhole } from './engines.ts';
import type { WholeEngine } from './engines.ts';
import { rtqMain } from './rtq/cli.ts';
import { recordStages } from './stages.ts';
import { translate } from './translate.ts';
import { adversarialProfile, wrongMaps } from './profile-faults.ts';
import { withBailouts, describeMatch, describeProfile, mergeProfiles, readProfile, writeProfile } from './profile.ts';
import { recordProfile } from './profile-recorder.ts';
import type { Kind } from './profile.ts';

if (process.argv[2] === 'rtq') process.exit(rtqMain(process.argv.slice(3)));
if (process.argv[2] === 'profile' && process.argv[3] === 'wrong') {
  // profile wrong P.json smi|heapnumber|seed:N -o Q.json: a deliberately wrong profile (adversarialProfile)
  const [file, how] = process.argv.slice(4);
  const args = process.argv.slice(6);
  const read = readProfile(readFileSync(file, 'utf8'));
  const p = how.startsWith('maps:') ? wrongMaps(read, Number(how.slice(5))) : adversarialProfile(read, how.startsWith('seed:') ? { seed: Number(how.slice(5)) } : (how.split(',') as Kind[]));
  if (args.includes('-o')) writeFileSync(args[args.indexOf('-o') + 1], writeProfile(p));
  else console.log(describeProfile(p));
  process.exit(0);
}
if (process.argv[2] === 'profile' && (process.argv[3] === 'show' || process.argv[3] === 'merge')) {
  const args = process.argv.slice(4);
  const out = args.includes('-o') ? args[args.indexOf('-o') + 1] : undefined;
  const ps = args.filter((a, i) => a !== '-o' && args[i - 1] !== '-o').map(f => readProfile(readFileSync(f, 'utf8')));
  if (process.argv[3] === 'show') for (const p of ps) console.log(describeProfile(p));
  else {
    const m = mergeProfiles(...ps);
    if (out) writeFileSync(out, writeProfile(m));
    else console.log(describeProfile(m));
  }
  process.exit(0);
}

const [cmd, file, ...rest] = process.argv.slice(2);
const flag = (name: string): boolean => rest.includes(name);
const value = (name: string): string | undefined => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : undefined);
const positional = rest.filter((a, i) => (!a.startsWith('-') || /^-\d+$/.test(a)) && rest[i - 1] !== '-o' && rest[i - 1] !== '--profile' && rest[i - 1] !== '--bail');
if (!cmd || !file) {
  console.error('usage: js bytecode|ir|run|tjs|mid|asm|call|trace|wasm|stages <program.js> …, or js rtq check|mid …  (see src/cli.ts)');
  process.exit(2);
}

// where the program's bytecode comes from (CTK-JS-019 design-doc/01, D9): a .js file through our own front end (no node
// needed), or with --v8 captured under node and imported from V8's listing; a .listing file (what `npm run corpus`
// keeps beside a corpus program) is imported as it is, on any node. `stages` keeps V8's by default: its function keys
// join with V8's own records by the digest of V8's bytecode (docs/trace-repl.md); `stages --ours` records ours.
const listed = file.endsWith('.listing');
const v8 = listed || flag('--v8') || (cmd === 'stages' && !flag('--ours'));
const sourceFile = listed ? file.replace(/\.listing$/, '.js') : file;
const cap = listed ? { listing: readFileSync(file, 'utf8'), stdout: existsSync(file.replace(/\.listing$/, '.stdout')) ? readFileSync(file.replace(/\.listing$/, '.stdout'), 'utf8') : '' } : v8 ? capture(file) : null;
/** what node printed for the program: from its capture, else the .stdout beside it, else a capture now (which needs node) */
let nodeOut: string | undefined = cap?.stdout;
const expected = (): string => {
  if (nodeOut !== undefined) return nodeOut;
  const beside = file.replace(/\.js$/, '.stdout');
  return (nodeOut = existsSync(beside) ? readFileSync(beside, 'utf8') : capture(file).stdout);
};
let program: Program;
if (cap) {
  // the program's text, for the constants the listing does not give exactly (source.ts): the program itself, or the
  // one beside its listing
  program = importProgram(cap.listing, existsSync(sourceFile) ? readFileSync(sourceFile, 'utf8') : undefined);
} else {
  const compiled = compileSource(readFileSync(file, 'utf8'));
  for (const r of compiled.refused) console.error(`not compiled: ${r.fn}: ${r.error.message}`);
  program = compiled.program;
}

if (cmd === 'bytecode') {
  for (const f of program.functions.values()) {
    if (positional[0] && f.id !== positional[0]) continue;
    console.log(`${f.id}: ${f.parameterCount} parameters (the receiver included), ${f.registerCount} registers, ${f.instrs.length} instructions`);
    for (const i of f.instrs) {
      const t = jumpTarget(i);
      console.log(`  ${String(i.offset).padStart(4)}  ${printInstr(i)}${t === null ? '' : `  -> ${t}`}`);
    }
    f.constants.forEach((c, k) => console.log(`  constant ${k}: ${c.kind === 'inexact' ? `${c.text} (not exact: ${c.what})` : JSON.stringify(c)}`));
  }
} else {
  const { module, skipped } = translate(program);
  for (const s of skipped) console.error(`not translated: ${s.error.message}`);
  module.apply(tk.std.verifySSA);
  /** the collector's options (CTK-JS-005): a collection at every N-th allocation, the heap verifier around each */
  /** --profile P.json: the profile to compile with (CTK-JS-014) */
  const profileOpt = () => {
    // $CTK_JS_PROFILE: the profile when --profile is not given (trace-repl's ctk captures run `stages` without flags)
    const file = value('--profile') ?? process.env['CTK_JS_PROFILE'];
    const bail = value('--bail');
    return {
      ...(file ? { profile: readProfile(readFileSync(file, 'utf8')) } : {}),
      ...(bail ? { bailouts: bail === 'all' ? ('all' as const) : { seed: Number(bail) } } : {}),
      // --no-ics: property access through the generic builtins alone (CTK-JS-007's caches off, for comparisons)
      ...(flag('--no-ics') ? { ics: false } : {}),
    };
  };
  const gcOptions = () => ({ interval: Number(value('--gc-interval') ?? 0), verify: flag('--verify-heap') || undefined });
  if (cmd === 'ir') {
    for (const f of module.fns) if (!positional[0] || f.name === positional[0]) f.print();
  } else if (cmd === 'profile') {
    const p = recordProfile(module, { write: text => process.stdout.write(text), label: file });
    console.error(describeProfile(p));
    if (value('-o')) writeFileSync(value('-o')!, writeProfile(p));
  } else if (cmd === 'stages') {
    const source = existsSync(sourceFile) ? { file: basename(sourceFile), text: readFileSync(sourceFile, 'utf8') } : undefined;
    const doc = recordStages({ program, module, skipped, listing: cap?.listing ?? '', source, nativeExpected: flag('--native-costs') ? expected() : undefined, fns: positional.length ? positional : undefined, ...profileOpt() });
    const text = JSON.stringify(doc) + '\n';
    const out = value('-o');
    if (out) writeFileSync(out, text);
    else process.stdout.write(text);
    const by = (t: string) => doc.stages.filter(s => s.track === t).length;
    console.error(`${doc.functions.length} functions (${doc.functions.filter(f => f.compiled).length} compiled), stages: ign ${by('ign')}, tjs ${by('tjs')}, mid ${by('mid')}${flag('--native-costs') ? `, native ${by('native')}` : ''}; ${doc.events.length} refused${out ? `; written to ${out}` : ''}`);
  } else if (cmd === 'run' && flag('--whole')) {
    const counting = flag('--count-bailouts');
    const engine = (value('--engine') ?? 'wasm') as WholeEngine;
    const p = compileWhole(module, { gc: gcOptions(), ...profileOpt(), countBailouts: counting, tierUpOnEntry: engine === 'wasm' });
    if (flag('--stats')) {
      if (p.feedback) console.error(describeMatch(p.feedback));
      console.error(`compiled whole: ${p.compiled.length} functions; refused ${p.rejected.size}; closures of functions without IR ${p.withoutIR.length}`);
      for (const [f, why] of p.rejected) console.error(`  refused ${f}: ${why}`);
      for (const f of p.withoutIR) console.error(`  without IR: ${f}`);
    }
    const r = runWhole(p, engine);
    process.stdout.write(r.stdout);
    if (counting) {
      // S7: the failed guards, as a profile's bailouts; with -o, the profile compiled with and them, merged
      const { bailouts, rest } = bailoutCounts(p, r.stderr);
      process.stderr.write(rest);
      for (const x of bailouts) console.error(`bailout ${x.site} ${x.guard}${x.version ? ` v${x.version}` : ''} x${x.count}`);
      const out = value('-o');
      if (out && p.feedback) writeFileSync(out, writeProfile(withBailouts(p.feedback.profile, bailouts)));
    } else process.stderr.write(r.stderr);
    if (flag('--check')) {
      const same = r.stdout === expected();
      console.error(same ? 'same output as node' : `DIFFERENT from node, which printed:\n${expected()}`);
      process.exit(same ? 0 : 1);
    }
    process.exit(r.code);
  } else if (cmd === 'run') {
    const out: string[] = [];
    const write = process.stdout.write.bind(process.stdout);
    if (flag('--check')) process.stdout.write = (chunk: unknown) => (out.push(String(chunk)), true);
    const rt = new HostRuntime(module);
    let tier: Tier | null = null;
    if (flag('--compiled')) {
      tier = compileProgram(module, { engine: (value('--engine') ?? 'wasm') as EngineName, gc: gcOptions() });
      rt.compiled = tier.compiled;
    }
    try {
      rt.runMain(text => process.stdout.write(text));
    } finally {
      process.stdout.write = write;
      tier?.close();
    }
    if (flag('--stats')) {
      const interpreted = [...rt.calls].map(([f, n]) => `${f} ${n}`).join(', ');
      const by = [...rt.bailoutsOf].map(([f, n]) => `${f} ${n}${n >= rt.maxBailouts ? ', given up' : ''}`).join('; ');
      console.error(`interpreted calls: ${interpreted || 'none'}; compiled calls: ${rt.compiledCalls}; bailouts to the interpreter: ${rt.bailouts}${by ? ` (${by})` : ''}`);
      if (tier) {
        const st = tier.stats;
        const int32 = [...st.int32Bailouts].map(([f, n]) => `${f} ${n}`).join(', ');
        const aborts = [...st.aborts].map(([why, n]) => `${n}: ${why}`).join('; ');
        console.error(`${tier.engine.name}: int32 calls ${st.int32Calls}, generic calls ${st.genericCalls}, int32 bailouts to the generic version ${int32 || 'none'}, declined ${st.declined}${aborts ? `, aborts ${aborts}` : ''}`);
      }
    }
    if (flag('--check')) {
      const same = out.join('') === expected();
      write(out.join(''));
      console.error(same ? 'same output as node' : `DIFFERENT from node, which printed:\n${expected()}`);
      process.exit(same ? 0 : 1);
    }
  } else {
    if (flag('--whole') && (cmd === 'mid' || cmd === 'asm' || cmd === 'tjs')) {
      // the whole program (CTK-JS-003, CTK-JS-013): its tjs (typed, with direct calls), or a function's entries in its
      // mid module (`f#call`, `f#direct`), or one mid function's machine code
      const p = compileWhole(module, { gc: gcOptions(), ...profileOpt() });
      for (const [n, why] of p.rejected) console.error(`refused: ${n}: ${why}`);
      if (cmd === 'tjs') {
        for (const f of p.tjs.fns) if (!positional[0] || f.name === positional[0]) f.print();
        process.exit(0);
      }
      if (flag('-O') || cmd === 'asm') mid.standard.run(p.ir);
      const wanted = (n: string) => !positional[0] || n === positional[0] || n.startsWith(`${positional[0]}#`);
      if (cmd === 'mid') for (const f of p.ir.fns) if (wanted(f.name)) f.print();
      if (cmd === 'asm') {
        const i = p.names.indexOf(positional[0]);
        if (i < 0) throw new Error(`${positional[0]} is not a function of the module (a JavaScript function f is f#call and f#direct)`);
        const lines = compileMid(p.module, p.ir, { target: hostTarget() }).asm.split('\n');
        const from = lines.findIndex(l => l.startsWith(`__ctkw_f${i}:`));
        console.log(lines.slice(from, lines.findIndex((l, k) => k > from && l.includes(`.size __ctkw_f${i},`))).join('\n'));
      }
      process.exit(0);
    }
    if (cmd === 'coverage') {
      const program = lowerProgram(module);
      for (const f of module.fns) {
        const p = program.functions.get(f.name);
        const why = program.rejected.generic.get(f.name);
        console.log(`${f.name.padEnd(24)}${p ? (p.int32 ? 'int32 and generic' : 'generic') : `refused: ${why}`}`);
      }
      process.exit(0);
    }
    if (cmd === 'tjs') {
      const { tjs, rejected } = flag('--generic') ? speculateGeneric(module) : speculate(module);
      for (const [n, why] of rejected) console.error(`not ${flag('--generic') ? 'in the number world' : 'an integer function'}: ${n}: ${why}`);
      const counts = new Map(tjs.fns.map(f => [f.name, f.values().reduce((n, v) => n + (v.kind in ARITH ? checksOf(v).length : 0), 0)]));
      if (!flag('--raw')) tjs.apply(checkElimination);
      for (const f of tjs.fns) {
        if (positional[0] && f.name !== positional[0]) continue;
        if (flag('--stats')) console.log(`${f.name}: ${counts.get(f.name)} checks, ${f.values().reduce((n, v) => n + (v.kind in ARITH ? checksOf(v).length : 0), 0)} after check elimination`);
        else f.print();
      }
      process.exit(0);
    }
    const low = lowerProgram(module, { eliminate: !flag('--raw') });
    for (const [n, why] of low.rejected.generic) console.error(`not compiled: ${n}: ${why}`);
    if (flag('-O')) mid.standard.run(low.ir);
    if (cmd === 'mid') {
      const versions = (n: string) => (low.functions.has(n) ? [n, `${n}#int32`, `${n}#entry`] : [n]);
      for (const f of low.ir.fns) if (!positional[0] || versions(positional[0]).includes(f.name)) f.print();
    } else if (cmd === 'trace') {
      const v = (low.ir.fn(positional[0]).values() as { kind: string; trace(): { print(): void } }[]).find(x => x.kind === positional[1]);
      if (!v) throw new Error(`${positional[0]} has no ${positional[1]}`);
      v.trace().print();
    } else if (cmd === 'asm') {
      const i = low.names.indexOf(positional[0]);
      if (i < 0) throw new Error(`${positional[0]} is not a compiled function`);
      const lines = compileMid(low.module, low.ir, { target: hostTarget() }).asm.split('\n');
      const from = lines.findIndex(l => l.startsWith(`__ctkw_f${i}:`));
      console.log(lines.slice(from, lines.findIndex((l, k) => k > from && l.includes(`.size __ctkw_f${i},`))).join('\n'));
    } else if (cmd === 'call') {
      const [name, ...texts] = rest.filter((a, i) => !a.startsWith('--') && rest[i - 1] !== '-o');
      const args = texts.map(t => (t === 'undefined' ? undefined : JSON.parse(t)));
      const row = (engine: string, f: () => unknown): void => {
        let r: string;
        try {
          r = String(f());
        } catch (e) {
          r = `trap: ${(e as Error).message}`;
        }
        console.log(`${engine.padEnd(22)}${r}`);
      };
      // the ign interpreter: the program's top-level code runs once, silently, to make the function's closure
      const rt = new HostRuntime(module, Object.create(globalThis, { console: { value: { log() {} } } }));
      const closures = new Map<string, unknown>();
      const make = rt.newClosure.bind(rt);
      rt.newClosure = (fn, context) => {
        const c = make(fn, context);
        closures.set(fn, c);
        return c;
      };
      rt.main();
      row('ign interpreter', () => (closures.get(name) as (...a: unknown[]) => unknown)(...args));
      if (!low.functions.has(name)) console.log(`not compiled: ${low.rejected.generic.get(name) ?? 'no such function'}`);
      else {
        const engines: [string, EngineName][] = [['mid interpreter', 'mid'], ["Wasm on node's engine", 'wasm']];
        if (!flag('--no-native') && !NO_NATIVE) engines.push([`native ${process.arch}`, 'native']);
        for (const [label, engine] of engines) {
          const tier = compileProgram(module, { engine, midPlan: flag('-O') ? mid.standard : mid.baseline });
          const declared = Array.from({ length: low.functions.get(name)!.arity }, (_, i) => args[i]);
          row(label, () => {
            const r = tier.compiled.get(name)!(declared);
            const how = tier.stats.int32Calls ? 'int32 version' : `generic version${tier.stats.int32Bailouts.size ? ', after the int32 version bailed out' : ''}`;
            return r === DECLINE ? 'declined: an argument outside the number world' : `${String(r)}  (${how})`;
          });
          tier.close();
        }
      }
    } else if (cmd === 'wasm') {
      const bytes = encode(emitModule(low.module, low.ir).module);
      writeFileSync(value('-o') ?? 'out.wasm', bytes);
      console.error(`${bytes.length} bytes: ${low.names.join(', ')}`);
    } else throw new Error(`unknown command ${cmd}`);
  }
}
