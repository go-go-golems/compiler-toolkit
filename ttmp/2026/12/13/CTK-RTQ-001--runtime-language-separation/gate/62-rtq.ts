import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE, NATIVE_TOOLS } from '#gate/lib.ts';

export default (g: GateConfig) => {
  for (const [name, files, count] of [
    ['bindings', ['rtq-bindings'], 2],
    ['collector', ['rtq', 'rtq-compiler', 'rtq-classes', 'rtq-builtins', 'gc'], 68],
  ] as const) {
    const run = [...NODE, '--test', ...files.map(f => 'test/' + f + '.test.ts')].join(' ');
    const suite = 'rtq/' + name;
    g.suite({
      name: suite, what: 'RTQ ' + name, cwd: 'apps/js', argv: ['bash', '-ec', run + ' && TK_CHECKS=1 ' + run],
      report: 'node-test', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
      workspaces: ['apps/js'], inputs: { tools: NATIVE_TOOLS },
      expect: { 'checks-off': at(count), 'checks-on': at(count) }, tiers: ALL,
    });
    g.join('test', { suites: [suite], when: 'reached', strength: 'required', why: 'Exercise RTQ runtime declarations and layouts' });
  }
};
