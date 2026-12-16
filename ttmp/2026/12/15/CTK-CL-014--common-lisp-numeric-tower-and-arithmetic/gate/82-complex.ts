import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic';
export default (g: GateConfig) => {
  const name = 'cl/complex';
  g.suite({
    name, what: 'Verify elementary functions and complex cuts against exact identities and SBCL',
    cwd: '.', argv: [...NODE, ticket + '/scripts/20-complex.mjs'], report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid'],
    inputs: { paths: [ticket + '/scripts/20-*', 'apps/common-lisp/test/complex.test.ts'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Measure complex branch and precision behavior' });
};
