import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import foreign, { scripts, source, sqlite, workspaces } from './67-foreign.ts';

export default (g: GateConfig) => {
  if (!g.fetch.get(sqlite)) foreign(g);
  const name = 'cl/ffi-release', what = 'Inspect callback heap lifetimes after nested SQLite exits';
  const probe = scripts+'39j-release.mjs';
  const run = NODE.join(' ')+' '+probe+' "$1"';
  g.suite({
    name, what, cwd:'.', report:'exit', argv:['bash','-ec',run+' && TK_CHECKS=1 '+run,name,source], fetch:[sqlite],
    arch:['x64'], jobs:1, minutes:3, timeout:12, workspaces,
    inputs:{paths:[probe],tools:NATIVE_TOOLS,npm:true}, expect:{ok:at(1)},tiers:ALL,
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
};
