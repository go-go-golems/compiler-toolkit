import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences';
export default (g: GateConfig) => {
  g.suite({
    name: 'cl/array-reference', what: 'Probe array specialization and displacement semantics against SBCL',
    cwd: '.', argv: [...NODE, ticket + '/scripts/01-reference.mjs'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid'],
    inputs: { paths: [ticket + '/scripts/01-*'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['cl/array-reference'], when: 'reached', strength: 'required',
    why: 'Exercise the CTK-CL-014A semantic boundary' });
};
