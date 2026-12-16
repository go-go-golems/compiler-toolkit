import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE, NATIVE_TOOLS } from '#gate/lib.ts';

export const scripts = 'ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/';
export const workspaces = ['apps/common-lisp','packages/run','packages/toolkit','packages/mid','packages/backend'];
export default (g: GateConfig) => {
  for (const baseline of [true,false]) {
    const name = baseline ? 'cl/scalar-probe' : 'cl/scalar-lowered';
    const what = 'Map checked arithmetic loop bytecode and count actual requests';
    g.suite({
      name,what,cwd:'.',report:'exit',argv:[...NODE,scripts+'00-scalar.mjs',...(baseline ? ['--ordinary'] : [])],
      arch:['x64'],jobs:1,minutes:1,timeout:5,workspaces,
      inputs:{paths:[scripts+'00-scalar.mjs',scripts+'00-cases.mjs'],tools:NATIVE_TOOLS,npm:true},
      expect:{ok:at(1)},tiers:ALL,
    });
    g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  }
};
