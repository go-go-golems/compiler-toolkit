---
Title: Implementation diary
Ticket: CTK-OS-008
Status: complete
Topics:
    - frontend
    - backend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Replace an admission policy on a live endpoint and show which version made each decision."
LastUpdated: 2026-12-19T22:48:41.728814-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary

## Step 1: Identify the executable question

I started CTK-OS-008 from Glass revision `48f4aa6` on an isolated worktree. Replace an admission policy on a live endpoint and show which version made each decision. The guide precedes code so another contributor can reconstruct the experiment.

### Prompt Context

**User prompt (verbatim)**

> /goal Ok, create all of them, Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
>
> GThen implement them, cocommit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> When a ticket is done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** Replace an admission policy on a live endpoint and show which version made each decision.

**Inferred user intent** Make the research claim reproducible and teach its implementation to a new contributor.

### What I did

Read `os/pulse/workstation/policy.worker.ts` and the corresponding section of the working copy of os/IDEAS.md. Created the guide, diary and three tasks through docmgr.

### Why

Use the existing toolkit and focus the experiment on one observable distinction. The workstation worker selects a simulated task. We need a decision at the actual service endpoint.

### What worked

A Mid function using i32.le_u returned 1 for (2, 3) after wasmBinary and instantiateWeb.

### What didn't work

No failures in this investigation.

### What I learned

The workstation worker selects a simulated task. We need a decision at the actual service endpoint.

### What was tricky to build

The scope must make this observable. Review the validator and publication order.

### What warrants a second pair of eyes

Review the validator and publication order.

### What should be done in the future

Write the design, deliver it and implement the trace in the ticket.

### Code review instructions

Begin with [the guide](../design-doc/01-garden-intern-guide.md) and compare its source references with the linked workspace.

### Technical details

Initial workspace command `npm install --offline --ignore-scripts --no-audit --no-fund` linked 119 packages. The user prefers scoped research experiments over unrelated checkpoints.

Guide revision `6418619`. `remarquee upload bundle ttmp/2026/12/19/CTK-OS-008--garden-installing-compiled-policies-in-a-running-service/design-doc/01-garden-intern-guide.md --name "CTK-OS-008 Garden Intern Guide" --remote-dir /ai/2026/12/19/CTK-OS-008 --toc-depth 2 --non-interactive` returned `OK: uploaded CTK-OS-008 Garden Intern Guide.pdf -> /ai/2026/12/19/CTK-OS-008`. This confirms cloud delivery.

## Step 2: Implement and observe Garden

The live quota service now accepts a bounded expression as source and executes a closed WebAssembly function at each dispatch.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Replace an admission policy on a live endpoint and show which version made each decision.

**Inferred user intent** Make the research claim reproducible and teach its implementation to a new contributor.

### What I did

Added a typed postfix stack, Mid lowering, capability-scoped installation and a snapshot of recorded decisions.

### Why

A fixed threshold would demonstrate configuration. Compiling two independent comparisons and combining them exercises program verification and execution.

### What worked

`npm run -s demo -w os/garden` changed only the equality decision for costs 4, 5 and 6 with five units left. `node --conditions=ctk-source test/policy.test.ts` in os/garden passed all three tests.

### What didn't work

No implementation failures in this step.

### What I learned

An unconstrained yes from the program is insufficient to authorize a six-unit debit. The independent service check denied it.

### What was tricky to build

Use distinct types for words and truth values even though both lower to i32. Publish only after the function is instantiated.

### What warrants a second pair of eyes

Inspect upper-bound comparisons, unsupported operations, budget checks and failed publication.

### What should be done in the future

Examine longer policies before applying this approach to latency-sensitive scheduling.

### Code review instructions

Start with compilePolicy, follow operation through the actual broker and compare inspect().history.

### Technical details

Three sample modules measured 62 bytes each. The broker's policy.work and policy.wire limits are reused.

## Step 3: Verify the result and publish the project report

The report uses the equality case to separate two compiled versions of the quota policy. It also records a proposed overspend accepted by the predicate and vetoed by the service.

I checked the article body against the ticket copy before publication. The vault now contains the report with its own project metadata.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Replace an admission policy on a live endpoint and show which version made each decision.

**Inferred user intent** Make the research claim reproducible and teach its implementation to a new contributor.

**Commit (code)** `a3542c7ba6`, go-go-parc `b350d7b11f`

### What I did

Recorded [the report](../reference/01-garden-project-report.md) in this ticket and published `Projects/2026/12/19/PROJECT REPORT - CTK-OS-008 - Installing a policy while its service keeps running.md` in go-go-parc. Related the source files in the ticket index. Recorded the scoped gate result. The additional workspace registrations and regenerated plan fixture are in `adaba73`.

### Why

Comparing the same request before and after installation isolates the change in compiled code.

### What worked

Three checks in both modes on each host cover replacement, the scope of the install grant and the unsigned predicate language.

### What didn't work

No publication failure. The vault had unrelated untracked research files. Only the six article paths were staged and committed.

### What I learned

A compiled policy can refine a resource decision while the host retains the final bound. Decisions and actual spending must remain distinguishable.

### What was tricky to build

The project report needs a stable source revision while the workspace is still being assembled. I used the implementation commit `a3542c7ba6` as the source reference and checked each named file on disk.

### What warrants a second pair of eyes

Review the construction of the new function before publication and the separate host decision against the live balance.

### What should be done in the future

Investigate what a second service would need before factoring out the policy compiler.

### Code review instructions

Read `git show a3542c7ba6` alongside [the guide](../design-doc/01-garden-intern-guide.md) and the report. See the [scheduled checks](../sources/gate.txt) for this workspace.

### Technical details

`npm run -s gate -- test --base 48f4aa6 --suites test/os/keys,typecheck/os/keys,test/os/continuum,typecheck/os/continuum,test/os/garden,typecheck/os/garden,test/os/postbox,typecheck/os/postbox,os/pulse --detach` submitted r12040. `npm run -s gate -- wait r12040` reported PASS with 22 items on tree 9a609b5646987c59. This was a focused test event. `git push origin main` in go-go-parc succeeded and `git ls-remote origin refs/heads/main` returned `b350d7b11f1cb463d8ca398293951764d6f1454e`.
