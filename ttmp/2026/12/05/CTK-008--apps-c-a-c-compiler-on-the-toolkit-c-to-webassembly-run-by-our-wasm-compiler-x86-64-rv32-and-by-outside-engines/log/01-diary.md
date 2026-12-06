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
