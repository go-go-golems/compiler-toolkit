---
Title: PR 133 review fixes
Ticket: CTK-GOTO-001
Status: review
Topics:
    - backend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-23T19:42:49.167422191-05:00
WhatFor: ""
WhenToUse: ""
---

# PR 133 review fixes

## Step 1. Inspect the two review threads

The PR head is af9b90e and the stacked base is 1a3739e. Both reports match the code.

**User prompt (verbatim)** "Address code review issues in https://github.com/go-go-golems/compiler-toolkit/pull/133"

### Findings and decisions

The handler passes loaded objects into JavaScript control flow. Boolean paths must run the meaning separately so a trap on the other path stays inactive. Numeric inputs have no finite practical set of paths, so require an explicit word operand contract. For label addresses reuse the RV32 emitter's existing base and displacement logic.

### Failures and recovery

- `git switch --track origin/ctk/meaning-interp` failed with `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/index.lock': Read-only file system`. Retried with workspace Git access.
- `npm run gate -- hosts` reported `ssh: Could not resolve hostname uu: Name or service not known`. Retried with network access and both hosts were up.
- `npm run gate -- plan test --base 1a3739e` reported `error: unable to create temporary file: Read-only file system`. With Git access it planned the stacked diff.

## Step 2. Verify the fixes

The local gate passed on f93e5ba10f212a36 after 2:13. The user asked to "only run the bare minimum", so I stopped the duplicate transfer and ran no broader checkpoint.

### Changes and review

Inspect the two branches in machine.ts against the signed comparison in machine.test.ts. Only the active path executes at runtime. Each boolean doubles generated paths. Numeric operands now require wordAttrs and optional fields are rejected. Check baseRef in emit.ts against the RV32 execution test at positions 511 and 512. The emitter reserves t5 for scratch use.

### Evidence

- `npm run gate -- test --base 1a3739e --suites test/packages/meaning,typecheck/packages/meaning,test/packages/run,typecheck/packages/run,test/packages/backend,typecheck/packages/backend --here` passed all 57 items on x64, including typechecks and both checks modes (run 49, backend 37, meaning 73 per mode).
- `npm run gate -- test --base 1a3739e --suites test/packages/meaning,typecheck/packages/meaning,test/packages/run,typecheck/packages/run,test/packages/backend,typecheck/packages/backend --detach` stopped before submission with `gate: the copy to bling failed (rsync exit 20): rsync error: received SIGINT, SIGTERM, or SIGHUP (code 20) at rsync.c(895) [sender=3.2.8]`.
- Local changes on af9b90e. No remote verdict or full checkpoint.
- The sandbox failed before the diary append with `Unable to apply mount flags: remount "/newroot/mnt/pico": No such device`. Retried outside the sandbox.

## Step 3. Commit the review fixes

**User prompt (verbatim)** "commit and push and reply to the comments"

Committed the tested changes as 002bc21 on ctk/meaning-interp. The ten staged files cover both review threads, the examples and the regression tests. The diary follows separately so it can reference the code commit.
