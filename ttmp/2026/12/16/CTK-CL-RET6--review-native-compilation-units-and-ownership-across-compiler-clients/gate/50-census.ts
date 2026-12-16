import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE, NATIVE_TOOLS } from '#gate/lib.ts';
import pinned, { data, scripts as system } from '../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/61-pinned.ts';

export const scripts = 'ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/scripts/';
export const workloads = 'ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/scripts/';
export const workspaces = ['apps/common-lisp','packages/run','packages/toolkit','packages/mid','packages/backend'];
export default (g: GateConfig) => {
  if (!g.fetch.get(data)) pinned(g);
  for (const [name,script] of [
    ['cl/entry-assembly','00-probe'],
    ['cl/window-census','01-census'],
    ['cl/window-restore','02-restore'],
  ]) {
    const what = 'Observe native compilation units at the checked link boundary';
    g.suite({
      name,what,cwd:'.',report:'exit',argv:[...NODE,scripts+script+'.mjs','{thirdParty}/'+data],
      fetch:[data],arch:['x64'],jobs:1,minutes:script==='00-probe'?1:14,timeout:30,workspaces,
      inputs:{paths:[scripts+script+'.mjs',scripts+'01-observe.mjs',workloads+'40-program.lisp',system+'20-fixture.mjs',system+'sample/*'],tools:NATIVE_TOOLS,npm:true},
      expect:{ok:at(1)},tiers:ALL,
    });
    g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  }
};
