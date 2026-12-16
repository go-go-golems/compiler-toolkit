import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import bootstrap, { scripts, data, workspaces, registryInputs, registryArgs } from './50-bootstrap.ts';

export default (g:GateConfig)=>{
  if (!g.fetch.get(data)) bootstrap(g);
  for (const mode of ['vm','native']) {
    const name='cl/rt-'+mode;
    const what='Collect an upstream RT verdict for every active case in order, '+mode;
    // Historical full replay r7792 took 134 minutes. Allow an initial
    // replay and the same work again for RT checking and diagnostic output.
    g.suite({
      name,what,cwd:'.',report:'exit',argv:[...NODE,scripts+'03-run.mjs',mode,'all',...registryArgs],
      fetch:[data],arch:['x64','arm64'],jobs:1,minutes:134,timeout:268,workspaces,
      inputs:{paths:[...registryInputs,scripts+'03-*'],tools:NATIVE_TOOLS,npm:true},
      expect:{ok:at(1)},tiers:ALL,
    });
    g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  }
};
