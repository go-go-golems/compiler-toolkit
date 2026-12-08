// c-testsuite.ts — c-testsuite's single-exec programs (N.c, N.c.expected) compiled by ctk-c with its C library and
// run on the interpreter, natively and on the RV32 emulator (corpus.ts). The suite's rule: a program passes when it exits
// with 0 and its stdout + stderr equal N.c.expected. Prints the pass counts per engine and every failure by cause;
// writes the details as JSON. The corpus is untrusted input: read and compiled, never executed or copied.
//
//   node --conditions=ctk-source --stack-size=4000 <this file> [--engines interp,native,rv32emu,v8] [--jobs 4]
//        [--dir DIR] [--work DIR] [--out FILE.json] [--list-items] [names…]
//
// For tools/gate (and gated), the job contract of apps/wasm's items.ts: the items are `<engine>/<program>`
// (`native/00040`), keyed by the engine; GATED_ITEMS runs only those (each program compiled once for every engine that
// wants it), GATED_RESULTS gets a line per run as it ends; --list-items prints them.

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Items, printItems } from '@go-go-golems/ctk-wasm/items';
import { compileAll, itemOutcome, outcomeOf, runEngine, tally, THIRD_PARTY } from './corpus.ts';
import type { Compiled, Engine, Outcome, RunResult } from './corpus.ts';

const argv = process.argv.slice(2);
const opt = (f: string, d: string) => (argv.includes(f) ? argv[argv.indexOf(f) + 1] : d);
const dir = opt('--dir', join(THIRD_PARTY, 'c-testsuite/tests/single-exec'));
const work = opt('--work', join(tmpdir(), 'ctk-c-testsuite'));
const out = opt('--out', join(work, 'results.json'));
const jobs = Math.min(4, Number(opt('--jobs', '4')));
// native only unless asked for (the user, 2026-12-07): the interpreter and the RV32 emulator are the slow engines
const engines = opt('--engines', 'native').split(',') as Engine[];
const valued = new Set(['--dir', '--work', '--out', '--jobs', '--engines']);
const names = argv.filter((a, i) => !a.startsWith('--') && !valued.has(argv[i - 1]));

let files = readdirSync(dir).filter(f => /^\d+\.c$/.test(f)).sort();
if (names.length) files = files.filter(f => names.some(n => f.startsWith(n)));
const all = files.map(f => ({ name: f.replace(/\.c$/, ''), file: join(dir, f) }));
const item = (engine: string, name: string) => `${engine}/${name}`;
if (argv.includes('--list-items')) {
  printItems(engines.flatMap(e => all.map(p => item(e, p.name))));
  process.exit(0);
}
const items = Items.fromEnv();
items.unknown(engines.flatMap(e => all.map(p => item(e, p.name))), i => i.split('/')[0]!);
const progs = all.filter(p => engines.some(e => items.wants(item(e, p.name))));

/** a run judged by the suite's rule */
function judge(m: Compiled, r: RunResult | null): Outcome {
  const o = outcomeOf(m, r);
  if (o) return o;
  const expected = readFileSync(join(dir, `${m.name}.c.expected`), 'latin1');
  const got = r!.stdout + r!.stderr;
  if (got === expected && r!.code === 0) return { kind: 'pass', detail: '' };
  if (got !== expected) {
    // the first line that differs
    const a = got.split('\n'),
      b = expected.split('\n');
    let k = 0;
    while (k < a.length && k < b.length && a[k] === b[k]) k++;
    return { kind: 'wrong output', detail: `line ${k + 1}: got ${JSON.stringify(a[k] ?? '<end>')}, expected ${JSON.stringify(b[k] ?? '<end>')}${r!.code ? ` (exit ${r!.code})` : ''}` };
  }
  return { kind: 'wrong exit code', detail: `exit ${r!.code}` };
}

console.error(`compiling ${progs.length} programs`);
const mods = compileAll(progs, work);
const results: Record<string, Record<string, Outcome>> = {};
for (const m of mods) results[m.name] = {};

for (const engine of engines) {
  console.error(`running on ${engine}`);
  const mine = mods.filter(m => items.wants(item(engine, m.name)));
  await runEngine(engine, mine, name => [name], {
    jobs,
    work,
    timeout: { interp: 120000, native: 20000, rv32emu: 120000, v8: 60000 },
    onResult: (m, r, ms) => {
      const o = judge(m, r);
      results[m.name][engine] = o;
      const outcome = itemOutcome(o);
      items.record({ item: item(engine, m.name), key: engine, outcome, ms, ...(outcome === 'pass' ? {} : { error: `${o.kind}${o.detail ? `: ${o.detail}` : ''}` }) });
    },
  });
}

writeFileSync(out, JSON.stringify({ dir, engines, results }, null, 1));
console.log(`c-testsuite single-exec: ${progs.length} programs (details: ${out})`);
for (const engine of engines) {
  const ran = mods.filter(m => results[m.name][engine]);
  const outcomes = ran.map(m => results[m.name][engine]);
  console.log(`\n${engine}: ${outcomes.filter(o => o.kind === 'pass').length} pass  ${JSON.stringify(tally(outcomes))}`);
  for (const m of ran) {
    const o = results[m.name][engine];
    if (o.kind !== 'pass') console.log(`  ${m.name}  ${o.kind}: ${o.detail.slice(0, 160)}`);
  }
}
