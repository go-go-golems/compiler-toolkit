import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/';
export default (g: GateConfig) => {
  const name = 'cl/storage-costs', what = 'Check the individual worker fingerprints and compare balanced allocation measurements';
  const program = ticket + 'scripts/10-costs.py';
  const data = [ticket + 'sources/cl19-ordinary-120ed7b.jsonl'];
  g.suite({
    name, what, cwd: '.', report: 'exit', argv: ['python3', '-B', program, ...data],
    arch: ['x64'], jobs: 1, minutes: 1, timeout: 10, workspaces: [],
    inputs: { paths: [program, ticket + 'scripts/08-timing/sources.json', ticket + 'sources/39-workers-raw.txt', ...data] },
    tiers: ALL, expect: { ok: at(1) },
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
};
