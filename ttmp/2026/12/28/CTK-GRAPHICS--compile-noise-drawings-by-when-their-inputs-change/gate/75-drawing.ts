// Only the standalone source-site compiler and its non-evaluating inspector.
// The full JS package's V8, ladder and Test262 paths do not import it.
import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  g.suite({
    name: 'task/drawing',
    what: 'Ordered pen effects and local dependency proofs',
    cwd: 'apps/js',
    argv: [...NODE, '--test', 'test/drawing.test.ts'],
    report: 'node-test',
    arch: ['x64', 'arm64'],
    jobs: 1,
    minutes: 0.005, // focused local Node run, including startup, took 294 ms
    timeout: 5, // standard timeout of the Gate guide's single-file example
    workspaces: ['apps/js'],
    inputs: { own: ['src/drawing.ts','src/front/scopes.ts','test/drawing.test.ts','package.json'], tools:['node'] },
    expect: {'checks-off': at(3)},
    tiers: ALL,
  });
  for (const event of ['test','checkpoint']) {
    g.join(event, {suites: ['task/drawing'], when: 'reached', strength: 'required',
      why: 'CTK-GRAPHICS source-site and invalidation tests'});
  }
};
