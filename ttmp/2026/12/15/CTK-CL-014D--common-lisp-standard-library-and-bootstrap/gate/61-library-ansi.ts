import type { GateConfig } from '@go-go-golems/ctk-gate'
import { ALL, at, NODE } from '#gate/lib.ts'

const ticket = 'ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap'
const streams = 'ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output'
const symbols = 'ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types'
const arrays = 'ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences'
const recovery = 'ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger'
const shared = 'ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs'
const history = 'ttmp/2026/12/13/CTK-CL-006--compile-common-lisp-strings-and-characters/sources/inventory.tsv'
const register = 'ttmp/2026/12/13/CTK-CL-004--inventory-the-complete-common-lisp-ansi-registry/scripts/02-register.lisp'
const coverage = 'ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites'
export default (g: GateConfig) => {
  for (const scope of ['standard-catalog', 'ansi-standard', 'ansi-iteration', 'ansi-cons', 'ansi-more', 'ansi-control', 'ansi-io-loop']) {
    const catalog = scope === 'standard-catalog'
    const name = 'cl/' + scope
    g.suite({
      name, what: catalog ? 'Register the standard library candidates without running any test body' : 'Check exact ordered packets of reviewed standard library originals against pinned SBCL observations',
      cwd: '.', argv: [...NODE, ticket + '/scripts/40-ansi-standard.mjs', '{thirdParty}', coverage, register, history, recovery, 'ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic', arrays, symbols, streams, catalog ? '--catalog' : scope],
      report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
      workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/run'],
      inputs: { paths: [ticket + '/scripts/40-*', ticket + '/scripts/11-iteration.mjs', ticket + '/scripts/12-io.mjs', ticket + '/scripts/23-names.mjs', ticket + '/scripts/22-originals.mjs', ticket + '/scripts/31-cons.mjs', ticket + '/scripts/32-places.mjs', streams + '/scripts/40-reference.lisp', recovery + '/sources/ansi-vm-cl0*.tsv',
        'ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/sources/numbers-results.tsv', arrays + '/sources/30-results.tsv', symbols + '/sources/40-results.tsv', streams + '/sources/40-results.tsv', shared, history, register, coverage + '/scripts/registry.lisp',
        coverage + '/sources/ansi-registry.json'], tools: ['node'], npm: true },
      expect: { ok: at(1) }, fetch: ['ctk-ansi-registry'], tiers: ALL,
    })
    g.join('test', { suites: [name], when: 'reached', strength: 'required', why: catalog ? 'Rebuild the reviewed manifest' : 'Validate standard library semantics against reviewed original forms' })
  }
}
