import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import { scripts as prior, workspaces } from '../../../15/CTK-CL-018--common-lisp-release-qualification/gate/81-install.ts';
import { history } from '../../../15/CTK-CL-018--common-lisp-release-qualification/gate/90-endurance.ts';

const ticket = 'ttmp/2026/12/16/CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/';
const scripts = ticket + 'scripts/';
const inputs = { paths: [
  ...history, prior+'90-observe.mjs', scripts+'06-*', 'tools/uu/timed.sh','tools/uu/calib.c',
], tools:NATIVE_TOOLS, npm:true };

export default (g: GateConfig) => {
  const name='cl/heap-pair', what='Check paired control and candidate on the same list populations';
  const run = [...NODE,'--expose-gc',scripts+'06-compare.mjs'].join(' ');
  g.suite({
    name,what,cwd:'.',report:'exit',workspaces,inputs,
    argv:['bash','-ec',['heap','vm','native'].flatMap(e=>['control','candidate'].map(v=>run+' '+e+' diagnostic debug debug 0 '+v)).join(' && ')],
    arch:['x64','arm64'],jobs:1,minutes:1,timeout:10,tiers:ALL,expect:{ok:at(1)},
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  g.timing.replace('bench/timed', t => ({
    ...t,arch:['x64'],list:undefined,build:undefined,workspaces,inputs,
    argv:['bash',scripts+'06-timing.sh','{label}','{commit}'],
    results:{dir:'ctk-uu/results',files:['{label}.jsonl','{label}.state.txt'],to:ticket+'sources'},
  }));
};
