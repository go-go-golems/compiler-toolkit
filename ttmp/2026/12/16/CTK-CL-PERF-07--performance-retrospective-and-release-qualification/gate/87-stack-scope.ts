import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import bootstrap, { data, registryArgs, registryInputs, scripts, workspaces } from '../../../15/CTK-CL-018--common-lisp-release-qualification/gate/50-bootstrap.ts';
const own = 'ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/';

export default (g: GateConfig) => {
  if (!g.fetch.get(data)) bootstrap(g);
  for (const probe of [true,false]) {
    const name = probe ? 'cl/scope-probe' : 'cl/stack-scope';
    const what = probe ? 'Check passive native stack accounting' : 'Explain stack plan coverage in the first three complete RT chapters';
    const args = probe ? ['probe'] : ['symbols,eval-and-compile,data-and-control-flow',...registryArgs];
    // Same allowance per case as CL-018 plus its bootstrap allowance.
    const minutes = probe ? 1 : 2+Math.ceil(81*(1145+326+1423)/8341);
    g.suite({
      name, what, cwd:'.', report:'exit', argv:[...NODE,own+'18-scope.mjs',...args],
      arch:['x64','arm64'], jobs:1, minutes, timeout:2*minutes, workspaces, tiers:ALL,
      fetch:probe?[]:[data],
      inputs:{paths:[...registryInputs,scripts+'03-*',own+'01-stack.mjs',own+'18-scope.mjs'],
        tools:NATIVE_TOOLS,npm:true},expect:{ok:at(1)},
    });
    g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  }
};
