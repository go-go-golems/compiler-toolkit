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

export function observe(runner, code, input, create = false, trace = false) {
  const r = execute(runner, code, input, ['--statdump', ...(trace ? ['--trace','--trace.nomemory=false'] : []), ...(create ? ['--create'] : ['--dump'])]);
  assert.equal(r.status, 0, r.err);
  const gas = Number(r.err.match(/EVM gas used:\s+(\d+)/)?.[1]);
  assert.ok(Number.isSafeInteger(gas), r.err);
  const end = create ? -1 : r.out.lastIndexOf('}');
  const storage = {};
  if (!create) {
    const accounts = Object.values(JSON.parse(r.out.slice(0, end+1)).accounts);
    for (const a of accounts) for (const [k,v] of Object.entries(a.storage ?? {})) {
      const slot = accounts.length===1 ? k.slice(2) : a.address + '/' + k.slice(2);
      storage[slot] = word('0x' + v.replace(/^0x/,''));
    }
  }
  const lines = r.out.slice(end+1).trim();
  const match = lines.match(/^(?:0x([0-9a-f]*))?\s*(?:error: (execution reverted|invalid opcode: INVALID))?$/);
  if (!match) throw Error('unexpected VM outcome ' + lines.slice(-200));
  const [, data='', error] = match;
  const outcome = !error ? 'return' : error.startsWith('invalid') ? 'invalid' : 'revert';
  const steps = trace ? r.err.split('\n').filter(l=>l.startsWith('{"pc":')).map(l=>JSON.parse(l)) : [];
  return { gas, steps, observation:{ data, storage, outcome } };
}
