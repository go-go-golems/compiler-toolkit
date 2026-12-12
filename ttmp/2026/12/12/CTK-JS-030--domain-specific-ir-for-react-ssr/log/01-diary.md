---
Title: Diary
Ticket: CTK-JS-030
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
LastUpdated: 2026-12-12T13:27:36.08078365-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — Establish the common case

The first question was whether an optional operation changes the global IR. I also needed costs after the string optimization, including functions missing from the four-function trace.

### Prompt Context
**User prompt (verbatim)**

Ok, create 030, Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.


Then create detailed analysis documents and study all the stuff you wanted to study.

When done, also  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
 Commit and push the bsidian vault when done (go-go-parc vault).


Then create                                                tickets:

  ━━━━━━━━━━━━  ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
   CTK-JS-031    Domain-specific TJS operations
  ────────────  ───────────────────────────────────────
   CTK-JS-032    Extended Mid with optional operations
  ────────────  ───────────────────────────────────────
   CTK-JS-033    Separate React SSR IR
  ────────────  ───────────────────────────────────────
   CTK-JS-034    Mid intrinsics as the baseline

Add design doc, and then imlement them in parallel, and each when done  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
 Commit and push the bsidian vault when done (go-go-parc vault).

Then assess what's next, tell me, and stop

**Assistant interpretation** Study first, then implement four comparable designs and publish separately.

**Inferred user intent** Determine how much IR infrastructure a useful SSR optimization needs.

### What I did
Ran `node --conditions=ctk-source "$T/scripts/02-probe.mjs"` and `batch bash "$T/scripts/01-profile.sh"` on 2e41a57. T is this ticket directory.

### Why
The prior capture has only four native tracks. The shared compiler should not acquire a new global operation when a preset is selected.

### What worked
The Node output matched. The run counted 475,000,948 Ir and 18,396 enumerations. A new IR remained isolated from Mid.

### What didn't work
`batch bash "$T/scripts/01-profile.sh"` reported `OSError: [Errno 30] Read-only file system: '/run/user/1000/batch.start'`. Retried with approval outside the sandbox. `head "$T/sources/profile.tsv"` before completion reported No such file or directory. Waited for exit 0. In the archive probe `f['stages'][-1]` raised `KeyError: 'stages'`. Reading `d['stages'][-1]` at the top level showed the native track.

### What I learned
Calling op changes the same definition. A detached vault worktree was necessary to avoid including unrelated local PATCHOS commits.

### What was tricky to build
A runtime helper must be reachable before dead function removal. Selecting it in the finished executable is too late.

### What warrants a second pair of eyes
Inspect inherited enumerable properties, hidden shadows and deletion during enumeration.

### What should be done in the future
Use the same helper across all four variants.

### Code review instructions
Compare the five incoming edges in sources/edges.tsv with runtime/keys.rtq and read the probe output.

### Technical details
The pinned training profile and six-render source are from CTK-JS-023. scripts/work is ignored.

## Step 2 — Deliver the guide and publish the investigation

The three studies distinguish the transformation, its integration constraints and the measurement protocol. I reviewed the exposure of allocating calls before root management and clarified the distinction between name discovery and value reads.

### Prompt Context
See Step 1. The requested deliverables are a guide on reMarkable and a technical deep dive in go-go-parc.

### Evidence and commits
remarquee upload bundle returned OK: uploaded CTK-JS-030 React SSR IR implementation guide.pdf -> /ai/2026/12/12/CTK-JS-030
The isolated vault checkout pushed e10d836 to main.

### Noteworthy decisions or failures
Only the guide went to reMarkable. Both subsequent studies are in the ticket. No production edits here.

### Remaining requirements and next action
Implement 031 through 034 on the common input and compare results.

## Step 3 — Evaluate the framework after integration

Integrated the four selectors in ae17ef1. Study 04 compares the evidence, the cost of extending shared infrastructure and the local verifier's stronger contract. The four policies achieved effectively the same instruction reduction.

### Prompt Context
Step 1 contains the original request. CTK-JS-034 Step 1 quotes the user's additional question about project-local semantics. I asked all three parallel agents to investigate framework improvements and assessed the intrinsic directly.

### Evidence and commits
Initial research eec1c4b. Implementations 04f2774, 1dbbc84, d66fac1 and c4aa12c. The five go-go-parc commits are e10d836, 1b23f8e, 6b01a49, cde67ca and 8742d05. Verified that origin/main contains all five notes, 921 lines total. Removed the detached publication checkout after checking ancestry.

### Noteworthy decisions or failures
The vault's local main had unrelated commits. The separate checkout isolated publication. `git -C "$V" diff --stat 0150cdd..origin/main -- Projects/2026/12/12/*CTK-JS-03\*` produced `zsh:1: no matches found`. Quoting the entire pattern passed it to Git. Initial docmgr scans included the temporary vault and flagged unrelated Markdown. Moving the checkout outside ttmp resolved that finding. Working report bodies under ignored work directories were kept as plain text during final validation.

### Remaining requirements and next action
No further implementation. Recommend comparing a local graph of enumeration and keyed access against a project-local TJS pass.
