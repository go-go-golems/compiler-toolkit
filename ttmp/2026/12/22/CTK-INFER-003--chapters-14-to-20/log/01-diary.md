---
Title: Diary
Ticket: CTK-INFER-003
Status: active
Topics:
    - js
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-22T08:00:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

Written by hand in docmgr's layout, as in CTK-INFER-001 and 002 (docmgr cannot be installed here).

## Step 1: The engine as blocks and calls, and Chapter 14

Part IV works on an engine that has been chosen already. Until now that engine existed only as closures over a WebAssembly memory. I
gave it a form in which nothing has a place yet: a list of kernels, a list of calls, a list of blocks. The memory plan of Chapter 14,
the file of Chapter 15 and the streams of Chapter 16 all work on that form.

The numbers were better than expected. The tuned engine used 948 KB for one picture of 4 KB, because Winograd's method fills large
workspaces. At most 176 KB are needed at once, and a small search over the order of placement reaches that bound.

### Prompt Context
**User prompt (verbatim):** "14-20"
**Assistant interpretation:** Write Chapters 14 to 20 in the same working style as before: draft each, put each online, one student
review at the end, one revision, interactive pictures and playgrounds, a detailed diary, commits at intervals.
**Inferred user intent:** The complete book.
**Commit (code):** the commit that contains this entry

### What I did
- `lib/engine7.js` and `lib/choose.js`: what a step calls is separate from where its buffers lie (`callsOf`, `stepsOf`).
- `lib/program.js` (`programOf`, `runner`), `lib/final.js` (the engine of Chapter 11 by the names of its winners, without tuning),
  `lib/memory.js`, `lib/order.js`, `measure/memory.js`, chapter, figures, two sketches, `play/memory.js`, `checks/14-memory.js`.
- `measure/train-text.py`: a transformer with 114,176 weights, trained on the prose of Chapters 0 to 12. It predicts 64 percent of
  the next characters of Chapter 13. Chapters 17 and 19 need it.

### Why
- Lifetimes per call and not per kernel. A recipe has up to five parts, and its workspaces are what fills the memory.

### What worked
- Largest first, then moving one block in the order: at the bound for our engine after 7 moves and for all of 400 random series.
- The test with NaN in all dead bytes. A shortcut that is forgotten on purpose passes the check for overlaps and fails this one.

### What didn't work
- `TypeError: WebAssembly.Memory(): Property 'initial' must be convertible to a valid number`: kernels with built-in constants
  (`literals`) still list them as parameters, so one block had no size. Their argument is now a plain 0.
- `measure/progress.js` ran for more than ten minutes and I stopped it. The gauge rejected nearly every sample: the clock of the
  machine was 11 to 20 percent below its best. The gauge now corrects for the clock and rejects only half speed.
- After that all times were 1.37 times shorter than those of Chapters 4 to 13. The host is faster today (peak rate 43 instead of 30
  GFLOP/s). `data/gauge.json` holds a factor `book: 1.37` which brings times to the speed of the earlier chapters; the preface says so.

### What I learned
- The engines of Chapters 9 to 13 kept 31 KB of original weights that no kernel reads. A list of blocks and calls shows it at once.

### What was tricky to build
- In place: whether a result may overwrite an input depends on the schedule, not only on the formula. A kernel that adds up in memory
  first sets its result to 0. `nest()` now returns `once`.

### What warrants a second pair of eyes
- `elementwise()` in `lib/memory.js`: index 0 in a dimension of extent 1 counts as the same index.

### What should be done in the future
- Count memory in the choice of Chapter 11 (a fast kernel with a large workspace against a slower one without).

### Code review instructions
- `node tools/book.js claims 14`; start with `lib/program.js`, then the regions of `lib/memory.js`.

### Technical details
- 27 calls, 49 blocks, 19 kernels with 14,011 bytes of WebAssembly, weights 104 KB as the kernels want them.

## Step 2: The engine file again, and Chapter 15

Since Chapter 6 an engine existed only inside the program that had built it. It is a file again, with kernels as WebAssembly, the
calls as lists of numbers, and the original weights. A few kernels prepare the weights when the file is loaded. That made the file
smaller than half, and it gave new weights for old engines away for nothing.

