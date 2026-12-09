// 01-whole-status.ts — which corpus programs compile whole (CTK-JS-003's compileWhole), and whether each engine prints
// node's output. Usage (from apps/js): node --conditions=ctk-source --stack-size=4000 01-whole-status.ts
// [--engines mid,wasm,native] [--gc-interval N] [--verify-heap] [program…]
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { importProgram } from '../../../../../../apps/js/src/program.ts';
import { translate } from '../../../../../../apps/js/src/translate.ts';
import { compileWhole } from '../../../../../../apps/js/src/whole.ts';
import { runWhole } from '../../../../../../apps/js/src/engines.ts';
import type { WholeEngine } from '../../../../../../apps/js/src/engines.ts';

const corpus = join(import.meta.dirname, '../../../../../../apps/js/corpus');
const args = process.argv.slice(2);
const ei = args.indexOf('--engines');
const engines = (ei >= 0 ? args.splice(ei, 2)[1] : 'mid,wasm,native').split(',') as WholeEngine[];
// the collector's options: --gc-interval N (a collection every N allocations), --verify-heap
const gi = args.indexOf('--gc-interval');
const interval = gi >= 0 ? Number(args.splice(gi, 2)[1]) : 0;
const vi = args.indexOf('--verify-heap');
const verify = vi >= 0 ? (args.splice(vi, 1), true) : undefined;
const names = args.length ? args : readdirSync(corpus).filter(f => f.endsWith('.js')).map(f => f.slice(0, -3)).sort();
for (const name of names) {
  const listing = readFileSync(join(corpus, `${name}.listing`), 'utf8');
  const expected = readFileSync(join(corpus, `${name}.stdout`), 'utf8');
  const source = readFileSync(join(corpus, `${name}.js`), 'utf8');
  let line = name.padEnd(14);
  try {
    const { module, skipped } = translate(importProgram(listing, source));
    // (no verifySSA here: ign's trycatch fails it on CTK-JS-003's branch, and compileWhole does not need it)
    const p = compileWhole(module, { gc: { interval, verify } });
    if (skipped.length || p.rejected.size) {
      const why = [...skipped.map(s => s.error.message), ...p.rejected.values()][0];
      console.log(`${line} not whole: ${String(why).slice(0, 110)}`);
      continue;
    }
    for (const e of engines) {
      const r = runWhole(p, e);
      const ok = r.code === 0 && r.stdout === expected;
      line += ` ${e}:${ok ? 'ok' : `FAIL(${r.code}${r.stderr ? ' ' + r.stderr.trim().split('\n')[0].slice(0, 80) : ''})`}`;
    }
    console.log(line);
  } catch (e) {
    console.log(`${line} error: ${String((e as Error).message).split('\n')[0].slice(0, 140)}`);
  }
}
