import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, NODE, at } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/13/CTK-JVM-001--research-jvm-bytecode-as-a-compiler-toolkit-frontend-and-backend';
export default (g: GateConfig) => {
  const run = [...NODE, ticket + '/scripts/03-roundtrip.mjs'].join(' ');
  g.suite({
    name: 'jvm/roundtrip', what: 'Java 21 class files through Mid, plus independent Mid to JVM',
    cwd: '.', argv: ['bash', '-ec', run + ' && TK_CHECKS=1 ' + run],
    arch: ['x64'], report: 'exit', jobs: 1, minutes: 1, timeout: 10, workspaces: ['packages/mid'],
    inputs: { paths: [ticket + '/scripts/**'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['jvm/roundtrip'], when: 'reached', strength: 'required', why: 'Ticket-local JVM import and emission' });
};
