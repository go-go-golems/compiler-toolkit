---
Title: Close the Gate failures and review the compiler core
Ticket: CTK-ARCH-005
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Close the Gate failures and review the compiler core."
LastUpdated: 2026-12-14T18:03:50.527745884-05:00
WhatFor: "Guide implementation, experiments and code review."
WhenToUse: "Before changing the compiler or its verification workflow."
---

# Close the Gate failures and review the compiler core

## What we need to establish

The baseline is merge `a2ec1af`. The full request r6702 ran on `570a7a6` before the documentation commits. Preserve that distinction when filing regressions. The review covers the merged TypeScript compiler workspaces and their native x64 and arm64 qualification paths. The unit of evidence is a specific run, suite, architecture, checks mode and item. A successful isolated suite does not certify a combined run.

There are two independent questions. Did each required program execute and produce the reference behavior? Did the scheduler account for all the evidence that execution produced? A failure of either blocks qualification. Investigate them independently before changing compiler code.

## Read a verdict from the bottom up

A suite declares a runner and expectations. An item names a unit the scheduler can assign, interrupt or reuse. A test file can contain many cases. The pass minimum applies to their reported counts. These are different units of measurement.

```text
.gate.d/10-suites-packages.ts    .gate.d/37-suites-js-gc.ts
           |                                |
           +---------- planner -------------+
                          |
                demand per architecture
                          |
           listed items -> batches -> jobs
                          |
             records grouped by mode
                          |
           sumItems -> judge -> verdict
```

Start with `tools/gate/node-tests.ts` for the runner and `tools/gate/records.ts` for record aggregation. Read `tools/gate/src/evidence.ts` alongside `tools/gate/src/verdict.ts`. The latter selects submitted expectations and accounts for missing results. The actual minimum check lives in `tools/gate/verdict.ts`. Using the current configuration to reconstruct an old failure could change the question.

### Evidence at hand

- r6702 listed 85,427 required items. The ledger contained 78,879 passes, 6,547 allowed known failures and one failed item. This adds up exactly. It says nothing about the per-mode minima.
- Both JavaScript checks-on totals were 458 against a minimum of 493. The isolated r6620 recorded 665 on uu and 663 on bling. The shortfall against the threshold is 35 on each host. The difference from the isolated run is 207 and 205 respectively. Those differences are counts of cases. They do not identify missing files.
- r6700 had 951 passing items yet failed both aggregate checks. This is a useful control because it reproduces the discrepancy without a failed GC stress item.
- r6702 job j6757 on uu reported a timeout in the native `strfast.js` stress case. The corresponding arm64 suite passed. The x64 run stopped before the comparison of standard output. Correctness of that run is unresolved.

The ticket's `scripts/probe.mjs` reproduces the arithmetic from the reported totals. Use the original request records for causal diagnosis.

## Investigation A — reconstruct a single demand

Use these read-only commands from the repository root on a machine with Gate access. Save the outputs under this ticket's `sources/`. If the server has expired a record, state which evidence is unavailable and use a fresh paired reproduction.

```sh
npm run -s gate -- log r6702 --job j6757 --tail 500
npm run -s gate -- log r6702 test/apps/js@x64
npm run -s gate -- log r6702 test/apps/js@arm64
npm run -s gate -- wait r6620
npm run -s gate -- wait r6700
```

Create a table with the submitted item identity, test file, mode, architecture, attempts, selected terminal evidence, source job, skip count and number passed. Include reused items. Compare the runner's own summary with the records consumed by the verdict. The pseudocode describes an audit in the ticket. It must not become another production verdict implementation.

```text
for demand in submitted requests:
    group attempts by listed item identity
    for item in demand.manifest:
        find evidence chosen by scheduler
        record missing or conflicting outcomes
        compare chosen counts with runner output
    compare sums per mode with published verdict
compare isolated and combined rows by file and mode
```

A missing manifest row points first to discovery. A present row with a zero count after interruption points to collection or reuse. Equal records with unequal totals point to aggregation. Check that the input fingerprints match before blaming reuse. Interrupted batches in earlier logs motivate a hypothesis. They do not prove it.

The simplest response would be to lower the minimum or accept the isolated rerun. Either would conceal a missing file. Keep the minimum. Construct a small scheduler fixture with a multi-case file, a completed batch, a partially interrupted batch and a resumed item. Use `tools/gate/test/verdict.test.ts` for the assertion that a complete ledger with too few cases still fails. Locate the first inconsistent boundary before choosing where to patch.

## Investigation B — reproduce the timeout

`apps/js/test/stress/gc-native-3.test.ts` invokes `gcTests('native', 3)`. In `apps/js/test/stress/gc-helpers.ts` the runtime collects at each allocation and verifies the heap. The native call supplies a 1,200,000 ms deadline. The recorded assertion at line 53 saw `native: stopped by SIGTERM (the time limit)` where it expected empty standard error. The measured case duration includes setup outside the child deadline.

