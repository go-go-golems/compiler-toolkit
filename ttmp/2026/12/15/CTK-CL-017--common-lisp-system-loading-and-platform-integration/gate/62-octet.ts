import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';
import { scripts } from './61-pinned.ts';

export default (g: GateConfig) => {
  const name = 'cl/octet-probe';
  const what = 'Prove both Flexi binary transfer predicates for an octet buffer';
  g.suite({
    name, what, cwd: '.', argv: [...NODE, scripts + '13-specialize.mjs'], report: 'exit',
    arch: ['x64'], jobs: 1, minutes: 1, timeout: 10, tiers: ALL,
    workspaces: ['apps/common-lisp', 'packages/mid', 'packages/toolkit'],
    inputs: { paths: [scripts + '13-*'], tools: ['node'], npm: true },
    expect: { ok: at(1) },
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
  const suite = 'cl/octet-arrays';
  const cmd = NODE.join(' ') + ' --test test/octet-arrays.test.ts test/array-layout.test.ts';
  g.suite({
    name: suite, what: 'Specialized octet storage, aliases and persistence', cwd: 'apps/common-lisp',
    argv: ['bash', '-ec', cmd + '\nTK_CHECKS=1 ' + cmd], report: 'node-test',
    arch: ['x64','arm64'], jobs: 1, minutes: 1, timeout: 10, tiers: ALL,
    workspaces: ['apps/common-lisp', 'packages/mid', 'packages/toolkit'],
    inputs: { tools: ['node'], npm: true },
    expect: { 'checks-off': at(6), 'checks-on': at(6) },
  });
  g.join('test', { suites: [suite], when: 'reached', strength: 'required', why: what });
  const regression = 'cl/octet-regression';
  const files = ['array-integration', 'arrays', 'arrays-storage', 'heap', 'types', 'sequences', 'structures', 'object-types'];
  const run = NODE.join(' ') + ' --test ' + files.map(f => 'test/' + f + '.test.ts').join(' ');
  g.suite({
    name: regression, what: 'Previously supported array types and typed storage', cwd: 'apps/common-lisp',
    argv: ['bash', '-ec', run + '\nTK_CHECKS=1 ' + run], report: 'node-test',
    arch: ['x64','arm64'], jobs: 1, minutes: 3, timeout: 20, tiers: ALL,
    workspaces: ['apps/common-lisp', 'packages/mid', 'packages/toolkit'],
    inputs: { tools: ['node'], npm: true },
    expect: { 'checks-off': at(80), 'checks-on': at(80) },
  });
  g.join('test', { suites: [regression], when: 'reached', strength: 'required', why: what });
};
