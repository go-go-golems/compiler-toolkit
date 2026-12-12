---
Title: Diary
Ticket: CTK-JS-034
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T13:35:29.041708091-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — Keep the runtime algorithm fixed

CTK-JS-030 established that incoming enumeration edges are a plausible budget. I chose to represent the intrinsic as an existing call and share the algorithm with all three other experiments. The full original request is in CTK-JS-030 log/01 Step 1, committed in eec1c4b.

### Prompt Context
**User prompt (verbatim follow-up)**

make sure to tell the agents to also note where the whole mid / ctk frmaework could be improved for such approaches, since this is all a big work in progress / work of exploration. I feel mid might have grown a bit too much, when we can probably have a lot of success with these more "ad-hoc / just-in-project" kind of optimization passes and IR definitions that capture rich semantics and thus  make validation and optimization all that much easier

**Assistant interpretation** Compare project-local semantic checks with changes to shared infrastructure.

**Inferred user intent** Identify where a smaller shared compiler can support stronger application invariants.

### What I did
Assigned 031, 032 and 033 to independent agents in parallel, explicitly including framework findings. Added the runtime helper and opt-in intrinsic policy. Implemented a common build and native comparison script.

### Why
A direct call already identifies this operation. Retargeting it preserves SSA, call effects, roots and debug information.

### What worked
Node executed the focused source and the runtime type checker accepted the helper. The command below passed for the intrinsic and unselected native compilations.

```sh
batch env TMPDIR="$(realpath "$D/scripts/work")" TK_CHECKS=1 node --conditions=ctk-source --stack-size=4000 --test apps/js/test/ssr-enumeration.test.ts
```

### What didn't work
`docmgr doctor --ticket CTK-JS-030 --stale-after 30` followed the temporary vault checkout and reported `frontmatter delimiters '---' not found` in an unrelated PLAYBOOK.md. Moved the isolated checkout with git worktree move to ../js-030-vault and reran doctor successfully.

### What I learned
The intrinsic can use existing function metadata. Signature validation still belongs at the call selection boundary.

### What was tricky to build
The helper must never retarget its own fallback. The existing set of program function names excludes runtime functions.

### What warrants a second pair of eyes
Check key order, parent mutation, and the collector metadata on replacement values. Verify that a default compilation after a selected one does not retain the helper.

### What should be done in the future
Compare each generated program before profiling distinct machine code.

### Code review instructions
Read `apps/js/src/ssr-intrinsic.ts`, `runtime/keys.rtq` and the focused native test. Use the ticket's numbered scripts for full builds.

### Technical details
D is the 034 ticket path. No timing or gate request.

## Step 2 — Compare all four native builds

The intrinsic code and fixture landed in 04f2774. Integrated the parallel paths at ae17ef1 and measured them against the new 030 baseline. The main distinction was the amount of machinery needed to represent and validate a decision.

### Prompt Context
See Step 1 and the original request in CTK-JS-030. This comparison addresses whether the shared compiler should acquire additional domain semantics.

### What I did
Ran `batch bash "$D/scripts/02-compare.sh" intrinsic`, then `batch bash "$D/scripts/02-compare.sh" tjs separate extended`. After fixing the private Mid selector boundary, reran only `batch bash "$D/scripts/02-compare.sh" extended`. Used `python3 "$D/scripts/03-account.py"` for the tables.

### Why
Same runtime, site selection and benchmark isolate the representation. Assembly comparisons explain which differences are actually present before linking.

### What worked
All outputs matched Node. The intrinsic counted 432,446,273 Ir. TJS and separate emitted the same assembly. The focused fixture with checks on passed all five configurations. Type checks passed in apps/js, packages/mid and packages/backend.

### What didn't work
`npm run check -w apps/js` first reported TS2367 at src/ssr-ir.ts(22,9), fixed in 033. The initial extended native build failed at compileMid:125, detailed in 032 Step 3. `python3 - "$P" "$D" "$T"` passed relative paths to the previous resolver, causing FileNotFoundError for pinned/ttmp/.../react-ssr6.so.names.json. Script 03 resolves paths first. The attempted `ls -l ../../../../CTK-JS-03*/scripts/work/report.md` from work returned no matches. Used a root-relative search. The first linked-object comparison differed only by the temporary cc object name for TJS. Changed the future skip condition to compare assembly.

### What I learned
34 static calls, 21 caller/site pairs, 18,396 runtime requests. The runtime algorithm accounts for the common improvement. The separate region expresses a stronger validation condition than SSA alone.

### What was tricky to build
Assembly first differed for extended in the order of two root slots. Self accounting places 2,399 of its 2,409 extra instructions in pushStyleAttribute. This is separate from the much larger inclusive style edge increase shared by every policy.

### What warrants a second pair of eyes
The style edge's attribution and unmeasured behavior on frequent misses. No elapsed-time inference.

### What should be done in the future
Use the intrinsic as control for a multi-operation experiment.

### Code review instructions
See CTK-JS-030 study 04 and this ticket's sources. Review setAttr in the selector and the helper's fallback.

### Technical details
The measured four builds were serialized. Their static site tables matched exactly. Overall savings were 42,554,675 Ir for intrinsic.

## Step 3 — Integrate and publish

The intrinsic policy is available through WholeOptions.ssrEnumeration. Its six-render checksum matches Node. The detailed report records the limits of this representation and identifies which obligations can remain project-local.

### Prompt Context
See CTK-JS-030 Step 1 and CTK-JS-034 Step 1 for the request and framework follow-up. The deliverable is an independently reviewable experiment.

### Evidence and commits
Implementation 04f2774, shared integration ae17ef1. `batch bash "$D/scripts/02-compare.sh"` with the intrinsic selector counted 432,446,273 instructions. D denotes ticket 034. Its sources directory records all sites and costs. The shared native fixture passed for all policies and the default. Published `Projects/2026/12/12/PROJECT REPORT - CTK-JS-034 - Specializing enumeration with an ordinary Mid call.md` to go-go-parc main in 8742d05.

### Noteworthy decisions or failures
The coordinator kept the compiler branch local and verified vault publication on origin/main. Integration diagnostics are recorded in CTK-JS-032 Step 3, CTK-JS-033 Step 3 and CTK-JS-034 Step 2.

### Remaining requirements and next action
Comparison complete. The assessment in CTK-JS-030 study 04 is the stopping point.
