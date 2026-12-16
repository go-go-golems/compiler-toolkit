import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

export const scripts = 'ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/';
export const workspaces = ['apps/common-lisp','packages/toolkit','packages/mid','packages/run','packages/backend'];
export const sqlite = 'sqlite-3.54.1';
export const source = '{thirdParty}/'+sqlite+'/0/sqlite-amalgamation-3540100';
export default (g: GateConfig) => {
  g.fetch({ name:sqlite, what:'SQLite sources from the C workload manifest', argv:[...NODE,scripts+'35-sqlite.mjs'] });
  g.suite({
    name:'cl/ffi-types', what:'Probe C11 declarations and lossless Node-API conversions', cwd:'.',
    argv:[...NODE,scripts+'35-types.mjs'], report:'exit', arch:['x64'], jobs:1, minutes:1, timeout:10, workspaces,
    inputs:{paths:[scripts+'35-types.mjs'],tools:NATIVE_TOOLS,npm:true}, expect:{ok:at(1)},tiers:ALL,
  });
  g.join('test',{suites:['cl/ffi-types'],when:'reached',strength:'required',why:'Probe before emitting signatures'});
  g.suite({
    name:'cl/ffi-drift', what:'Reject a wrong C return type at compile time', cwd:'.',
    argv:[...NODE,scripts+'37-drift.mjs'], report:'exit', arch:['x64'], jobs:1, minutes:1, timeout:10, workspaces,
    inputs:{paths:[scripts+'37-drift.mjs'],tools:NATIVE_TOOLS,npm:true}, expect:{ok:at(1)},tiers:ALL,
  });
  g.join('test',{suites:['cl/ffi-drift'],when:'reached',strength:'required',why:'Verify static C signature check'});
  const tests = NODE.join(' ') + ' --test apps/common-lisp/test/foreign.test.ts';
  g.suite({
    name:'cl/ffi', what:'Generated Node-API operations, handle leases and nested callbacks in both backends',
    cwd:'.', argv:['bash','-ec',tests+' && TK_CHECKS=1 '+tests], report:'exit',
    arch:['x64','arm64'], jobs:1, minutes:1, timeout:10, workspaces,
    inputs:{paths:['apps/common-lisp/test/foreign.test.ts'],tools:NATIVE_TOOLS,npm:true},
    expect:{ok:at(1)},tiers:ALL,
  });
  g.join('test',{suites:['cl/ffi'],when:'reached',strength:'required',why:'Exercise foreign operations through real C code'});
  g.suite({
    name:'cl/sqlite-probe', what:'Probe nested sqlite3_exec and memory database configuration', cwd:'.',
    argv:[...NODE,scripts+'38-probe.mjs',source,'{work}'], report:'exit', arch:['x64'],
    jobs:1, minutes:1, timeout:10, workspaces, fetch:[sqlite],
    inputs:{paths:[scripts+'38-probe.*'],tools:NATIVE_TOOLS,npm:true}, expect:{ok:at(1)},tiers:ALL,
  });
  g.join('test',{suites:['cl/sqlite-probe'],when:'reached',strength:'required',why:'Check SQLite callback contract before binding'});
  const query = NODE.join(' ') + ' '+scripts+'38-sqlite.mjs "$1"';
  g.suite({
    name:'cl/sqlite', what:'Run the generated SQLite binding through Lisp callbacks, transfer, teardown and image restore',
    cwd:'.', argv:['bash','-ec',query+' && TK_CHECKS=1 '+query,'cl/sqlite',source], report:'exit',
    arch:['x64','arm64'], jobs:1, minutes:3, timeout:12, workspaces, fetch:[sqlite],
    inputs:{paths:[scripts+'38-sqlite.mjs','apps/common-lisp/test/sqlite.ts'],tools:NATIVE_TOOLS,npm:true},
    expect:{ok:at(1)},tiers:ALL,
  });
  g.join('test',{suites:['cl/sqlite'],when:'reached',strength:'required',why:'Exercise SQLite callbacks and saved images'});
  g.suite({
    name:'cl/alien-probe',what:'Check SBCL callback ABI, text vectors, cancellation and nested SQLite statements',
    cwd:'.',argv:['bash','-ec','here="$(pwd)/$2" && cd "$1" && bash "$here/39g-build.sh" -O0 "$3" && sbcl --noinform --no-userinit --no-sysinit --disable-debugger --script "$here/39g-probe.lisp" "$here/39g-alien.lisp"',
      'cl/alien-probe','{work}',scripts,source],report:'exit',
    arch:['x64'], jobs:1, minutes:1, timeout:10, workspaces, fetch:[sqlite],
    inputs:{paths:[scripts+'39g-*'],tools:NATIVE_TOOLS,npm:true},expect:{ok:at(1)},tiers:ALL,
  });
  g.join('test',{suites:['cl/alien-probe'],when:'reached',strength:'required',why:'Verify SBCL FFI through the same adapter'});
  const name = 'cl/ffi-probe';
  const what = 'Check typed Node-API calls, scoped handles and synchronous SQLite cancellation';
  g.suite({
    name, what, cwd:'.', argv:[...NODE,scripts+'35-node.mjs',source], report:'exit',
    arch:['x64','arm64'], jobs:1, minutes:1, timeout:10, workspaces, fetch:[sqlite],
    inputs:{paths:[scripts+'35-node.*'],tools:NATIVE_TOOLS,npm:true},
    expect:{ok:at(1)},tiers:ALL,
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
};
