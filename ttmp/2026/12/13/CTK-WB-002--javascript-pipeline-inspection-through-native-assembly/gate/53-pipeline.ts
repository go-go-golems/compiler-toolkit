import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  g.suite({
    name: 'task/pipeline', what: 'Trace Twice through the JS compiler and native output',
    cwd: 'apps/workbench', argv: [...NODE, '--test', 'test/pipeline.test.ts'],
    report: 'node-test', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/workbench'], expect: { 'checks-off': at(2) }, tiers: ALL,
  });
  g.suite({
    name: 'task/listing', what: 'Capture the JS IR and assembly layout in Chromium',
    cwd: '.', argv: [...NODE, 'ttmp/2026/12/13/CTK-WB-002--javascript-pipeline-inspection-through-native-assembly/scripts/listing.mjs'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/workbench'], expect: { ok: at(1) }, tiers: ALL,
    inputs: { unenforced: 'Local Chromium, built HTML file and screenshot output' },
  });
  g.join('test', {suites:['task/listing'],when:'reached',strength:'required',why:'Inspect the built page'});
  g.join('test', {suites:['task/pipeline'],when:'reached',strength:'required',why:'JS workbench capture and import'});
};
