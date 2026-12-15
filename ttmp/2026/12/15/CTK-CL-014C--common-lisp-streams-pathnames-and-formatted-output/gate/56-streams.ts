import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output';
export default (g: GateConfig) => {
  g.suite({
    name: 'cl/file-cursor', what: 'Check positioned Unicode and binary operations across short reads',
    cwd: '.', argv: [...NODE, ticket + '/scripts/02-cursor.mjs'],
    report: 'exit', arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid'],
    inputs: { paths: [ticket + '/scripts/02-*'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['cl/file-cursor'], when: 'reached', strength: 'required',
    why: 'Exercise the CTK-CL-014C semantic boundary' });
};
