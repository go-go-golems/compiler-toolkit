import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import { scripts, workspaces } from '../../../15/CTK-CL-018--common-lisp-release-qualification/gate/81-install.ts';
import { history } from '../../../15/CTK-CL-018--common-lisp-release-qualification/gate/90-endurance.ts';

const driver = 'ttmp/2026/12/16/CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/scripts/08-scanner/';

export default (g: GateConfig) => {
  for (const [name, file] of [['cl/heap-recovery','92-recovery'],['cl/heap-interruption','94-native']]) {
    const what = 'Replay CL-018 ' + file + ' using the native heap scanner';
    g.suite({
      name, what, cwd:'.', report:'exit',
      argv:['bash','-ec','"$@" && TK_CHECKS=1 "$@"','both',...NODE,'--expose-gc',driver+file+'.mjs','{work}'],
      arch:['x64','arm64'],jobs:1,minutes:2,timeout:10,workspaces,
      inputs:{paths:[...history,scripts+'90-observe.mjs',driver+'92-session.mjs',driver+file+'.mjs',
        scripts+'92-debug.lisp',scripts+'92-budget.lisp',scripts+'92-limit.lisp',scripts+'94-native.lisp'],
        tools:NATIVE_TOOLS,npm:true},
      tiers:ALL,expect:{ok:at(1)},
    });
    g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  }
};
