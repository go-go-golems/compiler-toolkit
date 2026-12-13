---
Title: Scheme implementation diary
Ticket: CTK-SCHEME-002
Status: complete
Topics:
    - backend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/13/CTK-SCHEME-002--compile-the-scheme-lexical-core-to-mid/scripts/01-guile.mjs
      Note: Reproduce the reference comparison
    - Path: repo://ttmp/2026/12/13/CTK-SCHEME-002--compile-the-scheme-lexical-core-to-mid/sources/mutual.mid
      Note: Trace pending addition and tail jumps
ExternalSources: []
Summary: Build and validate a Scheme frontend with lexical closures, binding-aware expansion and tail transfers.
LastUpdated: 2026-12-13T17:35:58.230941634-05:00
WhatFor: ""
WhenToUse: ""
---

# Scheme implementation diary

## Step 1. Turn the research into a private app

The prior research closed with commit `02ab33c`. The new ticket starts with the same three-procedure example and adds real source processing, first-class procedures and mutable captured locations.

### Prompt Context

**User prompt (verbatim, relayed by coordinator)**

> which tickets can we start ? all three? we only wrote design docs, right?

The coordinator proposed three implementation tickets with separate agents and central coordination for shared changes.

**User acceptance (verbatim)**

> ok

**Standing user request (verbatim)**

> create a ticket and store scripts and experiments and design / analysis docs in the tickets. commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

### What I did

Created CTK-SCHEME-002, a design, tasks and this diary. Added the private workspace manifest and TypeScript configuration following the Elixir application. Read the gate guide and feature playbook, the Mid control helper and the workbench trace API. The coordinator owns gate requests, workspace registration and commits.

### Why

The fixture reader in CTK-SCHEME-001 delegated syntax to Racket. It could not preserve source locations or resolve a shadowed primitive. A lexical resolver and a uniform closure representation are needed for general application across procedure boundaries.

### What worked

The existing workspace glob includes `apps/*`. The existing public Mid and toolkit packages expose the typed labels and switch edges required by the proposed dispatch loop.

### What didn't work

No implementation request has run yet. The research-only input shapes cannot express shared locations, so the prototype remains as evidence and is not imported into the app.

### What I learned

Mid has explicit control edges with typed block parameters. A dispatch header inside one function generalizes the earlier fixed tail group to an unknown callee.

### What was tricky to build

A nested closure that only constructs another closure still needs to carry the latter's free locations. Capture analysis must account for that transitive dependency.

### What warrants a second pair of eyes

Review initialization of recursive groups, macro reference identity, and memory lifetime under repeated application.

### What should be done in the future

Implement the frontend and lowering, run the behavior tests and compare portable examples with Guile.

### Code review instructions

Start with the supported subset in the design. Compare the selected transfer contract with the section 1 counterexample from CTK-SCHEME-001.

### Technical details

Workspace `@go-go-golems/ctk-scheme` uses TypeScript with `ctk-source` and the repository's checks-off and checks-on test scripts. Starting revision `bbaa365`.

## Step 2. Resolve variables, syntax and captured locations

The workspace registration, design and initial diary landed in `9178503`. The first compiler milestone reads the source directly and resolves every variable use to a lexical ID.

### Prompt Context

**User acceptance (verbatim)**

> ok

Continuing the implementation assignment with the scope in step 1.

### What I did

Added `reader.ts` for located forms and `core.ts` and `expand.ts` for the resolved expression vocabulary. The resolver expands internal definitions, named let, direct and first-class primitives and a flat positional syntax rule. Each procedure accumulates a set of free bindings.

### Why

A source name can denote a variable, a primitive or a syntax keyword. A call cannot be specialized by spelling when the operator has been shadowed. A nested closure also needs access to the same mutable location after its parent's call has returned.

### What worked

A minimal import of `read` and `expand` under `node --conditions=ctk-source --input-type=module` on `(let ((x 1)) (lambda () (lambda () (set! x 2) x)))` printed `[ [ 0, 'x0true' ], [ 1, 'x0true' ] ]` when mapping each procedure to its ID and its free bindings' name, ID and cell flag. Both procedures capture binding zero as a cell.

### What didn't work

No failed source probe at this stage. Compiler verification and execution remain to be checked.

### What I learned

Marking the binding object itself when resolving `set!` lets earlier lexical references observe the final location decision at lowering time.

### What was tricky to build

Each macro invocation needs a fresh set of introduced keys. The expander looks first for a binder with the generated key and then for a definition-site binding. Input syntax keeps its original keys.

### What warrants a second pair of eyes

Check that an introduced temporary cannot capture a caller's variable and a local operator cannot capture the template's definition-site addition.

### What should be done in the future

Connect the resolved graph to Mid, check invocation with lexical environments and compare examples using Guile.

### Code review instructions

