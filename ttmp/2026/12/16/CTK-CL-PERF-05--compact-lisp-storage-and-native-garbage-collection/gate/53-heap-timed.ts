import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import { scripts as prior, workspaces } from '../../../15/CTK-CL-018--common-lisp-release-qualification/gate/81-install.ts';
import { history } from '../../../15/CTK-CL-018--common-lisp-release-qualification/gate/90-endurance.ts';

const ticket = 'ttmp/2026/12/16/CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/';
const scripts = ticket + 'scripts/';
const inputs = { paths: [
  ...history, prior+'90-observe.mjs', scripts+'04-*', 'tools/uu/timed.sh','tools/uu/calib.c',
], tools:NATIVE_TOOLS, npm:true };

export default (g: GateConfig) => {
  const name='cl/heap-traversal', what='Compare native and host traversal against independent list sums';
  const run = [...NODE,scripts+'04-native.mjs'].join(' ');
  g.suite({
    name,what,cwd:'.',report:'exit',workspaces,inputs,
    argv:['bash','-ec',['heap plain','heap scan','heap batch','vm plain','vm scan','native plain','native scan'].map(e=>run+' '+e).join(' && ')],
    arch:['x64','arm64'],jobs:1,minutes:1,timeout:10,tiers:ALL,expect:{ok:at(1)},
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  g.timing.replace('bench/timed', t => ({
    ...t,arch:['x64'],list:undefined,build:undefined,workspaces,inputs,
    argv:['bash',scripts+'04-timing.sh','{label}','{commit}'],
    results:{dir:'ctk-uu/results',files:['{label}.jsonl','{label}.state.txt'],to:ticket+'sources'},
  }));
};
