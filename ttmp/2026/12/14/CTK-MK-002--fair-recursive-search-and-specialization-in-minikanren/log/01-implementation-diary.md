---
Title: Implementation diary
Ticket: CTK-MK-002
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/minikanren/examples/network.ts
      Note: Shared recursive rule with indexed table
    - Path: repo://apps/minikanren/test/recursive.test.ts
      Note: Reference query correspondence
    - Path: repo://ttmp/2026/12/14/CTK-MK-002--fair-recursive-search-and-specialization-in-minikanren/sources/gate-r5997.txt
      Note: Focused Gate receipts
ExternalSources: []
Summary: Compile finite subprograms for recursive relations and preserve specialization with fair search.
LastUpdated: 2026-12-14T00:38:39.285829972-05:00
WhatFor: Implement and review recursive calls, suspension and indexed execution.
WhenToUse: Before editing the miniKanren compiler or interpreting bounded results.
---

# Implementation diary

## Step 1 — Locate the recursion boundary

I traced the finite compiler from the public constructors to the worklist solver and substitution chain. I measured the current handling of an unrolled two-edge walk and its recursive equivalent. This establishes a baseline for both search semantics and table selection.

### Prompt Context

**User prompt (verbatim)**

> ok, create 2 docmgr tickets, and for each: Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
>
> Then implement in parallel, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

**Assistant interpretation** Own the miniKanren research implementation and its first-principles guide. The coordinator handles cloud delivery and the parallel Halide workstream.

**Inferred user intent** Exercise the toolkit on real recursive relational programs while checking the useful optimizations from CTK-MK-001.

### What I did

Read the compiler and its tests at `2543d3b`, the toolkit graph and dataflow interfaces and the previous Racket workflow. Created a docmgr design document and this log. Added [a baseline script](../scripts/01-baseline.mjs) that asks for the same destinations via two formulations.

### Why

A variable-depth traversal of a cyclic network needs a finite recursive program. Unrolling another copy of every rule would hide the scheduling problem. A left-recursive branch can otherwise prevent productive siblings from running.

### What worked

The Node v24.18.0 probe found singleton strongly connected components including a self-edge. The two-edge query yielded two D tuples. The optimizer reduced table candidates from 15 to 4 with three probes. [Baseline output](../sources/baseline.txt) records both plans. `docmgr doctor --ticket CTK-MK-002` passed.

### What didn't work

`node --conditions=ctk-source "$ticket/scripts/01-baseline.mjs"` captured `recursive relation: walk` from plan construction. This is the expected limitation of the current compiler and the reason for introducing runtime call instructions.

### What I learned

Every finite call previously substituted its actual arguments while lowering. Recursive formal parameters need an activation-specific mapping. In the abstract analysis a recursive argument needs facts from every call site.

### What was tricky to build

The ordinary continuation and callee entry require different transfer functions. I designed a synthetic analysis vertex for the argument translation. The caller can keep its existing facts while the callee sees only information justified for each formal.

### What warrants a second pair of eyes

Read the fairness argument in section 5 of the guide. In particular, a divergent second conjunct must yield even if its first conjunct can produce additional answers.

### What should be done in the future

Implement and verify the proposed scheduler and groundness transfer following delivery of both guides.

### Code review instructions

Review [the guide](../design-doc/01-compiling-recursive-relations-and-scheduling-fair-search.md). From the repository root set `ticket` to this ticket directory and run the probe command above. The final line will change when recursive calls work.

### Technical details

The guide's solver bound follows from the number of edges and static slots. The execution bound is separately caller-supplied. They protect different pieces of the implementation.

## Step 2 — Compile and suspend calls

The coordinator reported `OK: uploaded CTK-MK-002 Recursive Relations and Fair Search.pdf -> /ai/2026/12/14/CTK-MK-002` for guide revision `8144000`. I then implemented cyclic call lowering and execution while retaining finite inlining. The first probe of the unbounded walk produced a finite prefix with both derivations of D.

### Prompt Context

**User prompt (verbatim)** See Step 1.

**Assistant interpretation** Implement the guided compiler change on this branch with the other study in a separate worktree.

**Inferred user intent** Demonstrate real recursion with deterministic, observable fairness.

### What I did

Used `tk.std.scc` on a graph of reachable rules and emitted one procedure per member of a cyclic component. Introduced frames for actual parameters and fresh locals, explicit return addresses and a worklist split into current and suspended states. Added an optional answer limit, dispatch budget, counters and table cursors.

### Why

A call in a cyclic component must yield even before the first branch of the body. A pair of arrays can represent a queue of delayed applications while keeping the finite stack and the existing order of alternatives. A cursor for a scan lets a short prefix stop without constructing every matching substitution.

### What worked

