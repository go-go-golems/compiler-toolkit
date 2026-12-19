import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

const scripts = 'ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/';
const workspaces = ['packages/run','packages/toolkit','packages/mid','packages/backend'];
export default (g: GateConfig) => {
  const name = 'cl/region-probe';
  const what = 'Probe a masked Mid loop and a second input on the same native window';
  g.suite({
    name, what, cwd: '.', report: 'exit', arch: ['x64','arm64'], jobs: 1,
    argv: ['bash','-ec','TK_CHECKS=1 "$@"','probe',...NODE,scripts+'60-probe.mjs'],
    minutes: 1, timeout: 1, tiers: ALL, workspaces,
    inputs: { paths: [scripts+'60-probe.mjs'], tools: NATIVE_TOOLS, npm: true },
    expect: { ok: at(1) },
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
  const inputs = {
    paths: [scripts+'60-region.mjs',scripts+'60-service.mjs',scripts+'60-drive.py',scripts+'02-*',
      scripts.slice(0,-8)+'sources/00-modules.json', scripts.slice(0,-8)+'sources/02-answers.json'],
    tools: NATIVE_TOOLS, npm: true,
  };
  const study = 'cl/region';
  const question = 'Verify exact affected sets, component masks, queue order, mutations and both native schedules';
  // Same test budget as the complete 88-impact.ts client on these hosts.
  g.suite({
    name: study, what: question, cwd: '.', report: 'exit', arch: ['x64','arm64'], jobs: 1,
    argv: ['bash','-ec','"$@"\nTK_CHECKS=1 "$@"','region','python3','-B',scripts+'60-drive.py','check'],
    minutes: 4, timeout: 20, tiers: ALL, workspaces, inputs,
    expect: { ok: at(1) },
  });
  for (const event of ['test','checkpoint'] as const)
    g.join(event, { suites: [study], when: 'reached', strength: 'required', why: question });
  g.timing.replace('bench/timed', t => ({
    ...t, arch: ['x64'], list: undefined, build: undefined, workspaces,
    inputs: { ...inputs, paths: [...inputs.paths, scripts+'05-time.sh','tools/uu/timed.sh','tools/uu/calib.c'] },
    // The existing sweep pilot took 57s. Allow one minute per full order.
    minutes: 6, needs: ['timing'],
    argv: ['bash',scripts+'05-time.sh','{label}','{commit}',scripts+'60-drive.py','measure','{args}'],
    results: { dir: 'ctk-uu/results', files: ['{label}.jsonl','{label}.state.txt'], to: scripts.slice(0,-8)+'sources' },
  }));
};
