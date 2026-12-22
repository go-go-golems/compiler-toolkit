---
Title: Diary
Ticket: CTK-INFER-002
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
LastUpdated: 2026-12-21T23:25:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

Written by hand in docmgr's layout, as in CTK-INFER-001 (docmgr cannot be installed here).

## Step 1: A second network, and Chapter 4 on rewriting

Chapters 4 to 13 need more than the digits network: convolutions to choose algorithms for, a branch to fuse around,
layouts that disagree. I trained a small convolutional network on the same digits, enlarged to 32 × 32, and extended the
IR, the kernels and the importer to run it. Chapter 4 then removes what its export left behind: transposes, batch
normalizations, constants.

The rules were the interesting part, because three plausible ones were wrong and only random networks showed it. All three
are told in the chapter.

### Prompt Context
**User prompt (verbatim):** "now do chapters 4 - 13."
**Assistant interpretation:** Continue the plan's chapters with the working style of CTK-INFER-001: commit at intervals, keep
this diary, put each draft online, one student review, one revision, interactive pictures and playgrounds.
**Inferred user intent:** A complete, executable Part II and III, of the same quality as Part I.
**Commit (code):** 555b88f7 — "infer/textbook: Chapter 4, rewriting the graph; a second network, attributes and n-dimensional tensors"

### What I did
- `measure/train-pictures.py` trains the network and exports it (9,187 weights, 38 operations, 352 of 360 right).
- `lib/onnx4.js`, `ir4.js`, `kernels4.js`, `engine4.js` extend Chapters 2 and 3 to n dimensions and attributes.
- `lib/rewrite.js` holds the rule sets; `lib/testing4.js` compares a pass before and after on random networks.

### Why
- One network for all of Chapters 4 to 13 lets a reader follow the same 32 steps from 17 ms downwards.

### What worked
- 38 operations become 33, and the answers of all 360 pictures differ by at most 0.00002.

### What didn't work
- `div-to-mul` matched its own replacement and fired without end: `fired 10000 times`. The condition `!x.is('weight')` ended it.
- Folding a factor of shape [1,1,1,1] into the weights of a matmul made the weights 4-dimensional. Random network 189 found it.
- Dead operations counted as users of a value and blocked rules, so dead code elimination went inside the loop.

### What I learned
- The toolkit's rule driver reports only whether anything changed. To count firings, wrap each rule's `.to`.

### What was tricky to build
- Reshape shares the buffer of its argument. `planOf` marks such buffers with `same`, or the engine copies for nothing.

### What warrants a second pair of eyes
- The conditions of `mul-into-matmul` and `norm-into-conv` in `lib/rewrite.js`.

### What should be done in the future
- One transpose is left in the network. Chapter 11 comes back to it.

### Code review instructions
- Start at `lib/rewrite.js`; run `node tools/book.js claims` in `apps/infer/textbook`.

### Technical details
- Rules before and after: 38 → 33 operations, 38 → 32 steps of the plan, 22 firings, 3 ms.

## Step 2: Four GPU kernels, and a GPU on paper

There is no GPU on this machine. I decided that WebAssembly carries every printed measurement and WebGPU carries the
teaching of GPUs: kernels run on Chromium's software adapter to check their results, and the reader's own GPU gives the
speeds. For what a chapter has to explain in numbers, `lib/gpumodel.js` executes a kernel thread by thread and counts steps
by four rules.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Chapter 5 of the plan.
**Inferred user intent:** see Step 1
**Commit (code):** 71a29744 — "textbook: Chapter 5, the GPU as a compile target (first draft), with a GPU on paper and a GPU playground"

### What I did
- `lib/wgsl.js` (relu, transpose, sum, matmul), `lib/gpu.js` (open, compile, launch, download, profile), `lib/gpumodel.js`.
- `measure/gpu.py` runs all kernels on SwiftShader against the definitions and writes `data/gpu.json`.
- `tools/gpu-test.py` clicks through the sketch and the playground that use the GPU.

### Why
- A model with four rules explains divergence, lines of memory and barriers without hardware, and it is honest about being one.

