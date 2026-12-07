// 02-member-list.ts — the wasip1 member list from wasi-libc's own CMake evaluation (01-clang-reference-build.sh's
// compile_commands.json) into apps/c/libc/members.json, which ctk-c's library build reads.
//
// Usage: node 02-member-list.ts REF_DIR OUT_JSON
//   REF_DIR   01's output directory (REF_DIR/src the sources, REF_DIR/build/compile_commands.json)
//   OUT_JSON  apps/c/libc/members.json
//
// One member per object of the static archives and start files (the `-shared` object libraries are the same sources
// compiled with -fPIC for libc.so; not ours). Per member: the archive it belongs to, the source path relative to the
// wasi-libc root, the -D definitions (NDEBUG and the per-target ones), the -I directories relative to the root (the
// sysroot's -isystem is implied), and any other flag that is not a warning, the target or the optimization level.

import { readFileSync, writeFileSync } from 'node:fs';
import { relative } from 'node:path';

const [refDir, out] = process.argv.slice(2);
const src = `${refDir}/src`;
const cc = JSON.parse(readFileSync(`${refDir}/build/compile_commands.json`, 'utf8')) as { command: string; file: string; output: string }[];

/** the object library (CMake target) of an object, by its output path, to our archive name */
const ARCHIVE: Record<string, string> = {
  'bottom-half-static': 'c',
  'top-half-static': 'c',
  'printscan-default-static': 'c',
  'bulk-memory-static': 'c',
  'dlmalloc-static': 'c',
  'fts-static': 'c',
  'printscan-longdouble-static': 'c-printscan-long-double',
  'printscan-nofloat-static': 'c-printscan-no-floating-point',
  'bottom-half-emulated-signal-static': 'wasi-emulated-signal',
  'top-half-emulated-signal-static': 'wasi-emulated-signal',
  'wasi-emulated-mman-static': 'wasi-emulated-mman',
  'wasi-emulated-process-clocks-static': 'wasi-emulated-process-clocks',
  'wasi-emulated-getpid-static': 'wasi-emulated-getpid',
  'crt1-command': 'crt1-command',
  'crt1-reactor': 'crt1-reactor',
  'setjmp-static': 'setjmp',
  'dl-static': 'dl',
};

/** a command line split as the shell would (CMake quotes definitions with spaces) */
function split(cmd: string): string[] {
  const out: string[] = [];
  let cur = '',
    q: string | null = null,
    any = false;
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    if (q) {
      if (c === q) q = null;
      else if (c === '\\' && q === '"' && i + 1 < cmd.length) cur += cmd[++i];
      else cur += c;
    } else if (c === '"' || c === "'") {
      q = c;
      any = true;
    } else if (c === '\\' && i + 1 < cmd.length) {
      cur += cmd[++i];
      any = true;
    } else if (c === ' ' || c === '\t') {
      if (cur || any) out.push(cur);
      cur = '';
      any = false;
    } else cur += c;
  }
  if (cur || any) out.push(cur);
  return out;
}

interface Member {
  archive: string;
  src: string;
  defines: Record<string, string>;
  includes: string[];
  flags: string[];
}

const members: Member[] = [];
const skipped = new Map<string, number>();
for (const e of cc) {
  const m = /(?:^|\/)CMakeFiles\/([^/]+)\.dir\//.exec(e.output);
  const target = m?.[1] ?? '?';
  const archive = ARCHIVE[target];
  if (!archive) {
    skipped.set(target, (skipped.get(target) ?? 0) + 1);
    continue;
  }
  const a = split(e.command).slice(1);
  const defines: Record<string, string> = {};
  const includes: string[] = [];
  const flags: string[] = [];
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    if (x === '-o' || x === '-c') i++;
    else if (x === '-isystem') {
      if (!a[++i].endsWith('/build/sysroot/include/wasm32-wasip1')) throw new Error(`unexpected -isystem ${a[i]}`);
    } else if (x.startsWith('-I')) includes.push(relative(src, x.slice(2)));
    else if (x.startsWith('-D')) {
      const d = x.slice(2);
      const eq = d.indexOf('=');
      if (eq < 0) defines[d] = '1';
      else defines[d.slice(0, eq)] = d.slice(eq + 1);
    } else if (x.startsWith('-W') || x.startsWith('--target=') || /^-O\d$/.test(x)) continue;
    else if (x === '-mthread-model') {
      if (a[++i] !== 'single') throw new Error(`thread model ${a[i]}`);
    } else if (x === '-mllvm') flags.push(`${x} ${a[++i]}`);
    else flags.push(x);
  }
  const file = relative(src, e.file);
  if (file.startsWith('..')) throw new Error(`a source outside the tree: ${e.file}`);
  members.push({ archive, src: file, defines, includes, flags: flags.filter(f => f !== '-fno-trapping-math') });
}
members.sort((x, y) => (x.archive === y.archive ? (x.src < y.src ? -1 : x.src > y.src ? 1 : 0) : x.archive < y.archive ? -1 : 1));
const count = new Map<string, number>();
for (const m of members) count.set(m.archive, (count.get(m.archive) ?? 0) + 1);
console.error(`members: ${members.length}`, Object.fromEntries(count));
console.error('skipped targets:', Object.fromEntries(skipped));
// The common definitions (NDEBUG) once; the include sets once, each member naming its set; one member per line.
const common = Object.entries(members[0].defines).filter(([k, v]) => members.every(m => m.defines[k] === v));
const sets: string[][] = [];
const setKey = new Map<string, number>();
const lines = members.map(m => {
  const key = m.includes.join('\n');
  let inc = setKey.get(key);
  if (inc === undefined) setKey.set(key, (inc = sets.push(m.includes) - 1));
  const defines = Object.fromEntries(Object.entries(m.defines).filter(([k]) => !common.some(([c]) => c === k)));
  const o: Record<string, unknown> = { archive: m.archive, src: m.src, inc };
  if (Object.keys(defines).length) o.defines = defines;
  if (m.flags.length) o.flags = m.flags;
  return '  ' + JSON.stringify(o);
});
const text = [
  '{',
  ` "comment": ${JSON.stringify("wasi-libc wasi-sdk-34's wasm32-wasip1 members as its CMake build evaluates them (compile_commands.json of a clang build), by CTK-018 scripts/02-member-list.ts. Every member is compiled with -fno-trapping-math -mthread-model single -O3 and the sysroot's headers; `inc` names the member's -I directories (relative to the wasi-libc root), in order. Regenerate when the pin changes.")},`,
  ` "defines": ${JSON.stringify(Object.fromEntries(common))},`,
  ` "includeSets": ${JSON.stringify(sets)},`,
  ' "members": [',
  lines.join(',\n'),
  ' ]',
  '}',
  '',
].join('\n');
writeFileSync(out, text);
