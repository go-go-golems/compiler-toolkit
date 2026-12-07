---
Title: 'Diary: perf and profiling'
Ticket: CTK-028
Status: active
Topics:
    - workbench
    - performance
    - profiling
    - doom
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-07T12:47:47.462937089-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: perf and profiling

Ticket CTK-028: why Doom feels slow in the compiler workbench, fps and performance numbers, and runtime profiling
instrumentation in ctk (a `-fprofile` pass on mid, the Wasm name section, a Profile view in the workbench, the CLI).
Worked in the worktree `compiler-toolkit-wt/perf` on branch `ctk-028/perf-profiling`, from `ctk-026/workbench` at
99e6a05 (PR #21, the workbench, open). Design: [../design-doc/01-runtime-profiling-and-doom-s-frame-rate-design.md](../design-doc/01-runtime-profiling-and-doom-s-frame-rate-design.md).

## Step 1: The request, the ticket, and what there is to read

The coordinator briefed this agent with the user's message and a task list: measure first (a performance overlay in
the workbench's Doom runner, the timedemo in the page, the same timedemo in CTK-019's standalone page, natively and with
clang's wasm32 build), then find and fix the cause, then add runtime profiling to ctk in four parts (name section,
a profiling pass on mid, a Profile view, the CLI). This step created the ticket and read the code involved.

### Prompt Context
**User prompt (verbatim):** "workbench-full.html -> doom feels a bit slow when played, I would like to see fps and perf numbers. I suspect maybe something in the rendering is wrong? in fact, can ctk add profiling instrumentation?"
**Assistant interpretation:** Measure Doom's frame rate and where each frame's time goes in the workbench, compare it
with the other hosts, fix what the page does wrong, and give ctk a runtime profiler (counts and optionally times per
function and block, read back by the host) that the workbench and the CLI both show.
**Inferred user intent:** Doom in the workbench should play as smoothly as it can, with numbers to prove it; and ctk
should be able to tell where a compiled program spends its time, so compiler work can be aimed.
**Commit (code):** N/A (ticket only)

### What I did
- Read `AGENTS.md`; `apps/workbench/src/runners.ts` (the Doom runner), `src/ctk.ts` (the adapter's compile and Wasm
  output), `build/projects.ts` (Doom's project: `optimize: true`, `trace: ['R_DrawColumn']`, CMAP256, -fwrapv),
  `build/build.ts`, `build/smoke.ts`, `build/cdp.ts`; `packages/workbench/src/page/{app,views}.ts` (the Run view),
  `workbench.css` (the canvas: `image-rendering: pixelated; width: 100%; max-width: 960px`);
  `apps/c/realworld/doom/{doomgeneric_ctk.c,build.ts,manifest.json,web/doom.js}`; CTK-019's diary Steps 5, 9-12.
- `docmgr ticket create --ticket CTK-028 …`, `docmgr doc add --doc-type design-doc …`, `docmgr doc add --doc-type log
  --title "Diary: perf and profiling"`; `npm install` in the worktree.

### Why
- The brief says measure first; the code reading is to know what to measure.

### What worked
- The workbench compiles Doom exactly as the CLI's `wasmBinary` does (`compileProgram` with the optimizer on, then
  `emitModule` on a clone and `encode`): the adapter's trace only observes. So the page's Wasm should be the CLI's.

### What didn't work
- N/A

### What I learned
- CTK-019 measured the standalone page's timedemo at 1931 frames/s on the laptop (Step 12), i.e. about 0.5 ms of game
  a frame: if that holds in the workbench, 35 tics/s should cost under 2% of a 60 Hz frame budget, and "slow" has to
  come from somewhere other than the game's code.
- `doom_tick` runs Doom's loop only when `I_GetTime()` moved; Doom's own loop (TryRunTics) runs as many tics as are
  due, so the game's speed holds when frames are late.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- N/A

### Code review instructions
- N/A

### Technical details
- Third-party sources: `compiler-toolkit-wt/_third_party` (shared by the worktrees).

