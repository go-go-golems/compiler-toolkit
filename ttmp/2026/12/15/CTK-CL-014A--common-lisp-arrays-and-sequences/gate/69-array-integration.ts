import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences';
export default (g: GateConfig) => {
  g.suite({
    name: 'cl/array-integration', what: 'Test iteration, logical arrays, reader and compiled literals',
    cwd: '.', argv: [...NODE, ticket + '/scripts/02-integration.mjs'],
    report: 'exit', arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid'],
    inputs: { paths: [ticket + '/scripts/02-*'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['cl/array-integration'], when: 'reached', strength: 'required',
    why: 'Exercise the CTK-CL-014A semantic boundary' });
};
