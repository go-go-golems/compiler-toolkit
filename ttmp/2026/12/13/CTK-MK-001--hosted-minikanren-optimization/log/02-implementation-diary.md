---
Title: Implementation diary
Ticket: CTK-MK-001
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/minikanren/src/compile.ts
      Note: Static expansion and continuation threading
    - Path: repo://apps/minikanren/src/execute.ts
      Note: Runtime proof checking and ordered branching
    - Path: repo://apps/minikanren/src/ground.ts
      Note: Possibly open dataflow and proof labeling
    - Path: repo://apps/minikanren/src/unify.ts
      Note: Finite-tree unification and work counters
    - Path: repo://apps/minikanren/test/queries.test.ts
      Note: Independent comparisons and operational regressions
    - Path: repo://ttmp/2026/12/13/CTK-MK-001--hosted-minikanren-optimization/scripts/03-fixtures.rkt
      Note: Pinned independent queries
    - Path: repo://ttmp/2026/12/13/CTK-MK-001--hosted-minikanren-optimization/sources/work.csv
      Note: Ground and open work study
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T21:01:59.526735243-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary

## Step 1 — Isolate the reference compiler

I started from the shared design revision in a private worktree. The first dependency to establish was an independent generator of expected answers for finite relational programs.

### Prompt Context

**User request (verbatim)**

```text
then implement all 6 (in parallel i guess? in worktrees or so?), telling them to ccommit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill) and when finished,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
 Commit and push the bsidian vault when done (go-go-parc vault).
```

**Assistant interpretation** Implement the miniKanren child of the five reproductions. My parent agent integrates the six workstreams and writes the vault report.

**Inferred user intent** Assess how far the existing toolkit can support compiled logic programs and identify where specialized runtime semantics are needed.

### What I did

- `git worktree add -b ctk-repro/minikanren /tmp/ctk-repro-minikanren 532e962` created the isolated worktree.
- `docmgr doc add --ticket CTK-MK-001 --doc-type log --title 'Implementation diary'` created this file.
- Read the ticket design and `packages/toolkit/src/std/{lattice,dataflow}.ts`. Read the public graph and query examples and surveyed the existing test runner contract.
- `git ls-remote https://github.com/michaelballantyne/hosted-minikanren.git HEAD` returned `867755c61acd064a07dfcfd0849b01a70f315bed`. The checkout at that hash supplies the oracle. I pinned the transitive nonstandard Racket libraries using `raco pkg catalog-show syntax-spec-v2 threading-lib` and `raco pkg catalog-show version-case syntax-classes-lib`.

### Why

The original Racket compiler supplies an independent answer corpus. Storing expected observations lets Gate execute the cases offline on both architectures.

### What worked

Racket v8.10 accepts `-S` for temporary collection folders. Git resolved the pinned revisions. The ticket's earlier diamond probe tests the exact join behavior of interest.

### What didn't work

`racket -S /tmp/ctk-mk-racket -e '(require hosted-minikanren) (displayln (run* (q) (== q 42)))'` reported `collection not found` for `syntax-spec-v2/private/ee-lib/define`. I added the dependencies in `scripts/02-reference.sh`. Its first `sh "$T/scripts/02-reference.sh" /tmp/ctk-mk-racket` reported `collection not found` for `version-case`. Its package directory is itself a named collection, so I linked it to the collection name.

### What I learned

The toolkit already provides union on sets. Tracking possibly open variables at a join is the complement of intersecting definite groundness. This lets the optimizer share the existing lattice.

### What was tricky to build

Upstream packages mix single-collection and multiple-collection layouts. The oracle must make both visible without modifying the user's Racket installation.

### What warrants a second pair of eyes

Reference answers must distinguish unbound variables, repeated alias identities, symbols, exact integers and dotted pairs.

### What should be done in the future

Generate the answer corpus and add the shared executor before specializing checks.

### Code review instructions

Read the pinned package revisions in `scripts/02-reference.sh` and confirm the oracle does not depend on the CTK compiler.

### Technical details

All subsequent commands use `T=ttmp/2026/12/13/CTK-MK-001--hosted-minikanren-optimization` from this worktree root.

## Step 2 — Pin the corpus and the finite-tree runtime

The Racket smoke query returned `(42)` with the isolated dependencies. I generated 14 observations covering successful and failing unifications, repeated solutions, alias identities, shadowed binders and constructor mismatch. The CTK runtime now represents logic terms with typed variable IDs, exact BigInts, symbols, pairs and nil.

