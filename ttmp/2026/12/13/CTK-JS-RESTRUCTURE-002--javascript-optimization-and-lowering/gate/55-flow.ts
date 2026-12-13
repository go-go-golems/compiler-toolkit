import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

// Eight effect cases and fourteen profile cases independent of a pinned Node capture.
export default (g: GateConfig) => {
  const run = [...NODE, '--test', 'test/map-effects.test.ts', 'test/profile.test.ts'].join(' ');
  g.suite({
    name: 'js/flow', what: 'Profile algebra, recorder and speculative flow',
    cwd: 'apps/js', argv: ['bash', '-ec', run + ' && TK_CHECKS=1 ' + run],
    arch: ['x64'], report: 'node-test', jobs: 1, minutes: 1, timeout: 10, workspaces: ['apps/js'],
    expect: { 'checks-off': at(22), 'checks-on': at(22) }, tiers: ALL,
  });
  g.join('test', { suites: ['js/flow'], when: 'reached', strength: 'required', why: 'Profile and resume flow' });
};
