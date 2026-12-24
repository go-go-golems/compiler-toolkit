---
Title: Diary
Ticket: CTK-INFER-001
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
LastUpdated: 2026-12-21T20:45:13-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

`docmgr` could not be installed here (Step 1), so this ticket's files were written by hand in its layout.

## Step 1: A real network, honest timings and a book scaffold

Chapter 1 needs a network that was trained, a framework to compare with, and numbers that survive being questioned. I
trained a 64 → 32 → 10 digit classifier in PyTorch, exported it to ONNX, wrote a forty-line eager framework and two
specialized versions of the same network, and timed all of them. The measurements gave the chapter its argument: PyTorch
spends 6.2 µs on one image and 0.05 µs on each further image of a batch, while the book's own framework spends about
1.5 µs plus 10 µs per image. One is dominated by overhead and the other by slow arithmetic, and one experiment tells
them apart.

The book lives in `apps/infer/textbook` and shares the reader and the harness of `os/textbook`.

### Prompt Context

**User prompt (verbatim), first message**

> "@"/mnt/user-data/uploads/60549dd6-PDF_exporter_for_a_web_book.html" @"/mnt/user-data/uploads/f2ff15c9-Textbook_search_and_index_handbook.zip" @https://claude.ai/artifact/JMFakFDym6hN2TtVG8moN4 commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)"

**User prompt (verbatim), second message**

> "Write chapter 1 2 3 , publish after each draft, do a student review focusing on pedagogical structure and progression, and revise once and publish again @https://claude.ai/artifact/JMFakFDym6hN2TtVG8moN4"

**Assistant interpretation:** Write Chapters 1 to 3 of the inference-compiler book by the method of the linked Executable
Textbook Handbook. Update the hosted page after each draft. Have a fresh reader review structure and progression, revise
once, update again. The two attached handbooks describe search, an index and a PDF edition for such a book.

**Inferred user intent:** A real start on the book planned earlier, in the same system as the OS textbook, with a record
of how it was made.

**Commit (code):** see Step 2.

### What I did

