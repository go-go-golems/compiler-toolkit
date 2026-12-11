// 95-x64-mostly.ts — CTK-JS-017 Track A's final checkpoint, linked for that request only (`npm run gate -- link
// $T/gate-track-a`, then `unlink`). The brief: one checkpoint limited to the reached suites, x86-64 only, with a few
// real-world C suites. Track A has AArch64 code of its own (umulh/smulh selection), so two cheap AArch64 items stay:
// test/apps/wasm (its test/divide.test.ts runs the division rule natively on the machine's backend) and bench (the C
// kernels' checksums, ctkc's divisions included). Every other reached suite keeps its x64 column. Loaded after every
// suite's definition (95).
import type { GateConfig } from '@go-go-golems/ctk-gate';

const BOTH = new Set(['test/apps/wasm', 'bench']);

export default (g: GateConfig) => {
  for (const name of ['test/apps/js', 'ladder/js', 'spec/native', 'bench-js', 'stress/js-gc', 'bench-js-programs'])
    if (!BOTH.has(name)) g.suite.replace(name, s => ({ ...s, arch: s.arch.filter(a => a === 'x64') }));
};