The runtime is one file with 5 KB that requires nothing. The compiler behind it has about 470 KB with the toolkit.

### Prompt Context
**User prompt (verbatim):** (see Step 1)
**Assistant interpretation:** The plan asks for a C++ runtime without Python. Here it is JavaScript without the compiler.
**Inferred user intent:** A runtime that shows what is left when the compiler is gone.
**Commit (code):** the commit that contains this entry

### What I did
- `lib/runtime.js`, `lib/file.js`, `lib/weights.js`, `lib/compile.js`; `minirt build` and `minirt run` for the picture network, with
  `--strip` and `--weights`; `measure/file.js`; three sketches; chapter, figures, check.
- Trained the picture network once more with another seed (`data/pictures-b.onnx`) to have real new weights.

### Why
- Preparation as kernels and not as code in the runtime: the runtime stays ignorant of convolutions and layouts.

### What worked
- Two worker threads with one shared memory: 1.9 times as many requests, no wrong answer.
- 2,000 random flipped bits, without the checksum: 1,263 files load and give slightly different scores, 120 give wrong answers.

### What didn't work
- `TypeError: Cannot perform %TypedArray%.prototype.set on a detached ArrayBuffer`: after `memory.grow` every view is dead. `run`
  makes its views anew; the chapter tells it.
- The first way to say how weights are prepared was in the tactics themselves. It changed listings of Chapters 8 and 9, so it moved to
  `lib/weights.js`, by the name of the constant.

### What I learned
- The input and the output of the engine have the same address, and convolutions 2 and 3 share four kernels. Both came out of earlier
  chapters without anybody asking for them.

### What was tricky to build
- The original weights live in free memory only while loading. After contexts exist, that place is behind their arenas, so `prepare`
  reserves it again.

### What warrants a second pair of eyes
- `place()` checks where a block begins, not how far a kernel reaches. The text says so.

### What should be done in the future
- `minirt run` reads pictures only from the test set.

### Code review instructions
- `node tools/book.js claims 15`; `node bin/minirt.js build data/pictures.onnx -o /tmp/p.engine && node bin/minirt.js run /tmp/p.engine --picture 7`.

### Technical details
- 55,936 bytes: header 2,090, 27 kernels with 16,438, weights 36,464. Prepared weights would make it 122,944; without weights 19,136.

## Step 3: Waiting for orders and waiting for each other, Chapter 16

The plan puts streams, captured graphs and batching into one chapter. What joins them is waiting: a device waits for its host, and
requests wait for each other. There is no GPU here, so the first half works on paper with the cost model of §7.6, and with a small
machine that tries random orders. The second half is a queue, computed and also run with the real engine.

### Prompt Context
**User prompt (verbatim):** (see Step 1)
**Assistant interpretation:** One chapter with a stream scheduler and a load generator.
**Inferred user intent:** The reader understands what a server does to an engine.
**Commit (code):** the commit that contains this entry

### What I did
- `lib/streams.js` (assign, before, events, timeline, clash, tryOrder), `lib/serve.js` (arrivals, serve, highest), `lib/branches.js`,
  `measure/serve.js`, three sketches, `play/serve.js` with a rule that the reader writes, chapter, figures, check.

### Why
- `tryOrder` replaces a race on a real device by all orders that are allowed, at random. A test must not depend on timing.

### What worked
- The check removes each event and shows that something is then unordered, on 300 random graphs. So the events are enough and none is
  superfluous.
- The mean latency of the simulation agrees with the known formula for a queue with fixed service times within 3 percent.

### What didn't work
- The real engine under load. At 80 percent, p99 was 60 ms, then 150, then 220; the model says 1.8 ms. Its service time is the best one,
  from a quiet moment; typical requests here need a third more, and then the load is above 100 percent. My first assertion (at 50
  percent) held in one run and failed in the next. The text now compares at 80 percent and explains which time is the right one for what.
- `serve.empty`, the cost of an empty kernel call, came out as 0.5 ns: V8 inlines the call. The text says "a few nanoseconds".

