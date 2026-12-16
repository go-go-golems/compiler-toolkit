import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols';
const workspaces = ['apps/common-lisp', 'apps/scheme'];
export default (g: GateConfig) => {
  const graphs = 'cl/ret4-graphs', controls = 'cl/ret4-heap-controls';
  const matrix = [...NODE, ticket + '/scripts/10-graphs.mjs'].join(' ');
  g.suite({
    name: graphs, what: 'Compare graph identity and reclamation on the Common Lisp and Scheme heaps',
    cwd: '.', argv: ['bash', '-ec', matrix + ' --rows && TK_CHECKS=1 ' + matrix],
    report: 'exit', arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces, inputs: { paths: [ticket + '/scripts/10-*'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  const files = workspaces.map(ws => ws + '/test/heap.test.ts');
  const run = [...NODE, '--test', '--test-concurrency=1', ...files].join(' ');
  g.suite({
    name: controls, what: 'Run existing heap tests including raw limbs, weak intern chains and suspended callers',
    cwd: '.', argv: ['bash', '-ec', run + ' && TK_CHECKS=1 ' + run],
    report: 'node-test', arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces, inputs: { paths: files, tools: ['node'], npm: true },
    // 15 Common Lisp tests, 5 Scheme tests and two lowering variants of the pressure test.
    expect: { 'checks-off': at(22), 'checks-on': at(22) }, tiers: ALL,
  });
  g.join('test', { suites: [graphs, controls], when: 'reached', strength: 'required',
    why: 'Check RET4 graph observations with both collectors and existing application controls' });
};
