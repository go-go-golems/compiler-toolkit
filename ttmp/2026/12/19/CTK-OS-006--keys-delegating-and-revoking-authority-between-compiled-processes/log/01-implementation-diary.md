---
Title: Implementation diary
Ticket: CTK-OS-006
Status: active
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
LastUpdated: 2026-12-19T22:08:09.196055278-05:00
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
