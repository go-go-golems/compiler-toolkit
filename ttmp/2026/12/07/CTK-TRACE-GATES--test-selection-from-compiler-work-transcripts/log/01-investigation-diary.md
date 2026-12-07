---
Title: Investigation diary
Ticket: CTK-TRACE-GATES
Status: active
Topics:
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-07T14:16:22.668731996-05:00
WhatFor: ""
WhenToUse: ""
---

# Investigation diary

## Step 1. Identify the corpus

All 110 indexed files were present. The installed Claude Code converter supports explicit source lists and includes adjacent subagents by default. I selected explicit paths with automatic expansion disabled.

### Prompt context

> Use go-minitrace to analyze the transcripts in ~/code/wesen/go-go-golems/compiler-toolkit-wt/docs/ttmp/2026/12/06/CTK-016--repository-cleanup-wazero-removed-spec-suites-without-go-tools-uu-one-benchmark-runner/various/transcripts-index.md.
>
> the goal is this:
>
> ---
>
> I do actually want to have a much more "precise" gate runner tool that allows an LLM to really precisely specify what test should be run in response to what, and when, depending on the work it is currently doing. Often, we are building features that only need a subset of the tests to be run to be the most effective, and a larger gate once everything is integrated, but we don't want the LLM to have to remember this and use different complex commands or scripts to get there. The LLM should be able to specify what testing is needed for what programmatically as it does its work, and then mostly run things like "gate test XYZ" as it work on XYZ, and have that potentially also process modified files and other more directly inferrable properties, and draw conclusions on what tests are needed and how many".
>
> Think hard about this, tell me what you think.
>
> ---
>
> For this, we want to create a set of scripts / tools with go-minitrace (jsverbs queries, etc...) to get a rundown of what tests were run, what their results were, if they were useful or not for the tasks at hand, how much time they took overall vs writing code, etc...
>
> Then, use the scripts and such to create a little interactive dashboard to visualize the results (and also be able to query and visualize new trnascripts too).
>
> Create a new docmgr ticket for this, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

I interpreted this as a request to build the measurement tool and recommend changes to the gate.

### What I did and why

Read the index and selector, tested the converter on the full index, and isolated its archives under /tmp. The live transcript sources can grow after the index date.

### What worked and what failed

All paths resolved. `go-minitrace convert claude-code --source-list /tmp/ctk-traces/list --no-subagents --output-dir /tmp/ctk-traces/archive` returned `batch contains conflicting sessions for destination /tmp/ctk-traces/archive/active/2026-12/a4d9c5c9d604d5371.minitrace.json`.

### Review and follow-up

Check the three duplicate agent identities and inspect actual tool evidence before aggregating timing. Parent and child sessions run concurrently, and a successful shell pipeline can mask a failing suite.

## Step 2. Recover test evidence and build a reusable dashboard

The collision came from duplicate destination IDs even though the three pairs had identical bytes. I checked each pair before reducing 110 indexed files to 107 inputs. A second source of duplication appeared after conversion, when different session archives contained the same tool IDs. The analyzer retains one copy in deterministic archive order.

### Prompt context and commits

See Step 1. The ticket checkpoint is 0fdf495. The analyzer, UI sources, query, documentation and classifier tests landed in 96cf4f9.

### What I did and why

- Probed the installed Claude Code converter and normalized SQLite query against the workbench agent. All 187 Bash calls there had duration_ms, while only three had an explicit exit code. Used the output and launch evidence to qualify the shell verdict.
- Saved calls.sql and queried one archive at a time with strict evidence enabled. Per-archive processing bounds SQLite memory for the large main sessions.
- Added SHA-256 deduplication, a conservative shell recognizer and a source edit proxy. Exported derived labels and source locators. Raw transcripts can include sensitive command results.
- Added a React dashboard in TypeScript. pnpm installed its pinned dependencies from the local offline store. esbuild successfully bundled it for an offline HTML page. The file input replaces the dataset for subsequent investigations.

### What worked

The fresh one-file conversion of agent-a9e3cf1931cd464b0.jsonl yielded an importable JSON dataset. The saved query also produced a full-corpus dataset with 1,801 unique classified tool IDs. Four focused Python tests exercised launch detection, pipelines, quoted mentions, dry runs and gate-clock parsing.

### What failed

The first `git add` failed with `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/index.lock': Read-only file system`. Reissued the scoped staging and commit with the sandbox approval. The initial whole-index conversion failure is recorded in Step 1.

### What I learned and what needs review

Duration of a detached launch and remote gate elapsed time answer different questions. Shell selection is intentionally partial and source edit calls exclude composition time. Review the runner patterns and output markers against the target project's shell forms before comparing a new corpus.

## Step 3. Audit usefulness and qualify the result

