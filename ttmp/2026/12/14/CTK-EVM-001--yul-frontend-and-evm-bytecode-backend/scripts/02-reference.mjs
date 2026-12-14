// Offline reference tools. Consumers pass fixed executable paths selected by Gate.
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
export const hex = x => Buffer.from(x).toString('hex');
export const word = x => BigInt.asUintN(256, BigInt(x)).toString(16).padStart(64, '0');
export function solcInput(solc, content, language = 'Yul', optimize = false) {
  const name = language === 'Yul' ? 'fixture.yul' : 'fixture.sol';
  const outputs = ['evm.bytecode.object', 'evm.deployedBytecode.object'];
  if (language === 'Solidity') outputs.push('ir', 'irOptimized', 'evm.methodIdentifiers');
  const request = { language, sources: { [name]: { content } }, settings: {
    evmVersion: 'cancun', optimizer: { enabled: optimize }, viaIR: true,
    ...(language === 'Solidity' ? { metadata: { appendCBOR: false } } : {}),
    outputSelection: { '*': { '*': outputs } },
  } };
  const result = spawnSync(solc, ['--standard-json'], { encoding: 'utf8', input: JSON.stringify(request) });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  for (const e of output.errors ?? []) if (e.severity === 'error') throw Error(e.formattedMessage);
  const compiled = Object.values(output.contracts[name]);
  assert.equal(compiled.length, 1);
  return compiled[0];
}

export function execute(evm, code, input = '', flags = []) {
  // Use EIP-7825’s transaction cap as a finite test budget, independently of fork selection.
  const args = ['run', '--gas', String(2 ** 24), '--input', input, ...flags, code];
  const result = spawnSync(evm, args, { encoding: 'utf8' });
  if (result.error) throw result.error;
  return { status: result.status, out: result.stdout.trim(), err: result.stderr.trim() };
}
