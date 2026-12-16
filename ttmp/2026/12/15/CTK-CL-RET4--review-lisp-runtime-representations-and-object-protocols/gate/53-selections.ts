import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols';
export default (g: GateConfig) => {
  g.suite({
    name: 'cl/edit-selections', what: 'Check dispatch and layout after related and unrelated edits',
    cwd: '.', argv: [...NODE, ticket + '/scripts/30-selections.mjs'],
    report: 'exit', arch: ['x64','arm64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp','packages/toolkit','packages/mid','packages/run'],
    inputs: { paths: [ticket + '/scripts/30-*'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['cl/edit-selections'], when: 'reached', strength: 'required', why: 'Check dispatch and layout after related and unrelated edits' });
};
