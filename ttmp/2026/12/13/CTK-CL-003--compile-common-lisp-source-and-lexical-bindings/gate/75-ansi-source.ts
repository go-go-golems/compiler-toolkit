import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

// Link the CTK-COVERAGE-001 gate as well for the pinned archive fetch.
const ticket = 'ttmp/2026/12/13/CTK-CL-003--compile-common-lisp-source-and-lexical-bindings';
export default (g: GateConfig) => {
  const name = 'cl/source';
  g.suite({
    name, what: 'Compile original ANSI source and compare all result words with SBCL',
    cwd: '.', argv: [...NODE, ticket + '/scripts/01-ansi.mjs', '{thirdParty}'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/run'],
    inputs: { paths: [ticket + '/scripts/**', 'apps/common-lisp/test/ansi.ts'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, fetch: ['ctk-ansi-registry'], tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Compare original ANSI source forms' });
};
