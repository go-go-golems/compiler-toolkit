import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation';
export default (g: GateConfig) => {
  const name = 'cl/window-image-probe', what = 'Load a runtime-free Mid leaf locally and release all mappings';
  g.suite({
    name, what, cwd: '.', argv: [...NODE, ticket + '/scripts/10-image.mjs'],
    report: 'exit', arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['packages/run', 'packages/backend', 'packages/mid', 'packages/toolkit'],
    inputs: { paths: [ticket + '/scripts/10-image.*'], tools: ['node', 'cc'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
};
