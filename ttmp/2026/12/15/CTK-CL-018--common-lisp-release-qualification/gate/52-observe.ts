import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import bootstrap, { scripts, data, workspaces, registryInputs, registryArgs } from './50-bootstrap.ts';

export default (g:GateConfig)=>{
  if (!g.fetch.get(data)) bootstrap(g);
  for (const mode of ['vm','native']) {
    const name='cl/rt-'+mode;
    const what='Collect an upstream RT verdict for every active case in order, '+mode;
    // Prior full replay r7792 took 134 min. At minute 81 the first native
    // attempt had finished 8,341 rows. Project that fraction for scheduling.
    // Reserve a second such interval for slower chapters and diagnostics.
    const minutes=mode==='native'?Math.ceil(81*21828/8341):134;
    g.suite({
      name,what,cwd:'.',report:'exit',argv:[...NODE,scripts+'03-run.mjs',mode,'all',...registryArgs],
      fetch:[data],arch:['x64','arm64'],jobs:1,minutes,timeout:2*minutes,workspaces,
      inputs:{paths:[...registryInputs,scripts+'03-*'],tools:NATIVE_TOOLS,npm:true},
      expect:{ok:at(1)},tiers:ALL,
    });
    g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  }
};
