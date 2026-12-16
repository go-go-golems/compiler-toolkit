import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

export const scripts = 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/';
const workspaces = ['apps/common-lisp', 'packages/toolkit', 'packages/run', 'packages/mid', 'packages/backend', 'packages/rv32'];

export function experiment(g: GateConfig, id: string, file: string, what: string, also: string[] = []) {
  const name = 'cl/storage-' + id;
  g.suite({
    name, what, cwd: '.', report: 'exit',
    argv: ['bash', '-ec', '"$@" && TK_CHECKS=1 "$@"', 'both', ...NODE, scripts + file + '.mjs'],
    arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 10, workspaces,
    inputs: { paths: [scripts + 'session.mjs', scripts + file + '.*', ...also], tools: NATIVE_TOOLS, npm: true },
    tiers: ALL, expect: { ok: at(1) },
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
}

export default (g: GateConfig) => {
  const original = 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/';
  experiment(g, 'probe', '01-probe', 'Verify charged-word accounting, exact-boundary refusal and existing storage dispatch');
  experiment(g, 'demand', '02-demand', 'Measure Lisp words from handler dispatch through pending cleanup and selected exits', [scripts + 'exercise.mjs']);
  experiment(g, 'full', '05-full', 'Deliver storage conditions with all ordinary words live, including partial rest arguments',
    [scripts + 'exercise.mjs', scripts + '02-demand.lisp']);
  experiment(g, 'exits', '07-exits', 'Reach block, catch and tagbody destinations and refuse actual full-heap nested pressure');
  experiment(g, 'literal', '04-reader', 'Preserve a storage fault for a valid integer too large for the current request');
  experiment(g, 'historical', '06-historical', 'Run the unchanged CL-018 fixtures with the new delivery expectations',
    [original + '92-budget.lisp', original + '92-limit.lisp']);
};
