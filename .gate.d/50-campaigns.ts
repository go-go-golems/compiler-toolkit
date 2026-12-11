// 50-campaigns.ts — the families that are not suites: Csmith as a campaign (run once at `pr` when a change reaches
// apps/c, the event table's `campaigns`), the timed benchmark run (the `timing` event, tools/bench/timing.sh), and two
// families the design wants that nothing runs yet (the simulation's scenarios use them).

import type { GateConfig } from '@go-go-golems/ctk-gate';
import { WASI_LIBC } from '#gate/lib.ts';

export default (g: GateConfig) => {
  // CTK-011's Csmith campaigns: random C programs compiled by ctk-c against gcc, a seed per item. Its runner is still
  // CTK-011's scripts/40-csmith.ts, so it is planned and reported, not submitted, until it has one here (`argv`)
  g.campaign({
    name: 'csmith',
    variant: 'engine=native',
    what: 'Csmith: random C programs, ctk-c against gcc, one seed per item',
    arch: ['x64'],
    jobs: 2,
    minutes: (2_000 * 0.9) / 60,
    timeout: 60,
    items: { prefix: 'seed', count: 2_000 },
    workspaces: ['apps/c'],
    needs: [`data:${WASI_LIBC}`],
    engine: 'native',
    maxItems: 50,
  });
  // the `timing` event (CTK-043): `tools/bench/uu.sh LABEL …` (or tools/bench-js/uu.sh) submits a request; its items are
  // the selection's workloads (tools/bench/timing.sh items: kernels one by one, programs by project, the JS workloads
  // one by one, `bench-js compile-time …` one item), listed by the client. The build runs once, a job on the gate's
  // cores of the host with timing slots, into ~/ctk-uu/timing/LABEL-TREE; then each item is a job of its own on a
  // timing slot (tools/uu/README.md: firm and elastic groups), timed by tools/uu/timed.sh from that build, and the items
  // measured so far are merged into ~/ctk-uu/results/LABEL.* after each one
  g.timing({
    name: 'bench/timed',
    what: "a timed tools/bench or tools/bench-js run: one item per workload, each on a timing slot of a host with `timing`",
    arch: ['x64', 'arm64'],
    jobs: 0,
    // a measure item: a workload's builds and rounds (CTK-043 design §2: medians of 7-80 s, the longest about 7.5 min)
    minutes: 2,
    timeout: 30,
    items: ['timed'],
    workspaces: ['tools/bench', 'tools/bench-js'],
    inputs: { paths: ['tools/uu/timed.sh', 'tools/uu/calib.c'], tools: ['node', 'cc', 'clang', 'gcc', 'make'] },
    needs: ['timing'],
    list: ['bash', 'tools/bench/timing.sh', 'items', '{args}'],
    // the JS set with its real programs (CTK-JS-016) built for 38 min (js016-before); its kernels for about 10
    build: { argv: ['bash', 'tools/bench/timing.sh', 'build', '{label}-{tree}', '{args}'], jobs: 1, minutes: 8, timeout: 90 },
    argv: ['bash', 'tools/bench/timing.sh', 'measure', '{label}', '{commit}', '{label}-{tree}', '{item}', '{args}'],
    results: { dir: 'ctk-uu/results', files: ['{label}.json', '{label}.md', '{label}.csv', '{label}.state.txt'], to: 'tools/bench/out/results' },
  });
  g.proposal({
    name: 'corpus/torture-build',
    what: "the torture corpus compiled once, before every engine's run (`after` ordering)",
    why: 'design §6.2: today each engine\'s suite compiles the corpus itself',
    arch: ['x64'],
    jobs: 4,
    minutes: 55 / 60,
    timeout: 20,
    items: ['build'],
    workspaces: ['apps/c'],
    needs: ['data:gcc-torture/gcc/testsuite/gcc.c-torture/execute', `data:${WASI_LIBC}`],
  });
  g.proposal({
    name: 'p4/spec',
    what: 'the spec suite on the ESP32-P4 board',
    why: 'design §1: the board as an exclusive resource of uu; the spec suite on the board is its first user',
    arch: ['x64'],
    jobs: 1,
    minutes: 9,
    timeout: 30,
    items: ['spec'],
    workspaces: ['apps/wasm'],
    needs: ['board:p4', 'data:spec'],
  });
};
