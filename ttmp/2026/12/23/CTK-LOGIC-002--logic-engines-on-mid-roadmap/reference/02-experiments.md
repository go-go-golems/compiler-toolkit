---
Title: Experiments behind the guide
Ticket: CTK-LOGIC-002
Status: active
Topics:
    - frontend
    - backend
    - testing
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "What the guide's author tried, what we reproduced, the known gaps, and how to use the trials."
LastUpdated: 2026-12-23T23:55:00-05:00
WhatFor: "Finding and judging the trial code"
WhenToUse: "Before starting a package that was tried"
---

# Experiments behind the guide

The guide's author sent the trial code on 2026-12-24. It is stored unchanged in [sources/trials](../sources/trials/README.md): eleven patches on `7bb25562` and a README, with checksums. Applied in order, they give exactly the tree of the zip (sha256 of the zip: `a5ed540045dd64e31e3c6c1ea82ab60b3f1e35b0b24201af02ad6d899922035d`).

## Run them

```sh
git worktree add --detach ../logic-trials 7bb25562 && cd ../logic-trials
git am …/CTK-LOGIC-002…/sources/trials/patches/*.patch && npm ci
…/CTK-LOGIC-002…/scripts/02-run-trials.sh "$PWD" /tmp/trial-out     # all scripts, about 7 minutes
```

## What we reproduced

We ran 20 of the scripts on 2026-12-24 with Node 24.18.0. All ended with exit status 0. Up to four ran at once beside other work, so the times below only show orders of magnitude.

| Package | Result of our run | Status |
| --- | --- | --- |
| D1 | A new edge visits 654 rows with the delta first | Reproduced |
| D2 | 400 batches with 813 added rows agree. 30 insertions into 682,323 paths: 0.215 ms each as Wasm, 17.7 ms in the database | Reproduced |
| D3 | 1,500 programs, 8,925 negated goals and 4,500 updates agree | Reproduced |
| D4 | 1,500 updates of 300 graphs agree, and Mid agrees on 400 graphs. 400 nodes and 4,000 edges: 143 ms as Wasm, 17.0 s in the database | Reproduced |
| D5 | 1,800 batches agree. 1,000 nodes: 7,442 matches instead of 1,332,686, and 0.27 s instead of 9.6 s | Reproduced |
| P1 | Six programs and 59 of 60 random ones agree on the emulator, also with a collection at every call | Reproduced |
| P3, P4, P6 | 199 of 200 random programs agree, 106 of them ending with an error | Reproduced on fewer programs than the guide's 4,000 |
| P7 | 247 of 250 random programs agree with a collection at every call; a loop runs in 1 MB with 5,865 collections | Reproduced |

The comparisons skip programs that the reference cannot run (one of the 200 used up its stack), so "199 of 200" does not mean one difference.

## Known gaps

From the author's README. Each is part of the package here.

| Package | Gap |
| --- | --- |
| D1 | The strategy is only in the script |
| D2 | A full relation stops the program |
| D4 | Questions on such a relation are answered wrongly (corrected 2026-12-24: the README of the trial says that they are refused). In Mid, no update when a later group has read a value that then improves |
| D5 | No limit after which it starts again |
| P3 | `call/1` to `call/3` only. `call(1)` and `call((fail, 1))` are not type errors |
| P4 | Copying a term that contains itself stops the program |
| P6 | No `asserta/1`. Initial clauses do not reach the store. Removed clauses stay in the list: a million additions and removals do not take constant time per step |
| P7 | Fixed marking stack, no resource error, and `findall/3` and stored clauses copy without collecting first |

The trials add no tests to the apps, and three existing tests fail with them on purpose: two expect a removal to be a `rebuild` (D5 makes it a `repair`), and one expects a cut inside `( ; )` to be refused (P3 compiles it). D6, D7, P2, P5, P8, P9 and P10 have no trial.

## How a package uses its trial

It is a source to learn from, not a patch to merge. The child ticket sets up its comparison first, then ports what is good into code that fits the repository, and closes the gaps. Its tests decide. If the trial and the guide disagree, find out which is right with a small program and correct the text here.
