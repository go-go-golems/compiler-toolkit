import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS } from '#gate/lib.ts';
import pinned, { data, scripts as system } from '../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/61-pinned.ts';

const scripts = 'ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/scripts/';
export default (g: GateConfig) => {
  if (!g.fetch.get(data)) pinned(g);
  const name = 'cl/perf-events', what = 'Audit an installed CL-PPCRE application before and after a macro edit';
  const source = '{thirdParty}/'+data;
  const workspaces = ['apps/common-lisp','packages/toolkit','packages/mid','packages/backend','packages/run'];
  const inputs = { paths: [scripts+'03-*', system+'01-systems.json', 'apps/common-lisp/examples/event-report/*',
    'tools/uu/timed.sh','tools/uu/calib.c'], tools:NATIVE_TOOLS, npm:true };
  // The CL-017 application check allows 2 minutes for a source boot and
  // two for the pair of restored worlds. Keep its 20 minute timeout.
  g.suite({
    name, what, cwd:'.', argv:['python3',scripts+'03-events.py',source,'check'],
    arch:['x64','arm64'], report:'exit', jobs:1, minutes:4, timeout:20, fetch:[data],
    workspaces, inputs, expect:{ok:at(1)}, tiers:ALL,
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  g.timing.replace('bench/timed', t => ({
    ...t, arch:['x64'], list:undefined, build:undefined, workspaces, inputs,
    needs:['timing','data:'+data],
    argv:['bash',scripts+'03-timing.sh','{label}','{commit}',source],
    results:{dir:'ctk-uu/results',files:['{label}.jsonl','{label}.state.txt'],
      to:scripts.slice(0,-'scripts/'.length)+'sources'},
  }));
};
