import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

// Six original front cases, seventeen language cases, the browser bundle and the two cutover regressions.
export default (g: GateConfig) => {
  const run = [...NODE, '--test', 'test/front.test.ts', 'test/language.test.ts', 'test/browser.test.ts'].join(' ');
  g.suite({
    name: 'js/emission', what: 'Source compilation, module sessions and browser execution',
    cwd: 'apps/js', argv: ['bash', '-ec', run + ' && TK_CHECKS=1 ' + run],
    arch: ['x64'], report: 'node-test', jobs: 1, minutes: 1, timeout: 10, workspaces: ['apps/js'],
    expect: { 'checks-off': at(26), 'checks-on': at(26) }, tiers: ALL,
  });
  g.join('test', { suites: ['js/emission'], when: 'reached', strength: 'required', why: 'Source generator cutover' });
};
