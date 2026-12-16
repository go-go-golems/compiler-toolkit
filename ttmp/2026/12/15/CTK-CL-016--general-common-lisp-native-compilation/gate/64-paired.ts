import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS } from '#gate/lib.ts';

const scripts = 'ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/scripts/';
const inputs = { paths: [scripts + '40-program.lisp', scripts + '41-*', 'ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/47-sbcl.lisp', 'tools/uu/timed.sh'],
  tools: NATIVE_TOOLS, npm: true };
const workspaces = ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/backend', 'packages/run'];
export default (g: GateConfig) => {
  const name = 'cl/native-paired', what = 'Check the same private build, load and 256-element workload protocol on CTK and SBCL';
  g.suite({
    name, what, cwd: '.', argv: ['python3', scripts + '41-measure.py'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 20,
    workspaces, inputs, expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
  g.timing.replace('bench/timed', t => ({
    ...t, arch: ['x64'], list: undefined, build: undefined, workspaces, inputs,
    argv: ['bash', scripts + '41-timing.sh', '{label}', '{commit}'],
    results: { dir: 'ctk-uu/results', files: ['{label}.jsonl', '{label}.state.txt'], to: 'ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/sources' },
  }));
};
