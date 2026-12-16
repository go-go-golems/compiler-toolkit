import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

export const ticket = 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/';
export const scripts = ticket+'scripts/';
export const workspaces = ['apps/common-lisp','packages/toolkit','packages/run','packages/mid','packages/backend','packages/rv32'];
export const sourceInputs = ['package.json','package-lock.json','LICENSE','apps/common-lisp/examples/counter.lisp',
  'apps/common-lisp/scripts/*.ts','apps/common-lisp/lib/*','apps/common-lisp/docs/install.md'];

export default (g: GateConfig) => {
  const name = 'cl/install-probe';
  const what = 'Verify offline npm links and TypeScript module resolution from an isolated consumer';
  g.suite({
    name, what, cwd:'.', report:'exit', argv:[...NODE,scripts+'81-probe.mjs','{work}'],
    arch:['x64','arm64'], jobs:1, minutes:1, timeout:10, workspaces,
    inputs:{paths:[scripts+'81-probe.mjs'],tools:NATIVE_TOOLS,npm:true},
    tiers:ALL,expect:{ok:at(1)},
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  const clean = 'cl/install-clean', why = 'Stage the private compiler twice and check isolated imports, CLI, native calls and negative controls';
  g.suite({
    name:clean, what:why, cwd:'.', report:'exit', argv:[...NODE,scripts+'81-clean.mjs','{work}'],
    arch:['x64','arm64'], jobs:1, minutes:1, timeout:10, workspaces,
    inputs:{paths:[...sourceInputs,scripts+'81-*'],tools:NATIVE_TOOLS,npm:true},
    tiers:ALL,expect:{ok:at(1)},
  });
  g.join('test',{suites:[clean],when:'reached',strength:'required',why});
  // This qualification runs with already provisioned data and cannot download
  // alternate toolchains. Preserve the repository's existing Node pin.
  const node22 = 'node-22.23.5', cached = 'cl-install-'+node22;
  const dir = 'node-v22.23.5-linux-x64';
  g.fetch({name:cached,dir,what:'Preinstalled x64 Node 22.23.5 workspace test',
    argv:['node',scripts+'81-present.mjs',dir+'/bin/node']});
  const older = 'cl/install-node22';
  g.suite({
    name:older,what:'Rehearse the offline install and native linker on cached Node 22',cwd:'.',report:'exit',
    argv:[...NODE,scripts+'81-clean.mjs','{work}','{thirdParty}/'+dir+'/bin/node'],
    arch:['x64'],jobs:1,minutes:1,timeout:10,workspaces,fetch:[cached],
    inputs:{paths:[...sourceInputs,scripts+'81-*','apps/js/tools/node22.json'],tools:NATIVE_TOOLS,npm:true},
    tiers:ALL,expect:{ok:at(1)},
  });
  g.join('test',{suites:[older],when:'reached',strength:'required',why:'Check source execution on Node 22'});
};
