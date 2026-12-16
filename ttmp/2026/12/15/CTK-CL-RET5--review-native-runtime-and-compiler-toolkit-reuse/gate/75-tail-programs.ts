import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const name = 'cl/tail-programs', what = 'Execute optimized and serialized direct and indirect tail transfers after renumbering';
  const script = 'ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/scripts/43-tail-programs.mjs';
  g.suite({
    name, what, cwd: '.', argv: [...NODE, script], report: 'exit',
    arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['packages/mid', 'packages/toolkit', 'packages/run', 'packages/backend'],
    inputs: { paths: [script], tools: NATIVE_TOOLS, npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
};
