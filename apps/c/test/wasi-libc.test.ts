// Programs linked with wasi-libc (libc/library.ts), on both WASI hosts: the interpreter's (apps/wasm's src/run/wasi-host.ts, also the RV32
// emulator's) and the native one (apps/wasm's src/native/wasi-host.c). test/wasi/*.c with their *.expected outputs. Needs the pinned
// wasi-libc (`npm run libc:fetch -w apps/c`); the native part needs x86-64 Linux and cc.

import { outputText, memFS } from '@go-go-golems/ctk-run/wasi';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileProgram } from '../src/index.ts';
import { fileResolver } from '../src/front/resolve.ts';
import { runWasi } from '@go-go-golems/ctk-run/interp';
import { buildWasiHost, compileNative, runNative } from '@go-go-golems/ctk-run/native';
import { pinnedDir, WASI_LIBC } from '../libc/fetch.ts';
import { wasiLibc } from '../libc/library.ts';

const dir = join(dirname(fileURLToPath(import.meta.url)), 'wasi');
const fetched = existsSync(pinnedDir(WASI_LIBC));
const hasCC = (() => {
  try {
    execFileSync(process.env['CC'] || 'cc', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();
const nativeOk = process.platform === 'linux' && process.arch === 'x64' && hasCC;
const programs = readdirSync(dir).filter(f => f.endsWith('.c')).sort();

const build = (file: string) => {
  const lib = wasiLibc();
  return compileProgram([{ path: file, text: readFileSync(file, 'utf8') }], { resolve: fileResolver([], { system: lib.include }), libc: lib }).program;
};

test('wasi-libc programs on both hosts', { skip: fetched ? false : 'needs the pinned wasi-libc (npm run libc:fetch -w apps/c)' }, async t => {
  const work = mkdtempSync(join(tmpdir(), 'ctk-c-wasi-libc-'));
  const host = nativeOk ? buildWasiHost() : null;
  try {
    for (const p of programs)
      await t.test(p, () => {
        const file = join(dir, p);
        const want = readFileSync(file.replace(/\.c$/, '.expected'), 'latin1');
        const prog = build(file);
        const r = outputText(runWasi(prog, { args: [p], fs: memFS() }), 'latin1');
        assert.equal(r.stdout + r.stderr + (r.code ? `exit ${r.code}\n` : ''), want, 'interpreter');
        if (host) {
          const so = join(work, p.replace(/\.c$/, '.so'));
          compileNative(prog, so);
          const res = outputText(runNative(host, so, [p], { dir: mkdtempSync(join(work, 'root-')) }), 'latin1');
          assert.equal(res.stdout + res.stderr + (res.code ? `exit ${res.code}\n` : ''), want, 'native');
        }
      });
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
