import portable from './62-files.ts';
import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

const base = 'ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/';
export default (g: GateConfig) => {
  portable(g);
  for (const mode of ['emit', 'sbcl', 'receive']) {
    const name = 'cl/file-' + mode;
    const what = 'Transfer CTK Lisp file bytes across hosts and compare file phases with SBCL';
    g.suite({
      name, what, cwd: '.', argv: [...NODE, base+'scripts/11-transfer.mjs','--'+mode], report: 'exit',
      arch: mode === 'sbcl' ? ['x64'] : ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 60,
      workspaces: ['apps/common-lisp', 'packages/mid', 'packages/toolkit', 'packages/run', 'packages/backend'],
      inputs: { paths: [base+'scripts/11-*', base+'scripts/sample/*',
        ...(mode === 'receive' ? [base+'sources/16-v2-x64.txt',base+'sources/16-v2-arm64.txt'] : [])],
        tools: NATIVE_TOOLS, npm: true },
      expect: { ok: at(1) }, tiers: ALL,
    });
    g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
  }
};
