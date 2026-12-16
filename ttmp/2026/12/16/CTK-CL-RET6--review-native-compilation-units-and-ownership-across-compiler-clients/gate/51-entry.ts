import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE, NATIVE_TOOLS } from '#gate/lib.ts';
import { workspaces } from './50-census.ts';

export default (g: GateConfig) => {
  const name = 'cl/entry', what = 'Program activation on recursive calls, artifacts and restored closures';
  const files = ['entry', 'native-machine', 'image'];
  const command = [...NODE, '--test', ...files.map(f => 'test/'+f+'.test.ts')].join(' ');
  g.suite({
    name, what, cwd:'apps/common-lisp', report:'node-test',
    argv:['bash','-ec',command+'\nTK_CHECKS=1 '+command],
    arch:['x64','arm64'], jobs:1, minutes:1, timeout:10, workspaces,
    inputs:{tools:NATIVE_TOOLS,npm:true},tiers:ALL,
    expect:{'checks-off':at(46),'checks-on':at(46)},
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
};
