import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch';
export default (g: GateConfig) => {
  g.suite({
    name: 'cl/object-print', what: 'Qualify generic printer and description protocols against SBCL and stream regressions',
    cwd: '.', argv: [...NODE, ticket + '/scripts/12-print.mjs'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/run'],
    inputs: { paths: [ticket + '/scripts/12-print.mjs', 'apps/common-lisp/test/printing*.ts',
      'apps/common-lisp/test/format.test.ts', 'apps/common-lisp/test/recovery.test.ts'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['cl/object-print'], when: 'reached', strength: 'required', why: 'Verify generic output in a live session' });
  for (const name of ['cl/classes-reference', 'cl/classes', 'cl/class-transitions']) {
    const reference = name === 'cl/classes-reference';
    const transitions = name === 'cl/class-transitions';
    const script = transitions ? '/scripts/11-transitions.mjs' : '/scripts/10-classes.mjs';
    g.suite({
      name, what: transitions ? 'Check allocation and boundness across all standard instance transitions'
        : reference ? 'Probe SBCL instance protocol observations' : 'Qualify layouts, migration, slots and initialization with SBCL',
      cwd: '.', argv: [...NODE, ticket + script, ...(reference ? ['reference'] : [])],
      report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
      workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/run'],
      inputs: { paths: [ticket + '/scripts/10-classes.*', ticket + '/scripts/11-transitions.mjs', 'apps/common-lisp/test/classes*.test.ts'], tools: ['node'], npm: true },
      expect: { ok: at(1) }, tiers: ALL,
    });
    g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Verify CTK-CL-015 standard instance semantics' });
  }
};
