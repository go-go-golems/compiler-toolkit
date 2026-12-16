import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const name = 'cl/review-boundaries', what = 'Compare the real boundary of native Scheme and Common Lisp before changing the protocol';
  const script = 'ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/scripts/00-boundaries.mjs';
  g.suite({
    name, what, cwd: '.', argv: [...NODE, script], report: 'exit',
    arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 15,
    workspaces: ['apps/common-lisp', 'apps/scheme', 'packages/run', 'packages/backend', 'packages/mid', 'packages/toolkit'],
    inputs: { paths: [script, 'ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/scripts/40-program.lisp'], tools: NATIVE_TOOLS, npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
};
