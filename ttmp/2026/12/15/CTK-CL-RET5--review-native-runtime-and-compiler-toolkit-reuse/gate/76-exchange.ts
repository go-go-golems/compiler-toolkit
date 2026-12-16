import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

const root = 'ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse';
const scripts = root + '/scripts/';
const inputs = { paths: [scripts + '45-*', 'ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/scripts/40-program.lisp', 'tools/uu/timed.sh'],
  tools: NATIVE_TOOLS, npm: true };
const workspaces = ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/backend', 'packages/run'];
export default (g: GateConfig) => {
  const name = 'cl/exchange', what = 'Compare four transfer plans, event sequences and scratch reads for all workloads';
  g.suite({
    name, what, cwd: '.', argv: [...NODE, scripts + '45-paired.mjs'],
    report: 'exit', arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 20,
    workspaces, inputs, expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
  g.timing.replace('bench/timed', t => ({
    ...t, arch: ['x64'], list: undefined, build: undefined, workspaces, inputs,
    argv: ['bash', scripts + '45-timing.sh', '{label}', '{commit}'],
    results: { dir: 'ctk-uu/results', files: ['{label}.jsonl', '{label}.state.txt'], to: root + '/sources' },
  }));
};
