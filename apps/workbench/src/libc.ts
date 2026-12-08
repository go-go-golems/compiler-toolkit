// libc.ts — ctk-c's C library in a browser: a Library (apps/c's archive.ts) over a LibcPack (build/libc-pack.ts made it
// from apps/c/libc/library.ts's wasiLibc at build time): the archive's index, and each member's source, macros and
// include search over the pack's files. A member's front end is made the first time a program needs it and kept for
// the life of the worker, as library.ts keeps them for the life of a process. Node-free.

import { analyze, parse, preprocess } from '@go-go-golems/ctk-c';
import type { IncludeResolver, Library, MemberIndex } from '@go-go-golems/ctk-c';
import { searchFiles } from './vfs.ts';
import type { FileMap } from './vfs.ts';

/** how one member is compiled */
export interface PackedMember {
  /** its source's virtual path */
  path: string;
  /** the include search after the including file's directory: its -I directories, then the system ones */
  search: string[];
  /** the system directories, which `angled` names are searched in alone (libc/members.ts's ARCH_VARIANT) */
  system: string[];
  angled: string[];
  defines: Record<string, string>;
}

export interface LibcPack {
  /** ctk-workbench-libc-<format>-<the library's cache directory>: changes with ctk-c's sources */
  name: string;
  /** every file, by virtual path */
  files: Record<string, string>;
  /** a program's system include directories (the overlay's headers, the sysroot's), before `freestanding` */
  system: string[];
  /** ctk-c's freestanding headers */
  freestanding: string;
  members: PackedMember[];
  index: MemberIndex[];
  start: number[];
  defines: Record<string, string>;
  wasiMain: boolean;
}

/** a packed member's include resolver */
export function packedResolver(files: FileMap, pm: PackedMember): IncludeResolver {
  const angled = new Set(pm.angled);
  return (name, isAngled, from, next) => (angled.has(name) ? searchFiles(files, name, true, from, next, pm.system) : searchFiles(files, name, isAngled, from, next, pm.search));
}

export interface BrowserLibc extends Library {
  /** the pack's files (programs' system headers among them) */
  files: Map<string, string>;
  /** a program's system include directories, in order (with the freestanding headers last) */
  include: string[];
  /** members whose front end has been made */
  loaded(): number;
}

export function browserLibc(pack: LibcPack): BrowserLibc {
  const files = new Map<string, string>(Object.entries(pack.files));
  const fronts = new Map<number, ReturnType<Library['member']>>();
  return {
    index: pack.index,
    start: pack.start,
    defines: pack.defines,
    wasiMain: pack.wasiMain,
    files,
    include: [...pack.system, pack.freestanding],
    loaded: () => fronts.size,
    member(i: number) {
      let fe = fronts.get(i);
      if (!fe) {
        const pm = pack.members[i];
        const text = files.get(pm.path);
        if (text === undefined) throw new Error(`libc: member ${pm.path} is not in the pack`);
        const { tokens, files: read } = preprocess(text, pm.path, { resolve: packedResolver(files, pm), defines: pm.defines });
        fe = { unit: analyze(parse(tokens), { hosted: true }), files: read };
        fronts.set(i, fe);
      }
      return fe;
    },
  };
}