- Read `os/textbook/hb/text.md` (the handbook's text), `STYLE.md`, the preface and Chapter 1 of the OS book, its harness,
  reader and exporter.
- `python3 measure/train.py`: scikit-learn's 8×8 digits, 347 of 360 test images right, a 10,039-byte ONNX file with the
  five nodes MatMul, Add, Relu, MatMul, Add.
- `python3 measure/framework.py` and `node measure/js.js`: `data/framework.json`, `data/js.json`.
- `apps/infer/src/probes.ts`: the fused network and three roofline probes, emitted as Wasm through Mid.
- Made `os/textbook/harness/{book-require,check,figs}.js` read `BOOK_ROOT`, and `reader.js` use the book's id as its
  storage prefix, so that a second book can use them.

### Why

- The plan in the Claude Doc used a 784 → 128 → 10 network. MNIST is not reachable from this machine and its weights
  would add half a megabyte to the page. The 8×8 digits ship with scikit-learn, and the whole ONNX file is small enough
  to show byte by byte in Chapter 2.
- The model is written with explicit `@`, `+` and `relu`. `nn.Linear` exports as one Gemm node, which would hide the
  operators the chapters talk about.

### What worked

- All four versions of the network agree bit for bit on 360 images, and with PyTorch to within 5.8e-6.
- ONNX Runtime and PyTorch agree exactly (largest difference 0.0).

### What didn't work

- `pip install torch --index-url https://download.pytorch.org/whl/cpu`: `ERROR: Could not find a version that satisfies
  the requirement torch (from versions: none)`, because the host is not reachable. `pip install torch` from PyPI worked.
- `go install github.com/go-go-golems/docmgr/cmd/docmgr@latest`: `dial tcp: lookup proxy.golang.org on 203.0.113.53:53:
  no such host`. The GitHub release page answered `HTTP/1.1 403 Forbidden`. No docmgr here.
- The first memory probe reported 69 GB/s for 256 MB. The pages had never been written, so all of them were the same
  zero page and the probe read the cache. After filling the memory: 67 GB/s up to 1 MB, about 30 GB/s to 32 MB and
  about 14 GB/s at 64 MB. Chapter 1 uses this as its warning about benchmarks.
- The first timing runs were wrong by up to a factor of two: this virtual machine has slow phases that last whole seconds,
  and measurements taken back to back all landed in one (PyTorch, batch 1: 11.8 µs in one run, 6.2 µs in the next).
  Measuring all cases in interleaved rounds and keeping each case's least disturbed round removed it.

### What I learned

- V8 keeps a typed array of up to 64 bytes inside the JavaScript heap and allocates larger ones outside it. Allocating 32
  floats costs about 0.3 µs and 10 floats about 0.07 µs, which makes allocation the largest part of the eager framework's
  overhead and the cause of its long tail.
- A small network's unused weights decay to subnormal numbers during training. `train.py` writes them as zeros.

### What was tricky to build

- The roofline kernel first stayed at a quarter of the memory limit. Its loop loaded one vector per iteration, so few
  cache misses were in flight at once. Unrolling by four vectors helped; it is still under the limit, as it should be.

### What warrants a second pair of eyes

- `measure/framework.py`: Python's call overhead is part of the PyTorch and ONNX Runtime numbers. The chapter has to say so.
- The changes to `os/textbook`'s harness and reader (7 lines).

### What should be done in the future

- Repeat the measurements on a machine that is not shared, and add a GPU column when one is available.

### Code review instructions

- Start with `apps/infer/textbook/lib/{eager,byhand,bench}.js`, then `measure/js.js`.
- `cd apps/infer/textbook && node measure/js.js && python3 measure/framework.py`.

### Technical details

| one image, median, one thread | µs |
|---|---:|
| `lib/eager.js` | 11.5 |
| the same without allocation / checks and lookups / separate loops | 10.3 / 9.9 / 9.85 |
| PyTorch 2.16, eager | 6.2 |
| ONNX Runtime 1.29 | 4.9 |
| generated Wasm, one function | 0.26 |

## Step 2: Preface and Chapter 1

Chapter 1 argues that one experiment, timing a request at several batch sizes, tells overhead from arithmetic. It then
lists what is known before the first request, which is the reason a compiler can exist. The preface is short and defines
only the bench, a sketch and the conventions. Both went online as a first draft.

### Prompt Context

**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Draft Chapter 1 and put it online before starting Chapter 2.
**Inferred user intent:** See drafts early enough to redirect.
**Commit (code):** b22290a2 "infer/textbook: a second book on the shared reader and harness, with a trained digit network and its measurements"; fe0c1399 "infer/textbook: preface and Chapter 1, what an inference compiler does"

### What I did

- `chapters/00-preface.md`, `chapters/01-overhead.md`, six figures, four sketches, `checks/01-overhead.js`.
- `tools/book.js paste` cuts listings out of `lib/*.js` between `//#region` marks, so that a listing cannot differ from the
  code on the bench; `tools/book.js check` fails when one does.
- `tools/shoot.py` serves the page under a hosted page's content policy, opens every link at 1440 px and 390 px, in light
  and dark, and reports script errors and overflow.
- Created the artifact https://claude.ai/artifact/9biVytjyaXNfSFBQjiv7cM (private), version 1797904479-2407.

### Why

- Two engines with opposite diagnoses teach the method better than one. PyTorch at batch 1 is 99 % overhead; the book's
  plain JavaScript framework is 86 % arithmetic.
- The browser's clock moves in steps of 100 µs, so the latency sketch reports how many requests it had to put in a sample.

### What worked

- `node tools/book.js claims`: `checks/01-overhead.js: ok`. `python3 tools/shoot.py`: `no problems`.

### What didn't work

- `node tools/book.js check`: `Error: Cannot find module '…/apps/infer/textbook/reader/renderer.js'`. The shared checker
  loaded the renderer from the book's own root. Changed to a path relative to the harness.
- `TypeError: Cannot read properties of undefined (reading '1')` in `figs/01-overhead/roofline.js`: `make-measured.js`
  rounded 262,144 to five digits, so a lookup by size found nothing. Whole numbers are no longer rounded.
- The checker refused `"median" is used before "median" is defined in bold` in the caption of Figure 1.2. Reworded.

### What I learned

- Figure text and listings have about 68 characters of width at 1440 px. The style guide now says so.

### What was tricky to build

- The order of terms. "Runtime" and "engine file" were needed in §1.6 and §1.7 although Chapter 2 builds them, so they are
  defined in §1.6.

### What warrants a second pair of eyes

- §1.5: whether the roofline belongs in the first chapter, or makes it too long.

### What should be done in the future

- N/A until the review.

### Code review instructions

- `cd apps/infer/textbook && npm test`, then open `dist/index.html`.

### Technical details

- t(B) = a + b·B, weighted least squares with weights 1/t²: PyTorch a = 6.50 µs, b = 0.0553 µs; `lib/eager.js` a = 1.59 µs,
  b = 10.09 µs.

## Step 3: Chapter 2, from an ONNX file to an answer

The chapter opens with a real session of three commands and then builds what they call: a protobuf reader, a topological
order, a plan, an engine file and a runtime. The engine gives the same digit as ONNX Runtime on all 360 pictures, with a
largest score difference of 5.7e-6.

### Prompt Context

**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Draft Chapter 2 and update the page.
**Inferred user intent:** As in Step 2.
**Commit (code):** see Step 4.

### What I did

- `lib/protobuf.js`, `lib/onnx.js`, `lib/engine2.js`, `bin/minirt.js`; five figures, one walkthrough, three sketches;
  `measure/engine.js`; `checks/02-engine.js`, which runs the three commands and compares their output with the listing.

### Why

- The reader handles only what `digits.onnx` contains and refuses the rest with a message. The chapter uses that refusal to
  make a point that Chapter 3 depends on.
- Weights are aligned to 64 bytes. In the ONNX file W1 starts at byte 302, where JavaScript refuses to lay a Float32Array,
  so the reason for alignment can be shown as an error message.

### What worked

- The reader, plan and runtime gave the right answer on the first run. The order walkthrough is generated from
  `topological()` and throws if they disagree.

### What didn't work

- `WebFetch` of the `onnx.ai` operator pages returned only their navigation, and GitHub's `onnx.proto` was rate-limited
  twice. Field numbers and operator definitions come from the installed `onnx` 1.24 package instead, which carries the
  same texts.
- The checker compared the link parameter `two%20branches` without decoding it. Fixed in the shared checker.
- resvg draws the arrowheads of vertical arrows sideways in the PNG previews. Chromium draws them correctly.

### What I learned

- Loading the engine takes 5 µs and reading the ONNX file 12 µs, so nothing in this chapter can be argued from build time.
  The reasons for the file are separation and where errors appear.

### What was tricky to build

- Saying what an ONNX file does not contain. The transcript shows everything it has, so the text can point at the absence.

### What warrants a second pair of eyes

- §2.2 is the densest part. A reader who does not care about bytes has to be able to skim it.

### What should be done in the future

- N/A until the review.

### Code review instructions

- `node bin/minirt.js inspect data/digits.onnx`, then `lib/engine2.js` from top to bottom.

### Technical details

- Engine file: 8 bytes `minirt02`, a little-endian 32-bit header length (624), JSON, padding to 640, weights at multiples of 64.

## Step 4: Chapter 3, an IR and three ways to be caught

The chapter needed an opening in which the compiler is wrong and nobody notices. Planting mistakes gave a stronger one than
planned: of five wrong engines two keep the correct score of 347, and leaving out the last addition raises it to 348. The
IR, the verifier, the reference interpreter, the tolerance and the random networks then each answer a part of the question
of how to notice.

### Prompt Context

**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Draft Chapter 3 and update the page.
**Inferred user intent:** As in Step 2.
**Commit (code):** d65ea7cf "infer/textbook: Chapter 2, the smallest complete engine"; Chapter 3 in the commit after this entry.

### What I did

- `lib/ir.js` (five operations on compiler-toolkit, each with a type rule and a meaning), `lib/engine3.js`,
  `lib/kernels3.js`, `lib/testing.js`, `lib/bugs.js`; `measure/ir.js`; four figures, one walkthrough, three sketches.
- `minirt print` and `minirt test`; `minirt build` now goes through the IR.
- The engine file no longer contains tensor names. Chapter 2's transcript, figure and exercise were updated (10,176 bytes,
  header 444).