1. Compare merge parent `6e5cf36` with the merged source on uu. Keep the stress program, host, compiler options and input identical. Compare the actual test definitions first. Record the compilation and execution sections separately.
2. Request the affected tests through Gate. Preview `npm run gate -- plan checkpoint --base 6e5cf36` and use the reached suites `test/apps/js` and `stress/js-gc`. A checkout at the base itself needs an explicit changed-path selection or a ticket suite to demand the same work.
3. If a narrow reproducer is needed, link a ticket suite using the existing runner and the same stress file. Confirm the file actually ran. Record exit signal, stdout comparison, completed collections and verifier work where available. Obtain comparative timings through `tools/bench/uu.sh` on reserved CPUs.
4. Distinguish forward progress with unusually high verification cost from a repeated state without progress. Examine allocations, live roots, collections and the last completed program operation. A longer diagnostic observation is useful only if it can distinguish the hypotheses. Preserve the original gate while investigating.

If both revisions time out, investigate host conditions and test construction. If only the merged revision does, bisect the affected pass or runtime changes using the same stress input. A successful unstressed execution establishes a control, not the stressed result.

## Architecture review after qualification

Start with an edit and name the owner of each value. A graph caches results. A pass may mutate a module. A runtime owns memory that must not escape into a cached definition. These three lifetimes explain most of the useful boundaries.

```text
definition -> stage graph -> cached program
                 |                |
            description       owned clone
                                  |
                           pass plan -> target
                                  |
                            fresh instance
```

### Walk three concrete clients

- In `apps/halide/src/browser.ts` change only the schedule. The existing study rebuilt plan and direct filter while preserving domain inference. In `assembly.ts` inspect the clone before native preparation. Request x64 then arm64 and reverse the order. Compare behavior against a fresh graph.
- In `apps/minikanren/src/compile.ts` request checked and specialized plans, then change only the answer limit at execution. The previous experiment needed zero new compilation. Review `execute.ts` for ownership of pending work and substitutions.
- In `apps/evm/src/index.ts` edit the fold in a derived pipeline. The original word IR must remain reusable. Inspect `stack.ts` for target constraints. Forcing these operations into Mid would require word and stack semantics with no demonstrated second client.

Read `packages/toolkit/src/stages.ts`, `collection.ts`, `plan.ts` and `replay.ts` in that order. A stage describes a dependency. A step identifies one occurrence of a pass. A replay checkpoint can reuse a valid prefix. A graph cache alone cannot explain partial reuse inside one pipeline.

```js
const edit = standard.derive('omit early fold')
edit.steps().get('early').disable()
graph.set('plan', edit)
const outputs = graph.stages().describe()
const value = graph.get('result')
```

This sketch assumes a client declaring those names. Inspect the graph before requesting the output. Read `runs` before and after. Verify a cold request, a repeat, a single edit and an equivalent fresh compilation. For a mutable side table, change a payload on one branch and check the sibling explicitly. A cloned key does not imply an independently cloned host object.

### Decide what to change

For each candidate, record the concrete callers, repeated behavior, semantic invariant, narrowest owner, proposed deletion and regression test. Prefer a client-local function for one scheduler. Move behavior into the toolkit when two clients need the same invariant. For example, step identity already serves Typed and Mid. The legality of Mid's linker-dependent cleanup belongs to Mid.

The first review target is divergence between `packages/toolkit/docs/api-design.md` and actual use. Search for obsolete selectors and string dispatch inside compilers. Compare the current manual with the older CTK-ARCH-003 report, which still illustrates `stageNamed`. Preserve historical evidence and direct new readers to `g.stages().get(name)`. Next inspect the Typed experiment in CTK-ARCH-004. With both folds, only one of 50 projects changed at the later fold. Without the first fold the later one changed 17. An automatic removal rule based only on baseline counts would be unsound as a profitability heuristic.

## Implementation and acceptance

Deliver separate commits for an evidence-backed Gate fix, any confirmed runtime fix, and architecture decisions. For each patch include its failing reproducer, passing rerun and changed behavior. Review the event plan with local links removed. Require both mode minima, completed stress comparisons on both native hosts and a coordinator verdict on the final source. Retain allowed failures separately. Update CTK-ARCH-004 qualification with the precise evidence.

For CTK-HM-001 ask who owns fresh type variables. For CTK-DATALOG-001 ask who owns evolving facts. For CTK-MATCH-001 ask which analysis and code-generation operations truly share a matrix transformation. Revisit the review after these answers exist.

## Later

- Automated pipeline selection needs workload objectives and held-out measurements.
- Asynchronous graph execution needs cancellation semantics and a real consumer.
- A general runtime object model requires an interoperability requirement.
