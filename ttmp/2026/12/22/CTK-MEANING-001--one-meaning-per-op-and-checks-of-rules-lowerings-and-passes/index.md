---
Title: One meaning per op, and checks of rules, lowerings and passes
Ticket: CTK-MEANING-001
Status: review
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://packages/meaning/docs/guide.md
      Note: The user guide
    - Path: repo://packages/meaning/docs/implementation.md
      Note: How it works, and what it found in this repository
    - Path: repo://packages/meaning/src/compare.ts
      Note: Decides whether two functions compute the same for every input
    - Path: repo://packages/meaning/src/check.ts
      Note: The checks of ops, rules, lowerings and passes
    - Path: repo://packages/toolkit/test/more.test.ts
      Note: The corrected rule clamp-clamp, compared with two clamps on 225 pairs of ranges
    - Path: repo://apps/typed/test/meanings.test.ts
      Note: Keeps the rules of fold and simplify proven
ExternalSources: []
Summary: An op of a task-specific IR says once what it computes. The interpreter, the lowering to Mid, value ranges and checks for every input follow from that.
LastUpdated: 2026-12-22T18:40:00-05:00
WhatFor: Review packages/meaning, and repeat the experiments that its implementation guide reports.
WhenToUse: Before changing how packages/meaning compares two functions, or when a rule set or a pass needs a check.
---

# One meaning per op, and checks of rules, lowerings and passes

An op of a task-specific IR has several definitions today: its `eval`, its lowering to Mid, and what rewrite rules
assume about it. Nothing checks that they agree. With `packages/meaning` an op has one definition, a function over
Mid's number instructions. The others are derived from it or checked against it.

Start with the [user guide](../../../../../packages/meaning/docs/guide.md). The
[implementation guide](../../../../../packages/meaning/docs/implementation.md) explains how a check decides and reports
what the checks found here. The [diary](log/01-diary.md) has what went wrong on the way, and what to review first. The
[scripts](README.md) print the reported numbers again. See also the [tasks](tasks.md) and [changes](changelog.md).

## Result

- The rule `clamp-clamp` in section 7 of the toolkit's guide, and in one of its tests, was wrong when the inner range
  lies above the outer one. It is corrected in this branch.
- All 73 rules of `simplify` and `fold` in `apps/typed`, and the 3 equations in `apps/egraph`, are right.
- Mid's passes made no mistake in 18,000 comparisons on random functions. 24 of them stayed open.

## Open

`npm run gate -- pr` has not run: this work had no access to uu and bling. The diary lists what ran locally.
