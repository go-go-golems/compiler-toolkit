---
Title: Implementation diary
Ticket: CTK-SCHEME-003
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Compiler milestones, diagnostics, gate evidence and commit history."
LastUpdated: 2026-12-13T18:45:26.598664676-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary


## Step 1. Establish the compiler and corpus boundaries

The existing lexical compiler already resolves internal definitions and preserves tail calls. This ticket adds the data and numerical mechanisms needed to run larger programs.

### Prompt Context

**User prompt (verbatim)** “start scheme + lisp in parallel, might as well. in fact scheme would be cool to be serious about it, i would like to compile SICP with this”

**Assistant interpretation** Implement the Scheme side, with actual compilation and reference comparisons. The parent task tracks the textbook corpus separately.

### What I did

Inspected apps/scheme, the CTK-SCHEME-002 differential, toolkit documentation, the testing guide and playbook. Created this ticket and tasks with docmgr.

### Why

Compiler changes and selections of source material have different owners. Establish one public entry point for both.

### What worked

`npm install --offline --no-audit --no-fund` completed outside the sandbox after the initial failure. The worktree starts from `f5dfe78`.

### What didn't work

The first `npm install --offline --no-audit --no-fund` stopped with `Error: spawnSync /tmp/ctk-sicp/node_modules/esbuild/bin/esbuild EPERM`. The escalated retry added 32 packages.

### What I learned

Most of the binding and control machinery already exists. The largest omission is the absence of data besides numbers, Booleans and closures.

### What was tricky to build

A pair and a closure can both be represented by an aligned address. Distinguishing the pointers must precede reading closure arity.

### What warrants a second pair of eyes

Review representation choices where `decode` meets a direct host invocation.

### What should be done in the future

Build Scheme data and control, then numerical support, followed by a live differential.

### Code review instructions

Start with the design and compare the existing examples with the new data requirements.

### Technical details

The parent runner uses `compile(source, file).run()` and `decode(raw)` for integer and Boolean probes.

## Step 2. Expand conditionals and compile first-class pairs

The design landed in `f4bf5a4`. The compiler now reads quoted data, expands control forms to small lexical expressions, and compiles only the derived library definitions a program needs.

### Prompt Context

See step 1. The parent also requested the operations used by symbolic algebra and stateful examples.

### What I did

Added data.ts for literals, library.ts for derived Scheme definitions and values.ts for the compiled result boundary. Implemented pair operations, short-circuiting forms and symbol identity. Examples 08 and 09 exercise symbolic products and queues.

### Why

A Scheme definition of member, for example, reuses ordinary procedure calls and the existing tail dispatcher. The caller may shadow its dependencies without changing what the library means.

### What worked

`npm run -s gate -- test --here --base f5dfe78 --suites test/apps/scheme,typecheck/apps/scheme` passed 39 tests per mode and typechecking on tree d1ce962f9bb813e5. Job c4dd94-j2 reports 1508 and 1356 ms for data.test.ts.

### What didn't work

The same gate with a deliberate wrong selector, field zero for both selectors, yielded `conditional tests and the selected branch evaluate once: unreachable` plus two other failures in each mode. Restoring field one for cdr exposed `TypeError: i32.wrap_i64 takes 1 arg, got 0` when a library function first requested another definition from inside a procedure. The binding inherited the wrong owner. Explicit outer ownership fixed the bug. See sources/data-fault.txt, data.txt and data-fixed.txt.

### What I learned

A library definition discovered while processing a nested call still belongs to the outer recursive group. Capture analysis needs its actual owner before any use.

### What was tricky to build

The lookup path constructs an outer location and records every intervening procedure as a user. The recursive group installs all locations before their closures.

### What warrants a second pair of eyes

Review the generated conditionals for test reuse and the library scope under shadowing.

### What should be done in the future

Implement the remaining numeric operators whose declarations are present in this intermediate checkpoint.

### Code review instructions

Read test/data.test.ts and follow `(map cadr ...)` through expand.ts. Compare the failure receipts before reading the fixed run.

### Technical details

The low two integer bits and original Booleans remain unchanged. Pairs use tag 3, closures tag 1 and reals tag 7. All are eight-byte aligned. Strings and symbols use per-program tables.

## Step 3. Keep integer bounds and add floating point to the generated program

The pair checkpoint landed in `f5b38cb`. Numerical procedures now use Mid operations on signed integer payloads and boxed f64 values.

### Prompt Context

See step 1. Chapter 1 calls for real-valued approximations, signed remainder and division.

### What I did

