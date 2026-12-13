import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, NATIVE_TOOLS, NODE, at } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/13/CTK-SCHEME-001--research-a-scheme-frontend-for-compiler-toolkit';
export default (g: GateConfig) => {
  const run = [...NODE, ticket + '/scripts/03-probe.mjs'].join(' ');
  g.suite({
    name: 'scheme/tail', what: 'Scheme tail groups through fresh Mid, Guile and native execution',
    cwd: '.', argv: ['bash', '-ec', run + ' && TK_CHECKS=1 ' + run], report: 'exit',
    arch: ['x64'], jobs: 1, minutes: 1, timeout: 5,
    workspaces: ['packages/run', 'packages/mid', 'packages/backend'],
    inputs: { paths: [ticket + '/scripts/**'], tools: NATIVE_TOOLS, npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  for (const event of ['test', 'checkpoint'] as const)
    g.join(event, { suites: ['scheme/tail'], when: 'reached', strength: 'required', why: 'Test the Scheme research fixture' });
};
