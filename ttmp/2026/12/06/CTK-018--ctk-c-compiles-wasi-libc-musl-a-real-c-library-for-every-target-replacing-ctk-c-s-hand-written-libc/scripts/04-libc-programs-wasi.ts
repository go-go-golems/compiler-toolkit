// 04-libc-programs-wasi.ts — apps/c's library test programs (apps/c/test/libc/*.c, expected outputs from gcc and
// glibc) linked with wasi-libc (apps/c/libc/library.ts) and run natively (apps/wasm's x86-64 backend, native/wasi-host.c),
// until CTK-018's switch makes test/native.test.ts do the same. Prints each program's verdict and, for a failure, the
// first differing lines.
//
//   node --conditions=ctk-source --stack-size=4000 04-libc-programs-wasi.ts [REGEX]
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compileProgram } from '../../../../../../apps/c/src/index.ts';
import { fileResolver } from '../../../../../../apps/c/src/resolve.ts';
import { buildWasiHost, compileNative, runNative } from '../../../../../../apps/c/src/native.ts';
import { formatRun, testArgs, testStdin } from '../../../../../../apps/c/test/libc-format.ts';
import { wasiLibc } from '../../../../../../apps/c/libc/library.ts';

const dir = new URL('../../../../../../apps/c/test/libc/', import.meta.url).pathname;
const only = process.argv[2] ? new RegExp(process.argv[2]) : null;
const lib = wasiLibc();
const host = buildWasiHost();
const work = mkdtempSync(join(tmpdir(), 'ctk018-libc-'));
let pass = 0,
  n = 0;
try {
  for (const p of readdirSync(dir).filter(f => f.endsWith('.c')).sort()) {
    if (only && !only.test(p)) continue;
    n++;
    const file = join(dir, p);
    let got: string;
    try {
      const r = compileProgram([{ path: file, text: readFileSync(file, 'utf8') }], { resolve: fileResolver([], { system: lib.include }), libc: lib });
      const so = join(work, p.replace(/\.c$/, '.so'));
      compileNative(r.program, so);
      const root = mkdtempSync(join(work, 'root-'));
      const res = runNative(host, so, testArgs(file), { stdin: testStdin(file), dir: root });
      got = formatRun(res.stdout, res.stderr, res.code) + (res.signal ? `signal ${res.signal}\n` : '');
    } catch (e) {
      got = `COMPILE: ${String((e as Error).message).split('\n')[0]}\n`;
    }
    const want = readFileSync(file.replace(/\.c$/, '.expected'), 'latin1');
    if (got === want) {
      pass++;
      console.log(`pass ${p}`);
      continue;
    }
    const g = got.split('\n'),
      w = want.split('\n');
    const diffs: string[] = [];
    for (let i = 0; i < Math.max(g.length, w.length) && diffs.length < 6; i++)
      if (g[i] !== w[i]) diffs.push(`    line ${i + 1}: got  ${JSON.stringify(g[i])}\n             want ${JSON.stringify(w[i])}`);
    console.log(`FAIL ${p}\n${diffs.join('\n')}`);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
console.log(`${pass} of ${n} pass`);
