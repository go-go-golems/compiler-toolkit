import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const base = 'ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/';
  for (const oracle of [true,false]) {
    const name = oracle ? 'cl/system-asdf' : 'cl/system-before';
    const what = 'Probe file phases and reference system loading for a macro provider edit';
    g.suite({
      name, what, cwd: '.', argv: [...NODE, base+'00-probe.mjs', ...(oracle ? ['--sbcl'] : [])], report: 'exit',
      arch: oracle ? ['x64'] : ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 20,
      workspaces: ['apps/common-lisp', 'packages/mid', 'packages/toolkit', 'packages/run', 'packages/backend'],
      inputs: { paths: [base + '00-*', base + 'sample/*'], tools: NATIVE_TOOLS, npm: true },
      expect: { ok: at(1) }, tiers: ALL,
    });
    g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
  }
};
