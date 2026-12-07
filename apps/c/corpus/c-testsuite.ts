// c-testsuite.ts — c-testsuite's single-exec programs (N.c, N.c.expected) compiled by ctk-c with its C library and
// run on the interpreter, natively and on the RV32 emulator (corpus.ts). The suite's rule: a program passes when it exits
// with 0 and its stdout + stderr equal N.c.expected. Prints the pass counts per engine and every failure by cause;
// writes the details as JSON. The corpus is untrusted input: read and compiled, never executed or copied.
//
//   node --conditions=ctk-source --stack-size=4000 <this file> [--engines interp,native,rv32emu,v8] [--jobs 4]
//        [--dir DIR] [--work DIR] [--out FILE.json] [--json RECORDS.json] [names…]
//
// --json writes one record per engine for tools/gate (schema ctk-records/1): passed, failed (every other outcome),
// and the outcomes by kind.

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compileAll, outcomeOf, runEngine, tally, THIRD_PARTY } from './corpus.ts';
import type { Engine, Outcome } from './corpus.ts';

const argv = process.argv.slice(2);
const opt = (f: string, d: string) => (argv.includes(f) ? argv[argv.indexOf(f) + 1] : d);
const dir = opt('--dir', join(THIRD_PARTY, 'c-testsuite/tests/single-exec'));
const work = opt('--work', join(tmpdir(), 'ctk-c-testsuite'));
const out = opt('--out', join(work, 'results.json'));
const jobs = Math.min(4, Number(opt('--jobs', '4')));
// native only unless asked for (the user, 2026-12-07): the interpreter and the RV32 emulator are the slow engines
const engines = opt('--engines', 'native').split(',') as Engine[];
const json = opt('--json', '');
const valued = new Set(['--dir', '--work', '--out', '--jobs', '--engines', '--json']);
const names = argv.filter((a, i) => !a.startsWith('--') && !valued.has(argv[i - 1]));

let files = readdirSync(dir).filter(f => /^\d+\.c$/.test(f)).sort();
if (names.length) files = files.filter(f => names.some(n => f.startsWith(n)));
const progs = files.map(f => ({ name: f.replace(/\.c$/, ''), file: join(dir, f) }));

console.error(`compiling ${progs.length} programs`);
const mods = compileAll(progs, work);
const results: Record<string, Record<string, Outcome>> = {};
for (const m of mods) results[m.name] = {};

for (const engine of engines) {
  console.error(`running on ${engine}`);
  const runs = await runEngine(engine, mods, name => [name], { jobs, work, timeout: { interp: 120000, native: 20000, rv32emu: 120000, v8: 60000 } });
  mods.forEach((m, i) => {
    const r = runs[i];
    let o = outcomeOf(m, r);
    if (!o) {
      const expected = readFileSync(join(dir, `${m.name}.c.expected`), 'latin1');
      const got = r!.stdout + r!.stderr;
      if (got === expected && r!.code === 0) o = { kind: 'pass', detail: '' };
      else if (got !== expected) {
        // the first line that differs
        const a = got.split('\n'),
          b = expected.split('\n');
        let k = 0;
        while (k < a.length && k < b.length && a[k] === b[k]) k++;
        o = { kind: 'wrong output', detail: `line ${k + 1}: got ${JSON.stringify(a[k] ?? '<end>')}, expected ${JSON.stringify(b[k] ?? '<end>')}${r!.code ? ` (exit ${r!.code})` : ''}` };
      } else o = { kind: 'wrong exit code', detail: `exit ${r!.code}` };
    }
    results[m.name][engine] = o;
  });
}

writeFileSync(out, JSON.stringify({ dir, engines, results }, null, 1));
console.log(`c-testsuite single-exec: ${progs.length} programs (details: ${out})`);
for (const engine of engines) {
  const outcomes = mods.map(m => results[m.name][engine]);
  console.log(`\n${engine}: ${outcomes.filter(o => o.kind === 'pass').length} pass  ${JSON.stringify(tally(outcomes))}`);
  for (const m of mods) {
    const o = results[m.name][engine];
    if (o.kind !== 'pass') console.log(`  ${m.name}  ${o.kind}: ${o.detail.slice(0, 160)}`);
  }
}
if (json) {
  const records = engines.map(engine => {
    const outcomes = mods.map(m => results[m.name][engine]);
    const passed = outcomes.filter(o => o.kind === 'pass').length;
    return { key: engine, passed, failed: outcomes.length - passed, skipped: 0, detail: tally(outcomes) };
  });
  writeFileSync(json, JSON.stringify({ schema: 'ctk-records/1', runner: 'c-testsuite', records }, null, 1));
}
