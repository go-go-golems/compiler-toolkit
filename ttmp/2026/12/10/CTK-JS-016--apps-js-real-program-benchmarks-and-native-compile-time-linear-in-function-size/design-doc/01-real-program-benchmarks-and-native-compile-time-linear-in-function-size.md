---
Title: Real-program benchmarks, and native compile time linear in function size
Ticket: CTK-JS-016
Status: active
Topics:
    - compiler
    - javascript
    - benchmarks
    - backend
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - tools/bench-js/js.ts
    - tools/bench-js/render.ts
    - tools/bench-js/bench.ts
    - .gate.d/35-suites-bench.ts
    - .gate.d/02-data.ts
    - apps/js/ladder/manifest.json
    - apps/js/src/engines.ts
    - packages/backend/src/common/regalloc.ts
    - packages/backend/src/x64/module.ts
    - packages/backend/src/common/layout.ts
    - packages/backend/src/common/edges.ts
    - packages/mid/src/legalize.ts
    - packages/mid/src/opt/simplify.ts
    - packages/mid/src/opt/gvn.ts
    - packages/mid/src/opt/util.ts
    - packages/mid/src/opt/gcroots.ts
    - packages/toolkit/src/ir.ts
    - packages/toolkit/src/std/graph.ts
ExternalSources:
    - https://github.com/chromium/octane/tree/570ad1ccfe86e3eecba0636c8f932ac08edec517
Summary: "Ten real programs (five Octane benchmarks, five programs over the ladder's npm packages) with deterministic inputs, checksums and training inputs, ranked by what runs compiled today; how tools/bench-js reports them beside the kernels; the measured causes of the native compile's superlinear time (the register allocator's move and spill bookkeeping, mid's simplify and gvn, legalize-mid, and the toolkit's predecessor, use-list and loop queries), and a linear replacement for each, in build order."
LastUpdated: 2026-12-10T09:00:00-05:00
WhatFor: "What CTK-JS-016 builds and why: the real-program benchmark set, how it is reported, the evidence on compile time, and the design that makes the native compile linear in function size"
WhenToUse: "Before building CTK-JS-016; when adding a real program to tools/bench-js; when a compile of a large function is slow"
---

# Real-program benchmarks, and native compile time linear in function size

## 1. Summary

Two questions, one ticket, because the second is in the way of the first.

1. **Real programs as benchmarks.** "Parity with V8" is measured today on 16 kernels (apps/js/bench, tools/bench-js,
   CTK-JS-008). Kernels are easy to tune for. This ticket adds ten real programs, chosen where V8's inline caches,
   generational collector and speculation matter: five Octane benchmarks (Richards, DeltaBlue, NavierStokes, Splay,
   Crypto) from a pinned commit with sha256s, and five programs over the ladder's already pinned npm packages (acorn
   parsing a real 245 KB file, React's `renderToString` of a 200-row product page, semver, picomatch and cookie over
   generated inputs). Each has a deterministic input, a checksum compared with node's, and a training input of its
   own. **Nine of ten run today**: all ten print node's output on ign, and nine print it compiled whole on Wasm and
   natively; react-ssr's compiled run fails (§3, the exact error). They are reported beside the kernels with a geometric mean of their own, with compile time and binary size per program
   and engine (§4).
2. **Native compile time linear in function size.** React's program grows 1.42× with inline caches; its native backend
   takes 3.1× as long, its register allocation 4.5× (§5.2). On one synthetic function the allocator, mid's simplify
   and gvn, and the emitter grow 3–8× per doubling of the function, while the interference graph grows 2× (§5.4).
   The time is in bookkeeping, not in the algorithms: re-enabling the moves of physical registers (256.6 million of
   269.9 million move-list entries scanned in React), JS `Set`s used as queues, spilling block parameters by walking
   every block, and four toolkit queries that cost the size of the function per call: `Block.preds`, the dominator
   tree's `children` and `dominates`, `loops`' depths, and removing a use from a use list (§5.5). The design keeps the
   algorithms and replaces the structures (§6), toolkit first, then mid, then the allocator (§7).

