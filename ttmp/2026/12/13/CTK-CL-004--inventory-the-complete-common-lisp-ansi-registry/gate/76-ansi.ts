import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/13/CTK-CL-004--inventory-the-complete-common-lisp-ansi-registry';
const coverage = 'ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites';
const previous = 'ttmp/2026/12/13/CTK-CL-003--compile-common-lisp-source-and-lexical-bindings';
export default (g: GateConfig) => {
  const name = 'cl/coverage';
  g.suite({
    name, what: 'Classify every registered ANSI expression and verify supported source against SBCL',
    cwd: '.', argv: [...NODE, ticket + '/scripts/01-inventory.mjs', '{thirdParty}', coverage, previous],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/run'],
    inputs: { paths: [ticket + '/scripts/**', coverage + '/scripts/registry.lisp', coverage + '/sources/ansi-registry.json',
      previous + '/sources/ansi-output.txt'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, fetch: ['ctk-ansi-registry'], tiers: ALL,
  });
  for (const event of ['test', 'checkpoint'])
    g.join(event, { suites: [name], when: 'reached', strength: 'required', why: 'Check the full pinned Common Lisp registry' });
};
