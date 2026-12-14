import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const scripts = 'ttmp/2026/12/14/CTK-EVM-001--yul-frontend-and-evm-bytecode-backend/scripts/';
  const name = 'task/evm-upstream';
  g.suite({
    name, what: 'Measure Cancun acceptance on Solidity libyul inputs', cwd: '.',
    argv: [...NODE, scripts + '09-upstream.mjs', '{thirdParty}/solc', '{thirdParty}/yul-cases.json', '{thirdParty}/evm'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10, workspaces: ['apps/evm'],
    data: ['solc', 'evm', 'yul-cases.json'], inputs: { paths: [scripts + '**', 'ttmp/2026/12/14/CTK-EVM-001--yul-frontend-and-evm-bytecode-backend/sources/upstream-results.txt'], npm: true }, expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Account for every upstream Yul source' });
};
