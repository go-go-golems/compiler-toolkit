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
Summary: "What the guide's author tried, what to ask for, and how to use it here."
LastUpdated: 2026-12-23T23:55:00-05:00
WhatFor: "Requesting, importing and judging the trial code"
WhenToUse: "When the experiments arrive, and before starting a package that was tried"
---

# Experiments behind the guide

The guide reports experiments made in a scratch copy of the repository. Their code is not here. The user is asking the author for all of it.

**State on 2026-12-23: requested, nothing received.** Phase 1 does not have to wait. D1 is a small change we have measured, and P1's code is printed in the guide.

## What to ask for

For everything: the commit it was based on, one patch or branch for each experiment, the test and generator changes, the commands with their seeds, and the raw output.

| Package | Wanted | Results claimed by the guide |
| --- | --- | --- |
| D1, D2 | `lower` with `start`, `begin` and `update`; the batch test; the timing script | 1,600 batches agree; 1.69 to 0.20 ms per insertion as Wasm |
| D3 | The change to all eight files, the generator with `not` | 1,500 programs, 8,925 negated goals, 4,500 updates |
| D4 | Database and Mid parts, the graph test | 300 graphs, 1,500 updates; 13.3 s against 0.15 s |
| D5 | `retract`, check plans, the test on cyclic graphs, the timing script | 1,800 batches; 6.3 s against 0.21 s |
| P1 | The engine and its run | Six programs, 59 random ones, and all of §13 and §15 |
| P3, P4, P6 | `library.ts`, changes to `compile.ts` and `machine.ts`, the generator, the `conform` adapter and the list of failing rows | About 500 lines; more than 4,000 programs; 83 of 210 rows |
| P7 | The collector, the stress option, the generator | Seven programs, 1,472 and 596 random ones |
| Tools | The call trace and the program shrinker | Used for the tables in §10 and §11 |

Also useful: notes on what failed. The guide mentions the trail that a cut leaves behind, and a culprit kept in a global while the collector ran.

Never tried, so nothing to ask for: growing a full relation (D2), questions on `min` relations (D4), the fallback of D5, D6, D7, P2, P5, P8, P9, P10.

## When they arrive

1. Put each experiment into `sources/experiments/<package>/` unchanged, with a note of its origin, base commit and checksums.
2. Read the code before running it. Run it in a scratch worktree at its base commit, never in this checkout.
3. Repeat the claimed result with the author's seeds, then with new ones. Record both in the diary.
4. Update the "Tried" column in the [work packages](01-work-packages.md): reproduced, partly, or not.

## How a package uses its experiment

It is a source to learn from, not a patch to merge. The child ticket sets up its comparison first, then ports what is good into code that fits the repository, and adds what the trial left out. Its tests decide. If the trial and the guide disagree, find out which is right with a small program and correct the text here.
