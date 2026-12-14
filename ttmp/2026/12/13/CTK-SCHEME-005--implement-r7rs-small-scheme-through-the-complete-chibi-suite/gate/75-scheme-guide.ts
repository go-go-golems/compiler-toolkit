import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, NODE, at } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/13/CTK-SCHEME-005--implement-r7rs-small-scheme-through-the-complete-chibi-suite';
export default (g: GateConfig) => {
  g.suite({
    name: 'scheme/guide', what: 'Trace a Scheme closure and evaluate the boolean equality experiment',
    cwd: '.', argv: [...NODE, ticket + '/scripts/01-trace.mjs'], report: 'exit',
    arch: ['x64'], jobs: 1, minutes: 1, timeout: 5, workspaces: ['apps/scheme'],
    inputs: { paths: [ticket + '/scripts/**'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['scheme/guide'], when: 'reached', strength: 'required', why: 'Reproduce the guide examples' });
};
