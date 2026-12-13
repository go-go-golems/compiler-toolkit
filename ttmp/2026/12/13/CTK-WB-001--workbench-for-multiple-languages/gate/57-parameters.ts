import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const run = [...NODE, '--test', 'test/pipeline.test.ts'].join(' ');
  g.suite({
    name: 'task/parameters', what: 'Native traces for a cold and a hot call, decoding and reuse',
    cwd: 'apps/workbench', argv: ['bash', '-ec', run + ' && TK_CHECKS=1 ' + run],
    report: 'node-test', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/workbench'], inputs: { paths: ['apps/workbench/projects/js/**'] },
    expect: { 'checks-off': at(3), 'checks-on': at(3) }, tiers: ALL,
  });
  g.join('test', { suites: ['task/parameters'], when: 'reached', strength: 'required', why: 'Inspector settings and data-only captures' });
};
