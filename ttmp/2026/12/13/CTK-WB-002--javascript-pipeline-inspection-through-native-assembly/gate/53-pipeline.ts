import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  g.suite({
    name: 'task/pipeline', what: 'Trace Twice through the JS compiler and native output',
    cwd: 'apps/workbench', argv: [...NODE, '--test', 'test/pipeline.test.ts'],
    report: 'node-test', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/workbench'], expect: { 'checks-off': at(1) }, tiers: ALL,
  });
  g.join('test', {suites:['task/pipeline'],when:'reached',strength:'required',why:'JS workbench capture and import'});
};
