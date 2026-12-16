import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import { workspaces } from '../../CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/gate/50-scalar.ts';

export default (g: GateConfig) => {
  const name = 'cl/stack', what = 'Check bounded calls, packet restoration and effects inside linked Lisp programs';
  const test = [...NODE, '--test', 'test/native-stack.test.ts'].join(' ');
  // Six semantic cases via the host processor and the independent WebAssembly target.
  g.suite({
    name, what, cwd:'apps/common-lisp', report:'node-test',
    argv:['bash','-ec',test+'\nTK_CHECKS=1 '+test],
    arch:['x64','arm64'], jobs:1, minutes:2, timeout:10, workspaces,
    inputs:{tools:NATIVE_TOOLS,npm:true}, tiers:ALL,
    expect:{'checks-off':at(12),'checks-on':at(12)},
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
};
