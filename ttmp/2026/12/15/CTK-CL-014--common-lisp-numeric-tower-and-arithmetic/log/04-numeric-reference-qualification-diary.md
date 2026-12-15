---
Title: Numeric reference qualification diary
Ticket: CTK-CL-014
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-15T11:32:41.866164287-05:00
WhatFor: ""
WhenToUse: ""
---

# Numeric reference qualification diary

## Step 1 — Separate the earlier numeric identities and test the observation format

The execution and recovery suites have already exercised a subset of the numbers chapter. The remaining originals need a precise numerical observation before a wider comparison will be meaningful.

### Prompt Context

**User prompt (verbatim)**

> ok, the goal is to create an industrial-grade lisp compiler. continue following the roadmap and for whatever tickets ahead of you Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
> As you then go trough the tickets and work (in parallel subagents or serially), before you start a ticket, make sure to flesh out the design document in full with all the gained new knowledge, and then start working on them, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each ticket is done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>
> Do add some "retrospective" tickets in there that are used to assess and refactor and tighten up things and take a step back, to stay in line with building a powerful reusable toolkit, using common lisp as a pressure point to make the thing coherent, elegant, reusable, consistent, around a set of sound core components.
>
> Leverage the fact that we can so easily define IRs and compiler passes and different approaches to be bold and not hesitate to run experiments and try different avenues.
>
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** Own the numeric reference runner, independent review of original forms and coverage evidence for CL-014.

**Inferred user intent** Extend demonstrated Common Lisp semantics while keeping the compiler, test evidence and remaining gaps understandable to subsequent maintainers.

### What I did

- Read the entry contract at c619523, the prior recovery guide and the current source registries and wire observers. Inspected the pinned upstream forms with read-only archive access.
- Counted 1,443 registered numeric identities, 1,437 located originals and six generated or unlocated. Matched 64 earlier execution and 90 recovery identities in this chapter.
- Created the log and reference report with docmgr. Set up a Gate probe that will run the 154 previous identities against SBCL, including explicit floating conversion and precision checks.

### Why

The CTK-CL-004 observer rejects fractions, floats and complex numbers. Adding branches in the existing scanner and its shared JavaScript observer avoids a parallel scanner and preserves the previous wire tokens. The coordinator approved those specific shared-file changes. Earlier cases remain independently required.

### What worked

The existing CL-011 registration interface takes a caller-selected name set, SBCL driver and timeout. It already checks pinned input and source identity. The CL-013 sources contain the prior VM observations.

### What didn't work

The initial directory inventory reported `ls: cannot access 'ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/gate': No such file or directory`. Created that ticket directory before adding the local Gate configuration. No runtime tests had been submitted yet.

### What I learned

The seven DIVIDE-BY-ZERO-TEST identities accept ordinary completion and the expected condition with the same zero-value result. Preserve the separate direct arithmetic condition assertions.

### What was tricky to build

A printable float lacks an unambiguous wire contract for signed zero and format. The intended wire records width, sign, significand and power-of-two exponent. Canonicalize nonzero significands by removing trailing zero bits on both sides. Zero uses exponent zero.

### What warrants a second pair of eyes

Review the raw precision probes, underflow choices and the additional identities before permitting execution.

### What should be done in the future

Authorize only finite, reviewed inputs. Recheck the old suites and compare both exact and policy-sensitive cases independently.

### Code review instructions

Start at CTK-CL-011 `registry` and CTK-CL-004 `ctk-value`. Compare the precision probe with the actual representation in `Heap`.

### Technical details

An original name at registration time makes a case a candidate. It is not evidence that executing the case is safe or that its result agrees.

### Initial probe

After linking 74-inventory and 80-numbers, tmux ran `npm run -s gate -- test --here --base 9619b91 --no-supersede --suites cl/numbers`. Tree e6fd723b397dd642 passed in five seconds. SBCL reproduced all 154 earlier numeric packets before the shared changes. Job 2abec1-j2 identified negative single zero as `24 -1 0 0` and the smallest positive single and double as `24 1 1 -149` and `53 1 1 -1074`. DataView returned the expected sign bit for double negative zero and IEEE bits for single 1.5. The remaining 1,289 registrations were cataloged without executing their bodies. Both local links were removed. The verdict and probe output are in `sources/ansi-probe.txt` and `sources/ansi-probe-results.txt`.
