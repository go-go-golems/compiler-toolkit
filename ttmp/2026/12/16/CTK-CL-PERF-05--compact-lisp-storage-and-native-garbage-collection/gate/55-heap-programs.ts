import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import { workspaces } from '../../../15/CTK-CL-018--common-lisp-release-qualification/gate/81-install.ts';

const ticket = 'ttmp/2026/12/16/CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/';
const scripts = ticket + 'scripts/';
const inputs = { paths: [
  'ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/scripts/40-program.lisp',
  scripts+'06-control.ts',scripts+'07-*', 'tools/uu/timed.sh','tools/uu/calib.c',
], tools:NATIVE_TOOLS, npm:true };

export default (g: GateConfig) => {
  const name='cl/heap-programs', what='Check all CL-016 computations for the stock, packed and native scanning heaps';
  const run = [...NODE,scripts+'07-programs.mjs'].join(' ');
  g.suite({
    name,what,cwd:'.',report:'exit',workspaces,inputs,
    argv:['bash','-ec',['vm','native'].flatMap(e=>['control','candidate','scan'].map(v=>run+' '+e+' '+v)).join(' && ')],
    arch:['x64','arm64'],jobs:1,minutes:1,timeout:10,tiers:ALL,expect:{ok:at(1)},
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  g.timing.replace('bench/timed', t => ({
    ...t,arch:['x64'],list:undefined,build:undefined,workspaces,inputs,
    argv:['bash',scripts+'07-timing.sh','{label}','{commit}'],
    results:{dir:'ctk-uu/results',files:['{label}.jsonl','{label}.state.txt'],to:ticket+'sources'},
  }));
};
