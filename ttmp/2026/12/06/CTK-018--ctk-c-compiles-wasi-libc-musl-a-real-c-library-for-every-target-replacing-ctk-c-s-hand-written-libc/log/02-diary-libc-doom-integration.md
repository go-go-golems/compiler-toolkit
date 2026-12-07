---
Title: 'Diary: wasi-libc and Doom together on main'
Ticket: CTK-018
Status: active
Topics:
    - c-compiler
    - libc
    - wasm
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The integration agent's diary: CTK-018 (wasi-libc) and CTK-019 (Doom) merged onto main after PR #16, Doom moved onto wasi-libc, the hosts and the board checked, the PR's full gate."
LastUpdated: 2026-12-07T05:21:07.72318839-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: wasi-libc and Doom together on main

Chronological, oldest first. Worktree `compiler-toolkit-wt/libc-doom`, branch `ctk-018/libc-doom`, created from
origin/main 0e7a9fa (PR #16, CTK-015 phases 2+3+4a, merged).

## Step 1: The brief, and the three merges

The coordinator's brief: merge `ctk-018/wasi-libc` (ff19288), `ctk-019/doom` (b2952ef) and `ctk-docs/coordinator`
(9a8080d) onto the new main, move Doom onto wasi-libc the way Lua and QuickJS were moved, check the browser, SDL2 and
the P4 firmware with wasi-libc, run Doom on the board once, then one full gate, Csmith and timing on uu. The three
merges are done; both feature branches had been built on phase 4a's b6ffacb, so the conflicts were with PR #16's
review commit (3a300aa) and with each other.

### Prompt Context
**User prompt (verbatim):** the user's words, as the coordinator relayed them: "yes" to the plan of two PRs, "PR 1,
now: phases 2+3+4a … PR 2, after PR 1 merges: wasi-libc and Doom together. Doom is moved onto wasi-libc the way Lua and
QuickJS already were, and that PR's full gate covers both", and then "merged" (PR #16 at 0e7a9fa). Standing
priorities: fewer, larger PRs; progress measured as performance and coverage; gates are correct output, not identical
bytes; refactors are gated on their end result. The brief itself is the coordinator's, not the user's.
**Assistant interpretation:** one branch that holds CTK-018, CTK-019 and PR #16's fixes, with Doom on wasi-libc and
every gate passing on its final tree; I don't push or open the PR.
**Inferred user intent:** land both tickets as one PR whose gate covers Doom on the new library.
**Commit (code):** 4c14cee — "Merge ctk-018/wasi-libc (ff19288) …"; 6f2985c — "Merge ctk-019/doom (b2952ef) …";
e1cca0f — "Merge ctk-docs/coordinator (9a8080d) …"

### What I did
- Read AGENTS.md (with "How much to run"), CTK-018's design doc §5–§11 and its diary Steps 9–11, CTK-019's design doc
  §6–§10 and its diary Steps 11–13.
- `git merge --no-ff --no-commit ctk-018/wasi-libc`: conflicts in `apps/c/corpus/corpus.ts`,
  `apps/c/realworld/build.ts`, `tools/gate/suites.ts` (as the brief expected; `apps/c/src/cli.ts` merged cleanly).
- `git merge --no-ff --no-commit ctk-019/doom`: conflicts in `apps/c/src/wasi.ts` and `apps/c/test/realworld.test.ts`.
- `git merge --no-ff ctk-docs/coordinator`: clean.
- `npm install`, then `npm run check` in apps/c (tsc) after each merge: no errors.

### Why
- wasi-libc first: it is the large one and changes the call sites; Doom then merges onto the library it must use.

### What worked
- The resolutions, each kept so that both sides survive:
  - **build.ts, corpus.ts:** wasi-libc's `hosted(include)` (or `hosted()`), which replaces `fileResolver(…, { hosted:
    true })` plus `libcSources()`, and the review's `...optimizerBisection(process.env)` on both compile calls.
  - **suites.ts:** apps/c 195 = wasi-libc's 194 + the review's one new test (compile.test.ts "the compiler runs without
    node"), with wasi-libc's data; packages/mid stays at main's 43 (merged cleanly). c-testsuite 219, torture 1518 and
    `libc-test/native` came in without conflict. To be confirmed by the gate.
  - **wasi.ts:** Doom moved the node-free host into `src/wasi-host.ts` for the browser; wasi-libc had changed that host
    inside `wasi.ts`. I took Doom's `wasi.ts` and applied wasi-libc's diff of `wasi.ts` (b6ffacb..ff19288) to
    `wasi-host.ts` with the path rewritten: `git apply --3way` → `Applied patch to 'apps/c/src/wasi-host.ts'
    cleanly.` (173 changed lines against Doom's file, the size of wasi-libc's diff).
  - **realworld.test.ts:** Doom's new V8 test called `fileResolver([tmp], { hosted: true }), libc: libcSources()`; now
    `{ ...hosted([tmp]) }`, and the unused `fileResolver` import is gone.

### What didn't work
- No failures in the merges themselves.

### What I learned
- Doom's real-world rung has no minimums in `tools/gate/suites.ts`'s `REALWORLD` table (the Doom branch never added
  one), so its gate suites `realworld/doom/native` and `realworld-rt/doom/native` ran with an empty `expect`: their
  passes were reported (native 8, ref 9 in CTK-019's Step 13) but not gated. To add once the counts hold on wasi-libc.

### What was tricky to build
- The wasi.ts conflict is a file split on one side and edits inside the moved code on the other: resolving the
  conflict hunks would have lost wasi-libc's edits; replaying them on the new file keeps both.

### What warrants a second pair of eyes
- wasi-host.ts is meant to be node-free for the browser. wasi-libc's additions use `performance`, `TextDecoder`,
  `SharedArrayBuffer` and `Atomics.wait` (poll_oneoff's sleep, inside try/catch with a busy-wait fallback): all exist
  in browsers, but the page should be checked.

### What should be done in the future
- Doom on wasi-libc (next step); minimums for Doom in suites.ts.

### Code review instructions
- `git show 4c14cee 6f2985c --cc`; `apps/c/src/wasi-host.ts` against ff19288's `apps/c/src/wasi.ts`.

### Technical details
- Merge bases: both feature branches at b6ffacb; ctk-docs/coordinator at 61b5ca1.

## Step 2: Doom on wasi-libc — one missing function, and the oracle on native and V8

The first build of Doom's rung on the merged tree failed at the link on both sides, ctk-c's and the clang reference's,
for one name: `system`. doomgeneric's `i_system.c` asks the shell whether zenity is installed before showing an error
box. Lua had the same gap, and `realworld/wasi/missing.c` already defines `system` for it; Doom's program now compiles
that file too, recorded in its manifest's workarounds. No Doom or doomgeneric source was edited. With that, all eight
Freedoom demos print gcc's frame digests, natively and on V8, and the SDL2 host's test passes.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Doom's port layer on wasi-libc, like Lua's and QuickJS's; the oracle on native and V8.
**Inferred user intent:** Doom stays a rung of the ladder on the new library.
**Commit (code):** 73ee21f — "Doom on wasi-libc: system from realworld/wasi/missing.c; Doom's rung gated at native 8,
ref 9"

### What I did
- `node --conditions=ctk-source --stack-size=4000 realworld/realworld.ts all doom --engines native --offline --jobs 4
  --work /tmp/libcdoom/rw1` (apps/c): `0/9 (9 missing library function)`, ref `0/9 (9 reference build failed)`.
- Added `"ours:../wasi/missing.c"` to the program's sources and a workaround entry (what, why, the two link errors).
  `missing.c`'s header now names Doom.
- Again (`rw2`): native 8/8, ref 9/9, `Failures: None.`
- The oracle with V8: `realworld.ts all doom --engines native,v8 --offline --jobs 4 --work /tmp/libcdoom/rw3 --json
  /tmp/libcdoom/rw3.json`: native 8/8, v8 8/8, ref 9/9. The per-demo lines are in `various/13-doom-oracle-wasi-libc.tsv`;
  each `final FRAMES DIGEST` and `timed …` line equals CTK-019's gcc table (`CTK-019/various/oracle.tsv`), e.g.
  freedoom2 demo1 `final 2702 a565931c`, `timed 2664 gametics in 2703 realtics (34.495007 fps)` on both engines.
- SDL2 with the dummy driver: `node --conditions=ctk-source --stack-size=4000 --test test/doom.test.ts` → `✔ ctkc-doom:
  a timedemo to its end, and keys that move, turn and fire (SDL dummy driver) (14619.320701ms)`.
- `tools/gate/suites.ts`: `doom: { minutes: { native: 1.5 }, expect: { native: 8, ref: 9 } }`.

### Why
- The port belongs to the project, as with Lua and QuickJS: a WASI build of Doom with wasi-sdk would need the same
  `system`, and the shared file already is the recorded answer.

### What worked
- One function was all. The playable layer (`doomgeneric_ctk.c`) and the headless one use only standard C and WASI, as
  CTK-019's design doc §6 asked, so nothing else changed.

### What didn't work
- First link: `…/ctk-c-libc-2973c4796ca19fa5e929/include/stdlib.h:67:5: error: undefined reference to 'system'`
  (ctk-c) and `rust-lld: error: /tmp/libcdoom/rw1/doom/doom/ref-obj/23-i_system.o: undefined symbol: system` (the
  reference). Fixed as above.

### What I learned
- The rung was ungated before (Step 1); it is gated now at the counts this tree passes.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- `system` returning -1 with ENOSYS makes `ZenityAvailable` false, which is exactly a machine without zenity; I_Error
  then prints only.

### What should be done in the future
- N/A.

### Code review instructions
- `apps/c/realworld/doom/manifest.json` (sources, last workaround), `apps/c/realworld/wasi/missing.c`.
- `node --conditions=ctk-source --stack-size=4000 realworld/realworld.ts all doom --engines native,v8 --offline` from
  apps/c.

### Technical details
- The playable module's `doom_start` (the browser's entry) bypasses `_start`, so `__wasm_call_ctors` doesn't run there.
  wasi-libc populates its preopens and environment lazily (`preopens.c` calls `__wasilibc_populate_preopens()` from its
  lookups), so the WAD still opens; the browser check confirms it (Step 4).

## Step 3: The coordinator's message — the npm package ships the C library

While the oracle ran, the coordinator relayed the user's decision on CTK-018's open question 2 and asked for the
packaging step in this PR. Built: `libc/pack.ts` as apps/c's `prepack`, a `files` list, the licence files, and a
lookup that prefers the shipped copy. `npm pack --dry-run`: 1423 files, 1.05 MB packed, 3.89 MB unpacked. Not
published; apps/c stays private.

### Prompt Context
**User prompt (verbatim):** the coordinator's message: "The user decided CTK-018's npm-package question: ship the built
C library in the package. I asked "what do you recommend?" and recommended shipping it, built from the pinned wasi-libc
source when the package is built. That means about 2.8 MB uncompressed: the member sources, the headers, and the
prebuilt index and headers, plus their licence files (MIT, Apache-2.0 with the LLVM exception, BSD-2). The user
answered "ok"." It asked to record the decision, add a build script (e.g. `prepack`), the `files` list and the licence
files, make ctk-c find the shipped copy before `$CTK_THIRD_PARTY`, keep `"private": true`, and check with `npm pack
--dry-run` without publishing.
**Assistant interpretation:** decision 2 is "ship", implemented and measured in this PR.
**Inferred user intent:** a ctk-c package that works without downloading or building the library on first use.
**Commit (code):** ed4f3e3 — "ctk-c ships its C library in the npm package (CTK-018 decision 2): libc/pack.ts as
prepack"

### What I did
- `libc/pack.ts`: fetch (sha256) if needed; the needed files of the release = licences + what `sysrootHeaders` reads
  (it now takes an optional `used` set) + every member's source + every file its preprocessing reads under the root
  (preprocessing only, against a sysroot laid out in a temporary directory); copy into `libc/dist/wasi-libc-wasi-sdk-34/`;
  build the index in fresh processes from the whole extraction and from the copy (`CTK_WASI_LIBC_DIR`,
  `CTK_THIRD_PARTY` set to temporary directories), require equal `index.json`, move the copy's
  `ctk-c-libc-<key>/` into `libc/dist/`; compile a hello world through `src/cli.ts` with an empty `$CTK_THIRD_PARTY`
  and require that nothing was written there.
- `libc/fetch.ts`: `SHIPPED` and `libcSourceDir()` (`$CTK_WASI_LIBC_DIR`, then `libc/dist`, then the extraction).
- `libc/library.ts`: `libraryMembers(root)` factored out; the key hashes member names and dependency paths relative to
  the package; the index directory is `libc/dist`'s when it has this key's `index.json`.
- `package.json`: `files` (bin, src, include, native, `libc/*.ts`, members.json, overlay, `libc/dist/`, README),
  `libc:pack`, `prepack`. `"private": true` kept. `dist/` was already in the root `.gitignore`.
- README ("Shipped in the package") and the design doc (§5's decision 2, §11) record it, quoting the "ok".

### Why
- The precise file list (what preprocessing reads) rather than whole include directories: the first version copied
  every header under the sysroot's directories, 3,068,375 bytes in 1257 files, including headers the sysroot removes
  (`elf.h`, the wasip2/wasip3 generated ones); the second, 2,668,284 bytes in 1168 files.
- Relative paths in the key: with absolute ones a shipped index could never match on a user's machine.

### What worked
- `npm run libc:pack` (second version): `1168 files of wasi-libc-wasi-sdk-34 copied (2668284 bytes)`,
  `ctk-c-libc-876ba12aec52b0da4d53 (headers and index, 508400 bytes), the same index as from the whole extraction`,
  `hello world compiled with the shipped library; libc/dist 3176684 bytes`; 27 s.
- `npm pack --dry-run --json` (runs prepack): `@go-go-golems/ctk-c 0.1.0 size 1051242 unpacked 3893772 files 1423`;
  libc/dist's two directories 1168 + 206 files; the seven licence files listed.
- apps/c tests on the library (archive, wasi-libc, libc, compile, realworld, wasi-fs): `tests 57`, `pass 57`.

### What didn't work
- No failures; the first version's size is above.

### What I learned
- CTK-018's 2.8 MB estimate measured disk usage; in bytes the library is 3.18 MB of the package's 3.89 MB unpacked.

### What was tricky to build
- `__has_include` and include probing use `existsSync`, so a subset of the release could in principle change what a
  member compiles to. Comparing the copy's index with the full extraction's catches any such difference.

### What warrants a second pair of eyes
- A published package runs TypeScript from `node_modules`, which node's type stripping refuses
  (`ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`, as far as I know); that is about publishing ctk-c at all, not the
  library, and not tested here.
- In a working tree where `npm pack` was run, `libc/dist` also serves development runs (its sources always; its index
  while the key matches). The gate's copies on uu have no `libc/dist` (ignored), so both paths are exercised.

### What should be done in the future
- A test for `libcSourceDir`'s order, if the lookup grows.

### Code review instructions
- `apps/c/libc/pack.ts`, `libc/fetch.ts` (`libcSourceDir`), `libc/library.ts` (`cacheKey`, `wasiLibc`).
- `cd apps/c && npm pack --dry-run`.

### Technical details
- The key changed (it hashes pack.ts and the new code too), so every cached `ctk-c-libc-*` is rebuilt once.

## Step 4: The hosts on wasi-libc — the browser, SDL2, the P4 firmware; the board would not mount its card

Then the three hosts. The browser page plays the wasi-libc module: frames render, ArrowUp moves the player, Control
fires, and the timedemo runs to Doom's own `timed` line. SDL2 passed in Step 2. Doom's wasi-libc image imports two
WASI functions the P4 firmware lacked, `fd_fdstat_get` and `fd_fdstat_set_flags`; the firmware now has both, and the
RV32 image needs nothing else. The board session stopped at the start. After flashing, the SD card did not initialize
(`ESP_ERR_TIMEOUT`) and the keyboard controller did not answer. I released the lease and asked, through the main
conversation, for a power cycle.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** the browser checked once with Playwright, SDL with the dummy driver, the firmware with
every import of Doom's wasi-libc image, then one board session.
**Inferred user intent:** Doom still plays everywhere it played, now on the real C library.
**Commit (code):** 20d6fc2 — "P4 firmware: fd_fdstat_get and fd_fdstat_set_flags, the WASI calls Doom's wasi-libc
image adds"

### What I did
- **Browser:** `serve.ts --port 8019` (it built `doom.wasm`, 446,107 bytes), then CTK-019's `scripts/04-browser-check.js`
  through Playwright's `browser_run_code`, with the screenshots in /tmp and the tic-rate assertion turned into a
  returned value. Server stopped afterwards; nothing published.
- **Imports:** `build.ts --out /tmp/libcdoom/play wasm`, then `WebAssembly.Module.imports`: 7 `ctk_dg` and 19
  `wasi_snapshot_preview1` imports (args_sizes_get and args_get twice: crt1's and the playable layer's own for
  `doom_start`). Against `apps/wasm/p4/host/wasi.ts`'s WASI_FUNCS: `fd_fdstat_get` and `fd_fdstat_set_flags` were
  missing. `environ_*` are not imported (see Technical details; the firmware has both anyway).
- **Firmware** (`apps/wasm/p4/firmware/main/wasmrt.c`): a per-descriptor mode (read, write, append, nonblock) set at
  `path_open`; `fd_fdstat_get` (24 bytes: filetype, fdflags, rights as wasmtime gives them, the same as apps/c's
  `wasi-host.ts`); `fd_fdstat_set_flags` (files only; append and nonblock; the sync flags EINVAL); append makes
  `fd_write` seek to the end first. host/wasi.ts lists the two at the end, matching the table.
- Built with ESP-IDF 5.4.2: `idf.py -B build-doom -D P4_DOOM=1 -D P4_NATIVE_BENCH=OFF … reconfigure`, then
  `ninja -C build-doom -j4` (the laptop's limit): `p4wasm.bin binary size 0xe1d20 bytes`.
- `p4.ts build`: `doom.rv32.img: 930112 bytes (code 604044)`; its 26 imports against WASI_FUNCS and CTK_DG: none
  missing.
- **Board:** `board-lock.sh acquire libc-doom` at 05:36:28; `idf.py … -p /dev/serial/by-id/usb-1a86_…-if00 app-flash`:
  `Chip is ESP32-P4 (revision v1.3)`, `Wrote 924960 bytes (506277 compressed) at 0x00010000`, `Hash of data verified.`
  Then `p4.ts put --iwad freedoom2.wad`, a `sd` query, a reboot with the boot log read; lease released at 05:37:43.

### Why
- The firmware's WASI table is what a wasi-libc program's imports are resolved against at `w inst`; p4.ts throws `no
  board function for …` for a missing one, so the whole set has to be there.

### What worked
- Browser (`/tmp/libcdoom/browser-e1m1-*.png`, one kept as `various/13-doom-browser-wasi-libc-e1m1.png`):
  - E1M1 at gametic 76, `x -27262976`.
  - ArrowUp for 1 s: `x -26584490`; later `-25001144`.
  - Control: ammo `50` → `49`.
  - freedoom2 DEMO1 timedemo: `exited 255`, `timed 2664 gametics in 79 realtics (1180.253174 fps)`, `2703 frames in
    1071 ms (2525.0 frames/s)` (laptop; indicative only).
- Firmware build and flash, as above.

### What didn't work
- **The board's peripherals.** `p4.ts put` → `Error: #RECV {"error":"usage: recv REL SIZE CRCHEX [BAUD]; REL under
  /sd/doom on a mounted card"}`. `sd` → `#ERR no card`. After `reboot`, the boot log said:
  ```
  I (2116) sdspi_transaction: cmd=5, R1 response: command not supported
  E (2169) sdmmc_common: sdmmc_init_ocr: send_op_cond (1) returned 0x107
  E (2169) vfs_fat_sdmmc: sdmmc_card_init failed (0x107).
  doom: cpu 360000000 Hz, lcd ok at 60000 kHz, sd ESP_ERR_TIMEOUT
  kbd: the keyboard controller does not answer
  ```
  The last line repeats. The brief's rule for a wedged keyboard applies: lease released, and the main conversation
  told the user needs to power-cycle the PicoCalc. The timedemo and the play check are waiting for that.
- **Browser, partly:** `ticRate 5.000250012504351` and ArrowLeft's 0.5 s press did not register (angle 0 after it).
  This is the shared browser's throttled `requestAnimationFrame` (about once a second), exactly as CTK-019's Step 12
  found; it is not the module. `document.visibilityState` was `visible`.

### What I learned
- Playable modules entered through `doom_start` (the browser) work without `__wasm_call_ctors`, since the program has
  no constructors and wasi-libc sets up preopens and the environment lazily.

### What was tricky to build
- The firmware's file mode: ESP-IDF's FAT VFS may not support `fcntl(F_GETFL/F_SETFL)` reliably, so the runtime keeps
  each descriptor's mode itself and does append with a seek to the end. That is POSIX's append, done in the runtime.

### What warrants a second pair of eyes
- `fd_fdstat_set_flags` changes append on an open descriptor without reopening it. A file opened with `O_APPEND` and
  then set to no-append still has `O_APPEND` in the VFS, so writes still go to the end. That case doesn't come up
  (musl only ever turns append on).

### What should be done in the future
- The board session, once the PicoCalc has been power-cycled.

### Code review instructions
- `apps/wasm/p4/firmware/main/wasmrt.c` (`wasi_fdmode`, `wasi_fd_fdstat_get`, `wasi_fd_fdstat_set_flags`, the
  append seek in `wasi_fd_write`), `apps/wasm/p4/host/wasi.ts`.

### Technical details
- The import list of the playable image, in its order: ctk_dg init, set_palette, draw_frame, sleep_ms, ticks_ms,
  get_key, set_title; WASI args_sizes_get, args_get, args_get, args_sizes_get, clock_time_get, fd_close,
  fd_fdstat_get, fd_fdstat_set_flags, fd_prestat_get, fd_prestat_dir_name, fd_read, fd_seek, fd_write,
  path_create_directory, path_open, path_remove_directory, path_rename, path_unlink_file, proc_exit.
- No `environ_*` import: a small program calling `getenv` does import `environ_get` and `environ_sizes_get` (checked:
  `/tmp/libcdoom/genv.c`), but Doom's own `getenv` calls don't end up in the module: d_iwad.c's (DOOMWADDIR,
  DOOMWADPATH) are under `#if ORIGCODE`, and nothing reachable calls m_misc.c's M_TempFile.

## Step 5: The affected gate; the board after its power cycle: 53.9 fps on wasi-libc

The affected gate on 20d6fc2 passed. Its counts raised two minimums: packages/mid 44 and apps/c 197. Then the
coordinator relayed that the user had power-cycled the PicoCalc ("powercycled"). The second board session went through
end to end: firmware flashed, card mounted, keyboard answering. The wasi-libc image runs freedoom2's DEMO1 timedemo at
53.90 fps with asynchronous push at 60 MHz, against CTK-019's 53.40 on the old library, and plays MAP01 at 35 tics/s.

### Prompt Context
**User prompt (verbatim):** see Step 1; the coordinator's message: "The user has power-cycled the PicoCalc
("powercycled"). Take the lease again (`board-lock.sh acquire libc-doom`) and do your one board session, the timedemo
and a play check, under the same rules. Release the lease when done."
**Assistant interpretation:** the board session of Step 4, now possible.
**Inferred user intent:** Doom on wasi-libc measured on the device it was built for.
**Commit (code):** 2ac88e4 — "gate: packages/mid 44, apps/c 197 …"

### What I did
- `npm run gate -- affected --base 0e7a9fa` (run libc-doom-20261207-103813-f78e; everything was selected, the merges
  reach every suite).
- Board: `board-lock.sh acquire libc-doom` 05:46:05; `idf.py … app-flash` (`Chip is ESP32-P4 (revision v1.3)`, `Hash
  of data verified.`); a reboot: `doom: cpu 360000000 Hz, lcd ok at 60000 kHz, sd ESP_OK`, `#SD
  {"name":"SD32G","mb":30448,"khz":20000}`; `p4.ts put --iwad freedoom2.wad` (`freedoom2.wad: on the card already`;
  `doom.img` 930,112 bytes at 4 Mbaud, 0 NAKs, 8.3 s); `p4.ts timedemo --iwad freedoom2.wad --demo demo1 --async`;
  the same `--no-lcd`; `p4.ts play --iwad freedoom2.wad --watch 25 -warp 1 -skill 3`, then 45 s more of the console;
  `reboot`; lease released 05:52:55. Lines in `various/13-p4-wasi-libc.log`.

### Why
- The panel-off run separates the game's time from the push, as CTK-019's table did.

### What worked
- The affected gate: `gate affected: PASS: 33 jobs on uu, bling, 83 records, 433924 passed, 9316 skipped; 6 min 56 s;
  tree d9bdc1126288 (HEAD 20d6fc2)`. Among the suites: test/apps/c 197 + 197 (1 skipped: Doom's SDL2 test, no SDL2 on
  uu), test/packages/mid 44 + 44, c-testsuite native 219, torture native 1518, libc-test native 120,
  realworld/doom/native and realworld-rt/doom/native `doom/native 8, doom/ref 9`, bling test/apps/wasm 262.
- The board, freedoom2 DEMO1 (2664 tics), wasi-libc image, phase 4a's optimizer:

  | configuration | fps | ms/frame | draw ms | game ms | CTK-019 (old library) |
  |---|--:|--:|--:|--:|---|
  | 8-bit, async 60 MHz | 53.90 | 18.55 | 2.39 | 16.17 | 53.40 fps, game 16.35 ms |
  | 8-bit, LCD off | 66.60 | 15.02 | 0 | 15.02 | 65.80 fps, 15.20 ms |

  Async: `#DG frames 2703 draw_us 6446882 … pushed 2525 dropped 178 … kbd ok`. Off: `timed 2664 gametics in 1400
  realtics (66.599998 fps)`.
- Play: Doom loaded freedoom2 from the card and entered MAP01. The counter then read `dg: FPS 52.3 TIC/S 34.6 A 52 |
  MS/FR DRAW 2.4 REST 16.7 | shown 52/s` steadily: 35 tics a second, about 52 frames shown. Keys: the firmware reported
  `kbd ok`, but nothing here presses keys on the board (there is no scripted key input, as CTK-019 recorded); the user
  can.

### What didn't work
- `p4.ts play --watch 25` ended before the game started: Doom's start-up reads the lumps from the card and takes longer
  than 25 s. The console read afterwards showed the game.
- The final `reboot` printed no boot line within 10 s; Doom may have kept the console busy. The next session flashes
  its own firmware anyway.

### What I learned
- wasi-libc costs Doom nothing measurable on the board: game time 15.02 ms against 15.20 with the old library. The
  difference is within run-to-run noise; the async numbers moved the same way.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- N/A.

### What should be done in the future
- The game's 15 ms against gcc's 9.6 (CTK-019's open item) is unchanged by the library.

### Code review instructions
- `various/13-p4-wasi-libc.log`; `apps/c/realworld/doom/p4.ts`.

### Technical details
- ms/frame = 1000/fps; draw = draw_us/frames; game = the rest.

## Step 6: Csmith and the timing on uu

Csmith ran 400 seeds natively against gcc: 336 compared, 0 differences. The real-world programs were timed on uu's
reserved CPU, this branch against main 0e7a9fa: ctk-c's builds are 2.1 % faster as a geometric mean. Doom's timedemo,
natively, takes 1.20× clang's time and 1.25× gcc's. CTK-019 measured 1.90× (before phase 4a's optimizer and on the old
library).

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Csmith ≥ 300 on the final tree; timing reported, not gated, only through
`tools/bench/uu.sh`.
**Inferred user intent:** progress measured as performance and coverage.
**Commit (code):** N/A (results only; the code is 2ac88e4's)

### What I did
- **Csmith:** `scripts/13-csmith-uu-libcdoom.sh` (seeds 46000–46399, 4 jobs, `--engines native`), remote PID 759166 in
  `~/ctk-uu/libcdoom`.
- **Timing:** a detached worktree at 0e7a9fa (`/tmp/libcdoom/main-0e7a9fa`), then `OUT=/tmp/libcdoom/bench
  tools/bench/uu.sh libcdoom-main libcdoom-programs-main --workloads programs --rounds 5`. Then the same from this tree as
  `libcdoom libcdoom-programs-after` at 2ac88e4. Its program workloads include Doom (gcc, clang, ours, ctkc).
- Results: `various/libcdoom-programs-{main,after}.{md,csv,state.txt}`, the comparison `various/13-timing-main-vs-branch.md`,
  Csmith's `various/13-csmith-46000-46399-{summary.json,batch.log}`.

### Why
- Main is the baseline for this PR: wasi-libc's own before/after (CTK-018 Step 11) was against b6ffacb, and PR #16's
  review changed the optimizer since.

### What worked
- Csmith (second run, PID 793245, `~/ctk-uu/libcdoom-csmith`): `csmith: 400 generated, 64 discarded, 336 agreed, 0
  differed, 0 UBError, 0 crashed, 0 refused, 0 timed out`, discarded `{"slow":46,"sanitizer":13,"ILP32":5}`, 480 s.
- Timing, both runs on CPU 15 at 3790–3796 MHz, the other reserved CPUs at most 0.7 % busy:
  - ctk-c (`ctkc`), the geometric mean over the 21 cells both runs have: −2.14 %. Changes of 5 % or more:
    - cubic 98.2 → 50.3 ms (−48.8 %): musl's `acos`, `cos`, `pow` (CTK-018 Step 11).
    - nettle-sha256 471.8 → 524.3 ms (+11.1 %): CTK-018 saw +16 % here and suggested musl's `memcpy`, which copies
      short blocks with a C loop. A hypothesis, still not profiled.
    - CoreMark 6930 → 6590 ms (−4.9 %), zbench 1863 → 1950 (+4.7 %), minver and statemate +3.6 %.
  - clang's modules (`ours`), the geometric mean over 19: +0.38 %. CoreMark +5.8 %, which CTK-018 traced to the module's
    layout (the same functions, other indices); aha-mont64 and cubic build now (compiler-rt), and failed at main
    (`undefined symbol: __multi3`, `__extenddftf2`).
  - Doom (`doom/doom`, freedoom2 DEMO1 timedemo, whole process): clang 876.6 ms, gcc 839.7, ours 1050.0, ctkc 1052.2.
    Relative to clang: gcc 0.96, ours 1.20, ctkc 1.20. CTK-019's `doom-timedemo-1` (939b312+, old library, no phase 4a
    optimizer): ctkc 1686 ms, 1.90×.

### What didn't work
- The first Csmith run shared its uu copy, `~/ctk-uu/libcdoom`, with `tools/bench/uu.sh libcdoom …`. That script
  rewrites the copy with `rsync --delete`, without node_modules, while Csmith spawns a node process per program. I
  stopped the campaign's process group (`kill -- -759166`, at 375/400) before its results could be trusted, and
  restarted it with its own copy (the script now says why).

### What I learned
- Doom is no slower in ctk-c's build than in clang's module on our backend (1052 against 1050 ms). The remaining gap
  to native clang is the Wasm backend's.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- nettle-sha256's +11 % (an open hypothesis since CTK-018).

### What should be done in the future
- Profile nettle-sha256's `memcpy` path.

### Code review instructions
- `various/13-timing-main-vs-branch.md`.

### Technical details
- `tools/bench/uu.sh` copies `libc/dist` when it exists (it is not excluded there), so the timed builds used the
  shipped library; that changes how the library is found, not the programs' code.

## Step 7: The full gate on the final tree

One `npm run gate -- full`, native only, on 885a23c. Its code is 2ac88e4's: Csmith and the timing ran on the same
code, and the commits after it only add docs. Every suite passed.

### Evidence and commits
- `gate full: PASS: 38 jobs on uu, bling, 90 records, 434145 passed, 9316 skipped; 6 min 43 s; tree 9065d992f817 (HEAD
  885a23c)`, run libc-doom-20261207-110441-beb1.
  - uu, packages: toolkit 36, mid 44, rv32 43.
  - uu, apps: c 197 + 197 (1 skipped: Doom's SDL2 test; uu has no SDL2, the laptop ran it in Step 2), query 36/4,
    tensor 31, typed 35, wasm 260.
  - uu, tools: bench 4, gate 31.
  - uu: spec v1 18830 and v2 52811 (native, native-checked, rt-native); c-testsuite native 219; torture native 1518;
    libc-test native 120; bench, 13 kernels in every build.
  - uu, real world and round trip: cjson 22 (ref 22), coremark 5 (5), doom 8 (9), embench 19 (19), lua 8 (5), quickjs
    8 (8), sqlite 4 (5), zlib 7 (7).
  - bling: test/apps/wasm 262; spec native, native-checked, rt-native; bench.
- The interpreter's and the RV32 emulator's suites were not run (native only by default).

### Noteworthy decisions or failures
- None in this run. The earlier failures are in their steps: the Csmith copy in Step 6, the board in Step 4.

### Remaining requirements and next action
- Nothing for this branch; the coordinator opens the PR. The open decisions are in the report: emulation libraries on
  by default, "user beats lib", 80 MHz, and publishing (the package question is decided).
