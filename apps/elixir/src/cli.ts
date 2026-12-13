import { readFileSync } from 'node:fs';
import { compile, decode, encode } from './index.ts';
import { parse } from './node.ts';

const [file, name, ...args] = process.argv.slice(2);
if (!file) throw Error('usage: npm run ex -- module.ex [function ...tagged-args]');
const program = compile(parse(readFileSync(file, 'utf8'), file));
if (name) console.log(JSON.stringify(encode(program.run(name, ...args.map(arg => decode(JSON.parse(arg)))))));
else console.log(program.module.print());
