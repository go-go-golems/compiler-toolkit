import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic';
export default (g: GateConfig) => {
  const name = 'cl/real';
  g.suite({
    name, what: 'Check finite real operations, quotient packets and reference float conventions',
    cwd: '.', argv: [...NODE, ticket + '/scripts/10-real.mjs'], report: 'exit', arch: ['x64'], jobs: 1,
    minutes: 1, timeout: 10, workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid'],
    inputs: { paths: [ticket + '/scripts/10-*'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Probe real arithmetic and paired results' });
};
