import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE, NATIVE_TOOLS } from '#gate/lib.ts';
import { scripts, workspaces } from './50-scalar.ts';

export default (g: GateConfig) => {
  for (const sbcl of [false,true]) {
    const name = 'cl/loop-edges' + (sbcl ? '-sbcl' : '');
    const what = 'Compare signed arithmetic, exact promotion and selected guard outcomes near both integer limits';
    const path = scripts+'05-edges.mjs';
    const driver = [...NODE,path];
    g.suite({
      name, what, cwd:'.', report:'exit',
      argv:sbcl ? [...driver,'--sbcl'] : ['bash','-ec','"$@" && TK_CHECKS=1 "$@"','checks',...driver],
      arch:sbcl ? ['x64'] : ['x64','arm64'], jobs:1, minutes:1, timeout:10, workspaces,
      inputs:{paths:[path,'apps/common-lisp/test/native-web.ts'],tools:NATIVE_TOOLS,npm:true},
      expect:{ ok:at(1) }, tiers:ALL,
    });
    g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  }
};