### Prompt Context

See Step 1. This milestone makes the independent comparison reproducible.

### What I did

- Ran `sh "$T/scripts/02-reference.sh" /tmp/ctk-mk-racket` on the final `03-fixtures.rkt`. It generated `apps/minikanren/test/answers.json` with an exit status of zero.
- Used `npm install --offline --ignore-scripts --no-audit --no-fund` to resolve only existing dependencies. The new app's manifest and workspace link added 19 lines to the lockfile.
- Implemented immutable substitution chains, dereferencing, finite-tree occurs checks and answer reification.

### Why

Use the same unification routine for every plan. A proof can disable a single expensive traversal. Instrument the operation separately from the binding attempt so fewer failures cannot be mistaken for a lower cost.

### What worked

The upstream relation with two fresh choices produced all four pair combinations. Duplicate answers survived in `duplicate`. The direct, indirect and branch-dependent cycles all yielded no solution.

### What didn't work

The fixture generator succeeded after the collection correction in Step 1. Gate execution of the TypeScript runtime awaits the compiler and test suite.

### What I learned

The upstream relation's interleaving yields a different sequence from a left-to-right stack. Compare multisets against Racket and compare complete ordered answers between the two CTK policies.

### What was tricky to build

Each dereference must restart at the original substitution head. An old variable alias may gain a binding in a newer branch extension. After unifying a pair's heads the tail must see that extension.

### What warrants a second pair of eyes

The Racket notation printer assumes a restricted fixture alphabet. Public reified terms retain the precise tag and variable ID.

### What should be done in the future

Build the instruction graph, specialize it and test the checked and specialized execution paths.

### Code review instructions

Compare `scripts/03-fixtures.rkt` and `test/answers.json` first, followed by `src/unify.ts`.

### Technical details

An empty substitution is `null`. A failed unification returns `undefined`. Reification assigns display IDs starting at zero per answer tuple.

## Step 3 — Compile ordered goals and specialize proven checks

The runtime and pinned fixtures landed in `a408586`. I added a compiler and a single executor for both plan variants. An intentional removal of one proof direction failed two tests per mode. Restoring the proof made both modes and the typecheck pass through local Gate.

### Prompt Context

See Step 1. Compare a checked and an optimized compilation in one workspace while sharing the language semantics.

### What I did

- `src/compile.ts` uses a toolkit stage graph. Resolving the query allocates integer variable IDs. Lowering expands calls in a fresh parameter scope and gives each arm the same next instruction.
- `src/ground.ts` constructs a generic graph view, solves with `tk.std.dataflow` and `tk.lattice.sets`, and annotates successful proofs with the operand that is known ground on entry.
- `src/execute.ts` uses an explicit branch stack. In checks-on mode, it reifies the claimed operand to validate the proof in each dynamic substitution before omitting an occurs check.
- Added one test file and registered both x64 and arm64 in `.gate.d/10-suites-packages.ts`. `docmgr task check --ticket CTK-MK-001 --id 5,6,7` recorded the implemented phases.

### Why

Conjunction threads control through the rest of the goals. A choice targets multiple arms sharing a continuation. The continuation is already a join, so it needs no separate runtime instruction. A relation is nonrecursive in this study. All edges go to earlier emitted instructions, making reverse postorder topological. One visit per reachable node is enough for the solver.

### What worked

`npm run -s example -w apps/minikanren` observed four binding attempts in both policies. On the red query, checks fell from four to zero, visits from eight to zero, and inspected bindings from eleven to nine. The mixed branch retained one check, visited two term nodes and returned no solution. These counters exclude proof validation.

### What didn't work

Both `npm run -s gate -- plan test --base 532e962` and `npm run -s gate -- plan checkpoint --base 532e962` first reported `error: unable to create temporary file: Read-only file system` followed by `error: .gate.d/10-suites-packages.ts: failed to insert into database`. The worktree uses the main repository's Git object database. Rerunning with the approved permissions showed 31 test demands and 61 checkpoint demands because of the workspace list change.

`sh "$T/scripts/04-planted-fault.sh"` temporarily removed the right-side proof. Gate reported `checks-off 21 (2 failed), checks-on 21 (2 failed)` and `fail: a join requires a ground operand on every arm: Expected values to be strictly equal:`. The script restored the file on exit. `npm run -s gate -- test --here --base 532e962 --suites test/apps/minikanren,typecheck/apps/minikanren` then passed three items on x64 in five seconds, including 23 checks in each mode.

