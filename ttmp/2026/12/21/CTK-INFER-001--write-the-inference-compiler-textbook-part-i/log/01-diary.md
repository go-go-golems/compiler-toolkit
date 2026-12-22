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