### What I learned
- A batching window makes every client wait longer at every rate. What it buys is free time on the machine. The table shows both.

### What was tricky to build
- `stream.lastIndexOf(s, -1)` searches from the end, not from nowhere. `previous()` slices first.

### What warrants a second pair of eyes
- The GPU rows rest on two published numbers and a model. The chapter says "on paper" each time.

### What should be done in the future
- Real captured graphs and streams on a device.

### Code review instructions
- `node tools/book.js claims 16`; then the regions of `lib/streams.js` in the order of the chapter.

### Technical details
- Three branches: 50, 38, 25 µs and 44, 80, 112 KB on one, two, three streams; the longest chain is 22 µs.

## Step 4: A third network, and one engine for every length, Chapter 17

The chapter needs a network whose input really has no fixed size. The transformer from Step 1 has it. Its graph is written with the
builder of Chapter 3; an importer for its ONNX file would need more operators, which is a subject of Chapter 18.

The surprise was how little had to change. The fusion of Chapter 7 made 43 kernels of 157 operations without a new rule. The generator
makes each kernel for the largest length and then replaces the ends of loops. The first engine agreed with PyTorch at every length.

### Prompt Context
**User prompt (verbatim):** (see Step 1)
**Assistant interpretation:** The plan's GPT-2 becomes a network that is small enough to live in the page.
**Inferred user intent:** The reader sees each earlier assumption and how it is relaxed.
**Commit (code):** the commit that contains this entry

### What I did
- `tools/make-text.py` → `lib/text.js` (weights as 16-bit floats, 305 KB of base64), `lib/textnet.js`, `lib/textplain.js` (plain loops, for
  pictures and as a second opinion), `lib/dims.js`, `lib/dynamic.js`, `lib/openengine.js`, `lib/opentuner.js`, `lib/openfile.js`,
  `lib/openruntime.js` (format 2), `lib/unsure.js`, `measure/dynamic.js`; two sketches; chapter, figures, check.

### Why
- Distances of the largest size instead of addresses with T. No kernel multiplies by T, and the memory plan for 128 holds for all.

### What worked
- 14 different kernels for 43 calls; at T = 1, 16, 64, 128 within a few percent of engines that were built for one length.
- The check runs random open kernels with every tile and every length, and the whole engine for T from 1 to 128.

### What didn't work
- `AssertionError: padding is defined in two chapters`. The word belongs to convolutions since Chapter 9; the text now refers to it.
- My expectation that a second profile would pay. Tuned for 128, the engine is as fast for one character as one tuned for it, because
  the work falls to the loops for the rest. The chapter reports it as a result.

### What I learned
- `emit.js` could already divide an index by a power of two and start a loop anywhere. Only an extra argument was missing.

### What was tricky to build
- Names of dimensions travel along with the shape arrays (`shape.dims`), because fusion and `canonical` pass these arrays on unchanged.

### What warrants a second pair of eyes
- `bounds()` finds the loops of an index by their variable (`ii` for `i`). A schedule with two levels of tiles for an open index would
  not work, and nothing refuses it.

### What should be done in the future
- Arenas for several lengths; a batch as a second open dimension.

### Code review instructions
- `node tools/book.js claims 17`; then `lib/dynamic.js`, regions `pieces` and `bounds`.

### Technical details
- File of 431,296 bytes; arena 384 KB; 1.52 ms for 128 characters, 13 µs for one.

## Step 5: Chapter 18, a network with operators the compiler does not have

A fourth network was trained for this chapter. It has four operators that our compiler does not know. The chapter runs it with a library of
plain kernels, divides the graph between library and compiler, and then removes the slow parts one by one: 7.7 ms, 1.04 ms, 0.14 ms.
The last section captures graphs from programs.

### Prompt Context
**User prompt (verbatim):** (see Step 1)
**Assistant interpretation:** Fallback, partitioning, plugins and capture, on something small enough to look at whole.
**Inferred user intent:** The reader can decide what to do with an unsupported operator, and knows where graphs come from.
**Commit (code):** the commit that contains this entry

