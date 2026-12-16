import type { GateConfig } from '@go-go-golems/ctk-gate'
import { ALL, at, NODE } from '#gate/lib.ts'

const ticket = 'ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic'
const recovery = 'ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger'
const shared = 'ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs'
const history = 'ttmp/2026/12/13/CTK-CL-006--compile-common-lisp-strings-and-characters/sources/inventory.tsv'
const register = 'ttmp/2026/12/13/CTK-CL-004--inventory-the-complete-common-lisp-ansi-registry/scripts/02-register.lisp'
const coverage = 'ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites'
export default (g: GateConfig) => {
  const name = 'cl/numbers'
  g.suite({
    name, what: 'Check exact ordered packets of reviewed numeric originals against pinned SBCL observations',
    cwd: '.', argv: [...NODE, ticket + '/scripts/30-numbers.mjs', '{thirdParty}', coverage, register, history, recovery],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid'],
    inputs: { paths: [ticket + '/scripts/30-*', recovery + '/sources/ansi-vm-cl0*.tsv',
      recovery + '/scripts/03-ansi-helper.lisp', shared, history, register, coverage + '/scripts/registry.lisp',
      coverage + '/sources/ansi-registry.json'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, fetch: ['ctk-ansi-registry'], tiers: ALL,
  })
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Validate numeric semantics against reviewed original forms' })
}
