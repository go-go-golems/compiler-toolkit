---
Title: 'Diary: Doom on ctk-c'
Ticket: CTK-019
Status: active
Topics:
    - c-compiler
    - realworld
    - wasm
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-07T00:02:54.55790038-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: Doom on ctk-c

## Step 1: The brief, the code around it, the downloads pinned, and the plan

The coordinator gave me CTK-019 in the worktree `compiler-toolkit-wt/doom`, branch `ctk-019/doom`, from
`ctk-015/p3-c-to-mid` at 37eb0e8 plus the ticket commit b67018b. The goal is Doom (doomgeneric + Freedoom) built by
ctk-c: first proven correct with per-frame hashes of a timedemo against a gcc reference (rung 12 of CTK-011's ladder),
then playable in a browser, natively with SDL2, and on the PicoCalc. This step is reading, pinning the two downloads,
and writing the design doc (`design-doc/01-doom-on-ctk-c-the-plan.md`) before any code.

docmgr named the diary `01-diary-doom-on-ctk-c.md`; I renamed it to the brief's `01-diary-doom.md`.

### Prompt Context
**User prompt (verbatim):** "if i wanted to build a real doom that I can play, instead of just hashed timedemo, what
would you need? linker? real libc? is there a libc we could compile?" — and then: "and also start doom in another"
(start this work in its own worktree and agent, in parallel with CTK-018). Both quoted from the coordinator's brief,
which relays them.
**Assistant interpretation:** Build doomgeneric with ctk-c against ctk-c's own libc, with platform layers of ours; prove
the build with frame hashes of a Freedoom timedemo on every engine against gcc -O2; then make it playable on three
hosts (browser, native SDL2, PicoCalc), all through one import module `ctk_dg`.
**Inferred user intent:** A real, playable Doom compiled by the project's own C compiler, which doubles as the
ladder's first real-time, framebuffer program and shows the RV32 backend drawing on the board.
**Commit (code):** N/A (reading; the design doc is committed with this step)

### What I did
- Read AGENTS.md, apps/c/README.md, the real-world harness (`realworld.ts`, `manifest.ts`, `fetch.ts`, `build.ts`,
  `run.ts`), the coremark and lua manifests, CTK-011's plan (rung 12: "a timedemo's frame checksums against the
  reference build's"), `src/wasi.ts`, `src/native.ts`, `src/rv32emu.ts`, `native/wasi-host.c` (import lookup and
  main), `libc/src/crt1.c`, the P4 firmware's `wasmrt.c` header and `host/wasi.ts`, and gb-riscv32's PicoCalc
  drivers' headers (`lcd.h`, `kbd.h`, `sdcard.h`; `tools/gbrv.py put` uploads to the SD card at 6 Mbaud).
- Tools: gcc 13.3.0, clang 18.1.3, node v24.18.0, SDL2 2.30.0 (`pkg-config --modversion sdl2`), rust toolchains
  with rust-lld. `gcc -m32` does not link (no 32-bit multilib: `cannot find Scrt1.o`), so the gcc reference is LP64.
