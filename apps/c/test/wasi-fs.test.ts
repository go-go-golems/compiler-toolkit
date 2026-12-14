// The WASI hosts' file system (CTK-011): the in-memory one (apps/wasm's src/run/wasi-host.ts, for the interpreter and the RV32 emulator),
// and the native host's confined directory (apps/wasm's src/native/wasi-host.c, openat2 with RESOLVE_BENEATH | RESOLVE_NO_MAGICLINKS: links that
// lead out are refused, links inside followed, as wasmtime does since CTK-018).
// test/fs/escape.c calls the WASI file calls directly with paths that try to leave the directory:
// every engine must refuse them (ENOTCAPABLE, 76, where the host decides the errno) and leave what is outside alone.
// The C library's use of the calls is tested by test/libc/files.c and posix.c on every engine.

import { outputText, memFS } from '@go-go-golems/ctk-run/wasi';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileProgram } from '../src/index.ts';
import { hosted } from '../libc/library.ts';
import { fileResolver } from '../src/front/resolve.ts';
import { runWasi } from '@go-go-golems/ctk-run/interp';
import { runRv32Emu } from '../src/run/rv32emu.ts';
import { buildWasiHost, compileNative, runNative } from '@go-go-golems/ctk-run/native';
import { loadDir, saveDir } from '../src/run/memdir.ts';

const file = join(dirname(fileURLToPath(import.meta.url)), 'fs', 'escape.c');
const prog = compileProgram([{ path: file, text: readFileSync(file, 'utf8') }], { ...hosted([]) }).program;

/** the lines escape.c prints when every escape is refused with ENOTCAPABLE */
const expected = (link: boolean) =>
  [
    'open inside.txt: 0',
    'open sub/../inside.txt: 0',
    'open ../outside.txt: 76',
    'open sub/../../outside.txt: 76',
    'open /etc/passwd: 76',
    'open ../created.txt: 76',
    'open /created.txt: 76',
    'stat ../outside.txt: 76',
    'unlink ../outside.txt: 76',
    'mkdir ../newdir: 76',
    'rmdir ..: 76',
    'rename inside.txt ../moved.txt: 76',
    'rename ../outside.txt stolen.txt: 76',
    ...(link ? ['open link-out: 76', 'open sub/link-dir/outside.txt: 76'] : []),
    'stat inside.txt: 0',
    '',
  ].join('\n');

test('the in-memory file system refuses paths that leave it (interpreter and RV32 emulator)', () => {
  for (const run of [runWasi, runRv32Emu]) {
    const fs = memFS({ 'inside.txt': 'in', 'sub/x': '' });
    const r = outputText(run(prog, { args: ['escape'], fs }), 'latin1');
    assert.equal(r.stdout, expected(false));
    assert.equal(r.code, 0);
    assert.deepEqual([...fs.files().keys()], ['inside.txt', 'sub/x']);
  }
});

