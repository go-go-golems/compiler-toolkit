// 35-suites-bench.ts — the benchmarks' checksums: the C kernels' against clang's, the JS kernels' against node's output.

import type { GateConfig, Suite } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

/** tools/bench check: every build of every kernel once, its checksum against clang's (13 kernels per build) */
const BENCH_BUILDS = ['clang', 'clang-novec', 'gcc', 'ours', 'ours-checked', 'ours-novec', 'ours+simd', 'ours-checked+simd', 'ctkc', 'ctkc-checked',
  // through mid first (CTK-015 phase 2): clang's modules round-tripped, ctk-c's program emitted as Wasm
  'ours-rt', 'ours-rt+simd', 'ctkc-rt'];
const benchSuite: Suite = {
  name: 'bench',
  what: "tools/bench check: every kernel build's checksum against clang's",
  cwd: '.',
  argv: [...NODE, 'tools/bench/bench.ts', 'check', '--work', '{work}'],
  list: [...NODE, 'tools/bench/bench.ts', 'check', '--list-items'],
  report: 'records',
  arch: ['x64', 'arm64'],
  jobs: 2,
  minutes: 1.6,
  timeout: 20,
  workspaces: ['tools/bench'],
  inputs: { tools: NATIVE_TOOLS },
  expect: Object.fromEntries(BENCH_BUILDS.map(b => [b, at(13)])),
  tiers: ALL,
};

/** tools/bench-js check --workloads kernels (CTK-JS-008): apps/js/bench's JS kernels and the startup program at their
 * check sizes, captured under node 22.23.5 and compiled whole, on every JS build (node at three tiers, ours natively and
 * as Wasm, the ign interpreter, and ours compiled with a training run's profile, CTK-JS-014): each build's output against
 * node's (17 workloads per build). The real programs (CTK-JS-016) are bench-js-programs'. Not `bench/js`: a `bench`
 * pattern would take it at `test` too; it runs from `checkpoint` on (90-events.ts) */
const JS_BUILDS = ['node', 'node-sparkplug', 'node-jitless', 'ours', 'ours-wasm', 'ign', 'ours-pgo', 'ours-pgo-wasm'];
// elastic as bench-js-programs (45-bench-js-programs.ts): `{jobs}` kernels built at once, each in a process with an
// 8 GB heap; `upTo` 4 keeps 32 GB inside uu's and bling's free memory
const benchJsSuite: Suite = {
  name: 'bench-js',
  what: "tools/bench-js check: every JS kernel build's output against node 22.23.5's",
  cwd: '.',
  argv: [...NODE, 'tools/bench-js/bench.ts', 'check', '--workloads', 'kernels', '--jobs', '{jobs}', '--work', '{work}'],
  list: [...NODE, 'tools/bench-js/bench.ts', 'check', '--workloads', 'kernels', '--list-items'],
  report: 'records',
  arch: ['x64', 'arm64'],
  jobs: 2,
  upTo: 4,
  minutes: 1,
  timeout: 20,
  workspaces: ['tools/bench-js'],
  fetch: ['node-22.23.5'],
  inputs: { tools: NATIVE_TOOLS },
  expect: Object.fromEntries(JS_BUILDS.map(b => [b, at(17)])),
  tiers: ALL,
};

export default (g: GateConfig) => {
  g.suite(benchSuite);
  g.suite(benchJsSuite);
};
