import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const name = 'cl/image', what = 'Saved program roots, restored identity and quiescent sessions';
  const run = NODE.join(' ') + ' --test test/image.test.ts';
  g.suite({
    name, what, cwd: 'apps/common-lisp', argv: ['bash','-ec',run+'\nTK_CHECKS=1 '+run],
    report: 'node-test', arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/mid', 'packages/toolkit','packages/run','packages/backend'],
    inputs: { tools:NATIVE_TOOLS, npm: true },
    expect: { 'checks-off': at(3), 'checks-on': at(3) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
};