### What worked
- All eight kernel checks agree with the definitions; the sum without barriers gives NaN in one order of the groups and the
  right answer in the other, which is the lesson of §5.6.

### What didn't work
- `checks/05-gpu.js` failed on three numbers I had written from an earlier run with other random input
  (`05-gpu does not say "| in random order | 6,144 | 53 % |"`). The text was corrected; this is what the checks are for.

### What I learned
- Playwright's Chromium offers WebGPU with `--enable-unsafe-webgpu --use-webgpu-adapter=swiftshader --enable-features=Vulkan`.

### What was tricky to build
- A kernel in the model is a generator that says what it does before it does it, so that a whole group can be stepped together.

### What warrants a second pair of eyes
- `profile` in `lib/gpu.js` on a real GPU; it has only run on the software adapter.

### What should be done in the future
- Record a profile of a real GPU and print it beside the data sheet of the H100.

### Code review instructions
- `python3 measure/gpu.py`, `python3 tools/gpu-test.py`, `node checks/05-gpu.js` through `node tools/book.js claims`.

### Technical details
- H100 numbers come from NVIDIA's data sheet; launch cost from arXiv 2004.05371.

## Step 3: A generator of kernels

Chapter 6 needed the piece that all later chapters stand on: from a line of index notation and a schedule to JavaScript,
WebAssembly and WGSL. A schedule is a line of words such as `ii:2 jj:16 k i:unroll j:vector`. The generator solves the
conditions of padding for loop bounds, cuts loops where a condition changes, and writes versions for full tiles, rests and
borders. The second network went from 16.6 ms with plain kernels to about 0.5 ms.

The user asked in the middle of this step not to spend much on timings. From here on a chapter's table comes from one short
run, and the text reads the numbers from `data/*.json` when the book is built.

### Prompt Context
**User prompt (verbatim):** "yeah don't go crazy on the timing measurements. it's clear they're going to be off, we can fill them in later"
**Assistant interpretation:** One quick timing per table, easy to replace later; no careful repetitions.
**Inferred user intent:** Progress on content and correctness rather than on numbers from a shared machine.
**Commit (code):** 8687aa0b — "textbook: Chapter 6, generating kernels from loops (first draft): …"

### What I did
- `lib/lin.js` (indices as sums, ranges), `lib/notation.js` (parser, `describe`), `lib/loops.js` (`nest`), `lib/addresses.js`
  (pointers), `lib/printers.js` (JS, WGSL), `lib/emit.js` (WebAssembly through ctk-mid), `lib/engine6.js` (engine, cache).
- `tools/fill.js` replaces `{{ms(loops.net.plain)}}` in a chapter by the measurement when the book is built.
- `lib/testing6.js` hunts for wrong results with random kernels and random schedules.

### Why
- One tree for three printers keeps the chapters on fusion, matrix products and convolutions about decisions, not about emitters.

### What worked
- The first WebAssembly kernel was right on its first run, and `ii:2 jj:16 k i:unroll j:vector` reached about the peak that
  Chapter 1 measured. 6,000 random cases pass, four of five to the last bit.

### What didn't work
- `y[n,d,p,q] = … n cc:16 d pp:2 j ii:16 i c p:unroll q:vector` differed by 14.27: a border column was in a vector group in one
  part of the loop over j and alone in another. Columns at a border are now always alone.
- A filter of one row with padding 1 left results without any term, and the generator dropped the code that writes them
  (`differs by 777`, the value the output was filled with). Such results are now set to zero first.

### What I learned
- Conditions with one variable that belong to inner loops must survive simplification, although their range proves them.

### What was tricky to build
- Deciding where to cut. Only loops whose conditions involve an unrolled or vector loop are cut; the others get max/min bounds.

### What warrants a second pair of eyes
- `go` in `lib/loops.js`: it is dense. The random test is the safety net.

### What should be done in the future
- Vector loops over a summed index (they change the order of additions) are refused, not supported.

### Code review instructions
- `node -e "require('./measure/setup.js'); console.log(require('book:lib/testing6').hunt(1000))"` in `apps/infer/textbook`.

