import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import { scripts, workspaces } from './50-bootstrap.ts';

export default (g:GateConfig) => {
  const name='cl/obligations',what='Independent observations across Lisp subsystem boundaries';
  const file=scripts+'13-obligations.mjs';
  const run=[...NODE,file].join(' ');
  g.suite({
    name,what,cwd:'.',report:'exit',argv:['bash','-ec',run+'\nTK_CHECKS=1 '+run],
    arch:['x64','arm64'],jobs:1,minutes:1,timeout:10,workspaces,
    inputs:{paths:[file],tools:NATIVE_TOOLS,npm:true},expect:{ok:at(1)},tiers:ALL,
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
};
