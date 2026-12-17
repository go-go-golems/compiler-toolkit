import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

const scripts='ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/';
export default (g: GateConfig) => {
  const name='cl/qualified-composition';
  const what='Qualify image feedback, guarded reads, private callers and live product eviction in one process family';
  // Same two-mode, fresh-process fixture allowance as PERF-07/78-composition.
  g.suite({name,what,cwd:'.',report:'exit',arch:['x64','arm64'],jobs:1,minutes:2*3,timeout:2*30,
    argv:['bash','-ec','"$@"; TK_CHECKS=1 "$@"','composed','python3','-B',scripts+'08-check.py',...NODE],
    workspaces:['apps/common-lisp','packages/run','packages/toolkit','packages/mid','packages/backend'],
    inputs:{paths:[scripts+'08-*'],tools:NATIVE_TOOLS,npm:true},expect:{ok:at(1)},tiers:ALL});
  for (const event of ['test','checkpoint'] as const)
    g.join(event,{suites:[name],when:'reached',strength:'required',why:what});
};
