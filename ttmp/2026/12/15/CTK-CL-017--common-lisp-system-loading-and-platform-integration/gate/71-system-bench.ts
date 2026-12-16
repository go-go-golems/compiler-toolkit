import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS } from '#gate/lib.ts';
import pinned, { data, scripts } from './61-pinned.ts';

export default (g: GateConfig) => {
  if (!g.fetch.get(data)) pinned(g);
  const name = 'cl/system-worker', what = 'Check Lisp system measurement prerequisites';
  const workspaces = ['apps/common-lisp','packages/toolkit','packages/mid','packages/run','packages/backend'];
  const inputs = { paths:[scripts+'45-*'],tools:NATIVE_TOOLS,npm:true };
  g.suite({
    name, what, cwd: '.', report: 'exit', argv:['python3',scripts+'45-probe.py'],
    arch:['x64'], jobs:1, minutes:1, timeout:10, workspaces, inputs,
    expect:{ok:at(1)},tiers:ALL,
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  const source = '{thirdParty}/'+data;
  const bench = { ...inputs, paths:[scripts+'46-*',scripts+'sample/*','tools/uu/timed.sh','tools/uu/calib.c'] };
  for (const mode of ['vm','native','selected','sbcl']) {
    const suite = 'cl/system-'+mode;
    g.suite({
      name:suite, what:'Compare ASDF and image worker answers on '+mode, cwd:'.', report:'exit',
      argv:['python3',scripts+'46-runs.py',source,mode], fetch:[data],
      arch:['x64'], jobs:1, minutes:mode === 'native' ? 14 : mode === 'vm' ? 3 : mode === 'selected' ? 2 : 1, timeout:30, workspaces, inputs:bench,expect:{ok:at(1)},tiers:ALL,
    });
    g.join('test',{suites:[suite],when:'reached',strength:'required',why:what});
  }
  g.timing.replace('bench/timed', t => ({
    ...t, arch:['x64'], list:undefined, build:undefined, workspaces, inputs:bench,
    needs:['timing','data:'+data],
    // The local gated native check took 13:41, VM about 3 min, selected
    // 1:03 and SBCL under one minute. One normal timing timeout per rotation.
    timeout:4*t.timeout, minutes:4*(14+3+2+1),
    argv:['bash',scripts+'46-timing.sh','{label}','{commit}',source],
    results:{dir:'ctk-uu/results',files:['{label}.jsonl','{label}.state.txt'],
      to:scripts.slice(0,-'scripts/'.length)+'sources'},
  }));
};
