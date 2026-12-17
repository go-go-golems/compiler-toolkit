import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE, NATIVE_TOOLS } from '#gate/lib.ts';

const scripts = 'ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/scripts/';
export default (g:GateConfig) => {
  const name = 'cl/profile-probe';
  const what = 'Check the diagnostic sampling interface required by the service worker';
  g.suite({
    name, what, cwd:'.', report:'exit', argv:[...NODE,scripts+'04-probe.mjs'],
    arch:['x64'], jobs:1,minutes:1,timeout:1,tiers:ALL,workspaces:['apps/common-lisp'],
    inputs:{paths:[scripts+'04-probe.mjs'],tools:NATIVE_TOOLS,npm:true},expect:{ok:at(1)},
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  // This extension is loaded after 76-attribution. Only change the driver.
  g.timing.replace('bench/timed',t=>{
    const original = scripts+'01-drive.py';
    if (!t.argv.includes(original)) throw Error('link 76-attribution and unlink other timing overrides first');
    return {...t,argv:t.argv.map(v=>v===original?scripts+'04-drive.py':v),
      inputs:{...t.inputs,paths:[...(t.inputs?.paths ?? []),scripts+'04-*']}};
  });
};
