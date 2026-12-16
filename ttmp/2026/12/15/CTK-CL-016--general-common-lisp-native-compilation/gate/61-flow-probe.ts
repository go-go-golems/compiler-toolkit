import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const script = 'ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/scripts/20-flow-probe.mjs';
export default (g: GateConfig) => {
  const name = 'cl/flow-probe', what = 'Check backward propagation through a loop and a separate resume entry';
  g.suite({
    name, what, cwd: '.', argv: [...NODE, script],
    report: 'exit', arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['packages/toolkit'],
    inputs: { paths: [script], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
};
