import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output';
export default (g: GateConfig) => {
  const name = 'cl/reader';
  g.suite({
    name, what: 'Exercise recursive streaming reads and syntax with dynamic Lisp callbacks',
    cwd: '.', argv: [...NODE, ticket + '/scripts/10-reader.mjs'], report: 'exit', arch: ['x64'], jobs: 1,
    minutes: 1, timeout: 10, workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid'],
    inputs: { paths: [ticket + '/scripts/10-*', 'apps/common-lisp/test/reader*.test.ts'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Qualify streaming READ and readtable semantics' });
};
