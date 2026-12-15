import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences';
export default (g: GateConfig) => {
  const name = 'cl/sequences';
  g.suite({
    name, what: 'Verify sequence bounds, direction and callbacks against SBCL',
    cwd: '.', argv: [...NODE, ticket + '/scripts/20-sequences.mjs'], report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid'],
    inputs: { paths: [ticket + '/scripts/20-*', 'apps/common-lisp/test/sequences*.test.ts'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Validate sequence assertions and interactions with Lisp calls' });
};
