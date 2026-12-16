import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types';
export default (g: GateConfig) => {
  const name = 'cl/types';
  g.suite({
    name, what: 'Verify type relationships and derived specifiers against SBCL',
    cwd: '.', argv: [...NODE, ticket + '/scripts/30-types.mjs'], report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid'],
    inputs: { paths: [ticket + '/scripts/30-*', 'apps/common-lisp/test/types*.test.ts'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Validate type algebra, alias expansion and callback lifetimes' });
};
