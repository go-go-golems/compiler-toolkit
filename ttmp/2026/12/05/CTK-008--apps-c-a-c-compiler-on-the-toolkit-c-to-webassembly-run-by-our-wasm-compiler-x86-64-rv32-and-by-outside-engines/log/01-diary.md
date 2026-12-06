---
Title: Diary
Ticket: CTK-008
Status: active
Topics:
    - compiler
    - c
    - wasm
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-05T23:35:36.565659161-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1: The request, the design decisions, and the first agent

The user asked for a C compiler on the toolkit as a stretch goal, to work on overnight. I decided that it compiles C to
a WebAssembly module, because everything downstream of a wasm module already exists in this repository:
- the decoder and validator, which check our output;
- the reference interpreter;
- the x86-64 backend with its native runtime;
- the RV32 legalization and, soon, the RV32 backend.

Outside engines (wazero, WAMR, wasm3) can also run a module, as independent checks. The ticket is CTK-008 and the
branch `ctk-008/c`, made from `ctk-006/wasm` at e0413be, the head of PR #5.

### Prompt Context
**User prompt (verbatim):** "oince all  of this is done, implement a C compiler to the best of your abilitiesm as a separate branch.ticket/etc... stretch goal"
and then: "ik'm going to sleep and was looking for something for you to do wuntil tomorrow  moniing, so do a good job"
**Assistant interpretation:** After the open work is settled, build as complete a C compiler as possible on the
toolkit, on its own branch and ticket, overnight.
**Inferred user intent:** A real compiler for a real language, built on the toolkit, ready to review in the morning.
**Commit (code):** N/A (ticket scaffolding)

### What I did
- Read how apps/wasm compiles. `compileWasm` decodes, validates and translates a `WasmModule`, then selects and
  emits. The layout and the emitter need the module's structure, so the natural interface for a new front end is a
  wasm module.
- The 13 benchmarks are freestanding C (`bench.h` defines its own types, `memcpy` and `memset`; no libc). They are
  the first real programs for the compiler, with checksums known from native builds.
- Cloned c-testsuite (220 single-file programs with expected output, MIT for the harness, per-test licences in
  `tests/LICENSE`) into `~/code/wesen/go-go-golems/compiler-toolkit-wt/_third_party/c-testsuite` (5c72756), outside
  the repository, as untrusted input to parse only.

### Why
- C to wasm, rather than C to the SSA IR directly:
  - every stage downstream exists and is tested by the spec suite;
  - the output can be checked by the validator and by three independent engines;
  - the ILP32 model of wasm32 is also RV32's.
- Structured C control flow maps to wasm's `block`/`loop`/`br`/`br_table`. Only `goto` needs a general scheme.

### What worked
- N/A

### What didn't work
- N/A

### What I learned
- N/A

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The ABI and memory layout follow clang's wasm32 conventions, so clang can serve as a differential oracle on the same
  sources.

### What should be done in the future
- Phase C1: front end and code generation, with the benchmarks running. C2: libc, WASI and conformance (c-testsuite).
  C3: optimization, measurements, RV32.

### Code review instructions
- N/A

### Technical details
- N/A

## Step 2: C1 verified, with a differential program of my own; phase 3 merged in; corpora for C2

The C1 agent finished (diary 02, Steps 1–6). ctk-c compiles freestanding C11 to wasm32. All 13 benchmarks compile
unchanged and give clang's checksums, in the interpreter and natively. 217 of the 220 c-testsuite programs compile
with a header shim. I checked it with a program of my own, merged `ctk-006/wasm` (phase 3 and the ETXTBSY fix) into
`ctk-008/c`, and fetched a second corpus for C2.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Verify each phase before starting the next.
**Inferred user intent:** A C compiler that is correct, not only one that compiles.
**Commit (code):** merge of `ctk-006/wasm` (this step's commit, after b2c7cb1)

### What I did
- `ctk-008/c` at b2c7cb1: 6 commits, 81 files. Outside `apps/c` and the ticket: the root README row, the `exports`
  field in `apps/wasm/package.json`, the new `apps/wasm/src/index.ts`, and the lock.
- `npm ci`, then root `npm test`: c 52/52 in both modes, and every other workspace green.
- **Adversarial program.** I wrote my own program
  (`/tmp/claude-1000/s/143966256292/scratchpad/ctest/adversarial.c`, not committed) and ran it through
  `01-diff-clang.ts` in its three modes (structured, `--goto-all`, `-O0`): "1/1 programs behave the same" each time,
  exit 3 and 424 bytes of output. I checked every printed value by hand. It covers:
  - integer promotions, signed `char`, and the usual arithmetic conversions (`-1 < 0u`, `(long long)-1 < 0u`);
  - shifts, and division and remainder of negatives;
  - bitfields (signed overflow to −4, unsigned wrap, `int : 0`, sizeof 8, offsetof 4);
  - struct return and copy, struct layout (sizeof 32, offset 24);
  - union punning (−1.5f = 0xBFC00000);
  - switch with fallthrough and a default in the middle;
  - `goto` into a loop body;
  - varargs mixing int, double and long long;
  - a static function-pointer table, designated array initializers, a static pointer to an element, static locals;
  - pointer arithmetic, 2-D arrays and pointers to arrays, compound literals, string concatenation;
  - the comma operator, short circuits, `?:` typing (`1 ? -1 : 0u` = 4294967295);
  - `_Generic`;
  - float conversions, NaN comparisons, −0.0;
  - the preprocessor (`#`, `##`, argument counting with `__VA_ARGS__`).
  
  One line, `us * us`, overflows `int`, which is undefined behaviour; both compilers wrap there.
- Merge of `ctk-006/wasm` at e785189: no conflicts. After it, `npm ci` and `npm test` were green. Then:
  - `03-bench-checksums.ts --div 10`: "all checksums equal clang's";
  - `05-bench-native.ts`: "all native checksums equal clang's";
  - the instruction counts now include phase 3's unrolling (for example sha256 696/1021, chacha20 719/552,
    jacobi2d 414/321).
- Corpora for C2, outside the repository:
  - `_third_party/c-testsuite` (5c72756), from Step 1;
  - `_third_party/gcc-torture`, a sparse clone of gcc-mirror/gcc (fe2538e) with only
    `gcc/testsuite/gcc.c-torture/execute`: 1701 `.c` files, 8.0 MB.
  
  Both are untrusted input. They are compiled by ctk-c and run in the wasm sandbox, never executed from their
  directories.

### Why
- The agent's tests are its own; an independent program checks the claim "the same as clang".

### What worked
- Everything above.

### What didn't work
- N/A

### What I learned
- N/A

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- ABI differences from clang that matter only for linking with clang objects: `long double` is 64 bits, and a struct
  holding one scalar is passed by pointer.
- `volatile` is not tracked, and the word-merging peephole could merge byte accesses to a volatile object.

### What should be done in the future
- C2: libc compiled by ctk-c, multi-file input, WASI, and the c-testsuite and gcc torture runs on the interpreter,
  natively and on wazero.

### Code review instructions
- `git -C …/compiler-toolkit-wt/c log --oneline b579168..HEAD`.

### Technical details
- N/A
