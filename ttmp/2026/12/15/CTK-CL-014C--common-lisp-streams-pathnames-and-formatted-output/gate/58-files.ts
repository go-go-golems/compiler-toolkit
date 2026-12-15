import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output';
export default (g: GateConfig) => {
  g.suite({
    name: 'cl/files', what: 'Check physical and logical paths, two providers and SBCL',
    cwd: '.', argv: [...NODE, ticket + '/scripts/20-files.mjs'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/run'],
    inputs: { paths: [ticket + '/scripts/20-*', 'apps/common-lisp/test/files*.test.ts', 'apps/common-lisp/test/pathnames*.test.ts'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['cl/files'], when: 'reached', strength: 'required',
    why: 'Exercise the CTK-CL-014C semantic boundary' });
};
