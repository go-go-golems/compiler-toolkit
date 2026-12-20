---
Title: Implementation diary
Ticket: CTK-OS-007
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
Summary: "Recover a suspended guest and a committed mailbox in a new host process without replaying a payment twice."
LastUpdated: 2026-12-19T22:48:41.728814-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary

## Step 1: Identify the executable question

I started CTK-OS-007 from Glass revision `48f4aa6` on an isolated worktree. Recover a suspended guest and a committed mailbox in a new host process without replaying a payment twice. The guide precedes code so another contributor can reconstruct the experiment.

### Prompt Context

**User prompt (verbatim)**

> /goal Ok, create all of them, Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
>
> GThen implement them, cocommit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> When a ticket is done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** Recover a suspended guest and a committed mailbox in a new host process without replaying a payment twice.

**Inferred user intent** Make the research claim reproducible and teach its implementation to a new contributor.

### What I did

Read `os/courier/src/process.ts` and the corresponding section of the working copy of os/IDEAS.md. Created the guide, diary and three tasks through docmgr.

### Why

Use the existing toolkit and focus the experiment on one observable distinction. A consumed message and a resumed activation need a single durable commit point.

### What worked

An in-memory DatabaseSync transaction returned the byte 5 from a strict BLOB column and rollback left zero rows.

### What didn't work

No failures in this investigation.

### What I learned

A consumed message and a resumed activation need a single durable commit point.

### What was tricky to build

The scope must make this observable. Review which statements run between BEGIN IMMEDIATE and COMMIT.

### What warrants a second pair of eyes

Review which statements run between BEGIN IMMEDIATE and COMMIT.

### What should be done in the future

Write the design, deliver it and implement the trace in the ticket.

### Code review instructions

Begin with [the guide](../design-doc/01-continuum-intern-guide.md) and compare its source references with the linked workspace.

### Technical details

Initial workspace command `npm install --offline --ignore-scripts --no-audit --no-fund` linked 119 packages. The user prefers scoped research experiments over unrelated checkpoints.

Guide revision `6418619`. `remarquee upload bundle ttmp/2026/12/19/CTK-OS-007--continuum-restarting-a-compiled-process-at-a-pending-message/design-doc/01-continuum-intern-guide.md --name "CTK-OS-007 Continuum Intern Guide" --remote-dir /ai/2026/12/19/CTK-OS-007 --toc-depth 2 --non-interactive` returned `OK: uploaded CTK-OS-007 Continuum Intern Guide.pdf -> /ai/2026/12/19/CTK-OS-007`. This confirms cloud delivery.

## Step 2: Implement and observe Continuum

The system now carries an i32 operand across an actual process exit. A second experiment forces an exit after both SQL writes but before the transaction commits.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Recover a suspended guest and a committed mailbox in a new host process without replaying a payment twice.

**Inferred user intent** Make the research claim reproducible and teach its implementation to a new contributor.

### What I did

Implemented Mailbox and the sum guest in os/continuum/src/index.ts. Added a one-command CLI and a driver that runs each command in a new Node process.

### Why

The two pieces of database state share a commit boundary. The child writes a synchronous marker at the fault point so an arbitrary startup failure cannot pass as a crash.

### What worked

`npm run -s demo -w os/continuum` recovered the exact visible decision after interruption and returned 12. `node --conditions=ctk-source test/mail.test.ts` in os/continuum passed both cases.

### What didn't work

The in-sandbox probe `node --input-type=module -e "import {spawnSync} from 'node:child_process';const c=spawnSync(process.execPath,['-e','console.log(7)'],{encoding:'utf8'});console.log(c.status,c.stdout)"` returned 0 with empty stdout. Repeating it outside the sandbox printed 0 7. The experiment used that same permitted context.

### What I learned

The initial and second images measured 174 and 176 bytes. The consumed message's identity must survive even after the result exists.

### What was tricky to build

Selecting the message and the image must happen after reserving the write transaction. Inspection uses Courier's own decoder.

### What warrants a second pair of eyes

Review the failure interval and the case of two values sharing a message identity.

### What should be done in the future

A larger design needs durable routing between several independent mailboxes.

### Code review instructions

Read src/demo.ts, src/cli.ts and Mailbox.advance in order. Check the absence of external effects inside advance.

### Technical details

SQLite uses FULL synchronous mode. The trace records A=7, B=5, consumed A, forced exit, pending B, final 12, duplicate B.

## Step 3: Verify the result and publish the project report

The report follows the first operand through the 174-byte and 176-byte images. It explains why the second delivery can finish after the host has exited without an intervening commit.

I checked the article body against the ticket copy before publication. The vault now contains the report with its own project metadata.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Recover a suspended guest and a committed mailbox in a new host process without replaying a payment twice.

**Inferred user intent** Make the research claim reproducible and teach its implementation to a new contributor.

**Commit (code)** `b3d301db42`, go-go-parc `b350d7b11f`

### What I did

Recorded [the report](../reference/01-continuum-project-report.md) in this ticket and published `Projects/2026/12/19/PROJECT REPORT - CTK-OS-007 - Restarting a compiled computation halfway through an addition.md` in go-go-parc. Related the source files in the ticket index. Recorded the scoped gate result. The additional workspace registrations and regenerated plan fixture are in `adaba73`.

### Why

A restart claim is easiest to review when the failed process and the recovering process can be identified separately.

### What worked

Two checks in each mode on each host covered recovery and message identities. The separate host-exit experiment established the return value 12.

### What didn't work

No publication failure. The vault had unrelated untracked research files. Only the six article paths were staged and committed.

### What I learned

Once the mailbox and the guest advance under a single transaction, inspecting an older request together with its unconsumed input is meaningful.

### What was tricky to build

The project report needs a stable source revision while the workspace is still being assembled. I used the implementation commit `b3d301db42` as the source reference and checked each named file on disk.

### What warrants a second pair of eyes

Distinguish a process exit from an exception rollback. Read the crash action in the CLI alongside the transaction in the Mailbox.

### What should be done in the future

External effects require a protocol at the receiving service before making a delivery guarantee outside this database.

### Code review instructions

Read `git show b3d301db42` alongside [the guide](../design-doc/01-continuum-intern-guide.md) and the report. See the [scheduled checks](../sources/gate.txt) for this workspace.

### Technical details

`npm run -s gate -- test --base 48f4aa6 --suites test/os/keys,typecheck/os/keys,test/os/continuum,typecheck/os/continuum,test/os/garden,typecheck/os/garden,test/os/postbox,typecheck/os/postbox,os/pulse --detach` submitted r12040. `npm run -s gate -- wait r12040` reported PASS with 22 items on tree 9a609b5646987c59. This was a focused test event. `git push origin main` in go-go-parc succeeded and `git ls-remote origin refs/heads/main` returned `b350d7b11f1cb463d8ca398293951764d6f1454e`.
