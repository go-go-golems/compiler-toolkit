import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const run = [...NODE, '--test', 'test/numbers-types.test.ts'].join(' ');
  g.suite({
    name: 'js/numbers', what: 'Static number rules including possible BigInt negation',
    cwd: 'apps/js', argv: ['bash', '-ec', run + ' && TK_CHECKS=1 ' + run],
    arch: ['x64'], report: 'node-test', jobs: 1, minutes: 1, timeout: 10, workspaces: ['apps/js'],
    expect: { 'checks-off': at(6), 'checks-on': at(6) }, tiers: ALL,
  });
  g.join('test', { suites: ['js/numbers'], when: 'reached', strength: 'required', why: 'PR stack JS number regression' });
};