### Why

- With the names gone, the compilers of Chapters 2 and 3 write the same file byte for byte, which the check asserts. It is
  the shortest proof that the IR costs nothing at run time.
- The meanings add in 64-bit arithmetic and share no code with the kernels. An interpreter that calls the kernels would hide
  their mistakes.
- The plan listed "shrinking" as a term. Comparing every intermediate buffer finds the operation to blame with less
  machinery, so the term was dropped.

### What worked

- 20,000 random networks: no disagreement, largest distance 0.29 of the tolerance.
- All seven planted bugs found, median 13 networks or fewer, longest search 135.

### What didn't work

- Shortening a line of `randomGraph` for the listing changed the order in which the pool is indexed, and with it every
  numbered network. The worked example moved from number 2,205 to 19,785, and `measure/ir.js` was run again.
- `checks/02-engine.js`: `02-engine does not say "| 11.7 µs |"` after re-measuring. The check did its job; the text follows
  `data/engine.json` again.

### What I learned

- Chapter 1's `add` kernel is itself the best planted bug. It repeats b from left to right, which is right for the shapes
  Chapter 1 allows and wrong for a column. Widening the type rule without touching the kernel is a mistake anyone could make.

### What was tricky to build

- Choosing an example for the tolerance. Column 0 of picture 37 has terms of total size 6.9 that cancel to 0.00024, so its
  rounding error is a thousandth of the result, and a purely relative tolerance rejects a correct engine.

