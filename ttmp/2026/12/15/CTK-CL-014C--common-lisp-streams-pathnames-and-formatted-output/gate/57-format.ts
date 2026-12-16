import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';
const ticket = 'ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output';

export default (g: GateConfig) => {
  const name = 'cl/format';
  g.suite({
    name, what: 'FORMAT source plans, printer controls and pretty output against SBCL',
    cwd: '.', argv: [...NODE, ticket + '/scripts/30-format.mjs'], report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid'],
    inputs: { paths: [ticket + '/scripts/30-*', 'apps/common-lisp/test/format*.test.ts'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required',
    why: 'Qualify structured formatting and capture output independent of file operations' });
};
