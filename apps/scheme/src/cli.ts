import { readFileSync } from 'node:fs';
import { compile } from './index.ts';

const [file, view = 'run'] = process.argv.slice(2);
if (!file) throw Error('usage: npm run scheme -- program.scm [run|core|mid|wasm]');
const result = compile(readFileSync(file, 'utf8'), file);
switch (view) {
  case 'run': {
    const value = result.run();
    console.log(typeof value === 'boolean' ? value ? '#t' : '#f' : value);
    break;
  }
  case 'core': console.log(JSON.stringify(result.core, (_, x) => x instanceof Set ? [...x] : x, 2)); break;
  case 'mid': console.log(String(result.program.ir)); break;
  case 'wasm': process.stdout.write(result.wasm()); break;
  default: throw Error('unknown view ' + view);
}