### What I learned

An empty dataflow set describes all variables being grounded. At the actual entry, all allocated variables might be open. The distinction between an unreachable suffix and a reachable empty fact requires checking reachability before emitting a proof.

### What was tricky to build

The Racket choice order for the nested relation differs from depth-first order. Sorting only the independently reified reference comparison preserves multiplicity while allowing that schedule difference. CTK-to-CTK equality uses the original tuple sequence without sorting.

### What warrants a second pair of eyes

Review the use of incoming facts in `specialize` and the absence of a transfer edge out of `reject`. Adding recursive relations would invalidate both the instruction order bound and the current static expansion of fresh variables.

### What should be done in the future

Collect the remote and checkpoint results and update the parent coverage matrix. The coordinator owns the combined plans snapshot to avoid multiple conflicting generated files.

### Code review instructions

Read `test/queries.test.ts` and its Racket counterpart together. The experiment tests 14 independent cases and nine focused behavior and inventory checks.

### Technical details

`npm run -s gate -- test --base 532e962 --suites test/apps/minikanren,typecheck/apps/minikanren` submitted r5588 on tree `e24d338dd5189efd`. This branch runs the directly affected suites. The parent integration handles the combined workspace list.

## Step 4 — Measure a case where analysis cannot help

The compiler and the suite landed in `e57118d`. I measured binding a single variable to a list whose final tail was either nil or an open variable. The latter defeats the groundness proof without changing the number of list cells.

### Prompt Context

See Step 1. The implementation report needs both a useful result and the boundary of the technique.

### What I did

- Ran `node --conditions=ctk-source "$T"/scripts/05-measure.mjs | tee "$T"/sources/work.csv` and `npm run -s example -w apps/minikanren > "$T"/sources/example.txt`.
- Recorded reference, source and result paths using `docmgr doc relate`. Updated the task list, index and changelog. Verified links in the app README and index. `docmgr doctor --ticket CTK-MK-001` passed.

### Why

Zero elements isolates checking the final tail. The first element adds one pair constructor and one head. A second element exercises the inductive step. The three-element case reproduces the focused test's seven inspected nodes. Each row records deterministic work on a single execution of one plan.

### What worked

For lengths 0 through 3, the checked policy visited 1, 3, 5 and 7 nodes, respectively. Ground inputs allowed specialization to avoid every such visit. Each specialized plan visited two instructions during dataflow analysis.

### What didn't work

Every open tail retained the entire traversal. The specialized compiler did extra analysis without reducing dynamic work for these inputs. That result concerns structural counts. No timing benefit is implied.

### What I learned

The missing information concerns aliases. A variable distinct from the subject of the binding might still denote that subject. Groundness solves one tractable subset of cases.

### What was tricky to build

Proof validation performs an extra read of the operand. Giving it a separate work object avoids charging that diagnostic to the semantic unification counters.

### What warrants a second pair of eyes

The predicate used by the guard is universal over a term's free variables. A single open tail must invalidate the proof.

### What should be done in the future

Wait for the targeted remote run and let the parent handle the combined checkpoint, generated plans and upload receipt task.

### Code review instructions

Compare `sources/work.csv` with `scripts/05-measure.mjs`. Run the example and inspect the preserved check after a mixed join.

### Technical details

`npm run -s gate -- explain r5588` at 2.9 minutes reported that both x64 jobs were waiting for memory and the arm64 job needed two cores on bling. At 4:03 all three jobs remained queued. The previously recorded five-second Gate result is the local run only.

## Step 5 — Confirm both executor results

The work study and API guide landed in `670cd82`. The shared service completed r5588 after 6:09. Both architectures passed every case. The queue dominated wall time, which is why the elapsed request time would be misleading as an estimate of compiler cost.

### Prompt Context

See Step 1. This is the validation handoff for the parent integration.

### Evidence and commits

- `npm run -s gate -- test --base 532e962 --suites test/apps/minikanren,typecheck/apps/minikanren` passed all five items on tree `e24d338dd5189efd`. Both x64 and arm64 reported 23 passing checks per mode. The x64 typecheck passed. The captured verdict is `sources/gate-r5588.txt`.
- `npm run -s gate -- db "$(cat "$T"/scripts/06-jobs.sql)"` produced `sources/gate-jobs.txt`. The one test file ran in both modes in the same suite job per host. Job j5589 on uu waited 364,630 ms and ran 4,371 ms. Job j5590 on bling waited 313,250 ms and ran 5,707 ms. Typecheck j5591 waited 249,140 ms and ran 5,388 ms.
- `git diff 532e962...HEAD --check` passed before attaching the receipt.

