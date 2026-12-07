---
Title: Test evidence and gate selection
Ticket: CTK-TRACE-GATES
Status: active
Topics:
    - tooling
DocType: analysis
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-07T14:17:34.417317293-05:00
WhatFor: ""
WhenToUse: ""
---

# Give the gate a named question

I would add a named test plan to the existing selector. The agent knows what behavior it is working on. Git can identify which workspaces changed, and the suite registry already knows how to test them. The missing input is the question for this iteration. Asking the agent to remember command lines loses that question before results are collected.

## What the transcripts measure

The index names 110 Claude Code files, including the earlier Game Boy lab. Three copied subagents are byte-identical. The analyzer used all 107 distinct sources, then removed shared tool IDs across resumed sessions. In this snapshot, 855 distinct Bash calls matched testing or measurement commands, and 946 calls edited source-like files. Every classified call had a duration.

| Activity | Calls | Summed tool minutes |
|---|---:|---:|
| Node tests | 349 | 92.8 |
| Workspace tests | 169 | 66.1 |
| Benchmarks | 52 | 36.5 |
| Real-world harness | 36 | 19.2 |
| Corpus | 32 | 14.0 |
| Type checks | 184 | 9.6 |
| Gate launches | 33 | 0.7 |
| Source edit tools | 946 | 22.7 |

Of the 518 Node and workspace test calls, 118 contained failure evidence and 223 contained a zero-failure summary. These are observations in tool output. A call can run multiple commands or display an earlier log. A successful shell call alone establishes little about a test piped through grep. The index includes direct, background, remote, and nested commands. The classifier recognizes common local shell forms and assigns each call one matching family by priority. Quoted commands over SSH, heredocs, wrappers and unrecognized harnesses can be missed. Workspace mentions are search hints.

Using the requested estimate, **code-writing time = session wall time − observed pure testing time**. Across the 107 transcripts this gives **237 h 41 min** from **238 h 14 min** of summed session wall time minus **33 min** of observed testing-only intervals (values rounded independently). Sessions run concurrently, so the unit here is agent-hours. The workbench transcript alone gives 83.9 writing minutes from 84.3 wall minutes minus 0.4 observed testing-only minutes.

The analyzer unions foreground test intervals inside each session and subtracts overlaps with other recorded tools. It accepts test commands combined with directory setup or output filtering. Mixed work, detached jobs, unclassified shell commands, and idle time stay in the writing estimate. This includes time spent waiting on background tests when the wait cannot be identified. The 239 minutes of test-related tool calls above use a broader command classifier and include mixed calls. The 22.7 edit-tool minutes are a separate observation. Inference without a subsequent code change remains in the estimate.

The runner's own summaries recover a different clock. The last 4,000 characters of normalized tool results yielded 65 distinct summary lines (44 full, 16 affected, 5 quick), 42 PASS and 23 FAIL, totaling 541 minutes 40 seconds. Identical summary text counts once across the corpus. These are observed summaries and can come from reading an earlier log. They are neither a complete run registry nor additive to tool minutes. A further 229 host/suite verdict lines can be inspected individually in the [dashboard](../dashboard.html). Its elapsed column is the reporter clock when the line appeared.

## Where a test changed the next decision

| Work | Evidence | Judgment |
|---|---|---|
| CTK-026, register workbench | The selector test emitted an assertion naming test/packages/workbench. The agent edited the fixture and got 32 passes. Search for call toolu_01D5bPVBqZtAgqu92jofgo2o. | Useful during iteration. The small registry test caught the omission. |
| CTK-026, integrate workbench | The root lockfile and compiler hooks broadened affected selection to the same 45 jobs as full. They passed in 12m22s. The coordinator accepted the run as final. | Useful integration coverage. A subsequent full run on that tree would duplicate it. The coordinator's decision actually avoided that repetition. |
| CTK-018, integrate wasi-libc | The first affected run exposed CMake 3.22.1 on uu where 3.26 was required. After the fix, Lua and QuickJS exposed a reference-side setjmp configuration problem. | The first host failure was actionable. Repeating the identical prerequisite failure across the ladder added little. The second run found a different issue that a CMake check alone could never establish. |
| CTK-015, optimizer work | A full run stopped after 33m08s. Three jobs were terminated and 33 had yet to run. The driver reported 36 failing verdicts. | An expensive interrupted experiment. A failure count here measures cancellation, and supplies no evidence of 36 compiler regressions. |

These judgments concern identified decisions. A green run can authorize integration. A red run can expose a broken test host. Historical pass rates alone would mislabel both. The source diaries preserve the decisions and commands. [Workbench Step 4](../../CTK-026--packages-workbench-and-apps-workbench-a-self-contained-compiler-workbench-page-for-ctk-c-ported-from-irwb-compiling-for-real-in-the-browser/log/01-diary-workbench.md)
 [WASI libc gate diagnoses](../../../06/CTK-018--ctk-c-compiles-wasi-libc-musl-a-real-c-library-for-every-target-replacing-ctk-c-s-hand-written-libc/log/01-diary-wasi-libc.md)
 [Stopped optimizer gate](../../../06/CTK-015--a-shared-mid-level-ir-front-ends-lower-to-ssa-one-optimizer-wasm-and-native-code-as-targets/log/06-diary-phase4a-passes.md)

## Smallest change I would build

Support named topics for this repository, existing registered suites and the current native-engine defaults. Store topic definitions alongside the suite registry in TypeScript. A topic names the question, its workspace paths, and the exact suite IDs for iteration. For example, the workbench topic would select test/packages/workbench and test/apps/workbench, adding test/tools/gate when the registry changes. Represent each rule as data the agent can inspect and update in the same change as its feature. A shell alias is simpler, but cannot explain to another agent which change selected each suite.

1. During iteration, `gate test workbench` resolves the named topic against the diff from the task's base. Its dry-run lists each selected suite, host and reason. On a workspace-only edit, run the named suites. If the diff reaches a shared compiler component outside the topic, report that boundary and include its existing quick checks. Do not silently treat the topic as evidence for all dependents.
2. At integration, request the existing affected selection against the task base. For the final PR, resolve full on the final tree. Use the existing suite/tree cache so an affected pass covering the final set can satisfy it. Compare concrete suite, host, engine and tree coverage. Comparing tier names alone would have scheduled the workbench example twice.
3. Use the suite's existing corpus and expected counts. If a developer has a single regression case they need to iterate on, register that case as a named runnable suite with its own expectation. The final suite still exercises the complete corpus. An arbitrary sample count cannot explain why the failing case is present.

Keep the explicit topic as the default while iterating. A file-only predictor would have escalated the workbench lockfile change immediately. Let the agent explicitly request integration when the question becomes whether the pieces work together. Reuse the current runner, scheduling, dry-run and cache. Add topic, phase, base and selection reason to its structured run record so the next transcript analysis can join the requested evidence to the actual verdict. That small addition would improve measurement more than a more elaborate transcript classifier.

### Later

- Register the standalone workbench smoke command as a selectable suite so a topic can request the browser check directly.
- Add prerequisite checks shared by suites when repeated host failures justify factoring them out.
- Evaluate finer-than-tree cache invalidation only after suite input dependencies can be declared and verified.

I left automatic usefulness scoring and a learned test selector out. The measured cases support named rules, and the transcripts do not supply counterfactual outcomes for the tests an agent skipped. The deliverable models the proposed runner interface and leaves its implementation to a separate change.
