// 37-suites-js-gc.ts — apps/js's collector under stress (CTK-JS-005): every corpus program that prints node's output
// compiled whole, and CTK-JS-002's ten numbers-only programs run mixed, built with a collection at every allocation and
// the heap verifier around each (`--gc-interval 1 --verify-heap`), on WebAssembly and natively, against node's output
// (apps/js/test/stress/gc-programs.test.ts). It catches what a unit test does not: a value the root pass
// (packages/mid's keepGcRoots, precise mode) failed to save or reload, a missing write barrier, a visitor that misses a
// field, in real compiled programs on the real engines. Minutes, not seconds, so it is not in apps/js's `npm test` and
// not in `test`: it joins `checkpoint` for every change it reaches (apps/js, packages/mid, the backends, apps/c, the
// toolkit), and `pr` takes it as every reached suite. mid's interpreter runs the same column only by hand
// (CTK_JS_GC_ENGINES=mid,wasm,native): Wasm and native check the same root maps, faster.

import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  g.suite({
    name: 'stress/js-gc',
    what: "apps/js's programs with a collection at every allocation and the heap verified, on Wasm and native code",
    cwd: 'apps/js',
    argv: [...NODE, '--test', 'test/stress/gc-programs.test.ts'],
    report: 'node-test',
    // both architectures: the root pass's reloads must survive each native backend's register allocation
    arch: ['x64', 'arm64'],
    // measured on its first run (checkpoint r2213, the job database): 264 s on uu (x64), 115 s on bling (arm64), cpu
    // p90 1.48 and 1.0 (the C compiler beside node for the native column), peak RSS about 1 GB
    jobs: 2,
    minutes: 4.5,
    timeout: 15,
    workspaces: ['apps/js'],
    inputs: { tools: NATIVE_TOOLS },
    // 17 programs whole and 10 mixed, on two engines (more as CTK-JS-003 and CTK-JS-004 make programs compile whole)
    expect: { 'checks-off': at(54) },
    // every tier, so `pr` takes it where a change reaches it. apps/js depends on apps/c (its WASI runners), so changes to
    // mid, the backends and apps/c reach it too: tools/gate's merge-day scenario (sim/scenarios/day.ts, four of five
    // pull requests earlier under gated) then holds for three, whatever its cost (tried: jobs 1-2, minutes 2-4.5).
    // Without the full tier, phase-4c's (planned core-minutes under 70% of today's) fails instead. The coordinator decides
    tiers: ALL,
  });
  g.join('checkpoint', { suites: ['stress/js-gc'], when: 'reached', strength: 'required', why: "apps/js's programs under the collector's stress mode (CTK-JS-005)" });
};
