import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import { scripts, sourceInputs, workspaces } from './81-install.ts';

export default (g: GateConfig) => {
  const name = 'cl/install-artifacts', what = 'Transfer Lisp compiled files and images between isolated consumers and resume the original installation';
  g.suite({
    name, what, cwd:'.', report:'exit', argv:[...NODE,scripts+'82-artifacts.mjs','{work}'],
    arch:['x64','arm64'], jobs:1, minutes:1, timeout:10, workspaces,
    inputs:{paths:[...sourceInputs,scripts+'81-roots.mjs',scripts+'82-*'],tools:NATIVE_TOOLS,npm:true},
    tiers:ALL,expect:{ok:at(1)},
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
};
