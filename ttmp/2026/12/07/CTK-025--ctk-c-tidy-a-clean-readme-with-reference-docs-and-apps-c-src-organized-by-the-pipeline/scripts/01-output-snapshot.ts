// 01-output-snapshot.ts — CTK-025's identity check (for this refactor only: it moves files and must not change what
// ctk-c generates). Compiles a sample of C programs with the ctk-c of a tree and prints one line per program and
// output: the sha256 of its mid at -O0 (the lowering's own output), of its mid after mid's optimizer (the default), and
// of the Wasm binary (wasmBinary). Run it on the tree before the moves and after them, and `diff` the two lists.
//
//   node --conditions=ctk-source --stack-size=4000 01-output-snapshot.ts TREE [--shard I/N] > out.txt
//
// TREE is a checkout of the repository with node_modules (index.ts is src/index.ts in both layouts; resolve.ts is
// src/resolve.ts before the moves and src/front/resolve.ts after them). The sample: apps/c's test programs
// (test/programs, freestanding), its C library and setjmp tests (test/libc, test/sjlj, hosted), apps/wasm's 13
// benchmarks (freestanding), c-testsuite's 220 programs and every fourth of GCC's torture execute tests (hosted, from
// $CTK_THIRD_PARTY, read in place, never run). A program ctk-c refuses prints its error's first line instead, with the
// libc index's directory (ctk-c-libc-<key>, a hash that includes ctk-c's sources) written as ctk-c-libc-KEY.
//
// The C library's index must already be on disk for both trees (compile one hosted program first, e.g.
// `ctk-c hello.c --run`): a process that builds the index analyzes every member in the index's order, so its symbols
// are numbered differently from a process that analyzes members on demand, and mid's text (not the Wasm) differs.

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const tree = resolve(args[0] ?? '.');
const shardArg = args.indexOf('--shard');
const [shard, shards] = shardArg >= 0 ? args[shardArg + 1].split('/').map(Number) : [0, 1];
const app = join(tree, 'apps/c');
const load = (p: string) => import(pathToFileURL(join(app, p)).href);
const { compile, compileProgram, wasmBinary } = await load('src/index.ts');
const { writeMid } = await import('@go-go-golems/ctk-mid');
const { fileResolver } = await load(existsSync(join(app, 'src/front/resolve.ts')) ? 'src/front/resolve.ts' : 'src/resolve.ts');
const { hosted } = await load('libc/library.ts');

const third = process.env['CTK_THIRD_PARTY'] || join(tree, '..', '_third_party');
const cfiles = (dir: string) => (existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.c')).sort().map(f => join(dir, f)) : []);
const torture = cfiles(join(third, 'gcc-torture/gcc/testsuite/gcc.c-torture/execute')).filter((_, i) => i % 4 === 0);

type Job = { name: string; file: string; hosted: boolean };
const jobs: Job[] = [
  ...cfiles(join(app, 'test/programs')).map(file => ({ name: `programs/${file.split('/').pop()}`, file, hosted: false })),
  ...cfiles(join(tree, 'apps/wasm/bench/src')).map(file => ({ name: `bench/${file.split('/').pop()}`, file, hosted: false })),
  ...cfiles(join(app, 'test/libc')).map(file => ({ name: `libc/${file.split('/').pop()}`, file, hosted: true })),
  ...cfiles(join(app, 'test/sjlj')).map(file => ({ name: `sjlj/${file.split('/').pop()}`, file, hosted: true })),
  ...cfiles(join(third, 'c-testsuite/tests/single-exec')).map(file => ({ name: `c-testsuite/${file.split('/').pop()}`, file, hosted: true })),
  ...torture.map(file => ({ name: `torture/${file.split('/').pop()}`, file, hosted: true })),
].filter((_, i) => i % shards === shard);

const sha = (x: string | Uint8Array) => createHash('sha256').update(x).digest('hex').slice(0, 16);
const first = (e: unknown) => String((e as Error).message ?? e).split('\n')[0].replace(/ctk-c-libc-[0-9a-f]+/g, 'ctk-c-libc-KEY');

for (const j of jobs) {
  const text = readFileSync(j.file, 'utf8');
  const opts = j.hosted ? hosted([]) : { resolve: fileResolver([]) };
  const out: string[] = [];
  for (const optimize of [false, true]) {
    try {
      const r = j.hosted ? compileProgram([{ path: j.file, text }], { ...opts, optimize }) : compile(text, j.file, { ...opts, optimize });
      out.push(`mid${optimize ? '' : '-O0'}=${sha(writeMid(r.program.module, r.program.ir))}`);
      if (optimize) {
        try {
          out.push(`wasm=${sha(wasmBinary(r.program))}`);
        } catch (e) {
          out.push(`wasm=error: ${first(e)}`);
        }
      }
    } catch (e) {
      out.push(`mid${optimize ? '' : '-O0'}=error: ${first(e)}`);
    }
  }
  console.log(`${j.name} ${out.join(' ')}`);
}
