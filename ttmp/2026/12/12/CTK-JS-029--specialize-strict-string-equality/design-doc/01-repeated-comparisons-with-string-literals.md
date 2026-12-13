---
Title: Repeated comparisons with string literals
Ticket: CTK-JS-029
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/tjs.ts
      Note: Checked value and identity operations
    - Path: repo://apps/js/src/whole.ts
      Note: Select comparisons and lower their guards
    - Path: repo://apps/js/test/string-equality.test.ts
      Note: Dominance and fallback coverage
    - Path: repo://ttmp/2026/12/12/CTK-JS-029--specialize-strict-string-equality/sources/comparison.json
      Note: Joined native cost evidence
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T13:02:59.238614778-05:00
WhatFor: ""
WhenToUse: ""
---

# Repeated comparisons with string literals

## Goal and domain

Compile JavaScript strict equality with a string literal and a profiled string operand. Use the existing speculative whole-program region. Keep the generic operation for unsupported comparisons, widened versions and failed sites. JavaScript compares strings by code units. Address equality is sufficient only for canonical objects. Image.string interns literal text, including the empty string root. Training records string kinds but cannot establish canonical representation.

## Design

Emit a check of the dynamic tagged operand before a profiled comparison. Exclude tagged small integers before loading a map. Accept the two internalized string maps. On failure resume before the comparison in the existing generic region so JavaScript values compare normally and earlier effects are preserved. In the success path compare the two tagged words. Reuse the checked value only for the same SSA definition when the original check dominates the use. A sibling branch can bypass a check and must establish its own proof.

The previous runtime-only experiment reduced the six-render instruction count by 8.60% but increased work for retryNode. It kept the outer calls and the tests on both operands. A per-site inline test would repeat the same load throughout a switch. The existing dominator analysis allows reuse without hoisting the first check above earlier effects.

## Validation

A focused native fixture will train with string comparisons, check that a single proof reaches multiple literal tests, then run with equal strings constructed at runtime, a different type and a path that bypasses an earlier comparison. Compare the four measured callers against CTK-JS-027 and the two individual PCs against CTK-JS-028. Use the same 200-render benchmark on uu against Node for the decision.

## Implementation and result

The compiler change is 7a4b46f. In apps/js/src/whole.ts:796–816, stringSite requires the existing slowBails policy, strict equality feedback and a string-only operand set. At 893–896 the compiler accepts either literal position. The known literal becomes an internalized image pointer in image.ts:170–188. The empty string comes from rtq/heap.ts:234. The first check for the other operand produces a tagged SSA value. A later use can read that result only if its original block dominates the use. Maps and virtual object analysis treat both operations as free of JavaScript side effects.

The original comparison's live values are captured by bailoutState(null). The mid lowering at whole.ts:1721–1733 first excludes small integers and then loads the map. Matching either internalized representation permits identity. Both misses transfer to the same state. The generic region retains the original comparison. The test in apps/js/test/string-equality.test.ts checks both the dependency and observable results.

### Measurements

The [three-round CSV](../sources/timing/js029-string-equality.csv) and [machine report](../sources/timing/js029-string-equality.md) cover 200 React renders per process. The prior timing is CTK-JS-027 r4699. Both requests ran on uu with Node 22.23.5.

| Median including startup | Before | After r4702 |
|---|---:|---:|
| Native PGO | 1,639.68 ms | 1,425.69 ms |
| Node | 343.81 ms | 354.64 ms |
| Native / Node | 4.77 | 4.02 |

Native elapsed time decreased 13.05%. The new native range was 1,425.20–1,433.48 ms. Node ranged from 342.60 to 359.75 ms. Node's median increased between runs, so the ratio change alone overstates the native gain. The reported native binary grew 57,344 bytes (2.02%). Build time was 33.07 s before and 33.37 s after, one build each outside execution timing. All outputs matched.

The [joined comparison](../sources/comparison.json) uses the six-render program and imported bytecode. Both archives have the same program text and training input. The new capture adds three more selected functions. Their historical direct caller totals are in CTK-JS-027 sources/hotspots.tsv. The before PC records for the switch come from CTK-JS-028. The two whole-process instruction totals use the Callgrind stderr from the original and new CTK captures.

| Direct caller | Static guards | Static identity comparisons | GenericStrictEqual calls before | After |
|---|---:|---:|---:|---:|
| getChildFormatContext | 1 | 14 | 136,668 | 0 |
| pushStartInstance | 3 | 50 | 364,698 | 9,600 |
| renderElement | 0 | 0 | 225,924 | 225,924 |
| pushAttribute | 5 | 76 | 205,212 | 13,200 |

At offsets 10 and 20 the same checked value %21 feeds the two identity tests. Both remaining helper calls are cold. Both sites previously ran 9,942 calls. The trace shows 55 catch_branch operations in renderElement. The existing speculated predicate in whole.ts excludes such functions. This explains the unchanged row. The process total fell from 544,268,878 to 475,004,274 Ir (12.73%). This measurement includes the cost of new checks.

### Reproduction

Use the compiler worktree root and set R to the trace-repl checkout containing 25bde37. Use the same pinned source and profile as CTK-JS-028. If the prior local archive is absent, recreate the CTK-JS-028 archive on dfee823 using its script 01 before applying this change. Run the following with a fresh comparison directory. The query script uses the installed client against the new server.

~~~sh
K=ttmp/2026/12/12/CTK-JS-029--specialize-strict-string-equality
batch bash "$K/scripts/01-capture.sh" "$R"
# In a second shell with K set
bash "$K/scripts/04-query.sh"
# Stop the server with Ctrl-C. Read the two process totals independently.
gzip -dc "$K"/scripts/work/compare/{c,after}/stderr.txt.gz | grep Collected
batch env OUT="$(realpath "$K")/sources/timing" tools/bench-js/uu.sh js029-string-equality --workloads react-ssr --builds node,ours-pgo --rounds 3
~~~

### Scope

No generic runtime change, profile format change or timing of other workloads. This implementation uses existing bailout eligibility. Inputs with repeated noncanonical values may execute the generic region often. A separate evaluation would be needed to justify handling exception edges or a local fallback.