### Technical details
- `lib/mid.bundle.js` is built with `esbuild tools/mid-entry.ts --bundle --minify --format=iife --global-name=CTKMID --conditions=ctk-source`.

## Step 4: Fusion by substitution

A kernel is a line of index notation since Chapter 6, so merging two kernels is replacing a read by what was written there.
That one idea covers chains, epilogues after a sum, and transposes that disappear into an index. The second network goes from
32 kernels to 11 with the same bits in every answer.

The interesting result is that the measured time hardly moves on this processor, while a model with NVIDIA's numbers predicts
a third of the time on an H100. The chapter says so instead of hiding it.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Chapter 7 of the plan.
**Inferred user intent:** see Step 1
**Commit (code):** ea498265 — "textbook: Chapter 7, fusion (first draft): …"

### What I did
- `lib/fuse.js` (`kernelsOf`, `merge`, `fuse`, `cost`, `byModel`), `lib/engine7.js`, `lib/testing7.js`, `lib/profiles.js`.

### Why
- Single-result kernels cannot create cycles if all inner values are used only inside, so counting users replaces a graph search.

### What worked
- Policies `none`, `chains`, `once` and `all` give identical bits on the network and pass 150 to 200 random networks each.

### What didn't work
- `how far does b run?`: after merging into a mean over a dimension of size 1, no array told the range of the sum. Sums can now
  carry it: `sum(b:1,c)`.
- Network 45 with policy `all` differed by 1.64: a padded read of a tensor with one column became index 0 and lost its padding.
- `RangeError: Maximum call stack size exceeded`: `mergeAnywhere` accepted a convolution inside another one. It now refuses sums.

### What I learned
- All three mistakes are about dimensions of size 1 or about padding. Random shapes should contain many ones.

### What was tricky to build
- Reads through a reshape: the same buffer has two shapes. `lined` matches indices when only dimensions of size 1 differ.

### What warrants a second pair of eyes
- `mergeAnywhere` in `lib/fuse.js`, the condition for padded reads.

### What should be done in the future
- Kernels with several results are explained (cycles) but not built.

### Code review instructions
- `node -e "require('./measure/setup.js'); console.log(require('book:lib/testing7').hunt(200,{policy:'all'}))"`

### Technical details
- Predicted on the H100 profile: 96.6 µs for 32 kernels, 33.3 µs for 11, 30.3 µs for 10.

## Step 5: Matrix products in tiles

Chapter 8 explains why `ii:2 jj:16 k i:unroll j:vector` is a good schedule and why it fails for 1,024 × 1,024: 4,096 bytes per
row put all lines of a tile into the same set of the cache. Packing the constant weights repairs it. The generator needed one new
fact for packed layouts, that a tile loop takes only multiples of its step.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Chapter 8 of the plan, with the roofline that was parked after the first student review.
**Inferred user intent:** see Step 1
**Commit (code):** e22d3e7d — "textbook: Chapter 8, matrix multiplication and Tensor Cores (first draft): …"

### What I did
- `lib/matmul.js` (`pack`, `template`), `tiled` in `lib/wgsl.js` and `gpumodel.js`, `$step` in `lib/lin.js`.

### Why
- One template with four numbers gives Chapter 10 something to tune.

### What worked
- 1,024 × 1,024 goes from about 10 to about 25 GFLOP/s with packed weights. Tiles on the GPU model cut the lines to a fourteenth.

### What didn't work
- The first packed kernels ran at half speed: `p[j/16,k,j%16]` became four single loads. The generator now looks at the four
  positions and emits a vector load if they are neighbours.

### What I learned
- Timings on this machine vary by a factor of two between minutes. The grid of register tiles is measured in three rounds.

### What was tricky to build
- `(64*(jj/16))` has to become `4*jj`. The division keeps a fraction until the position is multiplied by the size of a tile.

### What warrants a second pair of eyes
- `divide` in `lib/lin.js`.

### What should be done in the future
- The numbers of the grid should be taken again on an idle machine.

