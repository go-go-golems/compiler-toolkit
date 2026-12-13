---
Title: Design diary
Ticket: CTK-ELIXIR-002
Status: active
Topics:
    - backend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Compile the executable Elixir subset to native code through Mid with exact terms, bounded tail-call stack use and precise roots."
LastUpdated: 2026-12-13T10:32:26.558146698-05:00
WhatFor: "Compile the executable Elixir subset to native code through Mid with exact terms, bounded tail-call stack use and precise roots."
WhenToUse: "Resume the design and trace decisions to the source snapshot."
---

# Design diary

## Step 1 — Establish the initial scope

Compile the executable Elixir subset to native code through Mid with exact terms, bounded tail-call stack use and precise roots. Take the reference cases from 08, Mid artifact from 07 and the runtime decision from 09. Start with a direct call and the guarded list sum.

### Prompt context

> Ok, create the tickets, and then create a design doc for each ticket. Start with a top-level parent ticket that contains a detailed ROADMAP.md so that we have a full context file to refer to, especially as we flesh out the tickets after a compaction.

This ticket owns item 10 in the [parent roadmap](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md). The request covers design and planning.

### Evidence and decisions

I reviewed `packages/mid/src/opt/gcroots.ts`, `packages/mid/src/opt/tre.ts`, `apps/js/src/rtq/gc.ts` at `39f7e27` and wrote the [design](../design-doc/01-terms-calls-and-collection-in-compiled-elixir.md). Demonstrate equivalent values, failures and tail behavior before reporting allocation, code size and throughput changes.

### Remaining work

No implementation, compiler gate or commit yet. The [task list](../tasks.md) tracks the work. See the [parent diary](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md) for workspace setup and validation.

## Step 2. Lift anonymous functions into the existing Ex decision graph

I added the frontend half of the new calling convention and checked the new outcomes with Elixir before building the machine representation.

### Prompt Context

