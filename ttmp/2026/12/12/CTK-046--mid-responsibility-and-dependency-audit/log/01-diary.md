---
Title: Diary
Ticket: CTK-046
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
LastUpdated: 2026-12-12T15:31:43.910237474-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — Define a measurable audit

I opened the five related tickets and scoped an audit of the compiler rather than changing its implementation. I pinned the current branch and local main separately because their Mid implementations differ.

### Prompt Context

**User prompts (verbatim)**

> wich underlying IR (mid?)
>
> Would this benefit other frontends / uses of mid as well? What's your take on the current state of mid, has it grown too complex and too "god-class" where every change in a frontend / backend / other IR somehow also changes mid, thus adding cross concern complexity?

> ok, can you write a vault report about all this investigating about mid and compiler toolkit as a whole, first?

> actually, do 046 first, and then write the vault report, since that's basically the same. Create tickets, and if you have already all the information to write a design document, then do so, but if you think it would benefit to do some of the analysis and other work before, then do that.
>
> commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> Then do 046, writing a detailed document and analysis in the ticket, and when done also write a full vault report about it, then tell me what would be next, reasonably concisely.

> and then stop

**Assistant interpretation** I opened the five related tickets and scoped an audit of the compiler rather than changing its implementation. I pinned the current branch and local main separately because their Mid implementations differ.

**Inferred user intent** Identify evidence for changing CTK's boundaries before investing in shared abstractions.

### What I did

I checked branch and ticket availability and created the ticket, task, design and log with docmgr. I started from `packages/mid/src/index.ts`.

### Why

Map ownership and actual change coupling at two revisions, then publish the evidence and recommendations.

### What worked

A Node import probe with registerHooks recorded 38 Mid files and 241 entries in Mid.ops on this branch. This is a load observation, not an estimate of work.

### What didn't work

`rg -n '^## ' docs/{guide,design}.md` reported `No such file or directory`. I read the files in packages/toolkit/docs. `node -e "const ts=require('typescript'); console.log(typeof ts.createSourceFile,typeof ts.forEachChild);"` printed `undefined undefined` for the installed 7.0.2. Node stripTypeScriptTypes removed the type-only import in a small probe. I will separate runtime loads from source references.

### What I learned

The extraction and current histories include both IR changes and unrelated package services.

### What was tricky to build

The previous Git counts have one denominator per workspace. A commit may contribute to several rows.

### What warrants a second pair of eyes

Surface exposed to consumers.

### What should be done in the future

Collect the history, dependency graph and actual load observations.

### Code review instructions

Read design-doc/01 and `packages/mid/src/index.ts`.

### Technical details

Worktree 4b86034, local main 557aa51, common ancestor 82502c2. A sibling directory named js-040 had a different branch and no ticket with the requested ID.