Also found on the way (§8, Q2): tools/bench-js's native builds `ours` and `ours-pgo` are compiled **without** mid's
optimizer (`compileNative` on `compileWhole`'s mid, tools/bench-js/js.ts:201), while `runWhole`'s native engine
(apps/js/src/engines.ts:91) and bench-js's own `ours-wasm` (js.ts:198-199) run `optimizeMid` first. CTK-JS-008's
design (§5) says the native build runs mid's optimizer. On the props kernel the two compiles differ (Point#direct: 13
calls without the optimizer, 6 with it; run#direct: 24 and 33; `scripts/08-bench-native-optimizer.ts`).

## 2. The benchmark set

### 2.1 Where each program comes from

| program | source, pin | sha256 | licence |
|---|---|---|---|
| richards | chromium/octane @ 570ad1c (2017-04-12, archived), `richards.js` | `1246a64a…0aa7` | BSD-3 (V8 project) |
| deltablue | octane @ 570ad1c, `deltablue.js` | `6c4784e8…5a36` | **GPL-2.0-or-later** (V8 project, after Maloney and Wolczko's Smalltalk) |
| navier-stokes | octane @ 570ad1c, `navier-stokes.js` | `27926de8…56a2` | MIT (Oliver Hunt) and BSD (V8 project) |
| splay | octane @ 570ad1c, `splay.js` | `f9a6a60d…23f7` | BSD-3 (V8 project) |
| crypto | octane @ 570ad1c, `crypto.js` | `b01b6b3f…0a39` | BSD-style (Tom Wu: keep the notice) |
| acorn-parse | acorn 8.17.0 (the ladder's pin), parsing its own `dist/acorn.js` | the ladder's tarball pin | MIT |
| react-ssr | react, react-dom 19.2.7, scheduler 0.27.0 (the ladder's pins) | the ladder's | MIT |
| semver-many | semver 6.3.1 (the ladder's) | the ladder's | ISC |
| picomatch-many | picomatch 4.0.4 (the ladder's) | the ladder's | MIT |
| cookie-many | cookie 1.1.1 (the ladder's) | the ladder's | MIT |

The full sha256s are in `scripts/04-fetch-octane.sh`, which downloads the files from
`raw.githubusercontent.com/chromium/octane/<commit>/<file>`, checks each against its sum (a mismatch deletes the file
and fails), and also fetches the repository's `LICENSE` (BSD-3, `cf853177…aaaa`). The npm packages come through
apps/js/ladder/fetch.ts, whose manifest pins each tarball by URL and sha256, unchanged (the ladder's packages are older
than npm's min-release-age of 7 days; nothing in `.npmrc` changes).

Left out, and why: **raytrace** (Octane) is Adam Burmister's code with no licence stated for it (only the copied
Prototype parts say MIT); **earley-boyer** is generated code with no licence in the file. Both would be good programs
(raytrace: floating point and prototype classes; earley-boyer: closures and allocation), if the user accepts
running them as downloaded data (§8, Q1). Larger Octane programs (typescript, pdfjs, box2d, gbemu, zlib, mandreel,
code-load, regexp) are larger compiles and lean on features apps/js does not have yet (eval, typed arrays, big
regexps); later.

### 2.2 How each program is wrapped

A program is one JavaScript file, made at build time from pieces, never committed with third-party code in it:

- **Octane programs:** `const N = <n>;`, then `octane-shim.js` (ours: `BenchmarkSuite` and `Benchmark` record the
  benchmarks; `alert` throws, so a failed self-check ends the run with an uncaught error; `Math.random` is the
  deterministic generator Octane's harness installs, a 32-bit integer hash of a running seed, so results do not depend
  on the engine; `performance.now` returns 0), then the downloaded file unchanged, then `<name>.check.js` (ours: what
  the checksum reads), then `octane-run.js` (ours: set up, run N times, print the benchmark's name, N and the
  checksum, tear down).
- **Package programs:** a driver (ours) bundled with the ladder's packages by esbuild, as the ladder bundles its rungs
  (`platform: 'node'`, iife, `process.env.NODE_ENV` as production, the alias for react-dom's server build), with the
  sizes and inputs put before the bundle as constants (`const N = …; const K = …; const INPUT = "…";`): compiled
  programs read no files and no arguments, and CTK-JS-008 §8 already decided that a size is a constant of the program,
  with a capture per size. The driver is copied out of the repository before esbuild runs, as the ladder's `bundle`
  does: bundled from its own directory, esbuild resolved `acorn` from the repository's node_modules (8.19.0, not the
  ladder's 8.17.0) and `semver` from a home directory's node_modules before `nodePaths` (diary step 7).

| program | the run (timed unit × N) | checksum printed | training input (its own) |
|---|---|---|---|
| richards | `runRichards()` | the last scheduler's queue and hold counts (runRichards also throws on wrong ones) | the same program at a smaller N (its input is fixed) |
| deltablue | `deltaBlue()`: a chain and a projection test of 100 variables | the sizes of every plan extracted, summed (the tests alert on a wrong value) | smaller N |
| navier-stokes | one frame of a 128×128 fluid solver (`solver.update()`) | the density field summed as Octane's check sums it (`~~(d * 10)`) | smaller N |
| splay | 80 inserts and removals in an 8 000-node splay tree with payload trees | the tree's size, smallest and largest key | smaller N, another seed (a `SEED` constant the shim is to read; the feasibility shim's seed is fixed) |
| crypto | RSA encrypt, then decrypt (BigInteger in 28-bit digits) | the ciphertext's length and first 16 characters; decrypt throws if it does not give the text back | smaller N |
| acorn-parse | `acorn.parse(INPUT)`, INPUT = acorn's `dist/acorn.js` (244 654 characters) | the last tree's end offset and its node count per type | another file: react's `cjs/react.production.js` |
| react-ssr | `renderToString` of a product page: R rows of five components (props, conditional parts, lists, a style object, text to escape) | the output's length and its FNV-1a hash | R = 50 and another seed (timed: R = 200) |
| semver-many | `satisfies` of K versions against 40 ranges, `sort`, `maxSatisfying` | counts, first and last of the sorted list | another seed, smaller K |
| picomatch-many | 24 globs compiled and matched against K paths | matches per glob | another seed, smaller K |
| cookie-many | `parse` of K headers and `serialize` of K values | pairs parsed, lengths summed, one of each | another seed, smaller K |

For the Octane programs "smaller N" is the kernels' rule (CTK-JS-014: a training size of its own, never the timed
size): their inputs are fixed by the benchmark, and the program's behaviour per iteration is the same. Where a
program has an input, the training input differs (another file, another seed): a profile trained on the timed input
is at best an upper bound.

### 2.3 Sizes

How long each runs on node 22.23.5 on the laptop (`scripts/07-node-sizing.ts`; one process each, wall time; for
sizing only):

| program | size | all tiers | `--max-opt=1` | | size | all tiers | `--max-opt=1` |
|---|---|---:|---:|---|---|---:|---:|
| richards | N 100 | 106 ms | 337 ms | | N 1 000 | 339 ms | 3 405 ms |
| deltablue | N 100 | 125 ms | 585 ms | | N 1 000 | 332 ms | 7 519 ms |
| navier-stokes | N 10 | 247 ms | 1 496 ms | | N 100 | 975 ms | 12 955 ms |
| splay | N 10 | 199 ms | 309 ms | | N 100 | 379 ms | 557 ms |
| crypto | N 10 | 140 ms | 1 544 ms | | N 100 | 874 ms | 10 491 ms |
| acorn-parse | N 10 | 516 ms | 1 737 ms | | N 100 | 2 575 ms | 14 103 ms |
| react-ssr (R 200) | N 10 | 105 ms | 152 ms | | N 100 | 247 ms | 740 ms |
| semver-many (K 1 000) | N 10 | 4 789 ms | 8 376 ms | | N 100 | 45 727 ms | 84 048 ms |
| picomatch-many (K 2 000) | N 10 | 130 ms | 272 ms | | N 100 | 561 ms | 1 879 ms |
| cookie-many (K 2 000) | N 10 | 71 ms | 93 ms | | N 100 | 220 ms | 560 ms |

The proposed timed sizes aim at 0.3–0.6 s of node with all tiers (startup about 40–60 ms of it), so that a round of
the default builds stays about a minute for the ten programs and five rounds about six minutes on uu (estimate: ours is
2–5× node on the kernels today, Sparkplug 3–15× here): richards N 1 000, deltablue N 1 000, navier-stokes N 30,
splay N 150, crypto N 40, acorn-parse N 8, react-ssr R 200 N 200, semver-many K 200 N 5, picomatch-many K 2 000
N 80, cookie-many K 2 000 N 200. The build sets them on uu with node's numbers there. Check sizes: N 1 and the small K
and R of the feasibility run (§3). semver 6.3.1 is slow on node too (it parses each range per `satisfies` call: 4.8 s
for 40 × 1 000 × 10), so its K is small.

## 3. What runs today

`scripts/05-feasibility.ts` makes each program at a small size, captures it under node 22.23.5, translates and
interprets it on ign, compiles it whole (inline caches on, no profile) and runs it on each engine, comparing every
output with node's. The first three were also run on mid's interpreter; the rest on Wasm and natively only (mid's
interpreter took 369 s for one NavierStokes frame and more than ten minutes on Splay's setup, and is not a benchmark
engine). On f421376 with the scratch backend patch (timers only), laptop:

| program | size | functions | ign | mid | Wasm | native | `compileWhole` | mid values | Wasm (compile + run) | native (compile + run) |
|---|---|---:|---|---|---|---|---:|---:|---:|---:|
| richards | N 1 | 40 | pass | pass | pass | pass | 3.3 s | 180 108 | 4.4 s | 11.4 s |
| deltablue | N 1 | 79 | pass | pass | pass | pass | 4.2 s | 203 872 | 4.7 s | 11.8 s |
| navier-stokes | N 1 | 33 | pass | pass (369 s) | pass | pass | 3.2 s | 180 645 | 3.6 s | 6.6 s |
| splay | N 1 | 26 | pass | stopped after ~10 min | pass | pass | 1.8 s | 109 572 | 5.1 s | 4.4 s |
| crypto | N 1 | 70 | pass | — | pass | pass | **83.2 s** | 347 248 | 32.5 s | 72.5 s |
| acorn-parse | N 1, 245 KB input | 229 | pass | — | pass | pass | 25.1 s | 596 005 | 44.6 s | 78.5 s |
| react-ssr | N 1, R 50 | 73 | pass | — | **fail** | **fail** | 8.9 s | 470 618 | 25.7 s | 53.0 s |
| semver-many | N 1, K 200 | 58 | pass | — | pass | pass | 7.3 s | 263 680 | 23.8 s | 58.6 s |
| picomatch-many | N 1, K 300 | 52 | pass | — | pass | pass | 5.3 s | 301 730 | 25.6 s | 55.0 s |
| cookie-many | N 1, K 300 | 15 | pass | — | pass | pass | 1.1 s | 165 941 | 5.0 s | 4.8 s |

Every function of every program translates and compiles whole (no refusals, nothing untranslated). "functions" are
those node compiled during the capture; "mid values" count the whole module, the runtime library included (165 941
for cookie-many's 15 functions: most of a small program is the library). react-ssr's exact error, on Wasm and
natively: `uncaught Error: function logRecoverableError has no IR: node never called it during the capture, or it
uses a bytecode the translator does not support` (exit 0), where node printed `12781 4286079163`. It fails the same
way at R = 5 and R = 1, and with `--no-ics` (diary step 7): not the caches; §8 Q7. crypto's `compileWhole` of 83 s is
apps/js's own front end (gcroots among it, §5.5 A9), a compile-time case beside React's.

The ranking for the benchmark set, by what runs and what it adds:

| rank | program | why |
|---:|---|---|
| 1 | richards | passes on every engine including mid's interpreter; a polymorphic call site of four receiver shapes; cheap to compile |
| 2 | splay | passes; the allocation-heavy program, the collector's case |
| 3 | deltablue | passes everywhere; virtual calls over a class hierarchy, short-lived objects; licence question (Q1) |
| 4 | navier-stokes | passes everywhere; double arithmetic over arrays, the numeric case |
| 5 | acorn-parse | passes; a real parser on a real 245 KB file; the largest program (596 005 mid values): a compile-time case too |
| 6 | crypto | passes; integer-digit BigInteger arithmetic; its 83 s `compileWhole` is a compile-time case |
| 7 | picomatch-many | passes; regexp construction and matching |
| 8 | semver-many | passes; regexps and classes; slow on node as well |
| 9 | cookie-many | passes; small (15 functions), string scanning and URI coding |
| 10 | react-ssr | fails compiled (Q7); joins when fixed: the megamorphic, string-building case React's ladder rung is too small to show |

### 3.1 What each program exercises in V8

What the programs' code does (read from their sources), and so where V8's machinery matters:

- **richards:** a scheduler over four task kinds through one call site `this.task.run(packet)` (richards.js:337), a
  polymorphic site of four receiver shapes; property loads and stores on few shapes; few allocations.
- **deltablue:** a constraint hierarchy built with `inheritsFrom` (an `Object.defineProperty` on `Object.prototype`,
  deltablue.js:49), virtual calls on several constraint classes, `OrderedCollection` over arrays (`push`, indexing,
  removal), many short-lived plans and collections: young-generation garbage.
- **navier-stokes:** double arithmetic in nested loops over `new Array(size)` filled with numbers (double elements),
  bounds-checked indexing; little allocation after setup.
- **splay:** allocation (an 8 000-node tree, each node with a payload tree of depth 5 and strings), most of it surviving
  for a while: the generational collector's case; `Math.random` keys (doubles).
- **crypto:** BigInteger arithmetic on arrays of 28-bit integer digits (small-integer elements), bit operations,
  `charCodeAt`, string building; monomorphic and integer-heavy.
- **acorn-parse:** a hand-written scanner and recursive-descent parser: `charCodeAt` on a long string, regexps for
  identifiers and line breaks, `switch`es, AST nodes of many shapes made by one constructor and then given different
  fields (polymorphic and megamorphic sites), closures.
- **react-ssr:** React's server renderer: element objects of many shapes, megamorphic property reads, string
  concatenation (ropes in V8), escaping by regexp, closures, recursion.
- **semver-many:** regexps (exec and test on every parse), string splitting and joining, classes (`SemVer`, `Range`,
  `Comparator`), sorting with a comparator.
- **picomatch-many:** glob-to-regexp compilation (string scanning, building a regexp source) and `RegExp` matching.
- **cookie-many:** string scanning (`indexOf`, `slice`), `decodeURIComponent` and `encodeURIComponent`, objects
  with keys from data (dictionary-mode objects in V8).

## 4. Reporting

tools/bench-js today has one list of workloads (`JS_KERNELS`, js.ts:47-71) and one geometric mean per reference build
(render.ts:58-66). The design:

- **One list, two kinds.** `JsKernel` becomes `JsWorkload` with `kind: 'kernel' | 'program'` and, for a program, how
  it is made (`octane: <file>` or `driver: <file>` with the ladder's packages) and its constants per size (timed,
  check, ign, train; a training seed or input). A workload is `js/<name>` as today; programs live in
  `tools/bench-js/programs/` (the shim, the drivers, the checks, and a manifest of the Octane files with their
  sha256s). Their sources are not in the repository; the fetch script is.
- **Two geometric means.** Each ratio table gets `geometric mean (kernels)` and `geometric mean (programs)`, never one
  over both: sixteen kernels would outweigh ten programs, and the two answer different questions. The JS CSV gets a
  `kind` column; the dashboard plots them apart.
- **Compile time and size, per program and engine.** The build step already compiles each workload; it records, per
  program and build: `compileWhole` ms, `optimizeMid` ms, the backend's stages (`compileMid`'s `times`: legalize,
  select, allocate, emit, the Wasm emitter's), `cc` ms, and the `.so` and `.wasm` sizes. They go into the results
  JSON (`detail.compile`) and a table "compile time and size" in the Markdown. Compile times in a timed run are taken
  on the timing CPU, as the run is; they are reported, never gated.
- **Startup** stays `js/startup` (the empty program, per build). A program at N = 0 is a different capture (functions
  that never run get no bytecode, CTK-JS-008 §8) and is not added.
- **Correctness in the gate.** A suite `bench-js-programs` beside `bench-js` (.gate.d/35-suites-bench.ts): `bench.ts
  check --workloads programs`, x64 and arm64, every build's output against node's at check size; `fetch:
  ['node-22.23.5', 'js-ladder', 'js-octane']`, with `js-octane` a new `g.fetch` in .gate.d/02-data.ts whose job runs
  the fetch script on the host. A suite of its own because its compiles are long (React with caches: about 80 s per
  build today on the laptop) and it should not slow the kernels' suite; its timeout and jobs are set from the first
  run. From `checkpoint` on, as bench-js.

### 4.1 Comparing a program with V8: trace-repl

apps/js/docs/trace-repl.md's recipes work on a real program as on a kernel, with two limits: `stages.json` holds every
op of every stage (1.5 MB for mandel-900.js), so for React the `stages` command is given the functions to record
(`stages <program> [function…]`), chosen from V8's side first; and the join needs the same program text, so the
capture is of the bundle at one size. The questions it answers for this set:

- which functions TurboFan optimized and which deoptimized (`v8` variant), against the functions we compile with a
  profile and the guards that failed (`--count-bailouts`);
- per property site, V8's inline-cache state and the maps it saw, against our cache entries at the same site key
  (`trace-repl help trace-repl-v8-guide` covers V8's inline caches, maps and deoptimizations): a site V8 saw
  megamorphic should not get inline entries from us;
- where mid grows a function (recipe 7): the sites that make pushStartInstance 50 000 values, the input of §5's
  compile-time work.

## 5. Compile time: the evidence

### 5.1 How it was measured

All numbers in this chapter are **laptop numbers** (i7-1165G7, 8 threads, node v24.18.0 running the compiler from
its sources), taken on f421376 + this ticket's scripts, with other measurements running beside some of them: they show
shapes and ratios, not absolute times for a report. Every command is in the diary.

- `scripts/01-native-compile-phases.ts RUNG|FILE [--no-ics] [--no-cc] --out F.json` makes the program as the ladder
  does, captures it under node v22.23.5, translates it, runs `compileWhole`, then mid's optimizer (`optimizeMid` on a
  copy, as `runWhole` does once per program), then `compileMid` for this machine (x86-64) under
  `tk.instruments.time()` plus an instrument that records every toolkit pass on every function with the function's
  size before it, then `cc` as `compileToSo` does. It records the stages' times, mid's size before and after the
  optimizer, the assembler and `.so` sizes.
- `scripts/02-prof-instrumentation.patch` is a scratch instrumentation of the backend, never committed: a module
  `common/prof.ts` and timers and counters in `x64/module.ts` (per function: splitCriticalEdges, pinPays, splitEntry,
  allocate, coalesceSlots, emitFunction) and in `common/regalloc.ts` (per round: building nodes and instructions,
  liveness, the interference graph, each worklist step, colour assignment, spill rewriting; counters of the scans
  `nodeMoves`, `moveRelated`, `adjacent`, `getAlias` and the spill code walk). With it applied, 01 also records each
  function's steps. The timers cost time themselves (React's allocation went from 38.0 s to 45.5 s with the
  counters): the counters, not the timers, carry the argument where it matters.
- `scripts/03-synthetic-growth.ts OUT --sizes … [--no-ics]` writes a program with one function `big(o)` of k
  statements, `s = (s + o.pK) | 0` on eight properties of one object and every fourth statement a store `o.pJ = s &
  255`, so that with inline caches every statement is a load site with its inline entry and its miss call, and runs 01
  on it for each k. It is the controlled growth curve: one function, everything else fixed.
- `scripts/06-fit-growth.mjs F.json MIN` fits, per pass, the slope of log(time) against log(values) over the functions
  of at least MIN values (1 is linear, 2 quadratic), from 01's per-function records.
- CPU profiles (`node --cpu-prof`) of 01 on React and on the synthetic k = 256, summarized by self time with each
  function's first callers (the summarizer is in the diary).

### 5.2 React, without and with inline caches

| React (ladder rung) | `--no-ics` | caches (default) | ratio |
|---|---:|---:|---:|
| mid values after `compileWhole` (whole module, runtime included) | 302 676 | 457 861 | 1.51 |
| mid values after `optimizeMid` (what the backend takes) | 296 979 | 420 398 | 1.42 |
| machine IR values (after selection) | 294 382 | 402 606 | 1.37 |
| `compileWhole` | 3.5 s | 9.0 s | 2.6 |
| `optimizeMid` | 4.6 s | 17.2 s | 3.7 |
| `compileMid` (the native backend) | 16.1 s | 49.7 s | 3.1 |
| … legalize | 3.8 s | 4.9 s | 1.3 |
| … select | 2.5 s | 3.0 s | 1.2 |
| … allocate + emit | 8.9 s | 39.7 s | 4.5 |
| `cc` (assemble and link) | 0.6 s | 1.1 s | 1.8 |
| assembler text | 10.2 MB | 15.4 MB | 1.5 |
| `.so` | 1.97 MB | 3.10 MB | 1.6 |

The table is the first run, with the coarse scratch timers (§5.1). Without the patch, and with the feasibility run
sharing the laptop (diary step 10): without caches `optimizeMid` 5.4 s and `compileMid` 18.0 s, with caches 19.2 s and
58.9 s; the optimizer and backend together take 3.3× as long for a program 1.42× as large, in both runs.

The program grows by 1.4× and the backend's allocation by 4.5×. The time is in few functions: with caches the 8
functions of at least 10 000 values hold half the values and 87% of the allocation time (39.5 of 45.5 s,
instrumented). The six largest, each without and with caches:

| function | values | blocks | allocate (ms) | interference nodes | edges (round 1) |
|---|---|---|---|---|---|
| pushStartInstance | 33 520 → 49 872 | 1 614 → 3 807 | 2 026 → 11 220 | 12 644 → 27 008 | 51 041 → 155 801 |
| renderElement | 20 262 → 36 824 | 771 → 2 887 | 966 → 7 457 | 8 819 → 39 427 | 39 020 → 168 080 |
| createRenderState | 8 855 → 17 882 | 267 → 1 175 | 224 → 3 323 | 5 086 → 22 064 | 37 246 → 133 740 |
| flushCompletedQueues | 11 388 → 20 908 | 965 → 2 381 | 498 → 3 037 | 5 195 → 12 535 | 10 398 → 45 024 |
| retryNode | 11 820 → 20 732 | 456 → 1 441 | 563 → 2 800 | 6 493 → 25 265 | 39 987 → 133 139 |
| performWork | 8 478 → 14 620 | 427 → 1 212 | 637 → 1 947 | 4 209 → 9 859 | 18 968 → 69 597 |

The interference graphs are sparse (pushStartInstance: 5.8 edges per node with caches). The edges are not where
the time goes.

### 5.3 The slopes per pass (React with caches, functions of at least 1 000 values)

| pass or step | functions | slope | total (all functions) |
|---|---:|---:|---:|
| mid optimizer: simplify | 121 | 1.24 | 10.8 s |
| mid optimizer: gvn | 64 | 1.46 | 5.4 s |
| mid optimizer: licm, unswitch, sr, tre | 50–52 | 0.88–1.08 | 0.6 s |
| backend: legalize-mid | 50 | **1.84** | 5.2 s |
| backend: vectorize, unroll, dce, hoist, fold-loads | 50–55 | 0.85–1.00 | 1.2 s |
| allocate (all of it) | 42 | **1.70** | 45.5 s |
| … worklists: coalesce | 42 | **1.86** | 22.1 s |
| … worklists: simplify | 42 | **1.90** | 5.8 s |
| … spill rewriting | 38 | **2.58** | 5.9 s |
| … of which spilling block parameters | 29 | **2.35** | 5.3 s |
| … interference graph (liveness included) | 42 | 1.40 | 5.5 s |
| … building nodes and instructions | 42 | 1.28 | 2.5 s |
| … first element of a Set | 42 | **2.08** | 1.9 s |
| … colour assignment | 42 | 1.38 | 1.4 s |
| … liveness | 42 | 1.24 | 1.1 s |
| … choosing a spill | 38 | **2.78** | 1.0 s |
| emitFunction | 42 | 0.97 | 1.2 s |

### 5.4 The synthetic function

`big` with inline caches (`scripts/03-synthetic-growth.ts`, loads shape). k statements; mid values of `big#direct`
when the optimizer starts (`mid in`) and in the machine IR (`values`); milliseconds on that one function.

| k | mid in | values | blocks | opt simplify | opt gvn | allocate | coalesce | wl simplify | Set first | spill rewrite | nodes+instrs | liveness | emit | precolored move scans | spill block visits |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 64 | 10 048 | 7 714 | 1 492 | 310 | 214 | 181 | 52 | 19 | 6 | 8 | 46 | 13 | 33 | 906 304 | 23 565 |
| 128 | 20 080 | 15 410 | 2 980 | 1 991 | 1 037 | 626 | 206 | 82 | 24 | 55 | 136 | 49 | 118 | 3 621 920 | 97 309 |
| 256 | 40 144 | 30 802 | 5 956 | 5 988 | 3 381 | 2 072 | 690 | 281 | 91 | 204 | 515 | 140 | 396 | 14 481 376 | 395 325 |
| 512 | 80 272 | 61 586 | 11 908 | 38 672 | 27 135 | 8 407 | 2 868 | 1 406 | 423 | 1 011 | 2 092 | 385 | 2 188 | 57 913 184 | 1 593 469 |

Doubling k doubles the values, the blocks, the interference nodes (4 958 → 39 454), the edges (8 126 → 65 246), the
moves (6 419 → 51 331) and the coalescing attempts (7 503 → 60 031): the graph is linear in k. The time is not: the
allocator ×3.3–4.1 per doubling, mid's simplify ×3.0–6.5 and gvn ×3.3–8.0, the emitter ×3.4–5.5. The two scan
counters grow by 4.0–4.1× per doubling. For the whole program at k = 512, `optimizeMid` took 70.0 s and `compileMid`
21.2 s; at k = 64, 2.5 s and 3.0 s.

Without inline caches (`--no-ics`, k = 250 … 2 000; the function is still large: the generic property and arithmetic
paths are inlined) the same shape, and no spills at all:

| k | mid in | values | blocks | opt simplify | opt gvn | allocate | coalesce | wl simplify | nodes+instrs | emit | precolored move scans |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 250 | 21 760 | 17 010 | 3 816 | 4 218 | 2 350 | 326 | 32 | 45 | 171 | 271 | 653 880 |
| 500 | 43 517 | 34 019 | 7 629 | 30 159 | 19 741 | 1 421 | 177 | 225 | 637 | 1 374 | 2 621 380 |
| 1 000 | 87 017 | 68 019 | 15 254 | 112 845 | 54 287 | 4 520 | 395 | 655 | 2 805 | 5 633 | 10 445 880 |
| 2 000 | 174 017 | 136 019 | 30 504 | 405 833 | 193 781 | 17 154 | 883 | 1 953 | 11 781 | 23 905 | 41 704 255 |

At k = 2 000 the whole program's `optimizeMid` took 631 s and `compileMid` 114 s; k = 4 000 was stopped after 8 minutes
of CPU. The emitter is quadratic here (×4.1–5.1 per doubling, 23.9 s for one function of 136 019 values), and so is
building the allocator's nodes and instructions (×3.7–4.4): both are the toolkit's loop analysis (A6).

### 5.5 Where the time goes, and why

Each cause below is measured (a counter, a profile's self time, or a slope) and read in the code at the cited line
(the lines are those of f421376, without the scratch patch).

**A1. Re-enabling the moves of physical registers (regalloc.ts:734, :713-721).** When a node's degree drops to K,
`decrementDegree` calls `enableMoves([m, ...adjacent(m)])`, and `enableMoves` walks `nodeMoves(n)` for each, which
scans the whole `moveList[n]`. `adjacent(m)` includes precoloured neighbours (a call's clobbers, argument and result
registers), and a physical register is an end of every argument and result copy of the function: its move list holds
thousands of moves. React with caches: 256.6 million of the 269.9 million move-list entries scanned were precoloured
nodes'. The synthetic function: 0.9 M, 3.6 M, 14.5 M, 57.9 M, ×4 per doubling. In the CPU profile of React,
`decrementDegree` is the largest self time of the whole compile (14.1 s of 139 s, profiler on), `enableMoves` 4.1 s.
The re-enabled moves are retried: 3.40 million `coalesce` calls for 452 121 moves, each Briggs test building a `Set` of
both ends' neighbours (regalloc.ts:786; 132 million adjacency entries visited).

**A2. JS `Set`s used as queues (regalloc.ts:930, :724, :767).** `first(s)` returns the first live entry of a `Set`
and the caller deletes it. A `Set` keeps deleted entries' slots until it is rehashed, and its iteration skips them
from the front, so taking the first element after many deletions walks the deleted ones: 1.9 s in React, slope 2.08,
×4 per doubling in the synthetic function.

**A3. Choosing a spill by scanning (regalloc.ts:841-851).** `selectSpill` computes the score of every node in the
spill worklist for each pick. Slope 2.78; small today (1.0 s) because few rounds spill much.

**A4. Spilling a block parameter walks every block (regalloc.ts:252-263, :266-285).** `spillParam` and
`paramSpillable` visit every block's terminator and its edges for each parameter. React with caches: 7 955 spilled
parameters × the blocks of their functions = 15.8 million block visits, 5.1 s; the edge objects the visit builds
(`get edges`, frag.ts:231) show in the profile (2.1 s `get own`, 1.9 s `get edges`). `spillNode` finds each value's
position with `blk.values()` and `indexOf` (:244-245), `relieve` the same (:330-331, :344-345).

**A5. Work repeated per round that does not change between rounds.** Each round rebuilds `tk.std.loops` and each
block's loop depth (`buildInstrs`, :535, :562; `depthOf` is a filter over all loops, graph.ts:251), and orders the
liveness by `fn.blocks.indexOf` and `order.includes` (:587-588), both O(blocks²). nodes+instrs: ×3–4 per doubling.
Rounds do not add blocks (spill code adds values; `relieve` moves values; `pruneParams` removes parameters).

**A6. The toolkit's dominator and loop queries (graph.ts:107, :116, :207-253).** `dominators().dominates(a, b)` walks
b's chain of immediate dominators; `children(n)` filters the whole idom map; `loops()` tests every edge with
`dominates` (:213-215), computes depths by comparing every loop with every other (:246-247), and `of`/`depthOf` filter
all loops per call (:250-252). In the synthetic function the dominator tree is a chain about as deep as the function
has diamonds, so each `dominates` that fails walks it all: in its profile `dominates` (called from `loops` from
`buildInstrs`) is 1.3 s and `children` (from gvn) 1.8 s of 37.9 s. The emitter calls `tk.std.loops` twice per
function (layout.ts:26, :48) and the module emitter once more for `checksInLoops` (module.ts:125): of the 0.81 s under `emitFunction` in the synthetic
profile, `dominates`, `loops`, `meet` and `dominators` are 0.48 s, the emitter's own work under 0.1 s.

**A7. `Block.preds` is a filter over all blocks (ir.ts:650-652).** Each call costs O(blocks) and builds every
block's `succs`. Called per branch by mid's simplify (`arms`, simplify.ts:484, from `selects`, :499) and per block by
gvn (`enter`, gvn.ts:159), it makes both O(blocks²). In the synthetic profile `selects` 4.6 s, `preds`' filter 2.8 s +
1.9 s, `arms` 2.1 s, `succs` 1.2 s, `terminator` 1.0 s, gvn's `enter` 2.8 s: about half of 37.9 s. simplify's
`carried` does the same with `fn.blocks.indexOf` per edge (simplify.ts:530-533).

**A8. Removing a use is a search in the operand's use list (ir.ts:526, :567, :573).** `setArg`, `_swapArg` and
`_detach` remove the user from the operand's `uses` array with `indexOf` and `splice`. An operand with U uses costs
O(U) per removal, and removing all its users O(U²). legalize-mid erases the address chains of every heap access one
by one, and to a fixpoint (legalize.ts:237-244); their operand is shared by all accesses, so in React's profile
`_detach` called from `erase` in `legalizeFunction` is 7.3 s of self time, and legalize-mid's slope is 1.84. Inserting
before a value (`_insert`, ir.ts:674) and `moveTo` (:495, :497) search the block's value array the same way; they did
not show among the top self times.

**A9. Fixpoints that rescan everything.** `removeRedundantParams` (util.ts:149) recomputes every block's incoming edges
and rescans all parameters after each removal, until nothing changes; gcroots' `liveAcross` (gcroots.ts:162-190)
recomputes every block's live set from its successors' until nothing changes, with `Set` copies, and `repairUses`'
`pos` (gcroots.ts:424) is an `indexOf` per query. gcroots is apps/js's root-keeping pass (part of `compileWhole`):
5.0 s of self time in React's profile.

**A10. Small ones.** `x64.fns.find` per function in `emitModule` (module.ts:223: O(functions²), 13 ms for React);
`Fn.addBlock` checks name uniqueness with `blocks.some` and inserts with `indexOf` and `splice` (ir.ts:853, :858),
O(blocks) per block added (splitCriticalEdges: 2 → 107 ms over the synthetic sizes).

What is **not** superlinear: the interference graph's size (linear in k, sparse in React), instruction selection
(2.5–3.0 s, its share flat with caches), the emitter's own work apart from the loop queries, the assembler and linker
(`cc`, 1.1 s for 15 MB of text), and mid's loop passes (licm, unswitch, sr: slopes ≤ 1.08).

## 6. Compile time: the design

The principle: **no query whose cost is the size of the function inside a loop over the function.** Every structure a
pass queries per value, per block or per move must answer in O(1) or O(log n), amortized. Where the toolkit's own
queries are the cost, they are fixed in the toolkit once, for every compiler built on it, rather than worked around
in each pass. The algorithms stay: iterated register coalescing, mid's simplify and gvn are kept, with their data
structures replaced. Generated code may change (the order of uses and of worklists decides ties); its correctness is
gated, its speed and size reported.

### 6.1 The toolkit (packages/toolkit)

The published package: each change comes with tests in both checks modes, QuickJS compatibility (Map, Set, typed
arrays only), and the guide's reference updated in the same commit.

**T1. Predecessors in O(1).** `Block.preds` reads a per-function cache: a map from block to its predecessors, built in
one pass over the blocks (in `fn.blocks` order, each predecessor once, as today's filter returns them) when first asked
after a change to the control flow, and dropped by every operation that changes it: a terminator made, erased, moved
or given new edges (`setEdge`), `addBlock`, `removeBlocks`, `orderBlocks`. A control-flow revision counter of its own,
not the function's revision: simplify changes values between every two `preds` queries, and a cache keyed by the
function's revision would be rebuilt each time.

```
get preds(): Block[]  →  fn._predsOf(this)
fn._predsOf(b):
  if fn._predsRev !== fn._cfgRev:            // any edge changed since the map was built
    m = new Map(blocks.map(x => [x, []]))
    for x of fn.blocks: for s of unique(x.succs): m.get(s).push(x)
    fn._preds = m; fn._predsRev = fn._cfgRev
  return fn._preds.get(b).slice()            // a copy: callers may keep it across changes
```

The copy keeps today's contract (a fresh array). A caller that asks for many blocks' predecessors pays O(B + E) once
per control-flow change instead of O(B) per query.

*Revised in the build (2026-12-10, build diary step 6):* the map per control-flow revision was built and measured,
and it is not enough. mid's simplify changes the control flow between two `preds` queries (a branch on a constant
becomes a jump, a branch on `eqz` is rebuilt with its arms swapped), so the map was rebuilt per change: in the
synthetic k = 256 profile after P2, `_predsOf` called from `arms` was the largest self time of mid (0.94 s). T1 is
therefore **incremental**: each block keeps its predecessors as a map from predecessor to the number of its edges
that reach the block, updated where edges are made or unmade: a terminator created in a block, erased (or
replaced), moved to another block, or an edge given another target (`setEdge`); a clone builds its blocks' maps once.
`preds` is that map's keys, a fresh array, each predecessor once. The order changes: **in the order the edges were
made, not in block order** (an API change of 0.3.0, beside `uses`'). `orderBlocks` no longer touches it, and
`cfgRevision` keeps its precise meaning for the analyses (dominators, loops).

**T2. Dominators with children lists and O(1) `dominates`.** `tk.std.dominators` builds each node's children once
(O(B)) and numbers the dominator tree in pre- and post-order; `dominates(a, b)` is `pre[a] <= pre[b] && post[b] <=
post[a]`. The result's shape (`idom`, `rpo`, `dominates`, `children`, `idomOf`) is unchanged.

**T3. Loops in O(B + E + Σ|body|).** The latch test uses T2's `dominates`; the loop nest is built from the headers'
containment (sort by body size, each loop's parent is the smallest loop whose body holds its header), depths from the
nest; `of(block)` and `depthOf(block)` read a per-block map of the innermost loop made once. The result's shape is
unchanged.

**T4. Use lists with O(1) removal.** Each operand slot remembers where its use sits in the operand's `uses` array;
removing a use swaps the last entry into its place and updates that entry's slot. `uses` stays a plain array that
every reader iterates as today, but its **order is no longer the order the uses were made in**. That is a change of
the public API's behaviour: the guide says so, and the toolkit's minor version moves (0.x: a minor may break, and its
commit says how). 17 places in packages/ and apps/ read `uses[0]` or similar; each is read during the build to see
whether it depends on the order (the allocator's `ins.uses[0]` is its own array, not a value's use list; apps/typed's
reads take the single use of a value with one).

```
setArg(i, v):  old = args[i]; old._removeUse(this, slotOf(i)); args[i] = v; v._addUse(this, i)
_removeUse(u, k):          // k: u's record of where it sits in this.uses
  last = uses.pop()
  if last is not (u at k): uses[k] = last; last.user._slot[last.arg] = k
```

Alternatives: a `Set` of users (loses multiplicity: a value used twice by one user), or tombstones with periodic
compaction (readers would see holes). Both change more than T4.

**T5. Value positions in a block (deferred).** `_insert` before a value, `moveTo` and erasure search the block's array
(ir.ts:495-497, :576, :674). They do not show in today's profiles; the build measures again after T1–T4 and only then
decides between a per-block position index rebuilt lazily and a linked list.

*Decided in the build (2026-12-10, build diary step 7):* after T1–T4 the crypto profile showed `_insert` (1.9 s self)
and the allocator's `spillNode` copying a block's values to find the one after a spilled value (0.8 s). Neither a
position index nor a linked list: each block remembers where its last position search ended, and `_indexOf` searches
outward from there. A pass that walks a block and inserts or erases as it goes (legalize-mid's replacements, the
allocator's stores and reloads) finds each place in a few steps; a random access costs what `indexOf` cost. Inserting a
block parameter counts the leading parameters instead of copying them. And `Value.next` (public, 0.3.0): the value
after one in its block, so a pass inserts after a value with `fn.builder(v.next)` without copying the block.

**T6. `addBlock`'s name check** with a per-function set of block names (ir.ts:853).

### 6.2 mid (packages/mid)

**M1. simplify (simplify.ts).** `arms` and `selects` read the single predecessor from T1; `carried` compares block
positions with a block → index map made once per sweep (or `rpo` order from `removeUnreachable`, which already orders
blocks). `removeRedundantParams` (util.ts:147) becomes a worklist: removing a trivial parameter queues the parameters
its replacement value feeds; one `incomingEdges` per call, updated by `removeParam`.

**M2. gvn (gvn.ts).** The single-predecessor test uses the `preds` count map it already builds (gvn.ts:130) and the
one predecessor recorded with it; `dom.children` comes from T2.

**M3. legalize-mid (legalize.ts:237-244).** The address chains are erased in one reverse topological pass (each sum
after the accesses that used it), not a fixpoint over all chains; each erase is O(1) with T4.

**M4. gcroots (gcroots.ts:162-190, :424).** `liveAcross` iterates a worklist of blocks in postorder (a block is
revisited only when a successor's live-in grew) and records each call's live values in one backward pass per block;
`pos` reads a position map per block built once per repair.

### 6.3 The register allocator (packages/backend/src/common/regalloc.ts)

Iterated register coalescing stays, with the bookkeeping Appel's book describes and this implementation does not
keep:

**R1. No precoloured nodes in `enableMoves`.** A move of a physical register r and a node x is constrained by the
degrees of x's neighbours (George's test). When a node m drops below K, the moves this can unblock are those of m and
of m's neighbours that are not precoloured: x is among them when m is adjacent to x. Enabling all of r's moves
re-enables nothing that x's own entry does not. So `decrementDegree` enables the moves of m and of its
non-precoloured neighbours only, without building the array (`[m, ...adjacent(m)]`).

**R2. Move state per move, counts per node.** Each move has one state (worklist, active, coalesced, constrained,
frozen) in a byte array; each node counts its moves in worklist or active state. `moveRelated(n)` is that count;
`nodeMoves(n)` filters the node's list. When two nodes are combined, the smaller move list is appended to the larger
(union by size), so a node that absorbs a chain of coalesced copies does not copy its own growing list again.

**R3. Worklists as stacks with a state byte per node.** Each node is in exactly one of simplify, freeze, spill,
spilled, coalesced, coloured, select stack; a byte array says which. The three worklists are arrays used as stacks;
removing a node from a worklist changes its state byte, and a pop skips entries whose state no longer matches (lazy
deletion). The worklist moves likewise. No `Set` is iterated for its first element.

**R4. `getAlias` with path compression.**

**R5. Spill choice from a heap.** A binary heap keyed by the spill score (cost ÷ degree, halved for rematerializable
nodes, `noSpill` never), with lazy re-scoring: a popped node whose degree changed since it was pushed is pushed again
with its new score. O(log n) per pick instead of O(spill worklist).

**R6. Spill rewriting with an index.** One `incomingEdges(fn)` (edges.ts:18) per round gives, for each block, the
terminators and edge indices that enter it; `spillParam` stores each edge's argument at those terminators only, and
`paramSpillable` reads the same list. A per-round position map (value → index in its block) replaces `indexOf` in
`spillNode` and `relieve`, updated when they insert.

**R7. Per-function facts once per allocation.** Loop depths per block (T3) and the block order for liveness are
computed once in `allocate`, before the round loop, and handed to each `Round`. Liveness iterates a worklist in
postorder.

**R8. The rest of x64/module.ts.** A map from function index to machine function instead of `x64.fns.find`;
`checksInLoops` reuses the loops the emitter computes.

**R9 (found in the build). Adjacency without a set of pairs.** `adjSet` held each edge as the number u·2^21 + v: not a
small integer, so a heap number per lookup. `build` asks it at every instruction for every live value and every
clobbered register, so a function of many calls (an inline cache's slow paths) made millions of them, and the GC
time with them. Two nodes that are not precoloured are adjacent when one is in the other's adjacency list (a `Set` of
small integers, kept already); a node and a precoloured register when a byte array of nodes × registers says so.
The same answers: a coalesced node's entries stay but are never asked (every query names representatives).

**Expected effect (estimate, to be measured):** each round's cost becomes O(V + E + M·d), V nodes, E edges, M moves, d
the degree of a move's ends (the Briggs test); E is linear in the synthetic function and sparse in React. The
synthetic k = 512 allocation (8.4 s) should drop to about 8× the k = 64 time (181 ms), about 1.5 s; React's allocation
with caches from about 38 s to about 10 s.

**The code it makes.** R1–R7 do not change what the allocator decides, only how fast: the coalescing order, the spill
choice among equal scores and the colour choice among equal candidates can differ because the worklists' orders differ.
A change in the generated code's speed is a finding to explain, not a gate; the C suites' and the JS kernels' timings
before and after tell.

### 6.4 Alternatives considered

- **Linear-scan allocation over live intervals** (Poletto and Sarkar; on SSA, Wimmer and Franz): O(n log n) whatever
  the graph, but a new allocator for every native target (x86-64, AArch64, RV32 share regalloc.ts), interval
  splitting and resolution moves to write, and usually more moves and spills than graph colouring in loops. The
  measurements put the time in bookkeeping, not in the graph (§5.4: the graph is linear in k), so the cheaper fix
  comes first. Kept as the fallback for a size threshold (below) if a curve stays superlinear after R1–R7.
- **A size threshold** (graph colouring below N values, linear scan above): two allocators, and code quality that
  changes at an arbitrary size. Only if needed.
- **Splitting huge functions** (outlining cold regions: inline-cache miss paths are cold) or **capping the growth** of
  a function in apps/js's lowering (inline-cache sites as calls to per-site stubs, as V8's handlers are): smaller
  functions for every pass, but a different program, and a cost on the hot path for the second. A front-end decision
  for apps/js, outside this ticket; §8 asks.
- **Caching `preds` in mid's passes only** (each pass builds its own map): every pass and every compiler on the
  toolkit has to know; T1 fixes the query once.
- **A faster `Set` iteration** (keeping the worklists as `Set`s, rebuilding them when many entries are deleted): R3 is
  simpler and is what the algorithm's own description prescribes.

## 7. Phases, in build order

The build follows AGENTS.md: refactors are gated on the end result; the old structures are replaced, not kept beside
the new ones. Each phase lists what it changes, the expected effect (labelled estimates), and its own check.

| phase | what | where | expected effect (estimate) |
|---|---|---|---|
| **P0** | the measurement tools: 01 and 03 graduate into `tools/bench-js` (`bench.ts compile-time`: each program's compile per stage and engine, and the synthetic curve's slope per pass, as a table and JSON); the backend's `times` gets `allocate` and `emit` as separate stages (stopwatch.ts exists) | tools/bench-js, packages/backend | none on the code; the "before" numbers |
| **P1** | the real-program set (§2–§4): the fetch script for Octane (`g.fetch`), the drivers, `JsWorkload` with kernels and programs, the separate geometric means, compile time and sizes in the report, the bench-js programs suite in the gate; bench-js's `ours` built as `runWhole` builds it, if the answer to §8 Q2 is yes | tools/bench-js, .gate.d | the first real-program numbers (on uu and bling, in P6) |
| **P2** | toolkit T1–T4, T6 | packages/toolkit | mid's simplify and gvn about linear without touching them; legalize-mid's erasure linear |
| **P3** | mid M1–M4 | packages/mid | React's `optimizeMid` with caches 17 s → about 6 s; synthetic k = 512 70 s → under 10 s |
| **P4** | allocator R1–R8 | packages/backend | React's allocation with caches about 38 s → about 10 s; `compileMid` 50 s → about 20 s |
| **P5** | measure the curves again; T5 or a size threshold only if a pass's slope is still above 1.2 | | |
| **P6** | the timed runs: the kernels and the programs on uu (`tools/bench-js/uu.sh`) and on bling (CTK-JS-008's script), before P2 and after P5, and the compile-time table on uu | | the report: generated code's speed before/after, compile times, binary sizes |

**Done when:**

- Every program of the set prints node's output at its check size on `ours`, `ours-wasm`, `ours-pgo` and
  `ours-pgo-wasm`, in the gate on x86-64 and AArch64; the training input of each is its own (never the timed one).
- tools/bench-js's report has the programs' table and geometric mean beside the kernels', and the compile-time and
  size table; one timed run on uu and one on bling, in the diary and the benchmark dashboard.
- On the synthetic function (k = 64 … 1 024, with caches) every pass of mid's optimizer and of the native backend has
  a slope of at most 1.2 (n log n passes at k ≤ 1 024 stay below it), measured with `bench.ts compile-time` on uu.
- React with caches compiles (optimizeMid + compileMid) in at most 1.5× the time of React without caches on the same
  tree: the program's size ratio is 1.42 (§5.2), so the compile grows with it. Today: 3.3×.
- The gates as AGENTS.md sets them: the apps' tests in both modes, the conformance, spec and real-world suites at
  their counts, the benchmark checksums.

**The checkpoint.** P2–P4 change packages/toolkit, packages/mid and packages/backend: they reach every compiler and
the real-world C suites, which is expected and kept (AGENTS.md). Agents' requests are `npm run gate -- test --base
f421376` while working (or the base the build starts from) and `npm run gate -- checkpoint --base …` at P1's end and
at P5's end; the plan (`npm run gate -- plan checkpoint --base …`) decides the suites; native engines only. The
coordinator's final verdict is `pr`, which this ticket needs (it reaches shared compiler code). P1 alone reaches only
tools/bench-js, .gate.d and apps/js's drivers: if it lands as its own pull request first, its verdict is a narrowed
checkpoint.

## 8. Risks and open questions

Each with a recommendation; the user decides.

**Q1. Licences of downloaded benchmark sources.** DeltaBlue is GPL-2.0-or-later; raytrace and earley-boyer state no
licence of their own. The repository is MIT and nothing third-party is committed: the fetch script downloads the
files into the third-party directory on each host, as the real-world C suites' sources and the ladder's packages are,
and the drivers, shim and checks are our own code. *Recommendation:* keep DeltaBlue as downloaded data, never vendored
and never in an npm package (the gate fetches it; `packages/toolkit` is unaffected); leave raytrace and earley-boyer
out until the user says otherwise.

**Q2. tools/bench-js's native builds skip mid's optimizer.** `ours` and `ours-pgo` are `compileNative` on
`compileWhole`'s mid (js.ts:201); `runWhole`'s native engine (engines.ts:91) and bench-js's `ours-wasm` (js.ts:199)
run `optimizeMid` first, and CTK-JS-008's design says the native build does. Every `ours` number so far (CTK-JS-008,
-013, -014, -007) timed the program without mid's optimizer. Whether that made `ours` faster or slower is a timing
question for uu. *Recommendation:* one function builds a program's native code for both (`runWhole` and bench-js), with
`optimizeMid`; the P6 "before" run is made on both forms, so the change of baseline is measured and explained once.

**Q3. The order of `uses` (T4).** The toolkit's `uses` arrays stop being in creation order. Passes that pick "the
first use" could pick another; outputs may change (allowed), correctness must not. It is an API behaviour change of
the published package: a minor version (0.3.0), said in the commit and the guide. *Recommendation:* do it; the
alternative (keeping creation order with a linked list of uses) costs more code for an order nothing should rely on.

**Q4. Inline-cache sites make functions large.** With caches every named load site of a function inlines an entry test
and a miss call: about 150 mid values per statement of the synthetic function (10 048 for k = 64), and React's
largest function grows from 33 520 to 49 872 values. Linear passes make that affordable, not free (compile time and
code size: React's `.so` 1.97 → 3.10 MB). *Recommendation:* not in this ticket. After P4, measure the cost per site and
decide in apps/js whether cold miss paths go out of line (one shared stub per site kind) — a separate ticket.

**Q5. A size threshold for the allocator.** If R1–R7 leave a slope above 1.2, linear scan above a size is the
fallback (§6.4), at a cost in code quality for the largest functions. *Recommendation:* decide with P5's numbers; do
not build it speculatively.

**Q6. Real programs in the gate.** Compiling React with caches takes about 80 s per build on the laptop today
(compileWhole 9 s, optimizeMid 17 s, compileMid 50 s): four compiled builds make the programs' check suite long until
P2–P4 land. *Recommendation:* a suite of its own (`bench-js-programs`), added in P1 with a generous timeout, its
timeout cut after P4.

**Q7. react-ssr's compiled run fails** (§3), at R = 50, 5 and 1, on Wasm and natively, with and without inline caches
(`--no-ics`), while ign prints node's output and the ladder's React rung (a list of two items) passes compiled. The
compiled program reaches `logRecoverableError`, so something throws in compiled code where node's run throws nothing;
the page adds what the ladder's driver does not use (style objects, `toFixed`, `data-` attributes, `null` children,
nested function components, `Array.from` with a map function). *Recommendation:* P1 bisects the page's features at
R = 1, fixes the cause in apps/js with a corpus case, and only then adds react-ssr to the set; until then the set has
nine programs.

**Q8. Timing on two hosts.** Real programs allocate: their time on uu and bling includes our collector's (CTK-JS-005)
and V8's. That is the point of the set, but a slowdown there is a finding about the collector as much as the compiler.
*Recommendation:* report collections per run (the collector's counters) beside the times for the allocating programs
(splay, deltablue, react-ssr, acorn-parse).

## 9. References

- Scripts (this ticket's `scripts/`): `01-native-compile-phases.ts`, `02-prof-instrumentation.patch`,
  `03-synthetic-growth.ts`, `04-fetch-octane.sh`, `05-feasibility.ts`, `06-fit-growth.mjs`, `07-node-sizing.ts`,
  `08-bench-native-optimizer.ts`, `programs/` (the shim, drivers and checks).
- The diary: `log/01-diary.md` (every command, its output, what failed).
- CTK-JS-007's diary step 6 (React's compile time with caches: 20.1 s → 506.9 s → 47.7 s natively);
  CTK-JS-008's design (the kernels, builds, what is timed); apps/js/docs/trace-repl.md.
- A. W. Appel, *Modern Compiler Implementation*, ch. 11 (iterated register coalescing, its worklists and move sets);
  L. George and A. W. Appel, "Iterated Register Coalescing", TOPLAS 18(3), 1996.
- K. D. Cooper, T. J. Harvey, K. Kennedy, "A Simple, Fast Dominance Algorithm", 2001 (the algorithm graph.ts uses).
- M. Poletto and V. Sarkar, "Linear Scan Register Allocation", TOPLAS 21(5), 1999; C. Wimmer and M. Franz, "Linear Scan
  Register Allocation on SSA Form", CGO 2010 (the alternative of §6.4).
- M. Braun et al., "Simple and Efficient Construction of Static Single Assignment Form", CC 2013 (removing trivial
  parameters by worklist, §6.2 M1).
- Octane: github.com/chromium/octane at 570ad1ccfe86e3eecba0636c8f932ac08edec517.

