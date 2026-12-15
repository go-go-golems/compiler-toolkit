import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output';
export default (g: GateConfig) => {
  g.suite({
    name: 'cl/stream-reference', what: 'Record SBCL stream, pathname, reader and FORMAT expectations and exercise provider operations',
    cwd: '.', argv: [...NODE, ticket + '/scripts/01-probe.mjs'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/run'],
    inputs: { paths: [ticket + '/scripts/01-*'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['cl/stream-reference'], when: 'reached', strength: 'required',
    why: 'Exercise the CTK-CL-014C semantic boundary' });
};
