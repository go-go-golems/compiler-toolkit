import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import { workspaces } from '../../CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/gate/50-scalar.ts';

export default (g: GateConfig) => {
  const name = 'cl/continuations', what = 'Check local calls, native return packets, root publication and independently linked closures';
  const test = [...NODE, '--test', 'test/native-stack.test.ts', 'test/storage-pressure.test.ts'].join(' ');
  // Nineteen cases on native and WebAssembly. The collector and grouped
  // restoration each add a case, and storage pressure supplies ten.
  g.suite({
    name, what, cwd: 'apps/common-lisp', report: 'node-test',
    argv: ['bash', '-ec', 'npm run check\n' + test + '\nTK_CHECKS=1 ' + test],
    arch: ['x64', 'arm64'], jobs: 1, minutes: 2, timeout: 10, workspaces,
    inputs: { tools: NATIVE_TOOLS, npm: true }, tiers: ALL,
    expect: { 'checks-off': at(50), 'checks-on': at(50) },
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
};
