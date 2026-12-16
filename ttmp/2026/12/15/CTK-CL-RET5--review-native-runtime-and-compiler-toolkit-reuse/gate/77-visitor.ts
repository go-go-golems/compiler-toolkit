import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  for (const oracle of [true, false]) {
    const name = oracle ? 'cl/visitor-sbcl' : 'cl/visitor-resume';
    const what = 'Recursive visitor with layout change, method replacement, nonlocal transfers and repeated linking';
    const stem = 'ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/scripts/46-visitor';
    g.suite({
      name, what, cwd: '.', argv: [...NODE, stem + '.mjs', ...(oracle ? ['--sbcl'] : [])], report: 'exit',
      arch: oracle ? ['x64'] : ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 20,
      workspaces: ['apps/common-lisp', 'packages/mid', 'packages/toolkit', 'packages/run', 'packages/backend'],
      inputs: { paths: [stem+'.mjs',stem+'.lisp'], tools: NATIVE_TOOLS, npm: true },
      expect: { ok: at(1) }, tiers: ALL,
    });
    g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
  }
};
