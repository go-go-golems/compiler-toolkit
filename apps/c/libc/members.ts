// libc/members.ts — the C library's members (libc/members.json: wasi-libc's wasip1 objects as its CMake build
// evaluates them) and how ctk-c compiles one: its source from the pinned extraction, its definitions, its include path
// (the member's -I directories, then ctk-c's overlay, the sysroot's headers, ctk-c's freestanding headers).

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeSource } from '../src/pp.ts';
import type { IncludeResolver } from '../src/pp.ts';
import { INCLUDE_DIR } from '../src/resolve.ts';

export const LIBC_BUILD_DIR = dirname(fileURLToPath(import.meta.url));

/** one member, as libc/members.json lists it */
export interface MemberSpec {
  /** the archive it belongs to: c (libc.a), crt1-command, c-printscan-long-double, wasi-emulated-signal, … */
  archive: string;
  /** the source, relative to the wasi-libc root */
  src: string;
  /** the index of its -I directories in includeSets */
  inc: number;
  defines?: Record<string, string>;
  flags?: string[];
}

export interface MemberList {
  defines: Record<string, string>;
  includeSets: string[][];
  members: MemberSpec[];
}

/**
 * the members ctk-c does not build, each with its reason (design doc §8.1: the defined-symbols oracle is
 * expected/wasm32-wasip1/defined-symbols.txt minus what these would define)
 */
export const EXCLUDED: Record<string, string> = {
  'libc-bottom-half/sources/__cabi_realloc_wrapper.S':
    'an empty file (0 bytes in wasi-sdk-34; clang\'s object of it defines no symbols)',
  'libc-top-half/musl/src/setjmp/wasm32/rt.c':
    "libsetjmp.a, the runtime of LLVM's Wasm setjmp/longjmp lowering, which throws Wasm exceptions " +
    '(__builtin_wasm_throw); ctk-c lowers setjmp and longjmp itself, its runtime is in the overlay',
};

let list: MemberList | null = null;
export function memberList(): MemberList {
  if (!list) list = JSON.parse(readFileSync(join(LIBC_BUILD_DIR, 'members.json'), 'utf8')) as MemberList;
  return list;
}

/** the definitions a member is compiled with: the common ones, its own, and those of a hosted WASI program */
export function memberDefines(m: MemberSpec): Record<string, string> {
  return { __STDC_HOSTED__: '1', __wasi__: '1', ...memberList().defines, ...m.defines };
}

/**
 * a resolver for a member: `"x.h"` next to the including file first, then the member's -I directories, then the
 * system directories (`<x.h>` starts there): ctk-c's overlay, the sysroot, ctk-c's freestanding headers
 */
export function memberResolver(wasiLibc: string, m: MemberSpec, system: string[]): IncludeResolver {
  const dirs = memberList().includeSets[m.inc].map(d => join(wasiLibc, d));
  const sys = [...system, INCLUDE_DIR];
  return (name, angled, from) => {
    const cands = [...(angled ? [] : [dirname(from)]), ...dirs, ...sys];
    for (const d of cands) {
      const p = join(d, name);
      if (existsSync(p)) return { path: p, text: decodeSource(readFileSync(p)) };
    }
    return null;
  };
}