### What I did
- `measure/train-mine.py`, `tools/make-mine.py` → `lib/mine.js` (8,882 weights, 352 of 360 noisy pictures).
- `lib/library.js`, `lib/partition.js`, `lib/plugin.js`, `lib/decompose.js`, `lib/brought.js`, `lib/median.js`, `lib/capture.js`, `lib/flip.js`,
  `lib/rule.js` (moved out of `lib/stages.js`), `measure/parts.js`; playgrounds `parts` and `capture`; two sketches; chapter, figures, check.

### Why
- Levels (even: library, odd: compiler) instead of joining parts and testing for cycles. The proof that nothing is better fits into the text.
- The k largest channels as a formula (count the larger ones), because a sort cannot be written in index notation.

### What worked
- The engine of Chapter 7 compiles a part with several inputs and outputs after one change: every parameter gets a place.
- Fusion puts the decomposed hardswish into the kernel of the plugin for max-pooling without any further work.

### What didn't work
- `AssertionError [ERR_ASSERTION]: fewest parts`: on random graphs, levels that begin at 0 sometimes give one part too many. It happens if
  the longest chain begins with the compiler and another one with the library. `divide` now tries both beginnings and keeps the better one.
- `TypeError: Cannot read properties of undefined (reading '0')` in the hand-written kernels: `loop` of `lib/emit.js` takes carried values
  as `{ v, type }`, not as plain values.
- A plugin's tactic without a line of index notation broke the tuner's lower bound (`N.parse(undefined)`). It now passes the kernel's text.
- First measured, the formula for the largest channels brought nothing (1063 µs instead of 1020), because the rule of Chapter 9 left it to
  the plain loops. Kernels with a plugin operator are tuned now.

### What I learned
- Going from ten to four parts saved 10 percent; two slow functions were responsible for the rest. The chapter says so.

### What was tricky to build
- A question asked during capture needs a graph of its own. `upTo` runs the function again and throws at the i-th question.

### What warrants a second pair of eyes
- `apart()` in `lib/capture.js` takes a last argument without `data` for attributes.

### What should be done in the future
- Parts on different devices. Graph breaks that keep what was computed.

### Code review instructions
- `node tools/book.js claims 18`; then `lib/partition.js`, regions `levels`, `parts`, `divide`.

### Technical details
- 300 random graphs: number of parts equals the longest chain of changes, plus one if chains of that length begin on both sides.

## Step 6: Chapter 19, transformers and generation

The text network now writes. Attention became one operation with one hand-written kernel, and a second program was derived from the first
that computes a single row and keeps keys and values between calls. 100 characters take 1.9 ms instead of 96. The second half of the
chapter treats large networks on paper: bandwidth, continuous batching, pages, several devices, and why TensorRT-LLM left TensorRT.

### Prompt Context
**User prompt (verbatim):** (see Step 1)
**Assistant interpretation:** The plan's chapter on LLM inference, with a network that is small enough to run in the page.
**Inferred user intent:** The reader understands which parts of an LLM server are compiler work and which are not.
**Commit (code):** the commit that contains this entry

### What I did
- `lib/attend.js` (rule, meaning, kernel), `lib/cached.js` (`reading`, `adding`, `engine`, `session`), `lib/steps.js`, `lib/pages.js`,
  `measure/cache.js`; playground *Continue a text*; two sketches; chapter, figures, check.
- `lib/openengine.js` takes parts with a finished kernel, and parts whose loop begins at T − 1.

### Why
- Keys and values are kept as rows of 64 numbers, one for each place, instead of transposed for vector instructions. A new row is then
  contiguous, and the dot products cost about the same.
- The program for one row is derived from the one for all rows, so there is only one description of the network.

### What worked
- Both programs agreed with PyTorch at the first attempt, for every length from 1 to 128, with two texts in turn, and after cutting a text.
- A destroyed arena between two calls does no harm; the check fills it with NaN.

### What didn't work
- `TypeError: tk.seq(…) takes passes, got the string 'attention'`: a sequence of passes has no name.
- Fusing attention brings only 3 percent of time on this machine (1.51 → 1.47 ms). It saves half of the arena. Shortening the chain of
  additions in the kernel changed nothing (256 and 250 µs), so the simpler version stayed. The chapter reports both numbers.