Moved arithmetic from lower.ts into numbers.ts. Added folds and adjacent comparisons, quotient, modulo, rounding, square root, and Scheme definitions of absolute value, gcd and exponentiation.

### Why

The previous two-operand arithmetic lowered every operation at its use site. Factoring each operator into one Mid helper bounds repeated conversions in the larger programs.

### What worked

The preceding local data gate passed. Submitted `npm run -s gate -- test --base f5dfe78 --suites test/apps/scheme,typecheck/apps/scheme --no-supersede` as r5530 on tree 72848f78e0a49edb. This is an intermediate commit awaiting verification.

### What didn't work

No new diagnostic yet. The remote gate estimated 20 minutes in the shared queue.

### What I learned

A nonzero remainder with the opposite sign from the divisor needs one adjustment for modulo. Exact division stays integral when the remainder is zero.

### What was tricky to build

Mixed comparison and arithmetic must test tags before reading a heap address. Both sides of an eager select could otherwise touch an invalid address.

### What warrants a second pair of eyes

Review the limits of inexact division. The numerical model is partial and makes no claim about arbitrary rationals.

### What should be done in the future

Add call support for argument lists, variadic procedures and SICP streams while the numeric gate runs.

### Code review instructions

Review numbers.ts alongside test/numbers.test.ts and examples/10-newton.scm.

### Technical details

The existing Mid f64bits utility encodes source decimals. Every exact product fits in i64 before checking the i32 result.

## Step 4. Compile applications from a list and implement delayed streams

The numerical helpers landed in `a1f0e7c`. Variadic procedures and promises reuse ordinary closure allocation and the existing tail dispatcher. The larger corpus now reaches the book’s evaluators and register machine.

### Prompt Context

See step 1. The parent task selected full evaluator and simulator cases in addition to independent component examples.

### What I did

Dotted formals and a single rest name produce a separate binding. The dispatcher transfers a fixed prefix, count and surplus list. A spread application consumes a dynamic list into the same argument positions. Scheme definitions supply variable-arity numeric closures and memoized thunks.

### Why

A uniform list for every call would allocate for ordinary fixed-arity recursion. Keeping the existing prefix allows ordinary tail calls to reach the dispatcher without constructing rest cells.

### What worked

`npm run -s gate -- test --here --base f5dfe78 --suites test/apps/scheme,typecheck/apps/scheme` passed all 44 tests in both modes plus type checking on tree 0bfac639138b1dad. New numbers.test.ts reported 1389 ms off and 2136 ms on. The separate corpus gate observed 54 matching cases, including the GCD machine and two evaluators.

### What didn't work

The above gate overlapped a second local invocation. Job 02a5a4-j2 reported `0 of 1 items reported, killed by SIGTERM`. The scheduler retried automatically and passed. Coordinated the next slot with the corpus owner.

### What I learned

A promise requires a separate readiness bit because false is a valid memoized result.

### What was tricky to build

The spread path must distinguish padded slots from actual arguments, including when the procedure accepts only a rest list.

### What warrants a second pair of eyes

Check rest sharing after applying a list longer than the fixed prefix. The next change will ensure even that suffix is fresh.

### What should be done in the future

Add quasiquotation and generated symbols for the compiler in Chapter 5.

### Code review instructions

Read examples 11 and 12, then the dispatch loop and the private definitions in library.ts.

### Technical details

The Mid word for the remainder is separate from the i32 count. See sources/apply.txt.

## Step 5. Compile generated instruction lists and intern runtime labels

The argument dispatcher landed in `4e30a0f`. The Chapter 5 compiler constructs labels by converting a counter into digits, joining those digits to a name and interning the result. Generating labels now works inside the executable module.

### Prompt Context

Continues the goal in step 1 using the publisher’s compiler and simulator as an integration target.

### What I did

Added reader prefixes, nested quasiquotation and unquote-splicing. Moved strings and symbols into a common linear-memory table. Implemented string append, retagging, decimal conversion and variadic list procedures. The caller’s apply list is copied before rest mutation.

### Why

A literal-only symbol index cannot name strings assembled during execution. The module now preloads one text record per unique spelling and maintains a list of generated records.

### What worked

`npm run -s gate -- test --here --base f5dfe78 --suites test/apps/scheme,typecheck/apps/scheme` passed 46 cases in each mode and typechecking on tree f55de84f809e29f5. The parent corpus runner independently reported compiled factorial of 6 returning 720 on Mid, Wasm and native.

### What didn't work

No failures in this local gate. The earlier remote run r5530 remains queued on a previous tree.

### What I learned

