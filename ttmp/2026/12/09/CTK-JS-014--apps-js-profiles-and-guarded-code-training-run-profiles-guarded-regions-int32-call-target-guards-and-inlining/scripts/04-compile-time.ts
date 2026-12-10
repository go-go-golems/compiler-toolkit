// 04-compile-time.ts — a whole-program test's time, by stage (CTK-JS-014, the coordinator's compile-time fixes):
// compileWhole, mid's optimizer, each engine; the runtime's built-in functions all kept (before) or pruned (after).
// Run from apps/js: node --conditions=ctk-source ../../ttmp/…/scripts/04-compile-time.ts fib.js json.js …
// (TK_CHECKS=1 for the checks mode). Before = compile(all) + 2 optimizer runs (mid, Wasm) + the engines, native on
// unoptimized functions; after = compile(pruned) + 1 optimizer run + the engines on the optimized functions.
import { optimizeMid } from '@go-go-golems/ctk-mid';
import { compileWhole, importProgram, runWhole, translate } from '../../../../../../apps/js/src/index.ts';
import { fixture } from '../../../../../../apps/js/test/corpus.ts';

const ms = (t0: number): number => Math.round(performance.now() - t0);
const time = <T>(f: () => T): [T, number] => { const t0 = performance.now(); const r = f(); return [r, ms(t0)]; };
for (const name of process.argv.slice(2)) {
  const f = fixture(name);
  const { module } = translate(importProgram(f.listing, f.source));
  const row: Record<string, unknown> = { program: name, checks: process.env['TK_CHECKS'] ? 'on' : 'off' };
  for (const [label, keep] of [['all', true], ['pruned', false]] as const) {
    const [p, tc] = time(() => compileWhole(module, { keepBuiltins: keep }));
    const fns = p.ir.fns.length;
    const [, to] = time(() => { const ir = p.ir.clone(); optimizeMid(ir); return ir; });
    const engines: Record<string, number> = {};
    // the engines on unoptimized functions (the old native path), then on the optimized ones (one optimizer run, cached)
    const [, tn0] = time(() => runWhole(p, 'native', { optimize: false }));
    runWhole(p, 'mid'); // warms the cache: the optimizer once
    for (const e of ['mid', 'wasm', 'native'] as const) {
      const [r, t] = time(() => runWhole(p, e));
      if (r.stdout !== f.stdout) row[`${label}.${e}.output`] = 'differs from node';
      engines[e] = t;
    }
    Object.assign(row, { [`${label}.fns`]: fns, [`${label}.compileWhole`]: tc, [`${label}.optimizeMid`]: to, [`${label}.mid`]: engines['mid'], [`${label}.wasm`]: engines['wasm'], [`${label}.native`]: engines['native'], [`${label}.nativeUnoptimized`]: tn0 });
  }
  row['before.total'] = (row['all.compileWhole'] as number) + 2 * (row['all.optimizeMid'] as number) + (row['all.mid'] as number) + (row['all.wasm'] as number) + (row['all.nativeUnoptimized'] as number);
  row['after.total'] = (row['pruned.compileWhole'] as number) + (row['pruned.optimizeMid'] as number) + (row['pruned.mid'] as number) + (row['pruned.wasm'] as number) + (row['pruned.native'] as number);
  console.log(JSON.stringify(row));
}
