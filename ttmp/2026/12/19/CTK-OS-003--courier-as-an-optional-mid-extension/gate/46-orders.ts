import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE, NATIVE_TOOLS } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const script = 'ttmp/2026/12/19/CTK-OS-003--courier-as-an-optional-mid-extension/scripts/02-orders.mjs';
  const study = 'ttmp/2026/12/19/CTK-OS-002--continuations-and-the-right-to-resume/scripts/05-courier-costs.mjs';
  const name = 'task/courier-orders';
  g.suite({
    name, what: 'Build both orders on one source and repeat the original Courier size study',
    cwd: 'os/courier', argv: [...NODE, '../../' + script, '../../' + study],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 5,
    workspaces: ['os/courier'],
    inputs: { own: ['**'], paths: [script, study], tools: NATIVE_TOOLS, npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Exercise both build orders and count frames' });
};
