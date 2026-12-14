---
Title: Implementation diary
Ticket: CTK-HM-001
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Implementation and qualification of the let-polymorphic functional compiler."
LastUpdated: 2026-12-14T18:28:55.7015519-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary

## Step 1 — Give expressions stable lexical identities

I reviewed the expected execution and inference contracts at `037f749`. I started with the private workspace and the boundary between syntax and resolved programs. The repository uses Node v24.18.0 locally. The TypeScript settings and both-mode scripts follow the existing automata workspace.

### Prompt Context

**User prompt (verbatim):** "Ok, do it, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)"

**Assistant interpretation:** Implement CTK-HM-001 on the shared branch. Record choices, milestones and actual Gate evidence.

**Inferred user intent:** Stress the toolkit with genuine inference, specialization and higher-order execution.

### What I did

- Read the design, the toolkit's source and stage documentation, the API design checklist, Gate workflow and feature playbook.
- Compared `apps/typed/src/frontend/parser.ts` with the functional grammar, and inspected `apps/minikanren/src/unify.ts`. Its persistent terms support search branches. HM needs type quantification and a solver per analysis.
- Created the manifest, tsconfig and diary. Coordinated root package registration with the integrating agent.

### Why

An identifier may shadow another with the same spelling. A distinct binder ID lets the solver and closure conversion agree without keying either pass on source names.

### What worked

The template inspection showed the expected `ctk-source` condition, erasable TypeScript and workspace scripts. The node version probe succeeded.

### What didn't work

No validation was requested at the setup milestone. The program is incomplete.

### What I learned

The inferred type and the requested concrete entry belong in different graph branches. Changing the latter should preserve the solver output.

### What was tricky to build

Recursive binders must be visible in their initializer. Non-recursive binders must see the previous scope there. The resolver records binder IDs separately from immutable syntax.

### What warrants a second pair of eyes

Check that binding sites include both the function parameter and a recursive definition, even when shadowing uses the same spelling.

### What should be done in the future

Exercise syntax and binding edge cases, inference and elaboration together once the compiler is registered.

### Code review instructions

Read `src/parse.ts` then `src/resolve.ts`. Follow a repeated identifier from its token range to its binding.

### Technical details

Use zero-based, end-exclusive UTF-16 offsets in diagnostics. The runtime accepts trusted compiler outputs. The CLI reads HM source as text.

## Step 2 — Solve constraints and elaborate the typed tree

After the parser and resolver commit `8721a42` I implemented rank-one inference, explicit evidence and a solver-independent Core check. The assembled inference path passed nine cases in each mode and type checking on the local Gate host.

### Prompt Context

See Step 1. The question here is which types may vary across references to the same binding.

### What I did

- Added immutable type constructors, a solver with normalized substitution links, an occurs check and deterministic scheme rendering in `types.ts`.
- Added `infer.ts`, which maintains scope during inference, resolves type equations and saves instantiation arguments. Its recursive placeholder is visible while inferring one definition.
- Added `core.ts` to express quantifier and witness tables over the resolved tree. The verifier checks the type equations without consulting the solver.
- Added parser, scope, inference and corrupted-evidence regressions in `test/inference.test.ts`.

### Why

A substitution chain can make a nominally fresh result depend on the outer environment. Excluding normalized free environment variables prevents accidental generalization. Recursive references inside a definition have its own monotype. Outside the initializer they can instantiate independently.

### What worked

`npm run -s gate -- test --here --base 037f749 --suites test/apps/hm,typecheck/apps/hm` at working tree `ad5a1d78eb63a6e6` passed checks-off 9, checks-on 9 and typecheck. See `sources/inference.log`.

### What didn't work

No failures. This run did not cover arm64 or execution.

### What I learned

The verifier can reject the deliberate replacement of a Boolean witness with Int even when all syntax nodes are unchanged.

### What was tricky to build

Recursion elaborates a use before the definition's quantifiers exist. Track the use while the binder is recursive, then reintroduce the final type parameters in its own body.

### What warrants a second pair of eyes

Confirm that inner let generalization excludes all captured types after constraint propagation. Inference can build large types by repeated pairing.

### What should be done in the future

Specialize by demand and lower captures to runtime environments.

### Code review instructions

Follow the nested use of `f` in the captured-variable test. Compare `infer` with `verify` on the deliberate witness corruption.

### Technical details

`schemes.result` and `schemes.bindings` distinguish the whole typed result and individual binder schemes. `work.visits` counts solver normalization calls, not wall time.

