import type { GateConfig } from '@go-go-golems/ctk-gate'
import { ALL, at, NODE } from '#gate/lib.ts'

const ticket = 'ttmp/2026/12/14/CTK-CL-009--common-lisp-reader-and-printer'
const history = 'ttmp/2026/12/13/CTK-CL-006--compile-common-lisp-strings-and-characters/sources/inventory.tsv'
const register = 'ttmp/2026/12/13/CTK-CL-004--inventory-the-complete-common-lisp-ansi-registry/scripts/02-register.lisp'
const coverage = 'ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites'

export default (g: GateConfig) => {
  const name = 'cl/reader'
  g.suite({
    name, what: 'Replay the pinned ANSI registry as data through the world reader and printer',
    cwd: '.', argv: [...NODE, ticket + '/scripts/02-replay.mjs', '{thirdParty}', coverage, register, history],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid'],
    inputs: { paths: [ticket + '/scripts/**', history, register, coverage + '/scripts/registry.lisp',
      coverage + '/sources/ansi-registry.json'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, fetch: ['ctk-ansi-registry'], tiers: ALL,
  })
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Reader-only ANSI replay' })
}
