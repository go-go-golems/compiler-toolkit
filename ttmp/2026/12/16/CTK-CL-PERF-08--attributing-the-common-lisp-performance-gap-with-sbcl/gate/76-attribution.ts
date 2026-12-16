import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

const scripts = 'ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/scripts/';
const workspaces = ['apps/common-lisp','packages/run','packages/toolkit','packages/mid','packages/backend'];
export default (g:GateConfig) => {
  const name = 'cl/attribution-probe';
  const what = 'Identify the owner of a dispatched instruction and a native service';
  g.suite({
    name, what, cwd:'.', report:'exit',
    argv:[...NODE,scripts+'00-probe.mjs'],
    arch:['x64','arm64'], jobs:1, minutes:1, timeout:1, tiers:ALL, workspaces,
    inputs:{paths:[scripts+'00-probe.mjs'],tools:NATIVE_TOOLS,npm:true}, expect:{ok:at(1)},
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
};
