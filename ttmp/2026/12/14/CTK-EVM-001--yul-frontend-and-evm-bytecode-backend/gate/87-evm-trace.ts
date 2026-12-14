import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const scripts = 'ttmp/2026/12/14/CTK-EVM-001--yul-frontend-and-evm-bytecode-backend/scripts/';
  const name = 'task/evm-trace';
  g.suite({
    name, what: 'Probe EVM trace format and compile a dynamic Solidity ABI', cwd: '.',
    argv: [...NODE, scripts + '06-trace.mjs', '{thirdParty}/solc', '{thirdParty}/evm'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10, workspaces: ['packages/toolkit'],
    data: ['solc', 'evm'], inputs: { paths: [scripts + '**'], npm: true }, expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Validate reference inputs' });
};