### Code review instructions
- `node checks/08-matmul.js` through `node tools/book.js claims`.

### Technical details
- L1 of this machine: 48 KB, 12 ways, 64 sets of 64-byte lines (`getconf -a`).

## Step 6: Five ways to convolve

Chapter 9 adds recipes: several small kernels with buffers between them and constants prepared at build time. im2col, Winograd
for 2 × 2 and 4 × 4 results, and channels last are each about twenty lines of index notation. No method wins on all six
convolutions, which is the argument for a tuner.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Chapter 9 of the plan.
**Inferred user intent:** see Step 1
**Commit (code):** 2df0b927 — "textbook: Chapter 9, convolution (first draft): …"

### What I did
- `lib/conv.js`; literals in `nest` (known numbers written into the code, terms with a zero removed).

### Why
- Winograd's matrices are mostly zeros and ones. Without literals the additions would be multiplications.

### What worked
- All recipes were right on the second network at once; the six convolutions went from about 474 to about 184 µs in that run.

### What didn't work
- Random network 47: fusion had put a transpose into the convolution (`a[n,c,q+j,p+i]`), and two recipes assumed the usual order.
  `facts` now compares the indices and returns null.
- `B is a literal; unroll the loops over its indices`: the row index of B has to be unrolled as well.
- `q runs to 18, but a ends at 17`: Winograd's first step reads past a picture without padding. Such reads count as zero.

### What I learned
- Winograd with 4 × 4 results has about six times the rounding error of the direct way, and 2 × 2 slightly less than it.

### What was tricky to build
- A kernel without a sum that reads outside has to write a zero first. The generator of Chapter 6 left the statement out.

### What warrants a second pair of eyes
- The shapes that two parts give to the same buffer (`shapes` in a part).

### What should be done in the future
- Groups and dilation are refused by the importer.

### Code review instructions
- `checks/09-conv.js` runs every recipe on 24 random convolutions with an epilogue, two requests each.

### Technical details
- Relative errors against 64-bit arithmetic: 1.6e-7 direct, 1.4e-7 for 2 × 2, 9e-7 for 4 × 4.

## Step 7: A tuner that measures fairly

The tuner is short. Making it choose well was not: the first version compared how fast candidates were in their first
millisecond, before the browser had improved their code, and chose badly.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Chapter 10 of the plan, plus a playground in which readers enter their own tactics.
**Inferred user intent:** see Step 1
**Commit (code):** 8c5ea7b9 — "textbook: Chapter 10, tactics and the auto-tuner (first draft): …"

### What I did
- `lib/tuner.js` (tactics, `alone`, `sample`, `atLeast`, `tune`, `TimingCache`, `climb`), `play/tuner.js`, three sketches.

### Why
- A lower bound from the arithmetic excludes candidates safely; a model that only estimates could exclude the best one.

### What worked
- 499 → 215 µs per request in a calm run. The mean, which nobody had looked at, became ten times as fast.

### What didn't work
- One short sample per candidate chose `channels last Q=6 D=8` for the second convolution because the others had been timed cold.
  Every candidate now runs for 5 ms before it counts.
- `q cannot be unrolled here: the number of its steps is not fixed`: border tiles need code of their own when j is outside.
- With a peak of 30 GFLOP/s the bound excluded candidates for the mean that were faster than the bound. The peak is measured too,
  so the tuner takes 40.

### What I learned
- The random test ignored `… not fixed` as "does not apply" and hid the border problem.

### What was tricky to build
- Ties: of all candidates within two percent of the best, the first in the list wins, or engines change with every build.

### What warrants a second pair of eyes
- The key of the timing cache.

### What should be done in the future
- Time the best few whole engines, not only kernels.

### Code review instructions
- `checks/10-tactics.js` drives `tune` with an artificial clock.

### Technical details
- 167 candidates for 11 kernels; about 7 s for a build with an empty cache, 0.2 s with a full one.

## Step 8: One choice for the whole graph

