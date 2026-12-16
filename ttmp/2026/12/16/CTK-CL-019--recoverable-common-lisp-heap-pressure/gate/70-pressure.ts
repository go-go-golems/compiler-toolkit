import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

const scripts = 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/';
const workspaces = ['apps/common-lisp', 'packages/toolkit', 'packages/run', 'packages/mid', 'packages/backend', 'packages/rv32'];

export function experiment(g: GateConfig, id: string, file: string, what: string, also: string[] = []) {
  const name = 'cl/storage-' + id;
  g.suite({
    name, what, cwd: '.', report: 'exit',
    argv: ['bash', '-ec', '"$@" && TK_CHECKS=1 "$@"', 'both', ...NODE, scripts + file + '.mjs'],
    arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 10, workspaces,
    inputs: { paths: ['session.mjs', file + '.*', ...also].map(f => scripts + f), tools: NATIVE_TOOLS, npm: true },
    tiers: ALL, expect: { ok: at(1) },
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
}

export default (g: GateConfig) => {
  experiment(g, 'probe', '01-probe', 'Verify charged-word accounting, exact-boundary refusal and existing storage dispatch');
  experiment(g, 'demand', '02-demand', 'Measure Lisp words from handler dispatch through pending cleanup and selected exits');
};
