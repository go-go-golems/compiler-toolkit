import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS } from '#gate/lib.ts';
import { scripts } from './70-pressure.ts';

const timing = scripts + '08-timing/';
const fixture = 'ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/47-input.lisp';
const workspaces = ['apps/common-lisp', 'packages/toolkit', 'packages/run', 'packages/mid', 'packages/backend', 'packages/rv32'];

export function compare(g: GateConfig, backends: readonly string[]) {
  // This base omits ttmp/ from the tree index. Pin all workload files in the job
  // definition and verify the same bytes at execution in scripts/08-timing/sources.py.
  const paths = [fixture, 'tools/uu/timed.sh', 'tools/uu/calib.c',
    ...readdirSync(timing, { withFileTypes: true }).filter(f => f.isFile()).map(f => timing + f.name)];
  const hash = createHash('sha256');
  for (const path of paths.sort()) hash.update(path + '\0').update(createHash('sha256').update(readFileSync(path)).digest());
  const pin = hash.digest('hex');
  const inputs = { paths, tools: NATIVE_TOOLS, npm: true };
  if (backends.includes('vm')) {
    const name = 'cl/storage-stage', what = 'Verify both isolated source trees, imports, checksums and live arena sizes';
    g.suite({
      name, what, cwd: '.', report: 'exit', argv: ['python3', '-B', timing + 'probe.py', pin],
      arch: ['x64'], jobs: 1, minutes: 1, timeout: 10, workspaces, inputs,
      tiers: ALL, expect: { ok: at(1) },
    });
    g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
  }
  for (const variant of ['A', 'B', 'C', 'D']) for (const backend of backends) {
    const trial = 'cl/storage-check-' + variant.toLowerCase() + '-' + backend;
    const check = 'Verify the ordinary source graph and checksum for ' + variant + ' on ' + backend;
    g.suite({
      name: trial, what: check, cwd: '.', report: 'exit',
      argv: ['bash', timing + 'measure.sh', 'probe', variant, backend, pin],
      arch: ['x64'], jobs: 1, minutes: 1, timeout: 10, workspaces, inputs,
      tiers: ALL, expect: { ok: at(1) },
    });
    g.join('test', { suites: [trial], when: 'reached', strength: 'required', why: check });
  }
  g.timing.replace('bench/timed', t => ({
    ...t, arch: ['x64'], list: undefined, build: undefined, workspaces,
    inputs,
    needs: ['timing'],
    argv: ['bash', timing + 'measure.sh', '{label}', '{commit}', pin, backends.join(',')],
    results: { dir: 'ctk-uu/results', files: ['{label}.jsonl', '{label}.state.txt'],
      to: scripts.slice(0, -'scripts/'.length) + 'sources' },
  }));
}

export default (g: GateConfig) => compare(g, ['vm', 'native']);
