import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const name = 'cl/native-application', what = 'Check the native application boundary and mixed Lisp execution';
  const tests = 'apps/common-lisp/test/native-*.test.ts apps/common-lisp/test/numeric.test.ts';
  const command = NODE.join(' ') + ' --test --test-concurrency=1 ' + tests;
  g.suite({
    name, what, cwd: '.', argv: ['bash', '-ec', command + '\nTK_CHECKS=1 ' + command],
    report: 'node-test', arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 20,
    workspaces: ['apps/common-lisp', 'packages/run', 'packages/backend', 'packages/mid', 'packages/toolkit'],
    inputs: { paths: [...tests.split(' '), 'apps/common-lisp/test/native-web.ts'], tools: NATIVE_TOOLS, npm: true },
    expect: { 'checks-off': at(43), 'checks-on': at(43) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
};
