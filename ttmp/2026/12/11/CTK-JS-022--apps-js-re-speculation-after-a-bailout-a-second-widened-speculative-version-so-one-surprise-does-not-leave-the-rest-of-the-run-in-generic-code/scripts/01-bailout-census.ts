// 01-bailout-census.ts — CTK-JS-022: which workloads bail out at their timed size, and where. Each workload as
// tools/bench-js builds ours-pgo (trained at its train size, never the timed one), compiled with countBailouts, run
// natively at the timed n; prints each failed guard (site, guard, count) and whether the output is node's.
//   node --conditions=ctk-source --max-old-space-size=8192 scripts/01-bailout-census.ts WORK [workload…]
// (no workloads: every kernel and program of tools/bench-js/js.ts but startup); CENSUS_OSR=0 compiles without OSR
// versions (CTK-JS-022's before)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { bailoutCounts, capture, compileWhole, importProgram, runWhole, translate } from '@go-go-golems/ctk-js';
import { JS_KERNEL_DIR, JS_WORKLOADS, jsWorkload, sizeOf, trainJs, trainSize } from '../../../../../../tools/bench-js/js.ts';
import { programSource } from '../../../../../../tools/bench-js/programs.ts';

const [workArg, ...names0] = process.argv.slice(2);
const work = resolve(workArg ?? 'census-work');
mkdirSync(join(work, 'js'), { recursive: true });
const names = names0.length ? names0 : JS_WORKLOADS.filter(w => w.name !== 'startup').map(w => w.name);
for (const name of names) {
  const w = jsWorkload(name);
  const t0 = Date.now();
  try {
    const train = trainSize(w)!;
    const profile = trainJs(work, name, train, () => {});
    const s = sizeOf(w, w.n, 'run');
    const file = join(work, 'js', `${name}-${s.tag}.js`);
    const source = w.kind === 'kernel' ? `const N = ${s.n};\n${readFileSync(join(JS_KERNEL_DIR, `${name}.js`), 'utf8')}` : programSource(name, s.consts, join(work, 'js'));
    writeFileSync(file, source);
    const cap = capture(file, { timeout: 600_000 });
    const { module } = translate(importProgram(cap.listing, source));
    const p = compileWhole(module, { profile, countBailouts: true, ...(process.env['CENSUS_OSR'] === '0' ? { osr: false } : {}) });
    const r = runWhole(p, 'native', { timeout: 600_000 });
    const { bailouts } = bailoutCounts(p, r.stderr);
    const same = r.stdout === cap.stdout;
    const total = bailouts.reduce((a, b) => a + b.count, 0);
    const osr = [...(p.osr ?? new Map()).entries()].map(([f, vs]) => `${f} ${vs.length}`).join(', ');
    console.log(`${name} n=${s.tag} train=${train.tag}: ${bailouts.length} sites, ${total} bailouts, ${same ? 'same output as node' : 'DIFFERENT output'}, ${p.guards.length} guards, OSR versions: ${osr || 'none'}, ${Math.round((Date.now() - t0) / 1000)} s`);
    for (const b of bailouts.sort((a, b) => b.count - a.count)) console.log(`  ${b.site} ${b.guard}${b.version ? ` v${b.version}` : ''} x${b.count}`);
  } catch (e) {
    console.log(`${name}: ERROR ${(e as Error).message.split('\n')[0]}`);
  }
}
