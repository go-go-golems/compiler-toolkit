import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols';
export default (g: GateConfig) => {
  g.suite({
    name: 'cl/reentrant-slots', what: 'Preserve the target of in-progress writes when a Lisp callback permutes slot order',
    cwd: '.', argv: [...NODE, ticket + '/scripts/32-reentrant-slots.mjs'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp','packages/toolkit','packages/mid','packages/run'],
    inputs: { paths: [ticket + '/scripts/32-*'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.suite({
    name: 'cl/ret4-classes', what: 'Exercise class initialization, reentrant checks and obsolete records under collection',
    cwd: '.', argv: ['bash', '-ec', ['', 'TK_CHECKS=1 '].map(mode =>
      mode + NODE.join(' ') + ' --test apps/common-lisp/test/classes.test.ts').join('\n')],
    report: 'exit', arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/run'],
    inputs: { paths: ['apps/common-lisp/test/classes.test.ts'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['cl/reentrant-slots', 'cl/ret4-classes'], when: 'reached', strength: 'required', why: 'Preserve the target of in-progress writes when a Lisp callback permutes slot order' });
};
