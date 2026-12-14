---
Title: Architecture review diary
Ticket: CTK-ARCH-002
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Investigation, reproduction details and delivery record for CTK-ARCH-002."
LastUpdated: 2026-12-14T10:23:49.58458577-05:00
WhatFor: "Audit the experiments and their limits."
WhenToUse: "When reproducing the review."
---

# Architecture review diary

## Step 1 — Establish the baseline and measure edits

The starting point was main at `6e5cf361409a02378b505edd2fff0d45f5a76f5d`. I treated the new work as an architecture review after the research implementations landed. I isolated the experiments in this ticket and left the existing unrelated files alone.

### Prompt Context

**User prompt (verbatim)**

> ok, create a new ticket, and Create  a detailed analysis / design / architecture / review  guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.

**Interpretation and intent** — Teach the shared compiler design, use the five recent studies as evidence, and decide where the next simplifications belong.

### What I did

- Created CTK-ARCH-002 with docmgr and added a guide, a log and four tasks.
- Read the public API, the stage, replay and analysis implementations, selectors, Workbench contracts and the five research entry points.
- Probed source loading with Node v24.18.0 and `--conditions=ctk-source`. A one-node graph and the Query imports returned `7 function function function`. The Typed imports returned `function function`. Python reading Git JSON returned `@go-go-golems/compiler-toolkit`.
- Ran `python3 "$T/scripts/01-map.py"` and `node --conditions=ctk-source "$T/scripts/02-policy.mjs"`, then the same Node command for `03-prefix.mjs` and `04-lexer.mjs`. Here `T` names the ticket root. The raw observations are in `sources/`.

### Why

A count of packages using CTK cannot tell us what a change invalidates. I measured computations on individual edits, separating the work of invoking a stage from work inside a pass pipeline.

### What worked

All four scripts produced JSON. The inventory found 25 manifests and 62 internal dependency edges. Query retained its first four stages. Typed reused four steps on each pipeline edit with all boundaries saved. The lexer avoided rebuilding its three automata stages on a rename.

### What didn't work

- `node --conditions=ctk-source "$T/scripts/02-policy.mjs"` initially reported `Error [ERR_MODULE_NOT_FOUND]: Cannot find package '@go-go-golems/ctk-egraph' imported from /home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/14/CTK-ARCH-002--global-compiler-toolkit-architecture-review/scripts/02-policy.mjs`. I used the app's source entry directly in the ticket probe. Toolkit imports still use the workspace package.
- `ls apps/gb/src` reported `No such file or directory`. The compiler lives under `apps/gb/compiler`. Typed starts in `apps/typed/src/compiler.ts`.
- An equivalent policy assignment still ran ranking and lowering. Changing the e-graph weight ran extraction without changing the answer.

### What I learned

Making an input explicit changes the unit of reuse. The meaning of equivalence stays with the client. A new object with the same policy is still a write.

### What was tricky to build

The Query prototype extends the original graph with another consumer. Counting both branches as executed would overstate the work. The saved counters show the old output path stayed cold.

### What warrants a second pair of eyes

The tiny query has one aggregate and no join. The lexer prototype materializes tokens to inspect them. Neither measures latency, peak memory or performance on a larger input.

### What should be done in the future

Use a joined workload with different winning plans before drawing conclusions about ranking quality.

### Code review instructions

Inspect the fixtures, then the corresponding JSON. Compare the changes in the run counters between successive observations and check the actual row and token sequences.

### Technical details

The map reads tracked manifests at the pinned commit. The other scripts read the working tree. There were no tracked implementation changes. No compiler change, benchmark, Gate verdict or new commit was needed for these observations.

## Step 2 — Compare compiler designs and deliver the guide

The review first followed the shared toolkit and application paths, then examined how a new language could declare its own strategies. I extended the ticket experiment to check the proposed decomposition against the actual image compiler before recommending it.

### Prompt Context

**User follow-up (verbatim)**

> also think about a "standard" way of building systems / languages here, where we would declare a frontend, and intermediate IRs, and their potential transformations, and some strategies on how to configure passes on mid, (or even bypass mid and make custom backend adapters, etc...).
>
> Like, if we are to start a new say minikanren or typed or hallide compiler, have a set of design strategies for decomposing the work. what do you think? what strategies can you identity? (answer here)

**Interpretation and intent** — Answer in chat and make the architecture review useful as a starting guide for another compiler.

### What I did

- Documented the shared layers, three production routes, the five studies, the ownership and proof obligations, and the reasons to keep several algorithms in the applications.
- Read the Mid optimizer and C settings. Probed the Halide, Mid and backend imports with the source condition. The four API checks returned `function function object function`.
- Ran `node --conditions=ctk-source "$T/scripts/05-routes.mjs"` and saved the observations in `sources/routes.json`. The graph serves a direct pixel executor plus x64 and AArch64 text.
- Added a reproduction index and related the primary implementations with docmgr. Ran `python3 "$T/scripts/06-audit.py"` and `docmgr doctor --ticket CTK-ARCH-002`.
- Delivered the guide with `remarquee upload bundle` using a depth-two table of contents and the dedicated remote directory.

### Why

Target choice should demand only the requested computation. An optimization preference must never grant the optimizer additional assumptions about source semantics.

### What worked

The plan and raw Mid each ran once. The prepared result ran twice for the two policies. The direct request initially left Mid entirely cold. The audit checked 95 links and repository references, three document headers and five data files. Docmgr reported all checks passed.

### What didn't work

An initial prose count identified six toolkit-only applications. Recounting the dependency arrays gave seven. I corrected the text before upload and retained the check in the audit.

### What I learned

The existing graph and pipeline APIs suffice to declare the three outputs. Distinguishing the optional Mid optimizer from target preparation is essential to interpreting results.

### What was tricky to build

Compilation mutates the target IR. I used one clone at the policy boundary and a private copy for each target. This isolates sibling outputs without changing the existing compiler.

### What warrants a second pair of eyes

The prototype emitted assembly without executing it. A smaller prepared representation is not evidence of native speed or semantic equivalence. The proposed graph description remains a design option.

### What should be done in the future

Review a real selector type diagnostic before modifying shared types. If adopting the example routes, validate output pixels on both native hosts through Gate.

### Code review instructions

Start with chapter 8. Compare the graph with `scripts/05-routes.mjs` and the six demand records. For historical comparisons use the four source tickets linked from the index.

### Technical details

Review base `6e5cf36`. All new work is ticket-local. No production changes or commits. The delivery command returned the following cloud receipt.

```text
OK: uploaded CTK-ARCH-002 Global Compiler Toolkit Architecture Review.pdf -> /ai/2026/12/14/CTK-ARCH-002
```
