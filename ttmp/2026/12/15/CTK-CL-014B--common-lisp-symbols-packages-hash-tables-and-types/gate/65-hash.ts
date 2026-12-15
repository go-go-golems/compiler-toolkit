import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types';
export default (g: GateConfig) => {
  g.suite({
    name: 'cl/hash-tables', what: 'Check structural hashing, collisions, growth and table iteration',
    cwd: '.', argv: [...NODE, ticket + '/scripts/20-hash.mjs'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid'],
    inputs: { paths: [ticket + '/scripts/20-*', 'apps/common-lisp/test/hash-tables.test.ts'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['cl/hash-tables'], when: 'reached', strength: 'required',
    why: 'Exercise CTK-CL-014B hash tables against SBCL' });
};
