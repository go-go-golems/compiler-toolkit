import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import pinned, { data, scripts } from './61-pinned.ts';
import image from './69-image.ts';

// Receipts from the current world revision. Historical producers remain
// in their original tickets and are checked by the upgrade matrix.
const sources = 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources';
export default (g: GateConfig) => {
  if (!g.fetch.get(data)) pinned(g);
  if (!g.suite.get('cl/image')) image(g);
  for (const task of ['process','stress','emit','receive','system']) {
    const name = 'cl/image-'+task, system = task === 'system';
    const what = 'Reopen live CTK images across processes, architectures and backends ('+task+')';
    const files = ['43-process.mjs','sample/*'];
    const pins = task === 'receive' ? ['x64','arm64'].map(arch => sources+'/43-'+arch+'.txt') : [];
    if (system) files.push('20-fixture.mjs','44-live-system.mjs');
    g.suite({
      name, what, cwd: '.', report: 'exit',
      argv: system ? [...NODE, scripts+'44-live-system.mjs','{thirdParty}/'+data]
        : [...NODE, scripts+'43-process.mjs',task,...(task==='receive' ? [sources] : [])],
      arch: ['x64','arm64'], jobs:1, minutes:1, timeout:60, fetch:system ? [data] : [],
      workspaces: ['apps/common-lisp','packages/toolkit','packages/mid','packages/run','packages/backend'],
      inputs:{ paths:files.map(f=>scripts+f).concat(pins), tools:NATIVE_TOOLS, npm:true },
      expect:{ok:at(1)},tiers:ALL,
    });
    g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  }
};
