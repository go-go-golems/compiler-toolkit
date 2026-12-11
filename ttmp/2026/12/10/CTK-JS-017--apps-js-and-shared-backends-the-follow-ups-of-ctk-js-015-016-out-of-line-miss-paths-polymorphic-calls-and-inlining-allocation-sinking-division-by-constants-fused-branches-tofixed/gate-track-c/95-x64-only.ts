// 95-x64-only.ts — CTK-JS-017 Track C's final checkpoint on x86-64 alone, linked as .gate.d/95-x64-only.local.ts for
// that request only. The coordinator's brief (2026-12-10): "x86-64 only, native only". Track C changes apps/js only
// (tjs passes, its lowering, runtime rtq), which both native backends compile alike. The checkpoint's CLI has no
// architecture filter, so the suites the change reaches keep their x64 column here. Loaded after every suite (95).
import type { GateConfig } from '@go-go-golems/ctk-gate';

const REACHED = ['test/apps/js', 'test/tools/bench-js', 'typecheck/apps/js', 'typecheck/tools/bench-js', 'ladder/js', 'bench-js', 'stress/js-gc', 'bench-js-programs'];

export default (g: GateConfig) => {
  for (const name of REACHED) g.suite.replace(name, s => ({ ...s, arch: s.arch.filter(a => a === 'x64') }));
};
