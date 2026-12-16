import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE, NATIVE_TOOLS } from '#gate/lib.ts';
import { workspaces } from './50-scalar.ts';

export default (g: GateConfig) => {
  const name = 'cl/regions', what = 'Guarded whole-function loops, ordinary resumption and activation identity';
  const command = [...NODE, '--test', 'test/native-loop.test.ts'].join(' ');
  // Four control and packet cases across two backends, seven cross-cutting cases.
  g.suite({
    name, what, cwd: 'apps/common-lisp', report: 'node-test',
    argv: ['bash','-ec',command+'\nTK_CHECKS=1 '+command],
    arch: ['x64','arm64'], jobs: 1, minutes: 1, timeout: 10, workspaces,
    inputs: { tools:NATIVE_TOOLS, npm:true }, tiers: ALL,
    expect: { 'checks-off':at(11), 'checks-on':at(11) },
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
};
