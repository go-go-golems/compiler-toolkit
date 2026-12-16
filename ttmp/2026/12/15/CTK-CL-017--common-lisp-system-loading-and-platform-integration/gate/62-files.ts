import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const base = 'ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/';
export default (g: GateConfig) => {
  const name = 'cl/artifact-probe', what = 'File binding inventory and portable binary field primitives';
  g.suite({
    name, what, cwd: '.', argv: [...NODE, base+'10-wire-probe.mjs'], report: 'exit',
    arch: ['x64'], jobs: 1, minutes: 1, timeout: 20,
    workspaces: ['apps/common-lisp', 'packages/mid', 'packages/toolkit'],
    inputs: { paths: [base+'10-wire-probe.mjs'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
  const calls = 'cl/file-calls';
  const command = NODE.join(' ') + ' --test test/compile-file.test.ts';
  g.suite({
    name: calls, what: 'Nested LOAD and COMPILE-FILE',
    cwd: 'apps/common-lisp', argv: ['bash', '-ec', command + '\nTK_CHECKS=1 ' + command], report: 'node-test',
    arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 60,
    workspaces: ['apps/common-lisp', 'packages/mid', 'packages/toolkit'],
    inputs: { tools: ['node'], npm: true },
    expect: { 'checks-off': at(11), 'checks-on': at(11) }, tiers: ALL,
  });
  g.join('test', { suites: [calls], when: 'reached', strength: 'required', why: 'Lisp file operations' });
  const focus = 'cl/portable-files';
  const run = NODE.join(' ') + ' --test test/portable.test.ts test/artifact.test.ts test/compile-file.test.ts test/array-layout.test.ts test/unit.test.ts test/load-time.test.ts test/object-load.test.ts test/phases.test.ts';
  g.suite({
    name: focus, what: 'Portable units and nested file operations in both checks modes',
    cwd: 'apps/common-lisp', argv: ['bash', '-ec', run + '\nTK_CHECKS=1 ' + run], report: 'node-test',
    arch: ['x64', 'arm64'], jobs: 1, minutes: 2, timeout: 120,
    workspaces: ['apps/common-lisp', 'packages/mid', 'packages/toolkit'],
    inputs: { tools: ['node'], npm: true },
    expect: { 'checks-off': at(44), 'checks-on': at(44) }, tiers: ALL,
  });
  g.join('test', { suites: [focus], when: 'reached', strength: 'required', why: 'File phase and artifact regression checks' });
};
