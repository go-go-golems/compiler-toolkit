import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const run = [...NODE, '--test', 'test/languages.test.ts', 'test/typed.test.ts', 'test/pipeline.test.ts'].join(' ');
  g.suite({
    name: 'task/languages', what: 'Browser bundles, worker transport and independent execution',
    cwd: 'apps/workbench', argv: ['bash', '-ec', run + ' && TK_CHECKS=1 ' + run],
    report: 'node-test', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/workbench'],
    expect: { 'checks-off': at(15), 'checks-on': at(15) }, tiers: ALL,
  });
  g.join('test', { suites: ['task/languages'], when: 'reached', strength: 'required', why: 'Exercise browser routes without external C inputs' });
};
