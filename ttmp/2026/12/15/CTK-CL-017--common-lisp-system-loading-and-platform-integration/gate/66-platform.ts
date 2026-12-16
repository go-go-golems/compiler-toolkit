import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

const scripts = 'ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/';
const workspaces = ['apps/common-lisp','packages/toolkit','packages/mid','packages/run','packages/backend'];
export default (g: GateConfig) => {
  const name = 'cl/platform-probe';
  const what = 'Check the Common Lisp platform clock, delay, module, and callback prerequisites';
  g.suite({
    name, what, cwd:'.', argv:[...NODE,scripts+'30-probe.mjs'], report:'exit',
    arch:['x64'], jobs:1, minutes:1, timeout:10, workspaces,
    inputs:{paths:[scripts+'30-*'],tools:NATIVE_TOOLS,npm:true},
    expect:{ok:at(1)},tiers:ALL,
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  const calendar = 'cl/calendar-reference';
  g.suite({
    name:calendar, what:'Compare every UTC month end in a Gregorian cycle to SBCL',
    cwd:'.', argv:[...NODE,scripts+'32-calendar.mjs'], report:'exit',
    arch:['x64'], jobs:1, minutes:1, timeout:10, workspaces,
    inputs:{paths:[scripts+'32-calendar.mjs'],tools:NATIVE_TOOLS,npm:true},
    expect:{ok:at(1)},tiers:ALL,
  });
  g.join('test',{suites:[calendar],when:'reached',strength:'required',why:'Cross-check calendar arithmetic'});
  const observe = NODE.join(' ') + ' --test apps/common-lisp/test/tracing.test.ts';
  g.suite({
    name:'cl/tracing', what:'Observe Lisp and native calls, transfers, clock deltas and restored tracing',
    cwd:'.', argv:['bash','-ec',observe+' && TK_CHECKS=1 '+observe], report:'exit',
    arch:['x64','arm64'], jobs:1, minutes:1, timeout:10, workspaces,
    inputs:{paths:['apps/common-lisp/test/tracing.test.ts'],tools:NATIVE_TOOLS,npm:true},
    expect:{ok:at(1)},tiers:ALL,
  });
  g.join('test',{suites:['cl/tracing'],when:'reached',strength:'required',why:'Verify native and VM trace observations'});
  const test = NODE.join(' ') + ' --test apps/common-lisp/test/platform.test.ts';
  const focus = 'cl/platform';
  g.suite({
    name: focus, what: 'Standard host bindings, module resolution and file transcript with a collecting world',
    cwd:'.', argv:['bash','-ec',test+' && TK_CHECKS=1 '+test], report:'exit',
    arch:['x64','arm64'], jobs:1, minutes:1, timeout:10, workspaces,
    inputs:{paths:['apps/common-lisp/test/platform.test.ts'],tools:NATIVE_TOOLS,npm:true},
    expect:{ok:at(1)},tiers:ALL,
  });
  g.join('test',{suites:[focus],when:'reached',strength:'required',why:'Validate standard host behavior in both checks modes'});
};
