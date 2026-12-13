import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const scripts = 'ttmp/2026/12/13/CTK-WB-001--workbench-for-multiple-languages/scripts';
export default (g: GateConfig) => {
  g.suite({
    name: 'task/js-rv32', what: 'Trace Twice from JS through whole-program lowering to RV32 assembly',
    cwd: '.', argv: [...NODE, scripts + '/01-js-rv32.mjs'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 5,
    workspaces: ['apps/js','apps/workbench'], inputs: {paths: [scripts + '/**','apps/js/runtime/**'],tools:['node']},
    expect: {ok:at(1)}, tiers: ALL,
  });
  g.join('test',{suites:['task/js-rv32'],when:'reached',strength:'required',why:'JS workbench feasibility'});
};
