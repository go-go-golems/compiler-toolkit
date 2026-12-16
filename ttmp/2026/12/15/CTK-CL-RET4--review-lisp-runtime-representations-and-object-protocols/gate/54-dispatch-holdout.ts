import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols';
export default (g: GateConfig) => {
  g.suite({
    name: 'cl/dispatch-reentry', what: 'Compare recursive method order and state across worlds with SBCL',
    cwd: '.', argv: [...NODE, ticket + '/scripts/31-holdout.mjs'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp','packages/toolkit','packages/mid','packages/run'],
    inputs: { paths: [ticket + '/scripts/31-*'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['cl/dispatch-reentry'], when: 'reached', strength: 'required', why: 'Compare recursive method order and state across worlds with SBCL' });
};