Chapter 11 needed a case in which local choices lose. Winograd's method with channels last turned out to be faster than with
channels first, because no step has to gather pixels. Kernels now exist in two layouts, and a solver that keeps the cheapest way
to every state chooses exactly.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Chapter 11 of the plan.
**Inferred user intent:** see Step 1
**Commit (code):** "textbook: Chapter 11, choosing for the whole graph (first draft): …"

### What I did
- `lib/layout.js` (`stored`, `directLast`, `winogradLast`, `convert`), `lib/choose.js` (`solve`, `tryAll`, `build`), `lib/chain.js`.

### Why
- A frontier of living tensors makes dynamic programming exact on graphs with branches, and residual networks have few of them.

### What worked
- `solve` equals trying everything on 300 random graphs. The remaining transpose of Chapter 4 vanishes into the layout.

### What didn't work
- An exercise claimed six states where only four can occur; the check failed (`4 == 6`) and the text now explains both numbers.

### What I learned
- The predicted order of the best three engines is not the measured one. Sums of kernel times leave out the cache.

### What was tricky to build
- A tensor may exist in two layouts at once, and a conversion is paid once for all its users. Both belong to the state.

### What warrants a second pair of eyes
- `build` in `lib/choose.js`, the bookkeeping of buffers per layout.

### What should be done in the future
- Blocked layouts (NCHW4c) would make the choice richer.

### Code review instructions
- `checks/11-graph.js` builds engines for six random assignments and compares their scores.

### Technical details
- Channels-last Winograd: about 27 µs instead of 41 µs for the second convolution; a reformat takes about 2 µs.

## Step 9: Fewer bits, and saying so in the network

Chapter 12 asks how many bits the second network needs and gives the network a way to say it: two operations, quantize and
dequantize. The experiments compute exact numbers (right answers, error of the scores) and no times, so nothing in the chapter
depends on the machine.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Chapter 12 of the plan, with sketches and a playground.
**Inferred user intent:** see Step 1
**Commit (code):** 93b4da59 — "Textbook: Chapter 12, reduced precision and quantization"

### What I did
- `lib/formats.js` (fp16, bf16 by rounding), `lib/quant.js` (scales, calibration, `insert`, element types), `lib/quanttest.js`,
  `lib/calibration.js` (64 training pictures), `measure/quant.js`; sketches `formats`, `calibrate`; playground `quant`.
- The IR printer now shows the element type of a value (`i8[…]`), and a verifier refuses whole numbers where real ones belong.

### Why
- 360 pictures cannot tell 8 bits from 32. The test set is the same pictures moved by one pixel in four directions, 1,800 in all,
  and the error of the scores is reported beside the count, because it grows steadily where the count jumps.

### What worked
- 8 bits: 1,763 of 1,800 right (1,762 with 32 bits). 4 bits: 1,728 with clipping and one scale per channel, 1,604 without.
- A greedy search over bits per layer found 4.67 KB of weights with 1,758 right; the playground's goals are set from it.

### What didn't work
- The text said that the largest number in the network is 29. The check found 38 in six pictures, a run over all 360 found 60.
- Adding `round` to the JavaScript printer changed a listing of Chapter 6. The case moved into the text of the generated function.

### What I learned
- The last matrix product (320 weights) is the most sensitive layer. Leaving it at 8 bits costs nothing.

### What was tricky to build
- `quantized` first took one number of bits per layer. The playground needs inputs and weights apart, so `each` accepts pairs.

### What warrants a second pair of eyes
- `roundEven` for negative halves; `CALIBRATE.percentile` counts zeros.

### What should be done in the future
- Quantization-aware training is mentioned and not shown.

### Code review instructions
- `node tools/book.js claims 12` compares `toFormat` with `Math.fround` and, where there is one, `Math.f16round`.

### Technical details
- Largest number per tensor 1.8 to 15.7 (calibration); weights 9,116, of them 9,000 in the nine heavy operations.

## Step 10: Kernels on whole numbers that follow from the graph

