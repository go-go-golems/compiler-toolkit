import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS } from '#gate/lib.ts';
import pinned, { data, scripts as system } from '../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/61-pinned.ts';
import { workspaces } from '../../CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/gate/50-scalar.ts';

const scripts = 'ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/scripts/';
const base = 'ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/';
const shared = 'ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/scripts/';
const paired = [scripts+'05-*',base+'24-*','ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/03-paired.py',shared+'41-*',shared+'40-program.lisp',
  'ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/47-sbcl.lisp'];
const app = [scripts+'06-*', base+'50-drive.py', base+'50-ctk.mjs', base+'52-time.sh',
  'ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/scripts/03-*',system+'01-systems.json','apps/common-lisp/examples/event-report/*'];

export default (g:GateConfig) => {
  if (!g.fetch.get(data)) pinned(g);
  const source = '{thirdParty}/'+data;
  const paths = [...paired,...app,'tools/uu/timed.sh','tools/uu/calib.c'];
  for (const mode of ['check','reference','app']) {
    const name = 'cl/return-'+mode, application = mode === 'app';
    const what = 'Verify complete packets and reuse throughout the native continuation workload ('+mode+')';
    const argv = application ? ['bash','-ec','TK_CHECKS=1 "$@"','ctk','python3','-B',scripts+'06-app.py',source,'check']
      : ['python3','-B',scripts+'05-paired.py',mode];
    // Match PERF-07's paired and saved-application suites and deadlines.
    g.suite({
      name,what,cwd:'.',argv,report:'exit',arch:mode === 'reference' ? ['x64'] : ['x64','arm64'],
      jobs:1,minutes:application ? 4 : 1,timeout:20,tiers:ALL,workspaces,
      fetch:application ? [data] : [], inputs:{ paths:application ? app : paired, tools:NATIVE_TOOLS, npm:true },
      expect:{ok:at(1)},
    });
    for (const event of ['test','checkpoint'] as const)
      g.join(event,{suites:[name],when:'reached',strength:'required',why:what});
  }
  g.timing.replace('bench/timed',t=>({
    ...t,arch:['x64'],list:undefined,build:undefined,workspaces,inputs:{ paths, tools:NATIVE_TOOLS, npm:true },
    minutes:17,needs:['timing','data:'+data],
    argv:['bash',scripts+'06-time.sh','{label}','{commit}',source],
    results:{dir:'ctk-uu/results',files:['{label}.jsonl','{label}.state.txt'],to:scripts.slice(0,-8)+'sources'},
  }));
};
