import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const name = 'cl/tail-references', what = 'Verify direct and indirect tail edges in shared Mid consumers';
  const test = 'packages/mid/test/tail-references.test.ts';
  const run = NODE.join(' ') + ' --test ' + test;
  g.suite({
    name, what, cwd: '.', argv: ['bash', '-ec', run + '\nTK_CHECKS=1 ' + run], report: 'node-test',
    arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['packages/mid', 'packages/toolkit'],
    inputs: { paths: [test], tools: ['node'], npm: true },
    expect: { 'checks-off': at(8), 'checks-on': at(8) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
};
