import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

const scripts = 'ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/';
const workspaces = ['apps/common-lisp','packages/toolkit','packages/mid','packages/run','packages/backend'];
const sqlite = 'sqlite-3.54.1';
const source = '{thirdParty}/'+sqlite+'/0/sqlite-amalgamation-3540100';
export default (g: GateConfig) => {
  g.fetch({ name:sqlite, what:'SQLite sources from the C workload manifest', argv:[...NODE,scripts+'35-sqlite.mjs'] });
  const name = 'cl/ffi-probe';
  const what = 'Check typed Node-API calls, scoped handles and synchronous SQLite cancellation';
  g.suite({
    name, what, cwd:'.', argv:[...NODE,scripts+'35-node.mjs',source], report:'exit',
    arch:['x64','arm64'], jobs:1, minutes:1, timeout:10, workspaces, fetch:[sqlite],
    inputs:{paths:[scripts+'35-node.*'],tools:NATIVE_TOOLS,npm:true},
    expect:{ok:at(1)},tiers:ALL,
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
};
