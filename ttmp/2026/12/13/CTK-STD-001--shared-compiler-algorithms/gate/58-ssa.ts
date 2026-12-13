import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const run = [...NODE, '--test', 'test/ssa.test.ts', 'test/gcroots-precise.test.ts'].join(' ');
  g.suite({
    name: 'task/ssa', what: 'SSA construction, moving roots and repair after collection',
    cwd: 'packages/mid', argv: ['bash', '-ec', run + ' && TK_CHECKS=1 ' + run],
    report: 'node-test', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['packages/mid'],
    expect: { 'checks-off': at(14), 'checks-on': at(14) }, tiers: ALL,
  });
  g.join('test', { suites: ['task/ssa'], when: 'reached', strength: 'required', why: 'Both uses of shared variable SSA in Mid' });
};
