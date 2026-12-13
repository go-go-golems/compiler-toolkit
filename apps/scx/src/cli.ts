import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { writeMid } from '@go-go-golems/ctk-mid';
import { compilePolicy } from './policy.ts';
import { emitScheduler } from './emit.ts';

const { values, positionals } = parseArgs({
  options: {
    mid: { type: 'boolean' },
    weights: { type: 'string' },
    headers: { type: 'string' },
    output: { type: 'string', short: 'o' },
  },
  allowPositionals: true,
});
if (positionals.length !== 1 || [values.mid, values.weights, values.output].filter(x => x !== undefined).length > 1 || (values.output && !values.headers)) {
  throw new Error('usage: scx policy.js [--mid | --weights 33,100,305 | --headers DIR -o policy.bpf.o]');
}
const [path] = positionals;
const program = compilePolicy(readFileSync(path, 'utf8'), path);
if (values.weights !== undefined) {
  for (const token of values.weights.split(',')) {
    const weight = Number(token);
    if (!/^\d+$/.test(token) || weight > 0xffff_ffff) throw new Error(`invalid u32 weight: ${token}`);
    const [slice] = program.ir.run('sliceNs', [weight | 0], {});
    console.log(`weight=${weight} slice_ns=${slice}`);
  }
} else if (values.mid) {
  console.log(writeMid(program.module, program.ir));
} else if (values.output) {
  execFileSync('clang', ['-target', 'bpfel', '-O2', '-g', '-I', values.headers!, '-x', 'c', '-c', '-', '-o', values.output],
    { input: emitScheduler(program), stdio: ['pipe', 'inherit', 'inherit'] });
} else process.stdout.write(emitScheduler(program));
