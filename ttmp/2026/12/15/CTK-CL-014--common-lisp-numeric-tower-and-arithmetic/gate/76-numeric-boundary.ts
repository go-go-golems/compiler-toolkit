import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic';
export default (g: GateConfig) => {
  const name = 'cl/numeric-boundary';
  g.suite({
    name, what: 'Inspect and compare the numeric representation and language boundary',
    cwd: '.', argv: [...NODE, ticket + '/scripts/01-boundary.mjs'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid'],
    inputs: { paths: [ticket + '/scripts/01-*'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  const quotients = 'cl/quotients';
  g.suite({
    name: quotients, what: 'Check quotient rules on a signed parity and midpoint matrix',
    cwd: '.', argv: [...NODE, ticket + '/scripts/02-quotients.mjs'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid'],
    inputs: { paths: [ticket + '/scripts/02-*'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name, quotients], when: 'reached', strength: 'required', why: 'Inspect arithmetic and reading at the language boundary' });
};
