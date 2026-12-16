import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import { workspaces } from '../../../15/CTK-CL-018--common-lisp-release-qualification/gate/50-bootstrap.ts';

const scripts = 'ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/scripts/';
export default (g: GateConfig) => {
  const name = 'cl/readability-probe', what = 'Compare CTK and SBCL disk reads, lexical case, FORMAT and physical pathname case';
  g.suite({
    name, what, cwd: '.', report: 'exit', argv: [...NODE, scripts + '01-round-trip.mjs'],
    // Same isolated CTK VM, native and SBCL launch as the CL-018 decimal probe.
    arch: ['x64'], jobs: 1, minutes: 1, timeout: 20, workspaces,
    inputs: { paths: [scripts + '01-*'], tools: NATIVE_TOOLS, npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
  const suite = 'cl/readability';
  const run = [...NODE, '--test', 'test/readability.test.ts'].join(' ');
  g.suite({
    name: suite, what: 'Round-trip readable Lisp values through UTF-8 files on the VM and native executor',
    cwd: 'apps/common-lisp', report: 'node-test', argv: ['bash', '-ec', run + '\nTK_CHECKS=1 ' + run],
    arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 20, workspaces,
    inputs: { tools: NATIVE_TOOLS, npm: true }, expect: { 'checks-off': at(18), 'checks-on': at(18) }, tiers: ALL,
  });
  g.join('test', { suites: [suite], when: 'reached', strength: 'required', why: what });
  const clients = 'cl/readability-clients';
  const files = ['format', 'format-plan', 'packages', 'pathnames', 'printing', 'reader', 'reader-cursor', 'reader-stream', 'text', 'world-strings'];
  const test = [...NODE, '--test', ...files.map(file => 'test/' + file + '.test.ts')].join(' ');
  g.suite({
    name: clients, what: 'Check the existing Lisp reader, package, printer, FORMAT and compiled text clients',
    cwd: 'apps/common-lisp', report: 'node-test', argv: ['bash', '-ec', test + '\nTK_CHECKS=1 ' + test],
    arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 20, workspaces,
    inputs: { tools: NATIVE_TOOLS, npm: true }, expect: { 'checks-off': at(117), 'checks-on': at(117) }, tiers: ALL,
  });
  g.join('test', { suites: [clients], when: 'reached', strength: 'required', why: what });
  const numbers = 'cl/readability-floats';
  g.suite({
    name: numbers, what: 'Exchange signed float edges at every binary exponent through both reader defaults',
    cwd: '.', report: 'exit', argv: [...NODE, scripts + '02-float-files.mjs'],
    arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 20, workspaces,
    inputs: { paths: [scripts + '02-*'], tools: NATIVE_TOOLS, npm: true }, expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [numbers], when: 'reached', strength: 'required', why: what });
  // The application already includes the client and focused tests in both
  // checking modes. Add only the independent file experiments at checkpoint.
  g.join('checkpoint', { suites: [numbers, name], when: 'reached', strength: 'required', why: what });
};