- Pinned the downloads (into the scratchpad first, then the harness's cache):
  - `git ls-remote https://github.com/ozkl/doomgeneric.git HEAD` → `e257a09527062bfb986b6e5e0780839b6cbd5b71`
    (2026-10-11, "Merge pull request #39 from yughias/compile-mingw"); its archive's sha256
    `26f8f60daa6c6e4d3c01e5eac9fb700d592dede803d13ac848154ff356b2a2e7`.
  - `gh api repos/freedoom/freedoom/releases/latest` → v0.13.0 (2024-01-29); `freedoom-0.13.0.zip` sha256
    `3f9b264f3e3ce503b4fb7f6bdcb1f419d93c7b546f4df3e874dd878db9688f59`, equal to the line in the release's signed
    `freedoom-0.13.0-CHECKSUM`.
- Extracted both into new empty directories and read doomgeneric's Makefile (`SRC_DOOM`), `doomgeneric.h/.c`,
  `doomgeneric_sdl.c`, `i_video.c` (`I_FinishUpdate`), `i_timer.c`, `i_system.c` (`I_Error`, `ZenityErrorBox`,
  zone size), `d_main.c` (`D_Display`'s wipe loop, `doomgeneric_Tick`), `g_game.c` (`G_DoPlayDemo`, `G_TimeDemo`,
  `G_CheckDemoStatus`).
- Listed the WADs' demo lumps with a script of mine (`python3 -I`, outside the extraction).

### Why
The plan has to fix three contracts before code: what the oracle hashes (and how the clock is made deterministic),
the import ABI the three hosts share, and how a browser drives a program whose `main` loops forever.

### What worked
- Freedoom's demos are vanilla v1.9 demos (first byte 109), which `G_DoPlayDemo` accepts:
  `freedoom2.wad` DEMO1: `[109, 2, 1, 3, 0, 0, 0, 0, 0, 1, 0, 0, 0]` (skill 2, MAP03, one player), 10670 bytes
  (≈2,664 tics); DEMO3 MAP22, one player, 11183 bytes; `freedoom1.wad` DEMO1 E1M6, one player, 28482 bytes
  (≈7,117 tics); DEMO2-4 of freedoom1 have three players in game (co-op recordings).

### What didn't work
- `gcc -m32 m32.c -o m32`: `/usr/bin/ld: cannot find Scrt1.o: No such file or directory` (and crti.o, -lgcc): no
  32-bit reference build on the laptop. The gcc reference is LP64; Chocolate Doom's code is meant to be 64-bit clean,
  and the clang wasm32 reference (ILP32, our library) is there too.

### What I learned
- doomgeneric's `D_DoomLoop` returns after setup; the platform's `main` calls `doomgeneric_Tick` in its own loop. A
  browser can therefore drive Doom tick by tick from exported functions, without JSPI.
- A timedemo ends with `I_Error("timed %i gametics in %i realtics (%f fps)")`, i.e. stderr and `exit(-1)`.
- `I_Error` calls `ZenityErrorBox` (`system("zenity --help …")`) unless `-nogui` is given: every run passes `-nogui`.
- `freedoom1.wad` is 28.8 MB and `freedoom2.wad` 28.8 MB: on the PicoCalc the WAD must come from the SD card.
- `I_GetTime` treats a clock reading of 0 as "no base yet", so the deterministic clock starts at 1000 ms.

### What was tricky to build
N/A (no code yet)

### What warrants a second pair of eyes
- The frame hash (FNV-1a over 32-bit pixel values) is weak against several compensating differences, but every
  single-pixel difference changes it (each step is a bijection of the state); the running digest is printed every
  100 frames, so a short run is checked against a prefix of the full run.

### What should be done in the future
- N/A

### Code review instructions
- Read `design-doc/01-doom-on-ctk-c-the-plan.md`.

### Technical details
- Archives in `$CTK_THIRD_PARTY/archives/` (default `../_third_party` beside the worktree):
  `doomgeneric-e257a09.tar.gz`, `freedoom-0.13.0.zip`.

## Step 2: D1 — the headless layer, the gcc reference, and why exact frame hashes needed a list of excluded frames

The manifest (`apps/c/realworld/doom/manifest.json`, rung 12) fetches both archives through the harness, and our
headless layer (`doomgeneric_ctk_headless.c`) hashes every frame with a deterministic clock. The gcc -O2 reference
(`scripts/01-reference.sh`) played freedoom2.wad's DEMO1 in 0.8 s — and then disagreed with itself from run to run. The
rest of this step is the hunt for why, which ended in a precise statement of what an exact oracle for Doom can be: every
frame is compared except the frames Doom draws from memory it never defined, and those are found mechanically by an
instrumented build of the reference (`scripts/02-overread-probe.c`), not chosen by hand.

### Prompt Context
**User prompt (verbatim):** (see Step 1)
**Assistant interpretation:** D1: pinned downloads, a headless platform layer, the gcc reference, the demos checked,
the oracle pinned.
**Inferred user intent:** An oracle that proves ctk-c's Doom frame for frame.
**Commit (code):** (this step's files are committed with Step 4's)

### What I did
- `realworld.ts fetch doom`: `sha256 ok` for both archives, extracted into `_third_party/doom-e257a09-freedoom-0.13.0/`
  (`0/` the engine, `1/` the WADs). The first try failed: `Error [ERR_MODULE_NOT_FOUND]: Cannot find package
  '@go-go-golems/ctk-mid' imported from …/apps/c/src/lower.ts` — the fresh worktree had no `node_modules`; `npm install`
  at the root fixed it.
- `doomgeneric_ctk_headless.c`: per frame `frame N tic T hash H` (FNV-1a over the 64,000 pixel values), `digest N D`
  every 100 frames, `final N D` at exit; clock `1000 + frames*1000/35 + slept` ms; options `-ctkframes`,
  `-ctkrealclock`, `-ctkdump` (PPM), `-ctkquiet`, and later `-ctkskip FILE`.
- `scripts/01-reference.sh build|run`: gcc -O2 natively into `$CTK_THIRD_PARTY/native/doom/gcc`, the manifest's flags
  added; `run NAME IWAD DEMO` in a fresh directory.
- First reference run: `exit 255, 2702 frames; final 2702 3e0dc524; timed 2664 gametics in 2703 realtics (34.495007
  fps)`. Three more runs of the same binary: `d2716ab8`, `85c4ba8c`, `503926a5`.

### Why
An oracle that differs from itself is no oracle; the differences had to be understood before comparing ctk-c to it.

### What worked
- The demos play on this engine: all eight (freedoom1 DEMO1-4, freedoom2 DEMO1-4) run to their end with the expected
  number of tics (e.g. freedoom2 DEMO1 `timed 2664 gametics`, freedoom1 DEMO1 `timed 7117 gametics`). Contact sheets of
  dumped frames (`various/reference-freedoom2-demo1-frames.png`, `…freedoom1-demo1-frames.png`) show the player
  moving through the level, picking things up ("PICKED UP A CLIP", "YOU GOT THE SHOTGUN", the blue keycard),
  fighting. The player dies near the end of both demos; a late desync would look the same, and there is no other
  engine here to compare with, but the hundreds of seconds before it play as a recording should. No demo of our own was
  needed.
- Every difference was explained (below), and gcc and clang (natively) agree on every frame outside the list.

### What didn't work
- **The first screen wipe.** `diff` of two reference runs: frames 1-28 differ. `cmp -l` of frame 1's dumps: 220 bytes
  differ (pointer-like runs at row 17). The timedemo's first wipe melts from `I_VideoBuffer`, which `I_InitGraphics`
  Z_Mallocs and never clears: zone leftovers, zone headers with pointers in them, so ASLR changes them. Fix: the layer
  clears `I_VideoBuffer` at the first `DG_GetKey` (called from `I_StartTic` before every `D_Display`; the buffer exists
  once `I_InitGraphics` ran).
- **Then one frame, 2112**, still varied: `frame 2112 tic 2074 hash b24368e2` against `… 212768e2` (only the high
  bytes: the last pixels). One pixel, (302, 99), in three runs: values 24, 114 and 170.
- **ctk-c against gcc**: ctk-c's build (no flags yet) ran all of DEMO1 natively, then `wasm trap: indirect call type
  mismatch` (exit 134), as did the clang wasm32 reference. Frame hashes: ctk-c against clang-wasm32 2 frames differ
  (1257, 2504); ctk-c against gcc 25 (162, 208, 607, 1257, 1394, 1403, 1440, 1445, 1449, 1451, 1582, 1583, 1592, 1614,
  1632, 1654, 1656, 1659, 1671, 1808, 1872, 1886, 2006, 2112, 2504). All eight demos: 7 to 74 differing frames each, the
  same tic counts and timed lines.
- The probe's first version caught 35 frames of DEMO1, which did not cover 162, 208, 607, 1257, 1872, 1886, 2006, 2504.
  gdb on the `-O0 -g` reference at frame 162 first looked at the wrong frame: `break DG_DrawFrame if frames == 161` stops
  *after* frame 162 is drawn (the counter is incremented in the function), so the watch saw frame 163. With `frames ==
  160` the two builds agree on the column parameters.
- `-fno-sanitize-recover=none`: `cc1: error: unrecognized argument to '-fno-sanitize-recover=' option: 'none'` (dropped).
- `03-oracle.sh` printed nothing the first time: `set -e -o pipefail` and `diff` exiting 1 on differences; `{ diff …
  || true; } | awk` fixed it.
- clang refused the manifest's flags: `clang: error: unknown argument: '-fwrapv-pointer'` (clang 18); the clang native
  build uses `-O2 -fwrapv` (`NOFLAGS=1`).

### What I learned
Doom draws some pixels from memory it never defined, and no two builds with different memory layouts can agree on them:
1. **Wall and sky columns past their texture's data.** `R_DrawColumn` reads `dc_source[(frac >> FRACBITS) & 127]`, up
   to 127 bytes from the column's start whatever the texture's height; near the end of a patch lump or a composite
   block that is past the block: zone headers, padding, the next block.
2. **Sprite posts.** At frame 162 the pixel (200, 157) is drawn twice in both builds: a wall (`yl 49 yh 167 tmid
   1117453`), then a sprite column (`yl 157 yh 167 tmid -1831667 iscale 25091`), whose first `frac` is -24, so the index
   is `-1 & 127 = 127`: 127 bytes past the post's start, past the sprite lump. gcc wrote 30 there, ctk-c 0 (gdb watch on
   the native engine, `__ctkw_f652` = R_DrawColumn).
3. **Composite holes.** Where no patch covers a composite texture's rows, the bytes keep what the zone held (STEP4,
   32×16, at frame 2112, the ASLR-dependent pixel).
4. **An index one past a table.** r_segs.c:257, `finetangent[angle]` with angle 4096 (UBSan: `index 4096 out of bounds
   for type 'fixed_t [4096]'`): whatever the compiler placed after the table (frames 294-298 of DEMO1).
clang natively (LP64) agrees with gcc on every frame but 1808 and 2112 (kind 3); clang wasm32 agrees with ctk-c on all
but 1257 and 2504 (pointer bytes: the zone is at 0xb3330 in ctk-c's build, 0x19f250 in clang's).

### What was tricky to build
- **The probe** (`scripts/02-overread-probe.c` + `.sh`) must not change Doom's sources, so it renames at compile time:
  r_data.c with `-DR_GetColumn=R_GetColumn_doom`, r_draw.c `-DR_DrawColumn=R_DrawColumn_doom`, z_zone.c
  `-DZ_Malloc=Z_Malloc_doom`, w_wad.c `-DW_CacheLumpNum=W_CacheLumpNum_doom`; the callers in the other files bind to
  the probe's wrappers, which call Doom's functions. The wrappers remember the block of the last `R_GetColumn` or
  `W_CacheLumpNum` (base, size); `R_DrawColumn` replays its loop's indexes and reports a read past the block's end;
  `Z_Malloc` fills each new block with `CTK_FILL` (0 or 255; frames whose hashes differ between the two read
  undefined bytes); all files are built with `-fsanitize=bounds` and the probe defines `__ubsan_handle_out_of_bounds`
  itself, since libubsan reports each source location only once and every occurrence is needed. `r_plane.c`'s reports
  (`index -1`/`320` of `byte [320]`: a visplane's `top[-1]`… which are the struct's pad bytes, written and read in
  Doom's own static memory) are left out.
- **The list** (`apps/c/realworld/doom/undefined/IWAD-DEMO.txt`, made by `scripts/03-oracle.sh`): the frames the probe
  flags with either fill, plus the frames whose hashes differ between the fills. The layer's `-ctkskip FILE` prints
  those frames as `frame* …` and leaves them out of the digest. DEMO1 of freedoom2: 57 of 2702 frames; all eight demos:
  13-88 frames each (0.3-1.4%). Every frame on which any two builds differed is in the list.

### What warrants a second pair of eyes
- Whether the list is complete for all future builds: it is computed from where Doom reads (a property of the program
  and the data, the same for every layout), not from which builds happened to differ; but a kind of undefined read the
  probe does not model (say, a sprite drawn by `R_DrawTranslatedColumn` in a co-op demo) would show up only as a
  difference. Today none does, on eight demos and four builds.

### What should be done in the future
- N/A

### Code review instructions
- `apps/c/realworld/doom/doomgeneric_ctk_headless.c`; the ticket's `scripts/01-reference.sh`, `02-overread-probe.c`,
  `02-overread-probe.sh`, `03-oracle.sh`; `various/oracle.tsv`.
- Reproduce: `realworld.ts fetch doom`, then `scripts/03-oracle.sh` (about 2 minutes on the laptop).

### Technical details
- gcc -O0 -g reference, frame 2112: `R_DrawColumn` from `R_RenderSegLoop` line 336 (bottom texture STEP4, width 32,
  height 16, composite block 512 bytes, column offset 272, `dc_source[0]`).
- `various/oracle.tsv` (gcc -O2 -fwrapv -fwrapv-pointer, with the lists):

| iwad | demo | frames | skipped | final | timed |
|---|---|--:|--:|---|---|
| freedoom1 | demo1 | 7155 | 87 | 02d42f92 | 7117 gametics in 7156 realtics (34.809250 fps) |
| freedoom1 | demo2 | 7127 | 23 | 7dde899d | 7089 gametics in 7128 realtics (34.808502 fps) |
| freedoom1 | demo3 | 6080 | 88 | 983ecf57 | 6042 gametics in 6081 realtics (34.775532 fps) |
| freedoom1 | demo4 | 3174 | 13 | b9589880 | 3136 gametics in 3175 realtics (34.570080 fps) |
| freedoom2 | demo1 | 2702 | 57 | a565931c | 2664 gametics in 2703 realtics (34.495007 fps) |
| freedoom2 | demo2 | 5482 | 29 | 157cb595 | 5444 gametics in 5483 realtics (34.751049 fps) |
| freedoom2 | demo3 | 2781 | 33 | f629b718 | 2743 gametics in 2782 realtics (34.509346 fps) |
| freedoom2 | demo4 | 4700 | 52 | 555c5364 | 4662 gametics in 4701 realtics (34.709637 fps) |

## Step 3: The undefined behaviour Doom has, and the flags and layer changes for it

ctk-c compiled all 69 engine files and our layer on the first try (`doom/doom: ctk-c 73357 bytes, 66478 lines, 1943
ms`), and the module ran the whole demo natively. The undefined behaviour showed in three places: a trap at exit on
every Wasm engine, and two `UBError`s on mid's interpreter, which checks the lowering's facts.

### Prompt Context
**User prompt (verbatim):** (see Step 1)
**Assistant interpretation:** Find each UB's line, confirm it with UBSan where it can, and build Doom as its authors
meant; don't edit Doom.
**Inferred user intent:** A correct build, with evidence, not a patched Doom.
**Commit (code):** (with Step 4)

### What I did
- **The exit trap.** `wasm trap: indirect call type mismatch` after the timed line, on ctk-c's native module and on the
  clang wasm32 reference. d_main.c:1513: `I_AtExit((atexit_func_t) G_CheckDemoStatus, true);` — a `boolean (void)`
  function called through `void (*)(void)`. Confirmed with clang natively, `-O1 -g -fsanitize=function`:
  `i_system.c:400:13: runtime error: call to function G_CheckDemoStatus through pointer to incorrect function type 'void
  (*)(void)'` (it also reports `A_Raise`, `P_MobjThinker` and `A_Look` called through `void (*)(void *, …)`: pointer
  parameter types only, the same Wasm signature, harmless). No compiler flag defines this call; Emscripten's
  `EMULATE_FUNCTION_POINTER_CASTS` would. Our layer instead registers two exit functions with Doom's own `I_AtExit` at
  the first `DG_SetWindowTitle` (from `D_DoomLoop`, after `D_DoomMain` registered Doom's); exit functions run newest
  first, so ours end the program as Doom would — `exit(-1)` after `I_Error` (run_on_error), `M_SaveDefaults(); exit(0)`
  after `I_Quit` — before the mismatched call. Exit codes are now 255 everywhere.
- **The interpreter, first UBError.** `UBError: i32.store: operand 1 is poison` after `ST_Init`. As CTK-015 phase 3
  did, I patched the toolkit's interpreter locally (packages/toolkit/src/ir.ts, around the `eval` call; restored from a
  copy afterwards, never committed) to print the op that makes poison from non-poison operands: `DBG poison made by
  i32.mul {"nsw":true} [536870912,6] … in P_SpawnPlayer` — p_mobj.c `mobj->angle = ANG45 * (mthing->angle/45);`. gcc's
  UBSan (`-O1 -g -fsanitize=undefined`): `p_mobj.c:833:25: runtime error: signed integer overflow: 6 * 536870912 cannot
  be represented in type 'int'`, the same at 702:25, and `p_enemy.c:801:11: … -2108807408 + -77594624`. Flag: `-fwrapv`.
