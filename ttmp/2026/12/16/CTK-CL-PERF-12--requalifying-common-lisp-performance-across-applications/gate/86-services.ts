import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at } from '#gate/lib.ts';
import pinned, { data, scripts as system } from '../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/61-pinned.ts';
import { workspaces } from '../../../15/CTK-CL-018--common-lisp-release-qualification/gate/81-install.ts';
import { inputs, prior, ticket, scripts } from './89-packages.ts';

const held = 'ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/scripts/05-heldout.txt';
export default (g:GateConfig) => {
  if (!g.fetch.get(data)) pinned(g);
  const source = '{thirdParty}/'+data, driver = scripts+'07-event.py';
  const deps = {...inputs,paths:[...inputs.paths,prior+'50-*',system+'20-reference.mjs',
    system+'26-reference.lisp',held,scripts+'07-*']};
  for (const kind of ['check','reference']) {
    const name = 'cl/qual-events-'+kind;
    const what = 'Verify '+(kind==='check'?'the two installed event systems, selection, resumption and reuse':'the calibration and changed input on SBCL');
    // Two full event builds plus checked restores. Base upper allowance
    // from PERF-07 is 20 minutes per application installation.
    g.suite({name,what,cwd:'.',report:'exit',arch:kind==='check'?['x64','arm64']:['x64'],
      jobs:1,minutes:kind==='check'?10:1,timeout:kind==='check'?40:20,
      argv:['bash','-ec','TK_CHECKS=1 "$@"','service','python3','-B',driver,source,kind,'forward'],
      workspaces,inputs:deps,fetch:[data],expect:{ok:at(1)},tiers:ALL});
    g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  }
  g.timing.replace('bench/timed',t=>({
    ...t,arch:['x64'],list:undefined,build:undefined,workspaces,inputs:deps,
    // Previous matched block ~10–14 seconds plus up to 6 s cold compilation.
    // Pay for both producers, setup controls and the 36-worker crossover.
    minutes:16,needs:['timing','data:'+data],
    argv:['bash',scripts+'05-time.sh','{label}','{commit}',driver,source,'measure','{args}'],
    results:{dir:'ctk-uu/results',files:['{label}.jsonl','{label}.state.txt'],to:ticket+'sources'},
  }));
};
