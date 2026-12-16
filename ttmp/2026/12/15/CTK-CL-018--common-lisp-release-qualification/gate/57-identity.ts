import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE, NATIVE_TOOLS } from '#gate/lib.ts';
import { workspaces } from './50-bootstrap.ts';

export default (g:GateConfig)=>{
  const name='cl/qual-identity',what='Common Lisp identity qualification in both modes';
  const run=NODE.join(' ')+' --test test/types.test.ts test/object-types.test.ts test/condition-classes.test.ts test/hash-tables.test.ts test/arithmetic.test.ts test/printing.test.ts test/format.test.ts test/world-strings.test.ts';
  g.suite({
    name,what,cwd:'apps/common-lisp',report:'node-test',argv:['bash','-ec',run+'\nTK_CHECKS=1 '+run],
    arch:['x64','arm64'],jobs:1,minutes:2,timeout:20,workspaces,
    inputs:{tools:NATIVE_TOOLS,npm:true},expect:{'checks-off':at(87),'checks-on':at(87)},tiers:ALL,
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
};