### What warrants a second pair of eyes

- `randomGraph`: lengths up to 5 and up to six operations. The chapter says what this cannot find.

### What should be done in the future

- Chapter 4 needs the comparison of the IR before and after a rewrite.

### Code review instructions

- `lib/ir.js`, then `lib/testing.js`; `node bin/minirt.js test --graphs 1000`.

### Technical details

- Accept when |x − y| ≤ 1e-5 + 1e-5·|y|.

## Step 5: Search, an index and a printed edition

The search and index handbook and the PDF exporter were adapted to a second book. Both work on this book and the OS textbook
still builds with the shared files.

### Prompt Context

**User prompt (verbatim):** see Step 1 (the attached PDF exporter page and "Textbook search and index handbook")
**Assistant interpretation:** Give the book the search, index and PDF that the attachments describe.
**Inferred user intent:** A book that can be looked things up in and taken away.
**Commit (code):** c67a680c "infer/textbook: search, index and printed edition; the shared exporter and reader accept a second book"

### What I did

- `reader/search.js`, `reader/extra.js` (index built from the glossary and the listings), `reader/print.css`;
  `tools/search-test.py` with queries whose section is known.
- `os/textbook/exporter/{book-print.mjs,pdf.mjs}`: `BOOK_ROOT`, index as back matter, a print.css hook, `CHROMIUM`.

### Why

- One exporter for both books. A copy would drift.

### What worked

- 17 queries find their section, 0 dead index links.

### What didn't work