- **Second UBError**, with -fwrapv: `DBG poison made by ptr.add {"inbounds":true} [286334,-2] … in R_StoreWallRange`:
  `ds_p->sprtopclip = lastopening - start;` and `maskedtexturecol = lastopening - rw_x;` point before `openings[]` and
  are indexed from `start` on (C11 6.5.6p8; UBSan does not check it). Flag: `-fwrapv-pointer`.
- With both, 60 frames on the interpreter (75 s) and on rv32emu (23 s) gave the same `final 60 dc6c7e48`.
- The gcc reference gets the manifest's flags too (`01-reference.sh` reads them); clang natively `-fwrapv` only.
- Every UB and layer change is a `workarounds` entry of the manifest with its evidence.

### Why
The facts ctk-c states (nsw, inbounds) are the C standard's; Doom relies on wrapping, as its authors' compilers did.

### What worked
- After the flags and the exit functions: ctk-c's native module, the clang wasm32 reference and gcc all exit 255 with the
  same `timed` line.

### What didn't work
- See above; the interpreter's `UBError` gives no C position (the mid file keeps none), hence the local patch.

### What I learned
- UBSan reports each source location once; to count occurrences per frame the probe overrides
  `__ubsan_handle_out_of_bounds`.

### What was tricky to build
- The exit functions must be registered after Doom's: `DG_Init` runs before `D_DoomMain`, `DG_SetWindowTitle` after it.