test('a MemFS: files and directories in, the program\'s changes out', () => {
  const fs = memFS({ 'a.txt': 'alpha', 'd/e/b.bin': new Uint8Array([0, 255]) });
  assert.deepEqual(fs.dirs(), ['d', 'd/e']);
  assert.deepEqual(fs.read('d/e/b.bin'), new Uint8Array([0, 255]));
  assert.equal(fs.read('missing'), null);
  const src = `#include <stdio.h>
int main(void) {
  FILE *f = fopen("a.txt", "r");
  char buf[16] = "";
  fgets(buf, sizeof buf, f);
  fclose(f);
  f = fopen("/d/out.txt", "w");
  fprintf(f, "%s!", buf);
  fclose(f);
  return remove("d/e/b.bin") || rename("a.txt", "z.txt");
}`;
  const prog = compileProgram([{ path: '/m.c', text: src }], { ...hosted([]) }).program;
  const r = outputText(runWasi(prog, { fs }), 'latin1');
  assert.equal(r.code, 0);
  assert.deepEqual(Object.fromEntries([...fs.files()].map(([k, v]) => [k, new TextDecoder().decode(v)])), { 'd/out.txt': 'alpha!', 'z.txt': 'alpha' });
  // a host directory through a MemFS and back (memdir.ts)
  const dir = mkdtempSync(join(tmpdir(), 'ctk-c-memdir-'));
  try {
    saveDir(fs, dir);
    assert.equal(readFileSync(join(dir, 'd', 'out.txt'), 'utf8'), 'alpha!');
    assert.deepEqual([...loadDir(dir).files().keys()], ['d/out.txt', 'z.txt']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('writing a MemFS back keeps the entries it skipped and never follows a link (PR #11 review)', () => {
  const work = mkdtempSync(join(tmpdir(), 'ctk-c-memdir-links-'));
  const root = join(work, 'root');
  const outside = join(work, 'outside');
  try {
    mkdirSync(join(root, 'd'), { recursive: true });
    mkdirSync(outside);
    writeFileSync(join(work, 'outside.txt'), 'secret');
    writeFileSync(join(root, 'keep.txt'), 'k');
    writeFileSync(join(root, 'gone.txt'), 'g');
    symlinkSync('../outside.txt', join(root, 'link-file'));
    symlinkSync('../../outside.txt', join(root, 'd', 'link-in-d'));
    symlinkSync('../outside', join(root, 'link-dir'));
    symlinkSync('../outside.txt', join(root, 'over'));
    // a round trip with no change keeps every link
    saveDir(loadDir(root), root);
    for (const l of ['link-file', 'd/link-in-d', 'link-dir', 'over']) assert.ok(lstatSync(join(root, l)).isSymbolicLink(), l);
    // the program's changes: a file removed, a file and a directory where links are (it cannot see them), a new file
    const fs = loadDir(root);
    assert.deepEqual([...fs.files().keys()].sort(), ['gone.txt', 'keep.txt']);
    const kept = memFS({ 'keep.txt': 'k', 'over': 'mine', 'link-dir/x.txt': 'x', 'new/n.txt': 'n' });
    kept.mkdir('d');
    saveDir(kept, root);
    assert.equal(existsSync(join(root, 'gone.txt')), false);
    assert.equal(readFileSync(join(root, 'keep.txt'), 'utf8'), 'k');
    assert.ok(lstatSync(join(root, 'link-file')).isSymbolicLink(), 'an untouched link stays');
    assert.ok(lstatSync(join(root, 'd', 'link-in-d')).isSymbolicLink(), 'a link in a kept directory stays');
    assert.ok(lstatSync(join(root, 'over')).isFile(), 'a file of the program replaces the link');
    assert.equal(readFileSync(join(root, 'over'), 'utf8'), 'mine');
    assert.ok(lstatSync(join(root, 'link-dir')).isDirectory(), 'a directory of the program replaces the link');
    assert.equal(readFileSync(join(root, 'new', 'n.txt'), 'utf8'), 'n');
    // nothing outside the directory changed
    assert.equal(readFileSync(join(work, 'outside.txt'), 'utf8'), 'secret');
    assert.deepEqual(readdirSync(outside), []);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

/** a directory for a native run: root/ (what the program sees) beside outside.txt, with a symlink out */
function sandbox(): { work: string; root: string } {
  const work = mkdtempSync(join(tmpdir(), 'ctk-c-escape-'));
  const root = join(work, 'root');
  mkdirSync(join(root, 'sub'), { recursive: true });
  writeFileSync(join(work, 'outside.txt'), 'secret');
  writeFileSync(join(root, 'inside.txt'), 'in');
  symlinkSync('../outside.txt', join(root, 'link-out'));
  symlinkSync('../..', join(root, 'sub', 'link-dir'));
  return { work, root };
}

/** nothing outside root changed, and the file inside is still there */
function untouched(work: string, root: string) {
  assert.equal(readFileSync(join(work, 'outside.txt'), 'utf8'), 'secret');
  for (const p of ['created.txt', 'moved.txt', 'newdir']) assert.ok(!existsSync(join(work, p)), p);
  assert.ok(existsSync(join(root, 'inside.txt')));
  assert.ok(!existsSync(join(root, 'stolen.txt')));
}

const hasCC = (() => {
  try {
    execFileSync(process.env['CC'] || 'cc', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

test('the native host refuses paths that leave its directory, symbolic links included (openat2)', { skip: process.platform !== 'linux' || process.arch !== 'x64' || !hasCC ? 'needs x86-64 Linux and cc' : false }, () => {
  const { work, root } = sandbox();
  try {
    const host = buildWasiHost();
    const so = join(work, 'escape.so');
    compileNative(prog, so);
    const r = outputText(runNative(host, so, ['escape', 'link'], { dir: root }), 'latin1');
    assert.equal(r.stderr, '');
    assert.equal(r.stdout, expected(true));
    untouched(work, root);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("a program that only prints, or reads stdin, imports none of the file system's calls", () => {
  // the ESP32-P4 firmware's WASI (apps/wasm/p4/firmware/main/wasmrt.c) has fd_write, fd_read, proc_exit, args_*,
  // environ_* and clock_time_get. With wasi-libc (CTK-018) musl's stdio also asks fd_fdstat_get (isatty, for line
  // buffering), and has its streams' seek and close, fd_seek and fd_close: three descriptor calls the firmware must add
  // (for 0-2: a character device, ESPIPE, success). No file system call (path_open, the preopens) unless the program
  // opens a file.
  const imports = (src: string) =>
    compileProgram([{ path: 'p.c', text: src }], { ...hosted([]) }).program.module.imports.map(i => i.name);
  const board = new Set(['fd_write', 'fd_read', 'proc_exit', 'args_sizes_get', 'args_get', 'environ_sizes_get', 'environ_get', 'clock_time_get', 'fd_fdstat_get', 'fd_seek', 'fd_close']);
  for (const src of [
    '#include <stdio.h>\nint main(void) { printf("%d\\n", 42); fflush(stdout); fputs("x", stderr); return 0; }',
    '#include <stdio.h>\nint main(void) { int x; char b[9]; if (scanf("%d", &x) == 1) ungetc(getchar(), stdin); fgets(b, 9, stdin); fflush(stdin); puts(b); return x; }',
    '#include <stdlib.h>\n#include <stdio.h>\nint main(void) { printf("%s", getenv("X")); exit(3); }',
  ])
    assert.deepEqual(imports(src).filter(n => !board.has(n)), [], src);
  assert.deepEqual(imports('int main(void) { return 3; }'), ['proc_exit']);
  assert.ok(imports('#include <stdio.h>\nint main(void) { return !fopen("x", "r"); }').includes('path_open'));
});
