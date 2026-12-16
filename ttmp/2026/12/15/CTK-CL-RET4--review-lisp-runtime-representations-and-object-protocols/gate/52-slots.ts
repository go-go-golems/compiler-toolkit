import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols';
export default (g: GateConfig) => {
  const name = 'cl/ret4-slots', what = 'Exercise effective slots, live condition revisions and measurement checksums';
  g.suite({
    name, what, cwd: '.', argv: ['bash', '-ec', [
      NODE.join(' ') + ' ' + ticket + '/scripts/20-slots.mjs',
      NODE.join(' ') + ' ' + ticket + '/scripts/20-lifetime.mjs',
      ...['', 'TK_CHECKS=1 '].map(mode => mode + NODE.join(' ') + ' --test apps/common-lisp/test/condition-classes.test.ts'),
    ].join('\n')],
    report: 'exit', arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/run'],
    inputs: { paths: [ticket + '/scripts/20-slot*', ticket + '/scripts/20-lifetime.mjs', 'apps/common-lisp/test/condition-classes.test.ts'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
};
