import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import { scripts, workspaces } from './81-install.ts';
import { history } from './90-endurance.ts';

export default (g: GateConfig) => {
  const dir='sqlite-3.54.1', source=dir+'/0/sqlite-amalgamation-3540100';
  const sqlite='cl-endurance-sqlite';
  g.fetch({name:sqlite,dir,what:'Cached SQLite 3.54.1 amalgamation for synchronous C callback tests',
    argv:['node',scripts+'81-present.mjs',source+'/sqlite3.c']});

  function fixture(id:string, file:string, what:string, database=false) {
    const name = 'cl/fault-'+id;
    g.suite({
      name, what, cwd:'.', report:'exit',
      argv:['bash','-ec','"$@" && TK_CHECKS=1 "$@"','both',...NODE,'--expose-gc',scripts+file+'.mjs','{work}',
        ...database ? ['{thirdParty}/'+source] : []],
      arch:['x64','arm64'], jobs:1, minutes:database ? 4 : 2, timeout:10, workspaces, fetch:database ? [sqlite] : [],
      inputs:{paths:[...history,scripts+'90-observe.mjs',scripts+'92-session.mjs',scripts+file+'*',
        ...id==='recovery' ? [scripts+'92-debug.lisp',scripts+'92-budget.lisp',scripts+'92-limit.lisp'] : [],
        ...database ? [scripts+'81-present.mjs'] : []],tools:NATIVE_TOOLS,npm:true},
      tiers:ALL,expect:{ok:at(1)},
    });
    g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  }
  fixture('recovery','92-recovery','Inspect live frames and transfer through restarts, cleanup and bounded heap exhaustion');
  fixture('load','93-load','Cut a real nested LOAD at a form boundary, unwind, verify descriptor ownership and retry');
  fixture('native','94-native','Collect every suspended operation and force a guarded miss and a cleanup after interruption');
  fixture('sqlite','95-sqlite','Unwind nested SQLite row callbacks and collect during pending foreign exits',true);
};
