---
Title: Environment and synchronous native calls diary
Ticket: CTK-CL-017
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Platform services, module resolution and scoped foreign call ownership."
LastUpdated: 2026-12-15T22:41:29.396250159-05:00
WhatFor: "Reproduce the environment and foreign function integration evidence."
WhenToUse: "Review the standard names, host boundary, tests and remaining risks."
---

# Environment and synchronous native calls diary


## Step 1 — Establish the platform contract and probe the host

I started with `54feebc`, which contains the revised CTK-CL-017 guide. The work here covers the 23 platform functions outside file compilation and loading, and the synchronous C interface. The first probe checked the host and a reference implementation before introducing a new binding.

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

**Assistant interpretation** Implement and qualify the platform and foreign-function portion of this milestone. The coordinator owns the combined checkpoint and publication.

**Inferred user intent** Real systems should be able to select implementation features, perform standard calls and own native resources across nested callbacks safely.

### What I did

- Read the ticket's guide, repository conventions and gate instructions, then checked the toolkit's documented component APIs and current runtime.
- Ran `docmgr doc add --ticket CTK-CL-017 --doc-type log --title 'Environment and synchronous native calls diary'`. Renamed the new entry to 05 to keep the parallel diaries distinct.
- Exercised the current names, clock and delay primitives and SBCL under local Gate. See [the probe](../scripts/30-probe.mjs) and [its transcript](../sources/30-probe-results.txt).

### Why

The first ASDF port depends on real implementation identifiers, module lookup and the same LOAD call an interactive session uses. A release-quality interface also has to distinguish CPU from elapsed time and avoid reading undeclared resources.

### What worked

Gate tree `aa754a36ce2eafba` passed the diagnostic. CTK returned six NILs. The host provided CPU microseconds, real nanoseconds and an immediate timed-out wait. SBCL treated case distinctly for module names. With a positive zone of five, it decoded time zero to 19:00 on Sunday, December 31, 1899.

### What didn't work

The diagnostic describes missing CTK bindings. It does not assert that those bindings work. Some guessed HyperSpec URLs for the clock functions returned `Internal Error` through web lookup. I used the [module reference](https://www.lispworks.com/documentation/HyperSpec/Body/f_provid.htm), [time encoding](https://www.lispworks.com/documentation/HyperSpec/Body/f_encode.htm) and [decoding](https://www.lispworks.com/documentation/HyperSpec/Body/f_dec_un.htm) entries, along with the observations above.

### What I learned

Machine.call preserves dynamic bindings and roots its arguments. The surrounding host primitive must retain temporary packets if collection can happen between callbacks.

### What was tricky to build

An INPUT callback returns a chunk. A terminal may consume only one character, then replay it through unread-char. Transcript recording has to be owned by the stream rather than a callback over chunks.

### What warrants a second pair of eyes

Check that all host observations except terminal traffic originate from selected capabilities. A preflight run is deliberately separate from feature correctness.

### What should be done in the future

Add module and identity bindings first. Hand that revision to the ASDF worktree. Then extend clock, inspection, transcript and native integration tests.

### Code review instructions

Read the gate declaration next to the probe and source log. Compare the case distinction, epoch boundary, and missing names.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/66-platform.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/platform-probe; npm run -s gate -- unlink 66-platform.local.ts
```
