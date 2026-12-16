import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at } from '#gate/lib.ts';
import { scripts } from './50-bootstrap.ts';

export default (g:GateConfig)=>{
  const name='cl/rt-boundaries',what='Reference outcomes for loop indices, condition intersections and the maximum-rank literal';
  g.suite({
    name,what,cwd:'.',report:'exit',argv:['sbcl','--noinform','--no-sysinit','--no-userinit','--disable-debugger','--script',scripts+'05-membership.lisp'],
    arch:['x64'],jobs:1,minutes:1,timeout:10,workspaces:[],
    inputs:{paths:[scripts+'05-membership.lisp'],tools:[]},expect:{ok:at(1)},tiers:ALL,
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
};
