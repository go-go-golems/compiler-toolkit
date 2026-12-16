import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const name = 'cl/home-tests', what = 'Stable placement in both compiler checks modes, including GC and unwinding';
  const tests = ['packages/mid/test/slots.test.ts', 'packages/mid/test/gcroots-precise.test.ts',
    ...['homes', 'frame', 'sites', 'machine'].map(s => 'apps/common-lisp/test/native-' + s + '.test.ts')];
  const command = NODE.join(' ') + ' --test --test-concurrency=1 ' + tests.join(' ');
  g.suite({
    name, what, cwd: '.', argv: ['bash', '-ec', command + '\nTK_CHECKS=1 ' + command],
    report: 'node-test', arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 20,
    workspaces: ['apps/common-lisp', 'packages/run', 'packages/backend', 'packages/mid', 'packages/toolkit'],
    inputs: { paths: [...tests, 'apps/common-lisp/test/native-web.ts'], tools: NATIVE_TOOLS, npm: true },
    // 2 allocation properties, 13 precise GC tests, 3 new Lisp cases and 12 existing site/frame/machine tests.
    expect: { 'checks-off': at(30), 'checks-on': at(30) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
};