A fresh symbolic name and a literal with matching bytes must compare equal using eq?. Tagging a common immutable record solves both conversion directions without imports.

### What was tricky to build

Boolean false and the empty list share low bits with the symbol tag. Reserve the first two aligned words, then require a symbol word to exceed the empty-list value.

### What warrants a second pair of eyes

Check the dynamic intern loop for byte lengths and the return of an unused candidate allocation. The linear lookup is intended for modest programs.

### What should be done in the future

Add a permanent native and Wasm regression, document scope, then finish the ticket report.

### Code review instructions

Inspect example 13 and src/text.ts in parallel. Review tests of nested unquote depth and shadowed append.

### Technical details

The static header holds a link and payload length in bytes, followed by UTF-8 bytes padded to a whole number of words. Generated labels use exactly the same representation.

## Step 6. Verify repeat entry on native and WebAssembly

The source tree was rebased onto `1a6f87b` so Scheme can use the shared web executor introduced for Elixir. The sequence of Scheme code commits is now `d59b708`, `782e3fa`, `06e1e91`, `03e0146` and `a12680d`. The adjacent corpus result is `e7af516`.

### Prompt Context

See step 1. Add a lasting regression for generated labels and show how to run the textbook compiler from the repository root.

### What I did

Added test/engines.test.ts to run the compiler example twice with a single Wasm instance and twice with a single native module. Updated the public README, package description and design references.

### Why

A fresh boot alone misses stale heap state after a second invocation. Reusing the native spec host also preserves the entire tagged i64 result.

### What worked

`npm run -s gate -- test --here --base 1a6f87b --suites test/apps/scheme,typecheck/apps/scheme` passed all 11 items on tree b433002665c8ee4e after 13 s. The floor measured 47 passing cases per checks mode, with the new file included. The textbook run in CTK-SICP-001/sources/compiler.jsonl covers 55 programs on Guile, Mid, WebAssembly and x64.

### What didn't work

The pre-rebase intermediate request r5530 was still incomplete. `npm run -s gate -- cancel r5530` cancelled the obsolete request after 8:20 with one outcome and eight not run. See sources/numbers.txt. This request supplies no passing verdict.

### What I learned

Native host invocation and standalone Wasm use the same compiled Mid program. A scalar assertion inside the module lets the host compare results without decoding a remote pair.

### What was tricky to build

The shared synchronous native instance transports i32 and f64. The existing spec host protocol handles the tagged i64. No transport extension was necessary.

### What warrants a second pair of eyes

The coordinator owns the final remote checkpoint and gate count updates. The local test covers x64.

### What should be done in the future

Publish the textbook-style report with precise language and coverage limits.

### Code review instructions

Start in apps/scheme/README.md and inspect test/engines.test.ts, then compare the linked corpus runner with its receipts.

### Technical details

The direct regression exercises a closure generating fresh labels, quoted instruction lists, splice order and structural equality. It tests observable values without requiring identical binaries.

## Step 7. Publish the engineering report and evidence links

The engine test landed in `aa13f28`. The analysis follows the generation of one branch label through a compiled lexical closure, UTF-8 interning, a quoted instruction and the resulting register-machine execution.

### Prompt Context

See step 1 and the project’s request for a technical report at the end of each ticket.

### What I did

Added the analysis under this ticket, linked source and engine evidence, and checked off the remaining tasks with docmgr.

### Why

The corpus ticket owns the source ranges. This analysis explains what must hold inside the compiler for those results to be meaningful.

### What worked

`docmgr doctor --ticket CTK-SCHEME-003 --stale-after 30` reported `All checks passed` after topic correction. The report links the 55-program comparison and the 47-test workspace receipt.

### What didn't work

The first doctor run reported `unknown_topics — unknown topics value(s): frontend (4 docs)`. Selected the established tooling and testing topics in all four documents. `git diff --cached --check` then reported `new blank line at EOF.` for the analysis. Removed its extra trailing newline.

### What I learned

The count of 272 included definition sites across 917 recorded top-level locations measures which definitions occur in the selected source. It cannot identify unexecuted branches.

### What was tricky to build

The numerical limitations and the reset-on-entry arena constrain the supported domain even when the compiler example succeeds.

### What warrants a second pair of eyes

Verify the distinction between generated guest instructions and the CTK code executing the simulator.

### What should be done in the future

The coordinator handles the final host checkpoint, PR and vault publication.

### Code review instructions

Read the analysis alongside CTK-SICP-001/sources/compiler.jsonl.

### Technical details

The technical report is in analysis/01-compiling-scheme-procedures-and-symbolic-instructions-for-sicp.md. No performance claim is made.
