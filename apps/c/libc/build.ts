// libc/build.ts — the C library build: every member of wasi-libc (libc/members.json) compiled by ctk-c.
//
//   node libc/build.ts --check [--only REGEX] [--archive NAME]   compile each member (front end and lowering, every
//                                                                function), report the ones refused, by message

import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { preprocess } from '../src/pp.ts';
import { parse } from '../src/parse.ts';
import { analyze } from '../src/sema.ts';
import { lower } from '../src/lower.ts';
import { CError } from '../src/diag.ts';
import { tk } from '@go-go-golems/compiler-toolkit';
import { verifyMid } from '@go-go-golems/ctk-mid';
import { sourceDir, thirdParty, WASI_LIBC } from './fetch.ts';
import { EXCLUDED, memberDefines, memberList, memberResolver, LIBC_BUILD_DIR } from './members.ts';
import type { MemberSpec } from './members.ts';
import { writeSysroot } from './sysroot.ts';
import { decodeSource } from '../src/pp.ts';

export const OVERLAY_INCLUDE = join(LIBC_BUILD_DIR, 'overlay', 'include');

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
  const t0 = Date.now();
  for (const m of memberList().members) {
    if (only && !only.test(m.src)) continue;
    if (arch && m.archive !== arch) continue;
    if (EXCLUDED[m.src]) {
      excluded++;
      continue;
    }
    n++;
    try {
      compileMember(wasiLibc, sys, m);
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
  return ok === n ? 0 : 1;
}

if (process.argv[1] && process.argv[1].endsWith('build.ts')) process.exitCode = main(process.argv.slice(2));
