import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  for (const [name, what, files, count] of [
    ['cl/image', 'Saved program roots, restored identity and quiescent sessions', 'test/image.test.ts', 16],
    ['cl/image-objects', 'Method ownership, slot and class lifetimes through collection',
      'test/generics.test.ts test/classes.test.ts test/condition-classes.test.ts', 54],
  ] as const) {
    const run = NODE.join(' ') + ' --test ' + files;
    g.suite({
      name, what, cwd: 'apps/common-lisp', argv: ['bash','-ec',run+'\nTK_CHECKS=1 '+run],
      report: 'node-test', arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 10,
      workspaces: ['apps/common-lisp', 'packages/mid', 'packages/toolkit','packages/run','packages/backend'],
      inputs: { tools:NATIVE_TOOLS, npm: true },
      expect: { 'checks-off': at(count), 'checks-on': at(count) }, tiers: ALL,
    });
    g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
  }
};