### What warrants a second pair of eyes
- `exit_after_quit` calls `M_SaveDefaults` itself: Doom's own exit list would have, but also `D_Endoom` and `StatDump`,
  which our layer skips (no ENDOOM screen, no `-statdump`).

### What should be done in the future
- A ctk-c option like Emscripten's `EMULATE_FUNCTION_POINTER_CASTS` (thunks for casts of a function to another
  function pointer type) would make the layer's exit functions unnecessary.

### Code review instructions
- `apps/c/realworld/doom/manifest.json` (`flags`, `workarounds`), the layer's `exit_after_*`.

### Technical details
- UBSan's other reports (shifts of negative values, which ctk-c treats as GCC does, without nsw on shifts; r_plane.c's
  pad bytes; finetangent[4096]) are listed in Step 2.

## Step 4: The user's decision — native only by default; rung 12 on native and V8; a v8 engine in the harness

While the interpreter was playing the whole demo in the background (about 50 minutes at 1.1 s a frame), the
coordinator relayed the user's decision: the rung runs natively by default; no interpreter or rv32emu runs unless asked.
I stopped the run (it was at frame 50). The rung's eight timedemos then passed natively and on V8 (ctk-c's module
emitted as Wasm, on node's WebAssembly), each equal to the gcc oracle and to the clang wasm32 reference.

