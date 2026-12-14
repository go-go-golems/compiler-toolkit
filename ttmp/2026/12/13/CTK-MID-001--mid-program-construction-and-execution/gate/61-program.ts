import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE, WASI_LIBC, NATIVE_TOOLS } from '#gate/lib.ts';

export default (g: GateConfig) => {
  for (const [name, files, count] of [
    ['c', ['compile', 'link', 'wasi-fs'], 38],
    ['js', ['rtq-compiler', 'stdin'], 35],
  ] as const) {
    const run = [...NODE, '--test', ...files.map(f => 'test/' + f + '.test.ts')].join(' ');
    const suite = 'task/program-' + name;
    g.suite({
      name: suite, what: 'Mid declarations and runtime calls from ' + name,
      cwd: 'apps/' + name, argv: ['bash', '-ec', run + ' && TK_CHECKS=1 ' + run],
      report: 'node-test', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
      workspaces: ['apps/' + name], data: name === 'c' ? [WASI_LIBC] : [], inputs: { tools: NATIVE_TOOLS },
      expect: { 'checks-off': at(count), 'checks-on': at(count) }, tiers: ALL,
    });
    g.join('test', { suites: [suite], when: 'reached', strength: 'required', why: 'Both frontends build Mid descriptions' });
  }
};
