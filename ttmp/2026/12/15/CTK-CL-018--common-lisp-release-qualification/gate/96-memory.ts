import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import { scripts, workspaces } from './81-install.ts';
import { history } from './90-endurance.ts';

export default (g:GateConfig)=>{
  const name='cl/residency-probe', what='Probe self RSS, V8 physical heap and the glibc allocation observer';
  const observer=scripts+'96-memory.mjs';
  g.suite({
    name,what,cwd:'.',report:'exit',argv:[...NODE,scripts+'96-probe.mjs'],
    arch:['x64','arm64'],jobs:1,minutes:1,timeout:10,workspaces,tiers:ALL,expect:{ok:at(1)},
    inputs:{paths:[observer,scripts+'96-probe.mjs'],tools:NATIVE_TOOLS,npm:true},
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  for (const backend of ['vm','native']) for (const repeat of [false,true]) {
    const name='cl/residency-'+(repeat?'repeat-':'')+backend;
    const what=(repeat ? 'Revisit three equal retained peaks on ' : 'Observe equal-edit release and retention plus one host trim on ')+backend;
    const driver=scripts+'91-churn.mjs';
    const command=[...NODE,'--expose-gc',driver,backend,'cohort'].join(' ');
    const scales=repeat ? ['repeat'] : ['release','retain'];
    const runs=['','TK_CHECKS=1 '].flatMap(prefix=>scales.map(scale=>prefix+command+' '+scale));
    g.suite({
      name,what,cwd:'.',report:'exit',argv:['bash','-ec',runs.join(' && ')],
      arch:repeat ? ['x64'] : ['x64','arm64'],jobs:1,minutes:backend==='native' ? (repeat ? 10 : 7) : 1,
      timeout:repeat ? 30 : 20,workspaces,tiers:ALL,expect:{ok:at(1)},
      inputs:{paths:[...history,observer,driver,scripts+'90-observe.mjs'],tools:NATIVE_TOOLS,npm:true},
    });
    g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  }
};
