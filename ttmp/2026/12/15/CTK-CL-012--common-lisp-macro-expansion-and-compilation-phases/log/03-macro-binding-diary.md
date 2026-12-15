---
Title: Macro binding diary
Ticket: CTK-CL-012
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Implement macro argument binding, runtime destructuring and nested backquote using ordinary source."
LastUpdated: 2026-12-15T06:43:16.804208249-05:00
WhatFor: "Record experiments, contracts and integrated Gate results for CTK-CL-012."
WhenToUse: "Review macro parameter defaults or change the backquote translator."
---

# Macro binding diary

## Step 1 — Identify the binding and template contracts

I reviewed the guide at ecb51dd. The user asked for industrial coverage. Matching a macro call binds syntax, and destructuring a runtime value binds data. Both can share one lexical binding translation.

### Prompt Context

**User prompt (verbatim)**

> ok, the goal is to create an industrial-grade lisp compiler. continue following the roadmap and for whatever tickets ahead of you Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
> As you then go trough the tickets and work (in parallel subagents or serially), before you start a ticket, make sure to flesh out the design document in full with all the gained new knowledge, and then start working on them, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each ticket is done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>
> Do add some "retrospective" tickets in there that are used to assess and refactor and tighten up things and take a step back, to stay in line with building a powerful reusable toolkit, using common lisp as a pressure point to make the thing coherent, elegant, reusable, consistent, around a set of sound core components.
>
> Leverage the fact that we can so easily define IRs and compiler passes and different approaches to be bold and not hesitate to run experiments and try different avenues.
>
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** Implement macro parameters, runtime destructuring and nested backquote as shared translation to source for the existing compiler.

**Inferred user intent** Preserve binding identity, evaluation order and observable control flow while exercising the common implementation.

### What I did

