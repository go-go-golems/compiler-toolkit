import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

const scripts = 'ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/scripts/';
const workspaces = ['apps/common-lisp', 'apps/scheme', 'packages/run', 'packages/backend', 'packages/mid', 'packages/toolkit'];

const inputs = { paths: [scripts + '30-*.mjs', scripts + '31-*.mjs', scripts + '32-*.mjs', 'apps/scheme/examples/*.scm',
  'apps/common-lisp/examples/*.lisp', 'ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/scripts/40-program.lisp'], tools: NATIVE_TOOLS, npm: true };

export default (g: GateConfig) => {
  const name = 'cl/stable-homes', what = 'Check stable physical homes on real Scheme and Common Lisp programs';
  g.suite({
    name, what, cwd: '.', argv: [...NODE, scripts + '32-compare.mjs'], report: 'exit',
    arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 15, workspaces,
    inputs,
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
  g.timing.replace('bench/timed', t => ({
    ...t, arch: ['x64'], list: undefined, build: undefined, workspaces,
    inputs: { ...inputs, paths: [...inputs.paths, scripts + '32-time.sh', 'tools/uu/timed.sh'] },
    argv: ['bash', scripts + '32-time.sh', '{label}', '{commit}'],
    results: { dir: 'ctk-uu/results', files: ['{label}.jsonl', '{label}.state.txt'], to: 'ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources' },
  }));
};