Chapter 13 turns the quantized network into kernels that read and write bytes. No pattern is matched. Every reader takes over the
multiplication of its dequantize, the usual fusion runs, and one rule moves constant factors out of the sum. What stays inside is
a product of two whole numbers.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Chapter 13 of the plan.
**Inferred user intent:** see Step 1
**Commit (code):** 50596990 — "Textbook: Chapter 13, compiling quantized graphs"

### What I did
- `lib/qdq.js` (`moves`, `pull`, `combine`, `integerKernels`), `lib/int8.js` (pairs, `dotPlanes`, `dotRows`, `turn`, `dotSum`),
  `lib/block.js`; element types in `lib/emit.js`, `lib/engine7.js`, `lib/tuner.js`; `measure/qdq.js`.

### Why
- Fusion by substitution was already there. Two rules of algebra are less code than one pattern per kind of block, and the block
  with a shortcut needed nothing extra.

### What worked
- 11 kernels, 9 of them writing bytes; 79 KB between kernels instead of 217 KB; the same answers as the network that rounds in
  32 bits for all 1,800 pictures.
- dot is about twice as fast as the same loops with 32 bits (247 µs and 506 µs in the quietest of four runs).
- Since kernels are typed descriptions, the older tactics run on them too: the tuner picks between dot and Winograd's method.

### What didn't work
- The best engine with 32 bits (180 µs) is still faster. Winograd's method saves more than two products per lane bring. The
  chapter says so and explains when it is otherwise.
- `facts` compared index texts without spaces (`p+i-1` against `p + i - 1`), so no convolution was recognized at first. The
  engine was correct and slow, and only the list of chosen recipes showed it.
- The first matrix product wrote its result turned over, through gathers: 70 µs for the part after the sum. Turning the input
  first takes 1 µs.

### What I learned
- Without moving dequantize below the transpose, the network has a twelfth kernel that writes 32-bit numbers and a matrix product
  with real numbers in its sum. The rule matters for a network as ordinary as ours.

### What was tricky to build
- Columns modulo the stride: with stride 2, the pairs of even and odd columns are stored apart, so that neighbours in memory are
  neighbours in the result.
- The border is zero because nobody ever writes to it. The recipe applies only if the width is a multiple of eight columns.

### What warrants a second pair of eyes
- `combine` in `lib/qdq.js`: constants that depend on two indices stay as they are.
- `packPlanes` with an odd number of channels: the partner of the last channel has weight 0, and its bytes are read from the next
  picture row or buffer.

### What should be done in the future
- `f32x4.pmax` instead of `max` in the generator would shorten every relu.
- Import QuantizeLinear and DequantizeLinear from ONNX files.

### Code review instructions
- `node tools/book.js claims 13`: dot against plain loops on 74 random convolutions and 60 matrix products, blocks with quantize
  at random places against the interpreter.

### Technical details
- Largest sum 144 · 127² = 2,322,576, exact in fp32; 133,143 products fit into 32 bits.

## Step 11: A student reads ten chapters, and ten of the findings have one cause

A fresh reader went through Chapters 4 to 13 in order and wrote 67 findings, 13 of them high. The revision followed them once. The
largest part was not about words. Sums of kernel times were nearly twice the time of the engine they made up, two convolutions of the
same shape had different winners, and a lower bound was beaten by three engines. All of that came from the clock.

### Prompt Context
**User prompt (verbatim):** "now do chapters 4 - 13." (with the working style of the earlier request, see Step 1). Later: "yeah don't
go crazy on the timing measurements. it's clear they're going to be off, we can fill them in later"
**Assistant interpretation:** One student review of structure and progression, one revision, everything online again. Numbers stay
placeholders that a script fills.
**Inferred user intent:** Chapters that a newcomer can follow in order, without rounds of polishing.
**Commit (code):** bf3d3f4b — "Textbook: revision of Chapters 4 to 13"; the final polish is in the commit after it

### What I did
- `review/BRIEF-2.md` (the task for the reader), `review/03-chapters-4-to-13.md` (the report), `review/04-notes.md` (what was done
  with each finding, and what was declined).
