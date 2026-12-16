import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import { scripts } from './61-pinned.ts';

export default (g: GateConfig) => {
  const name = 'cl/image-feed';
  const what = 'Resume a partially consumed Gray stream in fresh VM and native processes and load its compiled file';
  const script = scripts + '14-image-feed.mjs';
  g.suite({
    name, what, cwd: '.', report: 'exit',
    argv: ['bash', '-ec', '"$@" && TK_CHECKS=1 "$@"', 'two-modes', ...NODE, script],
    arch: ['x64', 'arm64'], jobs: 1, minutes: 2, timeout: 60,
    workspaces: ['apps/common-lisp', 'packages/mid', 'packages/toolkit', 'packages/run', 'packages/backend'],
    inputs: { paths: [script], tools: NATIVE_TOOLS, npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
};
