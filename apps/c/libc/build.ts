// libc/build.ts — the C library build: every member of wasi-libc (libc/members.json) compiled by ctk-c.
//
//   node libc/build.ts --check [--only REGEX] [--archive NAME]   compile each member (front end and lowering, every
//                                                                function), report the ones refused, by message

import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { preprocess } from '../src/front/pp.ts';
import { parse } from '../src/front/parse.ts';
import { analyze } from '../src/sema/sema.ts';
import { lower } from '../src/lower/lower.ts';
import { CError } from '../src/diag.ts';
import { tk } from '@go-go-golems/compiler-toolkit';
import { verifyMid } from '@go-go-golems/ctk-mid';
import { sourceDir, thirdParty, WASI_LIBC } from './fetch.ts';
import { EXCLUDED, LONG_DOUBLE_ONLY, memberDefines, memberList, memberResolver, LIBC_BUILD_DIR } from './members.ts';
import type { MemberSpec } from './members.ts';
import { writeSysroot } from './sysroot.ts';
import { unitSymbols } from '../src/link/archive.ts';
import { filesUnder, OVERLAY_DEFINES, OVERLAY_INCLUDE, OVERLAY_SRC, overlayResolver } from './library.ts';
import { INCLUDE_DIR } from '../src/front/resolve.ts';
import { decodeSource } from '../src/front/pp.ts';


/** compile one member through the front end and the lowering; throws CError */
export function compileMember(wasiLibc: string, sysInclude: string, m: MemberSpec) {
  const path = join(wasiLibc, m.src);
  const text = decodeSource(readFileSync(path));
  const resolve = memberResolver(wasiLibc, m, [OVERLAY_INCLUDE, sysInclude]);
  const { tokens, files } = preprocess(text, path, { resolve, defines: memberDefines(m) });
  const unit = analyze(parse(tokens), { hosted: true });
  const program = lower(unit, { allowUndefined: true, everything: true });
  program.ir.apply(tk.seq(tk.std.verifySSA, verifyMid));
  return { unit, program, files };
}

function main(argv: string[]): number {
  const only = argv.includes('--only') ? new RegExp(argv[argv.indexOf('--only') + 1]) : null;
  const arch = argv.includes('--archive') ? argv[argv.indexOf('--archive') + 1] : null;
  const wasiLibc = sourceDir(WASI_LIBC);
  const sys = join(thirdParty(), 'ctk-c-libc-check', 'include');
  rmSync(sys, { recursive: true, force: true });
  mkdirSync(sys, { recursive: true });
  writeSysroot(wasiLibc, sys);
  const byMsg = new Map<string, string[]>();
  let ok = 0,
    n = 0,
    excluded = 0;
  const defs = new Set<string>();
  /**
   * what the archives and start files define, but libsetjmp and libdl, as wasi-libc's run-check-symbols.cmake lists
   * them for expected/wasm32-wasip1/defined-symbols.txt
   */
  const libcDefs = new Set<string>();
  const refs = new Map<string, string[]>();
  const t0 = Date.now();
  // the overlay first (its names are defined for the members' references)
  if (!only && !arch)
    for (const path of filesUnder(OVERLAY_SRC, ['.c'])) {
      const { tokens } = preprocess(decodeSource(readFileSync(path)), path, { resolve: overlayResolver([OVERLAY_INCLUDE, sys, INCLUDE_DIR]), defines: OVERLAY_DEFINES });
      const unit = analyze(parse(tokens), { hosted: true });
      lower(unit, { allowUndefined: true, everything: true }).ir.apply(tk.seq(tk.std.verifySSA, verifyMid));
      for (const [d] of unitSymbols(unit).defs) defs.add(d);
      console.log(`overlay: ${path.slice(OVERLAY_SRC.length + 1)}`);
    }
  for (const m of memberList().members) {
    if (only && !only.test(m.src)) continue;
    if (arch && m.archive !== arch) continue;
    if (EXCLUDED[m.src]) {
      excluded++;
      continue;
    }
    n++;
    try {
      const { unit } = compileMember(wasiLibc, sys, m);
      const s = unitSymbols(unit);
      for (const [d] of s.defs) defs.add(d);
      if (m.archive !== 'setjmp' && m.archive !== 'dl') for (const [d] of s.defs) libcDefs.add(d);
      for (const r of s.refs) {
        if (!refs.has(r)) refs.set(r, []);
        refs.get(r)!.push(m.src);
      }
      ok++;
    } catch (e) {
      const msg = e instanceof CError ? e.message.split('\n')[0] : `INTERNAL: ${(e as Error).message ?? e}`.split('\n')[0];
      const key = msg.replace(/^[^:]+:\d+:\d+: /, '').replace(/'[^']*'/g, "'…'");
      if (!byMsg.has(key)) byMsg.set(key, []);
      byMsg.get(key)!.push(`${m.src}: ${msg}`);
    }
  }
  const groups = [...byMsg].sort((a, b) => b[1].length - a[1].length);
  for (const [k, v] of groups) {
    console.log(`${v.length}\t${k}`);
    for (const x of v.slice(0, 3)) console.log(`\t\t${x}`);
  }
  console.log(`compiled ${ok} of ${n} (${n - ok} refused; ${excluded} excluded, libc/members.ts) in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  // what the members use and none defines: only the linker's symbols and the constructors' caller may be left (the
  // overlay's names, as __ctk_longjmp_lost, are listed when the overlay is not compiled here)
  const linker = new Set(['__heap_base', '__heap_end', '__data_end', '__global_base', '__stack_low', '__stack_high', '__wasm_call_ctors']);
  const undef = [...refs].filter(([r]) => !defs.has(r) && !linker.has(r)).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  for (const [r, by] of undef) console.log(`undefined: ${r} (${by.length} members, e.g. ${by[0]})`);
  console.log(`${undef.length} names used and not defined (besides the linker's)`);
  // design doc §8.1: the defined symbols are the release's list, minus the recorded exclusions (libc/members.ts)
  let symbolsOk = true;
  if (!only && !arch) {
    const listed = readFileSync(join(wasiLibc, 'expected', 'wasm32-wasip1', 'defined-symbols.txt'), 'latin1').split('\n').filter(l => l);
    const expected = listed.filter(s => !LONG_DOUBLE_ONLY.has(s));
    const missing = expected.filter(s => !libcDefs.has(s));
    const extra = [...libcDefs].filter(s => !listed.includes(s)).sort();
    console.log(`defined symbols: ${libcDefs.size}; the release lists ${listed.length}, ${listed.length - expected.length} of them excluded (long double); missing ${missing.length}; extra ${extra.length}`);
    if (missing.length) console.log(`  missing: ${missing.join(' ')}`);
    if (extra.length) console.log(`  extra: ${extra.join(' ')}`);
    symbolsOk = !missing.length && !extra.length;
  }
  return ok === n && !(only || arch ? false : undef.length) && symbolsOk ? 0 : 1;
}

if (process.argv[1] && process.argv[1].endsWith('build.ts')) process.exitCode = main(process.argv.slice(2));
