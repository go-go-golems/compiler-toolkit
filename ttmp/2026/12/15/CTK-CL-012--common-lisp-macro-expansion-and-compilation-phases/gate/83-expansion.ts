import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-012--common-lisp-macro-expansion-and-compilation-phases';

export default (g: GateConfig) => {
  const name = 'cl/expansion';
  g.suite({
    name, what: 'Compare evaluation, file compilation and loading with fresh SBCL processes',
    cwd: '.', argv: [...NODE, ticket + '/scripts/01-phases.mjs'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid'],
    inputs: { paths: [ticket + '/scripts/01-phases.mjs'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required',
    why: 'Verify macro effects separately for each phase and destination world' });
};
