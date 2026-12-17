import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const name = 'cl/feedback';
  const what = 'Check image identities, per-function counts and program deployment';
  g.suite({
    name, what, cwd: 'apps/common-lisp', report: 'exit',
    argv: ['bash', '-ec', 'npm run check && TK_CHECKS=1 "$@"', 'ctk', ...NODE, '--test',
      'test/feedback.test.ts', 'test/entry.test.ts', 'test/install.test.ts'],
    arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 5, tiers: ALL,
    workspaces: ['apps/common-lisp', 'packages/run', 'packages/toolkit', 'packages/mid', 'packages/backend'],
    inputs: { paths: ['apps/common-lisp/test/feedback.test.ts'], tools: NATIVE_TOOLS, npm: true },
    expect: { ok: at(1) },
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
};
