import type { GateConfig } from '@go-go-golems/ctk-gate'
import { ALL, at, NODE } from '#gate/lib.ts'

const ticket = 'ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation'
const history = 'ttmp/2026/12/13/CTK-CL-006--compile-common-lisp-strings-and-characters/sources/inventory.tsv'
const register = 'ttmp/2026/12/13/CTK-CL-004--inventory-the-complete-common-lisp-ansi-registry/scripts/02-register.lisp'
const coverage = 'ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites'

export default (g: GateConfig) => {
  const name = 'cl/vm-oracle'
  g.suite({
    name, what: 'Compare reviewed original expressions in isolated Sessions with the SBCL reference',
    cwd: '.', argv: [...NODE, ticket + '/scripts/04-differential.mjs', '{thirdParty}', coverage, register, history],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid'],
    inputs: { paths: [ticket + '/scripts/**', ticket + '/sources/vm-fixed-set.tsv', history, register, coverage + '/scripts/registry.lisp',
      coverage + '/sources/ansi-registry.json'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, fetch: ['ctk-ansi-registry'], tiers: ALL,
  })
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Reviewed bytecode execution against ANSI observations' })
}
