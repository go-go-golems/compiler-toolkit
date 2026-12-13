import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { writeMid } from '@go-go-golems/ctk-mid';
import { compilePolicy } from './policy.ts';
import { emitScheduler } from './emit.ts';

const { values, positionals } = parseArgs({
  options: {
    mid: { type: 'boolean' },
    headers: { type: 'string' },
    output: { type: 'string', short: 'o' },
  },
  allowPositionals: true,
});
if (positionals.length !== 1 || (values.mid && values.output) || (values.output && !values.headers)) {
  throw new Error('usage: scx policy.js [--mid | --headers DIR -o policy.bpf.o]');
}
const [path] = positionals;
const program = compilePolicy(readFileSync(path, 'utf8'), path);
if (values.mid) {
  console.log(writeMid(program.module, program.ir));
} else if (values.output) {
  execFileSync('clang', ['-target', 'bpfel', '-O2', '-g', '-I', values.headers!, '-x', 'c', '-c', '-', '-o', values.output],
    { input: emitScheduler(program), stdio: ['pipe', 'inherit', 'inherit'] });
} else process.stdout.write(emitScheduler(program));
