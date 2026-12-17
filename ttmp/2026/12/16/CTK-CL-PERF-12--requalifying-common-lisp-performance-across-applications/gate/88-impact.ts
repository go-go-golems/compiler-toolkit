import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

const scripts = 'ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/';
const workspaces = ['apps/common-lisp','packages/run','packages/toolkit','packages/mid','packages/backend'];
export default (g:GateConfig) => {
  const probe = 'cl/impact-probe';
  const what = 'Probe module indexing and entry arguments across image restore, plus local SBCL availability';
  g.suite({
    name:probe, what, cwd:'.', report:'exit',
    argv:['bash','-ec',`
      TK_CHECKS=1 "$@"
      if command -v sbcl >/dev/null; then
        sbcl --version
        sbcl --noinform --no-sysinit --no-userinit --disable-debugger --load ${scripts}01-probe.lisp \\
          --eval "(assert (equal (build-report 0) '(1 2)))" --quit
      else
        echo 'SBCL absent'
      fi`, 'probe',...NODE,scripts+'01-probe.mjs'],
    arch:['x64','arm64'], jobs:1,minutes:1,timeout:1,tiers:ALL,workspaces,
    inputs:{paths:[scripts+'01-*'],tools:NATIVE_TOOLS,npm:true},expect:{ok:at(1)},
  });
  g.join('test',{suites:[probe],when:'reached',strength:'required',why:what});
  const inputs = {
    paths:[scripts+'02-*', scripts.slice(0,-8)+'sources/00-modules.json', scripts.slice(0,-8)+'sources/02-answers.json',
      'tools/uu/timed.sh','tools/uu/calib.c'],tools:NATIVE_TOOLS,npm:true,
  };
  for (const subset of ['ctk','sbcl']) {
    const name = 'cl/impact-'+subset;
    const what = 'Verify every impact set and every mutually dependent component on '+subset;
    // Full language checks have a wider allowance than the three-vertex probe.
    g.suite({name,what,cwd:'.',report:'exit',arch:subset==='sbcl'?['x64']:['x64','arm64'],
      argv:['bash','-ec','TK_CHECKS=1 "$@"','impact','python3','-B',scripts+'02-drive.py','check',subset],
      jobs:1,minutes:4,timeout:20,tiers:ALL,workspaces,inputs,expect:{ok:at(1)}});
    for (const event of ['test','checkpoint'] as const)
      g.join(event,{suites:[name],when:'reached',strength:'required',why:what});
  }
  g.timing.replace('bench/timed',t=>({
    ...t,arch:['x64'],list:undefined,build:undefined,workspaces,inputs,
    minutes:17,needs:['timing'],
    argv:['bash',scripts+'02-time.sh','{label}','{commit}',scripts+'02-drive.py','pilot'],
    results:{dir:'ctk-uu/results',files:['{label}.jsonl','{label}.state.txt'],to:scripts.slice(0,-8)+'sources'},
  }));
};
