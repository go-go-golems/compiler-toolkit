import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import pinned, { data, scripts } from './61-pinned.ts';

export default (g: GateConfig) => {
  if (!g.fetch.get(data)) pinned(g);
  for (const mode of ['control','window']) {
    const name = 'cl/gc-'+mode, what = 'Measure native window retention (' + mode + ')';
    g.suite({
      name, what, cwd:'.', report:'exit',
      argv:[...NODE,'--expose-gc',scripts+'49-window.mjs',mode],
      arch:['x64','arm64'], jobs:1, minutes:1, timeout:10,
      workspaces:['packages/run','packages/toolkit','packages/mid','packages/backend'],
      inputs:{paths:[scripts+'49-*'],tools:NATIVE_TOOLS,npm:true},expect:{ok:at(1)},tiers:ALL,
    });
    g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  }
};
