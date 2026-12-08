// libc/sysroot.ts — the C library's headers, laid out as wasi-libc's CMake build lays out its sysroot's
// include/wasm32-wasip1 for wasm32-wasip1 (libc-top-half/CMakeLists.txt, libc-bottom-half/CMakeLists.txt,
// fts/CMakeLists.txt), written by us from the pinned extraction:
//
//   - musl's public headers (musl/include/**.h), and its bits (arch/generic/bits/*.h, arch/wasm32/bits/*.h), minus
//     the headers the build removes (the compiler's stdarg.h and stddef.h, what WASI does not support; netdb.h on p1);
//   - bits/alltypes.h, generated from arch/wasm32/bits/alltypes.h.in and include/alltypes.h.in by the rules of
//     musl/tools/mkalltypes.sed (TYPEDEF, STRUCT, UNION lines), done here rather than by running the archive's sed
//     script;
//   - the bottom half's public headers (headers/public/**.h, without the wasip2/wasip3 generated ones), and
//     wasi/version.h configured from version.h.in (`__wasip1__` defined, nothing else);
//   - fts.h.
//
// One deliberate difference, ctk-c's arch variant (decision 1 of the design doc): `long double` is `double` in ctk-c,
// so bits/float.h is musl's arch/arm/bits/float.h (LDBL_MANT_DIG 53, LDBL_MAX_EXP 1024, …, musl's own header for an
// ABI where long double is double), not arch/wasm32's binary128 one. The text comes from the same pinned tree.

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

/** headers libc-top-half/CMakeLists.txt removes from its globs (and netdb.h, removed for every p1 target) */
const TOP_REMOVED = new Set(
  `musl/include/stdarg.h musl/include/stddef.h musl/arch/generic/bits/errno.h musl/arch/generic/bits/dirent.h
  musl/arch/generic/bits/fcntl.h musl/arch/generic/bits/ioctl.h musl/arch/generic/bits/ipc.h musl/arch/generic/bits/kd.h
  musl/arch/generic/bits/limits.h musl/arch/generic/bits/link.h musl/arch/generic/bits/msg.h
  musl/arch/generic/bits/ptrace.h musl/arch/generic/bits/sem.h musl/arch/generic/bits/shm.h
  musl/arch/generic/bits/soundcard.h musl/arch/generic/bits/statfs.h musl/arch/generic/bits/termios.h
  musl/arch/generic/bits/vt.h musl/include/aio.h musl/include/elf.h musl/include/grp.h musl/include/lastlog.h
  musl/include/libintl.h musl/include/link.h musl/include/mntent.h musl/include/net/ethernet.h musl/include/net/if.h
  musl/include/net/if_arp.h musl/include/net/route.h musl/include/netinet/ether.h musl/include/netinet/if_ether.h
  musl/include/paths.h musl/include/pty.h musl/include/pwd.h musl/include/resolv.h musl/include/scsi/scsi.h
  musl/include/scsi/scsi_ioctl.h musl/include/scsi/sg.h musl/include/shadow.h musl/include/spawn.h
  musl/include/sys/acct.h musl/include/sys/auxv.h musl/include/sys/cachectl.h musl/include/sys/epoll.h
  musl/include/sys/fanotify.h musl/include/sys/fsuid.h musl/include/sys/inotify.h musl/include/sys/io.h
  musl/include/sys/ipc.h musl/include/sys/kd.h musl/include/sys/klog.h musl/include/sys/membarrier.h
  musl/include/sys/mount.h musl/include/sys/msg.h musl/include/sys/mtio.h musl/include/sys/personality.h
  musl/include/sys/prctl.h musl/include/sys/procfs.h musl/include/sys/ptrace.h musl/include/sys/quota.h
  musl/include/sys/reboot.h musl/include/sys/sem.h musl/include/sys/sendfile.h musl/include/sys/shm.h
  musl/include/sys/signalfd.h musl/include/sys/soundcard.h musl/include/sys/statfs.h musl/include/sys/swap.h
  musl/include/sys/syslog.h musl/include/sys/sysmacros.h musl/include/sys/termios.h musl/include/sys/timerfd.h
  musl/include/sys/ucontext.h musl/include/sys/user.h musl/include/sys/vfs.h musl/include/sys/vt.h
  musl/include/sys/wait.h musl/include/sys/xattr.h musl/include/syslog.h musl/include/termios.h
  musl/include/ucontext.h musl/include/ulimit.h musl/include/utmp.h musl/include/utmpx.h musl/include/wait.h
  musl/include/wordexp.h musl/include/netdb.h`.split(/\s+/),
);

