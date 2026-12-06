// 42-ctkc-pass-size.ts — which of ctk-c's passes make the RV32 code of a function larger (CTK-014: ctk-c's luaV_execute
// spills 806 values and reloads them 4,410 times on RV32; clang's Wasm of it, 116 and 261). One C file is compiled by
// ctk-c alone (freestanding, its C library's headers; undefined functions become imports; an exported function takes the
// named functions' addresses, so that they are kept) with every pass, with each
// pass of opt.ts PassOptions off in turn, and at -O0; 41-size-breakdown.ts then measures the named functions of each
// module on our RV32 backend. A pass whose removal shrinks the code and its spills is the one that lengthens live ranges.
//   node --conditions=ctk-source --stack-size=4000 42-ctkc-pass-size.ts FILE.c OUT_DIR --names f,g [--variants a,b] [-I DIR]… [-D N=V]…
//   variants: all, no-reassoc, no-tre, no-licm, no-sr, no-cse, no-loads, no-licm-cse, O0, ic (inlineCopy 32), ic-no-licm-cse
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../../../../..');
const { compile } = await import(join(repo, 'apps/c/src/index.ts'));
const { fileResolver, LIBC_INCLUDE, INCLUDE_DIR } = await import(join(repo, 'apps/c/src/resolve.ts'));
const argv = process.argv.slice(2);
const inc: string[] = [], defines: Record<string, string> = {};
let names = '';
let only: string[] = [];
const pos: string[] = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i]!;
  if (a === '--names') names = argv[++i]!;
  else if (a === '--variants') only = argv[++i]!.split(',');
  else if (a === '-I') inc.push(argv[++i]!);
  else if (a.startsWith('-I')) inc.push(a.slice(2));
  else if (a.startsWith('-D')) {
    const d = a === '-D' ? argv[++i]! : a.slice(2);
    const eq = d.indexOf('=');
    defines[eq < 0 ? d : d.slice(0, eq)] = eq < 0 ? '1' : d.slice(eq + 1);
  } else pos.push(a);
}
const [file, out] = pos as [string, string];
mkdirSync(out, { recursive: true });
const variants: [string, object][] = [
  ['all', {}], ['no-reassoc', { passes: { reassoc: false } }], ['no-tre', { passes: { tre: false } }], ['no-licm', { passes: { licm: false } }],
  ['no-sr', { passes: { sr: false } }], ['no-cse', { passes: { cse: false } }], ['no-loads', { passes: { loads: false } }],
  ['no-licm-cse', { passes: { licm: false, cse: false } }], ['O0', { opt: 0 }],
  ['ic', { inlineCopy: 32 }], ['ic-no-licm-cse', { inlineCopy: 32, passes: { licm: false, cse: false } }],
].filter(([v]) => !only.length || only.includes(v as string)) as [string, object][];
// the functions are kept (ctk-c drops what no export reaches) by an exported function that takes their addresses
const src = readFileSync(file, 'utf8') + `\n__attribute__((visibility("default"))) void *ctk014_keep(int i) { static void *const t[] = { ${names.split(',').map(n => `(void *)${n}`).join(', ')} }; return t[i]; }\n`;
const rows: Record<string, unknown>[] = [];
for (const [v, o] of variants) {
  const wasm = join(out, `${v}.wasm`), js = join(out, `${v}.json`);
  writeFileSync(wasm, compile(src, file, { resolve: fileResolver([dirname(file), ...inc, LIBC_INCLUDE, INCLUDE_DIR]), defines, ...o }).bytes);
  execFileSync(process.execPath, ['--conditions=ctk-source', '--stack-size=4000', join(here, '41-size-breakdown.ts'), wasm, '--names', names, '--json', js], { stdio: ['ignore', 'ignore', 'inherit'] });
  for (const f of JSON.parse(readFileSync(js, 'utf8')).functions) {
    const b = f.rv32.bytes;
    rows.push({ variant: v, name: f.name, wasmBytes: f.wasm.bodyBytes, locals: f.wasm.locals, spill: f.mir.spill, reload: f.mir.reload, slots: f.mir.slotsAfter,
      frame: f.mir.frame, rv32: f.rv32.assembled, frameNear: b['frame-near'] ?? 0, frameFar: b['frame-far'] ?? 0, cold: b.cold ?? 0, check: b.check ?? 0 });
  }
}
writeFileSync(join(out, 'summary.json'), JSON.stringify(rows, null, 1));
const cols = ['variant', 'name', 'wasmBytes', 'locals', 'spill', 'reload', 'slots', 'frame', 'rv32', 'frameNear', 'frameFar', 'cold', 'check'];
const md = ['| ' + cols.join(' | ') + ' |', '|' + cols.map((_, i) => (i < 2 ? '---' : '---:')).join('|') + '|', ...rows.map(r => '| ' + cols.map(c => String(r[c] ?? '')).join(' | ') + ' |')];
writeFileSync(join(out, 'summary.md'), md.join('\n') + '\n');
console.log(md.join('\n'));