- Read the CTK-CL-012 guide and the reader, resolver, primitive, keyword and Syntax implementations. The reader distinguishes four marker symbols by CTK package identity.
- Reviewed the [macro lambda list grammar](https://www.lispworks.com/documentation/HyperSpec/Body/03_dd.htm), [destructuring grammar](https://www.lispworks.com/documentation/HyperSpec/Body/03_de.htm), [compiler macros](https://www.lispworks.com/documentation/HyperSpec/Body/m_define.htm) and [backquote rules](https://www.lispworks.com/documentation/HyperSpec/Body/02_df.htm).
- Probed `command -v sbcl`, which returned `/usr/bin/sbcl`. Created a ticket-local Gate suite and ran `npm run -s gate -- link ttmp/2026/12/15/CTK-CL-012--common-lisp-macro-expansion-and-compilation-phases/gate && npm run -s gate -- test --here --base 8345863 --no-supersede --suites cl/pattern-oracle; npm run -s gate -- unlink 84-pattern.local.ts` via tmux.

### Why

The syntax of two successive commas does not determine whether a splice inserts ordinary elements or expressions wrapped for a subsequent expansion. I asked a reference implementation to evaluate examples and inspected nine results.

### What worked

The probe passed Gate on tree `523628a848ce40a0`. See [the observations](../sources/pattern-sbcl.txt) and [Gate verdict](../sources/pattern-oracle-1.txt). The four nested-splice examples returned the same four elements, once in a vector. SBCL accepted nested whole and rest patterns.

### What didn't work

Two input forms printed diagnostics within the successful experiment. `(destructuring-bind (&whole w a &optional b &rest r) '(1 . 2) (list w a b r))` produced `invalid number of elements` with `at least 1 expected, but got an improper list`. A nested auxiliary name produced `&AUX parameter name is not a symbol: (B . C)`. The complete diagnostic text is in the observation file.

### What I learned

The active inner splice in `,,@xs` distributes delayed commas over each expression in XS. Simply retaining the surrounding marker around the entire list would change the next expansion.

### What was tricky to build

The ordinary and destructuring lambda lists have similar defaults but take different argument shapes. The resolver expects one lexical variable per ordinary parameter. Expanding the destructuring plan to LET* reuses its declaration handling and leaves the existing function ABI intact.

### What warrants a second pair of eyes

Check implicit block boundaries, improper tails and the lifetimes of all words during construction.

### What should be done in the future

Run macro and destructuring programs in the integrated live Session with collection stress enabled.

### Code review instructions

Start with `scripts/pattern-probe.lisp`. The experimental suite reports that SBCL completed the probes. It does not classify every captured response as conforming.

### Technical details

Local Gate job `9a8e3d-j2` used SBCL 2.2.9.debian. I removed the worktree link for `84-pattern.local.ts` after the probe.

## Step 2 — Lower patterns and templates into ordinary source

I implemented the two callers of the binding plan and added private runtime operations to extract required elements, check list endings and validate keyword pairs. The evaluator remains responsible for running defaults, entering lexical or dynamic bindings, transferring control and returning value packets.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Share a single binding translation between user macros, compiler macros and DESTRUCTURING-BIND, then validate actual programs under heap collection.

**Inferred user intent** Make expander behavior predictable to users who already know how ordinary bindings work.

**Commit (probe)** 649d910 — Probe Common Lisp destructuring and nested comma semantics via Gate.

### What I did

- Added `src/world/pattern.ts`. The syntax-level function `macroLambda` accepts the full form and the environment. It recognizes the extra function argument of a compiler macro invoked through FUNCALL. The block name of a writer is the original accessor.
- Added `src/world/quasiquote.ts`. The walker emits source in groups of consecutive ordinary elements, APPEND for splices and LIST* for arbitrary final tails. For a delayed marker over an active splice, MAPCAR applies a generated wrapper to each expression. The same walker handles simple vectors, including APPLY when the length depends on a splice.
- Added Session tests to `test/pattern.test.ts`. The first eight groups exercised nested patterns, side effects, declarations, multiple values, metadata, compiler macro functions, failure paths, both splices and all four nested oracle examples. Extended those with shared/circular source graphs and mixed-depth comma tests.
- Asked the environment owner to extract `splitBody` for the shared documentation/declaration scan and reused the resulting helper.

### Why

A source LET* with temporary symbols captures the evaluation order of a binding plan. It needs neither an operation for evaluating an initializer in a host-side environment nor a second implementation of dynamic binding. One parseKeywords call gives this path the same duplicate-key treatment and :allow-other-keys behavior as ordinary lambdas.

### What worked

The initial integrated Gate run on tree `f439aa98303e3493` reported eight pattern test groups passing under checks-off and checks-on in local job `0765e9-j2`. The implementation reaches the normal VM, including an environment handle passed into an initializer and a RETURN-FROM in the macro body.

### What didn't work

- `git diff --cached --check -- ttmp/2026/12/15/CTK-CL-012--common-lisp-macro-expansion-and-compilation-phases/log/03-macro-binding-diary.md ttmp/2026/12/15/CTK-CL-012--common-lisp-macro-expansion-and-compilation-phases/gate/84-pattern.ts ttmp/2026/12/15/CTK-CL-012--common-lisp-macro-expansion-and-compilation-phases/scripts/pattern-probe.lisp ttmp/2026/12/15/CTK-CL-012--common-lisp-macro-expansion-and-compilation-phases/sources/pattern-oracle-1.txt ttmp/2026/12/15/CTK-CL-012--common-lisp-macro-expansion-and-compilation-phases/sources/pattern-sbcl.txt` reported `ttmp/2026/12/15/CTK-CL-012--common-lisp-macro-expansion-and-compilation-phases/log/03-macro-binding-diary.md:86: new blank line at EOF.` Removing the extra blank line fixed the check.
- The coordinator's `npm run -s gate -- test --here --base 8345863 --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp` failed on an unrelated syntax error in `test/places.test.ts:54:1` with `Error: places.lisp:406: unexpected )`. The places owner is handling the fixture.

### What I learned

[Section 3.4.4.1.2](https://www.lispworks.com/documentation/HyperSpec/Body/03_ddab.htm) distinguishes the auxiliary binding names from destructuring pattern positions explicitly. This supports the observed SBCL diagnostic. In contrast, &whole and &rest can each receive nested patterns.

### What was tricky to build

The reader represents a dotted escaped tail as a pair with a comma marker in operator position. The spine walk must stop before stepping past that marker. The subsequent scalar visit then either returns the active expression or reifies a delayed comma. Testing only list elements misses this boundary.

### What warrants a second pair of eyes

Review the scope of the declaration prefix, including free SPECIAL declarations, and check the environment identity in a default that calls MACROEXPAND. DESTRUCTURING-BIND uses the surrounding body scope, whereas a macro body establishes an implicit named block.

### What should be done in the future

The condition system ticket can convert shape checks to ordinary Lisp conditions. This ticket keeps the existing VM exception convention.

### Code review instructions

Read `plan`, `level` and `choose` in `pattern.ts`, then `marker` and `sequence` in `quasiquote.ts`. Compare the four observed nested-splice examples in the probe with the corresponding tests that execute a second expansion by defining a macro.

### Technical details

A keyword vector stores alternating presence and value slots. A supplied NIL is encoded as T and NIL, and absence is encoded as NIL and NIL. A temporary binds the vector for the whole keyword group. All generated syntax allocated through Syntax is protected by the caller's heap scope. The caller installs the three private CTK operations on the same VM as ordinary primitives.

## Step 3 — Verify integrated expansion and execution

The second Gate run covered the common declaration scanner, all ten pattern groups and the rest of the Common Lisp app. This run establishes local x64 behavior on one worktree snapshot. The coordinator owns the cross-host checkpoint.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Verify the implementation together with sibling changes and keep enough evidence for a reviewer.

**Inferred user intent** Exercise a complete expansion path using real code.

**Commit (code)** eed4ce0 — Compile macro lambda lists, destructuring and nested backquote into Lisp source.

### What I did

- Ran `npm run -s gate -- test --here --base 8345863 --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp` through tmux.
- Extracted [the pattern cases](../sources/pattern-cases.txt) from Gate job `efb096-j2` and checked the ticket with `docmgr doctor --ticket CTK-CL-012 --stale-after 30`.

### Why

The top-level processor, expansion runtime, declarations, general assignment translation and VM all changed concurrently. Only an integrated run checks their actual interfaces.

### What worked

[Gate passed](../sources/pattern-test-1.txt) on tree `96e2068b45d336e8` in 55 seconds. All 41 selected items ran, including 262 tests per mode and the app typecheck. All ten pattern tests passed per mode. Docmgr reported all checks passed.

### What didn't work

No failures in this run. The earlier integrated fixture failure was absent.

### What I learned

A nested macro invocation can test a second backquote expansion entirely through Session. The generated outer code becomes ordinary input to the resolver, and the inner comma can read a lexical variable at the use site.

### What was tricky to build

Heap stress exercises generated syntax during compilation and allocations inside MAPCAR while a VM frame is active. Both paths must protect temporary words until the next owner has installed roots.

### What warrants a second pair of eyes

Compare ordinary and compiler macro environment handling, including the presence of a FUNCALL designator. Review the intended behavior of dotted tails once recoverable conditions land.

### What should be done in the future

Run the integrated milestone checkpoint on the coordinator's final tree. Carry the local nested-comma cases forward when expanding the upstream conformance selection.

### Code review instructions

Start with the ten tests in `apps/common-lisp/test/pattern.test.ts`. Inspect the paired SBCL observations and rerun Gate using the scoped command above.

### Technical details

The independent probe observes SBCL behavior for nine targeted forms. The app tests assert the corresponding values and error boundaries. These results cover a targeted sample and do not measure total ANSI conformance.
