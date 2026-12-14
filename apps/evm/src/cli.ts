import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { evm } from './index.ts';

try {
  const { values, positionals } = parseArgs({
    options: { baseline: { type: 'boolean' }, listing: { type: 'boolean' }, help: { type: 'boolean' } },
    allowPositionals: true,
  });
  if (values.help || positionals.length !== 1) {
    console.log('Usage: evm [--baseline] [--listing] FILE\nUse - for stdin. By default print optimized bytecode in hexadecimal.');
    if (!values.help) process.exitCode = 1;
  } else {
    const file = positionals[0];
    const source = readFileSync(file === '-' ? 0 : file, 'utf8');
    const g = evm.compiler(source, values.baseline ? evm.baseline : evm.standard);
    console.log(values.listing ? g.get('listing') : Buffer.from(g.get('bytecode')).toString('hex'));
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
}
