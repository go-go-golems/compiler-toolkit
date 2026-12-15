import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch';
export default (g: GateConfig) => {
  g.suite({
    name: 'cl/class-probe', what: 'Check the CLOS source example and class identity after detachment on SBCL',
    cwd: '.', argv: [...NODE, ticket + '/scripts/01-class.mjs'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/run'],
    inputs: { paths: [ticket + '/scripts/01-*'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['cl/class-probe'], when: 'reached', strength: 'required',
    why: 'Exercise the CTK-CL-015 semantic boundary' });
};
