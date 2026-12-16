import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/';
export default (g: GateConfig) => {
  const what = 'Cross-check full-data and nested-exit Gate records from both hardware workers';
  const program = ticket + 'scripts/09-assess.py';
  for (const [name, hardware, exits] of [
    ['cl/storage-records', '34-hardware-raw.txt', '36-exits-raw.txt'],
    ['cl/storage-replay', '54-hardware-raw.txt', '54-exits-raw.txt'],
    ['cl/storage-constrained', '66-hardware-raw.txt', '66-exits-raw.txt'],
  ] as const) {
    const records = [hardware, exits].map(f => ticket + 'sources/' + f);
    g.suite({
      name, what, cwd: '.', report: 'exit', argv: ['python3', '-B', program, ...records],
      arch: ['x64'], jobs: 1, minutes: 1, timeout: 10, workspaces: [],
      inputs: { paths: [program, ...records] },
      tiers: ALL, expect: { ok: at(1) },
    });
    g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
  }
};
