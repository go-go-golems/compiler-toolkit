import { readFileSync } from 'node:fs';
import { execute, solcInput } from './02-reference.mjs';
const [solc, evm] = process.argv.slice(2);
const counter = readFileSync(new URL('./Counter.sol', import.meta.url), 'utf8');
const artifact = solcInput(solc, counter, 'Solidity', true);
console.log('selectors', artifact.evm.methodIdentifiers);
for (const kind of ['ir','irOptimized']) {
  console.log('START ' + kind);
  console.log(artifact[kind]);
  console.log('END ' + kind);
  console.log('assembly bytes', solcInput(solc, artifact[kind]).evm.bytecode.object.length / 2);
}
for (const code of ['602a5f5260205ff3','602a5f5260205ffd','602a5f555f545f5260205ff3','fe']) {
  console.log(code, JSON.stringify(execute(evm, code, '', ['--statdump', '--dump'])));
}
console.log('created', JSON.stringify(execute(evm, artifact.evm.bytecode.object, '', ['--create','--statdump'])));
