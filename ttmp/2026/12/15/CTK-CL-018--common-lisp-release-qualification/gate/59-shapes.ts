import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE, NATIVE_TOOLS } from '#gate/lib.ts';
import { workspaces } from './50-bootstrap.ts';

export default (g:GateConfig)=>{
  const name='cl/qual-shapes',what='Common Lisp shapes qualification in both modes';
  const run=NODE.join(' ')+' --test test/sequences.test.ts test/types.test.ts test/arrays.test.ts test/object-types.test.ts test/arithmetic.test.ts';
  g.suite({
    name,what,cwd:'apps/common-lisp',report:'node-test',argv:['bash','-ec',run+'\nTK_CHECKS=1 '+run],
    arch:['x64','arm64'],jobs:1,minutes:1,timeout:20,workspaces,
    inputs:{tools:NATIVE_TOOLS,npm:true},expect:{'checks-off':at(51),'checks-on':at(51)},tiers:ALL,
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
};
