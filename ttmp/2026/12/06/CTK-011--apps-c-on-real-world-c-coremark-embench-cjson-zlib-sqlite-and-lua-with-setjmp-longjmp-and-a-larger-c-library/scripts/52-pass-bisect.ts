// 52-pass-bisect.ts — which of ctk-c's -O1 passes makes a program go wrong: the program is compiled with -O0, -O1, and
// -O1 with each pass after the fixpoint turned off in turn (opt.ts PassOptions), and each module is run on the
// interpreter in a fresh copy of a directory; a run is good when its stdout contains a string and it exits with 0.
// (CTK-011 P5: SQLite's printf('%.1f', …) trapped at -O1 and not at -O0.)
//
//   node --conditions=ctk-source --stack-size=4000 52-pass-bisect.ts --want TEXT [--dir DIR] [-I D]… [-D N=V]…
//        FILE.c… -- ARG…
//
// Also: --only reassoc,cse (the configurations to try, by the pass they turn off; `O0` and `O1` are the two ends).

import { cpSync, mkdtempSync, readFileSync, rmSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compileProgram, decodeSource } from '../../../../../../apps/c/src/index.ts';
import type { CompileOptions } from '../../../../../../apps/c/src/index.ts';
import { fileResolver, libcSources } from '../../../../../../apps/c/src/resolve.ts';
import { loadDir } from '../../../../../../apps/c/src/memdir.ts';
import { runWasi } from '../../../../../../apps/c/src/wasi.ts';

const argv = process.argv.slice(2);
const dash = argv.indexOf('--');
const opts = dash < 0 ? argv : argv.slice(0, dash);
const progArgs = dash < 0 ? [] : argv.slice(dash + 1);
let want = '';
let dir: string | null = null;
let only: string[] | null = null;
const include: string[] = [];
const defines: Record<string, string> = {};
const files: string[] = [];
for (let i = 0; i < opts.length; i++) {
  const a = opts[i];
  if (a === '--want') want = opts[++i];
  else if (a === '--dir') dir = opts[++i];
  else if (a === '--only') only = opts[++i].split(',');
  else if (a === '-I') include.push(opts[++i]);
  else if (a.startsWith('-I')) include.push(a.slice(2));
  else if (a === '-D' || a.startsWith('-D')) {
    const d = a === '-D' ? opts[++i] : a.slice(2);
    const eq = d.indexOf('=');
    defines[eq < 0 ? d : d.slice(0, eq)] = eq < 0 ? '1' : d.slice(eq + 1);
  } else files.push(a);
}
if (!want || !files.length) {
  process.stderr.write('usage: 52-pass-bisect.ts --want TEXT [--dir DIR] [-I D] [-D N=V] FILE.c… -- ARG…\n');
  process.exit(2);
}

const configs: [string, Partial<CompileOptions>][] = [
  ['O0', { opt: 0 }],
  ['O1', {}],
  ['reassoc', { passes: { reassoc: false } }],
  ['tre', { passes: { tre: false } }],
  ['licm', { passes: { licm: false } }],
  ['sr', { passes: { sr: false } }],
  ['cse', { passes: { cse: false } }],
  ['loads', { passes: { loads: false } }],
];
const sources = files.map(f => ({ path: f, text: decodeSource(readFileSync(f)) }));
for (const [name, extra] of configs) {
  if (only && !only.includes(name)) continue;
  const t0 = Date.now();
  const r = compileProgram(sources, { resolve: fileResolver(include, { hosted: true }), libc: libcSources(), defines, ...extra });
  const root = mkdtempSync(join(tmpdir(), 'ctk-bisect-'));
  if (dir) cpSync(dir, root, { recursive: true });
  let out = '';
  const res = runWasi(r.bytes, { args: ['prog', ...progArgs], fs: loadDir(root), write: (fd, b) => (fd === 1 ? (out += Buffer.from(b).toString('latin1')) : void writeSync(2, b)) });
  rmSync(root, { recursive: true, force: true });
  const good = res.code === 0 && out.includes(want);
  console.log(`${name === 'O0' || name === 'O1' ? name : `O1 without ${name}`}: ${good ? 'good' : `BAD (exit ${res.code}${res.trap ? `, trap ${res.trap}` : ''})`} (${Math.round((Date.now() - t0) / 1000)} s)`);
}
