import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS } from '#gate/lib.ts';
import { scripts } from './70-pressure.ts';

const timing = scripts + '08-timing/';
const fixture = 'ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/47-input.lisp';
const workspaces = ['apps/common-lisp', 'packages/toolkit', 'packages/run', 'packages/mid', 'packages/backend', 'packages/rv32'];

export default (g: GateConfig) => {
  const inputs = { paths: [timing + '*', fixture, 'tools/uu/timed.sh', 'tools/uu/calib.c'], tools: NATIVE_TOOLS, npm: true };
  const name = 'cl/storage-stage', what = 'Verify both isolated source trees, imports, checksums and live arena sizes';
  g.suite({
    name, what, cwd: '.', report: 'exit', argv: ['python3', '-B', timing + 'probe.py'],
    arch: ['x64'], jobs: 1, minutes: 1, timeout: 10, workspaces, inputs,
    tiers: ALL, expect: { ok: at(1) },
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
  for (const variant of ['A', 'B', 'C', 'D']) for (const backend of ['vm', 'native']) {
    const trial = 'cl/storage-check-' + variant.toLowerCase() + '-' + backend;
    const check = 'Verify the ordinary source graph and checksum for ' + variant + ' on ' + backend;
    g.suite({
      name: trial, what: check, cwd: '.', report: 'exit',
      argv: ['bash', timing + 'measure.sh', 'probe', variant, backend],
      arch: ['x64'], jobs: 1, minutes: 1, timeout: 10, workspaces, inputs,
      tiers: ALL, expect: { ok: at(1) },
    });
    g.join('test', { suites: [trial], when: 'reached', strength: 'required', why: check });
  }
  g.timing.replace('bench/timed', t => ({
    ...t, arch: ['x64'], list: undefined, build: undefined, workspaces,
    inputs,
    needs: ['timing'],
    argv: ['bash', timing + 'measure.sh', '{label}', '{commit}'],
    results: { dir: 'ctk-uu/results', files: ['{label}.jsonl', '{label}.state.txt'],
      to: scripts.slice(0, -'scripts/'.length) + 'sources' },
  }));
};
