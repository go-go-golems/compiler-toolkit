import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import { history } from '../../../15/CTK-CL-018--common-lisp-release-qualification/gate/90-endurance.ts';
import { scripts as prior, workspaces } from '../../../15/CTK-CL-018--common-lisp-release-qualification/gate/81-install.ts';

const own = 'ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/';

export default (g: GateConfig) => {
  const probe=own+'40-probe.mjs', node=[...NODE,'--expose-gc'].join(' ');
  g.suite({
    name:'cl/rss-probe',what:'Probe process-only residency and V8 counters',cwd:'.',report:'exit',workspaces,
    inputs:{paths:[probe],tools:NATIVE_TOOLS,npm:true},arch:['x64','arm64'],
    argv:['bash','-ec',node+' '+probe+' default && '+node+' --max-semi-space-size=1 '+probe+' one-mib'],
    jobs:1,minutes:1,timeout:10,tiers:ALL,expect:{ok:at(1)},
  });
  g.suite({
    name:'cl/rss-pages',what:'Check a streaming self-smaps reader against rollup and a known allocation',cwd:'.',report:'exit',workspaces,
    inputs:{paths:[own+'40-pages.*'],tools:NATIVE_TOOLS,npm:true},arch:['x64','arm64'],
    argv:[...NODE,'--expose-gc',own+'40-pages.mjs','calibrate'],
    jobs:1,minutes:1,timeout:10,tiers:ALL,expect:{ok:at(1)},
  });
  const paths=[...history,prior+'90-observe.mjs',prior+'91-churn.mjs',prior+'96-memory.mjs',
    own+'40-pages.*',own+'40-churn.mjs'];
  for(const backend of ['vm','native']) {
    const run=(scale:string,small=false)=>[node,small ? '--max-semi-space-size=1' : '',
      own+'40-churn.mjs',backend,'cohort',scale,small ? 'small' : 'default'].join(' ');
    g.suite({
      name:'cl/rss-'+backend,what:'Match early release and retention at two V8 limits on '+backend,
      cwd:'.',report:'exit',workspaces,inputs:{paths,tools:NATIVE_TOOLS,npm:true},arch:['x64','arm64'],
      argv:['bash','-ec',[run('release'),run('retain'),run('retain',true),run('release',true)].join(' && ')],
      // CL-018's four-process residency budget for the same 797-edit workload.
      jobs:1,minutes:backend==='native' ? 7 : 1,timeout:20,tiers:ALL,expect:{ok:at(1)},
    });
  }
};
