// genhdr.ts — MicroPython's generated headers (genhdr/), made in TypeScript for the real-world harness (CTK-024):
// what upstream's py/mkrules.mk makes with its Python scripts and the C preprocessor, here with ctk-c's preprocessor, so
// that building MicroPython with ctk-c runs nothing from the download (realworld.ts: downloaded code is read and
// compiled, never run natively).
//
//   qstrdefs.generated.h  makeqstrdefs.py (pp, split qstr, cat) + makeqstrdata.py: every MP_QSTR_x the sources name
//                         after preprocessing with NO_QSTR, with py/qstrdefs.h's and the port's Q(…) lines, as QDEF0/QDEF1
//                         lines with their hash and length; the static qstrs first, in makeqstrdata.py's order
//   moduledefs.h          makeqstrdefs.py (split module) + makemoduledefs.py: MP_REGISTER_MODULE and friends
//   root_pointers.h       makeqstrdefs.py (split root_pointer) + make_root_pointers.py: MP_REGISTER_ROOT_POINTER
//   mpversion.h           makeversionhdr.py without git: the release's tag, no hash, a fixed date
//
// makeqstrdata.py's tables (the static qstrs, the unsorted pool, the names of escaped characters) are read from the
// script's text as data. The headers are checked against upstream's own (the native build's BUILD/genhdr) by the
// ticket's script; the order of lines may differ where it carries no meaning (module and root-pointer lists are sets).
//
// The headers depend on the program's sources, include directories and defines (the configuration decides which
// qstrs and modules exist): they are made again only when a hash of those inputs changes.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeSource, preprocessOnly } from '../../src/index.ts';
import { hosted } from '../../libc/library.ts';
import { expandSources, pathOf, programs } from '../manifest.ts';
import type { Project } from '../manifest.ts';

/** makeqstrdata.py's tables, from its text */
interface QstrTables {
  statics: string[];
  unsorted: Set<string>;
  names: Map<number, string>;
}

/** a Python string literal in double quotes with simple escapes (JSON's), as makeqstrdata.py writes them */
const pyString = (lit: string): string => JSON.parse(lit) as string;

