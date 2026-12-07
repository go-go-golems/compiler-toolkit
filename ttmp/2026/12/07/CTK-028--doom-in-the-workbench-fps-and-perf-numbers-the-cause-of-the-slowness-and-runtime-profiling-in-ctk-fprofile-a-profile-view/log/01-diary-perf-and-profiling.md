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
