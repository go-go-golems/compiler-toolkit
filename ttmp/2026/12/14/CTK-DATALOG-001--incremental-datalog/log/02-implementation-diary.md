---
Title: Implementation diary
Ticket: CTK-DATALOG-001
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Progress, measurements and verification for the Datalog workspace."
LastUpdated: 2026-12-14T18:28:58.655321387-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary

## Step 1 — Separate plans from mutable state

I reviewed the design and registered a private workspace at the start of the parallel implementation. The coordinator owns the root lockfile, Gate suite and planner fixtures.

### Prompt Context

**User prompt (verbatim)**

> Ok, do it, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

My part of the request is to build the recursive and incremental Datalog compiler in CTK-DATALOG-001. It is a pressure test of the existing toolkit boundaries.

### What I did

Read `packages/toolkit/docs/api-design.md`, the graph semantics, `tk.std.scc` and the miniKanren table implementation. Added the manifest and strict TypeScript configuration for the application.

### Why

Rules determine plans and update dependencies. A database instance owns changing facts and indexes. Mixing these lifetimes would force a reparse on each edit.

### What worked

`docmgr doc add --ticket CTK-DATALOG-001 --doc-type log --title 'Implementation diary'` created this independent implementation log.

### What didn't work

No implementation tests yet. Initial inspection with `ls apps/datalog` returned `ls: cannot access 'apps/datalog': No such file or directory` before workspace creation.

### What I learned

`tk.std.scc` enumerates disconnected nodes and produces dependencies first when edges point from head to body.

### What was tricky to build

miniKanren's table index probes immutable bags via a substitution. Datalog needs distinct sets, removal and indexed lookup for mutable materializations. The physical store stays local to Datalog.

### What warrants a second pair of eyes

Ensure delta identity stays tied to a logical body occurrence even when the planner reorders joins.

### What should be done in the future

Check binding, compile the variants, implement set maintenance and compare incremental answers against fresh materialization and reachability.

### Code review instructions

Start at `apps/datalog/package.json`. Follow the current ticket guide for the proposed decomposition.

### Technical details

Base `037f749` on `ctk/architecture-pressure-2`. Both test modes use the workspace sources.

## Step 2 — Plan recursive joins by logical occurrence

I implemented source parsing, binding, dependency analysis and physical planning. Commit `9d8df1a` contains the workspace manifest, frontend and plan representation. Execution and tests follow this structural checkpoint.

### Prompt Context

See step 1. **Commit (code)** `9d8df1a` — feat(datalog): bind positive Datalog and plan occurrence-specific delta joins.

### What I did

The scanner accepts signed decimal integers and JSON-quoted strings. The binder interns predicate IDs and per-rule variable slots. `tk.std.scc` determines evaluation order. Each body occurrence has its own physical plan with a pivot and named input views.

### Why

Partition recursion by logical occurrence before reordering. Otherwise a custom strategy could double-count or omit witnesses when it prefers a different indexed lookup.

### What worked

`git diff --cached --check` passed for the app and diary. The coordinator registered the package and its Gate suites.

### What didn't work

A first shell draft failed in the command generator before writing files with `ReferenceError: message is not defined`. I used plain string concatenation for the error message. No test verdict at this checkpoint.

### What I learned

The same plan representation works for external insertions and recursive rounds. The changed predicate selects the phase.

### What was tricky to build

In a repeated variable equality the first column binds and later columns compare. Only variables bound *before* an atom can supply an index key. The planner records both the key and writes.

### What warrants a second pair of eyes

Read `variants` in `src/plan.ts` for the boundary between source order and physical order.

### What should be done in the future

Implement the database owner, differential validation and examples.

### Code review instructions

Start with `parser.ts`, `resolve.ts`, `components.ts` and `plan.ts` in that order. Follow a self-join through the pivot-specific steps.

### Technical details

Values use bigint for program integers, strings for symbols and frozen objects for quoted text. This leaves number slots for variable references in bound code.

## Step 3 — Maintain atomic changes across recursive components

Commit `9e6290b` implements a database per plan consumer. The local Gate run passed the typecheck and both checks modes for the first functional slice.

### Prompt Context

See step 1. **Commit (code)** `9e6290b` — feat(datalog): maintain indexed fixed points through inserts and affected-component rebuilds.

### What I did

Introduced frozen rows and lazily maintained secondary indexes, one executor for all physical variants, a graph declaring policy and schema dependencies and a batch owner for input edits. Added source, planner and execution tests.

### Why

Build only selected indexes. Rebuild a whole affected strongly connected component on input loss to avoid retaining circular proofs. Publish net differences to downstream components only.

### What worked

`npm run -s gate -- test --here --base 037f749 --suites test/apps/datalog,typecheck/apps/datalog` passed on x64 tree `580c4d5274da8340`, five scheduled items. Both modes passed 15 tests. These include all subsets of the nine directed edges among three vertices, including self-loops. Each edge set was checked against BFS, two incremental join orders and a fresh instance for both linear and nonlinear rules.

### What didn't work

No local test failures. The narrowed x64 run excludes arm64. The coordinator will handle shared-host qualification.

### What I learned

The logical partition is independent of physical order. The old view can read the indexed current relation and exclude delta membership. Only the current and delta tables need storage.

### What was tricky to build

