import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';
import { scripts, workspaces } from './50-bootstrap.ts';

export default (g:GateConfig)=>{
  const name='cl/identity-inputs',what='Determine reference generator keys and probe muffled compiler warnings';
  g.suite({
    name,what,cwd:'.',report:'exit',argv:['bash','-ec',
      'sbcl --noinform --no-sysinit --no-userinit --disable-debugger --script '+scripts+'02-names.lisp\n'+
      NODE.join(' ')+' '+scripts+'02-warning.mjs'],
    arch:['x64'],jobs:1,minutes:1,timeout:10,workspaces,
    inputs:{paths:[scripts+'02-*'],tools:['node'],npm:true},expect:{ok:at(1)},tiers:ALL,
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
};
