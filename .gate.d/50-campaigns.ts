// 50-campaigns.ts — the families that are not suites: Csmith as a campaign (run once at `pr` when a change reaches
// apps/c, the event table's `campaigns`), the timed benchmark run (the `timing` event), and two families the design
// wants that nothing runs yet (the simulation's scenarios use them).

import type { GateConfig } from '@go-go-golems/ctk-gate';
import { WASI_LIBC } from '#gate/lib.ts';

/** the timed run of a timing request: build on a throughput core, then the timed run under tools/uu/timed.sh on uu's
 * reserved CPU (tools/uu/README.md); `tools/bench/uu.sh LABEL …` submits it (`npm run gate -- timing --label …`). The
 * one timing family runs either runner (gated takes one): tools/bench's, or with `bench-js` as the first argument
 * tools/bench-js's (the JS benchmarks, CTK-JS-008; `tools/bench-js/uu.sh LABEL …`), whose command line has the same shape;
 * `bench-js compile-time …` times the native compile itself on the timing CPU instead (CTK-JS-016: bench.ts compile-time,
 * no build before it) */
// the bench process's heap is 16 GB: one `build` of the real programs passes node's default (acorn-parse's profiled
// compile, CTK-JS-017 Track C)
// builds and program runs in the job's own work directory (removed when the job ends), not the tree's
// tools/bench/out: two timed runs of the same tree may run at once, one on each timing CPU (CTK-042, PR #42 review)
const TIMED = `set -euo pipefail
label=$1 commit=$2 work=$3/bench; shift 3
runner=tools/bench/bench.ts
if [ "\${1:-}" = bench-js ]; then runner=tools/bench-js/bench.ts; shift; fi
res=$HOME/ctk-uu/results/$label
n="node --conditions=ctk-source --stack-size=4000 --max-old-space-size=16384"
if [ "$runner" = tools/bench-js/bench.ts ] && [ "\${1:-}" = compile-time ]; then shift
  CTK_COMMIT=$commit CTK_GATED_TIMING=1 exec bash tools/uu/timed.sh "$res" $n $runner compile-time --work "$work" --label "$label" --out "$res.json" "$@"
fi
$n $runner build --work "$work" "$@"
CTK_COMMIT=$commit CTK_GATED_TIMING=1 bash tools/uu/timed.sh "$res" $n $runner run --no-build --work "$work" --label "$label" --out "$res.json" "$@"`;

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
  // the `timing` event: a run of tools/uu/timed.sh holding the reserved CPUs (CTK-029 phase 5); its cores are the
  // reserved timing CPUs, which the `timing` resource stands for: it takes none of the gate's
  g.timing({
    name: 'bench/timed',
    what: 'a timed tools/bench run on the reserved CPU of a host with `timing`',
    arch: ['x64', 'arm64'],
    jobs: 0,
    minutes: 6,
    // a full run (40 workloads, 3 builds, 5 rounds) takes about 36 minutes: 20 killed every one once (CTK-042); the JS
    // set with its real programs (CTK-JS-016) builds for longer
    timeout: 120,
    items: ['timed'],
    workspaces: ['tools/bench', 'tools/bench-js'],
    inputs: { paths: ['tools/uu/timed.sh', 'tools/uu/calib.c'], tools: ['node', 'cc', 'clang', 'gcc', 'make'] },
    needs: ['timing'],
    argv: ['bash', '-c', TIMED, 'timed', '{label}', '{commit}', '{work}', '{args}'],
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
