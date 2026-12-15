import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap';
const shared = 'ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs'
const history = 'ttmp/2026/12/13/CTK-CL-006--compile-common-lisp-strings-and-characters/sources/inventory.tsv'
const register = 'ttmp/2026/12/13/CTK-CL-004--inventory-the-complete-common-lisp-ansi-registry/scripts/02-register.lisp'
const coverage = 'ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites'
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
  const generated = 'cl/struct-generated';
  g.suite({
    name: generated, what: 'Verify expansion provenance and execute paired generated ANSI structure forms',
    cwd: '.', argv: [...NODE, ticket + '/scripts/21-generated.mjs', '{thirdParty}', coverage, register, history],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid'],
    inputs: { paths: [ticket + '/scripts/21-*', shared, history, register, coverage + '/scripts/registry.lisp',
      coverage + '/sources/ansi-registry.json'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, fetch: ['ctk-ansi-registry'], tiers: ALL,
  });
  g.join('test', { suites: [generated], when: 'reached', strength: 'required', why: 'Verify paired generated structure cases' });
};