### Prompt Context
**User prompt (verbatim):** "skip the rv32 emulator and interpreter unless explicitly requested", then "native only by
default" (relayed by the coordinator, 2026-12-07: "Doom's rung runs on native x86-64 only: frame hashes against the gcc
reference, plus V8 if it's cheap. No interpreter or rv32emu runs unless the user asks. … D5 (the PicoCalc) is
unaffected.")
**Assistant interpretation:** Native (and V8) runs for the rung; slow engines only on request; the board stays.
**Inferred user intent:** Spend time on what proves and ships Doom, not on hour-long emulator runs.
**Commit (code):** see the commit after this entry

### What I did
- Stopped my interpreter run (`pkill -f "child interp /tmp/…/scratchpad/ctkc-wrapv.mid"`, my own process only).
- The manifest has eight runs `timedemo-IWAD-DEMO`, `engines: ["native", "v8"]`, each with the WAD and its list of
  excluded frames copied in, `-ctkskip undefined.txt`, and the check: exit 255, stdout contains gcc's `final N D`,
  stderr contains gcc's `timed …` line, `reference: true` (stdout equal to clang wasm32's, `^frame\* ` and `^zone
  memory: ` lines ignored). A ninth run, `timedemo-freedoom2-demo1-300`, is for `--engines interp,rv32emu` when asked:
  `-ctkframes 300`, gcc's `digest 300 788f96db`.
