import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS } from '#gate/lib.ts';
import services from '../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/gate/85-service-prime.ts';
import { data, scripts as system } from '../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/61-pinned.ts';

const scripts = 'ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/scripts/';
const service = 'ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/';
const events = 'ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/scripts/';
export default (g: GateConfig) => profiles(g, false);

export function profiles(g: GateConfig, storage: boolean) {
  // Recheck the two original callers of the worker in this same tree.
  services(g);
  const name = storage ? 'cl/gc-storage' : 'cl/gc-names';
  const what = storage ? 'Separate materializing names, removing duplicates and packing identities'
    : 'Check installed pool edge projection with both scanners';
  const workspaces = ['apps/common-lisp', 'packages/run', 'packages/toolkit', 'packages/mid', 'packages/backend'];
  const source = '{thirdParty}/' + data, driver = scripts+(storage?'09-storage.py':'05-drive.py');
  const inputs = {
    paths:[scripts+'05-drive.py', ...(storage?[driver]:[]), scripts+'05-pools.mjs',
      service+'50-drive.py', service+'52-worker.mjs',
      service+'52-drive.py',service+'52-time.sh',events+'03-*',system+'01-systems.json',
      'apps/common-lisp/examples/event-report/*','tools/uu/timed.sh','tools/uu/calib.c'],
    tools:NATIVE_TOOLS, npm:true,
  };
  g.suite({
    name, what, cwd:'.', report:'exit',
    argv:['bash','-ec','TK_CHECKS=1 "$@"','ctk','python3','-B',driver,source,'check'],
    arch:['x64','arm64'], jobs:1, minutes:2, timeout:20,
    workspaces, fetch:[data], inputs, expect:{ ok:at(1) }, tiers:ALL,
  });
  for (const event of ['test','checkpoint'] as const)
    g.join(event, { suites:[name], when:'reached', strength:'required', why:what });
  g.timing.replace('bench/timed', t => ({
    ...t, arch:['x64'], list:undefined, build:undefined, workspaces, inputs,
    // Use PERF-07's allowance for the same 16k requests and 16 restores.
    minutes:7, needs:['timing','data:'+data],
    argv:['bash', service+'52-time.sh', '{label}', '{commit}', source, driver],
    results:{dir:'ctk-uu/results',files:['{label}.jsonl','{label}.state.txt'],to:'ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/sources'},
  }));
}
