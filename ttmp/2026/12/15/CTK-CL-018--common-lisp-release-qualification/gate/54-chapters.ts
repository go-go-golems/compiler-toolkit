import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import bootstrap, { scripts, data, workspaces, registryInputs, registryArgs } from './50-bootstrap.ts';

// Diagnostic runs start in a fresh copy of the complete registry. They
// cannot demonstrate preservation of state across the omitted chapters.
const groups = {
  language:'symbols,eval-and-compile,data-and-control-flow,iteration,objects,conditions',
  lists:'cons',
  arrays:'arrays',
  numbers:'numbers',
  sequences:'sequences',
  types:'hash-tables,packages,structures,types-and-classes,strings,characters',
  io:'pathnames,files,streams,printer,reader,system-construction,environment',
  streams:'pathnames,files,streams',
  printer:'printer',
  reader:'reader,system-construction,environment',
  misc:'misc',
};
export default (g:GateConfig)=>{
  if (!g.fetch.get(data)) bootstrap(g);
  for (const mode of ['vm','native']) for (const [label,selection] of Object.entries(groups)) {
    const name='cl/rt-'+mode+'-'+label;
    const what='Collect '+selection+' by chapter in a fresh RT registry using '+mode;
    // Same upper scheduling allowance as the initial whole-registry job.
    g.suite({
      name,what,cwd:'.',report:'exit',argv:[...NODE,scripts+'03-run.mjs',mode,selection,...registryArgs],
      fetch:[data],arch:['x64','arm64'],jobs:1,minutes:134,timeout:268,workspaces,
      inputs:{paths:[...registryInputs,scripts+'03-*'],tools:NATIVE_TOOLS,npm:true},
      expect:{ok:at(1)},tiers:ALL,
    });
    g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  }
};
