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

## Step 4. Separate conformance sites from system programs

The final x64 run covered both the textbook selection and the offline Scheme tests after the new execution host and Common Lisp changes landed.

### Prompt Context

“is there a specification / validation suite to cover scheme spec coverage”

### What I did

Verified the SHA of the complete Chibi R7RS source at 3e5654a8226770679848c692fc14f228a8c57269, reproduced the fixture and made the full denominator visible in the Scheme README. Raised the workspace minimum to the 47 passing tests observed in each mode and selected both native architectures.

### Why

A compiler can pass a large program while still missing individual language facilities. Keep the two measures separate.

### What worked

`npm run -s gate -- test --here --base b4ec399 --suites scheme/sicp,test/apps/scheme,typecheck/apps/scheme` passed all 12 selected items. See sources/final.txt and sources/final.jsonl. The Chibi extractor produced the same fixture as the one in apps/scheme/test/chibi.

### What didn't work

No failed comparisons. The Scheme tests exercise 27 of the 986 plain assertion sites. Specialized harness macros are counted separately by upstream.

### What I learned

The 347 reviewed sites contain 320 excluded sites. A further 639 are in unreviewed sections. These are source counts.

### What was tricky to build

Definitions from chapter 4 reused in the simulator count once in chapter 4. The chapter 5 selection now includes 88 sites.

### What warrants a second pair of eyes

A suite of compiler-generated outputs cannot by itself establish full Scheme compliance.

### What should be done in the future

Classify remaining Chibi tests by their setup requirements and expected result forms.

### Code review instructions

From the root run `node ttmp/2026/12/13/CTK-SCHEME-002--compile-the-scheme-lexical-core-to-mid/scripts/02-extract-chibi.mjs /tmp/ctk-r7rs-tests.scm` on the pinned file. Compare the totals with sources/chibi-count.txt.

### Technical details

The feature branch is rebased as neighboring PRs land. The history before the final rebase recorded the chapter 5 example at 93561cd and the Scheme report at 885afe7.

## Step 5. Reconcile workspace and textbook checks

The Scheme corpus landed via #107. The report is in go-go-parc at e4bf727.

### Prompt Context

Verify the earlier SICP comparison after the Chibi work.

### What I did

Attached the completed distributed checkpoint for 0ad25ef plus changes. Reviewed the later SICP run against the new dispatcher.

### Why

The native part of the comparison caught the zero-based switch defect even though Mid and Wasm were correct.

### What worked

r5551 passed 51 of 51 items. Both hosts ran 47 Scheme tests in each mode. The later CTK-SCHEME-005 reference run ffab9d-j2 again matched Guile on 55 programs across all chapters.

### What didn't work

The first grouped dispatch implementation in the Chibi ticket trapped on 21 native programs. It was corrected in 0def2c7. See CTK-SCHEME-005 diary step 17.

### What I learned

The 55 selected programs cover 272 distinct definition sites across the five chapters.

### What was tricky to build

The checkpoint tests and the 55 comparisons use different inputs. Only the workspace tests have a distributed host pair in this receipt.

### What warrants a second pair of eyes

The full textbook differential uses x64 for native execution.

### What should be done in the future

Continue tracking expanded Scheme coverage under the Chibi tickets.

### Code review instructions

Compare sources/checkpoint.txt, sources/final.jsonl and the sibling CTK-SCHEME-005/sources/reference.txt.

### Technical details

`git diff --stat 0ad25ef..0a52d74 -- apps/scheme` was empty. The submitted checkpoint tree was e3440012361953b1.