- Structure: the map opens every chapter; `minirt time FILE --chapter N` closes them; new sections *Inside a core* (§8.2), a second
  picture for convolution (§4.1), Walkthrough 9.2, four shapes against the simple rule (§9.6), *Kernels that disagree* (§11.6), the
  tuned 8-bit engine (§13.5). Constant folding moved to the front of Chapter 4, `insert` behind the graph it makes in Chapter 12.
- `measure/quick.js` got a gauge; everything from Chapter 6 on was measured again with it.

### Why
- The reader stopped trusting the numbers in five chapters. A book about measuring fairly cannot leave that in a footnote.

### What worked
- The gauge: a fixed loop before and after each sample; samples count only at the machine's full speed. After it, the kernels of an
  engine add up to the engine within about ten percent, in every table.
- `minirt time`: one program builds the engine of each chapter. The table at the end of each chapter is its output.
- `node work/filled.js` prints a chapter with its numbers filled in. Reading that, not the source, showed where a sentence did not fit
  its table any more.

### What didn't work
- `node tools/book.js claims 11` stopped after the last measurement:
  `AssertionError [ERR_ASSERTION]: Expected values to be loosely deep-equal: [0,1,1,1,1,1,1,0,0,0,0]` against
  `[0,1,1,1,1,1,1,1,0,0,0]`. The first matrix product is equally fast in both layouts, so the choice flips. The text claimed that three
  rows are "the same engine". Text and check now say what is true in both cases.
- Our network does not need the solver of Chapter 11: every convolution prefers the channels last. The draft hid this. The chapter now
  says so at the start and shows a small network with squeezes, where the greedy choice loses.
- The race playground printed `NaN` when the browser's timer returned 0 for a short run.
- `tools/shoot.py 1` ran into its limit twice, always after opening *Write a kernel*. A CPU profile showed 17 s inside `timeAll`: the
  128 x 128 product ran 1,344 times on the page's own thread. The playground had frozen the page for its readers since Chapter 1, and
  a test without a time limit had only been slow. Timing now has a budget and yields. *Race* (3.9 s) and *Quantize* (2.3 s) got the
  same treatment; no playground blocks longer than about a second here.
- Race spent its whole limit on the warm-up when a program was slow, had no samples, and drew `NaN` again. The warm-up has a limit now.

### What I learned
- With 8 bits, the tuned engine (about 205 µs) is still slower than the best one with 32 bits (about 160 µs) on this machine. dot computes
  two products where a vector lane computed one; Winograd's method saves three of four. What 8 bits bring here is memory.
- Simple rules look right on the network they were read off from. Four more shapes were enough to break the one of §9.6.

### What was tricky to build
- The network that disagrees also has an input and a result with layouts of their own. `lib/choose.js` treats both as kernels without
  code (`input`, `result`), or the first engine would have been handed its picture in the wrong order.
- Letters: a printed kernel may not call a tensor `c` or `d`, because these are indices. Changing the printer changed listings in seven
  chapters, all pasted by the tool.

### What warrants a second pair of eyes
- `measure/quick.js`: the gauge decides by the fastest loop it has seen. On a machine that is slow from start to end it accepts everything.
- §7.6 and §7.7: the model of a core promises 39 µs that the clock does not show, and the text says why. Is the explanation complete?

### What should be done in the future
- Measure on an idle machine, and on a second one, and fill the numbers in: `sh work/measure-all.sh && node tools/book.js paste &&
  node build.js`.
- Chapters 14 to 20. Chapter 15 has to extend the engine file by kernels and prepared weights, as §6.10 promises.
- The book plan does not know the final section numbers of Chapters 4 to 13 yet.

### Code review instructions
- `node tools/book.js check && node tools/book.js claims && node build.js`, then `python3 tools/shoot.py`, `tools/play-test.py`,
  `tools/gpu-test.py`, `tools/search-test.py` and `node tools/try-sketches.js`.
- Start with `measure/quick.js`, `lib/stages.js`, `lib/choose.js`.

### Technical details
- 16 chapters with preface, gallery and index; 57 sketches (2,132 settings tried, no problem); 1,102 links in the index.