Start at `expand`, follow `body` through recursive initialization and `use` through the active procedure chain, then inspect `letForm`.

### Technical details

One pattern clause, flat arguments and no literals or repetition form the supported transformer language. Arbitrary Scheme macros and procedural expanders remain outside this iteration.

## Step 3. Compile and execute the lexical core

Commit `3fcabe0` introduced the reader and resolver. The coordinator committed the lowering, examples, tests, gate and initial execution evidence in `01b769b`. This is the first workspace implementation to execute the seven complete programs.

### Prompt Context

**User acceptance (verbatim)**

> ok

The assignment includes a runnable compiler, a Guile comparison and measured evidence in the design.

### What I did

Implemented `alloc`, `apply` and `main` in [the Mid lowerer](../../../../../../apps/scheme/src/lower.ts). Added the public `compile` API, source-located snapshots, CLI, seven examples and eight workspace tests. Added a [gate suite](../gate/71-scheme.ts) with a [differential script](../scripts/01-guile.mjs) that evaluates trusted examples using Guile, Mid, Node WebAssembly and the native CTK host. The coordinator ran the gate requests.

### Why

The previous research showed a closed group can reuse the same control frame. The implementation extends the group to all procedure bodies in one file. Its common dispatch header accepts first-class procedures, including a closure passed as an argument. This preserves a pending non-tail computation without requiring native tail-call support on every target.

### What worked

- A minimal `node --conditions=ctk-source --input-type=module` probe compiled `(let loop ((n 3) (s 0)) (if (= n 0) s (loop (- n 1) (+ s n))))`. Mid and Wasm returned 6. The graph had 141 values, three snapshots and 461 Wasm bytes.
- A second probe with `TK_CHECKS=1` on `(let ((tmp 10)) (if 0 (+ 32 tmp) 0))` returned 42 with three snapshots and 272 Wasm bytes.
- `guile --no-auto-compile --r7rs -c '(write (primitive-load "apps/scheme/examples/02-shadow.scm")) (newline)'` printed 42. The reference script uses this same final-form convention.
- [The workspace request](../../CTK-ROADMAP-001--composable-compilers-and-elixir/sources/language-second.txt) passed typechecking and all eight tests twice on tree `7b22d99c340b5b7d`. [The Guile comparison](../sources/guile.txt) passed on tree `6745f213ff7c13b9`, worker `dc0581-j2`. All 21 engine results matched. The first case returned −32664 in all four columns.

### What didn't work

There were no recorded failed implementation gates for this workspace in these requests. A local Markdown link check did fail on the index's sibling ticket reference. The Python command walked each `*.md` under CTK-SCHEME-002 and checked `assert src.is_file(),(f,url,src)`. It reported `AssertionError` for `../../CTK-SCHEME-001--research-a-scheme-frontend-for-compiler-toolkit/design-doc/01-compiling-scheme-with-the-compiler-toolkit.md`. The index is one level above the design, so I removed one parent traversal and repeated the check.

### What I learned

The source-to-Mid application convention includes a runtime closure and arity check in addition to argument values. The emitted procedure dispatch includes two back edges and an ordinary `call apply` for the pending addition. The three sources most useful in review are [the emitted Mid](../sources/mutual.mid), [the hygienic expansion](../sources/hygiene.json) and [the shared closure environments](../sources/shared.json).

### What was tricky to build

A lexical value and a cell containing a lexical value both occupy one word in a closure. The resolver must preserve which interpretation belongs to each captured field. A closure that copies an integer from an assigned variable would lose updates made by a sibling procedure. Conversely, an immutable value does not need another heap location. The active procedure chain and final binding flags determine whether the compiler copies a location or its contents.

### What warrants a second pair of eyes

The per-program switch consumes argument slots up to the widest procedure. Programs with heterogeneous arities can pay extra copying cost. The arena reclaims memory between runs. A tail loop that creates a new closure on every iteration can consume unbounded arena space. The growth fixture demonstrates a page crossing, without proving a general bound on live data. The native comparison used local x64 only.

### What should be done in the future

Add precise collection and a forced collection between closure construction and invocation. Keep first-class continuation support separate from the tail-edge guarantee. The language grows beyond this milestone when a saved return must outlive a native frame.

### Code review instructions

Run `npm run -s scheme -- examples/01-mutual.scm mid` from `apps/scheme`. Inspect the two edges back to `dispatch1` and the call inside `proc2_7`. The `core` command for examples 03 and 04 produced the saved JSON evidence. The [report](../design-doc/01-scheme-lexical-core-and-runtime-lowering.md) records the exact binding IDs, layouts and trace.

### Technical details

I revised the document after checking the arithmetic derivation, object sizes and saved traces. The 921-byte Wasm module for mutual recursion includes an allocator and checked tagged dispatch. The earlier 154-byte group had a different contract. Neither artifact size nor printed assembly length is a performance gate. `docmgr doctor --ticket CTK-SCHEME-002` passed after all tasks were marked complete. Workspace gate registration, the ticket-local link and commits are coordinated by the parent agent.

