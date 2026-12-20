---
Title: Implementation diary
Ticket: CTK-OS-005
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
Summary: ""
LastUpdated: 2026-12-19T21:04:43.71653435-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary


## Step 1: Start a separate debugger on the merged runtime

Glass starts at `9ef4834`, the two-parent merge on [Courier PR 129](https://github.com/go-go-golems/compiler-toolkit/pull/129). The PR is a draft during checkpoint r11942.

### Prompt Context

**User prompt (verbatim)**

> do it

**Assistant interpretation** Consolidate both Courier branches, submit one PR and build Glass for offline inspection, replay and branching.

**Inferred user intent** Preserve the strongest work in each prototype and give it a concrete OS client.

### What I did

Created the CTK-OS-005 worktree and ticket. Inspected the home, worker, service contracts, logical images and compiler.

### Why

Keep the new UI off the shared compiler PR. A read-only query avoids the automatic recovery performed by `Home.open`.

### What worked

The esbuild browser probe bundled the existing planner, Wasm backend and web runner in 431,513 bytes before minification. SQLite with `readOnly: true` returned 1 from `select 1`. The base64 probe round-tripped byte 255.

### What didn't work

No blocking failures in the compiler or database probes.

### What I learned

The home releases completed images and old answers from its working state. Its append-only decisions retain both.

### What was tricky to build

The worker module imports Node code even for passive replay.

### What warrants a second pair of eyes

Check the replay bundle for imports of storage, channel or native execution.

### What should be done in the future

Use the original worker for demo capture and only a detached process for the UI.

### Code review instructions

Compare `Home.open` with `openStore` and read `Process.image` then `Process.thaw`.

### Technical details

The parent was verified by r11934 on both architectures. The distinct parent gate and Glass gate are tracked separately.

## Step 2: Give the worker and debugger one portable request path

Split the existing Wasm runner and the worker request boundary from Node-specific code. Added a passive journal reader.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Consolidate both Courier branches, submit one PR and build Glass for offline inspection, replay and branching.

**Inferred user intent** Preserve the strongest work in each prototype and give it a concrete OS client.

### What I did

Moved outgoing, deliver and inspect into replay.ts. The image and wire codecs share standard base64 primitives and retain canonical re-encoding. Added SQLite owner and invalid-byte checks.

### Why

The UI needs the same buffer and memory rules as the worker. Opening a new home would change authority.

### What worked

The replay-only browser probe bundled successfully at 314,187 bytes unminified. Focused test r12008 was submitted for both architectures.

### What didn't work

No implementation failures at submission. Browser launch verification is still pending.

### What I learned

The Node-only imports were concentrated in the native engine, identity provider and home.

### What was tricky to build

Base64 decoding can throw before the image validator runs. The decoder reports the image field in that case.

### What warrants a second pair of eyes

Review the codec change for large-image performance and the exported replay surface.

### What should be done in the future

Verify the browser on both a recursive program and a file reader.

### Code review instructions

Read os/courier/src/replay.ts beside the shorter worker, then store.ts and home.test.ts.

### Technical details

The image test adds one negative example per mode, bringing the expected minimum to 105.

## Step 3: Walk the recording and resume a real image

Added a Glass workspace that imports the replay surface from `a673280`. It partitions the decision stream by process and reconstructs every pre-reply image with compiled code.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Consolidate both Courier branches, submit one PR and build Glass for offline inspection, replay and branching.

**Inferred user intent** Preserve the strongest work in each prototype and give it a concrete OS client.

### What I did

Used the worker to record tree(3) and wc. Added eight tests covering every tree stop, typed fields, file buffers, forks, incomplete runs, changed payloads and finish checks. Registered the workspace on both architectures.

### Why

Saving compact images permits a fresh resume at any visible request. Recorded answers are only usable when the full call matches.

### What worked

`node --conditions=ctk-source test/trace.test.ts` in os/glass passed eight cases. The tree returned 210, then 225 after replacing reply 2 with 25. EOF at read 2 reached a different request 3.

### What didn't work

`npm run -s gate -- test --base 9ef4834 --suites test/os/glass,typecheck/os/glass --detach` submitted r12014, which reported “supersedes r12008”. The complete focused verdict must include Courier again.

### What I learned

The demo records 15 tree and 27 wc requests. A failed comparison must stop before applying any effects.

### What was tricky to build

A parked image waits at the current call. A periodic save can instead wait on the following request. Match their numbers directly.

### What warrants a second pair of eyes

Review the equality check and the loss of recorded authority after a fork.

### What should be done in the future

Build and exercise the offline viewer.

### Code review instructions

Read trace.ts from the constructor to resume, then the EOF test.

### Technical details

The suite count follows the eight behavioral tests. Gate plan fixtures were regenerated with `npm run -w tools/gate plans:update`.
