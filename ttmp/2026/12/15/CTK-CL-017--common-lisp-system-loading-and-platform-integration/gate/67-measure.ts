import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS } from '#gate/lib.ts';
import foreign, { scripts, source, sqlite, workspaces } from './67-foreign.ts';

export default (g: GateConfig) => {
  if (!g.fetch.get(sqlite)) foreign(g);
  const inputs = { paths:[scripts+'39g-*',scripts+'39h-*'],tools:NATIVE_TOOLS,npm:true };
  for (const mode of ['vm','native','sbcl']) {
    const name = 'cl/ffi-'+mode;
    const what = 'Verify SQLite foreign-call packets and nested lifetime counts on '+mode;
    g.suite({
      name, what, cwd:'.', report:'exit', argv:['python3',scripts+'39h-runs.py',source,mode],
      fetch:[sqlite], arch:['x64'], jobs:1, minutes:1, timeout:10, workspaces, inputs,
      expect:{ok:at(1)},tiers:ALL,
    });
    g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  }
  g.timing.replace('bench/timed', t => ({
    ...t, arch:['x64'], list:undefined, build:undefined, workspaces,
    inputs:{ ...inputs, paths:[...inputs.paths,'tools/uu/timed.sh','tools/uu/calib.c'] },
    needs:['timing','data:'+sqlite],
    // Three workers in each position. Each worker compiles the amalgamation.
    minutes:3*3,
    argv:['bash',scripts+'39h-timing.sh','{label}','{commit}',source],
    results:{dir:'ctk-uu/results',files:['{label}.jsonl','{label}.state.txt'],
      to:scripts.slice(0,-'scripts/'.length)+'sources'},
  }));
};
