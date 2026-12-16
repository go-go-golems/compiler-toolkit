import type { GateConfig } from '@go-go-golems/ctk-gate'
import { ALL, at } from '#gate/lib.ts'

const script = 'ttmp/2026/12/15/CTK-CL-012--common-lisp-macro-expansion-and-compilation-phases/scripts/places-probe.lisp'

export default (g: GateConfig) => {
  const name = 'cl/places-oracle'
  g.suite({
    name, what: 'Check generalized assignment effects against SBCL',
    cwd: '.', argv: ['sbcl', '--noinform', '--disable-debugger', '--script', script],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 1,
    workspaces: ['apps/common-lisp'],
    inputs: { paths: [script], tools: [] },
    expect: { ok: at(1) }, tiers: ALL,
  })
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Inspect CL-012 place examples' })
}
