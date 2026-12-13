import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE, NATIVE_TOOLS } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/13/CTK-CL-001--port-common-lisp-to-compiler-toolkit';
export default (g: GateConfig) => {
  const name = 'cl/transfer';
  const script = (name: string) => [...NODE, ticket + '/scripts/' + name + '.mjs'].join(' ');
  const run = script('03-compare');
  g.suite({
    name, what: 'Compare Common Lisp exit values and bindings against SBCL on Mid, Wasm and native',
    cwd: '.', argv: ['bash', '-ec', script('00-probe') + ' && ' + run + ' && TK_CHECKS=1 ' + run + ' && sbcl --script ' + ticket + '/scripts/04-oracle.lisp'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['packages/toolkit', 'packages/mid', 'packages/backend', 'packages/run'],
    inputs: { paths: [ticket + '/scripts/**'], tools: NATIVE_TOOLS, npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Check the CL experiment locally against SBCL' });
};