- A check assumed attention scores above 1 for 9 characters. The largest score over the held-out text is 12.6.

### What I learned
- The release notes of TensorRT-LLM 1.3 confirm that the TensorRT backend is gone, but give no reason. The chapter says so and marks its
  explanation as a guess.

### What was tricky to build
- State blocks must not be moved by the planner, and must not take part in it. They are given to it as weights with 0 bytes.

### What warrants a second pair of eyes
- `attend` is described to the fusion pass by a line of index notation that is wrong as a formula and right as a list of reads.

### What should be done in the future
- A batch as a second open dimension, so that several texts share one step.

### Code review instructions
- `node tools/book.js claims 19`; then `lib/cached.js`, regions `reading`, `adding`, `session`.

### Technical details
- Arena 192 KB for reading, 1.5 KB for adding; state 128 KB for a text; 12 to 20 µs for a character.

## Step 7: Chapter 20, finding mistakes and measuring

The last chapter plants three mistakes in the compiler and finds them from the outside: comparison of scores, kernel by kernel, bisection,
reduction, and many builds for mistakes that depend on the tuner. Then it compares an engine with itself, reports four networks in four
programs, and lists what is missing compared with TensorRT.

### Prompt Context
**User prompt (verbatim):** (see Step 1)
**Assistant interpretation:** The plan's final chapter; no GPU, so no TensorRT numbers, and the chapter says so.
**Inferred user intent:** An honest end: what the compiler can do, how one knows, and what to build next.
**Commit (code):** the commit that contains this entry

### What I did
- `lib/debug.js`, `lib/faulty.js`, `minirt debug`, `measure/fair.js`, `measure/report.py`, `measure/report.js`; playground *Find the mistake*;
  one sketch; chapter, figures, check.

### Why
- Mistakes that keep the accuracy were chosen on purpose: 351, 352 and 352 of 360 right. The scores differ by 2.8 to 10.8.

### What worked
- Comparing with right inputs shows that exactly the four kernels with Winograd's method are wrong.
- `reduce` gets from 33 operations to one in 13 tests, and to four for the wrong rule in 7.

### What didn't work
- `TypeError: Cannot convert undefined or null to object` and wrong values in `layers`: values that were fused away have no place, and
  `new Float32Array(buffer, undefined, n)` writes to address 0, over the weights. Only values with a place are set now.
- The rule of Chapter 4 did not apply to the picture network, because a reshape stands between the addition and the convolution. The planted
  rule matches through it.
- The planted memory mistake had no effect on whole runs at first: the engine keeps its own list of functions. `early` returns a new engine.
- PyTorch on the digit network takes 7.4 µs now and took 6.2 µs when Chapter 1 was written, although the machine is faster. The report uses
  the numbers of Chapter 1 for that row and says so.

### What I learned
- An engine compared with itself: 26 to 35 percent of careless comparisons are off by more than 5 percent on this machine, 5 percent with the
  gauge.

### What was tricky to build
- Pieces of a graph have several inputs in any order; `cut` keeps the numbers next to the values that they belong to.

### What warrants a second pair of eyes
- The table in §20.10 about TensorRT is from its documentation and not from use.

### What should be done in the future
- The report on a machine with an NVIDIA GPU, with TensorRT in it.

### Code review instructions
- `node tools/book.js claims 20`; then `lib/debug.js`.

### Technical details
- torch 2.16.0, onnxruntime 1.29.0, one thread; ONNX Runtime refuses the network of Chapter 18 because of `my.lab:MedianFilter`.

## Step 8: The student's review and one revision

A fresh reader went through Chapters 14 to 20 and wrote 39 findings (`review/05-chapters-14-to-20.md`: 4 high, 25 medium, 10 low). All were
answered in a single revision. `review/06-notes.md` says for each what changed. The largest changes are attention by hand (§17.2), an open
number of pictures (§17.7), attention as 13 lines of JavaScript (§19.3), and a server that uses the engine file, contexts and queue together
(§20.9).

