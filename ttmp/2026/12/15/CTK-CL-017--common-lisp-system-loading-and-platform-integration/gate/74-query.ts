import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import pinned, { data, scripts } from './61-pinned.ts';
import foreign from './67-foreign.ts';

export default (g: GateConfig) => {
  if (!g.fetch.get(data)) pinned(g);
  const sqlite = 'sqlite-3.54.1';
  if (!g.fetch.get(sqlite)) foreign(g);
  const name = 'cl/restored-query', what = 'Run a saved database client before and after recompiling its provider';
  const argv = [...NODE,scripts+'48-query.mjs','{thirdParty}/'+data,
    '{thirdParty}/'+sqlite+'/0/sqlite-amalgamation-3540100'];
  g.suite({
    name, what, cwd:'.', report:'exit',
    argv:['bash','-ec','"$@" && TK_CHECKS=1 "$@"','query',...argv],
    arch:['x64','arm64'], jobs:1, minutes:6, timeout:30, fetch:[data,sqlite],
    workspaces:['apps/common-lisp','packages/run','packages/toolkit','packages/mid','packages/backend'],
    inputs:{paths:['48-*','20-fixture.mjs','sample/*'].map(p=>scripts+p),tools:NATIVE_TOOLS,npm:true},
    expect:{ok:at(1)},tiers:ALL,
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
};