### Noteworthy decisions or failures

The submitted tree differs from the documentation checkpoint because the latter includes the README and ticket updates. The compiler, tests, fixture and Gate suite were unchanged. The targeted run covered this workspace. It does not qualify the combined workspace list.

### Remaining requirements and next action

The parent integration will regenerate the plan snapshot, validate the combined worktree and retain its own upload receipt. The implementation tasks in this ticket are checked.

## Step 6 — Design a multiweek staffing problem

The earlier branch ended at `3dfb0b1`. The follow-up asked for a useful workload. I chose to enumerate on-call assignments constrained by eligibility, individual days off and rest between shifts. Repeated lookups should retain one physical relation, rather than expanding every row into a separate chain of instructions at each site.

### Prompt Context

**User request (verbatim)**

> don't skimp on proper implementations either, btw, we don't want to just do toy studies.

**Assistant interpretation** Strengthen this branch with a realistic workload, compiler support and independent results.

**Inferred user intent** Determine whether the toolkit can support an actual change of physical access plan under constraints.

### What I did

- Probed candidate schedules with six staff members, four qualifications and one duty per day. Vary the horizon by calendar week to expose changes in the branching factor.
- Node and Python both produced SHA-256 `c6836f7ad1c4da8a997c009a4b4b120c237b1993693239e194d6307d9d0b8c3a` for `roster`. The Racket compiler exports `=/=`, which can state the rest condition independently of the CTK table.
- Added two docmgr tasks.

### Why

The shift queries select an engineer by service, verify availability and exclude both previous assignees. Many sites share these data, but their bound columns differ. A single table per relation and one index per binding pattern are enough.

### What worked

A preliminary enumeration found 136 schedules for the first week and 12,864 for the first two. A more constrained third week keeps the answer set tractable.

### What didn't work

The first calendar yielded 487,968 three-week schedules, which would make collecting independent complete outputs expensive during iteration. A planned third-week staff shortage adds a genuine bottleneck and reduces the number of retained schedules.

### What I learned

Counting feasible prefixes every day makes a mid-horizon capacity bottleneck visible even as the final number of answers grows.

### What was tricky to build

The Racket search can interleave equivalent branches in a different order. Canonical sorted rows retain multiplicity and permit a compact digest of a large answer set.

### What warrants a second pair of eyes

An index must preserve duplicate fact order and test all repeated variable constraints even when a matching key is found.

### What should be done in the future

Implement the access plans, comparison workloads and cost measurements. The parent integration owns updated minimum test counts.

### Code review instructions

Compare the independent predicates over the calendar with the declarative query and the compiled access paths.

### Technical details

The generated reference uses the pinned collections from Step 1. Plan data stays in the app folder, while regeneration scripts and measured evidence stay in the ticket.

## Step 7 — Compile fact calls to shared indexes

I added named relations backed by ordered ground tuples. One scan instruction now handles an entire relation at a call site. The checked plan scans rows, while the specialized plan uses the dataflow result to index all definitely bound columns.

### Prompt Context

See Step 6. The requirement for a practical workload motivates a compiled representation for data shared by multiple relation calls.

### What I did

- Reused the existing `call` constructor, resolver, unifier and dataflow solver. Table calls lower to a new instruction with the original table reference.
- Implemented component-wise maps in `src/tables.ts`. A plan caches each index under the table object and its ordered column positions.
- Added four checks covering mixed groundness, row multiplicity, repeated variables, nil, empty tables, indexed type identity, key reuse and equality against a full scan.

### Why

An indexed lookup can skip rows only when all keys are grounded. Successful matches constrain all argument variables, so their successors can often use more selective indexes. An unbound key keeps the same table on a less selective path.

### What worked

`npm run -s gate -- test --here --base 532e962 --suites test/apps/minikanren,typecheck/apps/minikanren` passed five items in three seconds on tree `e0d0f136de61f163`. Both x64 modes reported 27 passes and the typecheck passed.

### What didn't work

No checks failed. A completely open lookup offers no key and still scans the full table.

### What I learned

Posting lists retain row references in insertion order, so the executor can preserve duplicate answers even when two rows have equal keys.

### What was tricky to build

A key path alone cannot prove a repeated variable is consistent between unbound arguments. Each candidate row still has to unify with the complete argument vector before the continuation runs.