## Step 3 — Lower typed instances to closed bytecode

After inference commit `b764a42` I added instance selection, flat capture layouts, a stack machine, public graph declarations and CLI. The executable example now measures instance construction in the compiler itself.

### Prompt Context

See Step 1. A program's scheme must remain available independently of any particular execution.

### What I did

- Implemented a lexical demand map in `specialize.ts`. A full ground function type identifies the substitution for each binder within its enclosing instance.
- Added explicit function bodies and reference slots, a closure converter in `closures.ts` and a call-by-value stack machine in `execute.ts`.
- Declared the graph in `index.ts`. `cli.ts` reads text and selects results from the same graph.
- Added higher-order, recursive, strictness, capture, host argument and invalidation tests.

### Why

The backend requires closure identities distinct from instance identities. A shared host representation lets several typed uses observe one strict initializer. A private slot for the current closure handles recursive calls without placing a closure inside its own capture vector.

### What worked

`npm run -s gate -- test --here --base 037f749 --suites test/apps/hm,typecheck/apps/hm` on tree `1f8066647d0f085f` passed 22 cases per mode and typecheck. The worked example requested seven functions, generated four bodies and reused three. A curried adder captured two distinct outer values. Replacing entry types three times required one Core build.

### What didn't work

No failures. See `sources/runtime.log`.

### What I learned

Let-bound function definitions inside a polymorphic function need a separate cache for each enclosing version. Otherwise agreeing argument types could hide a different captured result type.

### What was tricky to build

Nested functions may need grandparent captures that their parent never reads directly. Emitting a child capture as a load in the parent preserves those values. Returning closures through the host attaches the concrete use-site type, including when the underlying code came from a shared generalized initializer.

### What warrants a second pair of eyes

Review the uniform initializers for strict evaluation and the call stack for preservation of surrounding work. The optional instruction budget is a runtime safeguard for divergent examples. Exhaustion cannot establish divergence.

### What should be done in the future

Add generated evaluations, documentation and CLI probes. Measure code growth and solver work separately.

### Code review instructions

Trace `instances.work` into the application example. Read the nested recursion and cross-program closure tests in `test/runtime.test.ts`.

### Technical details

Calls evaluate the function and operand left to right. A call directly before return omits the caller frame. The host argument encoder validates concrete types, including opaque functions obtained from another compiled expression.

## Step 4 — Test generated terms, help and the command-line path

I extended the execution milestone `4557cea` with generated arithmetic examples, checks on quantifier scope, dynamic use-site documentation and a command-line example that reports observed work. The package now documents the public grammar, extension points and evaluation boundaries.

### Prompt Context

See Step 1. This step qualifies the implementation and records code growth, independent of any claims about timing.

### What I did

- Added all ordered pairs of six type-preserving contexts over zero, both immediate neighbors and both i32 bounds. This yields 180 terminating expressions with independent arithmetic expectations.
- Added CLI calls for the principal type, a product result and inspection of an open type. Verified a separately instantiated generalized alias against another program.
- Captured the actual solver and specialization counts from `src/example.ts`. Refreshed the task list and file relations with docmgr.

### Why

The earlier calculation modeled visits, but it could not establish that real specialization preserves meaning or code sharing. Repeated insertion of contexts tests interactions between lexical shadowing, arithmetic, application, conditionals, pairs and polymorphic let.

### What worked

- `npm run -s gate -- test --here --base 037f749 --suites test/apps/hm,typecheck/apps/hm` passed 27 tests in each mode and typecheck on trees `6325e868bf395098` and `a71bce4d69d85c53`. The latter includes the CLI example. Both runs narrowed the event to HM and ran locally on x64.
- `docmgr doctor --ticket CTK-HM-001 --stale-after 30` passed.

### What didn't work

No failures observed. These checks provide bounded arithmetic evidence and direct expected results for the higher-order cases. A separate agent coordinates the combined remote run.

### What I learned

The example compiler recorded 15 unification constraints, 109 normalization calls and 12 fresh variables. It emitted Int and Bool bodies of f and id. The maximum capture width was one. These values appear in `sources/example.txt`, extracted from Gate job `b3c6c1-j2`.

### What was tricky to build

The uniform code path for non-lambda initializers may hold an opaque function instantiated at different external types. Wrapping the function at each typed boundary preserves that use's contract. The cross-program test checks both accepting and rejecting cases.

