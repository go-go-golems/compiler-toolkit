import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import { scripts, workspaces } from './50-policy.ts';

const source = 'ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/03-workload.lisp';
export default (g: GateConfig) => {
  const name = 'cl/last-owner', what = 'Keep one old arithmetic closure callable across a full replacement';
  g.suite({
    name, what, cwd: '.', report: 'exit', argv: [...NODE, scripts+'06-last.mjs', source],
    arch:['x64','arm64'], jobs:1, minutes:1, timeout:20, workspaces,
    inputs:{paths:[scripts+'06-last.mjs', source], tools: NATIVE_TOOLS, npm:true},
    expect:{ok:at(1)}, tiers:ALL,
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
};
