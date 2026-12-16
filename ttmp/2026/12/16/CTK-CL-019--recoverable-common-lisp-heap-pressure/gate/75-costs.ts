import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/';
export default (g: GateConfig) => {
  const program = ticket + 'scripts/10-costs.py';
  const what = 'Check the individual worker fingerprints and compare balanced allocation measurements';
  for (const [name, revision, proof, data] of [
    ['cl/storage-costs', 'c07e5ea', '39-workers-raw.txt', 'cl19-ordinary-120ed7b.jsonl'],
    ['cl/storage-late', 'c07e5ea', '45-repeat-raw.txt', 'cl19-repeat-ea0e106.jsonl'],
    ['cl/storage-direct', 'c07e5ea', '49-host-raw.txt', 'cl19-direct-5d26273.jsonl'],
    ['cl/storage-reused', '01ccbcf', '54-host-raw.txt', 'cl19-direct-3960f94.jsonl'],
    ['cl/storage-repeat', '01ccbcf', '54-host-raw.txt', 'cl19-direct-3960f94-replay.jsonl'],
    ['cl/storage-inert', '01ccbcf', '62-host-raw.txt', 'cl19-inert-624a799.jsonl'],
    ['cl/storage-session-cost', '6d2adb3', '66-host-raw.txt', 'cl19-direct-3a2c81b.jsonl'],
    ['cl/storage-final', '6d2adb3', '66-host-raw.txt', 'cl19-direct-3a2c81b-replay.jsonl'],
  ] as const) {
    const records = ['53-' + revision + '.json', proof, data].map(f => ticket + 'sources/' + f);
    g.suite({
      name, what, cwd: '.', report: 'exit', argv: ['python3', '-B', program, ...records],
      arch: ['x64'], jobs: 1, minutes: 1, timeout: 10, workspaces: [],
      inputs: { paths: [program, ...records] },
      tiers: ALL, expect: { ok: at(1) },
    });
    g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
  }
};