## Step 2: Measuring Doom in the workbench as it was — 35 fps, and one frozen second per screen melt

Before changing anything, a script drives the built `workbench-full.html` in headless Chromium and measures Doom from
outside the page: an init script wraps `WebAssembly.instantiate` (timing every export and `ctk_dg` import call),
`putImageData`, and `requestAnimationFrame`. In real play (E1M1) the page ran at 35.0 fps and 35.0 tics/s with about
1.2 ms of a 28.6 ms frame used; Doom's own code is not slow. But every screen melt (Doom's wipe between game states: a
level's start, the menu to the game, each page of the attract loop) runs inside one `doom_tick` call, in a loop of
doomgeneric's own that busy-waits for each tic: 1.16-1.17 s in which the page's thread never returns, so the browser
shows nothing and the game seems to hang; the tic rate over 20 s of the title loop fell to 33.2/s for that reason.

### Prompt Context
**User prompt (verbatim):** (see Step 1). The coordinator added, mid-step, the user's: "btw it should be useful for
native backends as well if possible (I don't know much about instrumentation, maybe it doesn't make sense to have it in
the compiler itself for native work)" — with the brief to cover both compiler-inserted instrumentation (all targets)
and external sampling profilers on native code (symbols, perf/callgrind/gdb), and to say which serves what.
**Assistant interpretation:** Numbers first, from outside the page so they describe the page as the user ran it.
**Inferred user intent:** Know whether "slow" is the compiler's code, the page, or the rendering.
**Commit (code):** N/A (measurements; the script is committed with the ticket)

