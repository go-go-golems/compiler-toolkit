import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE, NATIVE_TOOLS } from '#gate/lib.ts';
import { scripts, workspaces } from './50-scalar.ts';
export default (g: GateConfig) => {
  const name = 'cl/scalar-ssa', what = 'Verify nested Mid SSA, a loop, a cold edge and a late guard failure';
  const path = scripts+'01-ssa.mjs';
  g.suite({
    name,what,cwd:'.',report:'exit',argv:[...NODE,path],
    arch:['x64','arm64'],jobs:1,minutes:1,timeout:5,workspaces,
    inputs:{paths:[path],tools:NATIVE_TOOLS,npm:true},
    expect:{ok:at(1)},tiers:ALL,
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
};
