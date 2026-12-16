import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import bootstrap, { scripts, data, workspaces, registryInputs, registryArgs } from './50-bootstrap.ts';

export default (g: GateConfig) => {
  if (!g.fetch.get(data)) bootstrap(g);
  const probes = {
    effects: 'Diagnose an earlier RT dispatch mutation at two observations of the same print',
    services: 'Inspect service requests from the original printer control variables',
    suffix: 'Diagnose the interruption at FORMAT.A.58 and the rest of the printer chapter',
    'decimal-vm': 'Observe archived fixed-point and exponential RT cases in the VM',
    'decimal-native': 'Observe archived fixed-point and exponential RT cases in native code',
  };
  for (const [selection, what] of Object.entries(probes)) {
    const name = 'cl/print-' + selection;
    const suffix = selection === 'suffix';
    // 50-bootstrap.ts limits for the small probe and 54-chapters.ts for the suffix.
    g.suite({
      name, what, cwd: '.', report: 'exit',
      argv: [...NODE, scripts + '86-print-effects.mjs', selection, ...registryArgs],
      fetch: [data], arch: ['x64', 'arm64'], jobs: 1, minutes: suffix ? 134 : 2, timeout: suffix ? 268 : 30, workspaces,
      inputs: { paths: [...registryInputs, scripts + '86-*'], tools: NATIVE_TOOLS, npm: true },
      expect: { ok: at(1) }, tiers: ALL,
    });
    g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
  }
};