## Step 4. Pin an upstream R7RS test selection

The original report and trace evidence landed in `fc7090b`. The request for coverage adds a second independent source of expected answers. Chibi's assertion sites remain identifiable by their upstream line numbers.

### Prompt Context

**User prompt (verbatim, relayed by the coordinator)**

> ok, can we pull in some coverage tests? what are the test suites for each language that people commonly use?

I own the Scheme selection. The coordinator runs the gates and commits the reviewed fixtures and documentation.

### What I did

Read the [upstream R7RS suite](https://github.com/ashinn/chibi-scheme/blob/3e5654a8226770679848c692fc14f228a8c57269/tests/r7rs-tests.scm) and [license](https://github.com/ashinn/chibi-scheme/blob/3e5654a8226770679848c692fc14f228a8c57269/COPYING), then pinned revision `3e5654a8226770679848c692fc14f228a8c57269`. Selected unchanged ranges with their lexical setup and retained the upstream copyright, conditions and disclaimer in `apps/scheme/test/chibi/COPYING`. The [extractor](../scripts/02-extract-chibi.mjs) checks the source digest before it reads any selected range. The full source and duplicate license were only local inspection inputs. The workspace tests need just the checked-in selection.

### Why

The independent assertions cover computed operators, captured arithmetic, assignment, the different binding orders of `let` and `let*`, mutually referring local definitions and predicates. The current frontend has no general test library, so the host reads literal oracles and a single supported syntax rule preserves the tested expression in its original lexical context.

### What worked

The extraction command `node ttmp/2026/12/13/CTK-SCHEME-002--compile-the-scheme-lexical-core-to-mid/scripts/02-extract-chibi.mjs ttmp/2026/12/13/CTK-SCHEME-002--compile-the-scheme-lexical-core-to-mid/sources/chibi.scm > apps/scheme/test/chibi/r7rs.scm` selected 27 sites in five sections containing 347 plain test lines. Of these, 320 sites were excluded. The other 639 matching lines in the complete file fall outside these sections. Comparing the trimmed selected fragments yielded 25 distinct programs. Two chapters repeat the same addition and true-literal cases. Both original source locations remain visible.

The coordinator's [test request](../sources/chibi.txt) passed TypeScript and 35 tests per mode on tree `1918a31a5b4940dd`. Worker `2d7041-j2` reported 54 successful Chibi runs across the two modes. I retained the [case lines](../sources/chibi-cases.txt) separately. The original seven Guile comparisons remain separate evidence.

### What didn't work

`curl -fsSL --max-time 12 https://api.github.com/repos/ashinn/chibi-scheme/commits/master | head -c 242` initially reported `curl: (6) Could not resolve host: api.github.com`. The authorized network retry returned the commit ID. Direct `web.open` lookups of the pinned raw file and license returned `Internal Error`. The successful `curl -fsSL --max-time 20` downloads used `https://raw.githubusercontent.com/ashinn/chibi-scheme/3e5654a8226770679848c692fc14f228a8c57269/` with `tests/r7rs-tests.scm` and `COPYING`. The first local link-check command joined the closing heredoc marker and a following shell command on one line, producing `SyntaxError: invalid syntax` at `PY; ls -t /home/manuel/.cache/ctk-gate/gated/jobs/*/log`. Moving the terminator to its own line fixed the check.

### What I learned

The number of literal test forms in source is distinct from the number of runtime assertions. Some sections generate cases or use specialized macros. The report therefore gives a static source-site denominator, with explicit exclusions and the count outside the selected sections.

### What was tricky to build

A slice such as the call to `add4` is meaningful only with its original definition. Another case mutates an internal variable before the assertion. The extractor keeps those surrounding forms intact. Each selected program runs independently to avoid leaking preceding top-level state.

### What warrants a second pair of eyes

Check the definition spans at lines 71–77 and 634–636 when changing the revision. The selector is tied to the exact file digest. The host oracle reader currently assumes one literal Boolean or signed decimal integer in each selection.

### What should be done in the future

When expanding the language, start with the excluded `and`, `or` and variable-arity arithmetic cases. Add support before extending the selection. Structural comparison of quoted or compound data will require a different result representation.

### Code review instructions

Review `apps/scheme/test/chibi.test.ts`, then the fixture's lines 143, 148, 166 and 640. Compare the [coverage table](../design-doc/01-scheme-lexical-core-and-runtime-lowering.md#upstream-r7rs-coverage) with the extractor's inclusive boundaries. The license is adjacent to the source fixture.

### Technical details

The ordinary workspace suite now covers these cases offline, without a new dependency or test service. The new Chibi assertions run through the verified Mid path. The suite does not claim to run the complete R7RS conformance distribution.
