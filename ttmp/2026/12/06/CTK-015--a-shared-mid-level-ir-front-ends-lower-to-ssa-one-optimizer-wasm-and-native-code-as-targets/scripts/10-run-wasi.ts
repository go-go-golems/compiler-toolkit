// 10-run-wasi.ts — run a WASI command module (such as 08-goto-heavy.ts's variants of ctk-c's Lua) on apps/wasm's
// native x86-64 engine with ctk-c's WASI host, in a directory it sees as "/": a check that a variant computes what the
// original does, by its output.
//
//   node --conditions=ctk-source --stack-size=4000 10-run-wasi.ts MODULE.wasm --work DIR [--dir ROOT] -- ARGV0 ARG…
//   node --conditions=ctk-source --stack-size=4000 10-run-wasi.ts MODULE.wasm --work DIR --compile-only
//
// The module is compiled to DIR/<name>.so (the runtime and the host are built in DIR too); stdout and stderr are
// printed, and the exit code is the program's. With --compile-only nothing runs: the host's and the object's paths are
// printed (for timing the host alone: HOST [--dir ROOT] OBJECT ARGV0 ARG…).

import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { buildWasiHost, compileNative, runNative } from '../../../../../../apps/c/src/native.ts';

const argv = process.argv.slice(2);
const dd = argv.indexOf('--');
const own = dd < 0 ? argv : argv.slice(0, dd);
const args = dd < 0 ? [] : argv.slice(dd + 1);
const opt = (k: string) => (own.includes(k) ? own[own.indexOf(k) + 1] : undefined);
const file = own.filter((a, i) => !a.startsWith('--') && !['--work', '--dir'].includes(own[i - 1]))[0];
const work = opt('--work');
const compileOnly = own.includes('--compile-only');
if (!file || !work || (!args.length && !compileOnly)) {
  process.stderr.write('usage: 10-run-wasi.ts MODULE.wasm --work DIR [--dir ROOT] -- ARGV0 ARG…\n');
  process.exit(2);
}
const host = buildWasiHost(work);
const so = join(work, `${basename(file, '.wasm')}.so`);
compileNative(new Uint8Array(readFileSync(file)), so, work);
if (compileOnly) {
  console.log(`${host} ${so}`);
  process.exit(0);
}
const r = runNative(host, so, args, { dir: opt('--dir'), timeout: 600000 });
process.stdout.write(r.stdout);
process.stderr.write(r.stderr);
if (r.signal) process.stderr.write(`signal ${r.signal}\n`);
process.exit(r.code);