- The browser version that npm's Playwright expects is not installed here. `CHROMIUM` names the one that is.

### What I learned

- The index needs nothing by hand: the first bold use of a glossary term is its definition.

### What was tricky to build

- The bug sketch printed empty because its link pinned no step. Links that will be printed need a `step`.

### What warrants a second pair of eyes

- The exporter changes, since the OS textbook uses the same files.

### What should be done in the future

- N/A

### Code review instructions

- `python3 tools/search-test.py`, then `CHROMIUM=… node tools/book.js pdf`.

### Technical details

- Two passes: the first finds the page numbers, the second prints them.

## Step 6: The student review

One fresh reader, without the author's context, read the three drafts in order as a student would and reported on structure
and progression only. The report has 10 high, 24 medium and 10 low findings. It was triaged in writing before any text changed.

### Prompt Context

**User prompt (verbatim):** "Write chapter 1 2 3 , publish after each draft, do a student review focusing on pedagogical structure and progression, and revise once and publish again @https://claude.ai/artifact/JMFakFDym6hN2TtVG8moN4"
**Assistant interpretation:** A review by a separate reader, focused on structure and progression.
**Inferred user intent:** Find what a student stumbles over before the text settles.
**Commit (code):** report and notes in 4217df13

### What I did

- `review/BRIEF.md` (what to look for), `review/01-newcomer.md` (the report), `review/02-notes.md` (the triage).

### Why

- The handbook asks for a reader who did not write the text, and for notes before revising.

### What worked

- The reader found factual errors as well: the arithmetic limit P is WebAssembly's and not the processor's, the plan does
  not record element types, and one gap in the engine file was missing from its figure.

### What didn't work

- The roofline section did not teach its model: the measured points rise where the model says memory no longer limits.

### What I learned

- Four ideas arrived before the problem they solve: ordering, the byte format, use–def chains and vector arithmetic.

### What was tricky to build

- N/A

### What warrants a second pair of eyes

- One reader is one opinion. The two declined findings are listed with reasons in `review/02-notes.md`.

### What should be done in the future

- A second reader for Chapter 4 together with this revision.

### Code review instructions

- Read `review/01-newcomer.md` and `review/02-notes.md` side by side.

### Technical details

- N/A

## Step 7: One revision of all three chapters

Chapter 1 now measures first, says what is known before a request, and only then speaks of fast arithmetic. Chapter 2 has its
first answer in §2.3, and everything after it repairs a working program. Chapter 3 asks one question of every check: which of
the six compilers from §3.1 is caught now?

### Prompt Context

**User prompt (verbatim):** see Step 6
**Assistant interpretation:** Revise once and update the page.
**Inferred user intent:** As in Step 6.
**Commit (code):** 4217df13 "textbook: revise the preface and Chapters 1 to 3 after the student review"

### What I did

- `lib/engine2.js` split into `makePlan`, `prepare`, `topological`, `writeEngine`, `load`; `lib/ir.js` split into meanings and
  type rules; `measure/ir.js` measures all six compilers under every check, and the chapter ends with that table.
- The roofline moved to `parked/08-roofline/`, use–def chains to `parked/04-use-def/`, each with text, figure and sketch.

### Why

- Answers before refinements. A reader who has seen a 4 come out of the engine has a reason to care about file formats.

### What worked

- `node tools/book.js claims` recomputes every number of the new text; all three scripts pass.

### What didn't work

- `makePlan` on reversed nodes: `TypeError: Cannot read properties of undefined (reading 'shape')`. The chapter uses it as
  the problem that §2.4 solves.
- Two terms were used before their definition in Chapter 1 ("engine", "IR"). The checker found both.

### What I learned

- The verifier catches none of the six compilers of §3.1. It is there for mistakes in the import, and the chapter now says so.

### What was tricky to build

- `agrees` needs `planOf`, which belongs at the end of the chapter. It is named in §3.5 with a pointer to §3.9.

