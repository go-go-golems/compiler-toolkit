---
Title: Implementation diary
Ticket: CTK-OS-009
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
Summary: "Run two desktop applications through scoped document access and demonstrate revocation while the applications stay open."
LastUpdated: 2026-12-19T22:48:41.728814-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary

## Step 1: Identify the executable question

I started CTK-OS-009 from Glass revision `48f4aa6` on an isolated worktree. Run two desktop applications through scoped document access and demonstrate revocation while the applications stay open. The guide precedes code so another contributor can reconstruct the experiment.

### Prompt Context

**User prompt (verbatim)**

> /goal Ok, create all of them, Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
>
> GThen implement them, cocommit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> When a ticket is done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** Run two desktop applications through scoped document access and demonstrate revocation while the applications stay open.

**Inferred user intent** Make the research claim reproducible and teach its implementation to a new contributor.

### What I did

Read `os/pulse/workstation/runtime.ts` and the corresponding section of the working copy of os/IDEAS.md. Created the guide, diary and three tasks through docmgr.

### Why

Use the existing toolkit and focus the experiment on one observable distinction. PatchSDK already loads editable JSX applications and derives the service owner from the runtime context.

### What worked

The broker delegation probe returned 42 and invalidated the child when its ancestor was revoked.

### What didn't work

No failures in this investigation.

### What I learned

PatchSDK already loads editable JSX applications and derives the service owner from the runtime context.

### What was tricky to build

The scope must make this observable. Review the binding between a reader window and the owner selected by the writer.

### What warrants a second pair of eyes

Review the binding between a reader window and the owner selected by the writer.

### What should be done in the future

Write the design, deliver it and implement the trace in the ticket.

### Code review instructions

Begin with [the guide](../design-doc/01-patchos-intern-guide.md) and compare its source references with the linked workspace.

### Technical details

Initial workspace command `npm install --offline --ignore-scripts --no-audit --no-fund` linked 119 packages. The user prefers scoped research experiments over unrelated checkpoints.

Guide revision `6418619`. `remarquee upload bundle ttmp/2026/12/19/CTK-OS-009--patchos-a-capability-driven-desktop-document-workflow/design-doc/01-patchos-intern-guide.md --name "CTK-OS-009 PatchOS Intern Guide" --remote-dir /ai/2026/12/19/CTK-OS-009 --toc-depth 2 --non-interactive` returned `OK: uploaded CTK-OS-009 PatchOS Intern Guide.pdf -> /ai/2026/12/19/CTK-OS-009`. This confirms cloud delivery.

## Step 2: Implement and observe PatchOS

Draft and Proof now run as compiled applications in the existing desktop. Explicit assignment allows the selected reader to see future saved revisions. Closing the writer or revoking its shares removes that route.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Run two desktop applications through scoped document access and demonstrate revocation while the applications stay open.

**Inferred user intent** Make the research claim reproducible and teach its implementation to a new contributor.

### What I did

Added a private read endpoint, service-level owner maps and disposal hooks, two editable application manifests, JSX components, trace redaction and a three-client authority check.

### Why

The workstation already owns startup, deployment, application identity, permissions and rendering. Adding two catalog entries exercises those systems.

### What worked

`npm run workstation -w os/pulse` built 23 packages, 22 Wasm images and a 3,789,815-byte HTML page. The offline browser observed revisions 1 and 2, a denied refresh, then revision 3 after regrant. The targeted headless checks passed.

### What didn't work

The first Python Playwright script using `page.get_by_text('Share with ',exact=False).first.click()` also matched a sentence in Proof. It ended with `TimeoutError: Locator.wait_for: Timeout 6000ms exceeded.` while waiting for Shared with reader. The single-file esbuild invocation now recorded in scripts/02-check-review.sh initially raised `Error: Leaked request` at the existing revocation assertion. The updated setup waits for checkedServices before beginning checkReview. A diary command failed at parsing with `SyntaxError: missing ) after argument list` and was corrected before execution.

### What I learned

The alias review exposes enrollment and selection. The private read grant binds the exact recipient and cannot be obtained from the public catalog.

### What was tricky to build

The old check queues an echo and immediately revokes it at module initialization. Starting the new asynchronous check before the old rejection observer runs invalidated its zero-pending assertion. Await its completed sequence.

### What warrants a second pair of eyes

Read the cleanup paths for both reader and writer, including a reader guessing the assigned ID.

### What should be done in the future

Persist revision history only with an explicit owner lifetime rule.

### Code review instructions

From the root run `python3 ttmp/2026/12/19/CTK-OS-009--patchos-a-capability-driven-desktop-document-workflow/scripts/01-review.py` after the build and `sh ttmp/2026/12/19/CTK-OS-009--patchos-a-capability-driven-desktop-document-workflow/scripts/02-check-review.sh` for the broker.

### Technical details

The browser fixture drags the two real windows apart in an offline profile. The final check selects a share button specifically.

## Step 3: Verify the result and publish the project report

The report reconstructs the user-visible sequence of revisions in Draft and Proof. A read follows a saved document until the writer revokes the grant. A fresh assignment permits another refresh.

I checked the article body against the ticket copy before publication. The vault now contains the report with its own project metadata.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Run two desktop applications through scoped document access and demonstrate revocation while the applications stay open.

**Inferred user intent** Make the research claim reproducible and teach its implementation to a new contributor.

**Commit (code)** `20e340d11b`, go-go-parc `b350d7b11f`

### What I did

Recorded [the report](../reference/01-patchos-project-report.md) in this ticket and published `Projects/2026/12/19/PROJECT REPORT - CTK-OS-009 - Who can read the next revision in PatchOS.md` in go-go-parc. Related the source files in the ticket index. Recorded the scoped gate result. The additional workspace registrations and regenerated plan fixture are in `adaba73`.

### Why

An interactive reader exposes the limits of revocation more directly than a broker call alone.

### What worked

The existing os/pulse suite passed on uu and bling. The separate offline browser run checked two words, three words, a rejected refresh and four words after sharing again.

### What didn't work

No publication failure. The vault had unrelated untracked research files. Only the six article paths were staged and committed.

### What I learned

A window can keep a delivered copy even after the broker refuses later reads. This changes the meaning of the status shown to the reader.

### What was tricky to build

The project report needs a stable source revision while the workspace is still being assembled. I used the implementation commit `20e340d11b` as the source reference and checked each named file on disk.

### What warrants a second pair of eyes

Inspect disposal on process exit in addition to the explicit Revoke all control. Follow the broker's grant identity through the private read.

### What should be done in the future

Treat adding persistent documents as a separate ownership and lifetime decision.

### Code review instructions

Read `git show 20e340d11b` alongside [the guide](../design-doc/01-patchos-intern-guide.md) and the report. See the [scheduled checks](../sources/gate.txt) for this workspace.

### Technical details

`npm run -s gate -- test --base 48f4aa6 --suites test/os/keys,typecheck/os/keys,test/os/continuum,typecheck/os/continuum,test/os/garden,typecheck/os/garden,test/os/postbox,typecheck/os/postbox,os/pulse --detach` submitted r12040. `npm run -s gate -- wait r12040` reported PASS with 22 items on tree 9a609b5646987c59. This was a focused test event. `git push origin main` in go-go-parc succeeded and `git ls-remote origin refs/heads/main` returned `b350d7b11f1cb463d8ca398293951764d6f1454e`.