The first dashboard showed almost no time in gate launches. To investigate, I extracted distinct suite verdict lines and gate summaries from normalized output, including later log reads. The finished snapshot has 229 suite observations and 65 distinct gate summaries. Four reviewed trees have task-specific interpretations in the dashboard.

### Evidence and decisions

Compared the workbench, wasi-libc and optimizer transcripts to their repository diaries. The workbench affected run already covered the final native suite set. The two wasi-libc failures diagnosed separate problems. The optimizer gate's 36 failing verdicts reflected an intentional stop. These observations support distinct iteration and integration requests and reuse of final-tree coverage. See the report for exact examples and caveats.

### What worked and what failed

The first browser probe, `node /tmp/ctk-traces/check-browser.mjs "$PWD"/ttmp/2026/12/07/CTK-TRACE*/dashboard.html`, stopped at Chrome crashpad's `setsockopt: Operation not permitted (1)` and Node's `read ECONNRESET`. With approval, the same headless test and isolated profile passed standalone load, pagination, CTK-026 search and importing the one-transcript JSON.

### Review instructions and follow-up

Open dashboard.html and search CTK-026. Compare the affected gate summary to the workbench diary's Step 4, then inspect the test call with the registry assertion. Reproduce the entire dataset or run a new single transcript using scripts/README.md. The report describes the scope of a future gate change. No compiler code changed.

## Step 4. Apply the requested wall-time definition

The user clarified the time measure. I selected the first definition and regenerated all 107 session budgets from the converted snapshot.

### Prompt context

> code writing time = wall time minus pure testing time, for now. or minus testing time + inferene time that doesn't result in a code change.

### What I changed and why

The preceding snapshot landed in e01a4e9. The archive probe showed a start and fractional duration in session timing, plus timestamps and elapsed milliseconds on individual tool calls. I used these fields to bound each session and sweep all recorded tool intervals. Concurrent foreground tests count once per agent. Other concurrent tool activity removes that interval from pure testing. An agent awaiting an unrecognized background run remains in the residual estimate.

### Evidence and review

The full-snapshot query completed and the six focused tests passed, including parallel tests interrupted by non-test work and mixed shell commands. The offline UI exposes per-task budgets and sums across agents. Review the workbench row for a case with substantial remote gate time and little attributable exclusive foreground testing. No attribution of inference to a later source change was attempted. The scope of the estimate and the updated aggregate are in the analysis.

## Step 5. Recover execution after asynchronous launch

The previous 33-minute estimate was an undercount. I traced the workbench call from its normalized Bash output to its terminal notification and gate record. Bash returned in 1.546 seconds, while the gate recorded 741.814 seconds. The source session also records when Claude received the completion event.

### Prompt context

> ok that seems wrong... testing runs (the pure effect of running the command) are definitely much more

### What changed and why

The preceding time estimate landed in c23bef8. I joined terminal notifications by tool-use ID and matched summary signatures to run JSON from the repository and sibling worktrees. There were 59 available records and 57 matched summaries. I kept elapsed command time while other tools were active and counted concurrent test intervals once across the corpus. Per-task views only use directly attributed calls. The dashboard displays estimates with and without notification timing.

### What worked and what failed

A diagnostic scanning `/tmp/ctk-traces/archive/active/*/*.json` failed with `KeyError: 'turns'` because it also selected non-session artifacts. Repeating with `*.minitrace.json` isolated the session inputs. The corpus rerun yielded 65 distinct summaries, including 57 receipt matches totaling 541.47 run minutes. A separate check of the longest background interval found a 194.5-minute Csmith execution described as about three hours in the fuzz diary.

### Review and validation

Six Python classifier and lifecycle tests passed. The TypeScript interval tests exercised overlapping agents, command and receipt duplication, notification exclusion, and gaps in coverage. A fresh one-transcript conversion and an offline browser test passed, including searching for the workbench and verifying 12.8 testing minutes. Review the receipt matching against tools/gate/report.ts and the notification evidence against the original tool-use IDs. Commands without identifiable endpoints remain an explicit coverage gap.

## Step 6. Identify the cost concentration and evaluate the signal

The user asked where testing time goes and how to tell whether testing improves the code. I joined the 57 receipt IDs in the snapshot to the local gate records, summed jobs[].ms by suite prefix and excluded cache hits. The direct and round-trip real-world suites together accounted for 1,540 of 2,645 job-minutes. This is a measure of scheduled work across parallel jobs, distinct from calendar coverage.

I checked the Csmith diary's Steps 17–19 for outcomes and verified the offset-fold reproducer was exercised on both sides of the fix. The analysis now distinguishes demonstrated defect detection, repeated infrastructure failures, and final integration evidence. It describes a historical replay and prospective comparison that can measure the cost of narrowing selection.
