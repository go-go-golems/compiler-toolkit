// 37-suites-js-gc.ts — apps/js's collector under stress (CTK-JS-005): every corpus program that prints node's output
// compiled whole, and CTK-JS-002's ten numbers-only programs run mixed, built with a collection at every allocation and
// the heap verifier around each (`--gc-interval 1 --verify-heap`), on WebAssembly and natively, against node's output
// (apps/js/test/stress/gc-*.test.ts, gc-helpers.ts). It catches what a unit test does not: a value the root pass
// (packages/mid's keepGcRoots, precise mode) failed to save or reload, a missing write barrier, a visitor that misses a
// field, in real compiled programs on the real engines. Minutes, not seconds, so it is not in apps/js's `npm test` and
// not in `test`: it joins `checkpoint` for every change it reaches (apps/js, packages/mid, the backends, apps/c, the
// toolkit), and `pr` takes it as every reached suite. mid's interpreter runs the same column only by hand
// (CTK_JS_GC_ENGINES=mid,wasm,native): Wasm and native check the same root maps, faster.

import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, TEST_RUNNER } from '#gate/lib.ts';

export default (g: GateConfig) => {
  g.suite({
    name: 'stress/js-gc',
    what: "apps/js's programs with a collection at every allocation and the heap verified, on Wasm and native code",
    cwd: 'apps/js',
    // per file (CTK-JS-011, as the test/<ws> suites since CTK-JS-010): apps/js's test:gc-stress script names the files,
    // test/stress/gc-wasm-k, gc-native-k (a share of the whole programs each) and gc-mixed-wasm, -native; one runner
    // process per file, as many at once as the job's grant, up to one per file
    argv: ['node', '../../tools/gate/node-tests.ts', '--script', 'test:gc-stress', '--jobs', '{jobs}'],
    list: ['node', '../../tools/gate/node-tests.ts', '--script', 'test:gc-stress', '--list-items'],
    report: 'records',
    // both architectures: the root pass's reloads must survive each native backend's register allocation
    arch: ['x64', 'arm64'],
    // measured on its first run (checkpoint r2213, the job database): 264 s on uu (x64), 115 s on bling (arm64), cpu
    // p90 1.48 and 1.0 (the C compiler beside node for the native column), peak RSS about 1 GB. CTK-JS-004: 88 tests,
    // and every program carries the object model's runtime: 599 s and 2.1 GB on uu, 442 s on bling (j2953, j2954,
    // checkpoint r2930, 2026-12-09). CTK-JS-011: 110 tests, eleven more programs whole (the library's); its eleven on
    // Wasm alone took 558 s on a busy laptop. Split into 30 files (CTK-JS-011): 25-74 s each and 0.9-2.1 GB peak RSS,
    // 1089 s in all, measured on the laptop three at a time at load average 7-9 (an upper bound): 9 minutes at 2
    jobs: 2,
    upTo: 30,
    batch: 1,
    minutes: 9,
    timeout: 25,
    workspaces: ['apps/js'],
    // the runner and the reporter it loads run from the job's copy of the tree
    inputs: { tools: NATIVE_TOOLS, paths: TEST_RUNNER },
    // 20 programs whole (whole.test.ts's) and 10 mixed, on two engines; CTK-JS-004: 34 programs whole (the 40 corpus
    // programs less the six that stop at CTK-JS-006's library) and the 10 mixed, on two engines; CTK-JS-013: corpus/numbers.js;
    // CTK-JS-011: 46 programs whole (the 47 less conversions.js, which stops at BigInt) and the 10 mixed; with
    // CTK-JS-014's profiles.js, 47
    expect: { 'checks-off': at(114) },
    // every tier, so `pr` takes it where a change reaches it. apps/js depends on apps/c (its WASI runners), so changes to
    // mid, the backends and apps/c reach it too. (tools/gate's scheduler scenarios simulate a frozen copy of the
    // configuration since PR #45, so a suite added here does not change what they claim.)
    tiers: ALL,
  });
  g.join('checkpoint', { suites: ['stress/js-gc'], when: 'reached', strength: 'required', why: "apps/js's programs under the collector's stress mode (CTK-JS-005)" });
};
