import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types';
export default (g: GateConfig) => {
  g.suite({
    name: 'cl/identity-integration', what: 'Test file bindings, readtables and namespace consumers',
    cwd: '.', argv: [...NODE, ticket + '/scripts/02-integration.mjs'],
    report: 'exit', arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid'],
    inputs: { paths: [ticket + '/scripts/02-*'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['cl/identity-integration'], when: 'reached', strength: 'required',
    why: 'Exercise the CTK-CL-014B semantic boundary' });
};
