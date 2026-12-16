import type { GateConfig } from '@go-go-golems/ctk-gate'
import { ALL, at, NODE } from '#gate/lib.ts'

const ticket = 'ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch'
const shared = 'ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs'
const history = 'ttmp/2026/12/13/CTK-CL-006--compile-common-lisp-strings-and-characters/sources/inventory.tsv'
const register = 'ttmp/2026/12/13/CTK-CL-004--inventory-the-complete-common-lisp-ansi-registry/scripts/02-register.lisp'
const coverage = 'ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites'

export default (g: GateConfig) => {
  for (const [mode, what] of [
    ['object-catalog', 'Register object cases and inspect syntax without executing test bodies'],
    ['object-reference', 'Prove each source and run the complete object chapter against SBCL'],
    ['object-fixtures', 'Probe the upstream RT registration code, ANSI helpers and full universe in a VM session'],
    ['ansi-objects', 'Compare all 805 ANSI object registrations in one RT database against SBCL'],
  ]) {
    const name = 'cl/' + mode
    g.suite({
      name, what, cwd: '.', argv: [...NODE, ticket + '/scripts/30-objects.mjs', '{thirdParty}', coverage, register, history, mode],
      report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
      workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/run'],
      inputs: { paths: [ticket + '/scripts/30-*', ticket + '/scripts/31-*', ticket + '/scripts/32-*', ticket + '/scripts/33-*', shared, history, register, coverage + '/scripts/registry.lisp',
        coverage + '/sources/ansi-registry.json'], tools: ['node'], npm: true },
      expect: { ok: at(1) }, fetch: ['ctk-ansi-registry'], tiers: ALL,
    })
    g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what })
  }
}
