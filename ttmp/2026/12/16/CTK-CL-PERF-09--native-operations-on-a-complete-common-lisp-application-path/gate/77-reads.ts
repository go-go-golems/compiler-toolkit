import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const name = 'cl/guarded-reads';
  const what = 'Verify exact character relations and guarded array accesses on native and WebAssembly';
  g.suite({
    name, what, cwd: '.', report: 'exit',
    argv: ['bash', '-ec', 'npm run check -w apps/common-lisp && TK_CHECKS=1 "$@"', 'ctk',
      ...NODE, '--test', 'apps/common-lisp/test/native-reads.test.ts'],
    arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 5, tiers: ALL,
    workspaces: ['apps/common-lisp','packages/run','packages/toolkit','packages/mid','packages/backend'],
    inputs: { tools: NATIVE_TOOLS, npm: true }, expect: {ok: at(1)},
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
};