An external edge arriving after the prior fixed point must match old paths. The first pass through the component selects a pivot among external occurrences and reads previous internal rows. Subsequent rounds pivot on member occurrences against the new external state.

### What warrants a second pair of eyes

Review the distinction between mutation of the base set, immutable views for a round and activation of consumers after comparing prior and new sets.

### What should be done in the future

Publish the user guide and a runnable demonstration. Include further controls for work, dense data and separation between initial and incremental stages.

### Code review instructions

Read `apps/datalog/src/incremental.ts` at `#materialize`, then `execute.ts` at `evaluate` and `join`. See `test/incremental.test.ts` for the independent reachability oracle.

### Technical details

`report.rows` counts materialized tuples in all predicates after a batch. `report.peakLiveRows` includes old component rows while a deletion rebuild is pending. It excludes index references and shared frontier entries.

## Step 4 — Exercise points-to analysis and measure incremental work

I expanded the matrix of checks to include recursive allocation-site analysis, all six physical permutations of a three-way self join, dense recursion, multiple input deltas and snapshot ownership. The timing study measured both a favorable input and an inconclusive one.

### Prompt Context

See step 1. **Commit (code)** `fb51bcc` — bench(datalog): measure first materialization and updates across plan orders. **Commit (tests and guide)** `d9f2371` — test(datalog): verify points-to recursion, witness partitions and persistent snapshots.

### What I did

Added `test/analysis.test.ts`, the standalone `examples/paths.ts` and the package README. The coordinator linked `gate/86-datalog-timing.ts` and submitted `OUT=ttmp/2026/12/14/CTK-DATALOG-001--incremental-datalog/sources tools/bench/uu.sh ctk-datalog-001-v1`. Read `sources/ctk-datalog-001-v1.jsonl` for the exact work counters and measurements.

### Why

The points-to program contains a dependence cycle through loads and stores. Deleting the source allocation must remove field and alias conclusions even where a cyclic proof remains. A dense relation distinguishes duplicate derivations from repeated processing of one witness.

### What worked

`npm run -s gate -- test --here --base 037f749 --suites test/apps/datalog,typecheck/apps/datalog` passed on x64 tree `414806437f076411` with 20 cases in each checks mode and a passing typecheck. `sources/gate-2.txt` contains the verdict. Timed request r6787 on uu tree `0eb6fba484e11031` passed. The runner checked result cardinality for every phase. Dense insertion used 272 probes with indexed order and 17 with the delta-first score, visiting 289 and 34 candidates respectively. Both added 16 distinct tuples.

### What didn't work

No failed tests or timed jobs. The chain timings have large spreads, including 588% on indexed insertion. They do not establish a speed improvement. The recursive variants exercised here use a local Datalog executor. No native code emitter was involved.

### What I learned

A source-order tie led to scanning existing paths when a single new edge arrived. A user-supplied score can change the order without changing delta semantics. On the chain this reduced insertion probes from 136 to 17 but introduced an index build over existing paths. Preserve both policies and the original default.

### What was tricky to build

Time boundaries exclude plan compilation and result validation. Each program first runs through a warm-up. Rotating three policies through all three positions gives one observation at each position. The four-vertex example yields sixteen subsets, so a vertex per subset scales the chain to sixteen vertices. The dense comparison uses the same vertices with all non-reflexive edges.

### What warrants a second pair of eyes

Do not generalize these small measurements. Timing evidence uses the throughput server version named in `sources/timing.log`. The spread metric is (max minus min) divided by median from `tools/bench/stats.ts`.

### What should be done in the future

Review shared-host qualification with the coordinator. Investigate maintenance of very large components with frequent deletions only when a workload requires it.

### Code review instructions

Run the narrowed command from step 3 on an otherwise unlinked checkout. For timings, link the Datalog ticket gate alone, repeat the command above with a fresh label, then unlink. Check `test/analysis.test.ts` for the six physical orderings and the 80 tuple attempts on the dense four-vertex input.

### Technical details

All entries below are median milliseconds. A batch inserts an edge from vertex 15 to a new vertex 16 and the deletion removes that edge.

| Input | Order | Open | Insert | Delete |
| --- | --- | ---: | ---: | ---: |
| Chain | Source | 0.3224 | 0.1237 | 0.3251 |
| Chain | Indexed | 0.3648 | 0.2690 | 0.4725 |
| Chain | Delta first | 0.4025 | 0.2458 | 0.5426 |
| Dense | Source | 2.1952 | 0.1492 | 2.2258 |
| Dense | Indexed | 2.0062 | 0.1492 | 2.2324 |
| Dense | Delta first | 2.1396 | 0.1103 | 2.1970 |

Dense initial materialization attempted 4,080 heads and inserted 256 rows with 496 total live rows. After insertion it retained 513 rows. Deletion's peak was 768 while the old component remained available for the difference. The chain attempted and inserted 120 initial path rows and restored its original 135 total rows after deletion.

### Delivery note

`git diff --cached --check -- ttmp/2026/12/14/CTK-DATALOG-001--incremental-datalog` identified `ctk-datalog-001-v1.state.txt:3: trailing whitespace.` I removed the trailing space at the end of the generated CPU utilization line. The measurements are unchanged. The ticket and workspace README relative links passed a local path check. `docmgr doctor --ticket CTK-DATALOG-001 --stale-after 30` reported all checks passed.
