import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

export const scripts = 'ttmp/2026/12/16/CTK-CL-PERF-06--persistent-native-code-and-fast-lisp-application-startup/scripts/';
export const workspaces = ['apps/common-lisp','packages/run','packages/toolkit','packages/mid','packages/backend'];

export default (g: GateConfig) => {
  const name = 'cl/product-probe', what = 'Check the Linux owner, publication and Mid serialization primitives';
  const file = scripts + '01-probe.mjs';
  g.suite({
    name, what, cwd: '.', report: 'exit', argv: [...NODE, file],
    arch:['x64','arm64'], jobs:1, minutes:1, timeout:20, workspaces,
    inputs:{ paths:[file],tools:NATIVE_TOOLS,npm:true }, expect:{ok:at(1)}, tiers:ALL,
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
};
