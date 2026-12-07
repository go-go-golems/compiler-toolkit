// build/libc-pack.ts — ctk-c's C library (wasi-libc with ctk-c's overlay, apps/c/libc/library.ts) as data a browser can
// compile against: every file the library's members read, every header a program may include, the archive's index,
// and how each member is compiled (its macros and its include search), under virtual paths:
//
//   /wasi-libc/…              the pinned wasi-libc's files that the members read (libc/fetch.ts's libcSourceDir)
//   /ctk-c/libc/overlay/…     ctk-c's overlay (setjmp, the overflow helper, Annex G), sources and headers
//   /ctk-c/sysroot/include/…  the sysroot's headers as libc/sysroot.ts lays them out
//   /ctk-c/include/…          ctk-c's freestanding headers
//
// The page's library (src/libc.ts) preprocesses a member as library.ts does, with these paths. The pack checks itself
// while it is made: each member's preprocessing over the virtual files reads the same files, in the same order, as
// over the disk. It is cached in $CTK_THIRD_PARTY under the library's own key (a hash of ctk-c's sources).

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { decodeSource, preprocess } from '@go-go-golems/ctk-c';
import type { IncludeResolver, MemberIndex } from '@go-go-golems/ctk-c';
import { filesUnder, libraryMembers, OVERLAY_DEFINES, OVERLAY_DIR, OVERLAY_INCLUDE, overlayResolver, wasiLibc } from '@go-go-golems/ctk-c/libc';
import { ARCH_VARIANT, memberDefines, memberList, memberResolver } from '@go-go-golems/ctk-c/libc/members';
import { libcSourceDir, thirdParty } from '@go-go-golems/ctk-c/libc/fetch';
import { INCLUDE_DIR } from '@go-go-golems/ctk-c/resolve';
import { packedResolver } from '../src/libc.ts';
import type { LibcPack, PackedMember } from '../src/libc.ts';

const V_WASI = '/wasi-libc';
const V_OVERLAY = '/ctk-c/libc/overlay';
const V_SYSROOT = '/ctk-c/sysroot/include';
const V_INCLUDE = '/ctk-c/include';
/** bump when the pack's layout changes */
const FORMAT = 1;

export function buildLibcPack(log: (s: string) => void = () => {}): LibcPack {
  const lib = wasiLibc();
  const name = `ctk-workbench-libc-${FORMAT}-${lib.dir.split('/').pop()}`;
  const cache = join(thirdParty(), `${name}.json`);
  if (existsSync(cache)) return JSON.parse(readFileSync(cache, 'utf8')) as LibcPack;
  const t0 = performance.now();
  const root = libcSourceDir();
  const [overlayInclude, sysInclude] = lib.include;
  if (overlayInclude !== OVERLAY_INCLUDE) throw new Error(`libc-pack: the library's include path starts with ${overlayInclude}, not the overlay's`);
  const roots: [string, string][] = [
    [root, V_WASI],
    [OVERLAY_DIR, V_OVERLAY],
    [sysInclude, V_SYSROOT],
    [INCLUDE_DIR, V_INCLUDE],
  ];
  const virt = (p: string): string => {
    for (const [real, v] of roots) if (p === real || p.startsWith(real + '/')) return v + p.slice(real.length);
    throw new Error(`libc-pack: ${p} is outside the library's directories`);
  };
  const files: Record<string, string> = {};
  // every header a program may include
  for (const dir of [OVERLAY_INCLUDE, sysInclude, INCLUDE_DIR]) for (const f of filesUnder(dir, ['.h'])) files[virt(f)] = decodeSource(readFileSync(f));
  const system = [OVERLAY_INCLUDE, sysInclude].map(virt);
  const vsys = [...system, V_INCLUDE];
  const { members } = libraryMembers(root);
  const packed: PackedMember[] = [];
  const fileMap = new Map<string, string>();
  const reads: string[][] = [];
  for (const m of members) {
    const text = decodeSource(readFileSync(m.path));
    let resolve: IncludeResolver;
    let pm: PackedMember;
    if (m.spec) {
      resolve = memberResolver(root, m.spec, lib.include);
      const dirs = memberList().includeSets[m.spec.inc].map(d => virt(join(root, d)));
      pm = { path: virt(m.path), search: [...dirs, ...vsys], system: vsys, angled: [...ARCH_VARIANT], defines: memberDefines(m.spec) };
    } else {
      resolve = overlayResolver([...lib.include, INCLUDE_DIR]);
      pm = { path: virt(m.path), search: vsys, system: [], angled: [], defines: OVERLAY_DEFINES };
    }
    const read = preprocess(text, m.path, { resolve, defines: pm.defines }).files;
    for (const [p, t] of read) {
      files[virt(p)] = t;
      fileMap.set(virt(p), t);
    }
    reads.push([...read.keys()].map(virt));
    packed.push(pm);
  }
  // the check: the virtual search reads what the disk's read
  for (const [k, v] of Object.entries(files)) fileMap.set(k, v);
  packed.forEach((pm, i) => {
    const got = [...preprocess(fileMap.get(pm.path)!, pm.path, { resolve: packedResolver(fileMap, pm), defines: pm.defines }).files.keys()];
    if (got.join('\n') !== reads[i].join('\n')) throw new Error(`libc-pack: member ${pm.path} reads ${got.length} files virtually, ${reads[i].length} on disk:\n${got.join(' ')}\n${reads[i].join(' ')}`);
  });
  const pack: LibcPack = {
    name,
    files,
    system,
    freestanding: V_INCLUDE,
    members: packed,
    index: lib.index as MemberIndex[],
    start: lib.start,
    defines: lib.defines,
    wasiMain: lib.wasiMain,
  };
  log(`libc-pack: ${packed.length} members, ${Object.keys(files).length} files, ${Math.round(performance.now() - t0)} ms (${relative(process.cwd(), cache)})`);
  mkdirSync(thirdParty(), { recursive: true });
  const tmp = `${cache}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(pack));
  renameSync(tmp, cache);
  return pack;
}
