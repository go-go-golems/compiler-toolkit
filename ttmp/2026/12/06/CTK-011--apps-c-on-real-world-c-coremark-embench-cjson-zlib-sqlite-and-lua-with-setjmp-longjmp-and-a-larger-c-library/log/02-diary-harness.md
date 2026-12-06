---
Title: 'Diary: harness, projects and the WASI file system'
Ticket: CTK-011
Status: active
Topics:
    - compiler
    - c
    - webassembly
    - rv32
    - esp32-p4
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Phase P1 of CTK-011: the real-world harness (apps/c/realworld), scripts/01-reproduce.sh, the WASI file system in the three hosts and the C library, and rungs 1-4 (CoreMark, Embench-IoT, cJSON, zlib)."
LastUpdated: 2026-12-06T10:57:02.246560325-05:00
WhatFor: "What the harness agent was asked, did, found and committed, in order, with the exact failures."
WhenToUse: "To resume P1, to review its commits, or to rerun its campaign."
---

# Diary: harness, projects and the WASI file system

The diary of the agent "realworld" (phase P1 of CTK-011), on branch `ctk-011/harness` in the worktree
`compiler-toolkit-wt/rw-harness`. Entries are in chronological order.

## Step 1: The brief, the starting point, and what P1 has to build

I was given phase P1 of CTK-011 by the coordinator: a reproducible harness that takes ctk-c from compiler test suites to
real C projects, a file system for the WASI hosts, and the first four rungs of the ladder (CoreMark, Embench-IoT,
cJSON, zlib), with the library functions and compiler fixes they need. This step is the reading: the plan, the
CTK-008 scripts the harness grows from, and the code the file system goes into. No code changed.

### Prompt Context
**User prompt (verbatim):** the user's requests, as the coordinator quoted them in the brief:
- "Ok, now I want to test it on real world stuff with like, multiple C files and stuff. How would you approach that?"
- "ok, create a new docmgr ticket for all that and work your way up to lua.  Keep a detailed diary as you work (see skill). Expand the libc as needed. Add setjmp/longjmp and all the other features needed."
- "make a script though so the whole thing can be reproduced including downloading thirdparty"

**Assistant interpretation:** Build `apps/c/realworld/` (manifest per project, fetch with sha256 checks, ctk-c build
and clang wasm32 reference build, runs on interp/native/wazero/rv32emu, a Markdown report), `scripts/01-reproduce.sh`
in the ticket, a confined file system in `src/wasi.ts`, `native/wasi-host.c` and wazero, stdio and POSIX file calls in
the C library on top of it, then make CoreMark, Embench-IoT, cJSON and zlib pass on all four engines against their own
checks and the reference build. Sort, reduce (cvise), fix and keep every failure.

**Inferred user intent:** Find out whether ctk-c compiles real multi-file C projects correctly, and make the answer
checkable by anyone who runs one script, including the downloads, without trusting the downloaded code.

**Commit (code):** N/A (reading)

### What I did
- `git status` in the worktree: `ctk-011/harness` at e7dbc62, clean. `npm ci`: "added 11 packages … found 0 vulnerabilities".
- Read the plan (`design-doc/01-plan-…`), `tasks.md`, the coordinator's diary, both `AGENTS.md` files, `apps/c/README.md`,
  `src/wasi.ts`, `src/native.ts`, `src/wazero.ts`, `src/rv32emu.ts`, `src/index.ts`, `src/cli.ts`, `src/resolve.ts`,
  `native/wasi-host.c`, `tools/wazero-run/main.go`, `libc/src/stdio.c`, `libc/src/__libc.h`, `libc/src/crt1.c`,
  `libc/include/{stdio,errno,time,stdlib}.h`, and CTK-008's `scripts/11-corpus.ts`, `12-c-testsuite.ts`, `14-libc-clang.ts`,
  `03-bench-checksums.ts`, `10-libc-expected.ts`, `test/libc.test.ts`, `test/libc-format.ts`, `test/native.test.ts`.
