import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types';
export default (g: GateConfig) => {
  const name = 'cl/packages';
  g.suite({
    name, what: 'Check package mutation and symbol identities in independent Lisp worlds',
    cwd: '.', argv: [...NODE, ticket + '/scripts/10-packages.mjs'], report: 'exit', arch: ['x64'], jobs: 1,
    minutes: 1, timeout: 10, workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid'],
    inputs: { paths: [ticket + '/scripts/10-*', 'apps/common-lisp/test/packages.test.ts'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Qualify package and symbol semantics' });
};