### Prompt Context
**User prompt (verbatim):** (see Step 1)
**Assistant interpretation:** One review with a focus on structure and progression, one revision, and one more update online.
**Inferred user intent:** Chapters that a newcomer can follow in order, not only correct ones.
**Commit (code):** 66e6da54 — "Revise Chapters 14 to 19 after the student review", and the two after it

### What I did
- Sections reordered in Chapters 14 to 19 with `work/renumber.py`, which also repairs the references in the book.
- `lib/openpictures.js`, `lib/server.js`, `threads` in `lib/serve.js`, `newRow` in `lib/attend.js`, `place` in `lib/cached.js`;
  `measure/openpictures.js`, `measure/server.js`; sketches *Three places* and *A server and its pauses*.
- The map (`figs/_map.js`) shows clients, queue, contexts, library and persistent memory from Chapter 16 on.
- Exercises: the reason is folded behind *Why?*. Two new exercises in Chapter 19.
- PDF of all 20 chapters: 359 pages.

### Why
- The reader could name each stage of the compiler but had never seen them work together. A server with one number answers that.
- The reader wanted the pictures before the text in Chapter 17. I kept the text first, because §17.3 to §17.6 use it as their example, and
  announced the pictures in the opening instead.

### What worked
- The rule table for named dimensions needed two more lines for the picture network. For 1 to 16 pictures the scores agree with PyTorch's.
- The answers of the server with two threads were equal to those of a single engine in every run.

### What didn't work
- `node tools/book.js pdf` failed in `pdf.mjs:21`, because `CHROMIUM` was not set in that shell. With the variable it works.
- The first measurement of the server gave 1,500 and 5,000 requests per second, the second 1,000 and 5,000, the third 1,500 and 4,000. The
  second ran beside other programs. The text gives the third and says that the values move by 1,000.
- `MaxListenersExceededWarning` in the first server: each wait left an error listener behind.
- A check seemed to hang. It was only slow: Chapter 20 needs 67 s, and two runs did not fit into the limit of 120 s.
- The fold-out for *Why?* did nothing at first, and no test noticed. `build.js` looked for `<em>`, and the renderer writes `<i>`. A look at the
  finished page found it. The repaired pattern then folded a sentence of the preface too, so it now asks for a paragraph with *Exercise*.
- `15-file/damage` wrote *off by Infinity* for one damaged bit. It says *infinite* now.

### What I learned
- With a limit for the slowest percent, a second context brings more than twice as much, on paper (4,400 and 11,000) and measured.

### What was tricky to build
- Times in the book are for the slower machine of the earlier chapters. For a queue it is not enough to multiply the latencies by 1.37. The
  requests must also come faster by the same factor, or the load is wrong.
- Shared memory needs a bit in every kernel. `sharing` sets it in a copy of the file, so the checksum is not looked at there.

### What warrants a second pair of eyes
- The clock in `lib/server.js`. Each thread has its own `timeOrigin`. The first version took it modulo 10⁷ ms, and threads that start on two
  sides of such a boundary would have waited for hours. Now all count from the start of the main thread.

### What should be done in the future
- One compiler instead of four builders (§20.12, project 1).
- A run on a machine with an NVIDIA GPU, with TensorRT in the report.

### Code review instructions
- `node tools/book.js claims`; `python3 tools/shoot.py`; `python3 tools/play-test.py`; then `lib/server.js` and `lib/openpictures.js`.

### Technical details
- 2,775 sketch settings, 20 playgrounds, 20 check scripts and all pages without a problem. The page has 5.4 MB.

## Step 9: Bring the branch up to main for its pull request

The branch had never left the machine it was written on. The first push, on 22 December, was refused, and a zip file went out instead. For the
pull request it now contains today's `main` and the two entries that a new workspace needs here.

### Prompt Context
**User prompt (verbatim):** "open a PR for the textbook branch"
**Assistant interpretation:** Push `textbook/inference-compiler` and open a pull request against `main`.
**Inferred user intent:** The book lives in this repository and not only as a copy in another one.
**Commit (code):** 3e03b23c2 merges `main` (a5b081ae); 13663faf2 registers the app; beac88035 corrects the preface

