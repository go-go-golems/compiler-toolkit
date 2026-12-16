---
Title: Qualification diary
Ticket: CTK-CL-PERF-07
Status: active
Topics:
    - testing
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Registry comparison tooling for the integrated Common Lisp candidate.
LastUpdated: 2026-12-16T11:36:09.335262348-05:00
WhatFor: Reproduce candidate checks and understand the optional native stack evidence.
WhenToUse: Before submitting or reconciling an ordered qualification request.
---

# Qualification diary

## Step 1: Locate the existing execution and evidence boundaries

I started the qualification tooling in a clean worktree at `6ae49ca` merged with `f3172eb` as `1895ff6`. The first step revised the design guide before changing the evaluator or writing new tooling.

### Prompt Context

**User prompt (verbatim)**

> Then implement, you can use subagents when appropriate. All should commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each milestone / significant work is done:
>  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** Prepare reproducible commands, evidence joins and focused validation. The coordinator runs the integrated matrices and owns the vault.

**Inferred user intent** Measure improvements without silently changing which programs run, which results are compared or which paths count as exercised.

### What I did

- Read the CL-018 evaluator, identity ledger and SBCL comparison alongside CL-023's cross-revision join and the two sets of packed logs.
- Inspected `b650c78` for the native stack builder, observation restrictions and exact counter definitions. Checked the shortest complete chapter from `15-native-x64.txt`.
- Probed `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate status r10231`. Gate reported four items run in 136.5 minutes on tree `7e93cbdfee467f22`. This was a read-only query.
- Created this diary through docmgr and added the dated revision to the [guide](../design-doc/01-making-a-performance-decision-for-the-shared-toolkit-and-common-lisp.md).

### Why

An RT worker can finish successfully with failing tests. The existing ledger regenerates the expected names by inventory and chapter, verifies raw markers and digests and reconstructs failure text. A new evaluator would add a second definition of an eligible name and of a successful answer.

### What worked

`npm install --offline --no-audit --no-fund` installed 40 packages. The prior CL-018 scripts are present, the archived r10231 request still has a verdict and the local docmgr root resolves to this worktree.

### What didn't work

- `ls -ld node_modules` returned `ls: cannot access 'node_modules': No such file or directory` before the offline install.
- `cat .docmgr*` returned `zsh:1: no matches found: .docmgr*`. The repository has `.ttmp.yaml`, located with `docmgr status --summary-only`.
- `rg -n 'rt-(native|vm)|r10231|r8844' ttmp/2026/12/16/CTK-CL-023--qualify-the-combined-common-lisp-compiler-and-runtime/{log,reference}/*.md` reported `zsh:1: no matches found: ttmp/2026/12/16/CTK-CL-023--qualify-the-combined-common-lisp-compiler-and-runtime/reference/*.md`. The prior submission commands are in its log directory.

### What I learned

An executable observer disables the very stack being studied. A counter sampled from the machine can show which cases used it without changing the selector.

### What was tricky to build

The existing runner operates only as a CLI. The coordinator agreed to a narrow extension in the original script so that both profiles run precisely the same loop.

### What warrants a second pair of eyes

The optional stack configuration has the native deployment's language semantics. Its evidence must remain identifiable when invocation and entry counts happen to agree with the ordinary profile.

### What should be done in the future

Use only the integrated candidate for full reruns. Keep the four-profile comparison independent of any optional experiment.

### Code review instructions

Read `03-run.mjs`, `03-ledger.py` and `15-matrix.py` under CL-018, then inspect CL-023's `02-compare.py`. Compare their obligations with the new design section.

### Technical details

The frozen registration includes 21,830 names with two exclusions. Each full worker should observe 21,828 calls to RT across 24 groups. The 75 eligible names of system construction are a small diagnostic subset.
