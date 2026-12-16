import type { GateConfig } from '@go-go-golems/ctk-gate'
import { ALL, at, NODE } from '#gate/lib.ts'

const ticket = 'ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output'
const symbols = 'ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types'
const arrays = 'ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences'
const recovery = 'ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger'
const shared = 'ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs'
const history = 'ttmp/2026/12/13/CTK-CL-006--compile-common-lisp-strings-and-characters/sources/inventory.tsv'
const register = 'ttmp/2026/12/13/CTK-CL-004--inventory-the-complete-common-lisp-ansi-registry/scripts/02-register.lisp'
const coverage = 'ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites'
export default (g: GateConfig) => {
  for (const catalog of [false, true]) {
    const name = catalog ? 'cl/io-catalog' : 'cl/ansi-io'
    g.suite({
      name, what: catalog ? 'Register five chapters without running any test body' : 'Check exact ordered packets of reviewed stream, pathname, file, reader and printer originals against pinned SBCL observations',
      cwd: '.', argv: [...NODE, ticket + '/scripts/40-ansi-io.mjs', '{thirdParty}', coverage, register, history, recovery, 'ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic', arrays, symbols, ...(catalog ? ['--catalog'] : [])],
      report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
      workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/run'],
      inputs: { paths: [ticket + '/scripts/40-*', recovery + '/sources/ansi-vm-cl0*.tsv',
        'ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/sources/numbers-results.tsv', arrays + '/sources/30-results.tsv', symbols + '/sources/40-results.tsv', shared, history, register, coverage + '/scripts/registry.lisp',
        coverage + '/sources/ansi-registry.json'], tools: ['node'], npm: true },
      expect: { ok: at(1) }, fetch: ['ctk-ansi-registry'], tiers: ALL,
    })
    g.join('test', { suites: [name], when: 'reached', strength: 'required', why: catalog ? 'Rebuild the reviewed manifest' : 'Validate stream, pathname, file, reader and printer semantics against reviewed original forms' })
  }
}
