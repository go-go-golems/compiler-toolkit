// Run against the scheduler's JSON from the repository root, after restoring the benchmark.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { jsRunTime } from '../../../../../../tools/bench-js/render.ts';
import type { Results } from '../../../../../../tools/bench/results.ts';
import type { CompileRecord } from '../../../../../../tools/bench-js/js.ts';

interface Compile extends CompileRecord {
  source: string;
  profile: string;
  selected: Record<string, number>;
  compilerPeakKiB: number;
}
const run: Results = JSON.parse(readFileSync(process.argv[2], 'utf8'));
assert.ok(run.timing.timed);
const builds = ['node', 'ours-pgo', 'ssr-iteration'];
const variants = builds.map(build => {
  const cells = run.cells.filter(c => c.build === build);
  assert.equal(cells.length, 2);
  for (const c of cells) {
    assert.ok(c.ok);
    assert.equal(c.checksum, c.expected);
    assert.equal(c.samples.length, 3);
  }
  const c = cells.find(c => c.workload === 'js/react-ssr');
  assert.ok(c?.detail && c.n === 200 && c.median);
  assert.equal(c.detail.size, 'N200-R200-SEED12345');
  assert.equal(c.checksum, '51078 891038458');
  const peak = c.detail.rendererPeakKiB;
  assert.ok(typeof peak === 'number' && peak > 0);
  if (build !== 'node') assert.equal(c.detail.train, 'N2-R50-SEED54321');
  const time = jsRunTime(run, c);
  assert.ok(time && !time.scaled);
  return { build, ms: time.ns / 1e6, wallMs: c.median / 1e6, rendererMiB: peak / 1024,
    perRenderMs: time.ns / 1e6 / c.n, rec: c.detail.compile as Compile | undefined };
});
const [node, pgo, ssr] = variants;
const a = pgo.rec, b = ssr.rec;
assert.ok(a && b && a.source && a.profile && !a.selected?.iteration && b.selected.iteration > 0);
assert.equal(a.source, b.source);
assert.equal(a.profile, b.profile);
for (const { build, rec, ms, wallMs, perRenderMs, rendererMiB } of variants) {
  console.log(build, { wallMs, adjustedMs: ms, perRenderMs, ratio: ms / node.ms, rendererMiB,
    compileSeconds: rec && Object.values(rec.ms).reduce((x, y) => x + y, 0) / 1000,
    compilerMiB: rec && rec.compilerPeakKiB / 1024, bytes: rec?.bytes });
}
console.log('Selected passes', b.selected);
console.log('Time reduction vs default PGO (%)', 100 * (1 - ssr.ms / pgo.ms));
