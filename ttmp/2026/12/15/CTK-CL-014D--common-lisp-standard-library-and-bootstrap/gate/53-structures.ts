import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap';
export default (g: GateConfig) => {
  const name = 'cl/struct';
  g.suite({
    name, what: 'Exercise structure definitions in the compiler, reader and printer',
    cwd: '.', argv: [...NODE, ticket + '/scripts/20-structures.mjs'], report: 'exit', arch: ['x64'], jobs: 1,
    minutes: 1, timeout: 10, workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid'],
    inputs: { paths: [ticket + '/scripts/20-*', 'apps/common-lisp/test/structure*.test.ts'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Verify structures and BOA constructors' });
};
