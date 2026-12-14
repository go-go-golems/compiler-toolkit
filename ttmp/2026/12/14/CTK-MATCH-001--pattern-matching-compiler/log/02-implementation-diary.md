---
Title: Implementation diary
Ticket: CTK-MATCH-001
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Typed pattern matrices, usefulness and executable decisions."
LastUpdated: 2026-12-14T18:29:20.092738086-05:00
WhatFor: "Track implementation milestones and qualification."
WhenToUse: "When reviewing pattern semantics or comparing strategies."
---

# Implementation diary

## Step 1 — Check patterns and compute witnesses

I created the private match workspace, a typed builder and one matrix specialization operation. The checker and witness search are ready to drive from a stage graph. The first commit covers static analysis. Runtime support and tests follow.

### Prompt Context

**User prompt (verbatim)**

> Ok, do it, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

**Assistant interpretation** Implement CTK-MATCH-001 from the approved design in parallel with the other compiler studies.

**Inferred user intent** Exercise the toolkit with a real language compiler whose primary artifact is an inspectable decision graph.

### What I did

- Read the ticket guide and the toolkit's API design checklist. Inspected `apps/elixir/src/compiler.ts` where list tests precede field access.
- Reused the private automata workspace layout, strict TypeScript options and both checks modes. The coordinator owns the workspace registration, lockfile and Gate configuration.
- Implemented finite inhabitants of mutually recursive declarations, typed constructors, alternatives with identical binder environments and duplicate binder diagnostics.
- Implemented `witness` for typed inputs and complete sets of heads, with the default matrix handling missing constructors and integer gaps.

### Why

The Elixir emitter lowers tests directly into language-specific blocks. The matrix preserves source order and permits independent decisions about coverage and selection. The toolkit already provides definition help and stage ownership.

### What worked

The manifest was accepted by the coordinator for workspace linking. No runtime qualification yet.

### What didn't work

No implementation failures observed at this checkpoint. Validation is intentionally deferred until both consumers use the matrix.

### What I learned

A closed constructor family can contain impossible cases. Building finite examples bottom up avoids spuriously reporting those as missing.

### What was tricky to build

Nested alternative diagnostics must retain the entire subject vector. The context passed to `inspect` rebuilds each candidate inside its surrounding pattern. Earlier arms of a guarded clause mask its later arms even though the clause cannot establish unconditional coverage.

### What warrants a second pair of eyes

Check wildcard handling in recursive types, narrowing of the integer default branch and guard behavior on partially overlapping arms.

### What should be done in the future

Connect the decision compiler, compare strategies on finite domains and inspect selected binding paths.

### Code review instructions

Read `src/types.ts`, `cases.ts`, `matrix.ts` and then `useful.ts` under `apps/match`. Follow `specialize` with and without a head.

### Technical details

The initial base is `037f749`. Pattern constructors return frozen nodes. Inputs are typed by the expected declaration at each occurrence. The only primitives are Boolean and signed i32.

## Step 2 — Compile and execute ordered decisions

The static-analysis checkpoint `04deb77` provided a common input for coverage and code generation. I connected them through separate stage dependencies, implemented two column-selection strategies and compared the executable result with an independent source-order matcher.

### Prompt Context

See Step 1 for the user request. The objective is to preserve the first matching action, field captures and guard behavior across changes in test order.

### What I did

- `src/strategy.ts` exposes documented policies. The strategy callback receives eligible paths and demand-driven scores. A local partition cache serves scoring and compilation.
- `src/decision.ts` emits indexed nodes bottom-up. Interning uses the full instruction, including guard continuations and binding paths. No host callbacks enter the emitted program.
- `src/run.ts` dispatches host guards and actions once, supplies fresh frozen binding records and counts tests, field projections and guards per invocation.
- `src/index.ts` registers cases, strategy, matrix, coverage and decision stages. Inspection returns metadata without compiling. The strategy has no dependency edge into coverage.
- `test/match.test.ts` enumerates every ordered triple of Boolean cubes over two columns. `test/recursive.test.ts` checks nested or-patterns, first-match semantics and independently computed bindings across lists up to length four.

### Why

Elixir's existing block emitter checks tags and builds projections in one pass. A reusable pattern compiler must expose a distinct matrix before selecting tests so a strategy change can reuse binding checks and coverage.

### What worked

`npm run -s gate -- test --here --base 037f749 --suites test/apps/match,typecheck/apps/match` passed on local x64 with 15 cases off and 15 on, plus the typecheck. The final tree for this run was `2fee2bbb14fd20a4`. See [Gate output](../sources/gate-verified.txt). Per-file runner durations were about 1040 ms off and 1014 ms on for match, and 845 ms off and 656 ms on for recursive. These are local test job wall times, not controlled compiler timings.

### What didn't work

- The first run of `npm run -s gate -- test --here --base 037f749 --suites test/apps/match,typecheck/apps/match` passed 11 cases per mode but failed the typecheck. `test/match.test.ts(198,56): error TS2345: Argument of type 'undefined' is not assignable to parameter of type 'string'.` The oracle used an array index of -1 for missing matches. An explicit conditional now exposes the missing case to TypeScript.
- I planted a fault by replacing the guard failure continuation with `m.rows.slice(1)`. Running `npm run -s gate -- test --here --base 037f749 --suites test/apps/match,typecheck/apps/match` then produced `checks-off 13 (2 failed), checks-on 13 (2 failed)`. The failing trace contained `[ 'check', false ], [ 'check', true ]` in place of one guard evaluation. Restoring the exclusion of the entire clause fixed both failures. See [fault run](../sources/gate-planted.txt).

