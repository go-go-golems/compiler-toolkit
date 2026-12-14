import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

// Six original front cases, seventeen language cases, the browser bundle, the two cutover regressions and six static number cases.
export default (g: GateConfig) => {
  const run = [...NODE, '--test', 'test/front.test.ts', 'test/language.test.ts', 'test/browser.test.ts', 'test/numbers-types.test.ts'].join(' ');
  g.suite({
    name: 'js/emission', what: 'Source compilation, module sessions and browser execution',
    cwd: 'apps/js', argv: ['bash', '-ec', run + ' && TK_CHECKS=1 ' + run],
    arch: ['x64'], report: 'node-test', jobs: 1, minutes: 1, timeout: 10, workspaces: ['apps/js'],
    expect: { 'checks-off': at(32), 'checks-on': at(32) }, tiers: ALL,
  });
  g.join('test', { suites: ['js/emission'], when: 'reached', strength: 'required', why: 'Source generator cutover' });
};
