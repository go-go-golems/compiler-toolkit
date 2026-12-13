// Exercise JavaScript without fetching the C app's third-party cache.
import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  g.suite({
    name: 'task/workbench-js',
    what: 'Compile, inspect and run both JS fixtures through the workbench',
    cwd: 'apps/workbench',
    argv: [...NODE, '--test', 'test/js.test.ts'],
    report: 'node-test', arch: ['x64'], jobs: 1, minutes: 0.2, timeout: 5,
    workspaces: ['apps/workbench'],
    expect: { 'checks-off': at(4) }, tiers: ALL,
  });
  g.join('test', { suites: ['task/workbench-js'], when: 'reached', strength: 'required', why: 'CTK-WB-001 JS integration' });
};
