import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS } from '#gate/lib.ts';
import pinned, { data, scripts as system } from '../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/61-pinned.ts';

const service = 'ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/';
const events = 'ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/scripts/';
const census = 'ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/scripts/';
const scripts = 'ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/scripts/';
const workspaces = ['apps/common-lisp','packages/run','packages/toolkit','packages/mid','packages/backend'];
export default (g: GateConfig) => study(g,'service');

export function study(g: GateConfig, phase: 'service' | 'compiler') {
  const cold = phase === 'compiler';
  if (!g.fetch.get(data)) pinned(g);
  const driver = scripts+(cold ? '07-drive.py' : '02-drive.py'), source = '{thirdParty}/' + data;
  const inputs = {
    paths: [scripts+'02-*',...(cold ? [scripts+'07-*'] : []),census+'01-*',service+'50-drive.py',service+'50-ctk.mjs',service+'52-time.sh',
      events+'03-*',system+'01-systems.json','apps/common-lisp/examples/event-report/*','tools/uu/timed.sh','tools/uu/calib.c'],
    tools: NATIVE_TOOLS, npm: true,
  };
  const name = 'cl/operation-'+phase;
  const what = cold ? 'Verify the selected pools and account for Mid values and frame size on first use' :
    'Verify complete application replies and count host calls saved by guarded reads and comparisons';
  g.suite({
    name, what, cwd: '.', report: 'exit',
    argv:['bash','-ec','TK_CHECKS=1 "$@"','ctk','python3','-B',driver,source,'check'],
    arch: ['x64','arm64'],jobs:1,minutes:4,timeout:20,tiers:ALL,workspaces,fetch:[data],inputs,
    expect: {ok: at(1)},
  });
  for (const event of ['test','checkpoint'] as const)
    g.join(event, {suites:[name],when:'reached',strength:'required',why:what});
  g.timing.replace('bench/timed', t => ({
    ...t,arch:['x64'],list:undefined,build:undefined,workspaces,inputs,
    // PERF-08 per-worker allowance for two orders for two modes plus four
    // for four. The cold study uses only checked reply blocks (same as a probe).
    minutes:cold ? 4 : Math.ceil(17*20/16),needs:['timing','data:'+data],
    argv:['bash',service+'52-time.sh','{label}','{commit}',source,driver],
    results:{dir:'ctk-uu/results',files:['{label}.jsonl','{label}.state.txt'],to:scripts.slice(0,-8)+'sources'},
  }));
}
