import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
export { workspaces } from '../../CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/gate/50-scalar.ts';
import { workspaces } from '../../CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/gate/50-scalar.ts';

export const scripts = 'ttmp/2026/12/16/CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/scripts/';
export default (g: GateConfig) => {
  const name = 'cl/helpers', what = 'Prove binding visibility and scalar substitution in the presence of runtime edits';
  const files = ['test/linkage.test.ts','test/native-helpers.test.ts','test/native-loop.test.ts','test/native-sites.test.ts'];
  const command = [...NODE,'--test','--test-concurrency=1',...files].join(' ');
  // Two linkage, thirteen helper, eleven private loop and one verifier test.
  g.suite({
    name, what, cwd:'apps/common-lisp', report:'node-test',
    argv:['bash','-ec',command+'\nTK_CHECKS=1 '+command],
    arch:['x64','arm64'], jobs:1, minutes:2, timeout:10, workspaces,
    inputs:{tools:NATIVE_TOOLS,npm:true}, tiers:ALL,
    expect:{'checks-off':at(27),'checks-on':at(27)},
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
};
