import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE, NATIVE_TOOLS } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const ticket = 'ttmp/2026/12/13/CTK-RTQ-001--runtime-language-separation';
  g.suite({
    name: 'rtq/terms', what: 'Two term encodings across a moving call in RTQ and direct Mid',
    cwd: '.', argv: [...NODE, ticket + '/scripts/02-terms.mjs'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/js'], inputs: { paths: [ticket + '/scripts/**'], tools: NATIVE_TOOLS, npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['rtq/terms'], when: 'reached', strength: 'required', why: 'Check term movement' });
  for (const [name, files, count] of [
    ['bindings', ['rtq-bindings'], 2],
    ['sources', ['regexp', 'conversions'], 23],
    ['collector', ['rtq', 'rtq-compiler', 'rtq-classes', 'rtq-builtins', 'gc'], 68],
  ] as const) {
    const run = [...NODE, '--test', '--test-concurrency=1', ...files.map(f => 'test/' + f + '.test.ts')].join(' ');
    const suite = 'rtq/' + name;
    g.suite({
      name: suite, what: 'RTQ ' + name, cwd: 'apps/js', argv: ['bash', '-ec', run + ' && TK_CHECKS=1 ' + run],
      report: 'node-test', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
      workspaces: ['apps/js'], inputs: { tools: NATIVE_TOOLS },
      // regexp.test.ts deliberately runs its Mid comparison only with checks off.
      expect: { 'checks-off': at(count), 'checks-on': at(name === 'sources' ? count - 1 : count) }, tiers: ALL,
    });
    g.join('test', { suites: [suite], when: 'reached', strength: 'required', why: 'Exercise RTQ runtime declarations and layouts' });
  }
};
