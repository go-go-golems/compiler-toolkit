import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries';
export default (g: GateConfig) => {
  const name = 'cl/owners';
  g.suite({
    name, what: 'Observe runtime reachability across compilation, errors and repeated fresh loads',
    cwd: '.', argv: [...NODE, ticket + '/scripts/01-owners.mjs'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid'],
    inputs: { paths: [ticket + '/scripts/01-owners.mjs'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Keep compilation lifetimes bounded' });
};