### What I did
- Merged `main` in a worktree of its own. No conflict.
- `.gate.d/10-suites-packages.ts`: `apps/infer`, 10 tests with checks on. `npm run -w tools/gate plans:update` for the recorded plans.
- `apps/README.md`: one line, which leads to the preface.
- Removed the sentence "Chapters 1 to 13 are written. The others are planned" from the preface.

### What worked
- On Node 22.24, on the merged tree: `apps/infer` 10 of 10 with checks off and on, `apps/workbench/test/languages.test.ts` 9 of 9, the type-checks
  of `apps/infer`, `apps/tensor` and `apps/workbench`, the gate's tests of the recorded plans and of the suites' declarations.
- The book: `npm run build`, `npm run check` (0 errors, 0 warnings), `npm run claims` (all 20 scripts, 1 min 53 s).

### What didn't work
- No failures in these runs. The sentence in the preface was not updated when Chapters 14 to 20 were written, and no check looks for such a
  thing.

### What should be done in the future
- Not run: the full suites (the pull request's CI does that), `tools/shoot.py`, `tools/play-test.py`, a new PDF. The PDF and the page that is
  online still have the old sentence.
- Chapter 10 ranks kernels that are timed alone. Measurements on a GPU have since shown that this can choose the wrong one.

### Code review instructions
- Outside of `apps/infer` and `ttmp`: `git diff main...HEAD -- . ':!apps/infer' ':!ttmp'`.

## Step 10: The three findings of the review of pull request 147

The automatic review found three faults. All three were real: each example from the review failed on the branch as described. The first two sit in
code that the book prints, so listings and text changed with them.

### Prompt Context
**User prompt (verbatim):** "Ok, now address the comments in #147"
**Assistant interpretation:** Check each of the three review comments, repair what is wrong, with a check for each, and push to the branch.
**Inferred user intent:** The pull request can be merged without open findings.

### What I did
- `lib/protobuf.js`: `varint` stops after ten bytes or at the end of the bytes, with an error. Before, `varint(Uint8Array.of(128), 0)` never
  returned, and a cut file froze the page. `fields` now also refuses a field that says it is longer than the bytes that are left; it used to
  return the shorter piece. Chapter 2 says why the limit is there.
- `lib/printers.js`: in WGSL, a product or quotient on the right of `*` or `/`, or under a minus sign, keeps its parentheses.
  `a[i] / (b[i] * c[i])` was printed as `a[i] / b[i] * c[i]`.
- `src/net.ts`: `qmatmul` adds in 32-bit integers. It shared the loop of `matmul`, which rounds to f32 after every addition.
- Checks: `checks/02-engine.js` cuts digits.onnx at every byte; `checks/06-loops.js` evaluates the printed JavaScript and WGSL for nine
  expressions and compares with the interpreter of the loops; `test/net.test.ts` has the example of the review. The gate now expects 11 tests.

### What didn't work
- `-(-a[i])` was printed as `--a[i]` by both printers. In JavaScript that changes the input array. The review did not mention it. My first repair wrote every
  negation as `-(x)`, and `checks/09-conv.js` failed: Chapter 9 prints `s0 = f(s0 + -t0);`. Now only an operand that starts with a sign gets
  parentheses, in WGSL also a product or quotient.
- The new check of Chapter 6 first used arrays of one element and stopped with `mark at least one outer loop with :thread`: the generator leaves out a
  loop that runs once.

### What worked
- Before the repair, the new checks failed: Chapter 2 did not end within 20 s, Chapter 6 stopped at `WGSL for a[i] / (b[i] * c[i])`, the test of
  `qmatmul` gave 0 instead of 1.
- After it: the check scripts of Chapters 2, 4, 6, 7, 9, 13 and 17, `test/net.test.ts` with toolkit checks off and on, the type-check, `build.js`, and the
  checker on Chapters 2 and 6 (0 errors, 0 warnings).

### What should be done in the future
- Not run: the other 13 check scripts, `test/tactics.test.ts`, the gate on uu and bling, the browser tests. No WebGPU device has compiled the
  changed WGSL. The PDF that is online has the old listings.