- Harness: `Check.stderrContains` (manifest.ts, run.ts), and an engine `v8` (not in the default list): the program is
  emitted as Wasm once per program (`ctkc.v8.wasm`; with `--roundtrip` the same module), and a child process runs it on
  node's WebAssembly with the interpreter's WASI host and a MemFS (`runWasiV8` in run.ts).
- The WASI host moved out of `src/wasi.ts` into `src/wasi-host.ts` (no imports but types, so a browser can load it),
  with `jsImports(host)` for the JS API; `wasi.ts` re-exports it and keeps `runWasi`.
- Tests (`test/realworld.test.ts`): `judge: stderrContains …`; the tiny project's campaign now on v8 too; `the v8
  engine: exit codes through proc_exit, files in the run directory, and a trap`.

### Why
V8 is a fourth, independent engine at little cost, and it is the browser's engine family: D3 needs exactly this glue.

### What worked
- `realworld.ts run doom --engines native,v8` (53 s on the laptop, 4 jobs):

| run | native | v8 | ref (clang wasm32) |
|---|---|---|---|
| freedoom1 demo1 | pass, same | pass, same | pass |
| freedoom1 demo2 | pass, same | pass, same | pass |
| freedoom1 demo3 | pass, same | pass, same | pass |
| freedoom1 demo4 | pass, same | pass, same | pass |
| freedoom2 demo1 | pass, same | pass, same | pass |
| freedoom2 demo2 | pass, same | pass, same | pass |
| freedoom2 demo3 | pass, same | pass, same | pass |
| freedoom2 demo4 | pass, same | pass, same | pass |

  ("same": stdout equal to the reference's outside the excluded frames.) `node --test test/realworld.test.ts`: 8 pass.

### What didn't work
- N/A

### What I learned
- The harness's reference also runs the run meant for the slow engines (it runs every run); harmless (357 ms).

### What was tricky to build
- `jsImports`: the host's functions take an argument array and return a result array; the JS API passes arguments and
  takes one result, and i64 arrive as BigInts as the host expects.

### What warrants a second pair of eyes
- `runWasiV8` takes the memory from the export `memory`; ctk-c exports it, which other producers may not.

### What should be done in the future
- N/A

### Code review instructions
- `apps/c/src/wasi-host.ts` (moved, plus `jsImports`), `apps/c/realworld/run.ts` (`runWasiV8`, the child),
  `realworld.ts` (the v8 module), `manifest.ts` (`ENGINES`, `stderrContains`), the tests.
- `node --conditions=ctk-source --stack-size=4000 apps/c/realworld/realworld.ts all doom --engines native,v8`.

### Technical details
- Times per run (native, v8): 2.4-7 s and 4-10 s, including copying the 28.8 MB WAD into the run's directory.

## Step 5: D3 — the playable layer, and Doom in the browser at 35 tics/s

One module for every host: `doomgeneric_ctk.c` implements the six DG functions as calls of host functions in the
import module `ctk_dg` (init, draw_frame, sleep_ms, ticks_ms, get_key, set_title) and exports `doom_start`/`doom_tick`
for a host that may not block, plus `doom_frame` and `doom_state` for tests. `build.ts` compiles the manifest's program
`doom` with this layer in place of the headless one. The page runs ctk-c's module on the browser's WebAssembly with the
same WASI host as the interpreter (`wasi-host.ts`, served type-stripped), the WAD in its MemFS, a canvas and the
keyboard. Checked with Playwright: E1M1 at 35.0 tics/s, keys move, turn and fire, the menu opens, a timedemo runs to
Doom's `timed` line.

### Prompt Context
**User prompt (verbatim):** (see Step 1)
**Assistant interpretation:** D3: the browser host, verified with Playwright, not published.
**Inferred user intent:** Doom playable in a browser, from ctk-c's output.
**Commit (code):** see the commit after this entry

### What I did
- `apps/c/realworld/doom/doomgeneric_ctk.c`: the `ctk_dg` imports (`__attribute__((import_module("ctk_dg"),
  import_name(…)))`), the same two exit functions as the headless layer; `doom_start()` reads its arguments with
  WASI's `args_sizes_get`/`args_get` (as crt1.c does) and calls `doomgeneric_Create`; `doom_tick()` runs Doom's loop
  once when `I_GetTime()` moved (else returns 0 at once); `doom_frame()` once whatever the clock; `doom_state(i)`:
  gametic, gamestate, the player's x, y, angle, health. `main` loops forever, for blocking hosts.
- `apps/c/realworld/doom/build.ts`: `buildDoom(out, ['wasm'|'native'])` → `apps/c/out/doom/doom.{mid,wasm,so}`. ctk-c
  66471 lines in about 3 s; `doom.wasm` 377,921 bytes. Imports: `ctk_dg.*` and 16 WASI functions; exports `memory`,
  `__heap_base`, `doom_start`, `doom_tick`, `doom_frame`, `doom_state`, `_start`.
- `apps/c/realworld/doom/web/`: `serve.ts` (node `http`, 127.0.0.1:8019, serves only the page, `doom.js`,
  `wasi-host.js` = `stripTypeScriptTypes(wasi-host.ts)`, `doom.wasm`, and the two WADs from the harness's extraction),
  `index.html`, `doom.js` (canvas 320×200 shown at 4:3, keys → doomkeys.h codes, `requestAnimationFrame` →
  `doom_tick`, URL options `iwad`, `warp`, `skill`, `timedemo`, `args`).
- Playwright (MCP browser), the function now in `scripts/04-browser-check.js`:
  - title screen: the attract demo plays, 35.0 tics/s (`various/browser-title-demo.png`);
  - `?iwad=freedoom1.wad&warp=1+1&skill=3`: at gametic 71 the player is at x −27262976 (−416.0); ArrowUp held 1 s →
    x −10176468; ArrowLeft 0.5 s → angle 0 → 608174080; Control 0.3 s → ammo 50 → 49 (screenshot); 35.0 tics/s;
    Escape → the menu (`various/browser-e1m1-moved-menu.png`: start, after moving and firing, the menu);
  - `?iwad=freedoom2.wad&timedemo=demo1`: `timed 2664 gametics in 156 realtics (597.692322 fps)`, 2703 frames in 3267
    ms of the page's loop (827 frames/s; laptop, headless Chromium: indicative, not a benchmark).

### Why
- `doom_tick` instead of an asyncified `_start`: a browser may not block, and Doom's loop has no state to keep between
  ticks but its globals.

### What worked
- Everything above, first time; the same WASI host on four engines now.

### What didn't work
- The first timedemo reported `exited: 4294967295`: proc_exit's code arrives unsigned; the page now shows `code & 255`
  (255), as a process's exit status would be.
- Rerunning the whole check with the assertions (scripts/04-browser-check.js) failed to start:
  `Error: Browser is already in use for /home/manuel/.cache/ms-playwright-mcp/mcp-chrome-b04f4f1, use --isolated to
  run multiple instances of the same browser` — the shared Playwright browser was taken by another session after my
  runs; I did not close it. The checks it asserts are the ones that passed above, run without the asserts.
- A screenshot to the scratchpad was refused (`File access denied … is outside allowed roots`); screenshots go to
  `.playwright-mcp/` of the main repository, and are copied into `various/`.

### What I learned
- Doom's `timed` realtics count from `G_DoPlayDemo`, which runs inside `doom_start` (D_DoomLoop's first TryRunTics),
  so they include `I_InitGraphics` and the page's 50 ms pause: 156 realtics (4.46 s) against 3.27 s of frames. The
  page's frames per second is the better number.

### What was tricky to build
- Key repeat: the page drops `keydown` with `e.repeat`, so a held key is one press and one release, as Doom wants.
- A key pressed and released within one tic does nothing in Doom (both events are processed before the tic's command
  is built); the test holds keys for 300-1000 ms.

### What warrants a second pair of eyes
- `serve.ts` serves fixed paths only (no directory traversal possible); it binds 127.0.0.1.

### What should be done in the future
- Sound (`ctk_dg` has no audio import yet) and the mouse: optional, later.

### Code review instructions
- `apps/c/realworld/doom/doomgeneric_ctk.c`, `build.ts`, `web/serve.ts`, `web/doom.js`.
- Play: `node --conditions=ctk-source --stack-size=4000 apps/c/realworld/doom/web/serve.ts`, then open
  http://127.0.0.1:8019/ (freedoom1), `?iwad=freedoom2.wad`, `?warp=1+1&skill=3`.

### Technical details
- ctk_dg ABI: `init(i32 w, i32 h)`, `draw_frame(i32 ptr, i32 w, i32 h)` (XRGB8888 words), `sleep_ms(i32)`,
  `ticks_ms() -> i32`, `get_key() -> i32` ((pressed << 8) | doomkey, or −1), `set_title(i32 ptr, i32 len)`.

## Step 6: D4 — ctkc-doom, the native host with SDL2

The same module, compiled by apps/wasm's x86-64 backend, plays in a window: `ctkc-doom` is ctk-c's native WASI host
(`apps/c/native/wasi-host.c`) linked with `ctk_dg_sdl.c`, the `ctk_dg` imports on SDL2. The host got two weak hooks
(more imports; an exit hook), so ctkc-wasi is unchanged and SDL stays out of everything but this one program. Tested
with SDL's dummy driver only (no window on the desktop): freedoom2's DEMO1 timedemo to Doom's `timed 2664 gametics`, and
a scripted E1M1 where the player moves, turns and fires.

### Prompt Context
**User prompt (verbatim):** (see Step 1)
**Assistant interpretation:** D4: a native SDL2 host for the playable module; tests without windows; a command for the
user.
**Inferred user intent:** Play ctk-c's Doom as a native program on the desktop.
**Commit (code):** see the commit after this entry

### What I did
- `apps/c/native/wasi-host.c`: `ctkc_host_lookup` (weak; asked first for every import), `ctkc_host_exit` (weak;
  called by `proc_exit` before `_exit`), and `ctkc_host_mem`/`ctkc_host_instance` for the linked file.
- `apps/c/realworld/doom/native/ctk_dg_sdl.c`: window 960×720 (`CTKC_DOOM_SCALE`), an RGB888 streaming texture
  stretched to the window, SDL keys mapped as doomgeneric's own SDL port maps them, `SDL_GetTicks`/`SDL_Delay`, the
  title; closing the window exits 0. For tests: `CTKC_DOOM_STATS=1` (frames, ms, FNV-1a of the last frame at exit) and
  `CTKC_DOOM_SCRIPT` (key events at given frames, pushed as SDL events through the same mapping; `state` prints the
  module's `doom_state` through `ctkw_export`/`ctkw_call` from inside `draw_frame`; `quit`).
- `doom_state(6)`: the player's bullets (so a test can see a shot).
- `build.ts native` builds `doom.so` and `apps/c/out/native/ctkc-doom` (`cc … wasi-host.c ctk_dg_sdl.c $(pkg-config
  --cflags --libs sdl2) -lctkwasm`); `play.ts` hard-links the WADs into `apps/c/out/doom/root` (the host refuses
  symbolic links) and runs it.
- `apps/c/test/doom.test.ts` (skipped without the fetched WADs, SDL2 or cc).

### Why
- Weak hooks instead of a copy of the WASI host: one host, and the spec-test-like guarantees of `wasi-host.c` (pointer
  checks, `openat2` beneath the run directory) hold for Doom too.

### What worked
- `SDL_VIDEODRIVER=dummy CTKC_DOOM_STATS=1 play.ts --no-build --iwad freedoom2.wad -timedemo demo1 -nogui`: exit 255,
  `timed 2664 gametics in 181 realtics (515.138123 fps)`, `ctkc-doom: frames 2703 ms 7252 last 7d4da735` (laptop;
  not a benchmark).
- The script `20:state 20:+up 55:-up 60:state 60:+left 75:-left 80:state 80:+fire 90:-fire 140:state 140:+esc
  141:-esc 150:quit` on `-warp 1 1 -skill 3`: x −27262976 → −24123166 (forward), angle 0 → 188743680 (left), exit 0.
- `node --test test/doom.test.ts`: pass (26 s: build and both runs).

### What didn't work
- The first `CTKC_DOOM_STATS` used `atexit`, and printed nothing: the host's `proc_exit` ends the process with
  `_exit`. Hence `ctkc_host_exit`.
- `warning: implicit declaration of function 'ctkc_host_exit'` (used before its definition): a prototype added.

### What I learned
- Calling an export from inside a host function (re-entering the module) works on apps/wasm's runtime.
- Under the real clock the screen wipes' frame count depends on time (Doom's melt advances by elapsed tics), so the
  test asserts 2664 < frames ≤ 2703, not 2703.

### What was tricky to build
- N/A beyond the exit path above.

### What warrants a second pair of eyes
- `ctkc_host_exit` runs SDL_Quit inside `proc_exit`, while the module is mid-call; nothing returns to it afterwards.

### What should be done in the future
- Sound (SDL audio) and the mouse: optional.

### Code review instructions
- `apps/c/native/wasi-host.c` (the hooks), `apps/c/realworld/doom/native/ctk_dg_sdl.c`, `build.ts`, `play.ts`,
  `apps/c/test/doom.test.ts`.
- Play (opens a window): `node --conditions=ctk-source --stack-size=4000 apps/c/realworld/doom/play.ts` (Freedoom
  Phase 1), `… play.ts --iwad freedoom2.wad`, `… play.ts -warp 1 1 -skill 3`.

### Technical details
- Needs `libsdl2-dev` (pkg-config `sdl2`); the WADs come from `realworld.ts fetch doom`.