See [the implementation request](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md#step-4-restart-the-implementation-on-the-merged-compiler). The aim here is to make artifact ownership explicit while preserving every supported input path.

### What I did

Extended quote.exs, the normalized AST, Ex, the term model and compiler. Lifted nested functions into a queue with captures preceding explicit parameters. New rows reuse the existing pattern and guard logic. Added nested calls, guard fallthrough, nonfunction and arity errors, mutual recursion and large integer cases.

### Why

A closure can keep a list tail alive after other allocations. This makes lifetime and root repair observable when native lowering arrives.

### What worked

A minimal `elixir -e` quote probe showed that guarded arguments occupy one :when node and anonymous invocation wraps a dot form. Regenerated demo.json and reference.json with both README commands. `npm run -s gate -- test --here --base bbaa365 --suites live/elixir,test/apps/elixir,typecheck/apps/elixir` passed 7 per mode, TypeScript and all 33 comparisons under Elixir 1.15.1 OTP 26.

### What didn't work

No failing closure comparisons in this step. A separate GitHub finding about sibling bindings is tracked for the original frontend.

### What I learned

A deferred Map traversal can emit nested functions after their lexical parent. Every lifted body can use ordinary rows, including guards.

### What was tricky to build

Lifted calls must pass captures before user arguments. Wrong arity and non-function errors are different Elixir categories.

### What warrants a second pair of eyes

The initial representation captures the whole visible environment. It can retain unrelated values and over-distinguish closure equality. Trim captures during lowering.

### What should be done in the future

Implement native tagged terms, collection, calls and failures. Reuse the 33 cases for differential execution.

### Code review instructions

Read src/quote.exs and src/compiler.ts, then inspect the two rows in Demo.capture. The two invocations choose different rows with the same captured list tail.

### Technical details

Workspace registration was committed as 9178503. Job 7162b5-j4 printed `Elixir 1.15.1 OTP 26: 33 outcomes agree`. Gate log in sources/ex-closures.txt.

## Step 3. Import Kernel cases and preserve keyword pair locations

The same function bodies now execute as normalized input to Ex and as a trusted fixture under Elixir. I preserved the original assertions as literal pattern matches.

### Prompt Context

> ok, can we pull in some coverage tests? what are the test suites for each language that people commonly use?

### What I did

Pinned the two test files by Git commit and blob hashes. Extracted five reassignment cases and one signed literal example. Wrote the source transformations and provenance in test/upstream/README.md. Preserved the Apache license.

### Why

The first cases directly exercise binding order. Unary plus on a literal and the keyword pair encoding also occur in the imported examples.

### What worked

`npm run -s gate -- test --here --base bbaa365 --suites test/apps/elixir,typecheck/apps/elixir,live/elixir` passed all eight gate items, 14 workspace cases per mode and type checking. Job 1e4a9f-j4 verified 33 earlier outcomes plus the six new Kernel examples on BEAM.

### What didn't work

`elixir src/quote.exs kernel.ex < test/upstream/kernel.ex >test/upstream/kernel.json` initially reported `kernel.ex:unsupported {{0, [format: :keyword, line: 26, column: 10], :a}, {:=, [line: 26, column: 17], [{:var, [line: 26, column: 13], nil}, {0, [line: 26, column: 19], 1}]}}`. Probed quote shapes with `Code.string_to_quoted!` and repeated the command after normalizing raw pairs and bracketless lists.

### What I learned

A keyword list is a list of tuples, but the literal encoder receives different outer forms in a call and in a bracketed list. The existing tuple and cons operations suffice.

### What was tricky to build

Pattern checks replace the ExUnit assertions with a literal left side so multiple assertions in one case all run. The extractor reads syntax only.

### What warrants a second pair of eyes

This selection excludes concatenation in patterns, sigils and the other groups. It measures a small sequential kernel profile.

### What should be done in the future

Replay these cases through Mid once native lowering is complete.

### Code review instructions

Run the two regeneration commands in test/upstream/README.md. Compare test/live.ts and test/upstream.test.ts. See sources/exunit.txt.

### Technical details

The pinned revision is f1e5d770eaa6841cc9536be35794c867774d0dbc. Gate minima track exactly six new named cases.

## Step 4. Restrict captures to lexical reads and retain the defining program

I reproduced two observable faults reported in #101 and carried into #102. The first changed equality when an unused argument differed. The second sent a closure to a different function with the same internal name in the receiving program.

### Prompt Context

> ok, where are we at overall? common lisp / scheme / jvm are a bit "stretch projects" don't make them the priority. and of them, scheme is the most important.

> you can work on them in parallel all you like, that's not a problem.

### What I did

I added a minimal module with six makers. I captured its quoted forms with `cd apps/elixir && elixir src/quote.exs closures.ex <examples/closures.ex >examples/closures.json` and used the existing live comparison to check equality on BEAM. I added a two-module test with deliberately colliding lifted IDs.

### Why

The names of Elixir functions lifted to Ex are unique only within a compilation. A caller can pass terms between programs. A local call lookup must remain associated with the defining module.

### What worked

`npm run -s gate -- test --here --base bbaa365 --suites test/apps/elixir,typecheck/apps/elixir,live/elixir` passed all 10 [items](../sources/review-closures.txt), including 16 tests per mode. The fixture produced `true true true false false false` on Elixir 1.15.1 and in Ex. The Elixir compiler warns about the deliberately unused variables.

### What didn't work

`npm run -s gate -- test --here --base bbaa365 --suites test/apps/elixir,test/packages/jvm` failed both new tests in both modes before the change. The first assertion failed on make/1, and the second program dispatched the original function as its own. See [the regression receipt](../../CTK-ROADMAP-001--composable-compilers-and-elixir/sources/review-repro.txt).

### What I learned

The environment of a closure affects function equality. An unused binding can also keep an arbitrarily large list alive.

### What was tricky to build

Nested lambdas pass unbound reads through the enclosing lambda. Clause patterns shadow names. A match binds only after its right operand has been read. Siblings see the same incoming bindings. I implemented the walk on the existing normalized Elixir AST because this scope rule is language-specific.

### What warrants a second pair of eyes

The lexical walk and expression lowering must stay in sync when new AST forms are added. Read the sibling example and the guard fixture together. Check the identity comparison for closures produced by different compilations.

### What should be done in the future

Preserve the same capture order in the native lowering. The host callback is for executable Ex only.

### Code review instructions

Read apps/elixir/src/captures.ts and the fn branch in compiler.ts. Check the function dispatch in ir.ts and the identity check in terms.ts. Review apps/elixir/test/closures.test.ts and test/live.ts.

### Technical details

The closure stores the existing call callback. It does not duplicate the module lookup. The new tests raise the checks-on and checks-off minima from 14 to 16.
