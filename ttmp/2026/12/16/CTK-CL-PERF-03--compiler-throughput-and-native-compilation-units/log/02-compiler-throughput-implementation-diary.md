---
Title: Compiler throughput implementation diary
Ticket: CTK-CL-PERF-03
Status: active
Topics:
    - frontend
    - backend
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-16T11:03:14.21282933-05:00
WhatFor: ""
WhenToUse: ""
---

# Compiler throughput implementation diary


## Step 1: Define the installation boundary

I traced the implementation between `Session`, `Machine`, Mid and Run. The historical experiments already cover six entry policies. The missing comparison is between separate and grouped compilation of the same selected programs, with retained code measured during an edit.

### Prompt Context

**User prompt (verbatim)**

> Then implement, you can use subagents when appropriate. All should commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each milestone / significant work is done:
>  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation**

Implement the compiler throughput and ownership work in CTK-CL-PERF-03, coordinated with the independent live-call pilot and the baseline measurements.

**Inferred user intent**

Demonstrate substantive reductions in preparation cost while preserving the existing semantic, test and ownership contracts. The coordinator publishes the reports and uploads.

### What I did

- Started the branch from `9b64a50`. Read RET6, the new PERF-03 guide, the release controls, live linkage design, the application, Mid and Run implementation, the Gate workflow and the API checklist.
- Updated the guide with concrete callers, ownership and the matched trial before coding.
- Ran `docmgr status --summary-only` and `docmgr doc add --ticket CTK-CL-PERF-03 --doc-type log --title 'Compiler throughput implementation diary'` in this worktree.

### Why

Grouped compilation is sound at a checked restore boundary. Source forms execute in order and may observe the results of earlier initializers. The simpler source path remains per form.

### What worked

`npm install --offline --ignore-scripts --no-audit --no-fund` installed the workspace dependencies without modifying tracked files. The local docmgr resolved this worktree and its own ticket tree.

### What didn't work

The initial `ls -d node_modules` returned `ls: cannot access 'node_modules': No such file or directory` in the new worktree. Offline installation resolved it. A source search included a nonexistent `apps/common-lisp/src/world/compiler.ts` and returned `rg: apps/common-lisp/src/world/compiler.ts: No such file or directory (os error 2)`. Graph construction is in the actual phase files, including `bytecode.ts`.

### What I learned

The existing loader owns one module descriptor per library. A single checked Mid program can already contain many bounded entry points. Starting with this facility avoids a platform-dependent assembly concatenation layer.

### What was tricky to build

The previous install loop published one definition at a time on restore. PERF-02 first registers every program and only then links them. I coordinated adoption of that shared revision with both agents so the group pilot has access to the same verified targets.

### What warrants a second pair of eyes

Index rebasing, release accounting when a group is partly live, and accidental retention of the Mid graph through executable closures.

### What should be done in the future

Implement and test the policy, one shared lowering path, lifetime control and measured comparison. Run through Gate with `--base 9b64a50`.

### Code review instructions

Start at the new implementation section of the design guide and follow `Machine.installPools`, `Native.extend` and `withWindowImage`.

### Technical details

The baseline scalar run reports nine links and about 134 ms of exclusive assembly time in the instrumented combined profile. RET6 also found that an eager application restore may prepare more than a thousand links, with most never entered. These are hypotheses about possible savings, not measurements of the new policy.

## Step 2: Give one checked window independent entry ranges

I committed the design at `eae1088`, then merged the shared linkage and helper substitution commits `8d2a9ba` and `65a5dec` into this worktree at `806409a`. Run now owns the operation that links several owners' frame lists together. Its returned handles use local function numbers.

### Prompt Context

**User prompt (verbatim)** See Step 1.

**Assistant interpretation** Build and verify grouped preparation using the existing checked window loader.

**Inferred user intent** Allow a measured compiler policy to change the unit of native preparation without changing callers' assumptions about local ids or ownership.

### What I did

- Moved the structural window contract to Run's portable module and added `linkWindows`. One call flattens the checked group widths and creates disjoint local ranges with a common remaining-owner count.
- Added native window cases covering both close orders, call-after-close, cross-range requests, backing width checks and actual Linux executable mapping counts. Updated the Run README.

### Why

The simplest alternative copies relative offsets into each application-specific call. Putting the translation next to shared ownership also protects origin-independent users of the same image, including a future installed target and the current fresh link.

### What worked

Source inspection confirmed that the native bridge already guards each backing range on every invoke. No replacement loader, descriptor or C ABI change was needed.

### What didn't work

No implementation failure yet. Gate execution is planned at the application integration boundary.

### What I learned

A single installed window does not require an additional wrapper. A multiple-owner window does, since invoking beyond one range can reach a legal but unrelated entry in the parent.

### What was tricky to build

The closures returned by Run capture only a link receiver, integer bounds and a remaining-reference count. They do not retain the supplied Mid program, graph or callback.

### What warrants a second pair of eyes

The distribution of entry indices and the final close under skewed lifetimes. The surviving owner still pins the entire image.

### What should be done in the future

Use these handles from the Common Lisp installation and measure actual grouping against the independent control.

### Code review instructions

Inspect `packages/run/src/window.ts` and `packages/run/test/window.test.ts`. The latter measures live mappings by the existing path convention.

### Technical details

The native window still validates every generated function against its own fixed frame prefix twice. The API takes only an existing linker, an existing Mid program and a list of lists of widths.
