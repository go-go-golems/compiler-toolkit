// 28-spec-harness-mutation.ts — CTK-006, PR #5 review (diary 11): do the spec runners report a wrong result as a failure
// of that assertion, and go on? The spec suite passes on every engine, so the runners' failure paths never run. This
// mutates spec scripts so that each engine is wrong on purpose: every `assert_trap` of an invoke becomes an
// `assert_return` (expected: no results), so a correct engine traps where the script now expects a return. Each
// runner (interp, native, rv32emu) runs the original and the mutated script; it must not throw, and the mutated run
// must have exactly as many more failures (and fewer passes) as commands were mutated, each failure naming its line.
// It found PR #5's comment 4815134712 (the native runner decoded `trap 1 unreachable` as result words and threw).
//
//   node --conditions=ctk-source --stack-size=4000 <this file> [--engines interp,native,rv32emu] [suite:script …]
//   (from the repository root; default scripts below; work files in apps/wasm/out/harness-mutation)

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runScript, specDir, type Command, type ScriptResult } from '../../../../../../apps/wasm/src/spec/runner.ts';
import { runScriptNative } from '../../../../../../apps/wasm/src/spec/native.ts';
import { runScriptRv32Emu } from '../../../../../../apps/wasm/src/spec/rv32emu.ts';
import { buildHost } from '../../../../../../apps/wasm/src/native/build.ts';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../..');
const argv = process.argv.slice(2);
const engines = (argv.includes('--engines') ? argv[argv.indexOf('--engines') + 1] : 'interp,native,rv32emu').split(',');
const named = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--engines');
const scripts = named.length ? named : ['v1:traps', 'v1:conversions', 'v1:memory_trap', 'v1:call_indirect', 'v2:table_copy', 'v2:memory_fill'];
const out = join(repo, 'apps/wasm/out/harness-mutation');
const libDir = join(repo, 'apps/wasm/out/native');
const host = engines.includes('native') ? buildHost(libDir) : '';

type Run = (name: string, suite: 'v1' | 'v2', dir: string, work: string) => Promise<ScriptResult>;
const runners: Record<string, Run> = {
  interp: async (name, suite, dir) => runScript(name, { suite, dir }),
  native: (name, suite, dir, work) => runScriptNative(name, { suite, dir, work, libDir, host }),
  rv32emu: async (name, suite, dir) => runScriptRv32Emu(name, { suite, dir }),
};

let bad = 0;
for (const spec of scripts) {
  const [suite, name] = spec.split(':') as ['v1' | 'v2', string];
  const src = specDir(suite);
  const script = JSON.parse(readFileSync(join(src, `${name}.json`), 'utf8')) as { commands: Command[] };
  const mutated: number[] = [];
  const commands = script.commands.map(c => {
    if (c.type !== 'assert_trap' || c.action?.type !== 'invoke') return c;
    mutated.push(c.line);
    return { type: 'assert_return', line: c.line, action: c.action, expected: [] } as unknown as Command;
  });
  const dir = join(out, suite, name);
  mkdirSync(dir, { recursive: true });
  // the bytes, not copyFileSync: that keeps the module cache's read-only mode, and the next run cannot overwrite
  for (const c of script.commands) if (c.filename) writeFileSync(join(dir, c.filename), readFileSync(join(src, c.filename)));
  writeFileSync(join(dir, `${name}.json`), JSON.stringify({ commands }));
  for (const e of engines) {
    const what = `${e} ${suite}:${name}`;
    let orig: ScriptResult, mut: ScriptResult;
    try {
      orig = await runners[e]!(name, suite, src, join(out, 'native-work', 'original'));
    } catch (err) {
      console.log(`${what}: the original script threw: ${(err as Error).message.split('\n')[0]}`);
      bad++;
      continue;
    }
    try {
      mut = await runners[e]!(name, suite, dir, join(out, 'native-work', 'mutated'));
    } catch (err) {
      console.log(`FINDING ${what}: ${mutated.length} assertions made wrong; the runner threw: ${(err as Error).constructor.name}: ${(err as Error).message.split('\n')[0]}`);
      bad++;
      continue;
    }
    const named = mutated.filter(l => mut.failures.some(f => f.startsWith(`${name}:${l} assert_return`)));
    const ok = mut.failed === orig.failed + mutated.length && mut.passed === orig.passed - mutated.length && named.length === mutated.length;
    if (!ok) bad++;
    console.log(
      `${ok ? 'ok' : 'FINDING'} ${what}: ${mutated.length} made wrong; original ${orig.passed} passed ${orig.failed} failed, mutated ${mut.passed} passed ${mut.failed} failed, ${named.length} failures name their line`,
    );
    if (!ok) for (const f of mut.failures.slice(0, 3)) console.log(`    ${f.split('\n')[0]}`);
  }
}
console.log(`28-spec-harness-mutation: ${bad ? `${bad} findings` : 'every runner reports every wrong result and goes on'}`);
process.exitCode = bad ? 1 : 0;
