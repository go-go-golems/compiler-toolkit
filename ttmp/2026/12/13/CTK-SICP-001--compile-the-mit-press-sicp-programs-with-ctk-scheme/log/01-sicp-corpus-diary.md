---
Title: SICP corpus diary
Ticket: CTK-SICP-001
Status: active
Topics:
    - testing
    - frontend
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T18:45:23.604779342-05:00
WhatFor: ""
WhenToUse: ""
---

# SICP corpus diary


## Step 1. Identify the source corpus

The Scheme compiler and the textbook validation effort share the same feature branch. This log covers the publisher files and the independent test harness.

### Prompt Context

“start scheme + lisp in parallel, might as well. in fact scheme would be cool to be serious about it, i would like to compile SICP with this”

### What I did

Created CTK-SICP-001 alongside CTK-SCHEME-003. Downloaded all five Scheme chapter files, verified their format and recorded hashes.

### Why

Using the published definitions preserves the syntax the compiler must support.

### What worked

The index lists five complete chapter files. `wc -l *.html` found 7,997 lines, with 917 column-one definitions.

### What didn't work

The sandboxed `curl -fsSL https://mitp-content-server.mit.edu/books/content/sectbyfn/books_pres_0/6515/sicp.zip/code/index.html -o /tmp/ctk-sicp-index.html` returned `curl: (6) Could not resolve host: mitp-content-server.mit.edu`. Retrying with network access succeeded.

### What I learned

The chapter 1 source explicitly warns against loading all definitions at once.

### What was tricky to build

Chapter 4 contains interactive loops. A trustworthy corpus must select definitions and control the invocation.

### What warrants a second pair of eyes

Review the source attribution and the coverage denominator.

### What should be done in the future

Build a reproducible manifest of chapter examples and compare each with Guile.

### Code review instructions

Use sources/README.md to reproduce the files and compare the SHA-256 list.

### Technical details

The .html suffix is part of the publisher URL. Each response contains ordinary Scheme source.

## Step 2. Run a vertical selection from each chapter

The source pin landed in `0fbcce7`. This selection combines textbook procedures with small observable queries.

### Prompt Context

Continue the SICP request recorded in step 1.

### What I did

Assembled 48 programs spanning 147 distinct column-one definitions. Used CTK-SCHEME-002’s established native host protocol. Each run starts with a fresh Scheme file and Guile process.

### Why

The same source must cross every compiler boundary. No generated host substitute can establish that the Scheme code runs.

### What worked

`npm run -s gate -- test --here --base f5dfe78 --suites scheme/sicp` passed in eight seconds on x64 with the numeric work in the tree. Counts by chapter were 19, 14, 6, 4 and 5. The underlying job was a93688-j2.

### What didn't work

No program failed. The initial write of these notes used an unset path in my helper. I moved the entry to this ticket and verified the staged paths.

### What I learned

Separate selections allow three different factorial implementations to coexist. The cycle case observes identity without serializing a cyclic object.

### What was tricky to build

A Boolean predicate must return true in Guile. Otherwise a shared implementation error could make all four paths report false.

### What warrants a second pair of eyes

Some selected definitions support branches unused by these inputs. Coverage is a count of included definitions, not executed branches.

### What should be done in the future

Extend from selectors and state operations to complete evaluator and simulator runs.

### Code review instructions

Inspect scripts/programs.mjs and compare against the source ranges. Read sources/first.jsonl for all outputs.

### Technical details

`node scripts/programs.mjs` printed the 48 named selections. `import.meta.main` was probed in Node before using it as the entry point.

## Step 3. Compile the evaluators and the compiler itself

The first 48 comparisons landed in `04760c3` before rebasing. These new programs test the behavior of whole textbook systems.

### Prompt Context

Continue the request to compile SICP, recorded in step 1.

### What I did

Selected two stream examples, both chapter 4 evaluators, the simulator, sequence composition and the chapter 5 compiler. The combined program uses the original compiler procedures and a host operation table supplied by the driver.

### Why

Probing individual selectors alone cannot establish that the book’s variable lookup, code generation and instruction execution agree.

### What worked

`npm run -s gate -- test --here --base f5dfe78 --suites scheme/sicp` passed 54 cases on tree fcbaa03ca0aeccee and 55 on a9f3f6030834ecd0. The latter emitted a 58,891-byte Wasm module for the combined compiler. All four executions returned 720.

### What didn't work

No failed comparison. The concurrent workspace gate needed a retry on some jobs, so we staggered the next local requests.

### What I learned

Binding host apply outside the evaluator is essential. The evaluator itself defines another procedure called apply. The code from chapter 4 also supplies the selectors used by the simulator.

### What was tricky to build

Avoid loading the alternative label extraction implementation and interactive driver. Initialize the primitive table before setting up the evaluator environment.

### What warrants a second pair of eyes

Check the boundaries 225–368, 391–424 and 441–613 against the chapter file, and review the three added guest primitives in runCompiled.

### What should be done in the future

Recheck the merged compiler after rebasing. Expand the uncovered sections independently.

### Code review instructions

Use the reproduction commands in index.md and compare sources/systems.jsonl with sources/compiler.jsonl.

### Technical details

Counts per chapter are 37, 40, 23, 84 and 88 distinct sites among 107, 233, 184, 268 and 125. A reused selector counts once, even if several programs include it.
