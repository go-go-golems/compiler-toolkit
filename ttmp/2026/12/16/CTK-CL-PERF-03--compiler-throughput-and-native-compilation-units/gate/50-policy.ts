import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

export const scripts = 'ttmp/2026/12/16/CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/scripts/';
export const workspaces = ['apps/common-lisp','packages/run','packages/toolkit','packages/mid','packages/backend'];

export default (g: GateConfig) => {
  const name = 'cl/install-policies', what = 'Check grouping, owner lifetime and separate source installation in both modes';
  const files = ['apps/common-lisp/test/install.test.ts', 'packages/run/test/window.test.ts'];
  g.suite({
    name, what, cwd: '.', report: 'exit', argv: ['bash','-ec','"$@" && TK_CHECKS=1 "$@"','modes', ...NODE, '--test', ...files],
    arch:['x64','arm64'], jobs:1, minutes:1, timeout:20, workspaces,
    inputs:{ paths:[],tools:NATIVE_TOOLS,npm:true }, expect:{ok:at(1)}, tiers:ALL,
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
};