### What warrants a second pair of eyes

- The claim that PyTorch reaches 87 GFLOP/s comes from the fitted slope, not from a direct measurement.

### What should be done in the future

- The plan document still shows the roofline in Chapter 1 and a 784→128→10 network.

### Code review instructions

- `node tools/book.js claims && node tools/book.js check`

### Technical details

- Checks by engine: `data/ir.json`, table `six`.

## Step 8: 22 more pictures and ten playgrounds

The book had nine sketches, each tied to one paragraph. It now has 31, and ten playgrounds that take over the page and let the
reader do what they like to the book's own compiler. A list page shows all of them, and the sections link to the ones they need.

### Prompt Context

**User prompt (verbatim):** "make a whole wide variety of interactive visualizations, and also playgrounds that are more like sandboxes to try out different things"
**Assistant interpretation:** Many small pictures with controls for Chapters 1 to 3, and open sandboxes beside them.
**Inferred user intent:** Learn by handling the thing, and go beyond what the text foresees.
**Commit (code):** 686898e2 (pictures), 4c3b47b8 (playgrounds, list page, links), and the commit "PDF button, saving files"

### What I did

- Sketches: loops, cache, lanes, neurons, batching, warmup, fusion, garbage; makeplan, schedule, varint, align, payoff,
  twofiles; broadcast, float, ssa, wall, tolerance, cancel, differ, reach.
- Playgrounds (`play/*.js` on `reader/play.js`): network, compiler, kernel, draw, graph, bytes, fuzz, sums, race, scratch.
- `lib/guard.js` puts a counter into every loop condition; `lib/netlang.js` reads networks written as text; `lib/ort.js` holds
  ONNX Runtime's recorded scores, because a page cannot run it.
- The shared reader passes pointer events to sketches that export `pointer`.
- Tests: `tools/try-sketches.js` (every setting, random clicks), `tools/play-test.py` (every control, desk, dark and phone).

### Why

- The sandboxes run the libraries of the book with the edited region replaced, so there is no second compiler to keep in step.
- Workers from blob addresses are refused on the hosted page (see the workbench). The guard makes them unnecessary.

### What worked

- 1,123 settings of 31 sketches without an error; ten playgrounds without an error in three layouts.
- Every challenge with an automatic tick was solved once in a browser or by a search. The generator can beat the book's on all
  seven bugs (length 12, side 8, no lengths of 1, square 0.4, only the last value read).

### What didn't work

- `argmax({ data: y })`: `TypeError: Cannot read properties of undefined (reading 'length')`; the library's argmax needs a shape.
- The harder exam rejected the correct compiler on 7 of 300 larger networks. The tolerance of §3.5 is fixed, and long networks
  of wide matrices produce large intermediate numbers. The exam allows a difference in proportion to the largest number.
- `publish_files` with capabilities on an existing artifact: HTTP 422. Capabilities of an existing page are declared separately.
- `replaceChildren(…, null)` writes the word "null" into the page.

### What I learned

- Exchanging two loops makes the book's matmul about twice as fast in JavaScript, and skipping zero pixels five times on a
  digit. Chapter 6 should start from that.

### What was tricky to build

- Going back from a playground to the same line of the chapter. The reader resets the scroll position when it routes, so the
  playground page stores it and restores it after the route.

### What warrants a second pair of eyes

- `lib/guard.js` finds loops with a scanner, not a parser. A regular expression literal that contains a quote would confuse it.
- The hosted page itself was not opened by a test. The tests serve the same file under the same content policy.

### What should be done in the future

- Playgrounds for the GPU chapters, when there are any.

### Code review instructions

- `reader/play.js`, then `play/compiler.js`. Run `node tools/try-sketches.js` and `python3 tools/play-test.py`.

### Technical details

- Artifact: https://claude.ai/artifact/9biVytjyaXNfSFBQjiv7cM, private. PDF: 83 pages, stored as an asset of the page.