### What warrants a second pair of eyes

Compiler recursion and type growth remain proportional to the source and elaborated types. The VM instruction budget applies to execution only. The app does not implement effects, polymorphic recursion or native code generation.

### What should be done in the future

Retain the remote integration verdict separately. New performance work would require measured host timings on uu.

### Code review instructions

Start with `apps/hm/README.md`, `test/corpus.test.ts` and `src/core.ts`. Read the two CLI examples with the relevant source from `src/index.ts`. Compare the observed counts with the design probe and the execution tests.

### Technical details

Use-site help snapshots the solved type and binder scheme from an existing Core. Labels and static stage descriptions are available on a cold graph. Dynamic explanations read detached strings without requesting another compilation.

## Step 5 — Apply the other compilers to live HM code

I extended the actual HM graph with an optional local storage optimization in b106e37.

### Prompt Context

> make sure they are not just toys, but substantive implementations. does tat make sense?

### What I did

Added a closed instruction classifier in examples/allocate.ts. The match compiler handles the opcodes and exposes coverage. Its callbacks feed the current program into an open Datalog database. A recursive backward query identifies reads reachable beyond a bind. Greedy coloring reuses a slot only when its earlier occupant has no reachable read. Reserved slots 0 and 1 retain their VM meaning. Regenerated the npm lock and Gate workspace closure.

### Why

An explicit extension keeps the base compiler independent. The toolkit already has SSA liveness for block IR. This use concerns a forward-only stack instruction stream and tests recursive query compilation directly.

### What worked

The new tests compare both branch outcomes, live data across a dead store, captures, recursive calls and graph edits. A three-local fixture tests every triple of reads. All 180 previously generated expressions run both versions against the arithmetic oracle. The example returns [15,17].

### What didn't work

`npm run -s gate -- test --here --base 037f749 --suites test/apps/hm,typecheck/apps/hm` first failed at `test/slots.test.ts(20,92): error TS2339: Property 'index' does not exist on type 'Instruction'.` The union combines local and bind. Used a single narrowing flatMap. The rerun passed 32 in each mode and typecheck. The link script flagged untracked files before staging and passed after the commit, with 691 local links.

### What I learned

The Datalog needed relation can include uses of slots that have not been allocated yet. Filtering by the existing assignments at each bind handles these facts. A dead destination still conflicts with every earlier live slot.

### What was tricky to build

An instruction does not need to reconfigure the compiler. Each code body gets a fresh database and reuses one compiled plan. The VM can execute either artifact.

### What warrants a second pair of eyes

This transformation is for unallocated converted code. Loops in the same frame or stores that redefine a logical slot would invalidate the proof.

### What should be done in the future

If a VM introduces mutable locals, model kills before applying this optimization there.

### Code review instructions

Compare examples/allocate.ts with src/closures.ts. Then read test/slots.test.ts. Check that capture indices and jump targets are unchanged.

### Technical details

See CTK-ARCH-005/sources/slots.log and slots-checked.log. Gate includes both development workspaces when fingerprinting HM tests.

## Step 6 — Preserve tail calls through conditionals

The VM recognizes tail calls through the following return instruction. The compiler emitted a jump on the true branch, retaining a caller unnecessarily.

### Prompt Context

Continuation of the substantive implementation review.

### What I did

Added a recursive test covering both branches and an intervening let. In f0854cd threaded the return position through emit. Updated the workspace guide and the Gate count.

### Why

Emitting the return directly avoids a VM search through jumps and preserves the continuation on non-tail application.

### What worked

The same local Gate request as Step 5 passed 33 per mode, including the allocator corpus, and the typecheck.

### What didn't work

`npm run -s gate -- test --here --base 037f749 --suites test/apps/hm,typecheck/apps/hm` failed before the repair in both modes in runtime.test.ts. The assertion expected two return continuations and saw jump followed by return.

### What I learned

A source tail call need not have a direct return continuation in naive structured bytecode.

### What was tricky to build

The let initializer and the conditional test still need their current frames. Only their final expressions inherit tail position.

### What warrants a second pair of eyes

Review the shared operand stack across nested non-tail calls and the change in budget consumption.

### What should be done in the future

Measure allocation costs before optimizing the VM frame representation.

### Code review instructions

Start at the final runtime test. Follow emit(term,true) to the call case of execute.ts.

### Technical details

The VM instructions and calling convention are unchanged. See CTK-ARCH-005/sources/tail-before.log and tail-after.log.
