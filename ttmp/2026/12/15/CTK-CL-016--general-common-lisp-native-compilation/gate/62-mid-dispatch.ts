import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const probe = 'ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/scripts/30-mid-dispatch.mjs';
export default (g: GateConfig) => {
  const name = 'cl/mid-dispatch', what = 'Compare native entry table and branch-chain size on WebAssembly';
  g.suite({
    name, what, cwd: '.', argv: [...NODE, probe],
    report: 'exit', arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/run', 'packages/backend', 'packages/mid', 'packages/toolkit'],
    inputs: { paths: [probe], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
};
