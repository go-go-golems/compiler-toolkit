---
Title: Yul compiler implementation diary
Ticket: CTK-EVM-001
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Frontend, word SSA, optimization, stack layout and focused validation."
LastUpdated: 2026-12-14T15:09:48.897534532-05:00
WhatFor: "Review implementation decisions and reproduce focused tests."
WhenToUse: "When editing apps/evm."
---

# Yul compiler implementation diary

## Step 1 — Reuse the toolkit's SSA builder

I am implementing the independent Yul compiler in this checkout. The coordinator owns reference compilation and execution, external qualification, and the report. The first check covered a potential issue with arbitrary-precision switch keys and the toolkit's optimizer.

### Prompt Context

Verbatim user request, also recorded by the coordinator in Step 1 of the integration diary.

> ok, install, create a docmgr ticket + design doc for adding yul + evm support, and the necessary work / additional IRs / compiler stuff. Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
>
> Then, implement in a new agent at an appropriate time (if you need to refactor thiings or so). when done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

I interpret the delegated implementation as a self-contained compiler clients can inspect and extend. The reference compiler should never be needed by a client.

### What I did

Read the design, repository guidance, toolkit manual and API review guide, and Gate chapters 1 and 8 and the feature playbook. Added the private workspace and used `npm install --offline --ignore-scripts --no-audit --no-fund`. A temporary test built a switch on a 256-bit argument, wrote an SSA variable, cloned the module, ran fold, dce, verifySSA, and checked liveness and both outcomes.

### Why

`tk.std.ssaBuilder` and `tk.std.liveness` already operate on block arguments. Reimplementing either would add local state and a second dataflow algorithm. The compiler needs its own word definitions, frontend, stack scheduling and relocation.

### What worked

Node v24.18.0, npm 11.16.0, tmux 3.4 and docmgr doc add were available. The offline install added one package. The focused command below passed at b77a4fa39488f4bf, one test in each mode and one typecheck. A switch key of 2^255 selected the folded value 3. Zero selected the initial 0.

### What didn't work

No failures in the probe.

### What I learned

The current toolkit exports sealed block SSA despite the historical README roadmap. BigInt cases work through the edges fragment. Keep cases and parameters in that representation.

### What was tricky to build

The predecessor list must be complete at seal time. The loop header remains open until the post block supplies its backedge.

### What warrants a second pair of eyes

Check loop exits, case joins, right-to-left effects, multi-result calls and return address placement.

### What should be done in the future

Replace the temporary probe with tests against the actual compiler and update Gate's measured test minimum.

### Code review instructions

Inspect `packages/toolkit/src/std/ssa.ts`, `liveness.ts`, and `frag.ts`. The focused command runs inside tmux in the checkout.

### Technical details

```sh
CTK_THIRD_PARTY=/tmp/ctk-evm-001-tools npm run -s gate -- test --here --base ac318f2 --suites test/apps/evm,typecheck/apps/evm
```
