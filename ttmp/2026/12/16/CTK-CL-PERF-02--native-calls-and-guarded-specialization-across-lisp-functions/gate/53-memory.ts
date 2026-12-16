import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS } from '#gate/lib.ts';
import { scripts, workspaces } from './50-helpers.ts';

export default (g: GateConfig) => {
  const name = 'cl/helper-memory', what = 'Compare fixed work and larger batches with and without private scalar calls';
  const paths = [scripts+'07-memory.py',scripts+'03-paired.py',
    'ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/03-*',
    'ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/scripts/41-*',
    'ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/scripts/40-program.lisp'];
  g.suite({
    name,what,cwd:'.',argv:['python3',scripts+'07-memory.py'],report:'exit',
    arch:['x64','arm64'],jobs:1,minutes:2,timeout:10,workspaces,
    inputs:{paths,tools:NATIVE_TOOLS,npm:true},expect:{ok:at(1)},tiers:ALL,
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
};