export function qstrTables(script: string): QstrTables {
  const block = (start: string, end: string): string => {
    const i = script.indexOf(start);
    if (i < 0) throw new Error(`makeqstrdata.py: no ${start}`);
    return script.slice(i + start.length, script.indexOf(end, i + start.length));
  };
  const strings = (text: string): string[] =>
    text.split('\n').map(l => l.replace(/#.*$/, '').trim()).filter(Boolean).map(l => pyString(l.replace(/,$/, '')));
  const names = new Map<number, string>();
  for (const m of block('codepoint2name = {', '}').matchAll(/(\d+):\s*"(\w+)"/g)) names.set(Number(m[1]), m[2]);
  for (const m of script.matchAll(/^codepoint2name\[ord\(("(?:[^"\\]|\\.)*")\)\] = "(\w+)"$/gm)) names.set(pyString(m[1]).codePointAt(0)!, m[2]);
  return { statics: strings(block('static_qstr_list = [', '\n]')), unsorted: new Set(strings(block('unsorted_qstr_list = {', '\n}'))), names };
}

/** makeqstrdata.py's qstr_escape: a qstr as the C identifier's suffix */
export function qstrEscape(q: string, t: QstrTables): string {
  return [...q].map(c => (/^[a-zA-Z0-9_]$/.test(c) ? c : `_${t.names.get(c.codePointAt(0)!) ?? `0x${c.codePointAt(0)!.toString(16).padStart(2, '0')}`}_`)).join('');
}

/** qstr.c's hash (makeqstrdata.py's compute_hash) */
export function qstrHash(bytes: Uint8Array, bytesHash: number): number {
  let h = 5381n;
  for (const b of bytes) h = (h * 33n) ^ BigInt(b);
  const mask = (1n << BigInt(8 * (bytesHash || 2))) - 1n;
  return Number(h & mask) || 1;
}

/** makeqstrdata.py's output for the Q(…) and QCFG(…) lines of `lines` */
export function qstrData(lines: string[], t: QstrTables): string {
  const cfg = new Map<string, string>();
  const qstrs = new Map<string, string>(); // ident → qstr, first seen
  const staticIdents = new Set(t.statics.map(q => qstrEscape(q, t)));
  for (const raw of lines) {
    const line = raw.trim();
    const c = line.match(/^QCFG\((.+), (.+)\)/);
    if (c) {
      const v = c[2].startsWith('(') && c[2].endsWith(')') ? c[2].slice(1, -1) : c[2];
      cfg.set(c[1], v);
      continue;
    }
    const m = line.match(/^Q\((.*)\)$/);
    if (!m) continue;
    let q = m[1];
    if (q === '\\n') q = '\n';
    else if (q === '\\r\\n') q = '\r\n';
    const ident = qstrEscape(q, t);
    if (staticIdents.has(ident) || qstrs.has(ident)) continue;
    qstrs.set(ident, q);
  }
  const bytesLen = Number(cfg.get('BYTES_IN_LEN'));
  const bytesHash = Number(cfg.get('BYTES_IN_HASH'));
  if (!Number.isInteger(bytesLen) || !Number.isInteger(bytesHash)) throw new Error('genhdr: no QCFG lines (BYTES_IN_LEN, BYTES_IN_HASH)');
  const enc = new TextEncoder();
  const data = (q: string): string => {
    const b = enc.encode(q);
    if (b.length >= 2 ** (8 * bytesLen)) throw new Error(`genhdr: qstr too long: ${q}`);
    const printable = [...q].every(c => c.charCodeAt(0) >= 32 && c.charCodeAt(0) <= 126 && c !== '\\' && c !== '"');
    const text = printable ? q : [...b].map(x => `\\x${x.toString(16).padStart(2, '0')}`).join('');
    return `${qstrHash(b, bytesHash)}, ${b.length}, "${text}"`;
  };
  const out = ['// This file was automatically generated by genhdr.ts (makeqstrdata.py\'s algorithm)', '', 'QDEF0(MP_QSTRnull, 0, 0, "")'];
  for (const q of t.statics) out.push(`QDEF0(MP_QSTR_${qstrEscape(q, t)}, ${data(q)})`);
  // sorted by value, as Python sorts str (by code point: for UTF-8, byte order)
  const sorted = [...qstrs].sort((a, b) => Buffer.compare(Buffer.from(a[1]), Buffer.from(b[1])));
  for (const [ident, q] of sorted) out.push(`QDEF${t.unsorted.has(q) ? 0 : 1}(MP_QSTR_${ident}, ${data(q)})`);
  return out.join('\n') + '\n';
}

/** makemoduledefs.py's header for the MP_REGISTER_… registrations found */
export function moduleDefs(found: string[]): string {
  const reg = /\s*(MP_REGISTER_MODULE|MP_REGISTER_EXTENSIBLE_MODULE)\(MP_QSTR_(.*?),\s*(.*?)\);/gs;
  const del = /\s*(?:MP_REGISTER_MODULE_DELEGATION)\((.*?),\s*(.*?)\);/gs;
  const text = found.join('\n');
  const uniq = (xs: string[][]) => [...new Map(xs.map(x => [x.join('\u0000'), x])).values()].sort((a, b) => (a.join('\u0000') < b.join('\u0000') ? -1 : 1));
  const modules = uniq([...text.matchAll(reg)].map(m => [m[1], m[2], m[3]]));
  const delegations = uniq([...text.matchAll(del)].map(m => [m[1], m[2]]));
  const out = ['// Automatically generated by genhdr.ts (makemoduledefs.py\'s algorithm).', ''];
  const defs: string[] = [];
  const ext: string[] = [];
  for (const [macro, name, obj] of modules) {
    if (obj.includes(',')) throw new Error(`genhdr: ${macro}(${name}, ${obj}): one object only`);
    const def = `MODULE_DEF_${name.toUpperCase()}`;
    (macro === 'MP_REGISTER_MODULE' ? defs : ext).push(def);
    out.push(`extern const struct _mp_obj_module_t ${obj};`, `#undef ${def}`, `#define ${def} { MP_ROM_QSTR(MP_QSTR_${name}), MP_ROM_PTR(&${obj}) },`, '');
  }
  if (!defs.length) throw new Error('genhdr: no MP_REGISTER_MODULE found');
  out.push('', '#define MICROPY_REGISTERED_MODULES \\', ...[...new Set(defs)].sort().map(d => `    ${d} \\`), '// MICROPY_REGISTERED_MODULES');
  out.push('', `#define MICROPY_HAVE_REGISTERED_EXTENSIBLE_MODULES  ${new Set(ext).size}`);
  if (ext.length) out.push('', '#define MICROPY_REGISTERED_EXTENSIBLE_MODULES \\', ...[...new Set(ext)].sort().map(d => `    ${d} \\`), '// MICROPY_REGISTERED_EXTENSIBLE_MODULES');
  if (delegations.length) {
    out.push('');
    for (const [, fun] of delegations) out.push(`extern void ${fun}(mp_obj_t self_in, qstr attr, mp_obj_t *dest);`);
    out.push('#define MICROPY_MODULE_DELEGATIONS \\', ...delegations.map(([obj, fun]) => `    { MP_ROM_PTR(&${obj}), ${fun} }, \\`), '// MICROPY_MODULE_DELEGATIONS');
  }
  return out.join('\n') + '\n';
}

/** make_root_pointers.py's header */
export function rootPointers(found: string[]): string {
  const decls = new Set<string>();
  for (const f of found) for (const m of f.matchAll(/MP_REGISTER_ROOT_POINTER\((.*?)\);/g)) decls.add(m[1]);
  return ['// Automatically generated by genhdr.ts (make_root_pointers.py\'s algorithm).', '', ...[...decls].sort().map(d => `${d};`)].join('\n') + '\n';
}

/** the headers for project `p` (its first program's sources, include directories and defines) into p.gen/genhdr;
 * returns what it did */
export function generate(p: Project): string[] {
  const prog = programs(p.m)[0];
  const files = expandSources(p, prog.sources).filter(f => f.endsWith('.c') && !/\/py\/nlr[^/]*\.c$/.test(f)); // SRC_QSTR_IGNORE = py/nlr%
  const include = [...(prog.include ?? []), ...(p.m.include ?? [])].map(i => pathOf(p, i));
  const { resolve, libc } = hosted(include);
  const defines: Record<string, string> = { __STDC_HOSTED__: '1', ...libc.defines, ...(p.m.defines ?? {}), ...(prog.defines ?? {}) };
  const qstrdefs = [pathOf(p, 'py/qstrdefs.h'), pathOf(p, 'ours:port/qstrdefsport.h')];
  const script = readFileSync(pathOf(p, 'py/makeqstrdata.py'), 'utf8');

  const out = join(p.gen, 'genhdr');
  const hash = createHash('sha256');
  hash.update(readFileSync(new URL(import.meta.url)));
  hash.update(JSON.stringify({ include, defines, files }));
  for (const f of [...files, ...qstrdefs]) hash.update(readFileSync(f));
  for (const d of include) for (const h of ['mpconfigport.h', 'mphalport.h']) if (existsSync(join(d, h))) hash.update(readFileSync(join(d, h)));
  const stamp = join(out, 'inputs.sha256');
  const digest = hash.digest('hex');
  if (existsSync(stamp) && readFileSync(stamp, 'utf8') === digest) return [`generated headers up to date: ${out}`];

  const t0 = performance.now();
  // mpversion.h first: the sources include it also when preprocessed for their qstrs (mkrules.mk's QSTR_GLOBAL_REQUIREMENTS)
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'mpversion.h'), `// genhdr.ts (makeversionhdr.py without git)\n#define MICROPY_GIT_TAG "v${p.m.version}"\n#define MICROPY_GIT_HASH "<no hash>"\n#define MICROPY_BUILD_DATE "2026-12-07"\n`);
  const ppDefines = { ...defines, NO_QSTR: '1' };
  const qstrs = new Set<string>();
  const regs: string[] = [];
  for (const f of files) {
    const text = preprocessOnly(decodeSource(readFileSync(f)), f, { resolve, defines: ppDefines });
    for (const m of text.matchAll(/MP_QSTR_[_a-zA-Z0-9]+/g)) qstrs.add(`Q(${m[0].slice(8)})`);
    // the registrations: each on one line, as makeqstrdefs.py finds them (gcc keeps a macro's expansion on its line)
    for (const m of text.matchAll(/(?:MP_REGISTER_MODULE|MP_REGISTER_EXTENSIBLE_MODULE|MP_REGISTER_MODULE_DELEGATION)\(.*?,\s*.*?\);|MP_REGISTER_ROOT_POINTER\(.*?\);/g)) regs.push(m[0]);
  }
  // qstrdefs.h and the port's, with every Q(…) line protected from the preprocessor as a string (mkrules.mk's sed)
  const qtext = [...qstrdefs.map(f => readFileSync(f, 'utf8')), [...qstrs].sort().join('\n')].join('\n');
  const wrapped = qtext.split('\n').map(l => (/^Q\(.*\)/.test(l) ? JSON.stringify(l) : l)).join('\n');
  const pre = preprocessOnly(wrapped, join(p.gen, 'qstrdefs.in.h'), { resolve, defines });
  const qlines = pre.split('\n').map(l => {
    const m = l.trim().match(/^"(Q\(.*\))"$/);
    return m ? (JSON.parse(`"${m[1]}"`) as string) : l;
  });
  mkdirSync(out, { recursive: true });
  const tables = qstrTables(script);
  writeFileSync(join(out, 'qstrdefs.generated.h'), qstrData(qlines, tables));
  writeFileSync(join(out, 'moduledefs.h'), moduleDefs(regs.filter(r => r.startsWith('MP_REGISTER_MODULE') || r.startsWith('MP_REGISTER_EXTENSIBLE'))));
  writeFileSync(join(out, 'root_pointers.h'), rootPointers(regs.filter(r => r.startsWith('MP_REGISTER_ROOT_POINTER'))));
  writeFileSync(stamp, digest);
  return [`generated headers: ${out} (${qstrs.size} qstrs named in ${files.length} files, ${Math.round(performance.now() - t0)} ms)`];
}
