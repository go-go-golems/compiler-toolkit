import type { GateConfig } from '@go-go-golems/ctk-gate'
import { ALL, at, NODE } from '#gate/lib.ts'

const ticket = 'ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch'
const shared = 'ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs'
const history = 'ttmp/2026/12/13/CTK-CL-006--compile-common-lisp-strings-and-characters/sources/inventory.tsv'
const register = 'ttmp/2026/12/13/CTK-CL-004--inventory-the-complete-common-lisp-ansi-registry/scripts/02-register.lisp'
const coverage = 'ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites'

const reference = 'ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/scripts/40-reference.lisp'

export default (g: GateConfig) => {
  const name = 'cl/ansi-documentation'
  const what = 'Run all ANSI documentation clients with the complete standard symbol lists'
  g.suite({
    name, what, cwd: '.', argv: [...NODE, ticket + '/scripts/37-documentation.mjs', '{thirdParty}', coverage, register, history, reference],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/run'],
    inputs: { paths: [ticket + '/scripts/32-vm.mjs', ticket + '/scripts/37-*', shared, history, register,
      reference,
      coverage + '/scripts/registry.lisp', coverage + '/sources/ansi-registry.json'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, fetch: ['ctk-ansi-registry'], tiers: ALL,
  })
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what })
}
