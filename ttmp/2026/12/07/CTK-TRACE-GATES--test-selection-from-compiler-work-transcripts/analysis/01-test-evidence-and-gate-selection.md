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

**Tests were running for an estimated 14 h 13 min across 85 h 30 min of covered calendar time (16.6%).** Subtracting those intervals leaves **71 h 17 min** under the requested code-writing proxy. Wall time is now the union of transcript spans. The earlier 238 h 14 min figure summed concurrent agents' session spans. Time spent writing while a test runs is assigned to testing by this calendar convention. Idle gaps within a session contribute to the residual.

| Evidence | What the clock shows |
|---|---|
| 57 uniquely matched gate records | 9 h 1 min of summed gate execution, or 7 h 42 min of calendar coverage once overlapping gates count once. Records include setup and scheduling. |
| Gate records plus 174 directly timed foreground test wrappers | 8 h 7 min of calendar coverage. A wrapper can include changing directories, redirecting output or printing status. |
| Including 27 commands with linked terminal background notifications | 14 h 13 min of calendar coverage. Notification delivery can lag process exit. The longest single interval, a Csmith batch at 194.5 minutes, agrees in scale with the fuzz diary's independent estimate of about three hours. |

The previous 33 minutes measured exclusive foreground tool time and missed detached execution as well as test commands with shell bookkeeping. In the workbench session, the Bash launch returned in 1.546 seconds. Run record `workbench-20261207-171337-2148` reports 741.814 seconds from start to finish. The terminal notification arrived 0.150 seconds after the run finished. That one command explains most of the corrected 12.8 testing minutes in the workbench task view.

The analyzer admits a gate record when tier, verdict, tree, job count and rounded elapsed seconds uniquely match the transcript summary. It joins terminal notifications to the issuing shell tool ID. It merges overlapping intervals and clips them to the covered session spans. Reading a gate log does not establish which agent ran it, so the individual task rows use that agent's own call intervals. Globally, the actual run timestamps from matched records supply coverage even when another agent later read the log.

The estimate still misses unplaced work. Among recognized calls, 83 background launches lacked a linked terminal event and 571 other calls lacked a reliably separable command interval. Some are already covered by gate receipts and others include builds, polling or edits. Their entire wrapper times cannot be added to the total. Engine CPU time, elapsed test-command time and agent time blocked on tests answer different questions. The dashboard uses elapsed command time for the subtraction.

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

## Which testing to reduce first

In the 57 matched gate records, sum jobs[].ms once per uncached job. The total is 2,645 job-minutes. Real-world programs consumed 765 minutes on the direct path and 775 on the Wasm round-trip path, together 58% of recorded job time. Workspace test jobs used 313 minutes, corpora 279, benchmarks 199 and spec suites 198. These figures measure work scheduled across concurrent jobs. Gate elapsed time across the same records was 348 minutes for full, 181 for affected and 12 for quick. Only a phase-aware comparison would show how much of that was avoidable.

For a compiler change, retain a small reproducer that fails on the parent revision and passes on the fix. Use the relevant real-world project during iteration when it supplies evidence the reproducer cannot. Run the broader matrix at integration. The SQLite/Lua investigation is an example: Csmith missed the negative-index offset-fold bug, and the rule checker saw the discrepancy but excused it using an invalid precondition. A targeted generator demonstrated the failure before the fix and verified its disappearance afterward. This makes reviewing excluded discrepancies a concrete alternative to increasing seed counts.

To evaluate a proposed topic selector, first replay historical failing trees with the tests and selection inputs available at that point. Record the first distinct defect each proposed plan could expose and the delay until a broader run would find anything missed. Then log the proposed selection alongside existing integration runs. For every broad-only failure, review whether it uncovered a product defect, an infrastructure problem, a cancellation or a repeat. Compare time to first actionable signal, total job-minutes, integration-only discoveries and regressions escaping to main. Record the decision a green run enabled. A pass count alone cannot establish either usefulness or waste.
