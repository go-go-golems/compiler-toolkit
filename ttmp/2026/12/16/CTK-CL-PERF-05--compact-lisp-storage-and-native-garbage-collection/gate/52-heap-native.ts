import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import { workspaces } from '../../../15/CTK-CL-018--common-lisp-release-qualification/gate/81-install.ts';

export default (g: GateConfig) => {
  const name = 'cl/heap-native', what = 'Exercise bounded native construction and exact traversal';
  const files = ['heap', 'native-heap'].map(x => 'apps/common-lisp/test/' + x + '.test.ts');
  g.suite({
    name, what, workspaces, cwd:'.', argv:[...NODE, '--test', ...files], report:'exit',
    inputs:{paths:files, tools:NATIVE_TOOLS, npm:true},
    arch:['x64','arm64'],jobs:1,minutes:1,timeout:10,tiers:ALL,expect:{ok:at(1)},
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
};
