// Isolate adapter and bundle validation from the C third-party archives during local iteration.
import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const run = [...NODE, '--test', 'test/typed.test.ts'].join(' ');
  g.suite({
    name: 'task/typed-lab', what: 'Typed worker and browser bundle',
    cwd: 'apps/workbench', argv: ['bash', '-ec', run + ' && TK_CHECKS=1 ' + run],
    report: 'node-test', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/workbench'],
    expect: { 'checks-off': at(4), 'checks-on': at(4) }, tiers: ALL,
  });
  g.join('test', { suites: ['task/typed-lab'], when: 'reached', strength: 'required', why: 'Typed laboratory browser integration' });
};
