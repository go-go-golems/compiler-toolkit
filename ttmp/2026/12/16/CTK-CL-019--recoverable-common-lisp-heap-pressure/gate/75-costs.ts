import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/';
export default (g: GateConfig) => {
  const program = ticket + 'scripts/10-costs.py';
  const what = 'Check the individual worker fingerprints and compare balanced allocation measurements';
  for (const [name, proof, data] of [
    ['cl/storage-costs', '39-workers-raw.txt', 'cl19-ordinary-120ed7b.jsonl'],
    ['cl/storage-late', '45-repeat-raw.txt', 'cl19-repeat-ea0e106.jsonl'],
    ['cl/storage-direct', '49-host-raw.txt', 'cl19-direct-5d26273.jsonl'],
  ] as const) {
    const records = [ticket + 'sources/' + proof, ticket + 'sources/' + data];
    g.suite({
      name, what, cwd: '.', report: 'exit', argv: ['python3', '-B', program, ...records],
      arch: ['x64'], jobs: 1, minutes: 1, timeout: 10, workspaces: [],
      inputs: { paths: [program, ticket + 'scripts/08-timing/sources.json', ...records] },
      tiers: ALL, expect: { ok: at(1) },
    });
    g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
  }
};
