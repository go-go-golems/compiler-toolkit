import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE, NATIVE_TOOLS } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/19/CTK-OS-003--courier-as-an-optional-mid-extension';
const revision = '1c3002d738814d2960811395fa3bc8923a3e722b';
export default (g: GateConfig) => {
  for (const arch of ['x64', 'arm64'] as const) {
    const name = 'task/courier-' + (arch === 'x64' ? 'capture' : 'restore');
    const script = ticket + '/scripts/01-transfer.ts';
    g.suite({
      name, what: 'A native Courier transfer with a committed read and a lost acknowledgement',
      cwd: 'os/courier', argv: [...NODE, '../../' + script, '{work}', revision],
      report: 'exit', arch: [arch], jobs: 1, minutes: 1, timeout: 5,
      workspaces: ['os/courier'],
      inputs: { own: ['**'], paths: [script, ...(arch === 'arm64' ? [ticket + '/sources/01-uu.txt'] : [])], tools: NATIVE_TOOLS, npm: true },
      expect: { ok: at(1) }, tiers: ALL,
    });
    g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Measure actual inter-host transmission' });
  }
};
