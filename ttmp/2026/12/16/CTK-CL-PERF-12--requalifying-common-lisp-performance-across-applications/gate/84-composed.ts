import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

const scripts='ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/';
export default (g: GateConfig) => {
  const name='cl/qualified-composition';
  const what='Qualify image feedback, guarded reads, private callers and live product eviction in one process family';
  // Same two-mode, fresh-process fixture allowance as PERF-07/78-composition.
  const workspaces=['apps/common-lisp','packages/run','packages/toolkit','packages/mid','packages/backend'];
  g.suite({name,what,cwd:'.',report:'exit',arch:['x64','arm64'],jobs:1,minutes:2*3,timeout:2*30,
    argv:['bash','-ec','"$@"; TK_CHECKS=1 "$@"','composed','python3','-B',scripts+'08-check.py',...NODE],
    workspaces,
    inputs:{paths:[scripts+'08-*'],tools:NATIVE_TOOLS,npm:true},expect:{ok:at(1)},tiers:ALL});
  for (const event of ['test','checkpoint'] as const)
    g.join(event,{suites:[name],when:'reached',strength:'required',why:what});
  const calls='cl/call-arguments', reason='Check host and native caller packets and their roots under reentry';
  // Thirteen platform cases and ten native machine cases. Use the same
  // type-check plus two test passes as PERF-10's focused continuation suite.
  const test = [...NODE,'--test','test/native-machine.test.ts','test/platform.test.ts'].join(' ');
  g.suite({name:calls,what:reason,cwd:'apps/common-lisp',report:'node-test',arch:['x64','arm64'],
    argv:['bash','-ec','npm run check\n'+test+'\nTK_CHECKS=1 '+test],
    jobs:1,minutes:2,timeout:10,workspaces,inputs:{tools:NATIVE_TOOLS,npm:true},
    expect:{'checks-off':at(23),'checks-on':at(23)},tiers:ALL});
  g.join('test',{suites:[calls],when:'reached',strength:'required',why:reason});
};
