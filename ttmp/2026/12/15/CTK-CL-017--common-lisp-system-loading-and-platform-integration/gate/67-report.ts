import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const ticket = 'ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/';
  const report = ticket + 'scripts/39i-report.py';
  const data = ticket + 'sources/cl17-foreign';
  const name = 'cl/ffi-report';
  const what = 'Check the per-iteration counters and balanced foreign-call timing rotation';
  g.suite({
    name, what, cwd:'.', report:'exit', argv:['python3',report,data+'.jsonl'],
    arch:['x64'], jobs:1, minutes:1, timeout:10, workspaces:[],
    inputs:{ paths:[report,data+'.jsonl',data+'.state.txt'] },
    expect:{ok:at(1)},tiers:ALL,
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
};
