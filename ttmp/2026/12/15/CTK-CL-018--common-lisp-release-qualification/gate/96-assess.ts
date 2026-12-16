import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';
import { scripts, ticket } from './81-install.ts';
import { history } from './90-endurance.ts';

export default (g: GateConfig) => {
  const name='cl/churn-records', what='Reconcile the full two-host series against the ownership schedule';
  g.suite({
    name,what,cwd:'.',report:'exit',argv:[...NODE,scripts+'96-assess.mjs'],
    arch:['x64'],jobs:1,minutes:1,timeout:10,workspaces:[],tiers:ALL,expect:{ok:at(1)},
    inputs:{paths:[...history,scripts+'90-observe.mjs',scripts+'96-assess.mjs',ticket+'sources/91-full-raw.txt.gz',
      ticket+'sources/95-raw.txt',ticket+'sources/96-memory-raw.txt.gz',ticket+'sources/96-repeat-raw.txt.gz']},
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
};
