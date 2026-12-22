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
