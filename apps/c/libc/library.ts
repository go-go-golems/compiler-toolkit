// libc/library.ts — wasi-libc as ctk-c's C library: a Library (src/link/archive.ts) over
//   - ctk-c's overlay (libc/overlay/src: setjmp and longjmp, the overflow helper, Annex G's complex products and
//     quotients), first, so that it wins over any member of the same name;
//   - the members of the archives a program links by default, in order: `c-printscan-long-double` (musl's printf and
//     scanf family with long double, which costs nothing where long double is double, decision 1) before `c`
//     (libc.a); then wasi-libc's four emulation libraries (signal, process clocks, getpid, mman), with their
//     `_WASI_EMULATED_*` macros defined for the program, as if every program were built with wasi-sdk's
//     `-D_WASI_EMULATED_SIGNAL … -lwasi-emulated-signal …` (ctk-c's old library had signal, getpid and clock, and
//     programs such as Lua's lua.c use them; libc.a references none of their names, so a program that does not use
//     them links the same members); `dl` and `crt1-reactor` are not linked;
//   - `crt1-command` as the start file of every program with main;
// with the sysroot's headers (libc/sysroot.ts) after the overlay's (libc/overlay/include) on the system include path.
//
// The archive's index (src/link/archive.ts: what each member defines and uses) takes the front end of every member, some
// seconds; it is kept on disk, in a directory ctk-c-libc-<key>/ beside the headers, where <key> is a hash of all it
// depends on (by their paths relative to the package, so the key does not depend on where ctk-c is): the pinned
// release's name, the member list, the overlay, and ctk-c's front end (src/, include/, libc/*.ts). The directory is
// the shipped one (libc/dist, the npm package's, made by libc/pack.ts) when its key is this one, else
// $CTK_THIRD_PARTY's, built there on first use. The members' sources come from libc/fetch.ts's libcSourceDir. A
// member's front end, when a program needs it, is kept for the life of the process.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { preprocess, decodeSource } from '../src/front/pp.ts';
import type { IncludeResolver } from '../src/front/pp.ts';
import { parse } from '../src/front/parse.ts';
import { analyze } from '../src/sema/sema.ts';
import { unitSymbols } from '../src/link/archive.ts';
import type { Library, MemberIndex } from '../src/link/archive.ts';
import type { TUnit } from '../src/sema/tast.ts';
import { fileResolver, INCLUDE_DIR, searchDirs } from '../src/front/resolve.ts';
import { libcSourceDir, SHIPPED, thirdParty, WASI_LIBC } from './fetch.ts';
import { EXCLUDED, LIBC_BUILD_DIR, memberDefines, memberList, memberResolver } from './members.ts';
import type { MemberSpec } from './members.ts';
import { writeSysroot } from './sysroot.ts';

export const OVERLAY_DIR = join(LIBC_BUILD_DIR, 'overlay');
export const OVERLAY_INCLUDE = join(OVERLAY_DIR, 'include');
export const OVERLAY_SRC = join(OVERLAY_DIR, 'src');
/** the macros the overlay's sources are compiled with */
export const OVERLAY_DEFINES = { __STDC_HOSTED__: '1', __wasi__: '1' };
const APP = dirname(LIBC_BUILD_DIR);

/** the archives a program links by default, in the order their members are searched */
export const ARCHIVES = ['c-printscan-long-double', 'c', 'wasi-emulated-signal', 'wasi-emulated-process-clocks', 'wasi-emulated-getpid', 'wasi-emulated-mman'];
/** what a program's units are compiled with: the target's macro, and the emulation libraries' */
export const PROGRAM_DEFINES = {
  __wasi__: '1',
  _WASI_EMULATED_SIGNAL: '1',
  _WASI_EMULATED_PROCESS_CLOCKS: '1',
  _WASI_EMULATED_GETPID: '1',
  _WASI_EMULATED_MMAN: '1',
};
export const START = 'crt1-command';
/** what the index file's format is; a change makes every cached index stale */
const INDEX_FORMAT = 1;

/** a member: one of the overlay's sources, or one of wasi-libc's (its spec from libc/members.json) */
export interface Member {
  /** the source's path (absolute) */
  path: string;
  spec: MemberSpec | null;
}

export interface WasiLibc extends Library {
  /** the system include directories a program's units search, before ctk-c's freestanding headers */
  include: string[];
  /** the cache directory (headers and index) */
  dir: string;
}

/** every file under dir with one of the extensions, sorted, recursively */
export function filesUnder(dir: string, exts: string[]): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true })
    .map(String)
    .filter(f => exts.some(e => f.endsWith(e)))
    .sort()
    .map(f => join(dir, f));
}

/** a member's name in the index: its source relative to wasi-libc's root, or overlay/… */
const memberName = (m: Member) => (m.spec ? m.spec.src : `overlay/${relative(OVERLAY_SRC, m.path)}`);