`node --conditions=ctk-source "$ticket/scripts/01-baseline.mjs"` produced [B, C, D, D, A](../sources/first-prefix.txt) and retained the previous two-hop counts. The length comes from the number of input edges in the baseline script. Inspection of the toolkit found a graph SCC implementation and a worklist solver, but no relational execution state.

### What didn't work

No new failures observed. A successful prefix is preliminary evidence only. This intermediate commit has no argument translation in the optimizer and remains unqualified pending the integrated Gate run.

### What I learned

Tail calls can discard their current activation when only return remains. Substitutions still retain the bindings required to reify answers. Maximum pending states measures scheduling pressure only.

### What was tricky to build

The callee sees both the caller's already-resolved terms and the callee's static local slots. Resolving a formal must return its actual without looking up its numeric IDs a second time in the callee. A shared mutable frame would cross-contaminate siblings.

### What warrants a second pair of eyes

Review recursive tail calls, non-tail continuations, and table enumeration after a previous successful row has yielded. The scan resumes with the original substitution.

### What should be done in the future

Add interprocedural groundness, Racket differential checks, a network workload and full workspace validation.

### Code review instructions

Start with `recursiveRules` in `apps/minikanren/src/compile.ts` and the `call`, `return` and `scan` cases in `src/execute.ts`. Review `test/search.test.ts` for divergence and cursor boundaries.

### Technical details

`peakPending` counts state records in both arrays before each dispatch. A table dispatch scans to its next match or the end of its finite bucket. As a consequence the checked and indexed plans can have different dispatch counts for the same answer sequence.

## Step 3 — Specialize the recursive graph and verify the search

I exercised the scheduler from `9a80421` with a cyclic transit network. In `96cedf6` I made the call transfer explicit in the analysis graph. A single indexed body then served both the initial departure and every subsequent call. I compared recursive control flow with independent Racket answers and the network routes with a direct construction.

### Prompt Context

**User prompt (verbatim)** See Step 1.

**Assistant interpretation** Verify the new compiler on both finite and infinite search spaces and retain the evidence.

**Inferred user intent** Understand the practical benefit and the limits of specialization across recursive calls.

**Commit (code)** `9a80421` implements suspended search. `96cedf6` adds the optimizer and network workload.

### What I did

- Used the call instruction object as a synthetic vertex in a mixed graph of instruction numbers and argument transfers. Each call forks into an identity edge for the continuation and a renaming transfer for the callee. The solver bound is the initial number of vertices plus one possible propagation per slot and edge.
- Wrote the [network probe](../scripts/02-network.mjs), an independent route enumerator in `test/network.test.ts`, eight [Racket queries](../scripts/03-reference.rkt), the [generator wrapper](../scripts/04-reference.sh) and a [stack depth probe](../scripts/05-depth.mjs).
- Tested mixed call sites, newly open arguments after a backedge, occurs checks on recursively constructed pairs, mutual recursion, non-tail reversal and left recursion. Updated the public workspace README.

### Why

A specialized arrival scan is legal only if every call supplies a ground departure. The callee cannot inherit the caller's open set unchanged because slot numbers belong to different activations. The finite route workload admits an independent construction by choosing an east or west intermediate destination at each leg, which checks the full paths and ordering rather than just arrival counts.

### What worked

`node --conditions=ctk-source "$ticket/scripts/02-network.mjs"` measured [4,092 itineraries](../sources/network.jsons) in both modes. Each of ten interchanges doubles the number of paths, with an intermediate arrival and then a terminal arrival on every leg. All 4,092 answers constitute exactly one circuit. A shared departure index reduced candidate rows from 245,480 to 8,183. Occurs checks fell from 16,366 to 4,091. There are still 3,377,001 substitution lookups in the optimized run. The [stack probe](../sources/depth.jsonl) stopped both policies at 12,525 calls with one pending state, one step beyond the direct JavaScript recursive probe's measured failure on Node v24.18.0.

`npm run -s gate -- test --base 2543d3b --suites test/apps/minikanren,typecheck/apps/minikanren` gave [PASS r5997](../sources/gate-r5997.txt) on tree `7385202c775ed6d7` with 25 items. Both x64 and Arm64 ran 50 tests in each check mode and x64 type checking passed. The submitted working tree included the new Racket fixture and tests. The coordinator owns the combined checkpoint.

### What didn't work

The first `sh "$ticket/scripts/04-reference.sh" /tmp/ctk-mk-racket` contained `(defrel (loop-o) (loop-o))`. The Racket process stayed busy without yielding its sibling. After verifying the command path I interrupted it. Its diagnostic began

```text
user break
  context...:
   /tmp/ctk-mk-racket/hosted-minikanren/private/compile.rkt:58:7: loop-o
   /tmp/ctk-mk-racket/hosted-minikanren/mk/mk.scm:452:7
   /tmp/ctk-mk-racket/hosted-minikanren/mk/mk.scm:391:9
   /tmp/ctk-mk-racket/hosted-minikanren/mk/mk.scm:396:0: take
```

