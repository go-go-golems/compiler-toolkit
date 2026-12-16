import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const scripts = 'ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/scripts/';
export default (g: GateConfig) => {
  const runs = [
    ['cl/mid-dispatch', 'Compare native entry table and branch-chain size on WebAssembly', scripts + '30-mid-dispatch.mjs'],
    ['cl/mid-packets', 'Count Mid memory operations and emitted instructions across representative native Lisp regions',
      scripts + '31-mid-packets.mjs'],
  ];
  for (const [name, what, probe] of runs) {
    g.suite({
      name, what, cwd: '.', argv: [...NODE, probe],
      report: 'exit', arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 10,
      workspaces: ['apps/common-lisp', 'packages/run', 'packages/backend', 'packages/mid', 'packages/toolkit'],
      inputs: { paths: [probe], tools: ['node'], npm: true },
      expect: { ok: at(1) }, tiers: ALL,
    });
    g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
  }
};