/** the hash of everything the headers and the index depend on, by paths relative to the package */
function cacheKey(members: Member[]): string {
  const h = createHash('sha256');
  h.update(`${WASI_LIBC.name}\0${INDEX_FORMAT}\0${ARCHIVES.join(',')}\0${START}\0`);
  h.update(members.map(memberName).join('\n'));
  const deps = [
    join(LIBC_BUILD_DIR, 'members.json'),
    ...filesUnder(OVERLAY_DIR, ['.c', '.h']),
    ...filesUnder(join(APP, 'src'), ['.ts']),
    ...filesUnder(join(APP, 'include'), ['.h']),
    ...filesUnder(LIBC_BUILD_DIR, ['.ts']).filter(f => dirname(f) === LIBC_BUILD_DIR),
  ];
  for (const f of deps) h.update(`\0${relative(APP, f)}\0`).update(readFileSync(f));
  return h.digest('hex').slice(0, 20);
}

/** a resolver for one of the overlay's sources: next to it, then the system directories */
export function overlayResolver(system: string[]): IncludeResolver {
  return (name, angled, from, next) => searchDirs(name, angled, from, next, system);
}

interface FrontEnd {
  unit: TUnit;
  files: Map<string, string>;
}

let instance: WasiLibc | null = null;

/** the library's members in search order, the overlay's first, with wasi-libc's under `root`; `start`: crt1-command's */
export function libraryMembers(root: string): { members: Member[]; start: number[] } {
  const members: Member[] = filesUnder(OVERLAY_SRC, ['.c']).map(path => ({ path, spec: null }));
  const all = memberList().members.filter(m => !EXCLUDED[m.src]);
  for (const a of ARCHIVES) for (const m of all) if (m.archive === a) members.push({ path: join(root, m.src), spec: m });
  const start: number[] = [];
  for (const m of all)
    if (m.archive === START) {
      start.push(members.length);
      members.push({ path: join(root, m.src), spec: m });
    }
  return { members, start };
}

/** the library (built, or read from the cache, on first use in the process) */
export function wasiLibc(): WasiLibc {
  if (instance) return instance;
  const root = libcSourceDir();
  const { members, start } = libraryMembers(root);
  const name = `ctk-c-libc-${cacheKey(members)}`;
  const dir = existsSync(join(SHIPPED, name, 'index.json')) ? join(SHIPPED, name) : join(thirdParty(), name);
  const sysInclude = join(dir, 'include');
  const system = [OVERLAY_INCLUDE, sysInclude];
  const frontEnds = new Map<number, FrontEnd>();
  const frontEnd = (i: number): FrontEnd => {
    let fe = frontEnds.get(i);
    if (!fe) {
      const m = members[i];
      const text = decodeSource(readFileSync(m.path));
      const { tokens, files } = m.spec
        ? preprocess(text, m.path, { resolve: memberResolver(root, m.spec, system), defines: memberDefines(m.spec) })
        : preprocess(text, m.path, { resolve: overlayResolver([...system, INCLUDE_DIR]), defines: OVERLAY_DEFINES });
      fe = { unit: analyze(parse(tokens), { hosted: true }), files };
      frontEnds.set(i, fe);
    }
    return fe;
  };
  const indexFile = join(dir, 'index.json');
  if (!existsSync(indexFile)) {
    // build into a fresh directory and rename it into place (another process may be doing the same)
    const tmp = `${dir}.tmp-${process.pid}`;
    rmSync(tmp, { recursive: true, force: true });
    try {
      mkdirSync(join(tmp, 'include'), { recursive: true });
      writeSysroot(root, join(tmp, 'include'));
      if (!existsSync(sysInclude)) {
        // the members' front ends read the headers from their final place: build the index against tmp's copy
        system[1] = join(tmp, 'include');
      }
      const index: MemberIndex[] = members.map((m, i) => {
        const s = unitSymbols(frontEnd(i).unit);
        frontEnds.delete(i); // the index alone is kept: holding every member's analysis costs too much memory
        return { name: memberName(m), ...s };
      });
      writeFileSync(join(tmp, 'index.json'), JSON.stringify({ format: INDEX_FORMAT, members: index }));
      try {
        renameSync(tmp, dir);
      } catch (e) {
        if (!existsSync(indexFile)) throw e;
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true });
      system[1] = sysInclude;
    }
  }
  const index = (JSON.parse(readFileSync(indexFile, 'utf8')) as { members: MemberIndex[] }).members;
  if (index.length !== members.length) throw new Error(`${indexFile}: ${index.length} members, expected ${members.length}`);
  instance = {
    index,
    member: frontEnd,
    start,
    defines: PROGRAM_DEFINES,
    wasiMain: true,
    include: system,
    dir,
  };
  return instance;
}

/**
 * a hosted program's options for compileProgram: #include from `dirs`, then wasi-libc's headers (the overlay's first),
 * then ctk-c's freestanding ones; and the library. What `ctk-c` does without -nostdlib.
 */
export function hosted(dirs: string[] = []): { resolve: IncludeResolver; libc: WasiLibc } {
  const lib = wasiLibc();
  return { resolve: fileResolver(dirs, { system: lib.include }), libc: lib };
}