### What I learned

A distinct action label does not uniquely identify a leaf. Different occurrences of the same binder may read unrelated paths, and two guards with the same predicate may have different continuations.

### What was tricky to build

Column selection may split a source clause into multiple successful rows, even if only one clause originally bound a value. The guard failure branch filters all rows matching that clause identity. The normal structural fallback keeps the rows because another alternative can still succeed.

### What warrants a second pair of eyes

Review that each default integer gap and omitted constructor is justified by the subject type. The executor assumes trusted callers supplying well-typed immutable inputs. The finite list generator exercises the deepest explicit test and one longer tail.

### What should be done in the future

Document the API examples, confirm final test counts with the coordinator and retain the measured node and test differences in the guide.

### Code review instructions

Follow `compile` in `decision.ts` and `run` in `run.ts`. Compare the guard fallthrough with the simpler `scan` oracle. Reproduce with the Gate command above when the change is in the worktree.

### Technical details

The Boolean sweep covers 729 matrices, four vectors per matrix and two built-in policies. The recursive comparison supplies 31 lists, two flags, two guard policies and three column strategies. This is a bounded corpus. The local Gate run leaves native arm64 qualification to the coordinator.

## Step 3 — Document the public API and prepare a controlled measurement

Commit `99d999d` added the decision compiler and its verification. I wrote the workspace guide and added a ticket-local timing protocol that compares compilation over flat and nested forms of the same Boolean corpus. The coordinator owns the shared worktree's link and timed request.

### Prompt Context

See Step 1. This milestone makes the supported language and experiment reproducible.

### What I did

- Added minimal, fragment-based and inspection callers to `apps/match/README.md` and linked them from the ticket.
- Added `gate/87-match-timing.ts` and `scripts/measure.mjs` with the same host wrapper convention as CTK-DATALOG-001. The benchmark uses the repository's `summarize` helper.

### Why

The Boolean example isolates actual switch counts. A larger corpus is necessary to compare the compilation work required by policy scoring separately from execution.

### What worked

The direct source-order tests established matching results on the unwrapped Boolean matrices and bounded list examples. The timed script also checks nested matrices with guards.

### What didn't work

No documentation failure. No timed result is claimed at this checkpoint.

### What I learned

The first policy shares a C leaf between two branches. The alternate policy saves exactly two Boolean tests over the four inputs, including no improvement for inputs with a true second subject.

### What was tricky to build

The timing loop sets only the strategy between requests, checking that the matrix stays cached. Each policy runs in each position, with validation outside the timed region.

### What warrants a second pair of eyes

Interpret timing spread and saved projections independently. The score is a local heuristic and can cost more than it saves.

### What should be done in the future

Record the reserved-host measurement and any caveats alongside the integration results.

### Code review instructions

Follow the commands in the [ticket index](../index.md#compilation-experiment) for a timing reproduction. Use the direct app example for a small case.

### Technical details

Local Gate used the repository's linked sources. The timing run needs uu access, the named ticket configuration and no competing timing override in the worktree.

## Step 4 — Measure column selection on uu

The integration run exercised both strategies against the direct source-order oracle, including tuple projections and guard evaluation.

### Prompt Context

> make sure they are not just toys, but substantive implementations. does tat make sense?

### What I did

Linked the ticket Gate file. Ran `OUT=ttmp/2026/12/14/CTK-MATCH-001--pattern-matching-compiler/sources tools/bench/uu.sh ctk-match-compile` on the reserved host as r6792 and unlinked it. Retained the samples, CPU conditions and client log in sources.

### Why

The 729 ordered three-row matrices cover every Boolean cube pair including wildcards. Each sample builds decisions from checked matrices and executes the four inputs outside the timed region.

### What worked

In the flat workload, switch tests fell from 4,392 to 3,896. The nested guarded workload went from 7,632 to 7,388 and from 4,716 to 4,472 projections. Both policies evaluated 1,296 guards there. In r6794 all 15 cases passed in both modes on x64 and Arm64.

### What didn't work

The timing script flagged every series as noisy. Flat build medians were 43.26 and 76.98 ms, nested medians 137.73 and 163.89 ms in leftmost and discriminating order. No speed ranking is justified.

### What I learned

The heuristic saved tests on the complete bounded domain but paid planning work. Leftmost remains the default.

### What was tricky to build

Each timed iteration needs a fresh decision and a cached matrix. The setup explicitly requests matrix before measuring and resets the policy even when the object is unchanged.

### What warrants a second pair of eyes

Do not infer a speedup on application data from the aggregate switch count.

### What should be done in the future

Use new workloads with actual input frequencies before selecting a different default.

### Code review instructions

Read scripts/measure.mjs then sources/ctk-match-compile.jsonl. Each summary covers one workload and policy.

### Technical details

Total shared nodes for flat matrices were 3,441 and 3,237. For nested guarded matrices they were 5,816 and 5,692. Before interning, the corresponding tree counts were 3,825, 3,329, 6,804 and 6,492.
