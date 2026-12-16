import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE, NATIVE_TOOLS } from '#gate/lib.ts';
import { workspaces } from './50-bootstrap.ts';

export default (g:GateConfig)=>{
  const name='cl/qual-debug',what='Common Lisp debug qualification in both modes';
  const run=NODE.join(' ')+' --test test/tracing.test.ts test/session.test.ts test/recovery.test.ts test/native-machine.test.ts';
  g.suite({
    name,what,cwd:'apps/common-lisp',report:'node-test',argv:['bash','-ec',run+'\nTK_CHECKS=1 '+run],
    arch:['x64','arm64'],jobs:1,minutes:1,timeout:20,workspaces,
    inputs:{tools:NATIVE_TOOLS,npm:true},expect:{'checks-off':at(40),'checks-on':at(40)},tiers:ALL,
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
};
