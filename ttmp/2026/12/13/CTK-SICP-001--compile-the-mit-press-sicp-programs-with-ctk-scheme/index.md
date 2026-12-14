---
Title: Compile the MIT Press SICP programs with CTK Scheme
Ticket: CTK-SICP-001
Status: complete
Topics:
    - testing
    - frontend
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T20:48:18.241235105-05:00
WhatFor: ""
WhenToUse: ""
---

# Compile the MIT Press SICP programs with CTK Scheme

The [published Scheme files](sources/README.md) supply 272 distinct definition sites to 55 independent programs. All passed on Guile, Mid, WebAssembly and Linux x86-64 in [the compiler run](sources/compiler.jsonl). The 645 remaining column-one definition sites have no coverage here. These counts describe source inclusion, not branch execution or exercise completion.

## Separate Scheme specification coverage

The [official and corrected R7RS reports](../CTK-SCHEME-001--research-a-scheme-frontend-for-compiler-toolkit/sources/SPECS.md) define the reference language. The [Chibi extractor](../CTK-SCHEME-002--compile-the-scheme-lexical-core-to-mid/scripts/02-extract-chibi.mjs) counts 986 lines beginning with a plain `(test ` after indentation. Of these, 347 fall within the five reviewed sections. Exactly 27 currently run in the offline suite. The [census](sources/chibi-count.txt) measures selected source sites. It does not count dynamic assertions, specialized test macros or features implemented.

## Run the chapter 5 compiler

From the repository root with the workspace dependencies installed, extract the program and choose a view.

```sh
ticket=ttmp/2026/12/13/CTK-SICP-001--compile-the-mit-press-sicp-programs-with-ctk-scheme
node "$ticket/scripts/programs.mjs" compile-factorial > /tmp/sicp-compiler.scm
npm run -s scheme -w apps/scheme -- /tmp/sicp-compiler.scm
npm run -s scheme -w apps/scheme -- /tmp/sicp-compiler.scm mid > /tmp/sicp-compiler.mid
npm run -s scheme -w apps/scheme -- /tmp/sicp-compiler.scm wasm > /tmp/sicp-compiler.wasm
```

The first run prints `720`. CTK compiles the textbook's compiler and simulator together. Inside that program, the textbook compiler translates a guest factorial definition and a call into register-machine instructions. The simulator assembles those instructions, initializes the environment, executes them and returns the value of `val`. The guest uses three additional primitive bindings for equality, multiplication and subtraction. The surrounding code supplies the operator table and initial registers. The evaluator support procedures come from chapter 4.

Omit the name after `programs.mjs` to list all selections. Try `metacircular` and `analyzing` to evaluate a recursive list-copy program using two distinct evaluators. Both produce 42. The harness binds the host `apply` outside the definitions to avoid shadowing it. The stream programs use a `cons-stream` syntax definition and the standard promise operations. `gcd-machine` runs the published controller and inputs.

## Reproduce the differential

Use a Linux x64 host with Guile, Node and a C compiler. In a checkout with no other local suite linked, run

```sh
npm run -s gate -- link "$ticket/gate"
npm run -s gate -- test --here --base 1a6f87b --suites scheme/sicp
npm run -s gate -- unlink
```

The [design](design-doc/01-measuring-scheme-compilation-against-the-five-sicp-chapters.md), [diary](log/01-sicp-corpus-diary.md) and [driver](scripts/compare.mjs) describe the counting rules and reference process.
