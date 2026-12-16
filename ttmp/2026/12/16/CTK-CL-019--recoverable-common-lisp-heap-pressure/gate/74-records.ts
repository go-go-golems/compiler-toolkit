import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/';
export default (g: GateConfig) => {
  const name = 'cl/storage-records', what = 'Cross-check full-data and nested-exit Gate records from both hardware workers';
  const program = ticket + 'scripts/09-assess.py';
  g.suite({
    name, what, cwd: '.', report: 'exit', argv: ['python3', '-B', program],
    arch: ['x64'], jobs: 1, minutes: 1, timeout: 10, workspaces: [],
    inputs: { paths: [program, ticket + 'sources/34-hardware-raw.txt', ticket + 'sources/36-exits-raw.txt'] },
    tiers: ALL, expect: { ok: at(1) },
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
};
