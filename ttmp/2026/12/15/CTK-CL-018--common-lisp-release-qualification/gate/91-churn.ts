import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import { scripts, workspaces } from './81-install.ts';
import { history } from './90-endurance.ts';

const command = (backend: string,series: string,scale: string) =>
  [...NODE,'--expose-gc',scripts+'91-churn.mjs',backend,series,scale].join(' ');

export default (g: GateConfig) => {
  const paths = [...history,scripts+'90-observe.mjs',scripts+'91-churn.mjs'];
  const name = 'cl/churn-pilot', what = 'Exercise one measured batch in every ownership phase and backend';
  g.suite({
    name, what, cwd:'.', report:'exit',
    argv:['bash','-ec',['vm','native'].flatMap(b=>['single','cohort'].map(s=>command(b,s,'pilot'))).join(' && ')],
    arch:['x64','arm64'],jobs:1,minutes:1,timeout:10,workspaces,
    inputs:{paths,tools:NATIVE_TOOLS,npm:true},tiers:ALL,expect:{ok:at(1)},
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  // r8823's slower host projects just under 12 minutes per full native
  // session and under one minute per VM session. Each job runs two processes.
  for (const backend of ['vm','native']) for (const series of ['single','cohort']) {
    const name = 'cl/churn-'+backend+'-'+series;
    const what = 'Sustained '+series+' replacement with observed live owners on '+backend;
    const run = command(backend,series,'full');
    g.suite({
      name, what, cwd:'.', report:'exit', argv:['bash','-ec',run+' && TK_CHECKS=1 '+run],
      arch:['x64','arm64'],jobs:1,minutes:backend==='native'?24:2,
      timeout:backend==='native'?60:10,workspaces,
      inputs:{paths,tools:NATIVE_TOOLS,npm:true},tiers:ALL,expect:{ok:at(1)},
    });
    g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  }
};
