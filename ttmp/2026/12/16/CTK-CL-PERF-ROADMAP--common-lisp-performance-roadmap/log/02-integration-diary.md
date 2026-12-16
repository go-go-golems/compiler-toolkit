---
Title: Integration diary
Ticket: CTK-CL-PERF-ROADMAP
Status: active
Topics:
    - frontend
    - backend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Implementation evidence and decisions for CTK-CL-PERF-ROADMAP
LastUpdated: 2026-12-16T10:53:09.582768561-05:00
WhatFor: Record the work and its validation
WhenToUse: Before resuming implementation or interpreting the measurements
---

# Integration diary

## Step 1: Establish a common revision and split the work

The design and evidence commit `9b64a50` contains the [roadmap](../design-doc/01-making-common-lisp-programs-fast-to-build-start-and-run.md) and seven implementation guides. The user then requested implementation and a series of reports. This diary records decisions that affect the integrated branch.

### Prompt Context

**User prompt (verbatim)**

> Then implement, you can use subagents when appropriate. All should commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each milestone / significant work is done:
>  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation**

Coordinate the implementations and document the measured outcomes at each milestone.

**Inferred user intent**

Make each performance claim traceable to correct behavior on a reproducible workload.

### What I did

- Ran `docmgr doctor --ticket <id> --stale-after 30` on all eight ticket ids. Each passed. Each upload returned `OK: uploaded` in `/ai/2026/12/16/Compiler-Toolkit/Common-Lisp/Performance`.
- Started PERF-01 in the main workspace and gave the live call, compiler policy and independent heap census work separate branches `ctk/cl-perf-02`, `ctk/cl-perf-03` and `ctk/cl-perf-05` from the same tree.
- Reviewed the existing vault article on RET6 to preserve the project series and its date layout.

### Why

The historical reference already supplies the matched arithmetic and conformance controls needed to start independent pilots. Collect a clean integrated baseline concurrently and block adoption on the resulting evidence.

### What worked

All linked guides resolved. Git committed the intended 58 paths. Existing unrelated working files were excluded.

### What didn't work

`git diff --cached --check` reported `sources/r10529.state.txt:3: trailing whitespace.` The worker's CPU utilization line ended with a space. Removed that space and reran the check. The JSONL measurement rows were unchanged.

### What I learned

Restoration order is shared by live definition lookup and grouped preparation. PERF-03 can build on the early PERF-02 commits once the registration split is stable.

### What was tricky to build

Each timing configuration replaces the same Gate entry. Dedicated detached worktrees at the common revision allow the configurations to stay isolated without changing their source identities.

### What warrants a second pair of eyes

Review the combined registration and activation order before drawing conclusions from the individual results.

### What should be done in the future

Publish milestone evidence and integrate only after reviewing both behavior and costs.

### Code review instructions

Start with `git show --stat 9b64a50`, [the task list](../tasks.md) and the individual implementation logs.

### Technical details

The original root branch is `ctk/common-lisp-performance-roadmap`. Gate uses the repository's scoped Tailscale client. Tests count native x64 and arm64 by default. The VM is a Lisp deployment within those suites.

## Step 2: Integrate the first six implementations and freeze the qualification candidate

Closed the baseline with `3865b9e`, pushed its full project article to go-go-parc at `9d32224`, and integrated each completed line on the local compiler branch.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Coordinate the implementations and document the measured outcomes at each milestone.

**Inferred user intent**

Make each performance claim traceable to correct behavior on a reproducible workload.

### What I did

- `c35d927` merges PERF-02 and `5d269b6` merges PERF-03. The two lines share helper code.
- `dabd7b1` merges PERF-04 including the joint emitter and updated experiment. `52d522f` merges PERF-05 implementation. `22c5694` merges PERF-06. `f391095` merges registry tooling. `e544e74` records the last heap evidence before the candidate freeze.

### Why

A single build must support on-demand compilation, a multi-owner code image, nested calls and storage changes. A set of separate successful checkouts would not establish that result.

### What worked

Checkpoints `r10663`, `r10677`, `r10805`, `r10757` and `r10798` passed their ticket-specific scopes. The first named comparison pilot matched the two earlier registries on a short chapter and checked a positive recursion control.

### What didn't work

The shared emitter signature conflicted during `git merge --no-edit f3172eb` in PERF-04. An isolated helper experiment initially failed when combined with the stricter window partition. See the exact messages and resolution in PERF-04 Step 3. No unresolved conflict remained when integrating that branch.

### What I learned

The economics of the generation unit depend on how often installed code runs and how long each owner survives. A grouped image with one old closure remains a full image. A restored application can save installation time with native products while still getting a quicker first result from the VM.

### What was tricky to build

The registry is independent of the application and measurement controls. Gate pass counts establish that a requested observation completed. Compare historical and new named dispositions separately.

### What warrants a second pair of eyes

Check the measurements, worker contracts, error records and shared runtime changes. Revisit all proposed defaults with an independent client.

### What should be done in the future

Complete the named matrices, tests across packages, measurements and reports. Retain worktree-specific overlays only while needed.

### Code review instructions

Review `git log --first-parent 9b64a50..e544e74`. The implementation histories live in each ticket's log directory. The final assessment starts in [PERF-07](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/index.md).

### Technical details

Ordinary VM and generated code deployments run in `r10818`. `r10823` uses the bounded stack on the same revision under its own Gate overlay. A scoped Gate client reaches the shared scheduler over the existing private route.