### What warrants a second pair of eyes

Review `src/ground.ts` and the test that checks object identity across repeated probes. The table contract requires immutable, same-arity, atomic rows.

### What should be done in the future

Exercise the new instruction on the complete scheduling problem.

### Code review instructions

Start at `test/tables.test.ts`, then inspect the table call case and shared `probe` helper.

### Technical details

Map keys retain the original JavaScript type. The integer 1, the symbol spelled 1 and nil are distinct keys, with no serialization ambiguity.

## Step 8 — Verify all rosters for one, two and three weeks

The index compiler landed in `a10fcde`. I compared the CTK plans with two independent generation procedures for the complete on-call calendar, including a third week with limited available staff. The checks compare full answer sets and multiplicity, including an empty-answer outage scenario tested directly on both CTK policies.

### Prompt Context

See Step 6 for the requested implementation depth.

### What I did

- Ran `python3 "$T/scripts/07-roster-reference.py" /tmp/ctk-mk-racket`. The generator built one Racket module with per-day candidate facts and native disequality constraints. It compared the sorted output of that module against direct Python enumeration over the leave calendar.
- Ran `node --conditions=ctk-source apps/minikanren/examples/schedule.ts`, capturing the counts in `sources/roster.csv`.
- Ran `npm run -s gate -- test --here --base 532e962 --suites test/apps/minikanren,typecheck/apps/minikanren` on the final source and tests.

### Why

One, two and three weeks align with the service rotation. The fixture covers every feasible assignment under these constraints. The Racket program checks rest by disequality, independent of CTK's table of ordered distinct pairs. Python checks membership directly in the recent prefix.

### What worked

Racket and Python agreed on 136, 12,864 and 23,808 complete schedules. Gate compared each SHA-256 digest against CTK's sorted rows and required exact ordered tuple equality across CTK plans. The local x64 request on tree `e400b143b96e78d7` passed all seven items in eight seconds, comprising 31 tests per mode across three files plus typechecking. See `sources/roster-gate.txt`.

### What didn't work

Indexing cannot remove the combinatorial enumeration of solutions. At 21 days both plans attempted 199,809 bindings. The specialized plan examined 528,979 candidate rows after 505,172 probes. It inspected 10,554,997 substitution records. Open scans still read all rows when no bound key is available. These structural counts do not establish elapsed speed.

### What I learned

The qualification call selects by service, making the worker ground before availability and rest. Compiling the corresponding key patterns once for each table gave three indexes for 81 scan sites. The final instruction accepts a complete roster.

### What was tricky to build

The in-memory index uses a separate map per component. This distinguishes symbols and integers even when their printed forms coincide. The fixture digest uses only ASCII staff names without spaces, one space between assignees and a final newline on every row. Sorting preserves duplicate schedules.

### What warrants a second pair of eyes

The demonstration assumes all available staff may be assigned for their certified skills and that no duties precede day one. The final day has no future obligations. Extending the same code to rolling windows would require an initial rest history.

### What should be done in the future

The integration branch will update the suite minimum and run the combined checkpoint. The earlier remote verdict r5588 covered the first 23 checks only.

### Code review instructions

Read `examples/roster.ts` with `test/roster.test.ts` and compare the generated Racket logic with `scripts/07-roster-reference.py`. Review `sources/roster.csv` for counts by horizon and policy.

### Technical details

The two- and three-week plans have 54 and 82 instructions. Full scans examined 6,250,875 and 27,942,936 candidate rows respectively. The indexed versions examined 158,131 and 528,979 rows.

## Step 9 — Handoff for integration

`e9771a7` contains the roster builder, complete corpus comparison and measured candidate counts. The app guide now explains indexing and supplies the regeneration commands. I checked the README and ticket index links and verified `docmgr doctor --ticket CTK-MK-001`.

### Prompt Context

See Step 6. This milestone records the implementation and results for the parent report.

### Evidence and commits

- `a10fcde` added indexed physical relation calls. `e9771a7` added the scheduling workload.
- The local Gate receipt and benchmark counters are under `sources/roster-gate.txt` and `sources/roster.csv`.

### Noteworthy decisions or failures

The row reduction factor concerns candidate work only. It should not be reported as a throughput measurement. The declared relation domain is a finite ordered bag of atomic tuples.

### Remaining requirements and next action

The parent integration owns the 31-per-mode minimum, combined Gate evidence and vault report.
