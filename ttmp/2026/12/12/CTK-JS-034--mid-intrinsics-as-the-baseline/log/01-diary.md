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
