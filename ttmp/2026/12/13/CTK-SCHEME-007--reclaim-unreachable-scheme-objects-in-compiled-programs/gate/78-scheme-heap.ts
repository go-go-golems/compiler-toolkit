import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, NATIVE_TOOLS, NODE, at } from '#gate/lib.ts';

export default (g: GateConfig) => {
  g.suite({
    name: 'scheme/heap', what: 'Check Scheme heap pressure, collection and engine reentry',
    cwd: 'apps/scheme', argv: [...NODE, '--test', 'test/heap.test.ts', 'test/engines.test.ts'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 5, workspaces: ['apps/scheme'],
    inputs: { tools: NATIVE_TOOLS, npm: true }, expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['scheme/heap'], when: 'reached', strength: 'required', why: 'Check compiled collection' });
};