- Checked the tools: clang 18.1.3, gcc, cvise (`/usr/bin/cvise`), go (`/usr/local/go/bin/go`), curl, tar, unzip,
  sha256sum; rust-lld under `~/.rustup/toolchains/*/lib/rustlib/x86_64-unknown-linux-gnu/bin/` (found by apps/wasm's
  `findRustLld`); wazero v1.9.0 in the Go module cache. `$CTK_THIRD_PARTY`'s default, `compiler-toolkit-wt/_third_party/`,
  already holds `c-testsuite`, `gcc-torture`, `wamr-2.4.6` and `wasm3`.
- `~/.cache/ctk-timing.active` exists right now: a timing run is going on, so suites wait; code can be written meanwhile.

### Why
- The harness grows from `11-corpus.ts` (untrusted sources compiled in place, modules run in child processes with
  timeouts, at most 4 jobs) and `14-libc-clang.ts` (clang wasm32 + ctk-c's library + rust-lld): the brief names it the
  reference build.

### What worked
- Everything the plan needs is on the machine; no network was needed yet.

### What didn't work
- `ls -R $(echo $T)` with `T=ttmp/2026/12/06/CTK-011*` in zsh: `ls: cannot access 'ttmp/2026/12/06/CTK-011*': No such
  file or directory` (the glob in a parameter is not expanded, as the brief warns). Literal paths from then on.

### What I learned
- **The C library already has files, in memory:** `stdio.c` keeps a list of `__ctk_ramfile`s; `fopen`, `remove`,
  `rename`, `tmpfile`, `fseek` work on them, and nothing reaches a host. The plan moves them onto WASI's file calls.
- **errno values are WASI's** (`ENOENT` is 44), so a WASI errno can be stored into `errno` unchanged.
- **The board's WASI runtime has a fixed list of functions** (`apps/wasm/p4/firmware/main/wasmrt.c`, "unknown import
  %s.%s"). A program that opens files will import `path_open` and stop linking on the board until the firmware has the
  file calls (stubs at least). The board is not P1's: this goes to the coordinator as a follow-up.
- **There is no `apps/showcase` in this base** (it is on `ctk-010/showcase`), so `npm test -w apps/showcase` cannot run
  here. The showcase imports `wasiHost`, `WasiExit`, `TRAP_EXIT`, `WasiOptions` and `WasiResult` from
  `apps/c/src/wasi.ts` (checked in its worktree): the file system must only add optional fields to them, and stay
  node-free.

### What was tricky to build
- N/A (reading).

### What warrants a second pair of eyes
- The board regression above (programs with files stop linking on the board) is a consequence of the plan's choice;
  the coordinator should decide whether the firmware gets stubs.

### What should be done in the future
- N/A yet.

### Code review instructions
- N/A (no code).

### Technical details
- The WASI preview1 file calls to implement, with their wasm signatures: `fd_prestat_get(fd, *prestat)`,
  `fd_prestat_dir_name(fd, buf, len)`, `path_open(dirfd, lookupflags, path, len, oflags:i32, rights_base:i64,
  rights_inheriting:i64, fdflags:i32, *fd)`, `fd_seek(fd, off:i64, whence, *newoff)`, `fd_tell`, `fd_filestat_get(fd,
  *filestat)` (64 bytes), `path_filestat_get(fd, lookupflags, path, len, *filestat)`, `path_unlink_file`,
  `path_rename(fd, old, oldlen, fd2, new, newlen)`, `path_create_directory`, `path_remove_directory`,
  `fd_readdir(fd, buf, len, cookie:i64, *used)`.

## Step 2: A file system in the three WASI hosts, and stdio on top of it

The plan's "file system for the WASI hosts" came first, because cJSON's tests, zlib's example and later Lua all read or
write files. Each host now preopens one directory as fd 3, named "/": the interpreter and the RV32 emulator an in-memory
file system (`MemFS` in `src/wasi.ts`), the native host a directory given with `--dir` and confined by the kernel
(`openat2` with `RESOLVE_BENEATH | RESOLVE_NO_SYMLINKS`), wazero its own `-dir` mount. The C library's stdio, which kept
files in a list in memory, now goes through `path_open` and the fd calls, and gained `unistd.h`, `fcntl.h`, `sys/stat.h`
and `sys/types.h`. `test/libc/files.c` (unchanged) and a new `test/libc/posix.c` give glibc's output on all four
engines; `test/wasi-fs.test.ts` checks that every escape is refused.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Plan section "A file system for the WASI hosts", and "the C library's stdio … go through
these calls".
**Inferred user intent:** Real projects read and write files; the sandbox must hold even though the code is untrusted.
**Commit (code):** pending (gates running; see Step 4)

### What I did
- **`src/wasi.ts`** (node-free, as the showcase needs it): `memFS(files)` builds a tree of `MemDir`/`MemFile` nodes with
  `files()`, `dirs()`, `read()`, `write()`, `mkdir()`. `WasiOptions.fs` (optional, so the showcase's use is
  unchanged) preopens it. `wasiHost` gained a descriptor table and `fd_prestat_get`, `fd_prestat_dir_name`,
  `path_open`, `fd_read`/`fd_write`/`fd_pread`/`fd_pwrite`/`fd_seek`/`fd_tell`/`fd_close` on files,
  `fd_fdstat_get`, `fd_fdstat_set_flags`, `fd_filestat_get`, `fd_filestat_set_size`, `fd_sync`, `fd_datasync`,
  `fd_readdir`, `path_filestat_get`, `path_unlink_file`, `path_create_directory`, `path_remove_directory`,
  `path_rename`. `lookup` resolves a path relative to a directory descriptor; an absolute path, or a `..` above the
  directory it starts from, is ENOTCAPABLE (76).
- **`src/memdir.ts`** (node): `loadDir(dir)` (regular files and directories; symbolic links skipped) and `saveDir`.
- **`native/wasi-host.c`**: `ctkc-wasi [--dir DIR] [--env NAME=VALUE]… MODULE.so ARGV0 …`; a table of up to 256
  descriptors mapped to host ones; `path_open` through `open_beneath` (`syscall(SYS_openat2, …)` with
  `RESOLVE_BENEATH | RESOLVE_NO_SYMLINKS | RESOLVE_NO_MAGICLINKS`); the calls that act on a name (`unlinkat`, `mkdirat`,
  `renameat`) open the path's directory that way (`O_PATH`) and act on its last name, which must be a plain name;
  `EXDEV` and `ELOOP` become ENOTCAPABLE; `--env` fills the environment.
- **`tools/wazero-run`**: `-dir DIR` (`WithFSConfig(NewFSConfig().WithDirMount(dir, "/"))`) and `-env`. `src/native.ts`
  and `src/wazero.ts`: `RunOptions` with `dir` and `env`, `hostFlags`.
- **`src/cli.ts`**: `--run --dir DIR`; without it an empty MemFS (interp, rv32emu) or a temporary directory (native).
- **The C library:** `libc/src/fd.c` (new): the preopens found at the first file call (`fd_prestat_get` from fd 3 until
  EBADF), `__ctk_resolve(path)` (cwd is "/"; the longest preopen name that prefixes the path), and `open`, `creat`,
  `fcntl`, `read`, `write`, `pread`, `pwrite`, `close`, `lseek`, `unlink`, `rmdir`, `mkdir`, `ftruncate`, `truncate`,
  `fsync`, `stat`, `lstat`, `fstat`, `access`, `chmod`, `umask`, `getcwd`, `chdir` (to "/" only), `isatty`, `getpid`
  and friends, `_exit`, `sleep`/`usleep` (watching the clock: the hosts have no `poll_oneoff`), `sysconf`. stdio calls
  `__ctk_open`, `__ctk_read`, … so that a program that defines its own `read` does not capture stdio (the linker lets a
  program's definition replace the library's). `libc/src/stdio.c` rewritten: a stream is a descriptor and a buffer
  that holds input or output, never both (writing drops buffered input by seeking back; reading flushes output);
  `fopen` files are fully buffered (4 KiB); exit flushes every open stream; `tmpfile` creates `/.ctk-tmpfile-N` and
  unlinks it; `tmpnam` gives `/tmp/ctkN` when there is a `/tmp`, else `/ctk-tmpN`; new `fdopen`, `fseeko`, `ftello`,
  `getline`, `getdelim`. Headers: `sys/types.h`, `sys/stat.h`, `fcntl.h` (Linux's flag values), `unistd.h`;
  `errno.h` now has all 77 WASI errno names, and `strerror` glibc's texts (they were musl's for a few, e.g. "Out of
  memory").
- **Tests:** `test/libc/posix.c` + `posix.expected` (from gcc + glibc by CTK-008 `scripts/10-libc-expected.ts`);
  `test/fs/escape.c` and `test/wasi-fs.test.ts`; the libc tests of all four engines now give each program an empty
  file system (`fs: memFS()`, or a fresh directory for native and wazero).

### Why
- **One preopen named "/"**, the same in the three hosts, so a program's paths mean the same everywhere and the C
  library needs no host-specific code. wazero names its mount "/" too.
- **openat2 rather than path checks in C:** the kernel decides what "beneath" means, symbolic links and `..` included.
- **The `__ctk_` internal names:** Embench and other embedded code define functions named `read` or `write`.

### What worked
- `files.c` (written for the in-memory files of CTK-008) gives glibc's output unchanged on all four engines.
- `node --test test/libc.test.ts test/native.test.ts test/wazero.test.ts test/rv32emu.test.ts`: `pass 64, fail 0`.
- `npm test` in apps/c: `pass 134, fail 0` twice (was 126). apps/wasm `npm test`: `pass 192, fail 0` twice.

### What didn't work
- **rv32emu could not call `path_open`:** `Error: emu runtime: a host function with stack values` (apps/wasm
  `src/backend/rv32/emu.ts:441`). path_open has 9 parameters, two of them i64: the last three words go on the stack
  under ilp32, and `EmuRuntime.hostFunc` read only registers. Fixed in apps/wasm: the hook reads the stack words at the
  caller's sp (`mm.x[2]`), where `call` puts them for the functions it calls. Test: `a host function gets the arguments
  past the registers from the caller's stack (WASI path_open's shape)` in `apps/wasm/test/rv32-emu.test.ts`, with
  `imports` added to the test assembler (`test/asm.ts`); without the fix it fails with the same error.
- **Native `fopen(…, "r")` failed with EINVAL** (`fopen r (nil) errno 28 Invalid argument` from a probe): `openat2`
  refuses a non-zero mode without `O_CREAT`, unlike `openat`. The host passed 0644 always; now only with `O_CREAT`.
- **`rmdir ..` gave EINVAL natively and ENOTCAPABLE in memory** (`+ 'rmdir ..: 28\n'` in wasi-fs.test.ts). A last name
  `.` or `..` is now first resolved beneath the directory, so an escape is refused as one.
- **`pwrite` on an `O_APPEND` descriptor:** glibc returns 2 (Linux appends, whatever the offset), wazero refuses
  (`pwrite(fd, "pq", 2, 0) = -1 other`). Not portable: posix.c now pwrites through a plain descriptor.

### What I learned
- WASI's paths are always relative to a directory descriptor; the C library maps absolute and relative paths onto the
  preopen, and the hosts refuse whatever is left that tries to escape.
- wazero follows symbolic links inside its mount. The harness never puts a link in a run's directory (it copies with
  `dereference`), and the test removes its links before the wazero case.

### What was tricky to build
- **stdio's one buffer for both directions.** C requires a flush or a seek between output and input on an update stream,
  but files.c's sequence (`r+`, `fseek`, `fputs`, `ftell`, `fseek` from the end, `fgets`, `rewind`, `ungetc`, `ftell`)
  must work exactly. Input in the buffer has already been read from the descriptor, so `ftell` subtracts it and a
  write seeks back over it first; output is flushed before any read, seek or tell.

### What warrants a second pair of eyes
- `native/wasi-host.c` `parent_beneath` and `path_name_op`: the name handed to `unlinkat`/`mkdirat`/`renameat` must be
  a single plain component, never `.` or `..`.
- The board: a program that opens files imports `path_open` and the rest, which the P4 firmware does not provide
  (`unknown import`), so CTK-008's `scripts/21-board-wasi.ts` would fail for `files.c` and `posix.c` until the
  firmware has the file calls (stubs returning ENOSYS would do for programs that only fail to open files).

### What should be done in the future
- The firmware's WASI (coordinator, P7). `poll_oneoff` in the hosts if a project needs a real sleep. `fd_readdir` has
  no C API yet (`dirent.h`).

### Code review instructions
- `apps/c/src/wasi.ts` (`memFS`, `lookup`, the file calls), `apps/c/native/wasi-host.c` (`open_beneath`,
  `parent_beneath`), `apps/c/libc/src/fd.c`, `apps/c/libc/src/stdio.c`, `apps/wasm/src/backend/rv32/emu.ts` `hostFunc`.
- `node --conditions=ctk-source --stack-size=4000 --test test/wasi-fs.test.ts test/libc.test.ts test/native.test.ts
  test/wazero.test.ts test/rv32emu.test.ts` in apps/c (needs `npm run build:wazero` once).

### Technical details
- The coordinator relayed during this step (verbatim from the user): "the output of the program should stay correct,
  but the binaries themselves can change anyway we want." So ctk-c's 13 benchmark modules staying byte-identical
  (`20-bench-images.ts --ctkc-only`) is no longer a gate; c-testsuite, torture, the benchmark checksums, `npm test`
  and the projects' checks are. If a fix plausibly costs speed, the P4 model's numbers (`25-model-table.py`) are
  optional.

## Step 3: The harness — manifests, fetch, build, run, judge, report

With files in place, the harness itself: `apps/c/realworld/`, erasable TypeScript like the rest of apps/c. A project
is a directory `apps/c/realworld/<name>/` with a `manifest.json` and our own files (configuration headers, port
layers, test programs); the downloaded code lives outside the repository, in `$CTK_THIRD_PARTY` (default
`_third_party` beside it). `realworld.ts fetch|build|run|report|all` goes from the manifests to `results.json` and
`report.md` in `apps/c/out/realworld/`; `scripts/01-reproduce.sh` in the ticket does everything from a fresh clone.

### Prompt Context
**User prompt (verbatim):** see Step 1 (the third quote: "make a script though so the whole thing can be reproduced
including downloading thirdparty").
**Assistant interpretation:** The brief's "What to build" 1 and 2: manifest, fetch, build, run, report, tests without
network, and the reproduce script.
**Inferred user intent:** One command that anyone can run to see where ctk-c stands on real code, with the downloads
pinned so the answer does not drift.
**Commit (code):** pending

### What I did
- `manifest.ts`: the types (`Manifest`, `ProgramSpec` with `each` to stamp one program per benchmark, `RunSpec` with
  args, stdin, files, mkdirs, env, engines, timeout; `Check` with exit, stdoutContains/NotContains, reference,
  ignoreLines, outputs; `Workaround`), `loadProject` (validates URL and 64-hex sha256), `programs` (expands `each`,
  substituting `{}` in strings only), `pathOf` (`ours:` = our directory, else the extracted tree), `expandSources`
  (`*` in the last name).
- `fetch.ts`: `curl -fsSL --proto =https,file --proto-redir =https --max-redirs 5 --retry 2` into
  `$CTK_THIRD_PARTY/archives`; the sha256 checked before anything else touches the file (a mismatch deletes it and
  throws); extraction with `tar -xf --no-same-owner --no-same-permissions` or `unzip -q` into a new empty directory;
  symbolic links that point outside the extraction are removed.
- `build.ts`: ctk-c's build (`compileProgram`, the number of lines read from the project's files, compile errors
  classified); the reference: ctk-c's C library compiled once by clang (`-O2 -fno-builtin`), each source by
  `clang --target=wasm32 -mbulk-memory -nostdlib -nostdinc -isystem libc/include -isystem include -O2`, linked by
  rust-lld with the library as an archive group (`--start-lib … --end-lib`).
- `classify.ts`: the failure classes (refused feature, missing library function, compiler crash, link error, compile
  error, wrong output, trap, timeout, engine error, reference build failed) from compile errors and run endings.
- `run.ts`: each run in `<work>/<project>/<program>/<run>/<engine>/root`, a fresh directory with the manifest's files
  copied in (dereferenced, checked to stay inside); interp and rv32emu in a child process (`run.ts --child`, which
  loads the directory into a MemFS and writes it back), native with `ctkc-wasi --dir`, wazero with `-dir`, the
  reference under wazero; timeouts per engine (interp and rv32emu 10 min, the others 2 min); `judge` applies the
  project's own check, then compares stdout (minus `ignoreLines`), the exit code and the `outputs` files with the
  reference's run, and reports the first difference.
- `report.ts`: the summary table (project × engine, passed/runs and the classes of the failures), compile time per
  1000 lines and module sizes against clang's, every failure with its class and first difference, the workarounds,
  the projects with URL and sha256.
- `realworld.ts`: the command line and `campaign()`; at most 4 jobs; waits for `~/.cache/ctk-timing.active` and for
  timed benchmark processes before running.
- `test/realworld.test.ts` with `test/realworld/tiny-1.0/` (two C files and a data file) and `test/realworld/ours/`
  (our configuration header, a stdin file): tarred at test time and fetched through a `file://` URL. It checks the
  sha256 refusal (archive deleted, nothing extracted, offline refuses), `each`, loadProject's validation, the
  failure classes, and a campaign on interp + native + wazero (whichever are there) with a passing run, a stdin run, a
  run whose check fails on purpose (`wrong output`, first difference in the report), a run limited to one engine, the
  reference when clang and rust-lld are there, and a second fetch that reuses the extraction.
- `scripts/01-reproduce.sh` (ticket): `npm ci` if needed, `build:wazero` (offline, else downloading the pinned
  module), `realworld.ts all "$@"`.

### Why
- **Manifests as JSON beside our own files**, so adding a project is data, and our port layers are visibly ours.
- **The reference links ctk-c's own C library**, so a difference in output is a difference between the compilers, not
  between C libraries (as CTK-008's `14-libc-clang.ts`).
- **Every run in a fresh directory**, the same on all engines, so a program that writes files cannot see another
  run's files, and the files it writes can be compared with the reference's.

### What worked
- `node --conditions=ctk-source --stack-size=4000 --test test/realworld.test.ts`: 4 tests pass (13 s).
- `realworld.ts fetch`: the four archives' sha256 match the manifests and they extract.

### What didn't work
- First run of the test: `SyntaxError: Unexpected token 'a', ..."","check":a}]}" is not valid JSON` — `programs()`
  replaced `{}` in the JSON text, which also matched an empty object (`"check":{}`). Now it substitutes inside
  strings only.
- The tiny project's checksum in the test was wrong (`+ '5 words, checksum 0701183e\n'`, `- '…82f3a3c6\n'`); recomputed
  with Python, 0701183e is right.

### What I learned
- rust-lld has `--start-lib`/`--end-lib`: archive semantics without `llvm-ar`.

### What was tricky to build
- Matching the runs with their reference: runs are judged after all of them finish, by key
  `project/program/run/engine`, so the pool can run engines and the reference in any order.

### What warrants a second pair of eyes
- `fetch.ts`: the archives are untrusted; the code never runs anything from them, but tar/unzip parse them. The
  extraction goes into a fresh directory per archive and links pointing outside are pruned afterwards.

### What should be done in the future
- N/A

### Code review instructions
- Start with `apps/c/realworld/realworld.ts` (`campaign`), then `run.ts` (`prepare`, `judge`), `build.ts`,
  `fetch.ts`. Run `node --conditions=ctk-source --stack-size=4000 --test test/realworld.test.ts` in apps/c.

### Technical details
- Layout of a run: `apps/c/out/realworld/<project>/<program>/{ctkc.wasm,ctkc.so,ref.wasm,ref-obj/}`,
  `<run>/<engine>/{root/,stdout,stderr,status.json}`; `results.json` and `report.md` at the top.

## Step 4: Course changes from the coordinator — no more wazero; timed runs on the pve bench VM

Two messages from the coordinator arrived while the rungs were being written; both change what the harness does by
default, so they are recorded here with what I changed.

### Prompt Context
**User prompt (verbatim):** relayed by the coordinator: "the output of the program should stay correct, but the
binaries themselves can change anyway we want." (recorded in Step 2), and "we can stop with the wazero at this point".
**Assistant interpretation:** Byte-identical benchmark modules are no longer a gate. wazero: leave what exists and
passes, add nothing, drop it from new run matrices, ignore wazero-only failures; timed numbers native only, and timed
x86-64 runs go to the bench VM on pve (`12-pve-bench.sh WORKTREE NAME CMD…`, `13-pve-bench-timed.sh`, on
`ctk-011/realworld` at 2fd049d, scripts 10–15), under a NAME of my own.
**Inferred user intent:** Spend the effort on the engines that matter (interp, native x86-64, RV32) and keep timing
off the shared laptop.
**Commit (code):** pending

### What I did
- `realworld/manifest.ts`: `DEFAULT_ENGINES = interp, native, rv32emu`; wazero stays in `ENGINES`, run only when
  named with `--engines`.
- The reference build (clang's module) no longer runs under wazero: `realworld.ts` compiles it with the native
  engine (`ref.so`) and `run.ts` runs it with `ctkc-wasi --dir`, like ctk-c's native runs. If the native engine
  cannot compile clang's module, the reference counts as failed for that program, with the reason.
- `test/realworld.test.ts` runs interp, rv32emu and (with cc) native; the reference only with cc.
- `01-reproduce.sh` no longer builds wazero-run. README text follows.
- The wazero host code already written (`tools/wazero-run -dir/-env`, `src/wazero.ts` `RunOptions`) and its passing
  tests (`wazero.test.ts`, the wazero case of `wasi-fs.test.ts`) stay as they are; nothing wazero-specific was left
  half-done.

### Why
- A reference that runs on our own native engine is still an independent oracle for ctk-c: clang compiled it, and an
  engine bug would show as a difference between interp/rv32emu and native as well.

### What worked
- `npx tsc -p tsconfig.json` clean after the changes.

### What didn't work
- `test/wasi-fs.test.ts(161,5): error TS2304: Cannot find name 'WebAssembly'.` — apps/c's tsconfig has no DOM/wasm
  lib types; the new imports test now uses the toolkit's `decode` (`@go-go-golems/ctk-wasm`) instead of
  `WebAssembly.Module.imports`.

### What I learned
- N/A

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- Running the reference natively makes the native engine run clang's code (other instruction mixes than ctk-c's);
  a native-engine failure on it is reported as "reference build failed" with the engine's message.

### What should be done in the future
- No timed numbers come from this agent; CoreMark/Embench timings, when wanted, go through the pve VM scripts.

### Code review instructions
- `apps/c/realworld/realworld.ts` (the `refSo` block), `run.ts` `runTask`.

### Technical details
- N/A

## Step 5: Gates on the WASI file system; builds and gates move to uu.local; PR #7's fixes to merge

The first full gate run on the file-system work finished (on the laptop, before the move): c-testsuite interp 215,
native 216, rv32emu 216; torture interp 1454, native 1452; bench checksums all equal clang's. The differences from the
baseline (216/217/217, 1455/1455) are all explained below and fixed in the tree; the gates run again after the merge,
on uu. Two coordinator messages arrived: PR #7's fixes are on `ctk-008/c` (126a322) to merge at a clean point, and
uu.local (32 threads) replaces the laptop for builds, suites and gates (`17-uu.sh WORKTREE harness CMD…`,
`18-uu-gates.sh`, at most 12 jobs, no timed runs; no clang there yet).

### Prompt Context
**User prompt (verbatim):** see Step 1; the coordinator's messages are quoted in the interpretation.
**Assistant interpretation:** "Run `git merge ctk-008/c` in your worktree when you reach a clean point … Rerun your
gates after the merge"; "Run the real-world builds, test suites and gates there [uu.local] instead of on the laptop
… Use NAME `harness` … no clang yet".
**Inferred user intent:** Keep the laptop free; take the reviewed compiler fixes before measuring more.
**Commit (code):** b0465be — "rv32 emulator runtime: host functions read their stack arguments (WASI path_open)"

### What I did
- Gate commands (laptop, 4 jobs, after `~/.cache/ctk-timing.active` was gone):
  `node --conditions=ctk-source --stack-size=4000 $SC/12-c-testsuite.ts --engines interp,native,rv32emu --jobs 4`,
  `… $SC/13-gcc-torture.ts --engines interp,native --jobs 4`, `… $SC/03-bench-checksums.ts`
  (`SC` = CTK-008's scripts).
- c-testsuite 00187 (`wrong output: line 1: got "couldn't read fred.txt", expected "hello"`) and torture fprintf-2,
  printf-2, user-printf (native: `wrong exit code: exit 1 fopen for writing: No such file or directory`): these
  programs write a file, and the corpus runner gave them no directory. CTK-008's `11-corpus.ts` now gives every run an
  empty file system (MemFS on interp/rv32emu, a fresh directory removed afterwards for native and wazero). The
  interpreter children of the torture run already picked up the edit (they load the script when spawned), the native
  runs did not, hence the asymmetry.
- interp's c-testsuite 00040 is the known 120 s timeout; torture's strncmp-1 timed out on interp at load average 30
  (other agents); both are load, to be confirmed by the rerun on uu.
- **A board regression found by listing imports** (a scratch script compiling `test/libc/*.c` and printing
  `WebAssembly.Module.imports`): every hosted program imported `fd_seek`, because `put` and `fflush` reach
  `drop_input`, which seeks. The P4 firmware's WASI (`wasmrt.c`: fd_write, fd_read, proc_exit, args_*, environ_*,
  clock_time_get) has no fd_seek, so no program would have linked on the board. `stdio.c` now calls the seek through a
  pointer that only `fopen`/`fdopen`/`freopen`/`tmpfile` set; programs that only print or read stdin import what they
  did before. New test in `wasi-fs.test.ts`. Still true: `files.c` and `stdio.c` of the 14 board programs open files
  and now import `path_open` (and `posix.c` is new): they need the firmware to grow the file calls.
- `haveReference()` now also requires clang (`$CLANG`), so uu leaves the reference out instead of failing each build.

### Why
- The fd_seek pointer is the C equivalent of an archive member pulled in only when needed.

### What worked
- After the stdio change, `bare, builtins, exit, malloc, math, printf, regress, retmain, scanf, stdlib, string,
  strtod` import only the board's functions.

### What didn't work
- See the gate failures above.

### What I learned
- The corpus runner's interpreter children re-read the script at spawn time; edits during a run split it in two.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- `fflush(stdin)` in a program that never opens a stream now drops buffered input without moving the descriptor.

### What should be done in the future
- Coordinator/P7: file calls in the firmware's WASI (or stubs returning ENOSYS) for files.c, stdio.c, posix.c.

### Code review instructions
- `apps/c/libc/src/stdio.c` (`seek_back`), `test/wasi-fs.test.ts` (last test), CTK-008 `scripts/11-corpus.ts`
  (`inFreshDir`).

### Technical details
- Torture abort/trap failures in both runs are the baseline's (20021127-1, bitfld-3, pr32244-1, pr34971, pr67037).
