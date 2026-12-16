import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation';
export default (g: GateConfig) => {
  const name = 'cl/flow-observe', what = 'Compare actual packet depth, lexical order and transfers to the static flow';
  const script = ticket + '/scripts/21-activation-observer.mjs';
  g.suite({
    name, what, cwd: '.', argv: [...NODE, script],
    report: 'exit', arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 20,
    workspaces: ['apps/common-lisp', 'packages/run', 'packages/backend', 'packages/mid', 'packages/toolkit'],
    inputs: { paths: [script, 'apps/common-lisp/examples/*.lisp'], tools: NATIVE_TOOLS, npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
};
