import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation';
export default (g: GateConfig) => {
  for (const reference of [false, true]) {
    const name = reference ? 'cl/native-sbcl' : 'cl/native-policies';
    const what = reference ? 'Check all workload checksums in SBCL' : 'Compare VM, Wasm and four native policies including forced collection';
    g.suite({
      name, what, cwd: '.', argv: [...NODE, ticket + '/scripts/40-qualify.mjs', ...(reference ? ['--sbcl'] : [])],
      report: 'exit', arch: reference ? ['x64'] : ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 20,
      workspaces: ['apps/common-lisp', 'packages/run', 'packages/backend', 'packages/mid', 'packages/toolkit'],
      inputs: { paths: [ticket + '/scripts/40-*', 'apps/common-lisp/test/native-web.ts'], tools: NATIVE_TOOLS, npm: true },
      expect: { ok: at(1) }, tiers: ALL,
    });
    g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
  }
};
