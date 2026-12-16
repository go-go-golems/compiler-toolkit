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
};
