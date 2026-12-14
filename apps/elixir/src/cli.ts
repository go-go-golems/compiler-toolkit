import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { decode, encode } from './index.ts';
import { compiler } from './mid/lower.ts';
import { parse } from './node.ts';

const { positionals: [file, name, ...args], values } = parseArgs({
  allowPositionals: true,
  options: {
    engine: { type: 'string', default: 'ex' },
    'stress-gc': { type: 'boolean' },
    stats: { type: 'boolean' },
  },
});
if (!file) throw Error('usage: npm run ex -- [--engine ex|mid|wasm|native] [--stress-gc] [--stats] module.ex [function ...tagged-args]');
if (!['ex', 'mid', 'wasm', 'native'].includes(values.engine)) throw Error('expected engine ex, mid, wasm or native');
const source = parse(readFileSync(file, 'utf8'), file);
const input = args.map(arg => decode(JSON.parse(arg)));
const g = compiler(source, { stress: values['stress-gc'] });
if (values.engine === 'ex') {
  const program = g.get('ex');
  if (name) console.log(JSON.stringify(encode(program.run(name, ...input))));
  else console.log(program.module.print());
} else {
  const { midSession, wasmSession } = await import('./mid/index.ts');
  const program = g.get('mid');
  if (!name) console.log(program.program.ir.print());
  else {
    const instance = values.engine === 'mid' ? midSession(program)
      : values.engine === 'wasm' ? wasmSession(program)
      : (await import('./native.ts')).nativeSession(program);
    try {
      console.log(JSON.stringify(encode(instance.run(name, ...input))));
      if (values.stats) console.error(JSON.stringify({ eliminated: program.eliminated, roots: program.roots, heap: instance.statistics() }));
    } finally {
      if ('close' in instance && typeof instance.close === 'function') instance.close();
    }
  }
}
