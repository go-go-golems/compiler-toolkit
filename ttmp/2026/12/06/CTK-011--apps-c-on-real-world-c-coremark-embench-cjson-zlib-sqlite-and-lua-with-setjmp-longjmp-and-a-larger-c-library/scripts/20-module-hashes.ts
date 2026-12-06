// 20-module-hashes.ts — CTK-011 P2: the sha256 of every module ctk-c makes from a corpus of programs that do not use
// setjmp/longjmp, so that a change to the compiler can be shown to leave them byte-identical (setjmp/longjmp must cost
// nothing in a program that never calls longjmp). The corpus:
//   bench     the 13 benchmarks of apps/wasm/bench/src, freestanding, at their P4 sizes (as CTK-008 20-bench-images.ts)
//   programs  apps/c/test/programs/*.c, freestanding
//   libc      apps/c/test/libc/*.c, hosted (the C library linked)
//   ctest     c-testsuite's tests/single-exec/*.c, hosted
//   torture   GCC's gcc.c-torture/execute/*.c, hosted (no dg-options; the same options before and after is what counts)
// each at -O1 and -O0, structured and --goto-all (torture: -O1 structured and --goto-all only). A program that does
// not compile is recorded with its error's first line. The downloaded suites are only read and compiled.
//
//   node --conditions=ctk-source --stack-size=4000 <this file> --out FILE.json [--sets bench,programs,libc,ctest,torture]
//   node --conditions=ctk-source <this file> --compare A.json B.json

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile, compileProgram } from '../../../../../../apps/c/src/index.ts';
import { decodeSource } from '../../../../../../apps/c/src/pp.ts';
import { fileResolver, libcSources } from '../../../../../../apps/c/src/resolve.ts';
import { p4Benchmarks } from '../../../../../../apps/wasm/bench/p4.ts';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../../../../..');
const third = process.env['CTK_THIRD_PARTY'] ?? resolve(repo, '../_third_party');
const argv = process.argv.slice(2);
const opt = (k: string, d: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1]! : d);

if (argv[0] === '--compare') {
  const a = JSON.parse(readFileSync(argv[1]!, 'utf8')) as Record<string, string>;
  const b = JSON.parse(readFileSync(argv[2]!, 'utf8')) as Record<string, string>;
  let same = 0;
  const diff: string[] = [];
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (a[k] === b[k]) same++;
    else diff.push(`${k}: ${a[k] ?? '(absent)'} -> ${b[k] ?? '(absent)'}`);
  }
  console.log(`${same} identical, ${diff.length} different`);
  for (const d of diff) console.log(`  ${d}`);
  process.exit(diff.length ? 1 : 0);
}

const out = opt('--out', '');
if (!out) throw new Error('--out FILE.json');
const sets = opt('--sets', 'bench,programs,libc,ctest,torture').split(',');
const hosted = fileResolver([], { hosted: true });
const free = fileResolver([]);
const libc = libcSources();
const res: Record<string, string> = {};
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const configs = [
  { tag: 'O1', opt: 1 as const, gotoAll: false },
  { tag: 'O1-goto', opt: 1 as const, gotoAll: true },
  { tag: 'O0', opt: 0 as const, gotoAll: false },
  { tag: 'O0-goto', opt: 0 as const, gotoAll: true },
];
function one(key: string, f: () => Uint8Array): void {
  try {
    res[key] = sha(f());
  } catch (e) {
    res[key] = `error: ${String((e as Error).message).split('\n')[0]}`;
  }
}
const cFiles = (d: string) => readdirSync(d).filter(f => f.endsWith('.c')).sort().map(f => join(d, f));
const t0 = Date.now();
for (const set of sets) {
  const cs = set === 'torture' ? configs.slice(0, 2) : configs;
  if (set === 'bench')
    for (const b of p4Benchmarks) {
      const file = join(repo, 'apps/wasm/bench/src', `${b.name}.c`);
      const defines = Object.fromEntries(Object.entries(b.defines ?? {}).map(([k, v]) => [k, String(v)]));
      for (const c of cs) one(`bench/${b.name}/${c.tag}`, () => compile(readFileSync(file, 'utf8'), file, { resolve: free, defines, opt: c.opt, gotoAll: c.gotoAll }).bytes);
    }
  else if (set === 'programs')
    for (const file of cFiles(join(repo, 'apps/c/test/programs')))
      for (const c of cs) one(`programs/${file.split('/').pop()}/${c.tag}`, () => compile(readFileSync(file, 'utf8'), file, { resolve: free, opt: c.opt, gotoAll: c.gotoAll }).bytes);
  else {
    const dir =
      set === 'libc' ? join(repo, 'apps/c/test/libc') : set === 'ctest' ? join(third, 'c-testsuite/tests/single-exec') : join(third, 'gcc-torture/gcc/testsuite/gcc.c-torture/execute');
    for (const file of cFiles(dir))
      for (const c of cs)
        one(`${set}/${file.split('/').pop()}/${c.tag}`, () =>
          compileProgram([{ path: file, text: decodeSource(readFileSync(file)) }], { resolve: hosted, libc, opt: c.opt, gotoAll: c.gotoAll }).bytes,
        );
  }
  console.log(`${set}: done at ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
writeFileSync(out, JSON.stringify(res, null, 1));
const errors = Object.values(res).filter(v => v.startsWith('error')).length;
console.log(`${Object.keys(res).length} modules (${errors} compile errors) -> ${out}`);
