import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE, NATIVE_TOOLS } from '#gate/lib.ts';
import { scripts, workspaces } from './50-helpers.ts';

export default (g: GateConfig) => {
  const name = 'cl/helper-private', what = 'Compare substitution and a typed isolated native leaf with identical guards';
  g.suite({
    name,what,cwd:'.',argv:[...NODE,scripts+'05-private.mjs'],report:'exit',
    arch:['x64','arm64'],jobs:1,minutes:1,timeout:10,workspaces,
    inputs:{paths:[scripts+'05-private.mjs'],tools:NATIVE_TOOLS,npm:true},
    expect:{ok:at(1)},tiers:ALL,
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
};
