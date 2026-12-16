import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS } from '#gate/lib.ts';
import pinned, { data } from '../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/61-pinned.ts';
import { scripts, workspaces } from './50-probe.ts';

export default (g: GateConfig) => {
  if (!g.fetch.get(data)) pinned(g);
  const source = '{thirdParty}/'+data;
  const inputs = { paths:[scripts+'02-*.mjs',scripts+'02-*.py',scripts+'02-*.sh',scripts+'02-sample/*',
    'ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/03-workload.lisp', 'tools/uu/timed.sh','tools/uu/calib.c'],tools:NATIVE_TOOLS,npm:true };
  const name = 'cl/product-launch', what = 'Check fresh deployment, closure/host rebinding, ASDF edits and independent answers';
  g.suite({
    name, what, cwd:'.', report:'exit', argv:['python3',scripts+'02-run.py',source],
    fetch:[data],arch:['x64','arm64'], jobs:1, minutes:3, timeout:30, workspaces, inputs,
    expect:{ok:at(1)},tiers:ALL,
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  g.timing.replace('bench/timed', t => ({
    ...t, arch:['x64'], list:undefined, build:undefined, workspaces, inputs, needs:['timing','data:'+data],
    argv:['bash',scripts+'02-time.sh','{label}','{commit}',source],
    results:{dir:'ctk-uu/results',files:['{label}.jsonl','{label}.state.txt'],
      to:scripts.slice(0,-'scripts/'.length)+'sources'},
  }));
};
