// 35-suites-bench.ts — the benchmarks' checksums.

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

export default (g: GateConfig) => g.suite(benchSuite);
