import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

const scripts = 'ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/scripts/';
const workspaces = ['apps/common-lisp', 'apps/scheme', 'packages/run', 'packages/backend', 'packages/mid', 'packages/toolkit'];

export default (g: GateConfig) => {
  const name = 'cl/stable-homes', what = 'Check stable physical homes on real Scheme and Common Lisp programs';
  g.suite({
    name, what, cwd: '.', argv: [...NODE, scripts + '30-probe.mjs'], report: 'exit',
    arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 15, workspaces,
    inputs: { paths: [scripts + '30-*.mjs'], tools: NATIVE_TOOLS, npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
};
