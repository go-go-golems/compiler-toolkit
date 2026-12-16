import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import { data, scripts as pins } from '../../CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/61-pinned.ts';
import { scripts, sourceInputs, workspaces } from './81-install.ts';

export default (g: GateConfig) => {
  const name = 'cl/install-systems', what = 'Load dependent ASDF systems and qualify incremental builds on an installed compiler';
  const cached = 'cl-install-'+data;
  g.fetch({name:cached,dir:data,what:'Preinstalled ASDF bootstrap for an offline installation',
    argv:['node',scripts+'81-present.mjs',data+'/cl-asdf/make-asdf.sh']});
  g.suite({
    name, what, cwd:'.', report:'exit', argv:[...NODE,scripts+'84-systems.mjs','{work}','{thirdParty}/'+data],
    arch:['x64','arm64'], jobs:1, minutes:4, timeout:30, workspaces, fetch:[cached],
    inputs:{paths:[...sourceInputs,scripts+'81-present.mjs',scripts+'81-roots.mjs',scripts+'84-*',
      scripts+'84-example/*',pins+'01-systems.json'],tools:NATIVE_TOOLS,npm:true},
    tiers:ALL,expect:{ok:at(1)},
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
};
