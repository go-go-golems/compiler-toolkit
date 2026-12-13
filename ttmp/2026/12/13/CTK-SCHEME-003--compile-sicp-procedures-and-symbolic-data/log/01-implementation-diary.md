---
Title: Implementation diary
Ticket: CTK-SCHEME-003
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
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
