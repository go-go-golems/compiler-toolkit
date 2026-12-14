import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const file = 'ttmp/2026/12/14/CTK-EVM-001--yul-frontend-and-evm-bytecode-backend/scripts/01-tools.mjs';
  const name = 'task/evm-tools';
  g.suite({
    name, what: 'Verify solc Yul compilation and Geth EVM execution', cwd: '.',
    argv: [...NODE, file, '{thirdParty}/solc', '{thirdParty}/evm'], report: 'exit', arch: ['x64'],
    jobs: 1, minutes: 1, timeout: 10, workspaces: ['packages/toolkit'],
    data: ['solc', 'evm'], inputs: { paths: [file], npm: true }, expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Check both local reference tools' });
};
