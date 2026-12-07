---
Title: 'Runtime profiling and Doom''s frame rate: design'
Ticket: CTK-028
Status: active
Topics:
    - workbench
    - performance
    - profiling
    - doom
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Why Doom felt slow in the workbench (the screen melt held the page thread), the fix (Doom on the runner worker, a performance overlay), and runtime profiling in ctk: -fprofile (a mid pass: counters of calls, blocks and time on every target), symbols for native profilers, a Profile view."
LastUpdated: 2026-12-07T12:47:47.263874771-05:00
WhatFor: ""
WhenToUse: ""
---

# Runtime profiling and Doom's frame rate: design

## 1. The question

The user: "workbench-full.html -> doom feels a bit slow when played, I would like to see fps and perf numbers. I
suspect maybe something in the rendering is wrong? in fact, can ctk add profiling instrumentation?" — and later: "btw
it should be useful for native backends as well if possible (I don't know much about instrumentation, maybe it doesn't
make sense to have it in the compiler itself for native work)".

So: measure Doom in the workbench, find what is wrong and fix it, show the numbers in the page, and give ctk runtime
profiling that serves the browser and native code alike.

## 2. What was wrong with Doom in the workbench

Measured from outside the page (headless Chromium, the built page, wrappers around the module's exports and imports;
the diary's Step 2):

- In play the page ran at 35 frames/s (Doom's own rate: one frame per tic, 35 tics/s) and spent about 1.2 ms of each
  28.6 ms frame in Doom (0.6 ms of game and rendering in Wasm, 0.3 ms converting the frame in JS, 0.07 ms
  `putImageData`). Neither the compiled code nor the rendering path was slow.
- Every **screen melt** (Doom's wipe between game states: a level's start, the menu to the game, each page of the title
  loop) froze the page for about 1.17 s. doomgeneric's `D_Display` runs the melt as a loop of its own
  (`d_main.c:311-328`: wait for the next tic with `I_GetTime`/`I_Sleep`, melt a step, `I_FinishUpdate`, until done).
  On the page's thread that loop never returns to the browser, so none of its frames is presented: the screen stops,
  then jumps. 1.43 million `sleep_ms` calls in 10 s of the title loop were that loop spinning.
- 35 frames/s on a 60 Hz display presents frames 16.7 and 33.3 ms apart: Doom's pacing, as natively.

**The fix** (apps/workbench `src/doom-worker.ts`, `src/runners.ts`): Doom runs on the runner worker. The worker calls
`doom_tick` on a timer set to Doom's next tic, converts each frame through the palette into an RGBA buffer and posts it
(a transfer); the page shows the latest frame at its next animation frame. A melt now blocks the worker only, and its
frames reach the screen (the worker cannot receive the page's buffers back inside the loop, so it makes new ones there).
After: the longest time between two frames on the canvas fell from ≥ 1170 ms to 38-44 ms; the page's thread spends
1.7 ms a second on Doom instead of 86. With `-timedemo` in the run's arguments the worker runs `doom_frame` as fast as it
goes and reports frames/s and the split.

**The overlay** ("perf", toggled, kept in localStorage): frames shown per second; frames Doom drew per second; tics per
second (35 is real time); ms per frame of Doom's own work, of the palette conversion, of `putImageData`, of waiting
inside Doom's loop, idle; frames dropped; animation frames per second; the longest single run of Doom's loop; the
compile settings (optimizer, target, Wasm size, profiling mode, traced functions).

## 3. Two kinds of profiling, and which serves what

| | compiler-inserted instrumentation (`-fprofile`) | sampling profilers on native code |
|---|---|---|
| what | counters added to the program by a mid pass | perf, callgrind, gdb, reading the binary's symbols |
| where it works | every target: Wasm in a browser and V8, x86-64 and AArch64 natively, RV32 (emulator, P4), mid's interpreter | native x86-64 and AArch64 (and valgrind) |
| gives | **exact** call counts, block counts and source lines; time per function from a clock | statistical time per function and instruction, call graphs, cache/branch events (perf) |
| costs | runs the instrumented program: memory traffic per counter, two clock calls per call (§4.4) | nothing in the program; needs symbols, line tables for lines; perf needs a permissive `perf_event_paranoid` (4 on our machines: blocked) |
| perturbs | yes: counters and clock calls change the code (a timed leaf is no longer a leaf) | little (sampling), or a lot (callgrind is a simulator) |
| best for | counts (which loop runs how often), the browser and the P4 where no sampler exists, comparing engines on the same counts | where native time goes, instruction by instruction, without changing the code |

Both are worth having. The counters live in the compiler because only the compiler sees blocks and source lines in
the optimized code, the same way on every target; native sampling needs nothing from the compiler but names, which it
now emits (§6). A third kind, a cycle-attributed profile from packages/rv32's P4 cycle model, would give the P4's
cycles per function without a board; it is mentioned as future work (§8).

## 4. `-fprofile`: the pass

`packages/mid/src/instrument/profile.ts`, `profileMid(ir, module, { mode })`, a plain pass over a mid module and its
module description (CTK-027 can wrap it as a toolkit pass). ctk-c applies it last, after the optimizer and dead-function
removal (`compileProgram`'s `profile` option), so it measures the optimized code; it runs before every backend, so
every target gets the same counters. Without the option nothing in the program changes.

### 4.1 What it counts

- `calls`: one 64-bit counter per function, incremented on entry. A function whose entry block is a loop header (tail
  recursion turned into a loop) gets a new entry block, so iterations are not counted as calls.
- `blocks`: also one per basic block, incremented where the block starts. The layout keeps each block's source lines
  (`file:line` and how many of its values come from each), so the counts map to C lines: a line's *executions* are the
  largest count of a block with code from it, its *work* is Σ count × values (a proxy for time). Inlined code keeps the
  callee's source positions (mid's inliner now copies them), so it maps to the callee's lines.
- `time`: also inclusive and self time per function. The pass adds an import `ctk_profile.clock() -> f64`
  (nanoseconds; an f64 so a browser's clock needs no BigInt) at the end of the imported functions, renumbering every
  defined function (`addFunctionImport`, as `removeDeadFunctions` renumbers). Entry saves the running "children"
  total, zeroes it and reads the clock; each `ret` reads it again, adds the difference to the inclusive time, the
  difference less the children's time to the self time, and passes the call's time up to the caller's total. A
  recursive function's inclusive time counts nested calls again (as gprof's); a call left by `longjmp` or `exit` is
  not timed; time inside an import (a host function) is its caller's self time.

### 4.2 Where the counters are

A region added at the end of memory 0's initial size: the minimum grows by the pages needed, the counters start at
the old end. The C library's first heap ends at the old end (`__heap_end`; dlmalloc's first segment is
`__heap_base..__heap_end`) and memory it grows later lies above the region, so nothing else writes there. 16 bytes of
header (the children total), then per function its counters, then the blocks'. Each counter is an `i64.load`,
`i64.add`, `i64.store` at a constant address.

### 4.3 Reading them

`readProfile(layout, bytes)` (`packages/mid/src/instrument/read.ts`, importable alone as
`@go-go-golems/ctk-mid/profile`) turns the region's bytes into a profile (`ctk-profile/1`: functions with calls and
times, blocks with counts and lines, lines with executions and work); `profileText` prints it. The engines:

- interpreter and RV32 emulator (`apps/c/src/run/{interp,rv32emu}.ts`): `WasiOptions.profile` gives the clock and puts
  the profile in the result;
- native (`apps/c/native/wasi-host.c`): `ctk_profile.clock` is `CLOCK_MONOTONIC`; `--profile-out FILE ADDR BYTES` writes
  the region when the program ends (proc_exit, `_start` returning, or a trap);
- browser (the workbench's runner worker, `src/profile-host.ts`): the clock is `performance.now()`; the counters go to
  the page at the end of a run, on Stop, and on Snapshot.

### 4.4 Its cost (laptop, rough)

Doom, freedoom1 DEMO1 (7156 frames). Browser: the workbench's worker timedemo, the loop's time (it includes a ~1.1 s
melt in real time). Native: ctkc-doom with SDL's dummy driver, the whole process (its SDL frame push is 0.5 ms a frame).

| mode | Wasm size | browser: loop ms | native: process ms |
|---|--:|--:|--:|
| none | 451,644 | 1299 | 5465 |
| calls | 463,951 | 1331 (+2%) | 5637 (+3%) |
| blocks | 726,335 | 1484 (+14%) | 6090 (+11%) |
| time | 843,969 | 26,227 (20×) | 8887 (+63%) |

Calls and blocks are cheap enough to leave on while playing. Timing is cheap natively (clock_gettime through the vDSO)
and expensive in a browser (each clock read is a call from Wasm into JS: about 170 ns), so in a browser it is for
finding where self time goes, not for measuring speed; its shares agree with the native profile's.

## 5. Where it shows

- **CLI** (`apps/c/src/cli.ts`): `-fprofile[=calls|blocks|time]`; with `--run` on any engine (interp, native, rv32emu)
  the profile is written to `-fprofile-out FILE` (default `PROGRAM.profile.json`) and the hottest functions, blocks and
  lines are printed on stderr; without `--run`, the Wasm is written as usual with its layout beside it
  (`FILE.wasm.profile-layout.json`) for any host to read.
- **Workbench**: Settings has "runtime profiling" (off, calls, blocks, time; `CompileSpec.profile`). A profiled run's
  counters reach the **Profile view** at its end, on Stop, or on Snapshot while it runs (Doom: after N seconds of
  play): hot functions (calls, self and inclusive ms and share when timed), hot blocks (count, values, work, lines) and
  hot lines (executions, work, a bar). A function opens its passes and IR when it is traced, else its code in the
  Output view; a line opens the Source view at that line. The Doom overlay shows the mode.

## 6. Native symbols

ctk-c's Wasm already carried a `name` section with every function's name: Chrome's profiler and DevTools show C names
(checked: a V8 CPU profile of the timedemo names all 133-140 Wasm functions in it, `R_DrawColumn` first). The x86-64
and AArch64 output named functions `__ctkw_f<index>` only, so perf, callgrind and gdb showed indices (CTK-023's
callgrind run named them from the program's map). The backends now emit, for each function, `.type` and `.size` and a
local alias with its name from the name section (`nameSymbols`, packages/backend/src/x64/module.ts): callgrind shows
`fib` and `h`. DWARF line tables are the next step (§8).

## 7. Measured comparison (laptop, rough; uu for timing)

Doom, freedoom1 DEMO1, 7156 frames, 7117 gametics. Doom's own "realtics" (1/35 s each) time the demo inside the
program; "ms" is the loop's or process's wall time.

| where | build | result | machine |
|---|---|---|---|
| the workbench page, worker timedemo (after the fix) | ctk-c wasm32 | 93-133 realtics; 1299-2656 ms of loop (incl. ~1.1 s of melts in real time) | laptop, loaded |
| CTK-019's standalone page, `?timedemo=demo1`, 3 rounds | ctk-c wasm32 | 110, 113, 125 realtics (0.276-0.336 ms/frame) | laptop |
| the same | clang wasm32 (-O2) | 111, 114, 117 realtics (0.279-0.302 ms/frame) | laptop |
| native, ctkc-doom (SDL dummy), process | ctk-c x86-64 | 188-197 realtics, 5.4-5.5 s | laptop |
| native, `tools/bench/uu.sh` (doom workload, 5 rounds, CPU 15) | clang -O2 | 922 ms | uu |
| | gcc -O2 | 871 ms | uu |
| | ours (apps/wasm from clang's Wasm) | 1093 ms (1.19× clang) | uu |
| | ctk-c | 1039 ms (1.13× clang; CTK-019 measured 1686) | uu |

In the browser ctk-c's Wasm runs as fast as clang's: V8's optimizing tier does what our native backend would have to.
Natively ctk-c is 1.13× clang on uu. On the laptop the native build's timedemo is slower than the browser's (about
190 against 110-130 realtics). Probably not the compiled code: ctkc-doom pushes each frame through SDL's palette
conversion and present (`I_FinishUpdate`, the largest self time in the native timed profile: 3.6 s of 8.9 s), which
the browser's demo loop skips, and uu's bench workload is the headless program. Not measured separately. Raw outputs: the ticket's `various/`.

## 8. Future work

- DWARF `.debug_line` from mid's source positions in the native backends, so perf annotate and gdb show C lines.
- A cycle profile from packages/rv32's P4 cycle model: cycles per function (and per block) of the RV32 image without a
  board; the cycle model already counts cycles per instruction.
- CTK-019's standalone page (`web/doom.js`) freezes in melts the same way; the same worker would fix it.
- Edge counts (instead of block counts) where a block's count is ambiguous; sampling in the browser through the
  JS Self-Profiling API.
