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
