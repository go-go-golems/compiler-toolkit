import { readFileSync } from 'node:fs';
import { solcInput, execute } from './02-reference.mjs';
const [solc, evm] = process.argv.slice(2);
const sum = solcInput(solc, readFileSync(new URL('./Sum.sol', import.meta.url),'utf8'),'Solidity',true);
for (const key of ['ir', 'irOptimized']) {
  console.log('START ' + key);
  console.log(sum[key]);
  console.log('END ' + key);
}
console.log('selectors',sum.evm.methodIdentifiers);
const source = '{ mstore(0, 42) log1(0, 32, 4) }';
const code = solcInput(solc,source).evm.bytecode.object;
const run = execute(evm,code,'',['--trace','--trace.nomemory=false']);
console.log('out',run.out);
console.log('err',run.err);
