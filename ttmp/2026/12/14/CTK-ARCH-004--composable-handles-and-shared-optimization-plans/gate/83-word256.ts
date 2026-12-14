import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const file = 'ttmp/2026/12/14/CTK-ARCH-004--composable-handles-and-shared-optimization-plans/scripts/09-word256.mjs';
  const name = 'task/word256';
  const run = [...NODE, file].join(' ');
  g.suite({
    name, what: 'Word256 arithmetic, constant folding and replay in a non-Mid IR', cwd: '.',
    argv: ['bash', '-ec', run + ' && TK_CHECKS=1 ' + run], arch: ['x64'], report: 'exit',
    jobs: 1, minutes: 1, timeout: 10, workspaces: ['packages/toolkit'],
    inputs: { paths: [file], npm: true }, expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Check the new IR feasibility probe' });
};
