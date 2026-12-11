// 94-timing-heap.ts — CTK-JS-017 Track A's timed runs: the timing family's node with a 12 GB heap. One
// `bench.ts build` process builds every workload of a JS run, and since CTK-JS-015 its heap passes node's default 4 GB
// (uu r3563, bling js017a-bling-before: "JavaScript heap out of memory" after the kernels and five programs; bling's
// acorn-parse build alone, js017a-bling-before-p). Linked (`npm run gate -- link $T/gate-track-a`) only for the timing
// requests; the runs' results do not depend on the build process's heap.
import type { GateConfig } from '@go-go-golems/ctk-gate';

export default (g: GateConfig) => {
  g.timing.replace('bench/timed', t => ({
    ...t,
    argv: t.argv.map(a => a.replace('n="node --conditions=ctk-source --stack-size=4000"', 'n="node --conditions=ctk-source --stack-size=4000 --max-old-space-size=12288"')),
  }));
};
