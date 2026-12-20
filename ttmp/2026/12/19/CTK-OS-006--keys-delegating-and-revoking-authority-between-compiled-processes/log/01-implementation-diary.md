---
Title: Implementation diary
Ticket: CTK-OS-006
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
Summary: "Deliver a delegated read handle to an isolated receiver, freeze it, and compare both orders of revocation and use."
LastUpdated: 2026-12-19T22:48:41.728814-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary

## Step 1: Identify the executable question

I started CTK-OS-006 from Glass revision `48f4aa6` on an isolated worktree. Deliver a delegated read handle to an isolated receiver, freeze it, and compare both orders of revocation and use. The guide precedes code so another contributor can reconstruct the experiment.

### Prompt Context

**User prompt (verbatim)**

> /goal Ok, create all of them, Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
>
> GThen implement them, cocommit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> When a ticket is done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** Deliver a delegated read handle to an isolated receiver, freeze it, and compare both orders of revocation and use.

**Inferred user intent** Make the research claim reproducible and teach its implementation to a new contributor.

### What I did

Read `os/pulse/os/kernel.ts` and the corresponding section of the working copy of os/IDEAS.md. Created the guide, diary and three tasks through docmgr.

### Why

Use the existing toolkit and focus the experiment on one observable distinction. A numeric handle only has meaning within a caller’s table. The parent link belongs to the broker.

### What worked

Kernel.grant checked a child read. Kernel.send returned 42, then Kernel.revoke made Kernel.valid(child) false.

### What didn't work

No failures in this investigation.

### What I learned

A numeric handle only has meaning within a caller’s table. The parent link belongs to the broker.

### What was tricky to build

The scope must make this observable. Inspect the path between delivery and use, especially after a frozen receiver is resumed.

### What warrants a second pair of eyes

Inspect the path between delivery and use, especially after a frozen receiver is resumed.

### What should be done in the future

Write the design, deliver it and implement the trace in the ticket.

### Code review instructions

Begin with [the guide](../design-doc/01-keys-intern-guide.md) and compare its source references with the linked workspace.

### Technical details

Initial workspace command `npm install --offline --ignore-scripts --no-audit --no-fund` linked 119 packages. The user prefers scoped research experiments over unrelated checkpoints.

## Step 2: Implement and observe Keys

The sender and receiver now execute separate compiled exports and transfer a derived read right. The receiver freezes at the call and uses a fresh WebAssembly instance after thaw.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Deliver a delegated read handle to an isolated receiver, freeze it, and compare both orders of revocation and use.

**Inferred user intent** Make the research claim reproducible and teach its implementation to a new contributor.

### What I did

Exposed the existing Pulse kernel as a private package subpath. Added Handles, pair and exchange, the example driver and three regression cases.

### Why

The broker already owns scheduling and revocation. A process-local slot table handles the integer ABI without copying a host grant.

### What worked

`npm run -s demo -w os/keys` gave 42 after dispatch and zero service reads with earlier revocation. In os/keys, `node --conditions=ctk-source test/keys.test.ts` passed all three cases.

### What didn't work

No implementation failures in this step.

### What I learned

Both histories used handle 1 and a 179-byte image. The pending argument alone does not decide authority.

### What was tricky to build

A broker payload is cloned. Keep the grant in a private slot until the receiving endpoint installs it.

### What warrants a second pair of eyes

Check send and receive use disjoint tables, including when slots coincide.

### What should be done in the future

A remote broker would need a name for the surviving receiver table.

### Code review instructions

Inspect os/keys/src/index.ts and compare the queued revocation case to the first two traces.

### Technical details

The two guests share only a broker accounting owner. Guest state and kernel authority have separate lifetime rules.

Guide revision `6418619`. `remarquee upload bundle ttmp/2026/12/19/CTK-OS-006--keys-delegating-and-revoking-authority-between-compiled-processes/design-doc/01-keys-intern-guide.md --name "CTK-OS-006 Keys Intern Guide" --remote-dir /ai/2026/12/19/CTK-OS-006 --toc-depth 2 --non-interactive` returned `OK: uploaded CTK-OS-006 Keys Intern Guide.pdf -> /ai/2026/12/19/CTK-OS-006`. This confirms cloud delivery.

## Step 3: Verify the result and publish the project report

The same 179-byte process image format can lead to a value or a denial. The report follows the two meanings of slot one, from the sender's mailbox to the receiver's read authority.

I checked the article body against the ticket copy before publication. The vault now contains the report with its own project metadata.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Deliver a delegated read handle to an isolated receiver, freeze it, and compare both orders of revocation and use.

**Inferred user intent** Make the research claim reproducible and teach its implementation to a new contributor.

**Commit (code)** `1d229abe43`, go-go-parc `b350d7b11f`

### What I did

Recorded [the report](../reference/01-keys-project-report.md) in this ticket and published `Projects/2026/12/19/PROJECT REPORT - CTK-OS-006 - What survives revocation when a compiled process moves.md` in go-go-parc. Related the source files in the ticket index. Recorded the scoped gate result. The additional workspace registrations and regenerated plan fixture are in `adaba73`.

### Why

The two runs differ at one point in time, which makes them useful for teaching revocation.

### What worked

Three scenarios in each mode on each host covered grant delivery, attempted amplification and cancellation at the queue.

### What didn't work

No publication failure. The vault had unrelated untracked research files. Only the six article paths were staged and committed.

### What I learned

An image alone cannot identify which host table its slots name. Keeping the broker outside the computation is essential to observing a later revocation.

### What was tricky to build

The project report needs a stable source revision while the workspace is still being assembled. I used the implementation commit `1d229abe43` as the source reference and checked each named file on disk.

### What warrants a second pair of eyes

Follow the difference between a copied number and a delegated read right. Inspect the two Handle tables at the suspension point.

### What should be done in the future

Decide how a remote host would resolve table ownership if the receiver moves away from this broker.

### Code review instructions

Read `git show 1d229abe43` alongside [the guide](../design-doc/01-keys-intern-guide.md) and the report. See the [scheduled checks](../sources/gate.txt) for this workspace.

### Technical details

`npm run -s gate -- test --base 48f4aa6 --suites test/os/keys,typecheck/os/keys,test/os/continuum,typecheck/os/continuum,test/os/garden,typecheck/os/garden,test/os/postbox,typecheck/os/postbox,os/pulse --detach` submitted r12040. `npm run -s gate -- wait r12040` reported PASS with 22 items on tree 9a609b5646987c59. This was a focused test event. `git push origin main` in go-go-parc succeeded and `git ls-remote origin refs/heads/main` returned `b350d7b11f1cb463d8ca398293951764d6f1454e`.