The pinned implementation documents this behavior in `tests/test2.rkt`. I made the Racket body `succeed (loop-o)` so its multi-goal compilation inserts suspension. The same command then exited zero and wrote all eight sets of answers. CTK still tests the problematic bare self-call in `test/search.test.ts`.

### What I learned

The reference compiler's placement of a suspension can depend on the shape of the definition. CTK suspends at the cyclic call itself, so even a single immediate recursive goal yields. Checked and optimized CTK plans produce identical answer order with an answer limit. An instruction budget can cut off at a different point because a scan resumes at different positions in a full table and a bucket.

### What was tricky to build

The recursive case `bind(x,y) = x == y OR bind((a . y),y)` has a ground initial x and an open recursive x. Trusting the first call alone could let the recursive equality bind y to a pair containing itself. The test inspects the prefix after another plan traversal and requires the guard to remain active. The complementary transit test verifies that a genuinely ground recursive argument retains the index.

### What warrants a second pair of eyes

Check the index-sharing assertion, the edge transfer's treatment of every formal and fresh local, and the bounded loop's return frame. Review the distinction between total pending states and memory. A branch can retain a long substitution or continuation even when only one branch is pending.

### What should be done in the future

Profile persistent substitution lookup before changing its representation. An optimization for recursive output summaries needs a demonstrated consumer in a calling continuation. The current transfer conservatively preserves previously known facts.

### Code review instructions

Reproduce the reference outputs using Racket 8.10 and the pinned CTK-MK-001 collections. Compare `apps/minikanren/test/recursive.json` with the mirrored goal constructors. Run `node --conditions=ctk-source "$ticket/scripts/05-depth.mjs"` for the host-dependent stack probe. The ticket guide and workspace README explain the common API.

### Technical details

The scheduler contains one executor shared by both strategies. Compiler-specific frames, suspended work and scan cursors live in the miniKanren app. SCC discovery, stage caching and monotone dataflow reuse the toolkit. No new public toolkit function or runtime dependency was needed.

## Step 4 — Prepare a standalone pull request

The user asked “open PRs”. I separated the integration changes so the two compilers can be reviewed independently against main.

### Prompt Context

The original implementation request is in Step 1. The publication request is “open PRs”.

### Evidence and commits

The miniKanren branch includes the 50-test minimum, recursive network timing script and measured search costs. The joint benchmark and its raw receipts live in the companion Halide ticket. The combined tree at `ab89e0e` passed checkpoint `r6080` with 1,028 items. The independent branch checkpoint is recorded on the PR.

### Noteworthy decisions or failures

The new main changes are confined to the JavaScript application. I retained the feature commits on their original base and checked the merge against main. No changes to the application implementation were needed.

### Remaining requirements and next action

Open the PR with its branch-specific verification and leave merging to a separate decision.

## Step 5 — Refresh the standalone Gate fixture

The combined checkout already contained the planner update. While separating the PRs I initially kept the generated file only on the Halide branch. Running the complete checkpoint separately exposed a baseline omission that affected the search PR.

### Prompt Context

The publication request is “open PRs”. See Step 1 for the compiler requirements.

### What I did

Inspected checkpoint `r6088` and regenerated `tools/gate/test/fixtures/plans.json` with `npm run -w tools/gate plans:update`.

### Why

The existing workbench application depends on the typed compiler. Its test and typecheck declarations must contain that workspace even when the Halide changes are absent. The other PR already carries the same twelve generated lines.

### What worked

Both hosts passed all 50 search tests in each mode and the x64 typecheck passed. The generator added only the existing workbench dependency in the two relevant records.

### What didn't work

`npm run -s gate -- checkpoint --base origin/main --suites "$(cat /tmp/depth-pr2-suites.txt)"` selected all suites from the plan. The planner reported `the plans differ from fixtures/plans.json in 2 places:`. The unrelated Game Boy suite reported `checks-off/tests/image/image.test.ts: fail: without compressed instructions too: Expected values to be strictly deep-equal:`. Its checks-on run passed. I left that application's code and assertions unchanged for the rerun.

### What I learned

The field change in the other PR had masked the missing baseline dependency by regenerating the entire file.

### What was tricky to build

The planner snapshots include transitive dependencies outside the edited workspace. Both snapshots must be valid separately and merge without introducing any change to the integrated application sources.

### What warrants a second pair of eyes

Verify that each added pattern belongs to the workbench and that the Game Boy test is rerun.

### What should be done in the future

Record the standalone verdict on #123. The integration evidence remains distinct.

### Code review instructions

Compare the generated file to the common base. Inspect `apps/workbench/package.json` for the typed compiler dependency.

### Technical details

The fixture contains 19 cases and 162 families. One workspace name and five input patterns are added twice.
