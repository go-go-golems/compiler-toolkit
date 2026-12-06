// 50-run-module.ts — run one WASI module (ctk-c's or the clang reference's) on one of our engines, in a directory it
// sees as "/", while debugging a real-world project (CTK-011 P5/P6). The harness (apps/c/realworld) does the same for
// whole campaigns; this is the one-off form.
//
//   node --conditions=ctk-source --stack-size=4000 50-run-module.ts ENGINE MODULE.wasm DIR [ARG…]
//
//   ENGINE  interp | rv32emu | native   (native: the module is compiled once to MODULE.so, reused while newer)
//   DIR     the run's root directory (created if missing); interp and rv32emu load it into memory and write it back
//
// Environment: STDIN=FILE gives stdin; ENVS='A=1 B=2' the environment. stdout and stderr go through; the exit code is
// the program's.

import { existsSync, mkdirSync, readFileSync, statSync, writeSync } from 'node:fs';
import { basename } from 'node:path';
import { spawnSync } from 'node:child_process';
import { runWasi } from '../../../../../../apps/c/src/wasi.ts';
import { runRv32Emu } from '../../../../../../apps/c/src/rv32emu.ts';
import { loadDir, saveDir } from '../../../../../../apps/c/src/memdir.ts';
import { buildWasiHost, compileNative, hostFlags, NATIVE_OUT } from '../../../../../../apps/c/src/native.ts';

const [engine, wasm, dir, ...args] = process.argv.slice(2);
if (!engine || !wasm || !dir) {
  process.stderr.write('usage: 50-run-module.ts interp|rv32emu|native MODULE.wasm DIR [ARG…]\n');
  process.exit(2);
}
mkdirSync(dir, { recursive: true });
const env = (process.env['ENVS'] ?? '').split(/\s+/).filter(Boolean);
const stdin = process.env['STDIN'] ? new Uint8Array(readFileSync(process.env['STDIN'])) : new Uint8Array(0);
const argv = [basename(wasm, '.wasm'), ...args];

if (engine === 'native') {
  const so = wasm.replace(/\.wasm$/, '') + '.so';
  const host = buildWasiHost(NATIVE_OUT); // first: the module links with the runtime it builds
  if (!existsSync(so) || statSync(so).mtimeMs < statSync(wasm).mtimeMs) {
    const t0 = Date.now();
    compileNative(new Uint8Array(readFileSync(wasm)), so, NATIVE_OUT);
    process.stderr.write(`[50] native: compiled ${so} in ${Date.now() - t0} ms\n`);
  }
  const r = spawnSync(host, [...hostFlags({ dir, env }, '--'), so, ...argv], { stdio: [process.env['STDIN'] ? 'pipe' : 'ignore', 'inherit', 'inherit'], input: process.env['STDIN'] ? Buffer.from(stdin) : undefined, maxBuffer: 1 << 28 });
  process.exitCode = r.status ?? 128;
} else if (engine === 'interp' || engine === 'rv32emu') {
  const fs = loadDir(dir);
  const opts = { args: argv, env, stdin, fs, write: (fd: number, b: Uint8Array) => void writeSync(fd, b) };
  const bytes = new Uint8Array(readFileSync(wasm));
  const r = engine === 'rv32emu' ? runRv32Emu(bytes, opts) : runWasi(bytes, opts);
  saveDir(fs, dir);
  process.exitCode = r.code;
} else {
  process.stderr.write(`unknown engine ${engine}\n`);
  process.exitCode = 2;
}
