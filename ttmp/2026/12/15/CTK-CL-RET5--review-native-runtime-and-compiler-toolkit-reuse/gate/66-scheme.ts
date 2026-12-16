import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const name = 'cl/scheme-roots', what = 'Measure precise roots through live Scheme calls and tail transfers';
  const script = 'ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/scripts/11-scheme-publication.mjs';
  g.suite({
    name, what, cwd: '.', argv: [...NODE, script], report: 'exit',
    arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 15,
    workspaces: ['apps/scheme', 'packages/run', 'packages/mid', 'packages/backend', 'packages/toolkit'],
    inputs: { paths: [script, 'ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/scripts/12-programs.mjs'], tools: NATIVE_TOOLS, npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
};
