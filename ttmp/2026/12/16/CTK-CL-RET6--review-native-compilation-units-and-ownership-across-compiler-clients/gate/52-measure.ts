import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS } from '#gate/lib.ts';
import pinned, { data, scripts as system } from '../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/61-pinned.ts';
import { scripts, workspaces } from './50-census.ts';

export default (g: GateConfig) => {
  if (!g.fetch.get(data)) pinned(g);
  const source = '{thirdParty}/'+data;
  const inputs = { paths:[scripts+'04-*',system+'46-*',system+'sample/*','tools/uu/timed.sh','tools/uu/calib.c'],tools:NATIVE_TOOLS,npm:true };
  // The CL018 cold and restored eager medians were 133 and 61 seconds.
  // A full rotation also contains two cold system ports and several VM boots.
  for (const phase of ['probe','restore','cold']) {
    const name = 'cl/entry-'+phase, what = 'Exercise Common Lisp entry policies on a live ASDF application';
    g.suite({
      name, what, cwd:'.', report:'exit', argv:['python3',scripts+'04-measure.py',source,phase],
      fetch:[data],arch:['x64','arm64'], jobs:1, minutes:phase==='cold'?10:3, timeout:30, workspaces, inputs,
      expect:{ok:at(1)},tiers:ALL,
    });
    g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  }
  g.timing.replace('bench/timed', t => ({
    ...t, arch:['x64'], list:undefined, build:undefined, workspaces, inputs,
    needs:['timing','data:'+data],
    // One order position per policy. Keep the ordinary timing budget per position.
    timeout:6*t.timeout, minutes:6*(10+3),
    argv:['bash',scripts+'04-timing.sh','{label}','{commit}',source],
    results:{dir:'ctk-uu/results',files:['{label}.jsonl','{label}.state.txt'],
      to:scripts.slice(0,-'scripts/'.length)+'sources'},
  }));
};