### What I did
- `npm run build -w apps/workbench -- --full` (dist/workbench-full.html, 19,630 KiB).
- `scripts/01-doom-perf.ts`: `play SECONDS` (compile Doom in the page, run it, measure a window after 1 s of warm-up),
  `wasm FILE` (the page's binary), `timedemo DEMO`.
- `node --conditions=ctk-source scripts/01-doom-perf.ts play 10 --run-args "-iwad freedoom1.wad -warp 1 1 -skill 3"`
  and `… play 20` (the title screen's attract loop).

### What worked
Laptop, headless Chromium (chrome-headless-shell 1254): rough numbers. The page's compile: optimizer on, `-fwrapv
-fwrapv-pointer`, trace `R_DrawColumn`; Wasm 451,644 bytes.

| measure | E1M1, 10 s | title loop, 20 s |
|---|--:|--:|
| rAF callbacks/s | 59.9 | 56.6 |
| frames drawn/s | 35.0 | 35.1 |
| tics/s (35 = real time) | 35.0 | 33.2 |
| doom_tick calls/s, ms/call | 59.9, 0.554 | 56.6, 1.516 |
| doom_tick durations <1 / 1-5 / 5-17 / 17-50 / >50 ms | 380/220/0/0/0 | 941/190/0/0/1 |
| longest doom_tick | 2.1 ms | 1170.7 ms |
| draw_frame (JS palette loop + hash + putImageData), ms/call | 0.283 | 0.215 |
| putImageData, ms/call | 0.071 | 0.054 |
| sleep_ms + ticks_ms calls/s | 0 + 340 | 71,429 + 71,731 |

A first 10 s window of the title loop: one doom_tick of 1160.9 ms, tics 31.4/s, 1.43 million `sleep_ms` calls
(`I_Sleep(1)`, which returns at once in a browser) — all of them in the melt's wait loop.

### What didn't work
- My first run never finished: the script printed nothing (its output went through `tail`) and did not exit. Cause:
  `cdp.ts`'s `page.eval` races each evaluation against a `setTimeout` of 600 s that is never cleared, so node stays
  alive for ten minutes after `Browser.close()`; `smoke.ts` ends with `process.exit`. My scripts now do too.
- `pkill -f 01-doom-perf.ts` returned exit 144: the pattern matched the shell running pkill itself. Killed by pid
  instead.

### What I learned
- The melt: `d_main.c:311-328`, `do { do { nowtime = I_GetTime(); tics = nowtime - wipestart; I_Sleep(1); } while
  (tics <= 0); … wipe_ScreenWipe(…); I_FinishUpdate(); } while (!done);` — a blocking loop that draws each frame
  itself; on a page's thread none of those frames is ever presented.
- In play the page spends about 0.67 ms a frame in Doom's Wasm and 0.28 ms in draw_frame: 3% of the frame budget.
- 35 tics/s on a 60 Hz display presents frames 16.7 and 33.3 ms apart, irregularly: Doom's own pacing, the same
  natively; not a fault of the page.

### What was tricky to build
- Measuring the old page without changing it: the init script (`Page.addScriptToEvaluateOnNewDocument`) wraps the
  instance's exports and the import object before the runner sees them.

### What warrants a second pair of eyes
- Headless Chromium's rAF ran at 53-60/s; a real display's rate (and a laptop's power state) will differ.

### What should be done in the future
- N/A (cdp.ts now clears its eval timer: fixed in this step).

### Code review instructions
- `scripts/01-doom-perf.ts`.

### Technical details
- Raw outputs: `/tmp/ctk028-play-before*.txt` (copied into the ticket's `various/` at the end of the step's commit).

## Step 3: The comparison, the cause, and Doom on a worker with a performance overlay

The same timedemo (freedoom1 DEMO1, 7156 frames) in CTK-019's standalone page with ctk-c's Wasm and with clang's
wasm32 -O2 build of the same program: in Chromium the two are equal within the laptop's noise (0.28-0.34 against
0.28-0.30 ms a frame; V8's optimizing tier compiles both). Our Wasm is not what makes Doom slow in a browser. The
cause is the one Step 2 measured: Doom's screen melt blocks the page's thread for 1.17 s each time. The fix moves Doom
into the runner worker. The page now only shows frames the worker posts, at its own animation frames, and draws a
performance overlay. During a melt the screen now changes at least every 38-44 ms, where before nothing changed for
1167 ms.

### Prompt Context
**User prompt (verbatim):** (see Step 1)
**Assistant interpretation:** Fix the measured cause in the runner; add the HUD and an in-page timedemo; compare hosts.
**Inferred user intent:** Doom that plays smoothly in the workbench, with numbers on screen.
**Commit (code):** see the commit after this entry

### What I did
- `scripts/02-standalone-timedemo.ts`: builds ctk-c's playable `doom.wasm` (build.ts) and clang's (the harness's
  `buildRef` with the playable layer, CMAP256), serves CTK-019's page with either, runs `?timedemo=demo1` 3 times each.
- `apps/workbench/src/doom-worker.ts` (new): Doom's host in the runner worker. `doom_tick` on a timer set to Doom's
  next tic (from its own clock's base, the first `ticks_ms`); with `-timedemo`, `doom_frame` as fast as it goes.
  `draw_frame` hashes the frame and converts it through the palette into an RGBA buffer lent by the page (two in
  flight), posted as a transfer. `sleep_ms` waits for real (a busy wait), so waiting is measured. Stats every 500 ms.
- `apps/workbench/src/runners.ts`: the Doom runner starts the worker, forwards keys, shows the latest frame at each
  animation frame (`putImageData` of an `ImageData` over the transferred buffer, then the buffer goes back), counts
  dropped frames, and draws the HUD: fps shown, frames drawn/s, tics/s against 35; ms per frame of Doom's own work, the
  conversion, `putImageData`, waiting and idle; frames dropped; rAF/s; the longest single run of Doom's loop; the compile
  settings (optimizer, target, Wasm size, profile, trace). A "perf" button toggles it (kept in localStorage). With
  `-timedemo` in the run's arguments the terminal gets the frames/s and the split.
- `apps/workbench/src/run-worker.ts`: mode `doom`.
- `apps/workbench/build/cdp.ts`: the eval timer is cleared (Step 2's hang).
- `apps/workbench/build/build.ts`, `src/page.ts` (the coordinator, from PR #21's vault report): About's sizes applied
  the base64 3/4 factor to the inline page script too (87 KiB shown as 65 KiB "gzip"), and the 66 KiB inline stylesheet
  was not listed. The script and the stylesheet are now `inline: true`, shown "inline, unpacked"; blobs "gzip".
- Merged `ctk-026/workbench` at 4db7041 (PR #21's review fixes) and 7cfa35f (docs).

### Why
- A worker, not a change to Doom: the melt is doomgeneric's own blocking loop (d_main.c), and CTK-019 keeps Doom's
  files unchanged. On a worker the loop blocks nothing the user sees; its frames still go out by postMessage.
- Frames converted in the worker: the page's thread does a `putImageData` of 0.05-0.08 ms and nothing else.

### What worked
Laptop, headless Chromium; rough. Load average was 7-12 during these runs (other agents' tests on the same laptop).

| freedoom1 DEMO1 timedemo, 7156 frames | ms/frame (frames/s) | Doom's `timed` line |
|---|--:|---|
| standalone page, ctk-c Wasm (3 runs) | 0.288 / 0.336 / 0.276 (3468 / 2977 / 3625) | 113 / 125 / 110 realtics |
| standalone page, clang wasm32 -O2 (3 runs) | 0.279 / 0.302 / 0.291 (3587 / 3316 / 3432) | 111 / 117 / 114 realtics |
| workbench, before (main thread) | (no timedemo mode: doom_tick ran one tic per 1/35 s) | — |
| workbench, after (worker; 3 runs, loaded laptop) | 0.583 / 0.359 / 0.854 | 186 / 129 / 253 realtics |

| play, 20 s of the title loop | before | after |
|---|--:|--:|
| frames shown/s | 35.1 | 35.0 |
| longest time between two frames put on the canvas | ≥ 1170 ms (the page's thread was held) | 38.4 ms |
| page-thread time in Doom per second | 85.7 ms (doom_tick) | 1.7 ms (putImageData) |

- E1M1 after: 35.0 fps, 35.0 drawn/s, HUD split game 1.1 ms, convert 1.3 ms, put 0.11 ms, idle 26 ms a frame; 0
  dropped; the longest gap 43.8 ms.
- `npm test -w apps/workbench`: pass 16, fail 0 (both modes). `npm run smoke -w apps/workbench`: all passed, served
  and from file:// (Doom runs: 23 frames, hash 3867676485, not exited).
- The page's Wasm and the CLI's differ by 312 bytes (451,644 against 451,956): the same compile; the source paths
  differ (`/ctk/…` in the page).

### What didn't work
- First worker version: the melt still showed nothing for 1166.8 ms. The worker posts a frame only into a buffer the
  page gave back, and inside the melt the worker never returns to its event loop, so the buffers never came back.
  Now a frame drawn inside a run of Doom's loop longer than a tic gets a new buffer. The same held for a timedemo
  (2 frames shown): its frames now go at most 60 a second, in new buffers.
- The first timedemo results lacked the frames/s: the worker posted `{exit}` before `{timedemo}` and the page
  terminated the worker on the exit. The result now goes first.

### What I learned
- In a browser ctk-c's Doom is as fast as clang's: V8's optimizing compiler takes care of what our backend would have
  to do natively (CTK-019 on uu: ctk-c 1.9× clang natively).
- The in-page timedemo after the change is slower than the standalone page on this loaded laptop, and noisier. Not
  explained yet; repeat on a quiet machine (Step 5's table).

### What was tricky to build
- A worker inside a blocking loop cannot receive messages: anything the page sends back (buffers, keys) waits until
  Doom's loop returns. Keys do not matter during a melt; buffers did.

### What warrants a second pair of eyes
- `sleep_ms` busy-waits in the worker (no SharedArrayBuffer for Atomics.wait in a page from file://): one core is busy
  during melts and Doom's waits; play otherwise sleeps on a timer.
- The HUD's `game` is the time inside doom_tick less the conversion and waits: it includes the hash of each frame
  (the tests' frame hash), about 0.05 ms.

### What should be done in the future
- CTK-019's standalone page (`web/doom.js`) has the same freeze during melts; the same worker would fix it.

### Code review instructions
- `apps/workbench/src/doom-worker.ts`, `src/runners.ts` (startDoom), `src/run-worker.ts`, `build/build.ts`.
- `npm run build -w apps/workbench -- --full`, open `dist/workbench-full.html#doom`, Compile, Run; "perf" toggles the
  overlay. Timedemo: Settings → run arguments `-iwad freedoom1.wad -timedemo demo1 -nogui`.

### Technical details
- Raw outputs in `various/`: `play-*.txt`, `page-timedemo-demo1.txt`, `standalone-timedemo-demo1.txt`.

## Step 4: The name section, and a V8 CPU profile of the timedemo

Before adding anything I checked what profiling the browser already gives: ctk-c's Wasm carries a `name` section
(674 function names for Doom), so Chrome's profiler should name C functions. A V8 CPU profile of the runner worker
during the in-page timedemo (`scripts/03-cpu-profile.ts`, attaching to the worker through CDP's auto-attach, stopping
at 6000 frames) confirmed it.

### Prompt Context
**User prompt (verbatim):** see Step 1 (and Step 2 for the native-backends addition).
**Assistant interpretation:** item 4(a) of the brief: the Wasm name section first.
**Inferred user intent:** C names wherever Doom's time is shown.
**Commit (code):** N/A (measurement only)

### What I did
- `scripts/03-cpu-profile.ts --page /tmp/ctk028-nomin/workbench-full.html` (an unminified build, so the page's own
  functions have names too).

### Why
- If the browser's profiler already named functions there was nothing to build for 4(a) but a check.

### What worked
- 140 of 140 Wasm functions in the profile named. Self time: R_DrawColumn 12%, R_DrawSpan 4%, R_RenderSegLoop 3.8%.
  Before the hash fix of Step 3, `performance.now` (the melt's busy wait) took 35% and `draw_frame` 18.5%.

### What didn't work
- First attach: "Session with given id not found" (the worker had already exited); now it stops at 6000 frames.

### What I learned
- The name section serves the browser; native output had no names (Step 7).

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- N/A

### Code review instructions
- `scripts/03-cpu-profile.ts`.

### Technical details
- N/A

## Step 5: -fprofile — a mid pass, its readers, the engines, the CLI

The compiler-inserted profile: `packages/mid/src/instrument/profile.ts`, `profileMid(ir, module, { mode })`, applied by
ctk-c after the optimizer when `CompileOptions.profile` is set. Three modes: `calls` (a counter per function),
`blocks` (also a counter per basic block, with the block's source lines), `time` (also inclusive and self time per
function from an imported clock). The counters live in a region added at the end of memory 0's initial pages;
`readProfile(layout, bytes)` (`instrument/read.ts`, IR-free, `@go-go-golems/ctk-mid/profile`) reads them. The design
doc §4 has the details.

### Prompt Context
**User prompt (verbatim):** see Step 1; the coordinator's addition: "btw it should be useful for native backends as
well if possible (I don't know much about instrumentation, maybe it doesn't make sense to have it in the compiler
itself for native work)" (quoted in Step 2).
**Assistant interpretation:** 4(b) and 4(d): the pass, tests on interp/native/browser, the CLI writing a profile file.
**Inferred user intent:** know where Doom's time goes, on every target, from ctk itself.
**Commit (code):** see Step 8.

### What I did
- The pass (mid), `readProfile`/`profileText`, `addFunctionImport` (adds `ctk_profile.clock` and renumbers functions,
  as `removeDeadFunctions` does).
- mid's inliner now copies a callee's source positions onto the inlined values (it had dropped them: inlined loops
  had no lines).
- Engines: interp and rv32emu take `profile: layout` and return `profile`; the native WASI host has the clock
  (`CLOCK_MONOTONIC`) and `--profile-out FILE ADDR BYTES`.
- CLI: `-fprofile[=calls|blocks|time]`, `-fprofile-out FILE`; with `--run` it prints the top functions/blocks/lines and
  writes `PROGRAM.profile.json`; without, it writes the layout beside the Wasm.
- Tests: `packages/mid/test/profile.test.ts` (5: exact counts, the time arithmetic with a fake clock, an entry-loop
  function, renumbering, refusal without memory) and `apps/c/test/profile.test.ts` (5: each mode on interp, V8, rv32emu
  with equal output and equal counts; no import without the flag; native via the host, equal to interp).
- The clock first returned an i64; I changed it to an f64 of nanoseconds, so a browser's clock is
  `performance.now() * 1e6` with no BigInt per call. In the interpreters an f64 host result is its bits as a BigInt.

### Why
- Counters in the compiler give exact counts and C lines on every target (the P4 and the browser included, where no
  sampler exists); native sampling only needs names (Step 7).

### What worked
- Both checks modes: mid 60/60, the new tests 5/5 and 5/5.
- Doom native (`scripts/04-native-profile.ts`), whole timedemo process, laptop: none 5465 ms, calls 5637, blocks 6090,
  time 8887. In the page (`01-doom-perf.ts timedemo demo1 --profile MODE`): none 1299 ms, calls 1331, blocks 1484,
  time 26,227 (each clock read is a call into JS). Raw: `various/page-profile-cost.txt`, `various/native-profile-doom.txt`.
- The hottest line in every mode is `r_draw.c:139` (R_DrawColumn's loop: 317,864,166 executions, 24.5% of the work).
  The native and browser time profiles agree on the order: R_MakeSpans, R_DrawPlanes, R_DrawColumn, R_RenderSegLoop.

### What didn't work
- verify-mid: "passes 2 arguments to head, which has 0 parameters": I inserted counters before a block's `arg`
  values; `firstOf` now skips them.
- `TypeError: Cannot convert 10 to a BigInt` in mid's test after the f64 change: an f64 host result is its bits.
- The native Doom build in a fresh checkout: "cannot find -lctkwasm"; `realworld/doom/build.ts` builds the SDL host
  (and the runtime) first now.
- `zsh` did not split `$m` in `for m in "" "--mode calls"`: the first native run built four plain programs; rerun.

### What I learned
- Doom's time in native ctk-c's time profile puts `I_FinishUpdate` (SDL's dummy present plus the palette copy) first:
  3.6 s of 8.9 s. In the page it is the worker's conversion, outside the Wasm.

### What was tricky to build
- The region must be where nothing else writes: at the old end of memory 0's initial size, the minimum bumped;
  wasi-libc's dlmalloc takes `__heap_base..__heap_end` (the old end) first and grows above.
- Self time: a running "children" total in the header, saved and zeroed at entry, restored plus the call's time at
  each return.

### What warrants a second pair of eyes
- A recursive function's inclusive time counts nested calls again (gprof's convention); `longjmp`/`exit` skip the
  return bookkeeping.
- Programs without their own memory 0 are refused.

### What should be done in the future
- Hand the pass to CTK-027's `tk.instrument` as a toolkit pass (it is a plain function of module and IR).

### Code review instructions
- `packages/mid/src/instrument/{profile,read}.ts`, `packages/mid/src/opt/inline.ts`, `apps/c/src/index.ts`,
  `apps/c/src/run/{profile,interp,rv32emu,wasi-host}.ts`, `apps/c/native/wasi-host.c`, `apps/c/src/cli.ts`.
- `node --conditions=ctk-source --test packages/mid/test/profile.test.ts`, `... apps/c/test/profile.test.ts`.
- `ctk-c -fprofile=time --run native prog.c`.

### Technical details
- Counter: `i32.const addr; i64.load; i64.const 1; i64.add; i64.store` (offset in the attrs, align 3).

## Step 6: The Profile view, snapshots, and the overlay's mode

The workbench: Settings → "runtime profiling" (off, calls, blocks, time), stored as `compile.profile`. The runner
worker gives the program the clock and posts the counters at the end, on Stop and on Snapshot; the page reads them
(`readProfile`) into `S.profile`, which the Profile view shows: functions, blocks, lines, with bars; a function opens
its passes (traced) or its output, a line opens the source. Doom's overlay shows the mode.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** 4(c).
**Inferred user intent:** see where Doom's time goes inside the page, mapped to C.
**Commit (code):** see Step 8.

### What I did
- packages/workbench: `RunProfile`, `CompileSpec.profile`, `RunContext.profile/setProfile`, `RunSession.snapshot`,
  `State.profile`, `V.profile`, a 'profile' tab in the workbench and run layouts, the Settings select.
- apps/workbench: `src/profile-host.ts`, the clock and counters in `run-worker.ts` and `doom-worker.ts`, `profileFrom`
  in `runners.ts`, `ctk.ts` passes `profile` and returns the layout with the Wasm output.
- `scripts/01-doom-perf.ts --profile MODE` prints the view's data; the smoke test compiles `loops` with block counts
  and checks the profile reaches the view (`served: a profiled run's profile: {"fns":15,"lines":290,"top":"/loops.c:27"},
  15 rows in the Profile view`).

### Why
- The workbench is where the user plays Doom.

### What worked
- Doom's in-page block profile after the timedemo: R_MakeSpans 13,694,107 calls, R_DrawColumn 10,634,192, top line
  `r_draw.c:139` 24.5% of the work: the same counts as native.

### What didn't work
- One smoke check failed once on the loaded laptop: `FAIL served: Run then compiles the edit: ["running hello (30 KiB
  of Wasm)"]` (a 60 s wait for the edited program's output; it passed before the profiling work). Rerun in Step 8.

### What I learned
- N/A

### What was tricky to build
- Stop must snapshot before terminating the worker: stop() asks for the counters and finishes 300 ms later.

### What warrants a second pair of eyes
- The time mode in a browser is 20× slower for Doom (the clock is a JS call); the view's help text says so.

### What should be done in the future
- Per-line heat in the Source view's gutter.

### Code review instructions
- `packages/workbench/src/page/views.ts` (`V.profile`, Settings), `apps/workbench/src/runners.ts` (`profileFrom`).

### Technical details
- N/A

## Step 7: Native symbols for perf, callgrind and gdb

The x86-64 and AArch64 output named every function `__ctkw_f<index>`; callgrind showed indices (CTK-023 renamed them by
hand). `nameSymbols` (packages/backend/src/x64/module.ts) now emits, per function, `.type`/`.size` and a local alias
with its C name from the module's name section, skipping names that clash with C entry points or the runtime.

### Prompt Context
**User prompt (verbatim):** see Step 2 (the native-backends addition).
**Assistant interpretation:** make external profilers show C names, symbols first.
**Inferred user intent:** native profiling without the compiler's counters.
**Commit (code):** see Step 8.

### What I did
- x64 and a64 module writers: `pre`/`post` lines around each function.
- Checked with a small program: `nm -S p.so` lists `fib`, `h` beside `__ctkw_f6` with sizes; `valgrind
  --tool=callgrind` then `callgrind_annotate`: `163,502 (34.25%)  ???:fib'2 [/tmp/ctk028-t/p.so]`, `3,000 ( 0.63%)
  ???:h`.

### Why
- perf is blocked here (`perf_event_paranoid` 4), callgrind works; gdb's `bt` uses the same symbols.

### What worked
- As above. The aliases are local (`t`), so they do not interpose anything.

### What didn't work
- My first `nm` check ran before the .so was rebuilt and listed no names.

### What I learned
- N/A

### What was tricky to build
- Names that are also exported C entry points (`cExports`) keep only the entry's global symbol.

### What warrants a second pair of eyes
- Code generation is unchanged (symbols only); Csmith in Step 8 checks it.

### What should be done in the future
- DWARF `.debug_line` from mid's positions; a cycle profile from packages/rv32's P4 model.

### Code review instructions
- `packages/backend/src/x64/module.ts` (`nameSymbols`), `packages/backend/src/a64/module.ts`.

### Technical details
- N/A

## Step 8: Commits, main merged, workbench-core.html, the comparison on uu, the gate and Csmith

The work went in as four commits (52506ff -fprofile; e06f6a3 native symbols; 57ce7e1 the Profile view and
workbench-core.html; cd97d83 the ticket), then `origin/main` (0f36cec, PR #21 merged with #22 and the gc-roots fix)
was merged in (8e28791), then apps/c's docs (two commits, c7c2754 last). The coordinator asked for
`workbench-core.html` on this branch: `build.ts --core` writes it; it is **1502 KiB** (the compiler, libc 1040 KiB
packed, the six examples), and the smoke test opens it from file:// and compiles and runs hello.

### Prompt Context
**User prompt (verbatim):** see Step 1. The coordinator, relaying the user ("you can work as you want, and merge PRs
once you address their code review comments"): merge origin/main; keep -fprofile a plain pass CTK-027 can wrap; add
workbench-core.html; one gate on the final tree.
**Assistant interpretation:** finish, merge, gate once.
**Inferred user intent:** a PR against main the coordinator can open and merge.
**Commit (code):** 52506ff, e06f6a3, 57ce7e1, cd97d83, 8e28791 (merge), c7c2754.

### What I did
- Merge conflicts in `apps/c/src/index.ts` and `packages/mid/src/index.ts` (main's gc-roots pass beside the profile
  pass): kept both; the profile pass runs after `keepGcRoots`, last.
- uu: `OUT=/tmp/ctk028-uu tools/bench/uu.sh perf doom-ctk028-1 --workloads doom --builds gcc,clang,ours,ctkc --rounds 5`
  (commit 7aa156b+, CPU 15, 3791-3794 MHz): clang 922 ms, gcc 871, ours 1093, ctkc 1039 (1.13× clang).
- Smoke, all passed (`various/smoke-c7c2754.txt`), the flaky "Run then compiles the edit" of Step 6 included.
- Csmith (CTK-011's 40-csmith.ts), seeds 28000-28149 without profiling: `150 generated, 21 discarded, 129 agreed, 0
  differed, 0 UBError, 0 crashed, 0 refused, 0 timed out`. With `CTK_CSMITH_PROFILE=blocks` (added to the script),
  seeds 28200-28299: `100 generated, 11 discarded, 89 agreed, 0 differed, 0 UBError, 0 crashed`.
- Gate: `npm run gate -- affected --base origin/main --dry-run` selected 43 of the full gate's 53 suites (all
  workspaces touched reach apps/wasm and tools/bench), so that run is the final gate:
  `gate affected: PASS: 43 jobs on uu, bling, 104 records, 435107 passed, 9315 skipped; 43 min 45 s; tree
  e85f63cdfbd5 (HEAD c7c2754)`.

### Why
- The coordinator's gate rule: one gate selecting everything, on the final tree; later changes are ticket documents
  only (this diary, the design doc's tables, the Csmith script's env variable).

### What worked
- Everything above.

### What didn't work
- `ctk-c -fprofile=time --run native p.c`: "ENOENT ... open '/tmp/ctk028-t/native'" — the engine is `--engine native`;
  the docs said `--run native`, fixed in c7c2754.
- A monitor of mine used `pgrep -f` with the gate's command line in its own command: it would have matched itself;
  stopped and replaced by the gate's own completion notice.

### What I learned
- ctk-c's native Doom on uu went from 1686 ms (CTK-019) to 1039 ms: the optimizer work since.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- workbench-core.html leaves out the SQLite and Doom projects entirely; CTK-026's task also wanted them loadable from
  beside the page, which is not done (noted on the ticked task).

### What should be done in the future
- See the design doc §8: DWARF lines, a P4 cycle profile, the standalone page's melt freeze.

### Code review instructions
- `git log 7aa156b^..HEAD`; the gate record `tools/gate/out/runs/perf-20261207-184701-ea34.json`.

### Technical details
- Raw: `various/doom-ctk028-1.{md,csv,state.txt}`, `various/csmith-*.txt`, `various/gate-affected-c7c2754.txt`.
