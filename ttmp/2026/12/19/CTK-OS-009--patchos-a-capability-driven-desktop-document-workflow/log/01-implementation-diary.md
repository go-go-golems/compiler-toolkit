---
Title: Implementation diary
Ticket: CTK-OS-009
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
Summary: "Run two desktop applications through scoped document access and demonstrate revocation while the applications stay open."
LastUpdated: 2026-12-19T22:09:24.95328051-05:00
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
