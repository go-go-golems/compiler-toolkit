import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const scripts = 'ttmp/2026/12/14/CTK-EVM-001--yul-frontend-and-evm-bytecode-backend/scripts/';
  const name = 'task/evm-differential';
  g.suite({
    name, what: 'Compile Yul and check execution results and storage in Geth', cwd: '.',
    argv: [...NODE, scripts + '05-compare.mjs', '{thirdParty}/solc', '{thirdParty}/evm'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10, workspaces: ['apps/evm'],
    data: ['solc', 'evm'], inputs: { paths: [scripts + '**'], npm: true }, expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Compare compiler plans with solc and independent answers' });
};
