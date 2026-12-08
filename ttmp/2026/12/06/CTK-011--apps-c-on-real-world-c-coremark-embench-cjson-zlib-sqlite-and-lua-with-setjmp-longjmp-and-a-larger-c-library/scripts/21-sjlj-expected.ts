// 21-sjlj-expected.ts — CTK-011 P2: write apps/c/test/sjlj/NAME.expected for each setjmp/longjmp test program from
// what clang makes of it natively (x86-64, glibc's setjmp/longjmp), at -O0 and at -O1: the two runs must agree, else
// the program depends on something C leaves indeterminate (a non-volatile local changed between setjmp and longjmp)
// and the script stops. Programs whose first line says `ctk-only` have hand-checked expectations and are left alone.
// The format is apps/c/test/libc-format.ts's. The programs are our own, so they may run natively.
//
//   node --conditions=ctk-source <this file> [files.c …]   (default: every program in apps/c/test/sjlj)

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatRun, testArgs, testStdin } from '../../../../../../apps/c/test/libc-format.ts';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../../../../..');
const dir = join(repo, 'apps/c/test/sjlj');
let files = process.argv.slice(2).map(f => resolve(f));
if (!files.length) files = readdirSync(dir).filter(f => f.endsWith('.c')).sort().map(f => join(dir, f));
const work = mkdtempSync(join(tmpdir(), 'ctk-c-sjlj-expected-'));
const cc = process.env['CLANG'] ?? 'clang';
try {
  for (const file of files) {
    if (/ctk-only/.test(readFileSync(file, 'utf8').split('\n')[0]!)) {
      console.log(`${basename(file)}: ctk-only, left alone`);
      continue;
    }
    const outs = ['-O0', '-O1'].map(o => {
      const exe = join(work, 'prog');
      execFileSync(cc, ['-std=c11', o, '-w', '-o', exe, file, '-lm'], { stdio: 'pipe' });
      const [, ...args] = testArgs(file);
      const r = spawnSync(exe, args, { argv0: 'prog', cwd: work, input: testStdin(file), encoding: 'latin1', timeout: 20000, maxBuffer: 1 << 24 });
      if (r.error || r.signal) throw new Error(`${basename(file)} ${o}: ${r.error ?? r.signal}`);
      return formatRun(r.stdout, r.stderr, r.status ?? -1);
    });
    if (outs[0] !== outs[1]) throw new Error(`${basename(file)}: clang -O0 and -O1 disagree:\n${outs[0]}---\n${outs[1]}`);
    writeFileSync(file.replace(/\.c$/, '.expected'), outs[0]!, 'latin1');
    console.log(`${basename(file)}: ${outs[0]!.split('\n').length - 1} lines`);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
