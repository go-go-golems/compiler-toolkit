import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';
const ticket = 'ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap';

export default (g: GateConfig) => {
  const name = 'cl/loop';
  g.suite({
    name, what: 'LOOP graph, DO family and iteration effects against SBCL',
    cwd: '.', argv: [...NODE, ticket + '/scripts/10-loop.mjs'], report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid'],
    inputs: { paths: [ticket + '/scripts/10-*', 'apps/common-lisp/test/loop*.test.ts',
      'apps/common-lisp/test/format.test.ts', 'apps/common-lisp/test/world-strings.test.ts'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required',
    why: 'Check LOOP plans and their full result packets' });
};
