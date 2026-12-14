import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
const [solc, evm] = process.argv.slice(2);
const invoke = (file, args, input) => execFileSync(file, args, { encoding: 'utf8', input }).trim();
for (const file of [solc, evm]) console.log(invoke(file, ['--version']));
const content = 'object "Add" { code { mstore(0, add(calldataload(0), 2)) return(0, 32) } }';
const spec = { language: 'Yul', sources: { 'a.yul': { content } }, settings: {
  evmVersion: 'cancun', optimizer: { enabled: false },
  outputSelection: { '*': { '*': ['ir', 'evm.bytecode.object', 'evm.deployedBytecode.object'] } },
} };
const output = JSON.parse(invoke(solc, ['--standard-json'], JSON.stringify(spec)));
assert.deepEqual(output.errors?.filter(e => e.severity === 'error') ?? [], []);
const code = output.contracts['a.yul'].Add.evm.bytecode.object;
const result = invoke(evm, ['run', '--input', '28'.padStart(64, '0'), code]);
console.log(content, code, result);
assert.equal(BigInt('0x' + result.replace(/^0x/, '')), 42n);
