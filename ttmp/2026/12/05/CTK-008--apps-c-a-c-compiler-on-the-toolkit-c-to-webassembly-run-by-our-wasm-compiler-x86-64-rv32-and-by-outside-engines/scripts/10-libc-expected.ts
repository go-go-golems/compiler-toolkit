// 10-libc-expected.ts — write apps/c/test/libc/NAME.expected for each libc test program from what it does when gcc
// compiles it against glibc (natively, -std=c11 -O1, -lm), run with argv[0] = "prog", the arguments of NAME.args and
// stdin from NAME.stdin; the format is apps/c/test/libc-format.ts's. The test suite then needs neither gcc nor clang.
//
//   node --conditions=ctk-source <this file> [files.c …]   (default: every program in apps/c/test/libc)

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatRun, testArgs, testStdin } from '../../../../../../apps/c/test/libc-format.ts';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../../../../..');
const dir = join(repo, 'apps/c/test/libc');
let files = process.argv.slice(2).map(f => resolve(f));
if (!files.length) files = readdirSync(dir).filter(f => f.endsWith('.c')).sort().map(f => join(dir, f));
const work = mkdtempSync(join(tmpdir(), 'ctk-c-libc-expected-'));
try {
  for (const file of files) {
    const exe = join(work, 'prog');
    execFileSync(process.env['CC'] ?? 'gcc', ['-std=c11', '-O1', '-w', '-o', exe, file, '-lm'], { stdio: 'pipe' });
    const [, ...args] = testArgs(file);
    const r = spawnSync(exe, args, { argv0: 'prog', cwd: work, input: testStdin(file), encoding: 'latin1', timeout: 60000 }); // files it makes go to work
    if (r.status === null) throw new Error(`${basename(file)}: ${r.signal ?? r.error}`);
    writeFileSync(file.replace(/\.c$/, '.expected'), formatRun(r.stdout, r.stderr, r.status), 'latin1');
    console.log(`${basename(file)}: exit ${r.status}, ${r.stdout.length} bytes of output`);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
