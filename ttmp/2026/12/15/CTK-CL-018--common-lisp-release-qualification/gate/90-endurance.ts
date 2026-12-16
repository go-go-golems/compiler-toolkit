import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import { scripts, workspaces } from './81-install.ts';

const earlier = 'ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/';
export const history = ['x64','arm64'].map(arch=>earlier+'49-reload-'+arch+'.txt');

export default (g: GateConfig) => {
  const name = 'cl/endurance-probe';
  const what = 'Check process counters and heap, program and native window ownership through one replacement';
  g.suite({
    name, what, cwd:'.', report:'exit', argv:[...NODE,'--expose-gc',scripts+'90-probe.mjs'],
    arch:['x64','arm64'], jobs:1, minutes:1, timeout:10, workspaces,
    inputs:{paths:[...history,scripts+'90-*'],tools:NATIVE_TOOLS,npm:true},
    tiers:ALL,expect:{ok:at(1)},
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
};
