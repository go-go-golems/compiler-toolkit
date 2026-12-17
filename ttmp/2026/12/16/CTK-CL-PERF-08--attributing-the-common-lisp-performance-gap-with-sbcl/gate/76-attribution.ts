import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

import cases from '../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/gate/82-service.ts';
import { data, scripts as system } from '../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/61-pinned.ts';
const service = 'ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/';
const events = 'ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/scripts/';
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
  cases(g);
  const driver = scripts+'01-drive.py', source = '{thirdParty}/' + data;
  const inputs = {
    paths:[scripts+'01-*',service+'50-drive.py',service+'50-ctk.mjs',service+'52-time.sh',events+'03-*',
      system+'01-systems.json','apps/common-lisp/examples/event-report/*','tools/uu/timed.sh','tools/uu/calib.c'],
    tools:NATIVE_TOOLS, npm:true,
  };
  const study = 'cl/attribution';
  const reason = 'Reconcile service work by installed function and verify the selected file policy';
  g.suite({
    name:study, what:reason, cwd:'.', report:'exit',
    argv:['bash','-ec','TK_CHECKS=1 "$@"','ctk','python3','-B',driver,source,'check'],
    arch:['x64','arm64'],jobs:1,minutes:4,timeout:20,tiers:ALL, workspaces,fetch:[data],inputs,
    expect:{ok:at(1)},
  });
  for (const event of ['test','checkpoint'] as const)
    g.join(event,{suites:[study],when:'reached',strength:'required',why:reason});
  g.timing.replace('bench/timed',t=>({
    ...t,arch:['x64'],list:undefined,build:undefined,workspaces,inputs,
    // PERF-07 service upper allowance for 16 workers and the checked build.
    minutes:17,needs:['timing','data:'+data],
    argv:['bash',service+'52-time.sh','{label}','{commit}',source,driver],
    results:{dir:'ctk-uu/results',files:['{label}.jsonl','{label}.state.txt'],to:scripts.slice(0,-8)+'sources'},
  }));
};