/** every *.h under dir (recursively), relative to base */
function headersUnder(base: string, dir: string, recursive: boolean): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const f of readdirSync(d).sort()) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) {
        if (recursive) walk(p);
      } else if (f.endsWith('.h')) out.push(relative(base, p));
    }
  };
  walk(join(base, dir));
  return out;
}

/** musl/tools/mkalltypes.sed's three rules, on one line of an alltypes.h.in */
function mkalltypes(line: string): string {
  let m = /^TYPEDEF (.*) ([^ ]*);$/.exec(line);
  if (m) return `#if defined(__NEED_${m[2]}) && !defined(__DEFINED_${m[2]})\ntypedef ${m[1]} ${m[2]};\n#define __DEFINED_${m[2]}\n#endif\n`;
  m = /^STRUCT * ([^ ]*) (.*);$/.exec(line);
  if (m) return `#if defined(__NEED_struct_${m[1]}) && !defined(__DEFINED_struct_${m[1]})\nstruct ${m[1]} ${m[2]};\n#define __DEFINED_struct_${m[1]}\n#endif\n`;
  m = /^UNION * ([^ ]*) (.*);$/.exec(line);
  if (m) return `#if defined(__NEED_union_${m[1]}) && !defined(__DEFINED_union_${m[1]})\nunion ${m[1]} ${m[2]};\n#define __DEFINED_union_${m[1]}\n#endif\n`;
  return line;
}

/** CMake's configure_file for version.h.in: `#cmakedefine V` and `#cmakedefine V @V@`, with only `__wasip1__` set */
function configureVersion(text: string): string {
  const set = new Set(['__wasip1__']);
  return text.replace(/^#cmakedefine (\w+)(.*)$/gm, (_l, v: string) => (set.has(v) ? `#define ${v}` : `/* #undef ${v} */`));
}

/** the headers as a map from their path in the include directory to their text; `used`, when given, collects the
 * files of the release that were read (libc/pack.ts ships them) */
export function sysrootHeaders(wasiLibc: string, used?: Set<string>): Map<string, string> {
  const out = new Map<string, string>();
  const top = join(wasiLibc, 'libc-top-half');
  const read = (p: string) => {
    used?.add(p);
    return readFileSync(p, 'latin1');
  };
  for (const [dir, recursive, strip] of [
    ['musl/include', true, 'musl/include/'],
    ['musl/arch/generic/bits', true, 'musl/arch/generic/'],
    ['musl/arch/wasm32/bits', true, 'musl/arch/wasm32/'],
  ] as const)
    for (const h of headersUnder(top, dir, recursive)) if (!TOP_REMOVED.has(h)) out.set(h.slice(strip.length), read(join(top, h)));
  // ctk-c's arch variant: long double is double
  out.set('bits/float.h', read(join(top, 'musl/arch/arm/bits/float.h')));
  const lines = (p: string) => read(join(top, p)).split('\n');
  // sed processes each input file's lines in turn (a file that ends with a newline gives no empty last line); a
  // replacement ends with a newline of its own, so an empty line follows it
  const joined: string[] = [];
  for (const p of ['musl/arch/wasm32/bits/alltypes.h.in', 'musl/include/alltypes.h.in']) {
    const ls = lines(p);
    if (ls[ls.length - 1] === '') ls.pop();
    for (const l of ls) joined.push(mkalltypes(l));
  }
  out.set('bits/alltypes.h', joined.join('\n') + '\n');
  const bottom = join(wasiLibc, 'libc-bottom-half');
  for (const h of headersUnder(bottom, 'headers/public', true)) {
    if (h === 'headers/public/wasi/__generated_wasip2.h' || h === 'headers/public/wasi/__generated_wasip3.h') continue;
    out.set(h.slice('headers/public/'.length), read(join(bottom, h)));
  }
  out.set('wasi/version.h', configureVersion(read(join(bottom, 'headers/public/wasi/version.h.in'))));
  out.set('fts.h', read(join(wasiLibc, 'fts/musl-fts/fts.h')));
  return out;
}

/** write the headers into dir (which must not exist yet, or be empty) */
export function writeSysroot(wasiLibc: string, dir: string): number {
  const hs = sysrootHeaders(wasiLibc);
  for (const [p, text] of hs) {
    const to = join(dir, p);
    if (!existsSync(dirname(to))) mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, text, 'latin1');
  }
  return hs.size;
}
