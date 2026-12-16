---
Title: Heap pressure and recovery implementation diary
Ticket: CTK-CL-019
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Work log for bounded heap recovery in an executing Common Lisp session."
LastUpdated: 2026-12-16T03:03:22.618278989-05:00
WhatFor: "Record decisions, failed probes, measured evidence and scoped commits."
WhenToUse: "When reconstructing the allocation path or reproducing the storage pressure tests."
---

# Heap pressure and recovery implementation diary

## Step 1 — Locate the reservation and condition boundaries

CTK-CL-018 found two distinct failures in the same world. A hash-table size above the implementation limit reaches STORAGE-CONDITION handlers. A refused heap reservation bypasses them. I opened this follow-up on the same production code, with the earlier pressure fixtures available directly in the worktree. The starting revision is `8df03f66d4d36ea97b7f9d08d462e579b155c647`.

### Prompt Context

**User prompt (verbatim)**

> ok, the goal is to create an industrial-grade lisp compiler. continue following the roadmap and for whatever tickets ahead of you Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
> As you then go trough the tickets and work (in parallel subagents or serially), before you start a ticket, make sure to flesh out the design document in full with all the gained new knowledge, and then start working on them, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each ticket is done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>
> Do add some "retrospective" tickets in there that are used to assess and refactor and tighten up things and take a step back, to stay in line with building a powerful reusable toolkit, using common lisp as a pressure point to make the thing coherent, elegant, reusable, consistent, around a set of sound core components.
>
> Leverage the fact that we can so easily define IRs and compiler passes and different approaches to be bold and not hesitate to run experiments and try different avenues.
>
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** The coordinator assigned CTK-CL-019 to the observed gap between host word limits and Lisp storage conditions. The work includes the near-full case, handlers, restarts, protected cleanup, callbacks, GC, restored sessions and bounded fallback behavior. The coordinator reviews and uploads the complete design before production changes, integrates branches and owns the vault article.

**Inferred user intent** Use a demonstrated runtime limitation to improve a coherent core. Test the production control paths, measure what recovery actually costs and avoid alternate signaling or compatibility paths.

### What I did

Created `/tmp/ctk-cl-019-storage` on `ctk-cl/019-storage`. Confirmed that the production tree and agent instructions match the frozen deployment and the previously studied toolkit documentation. The offline install added 40 packages. Opened the ticket, design guide and diary with docmgr, registered the initial task list and traced the heap, world, machine, file loading, condition, callback and image paths.

### Why

A refusal can occur while binding a function's rest arguments before the target frame exists, while running user code, or during construction of another condition. Catching only a top-level source evaluation would be too late for the active handlers and protected cleanup. The live service and root lifetimes must remain unchanged for unrelated cases.

### What worked

The earlier workspace has published raw observations, the genuine oversized assignment and a positive storage control. `git diff --stat d088918..HEAD -- ':!ttmp/'` in the new worktree returned no changed production files. The cold Gate plan reported no changed workspaces. The docmgr frontmatter and ticket doctor both passed.

### What didn't work

During initial reading, `rg -n 'catch \(|throw Error|LispFault' apps/common-lisp/src/world/{calls,foreign,platform,session}.ts |head -28` reported `rg: apps/common-lisp/src/world/calls.ts: No such file or directory (os error 2)` and `rg: apps/common-lisp/src/world/foreign.ts: No such file or directory (os error 2)`. The actual synchronous service is `host-call.ts`. A status check aimed at the earlier running branch, `tail -1 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/96-memory-verdict.txt`, reported `tail: cannot open 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/96-memory-verdict.txt' for reading: No such file or directory` in this new worktree. I read it in `/tmp/ctk-cl-018-install` instead. A template edit initially retained only the first 16 metadata lines. Inspection showed the closing delimiter was line 17. I restored the delimiter before validating.

### What I learned

Arbitrary direct Heap operations and image bootstrap need the host failure. Inside the machine, the same configured budget is a precise implementation-owned decision after compaction. We can identify that decision without classifying JavaScript exception messages. The collector's `usedWords + reclaimedWords` gives the cumulative number of words successfully allocated, including object headers. A pair of snapshots can measure the cost of a recovery path even if it collects.

### What was tricky to build

The existing condition service normally allocates a record. Shipping the same call at zero ordinary space could fail during recovery. The current design starts from an already established condition in a temporary persistent owner, plus measured words of the finite hard limit held back from normal work.

### What warrants a second pair of eyes

Check restoration order. The initial host services exist before `restoreImage` installs the saved names and conditions. New emergency support must be established for the final world and released by its owning session.

### What should be done in the future

Complete the design, measure the actual reserve using ticket-only code on the unchanged compiler, and send the measured guide to the coordinator. Do not change production until the requested review and reMarkable upload.

### Code review instructions

Read the CL-018 [pressure experiment](../../../15/CTK-CL-018--common-lisp-release-qualification/scripts/92-recovery.mjs) with `heap.ts`, `machine.ts`, `conditions.ts` and `condition-classes.ts`.

### Technical details

```sh
git worktree add -b ctk-cl/019-storage /tmp/ctk-cl-019-storage 8df03f6
docmgr ticket create --ticket CTK-CL-019 --title "Recoverable Common Lisp heap pressure" --topics frontend,testing
docmgr doc add --ticket CTK-CL-019 --doc-type design-doc --title "Bounded allocation, condition delivery and recovery in the Common Lisp runtime" && docmgr doc add --ticket CTK-CL-019 --doc-type log --title "Heap pressure and recovery implementation diary"
docmgr task add --ticket CTK-CL-019 --text 'Trace arena preflight, collection, dispatch and control transfer at 8df03f6' && docmgr task add --ticket CTK-CL-019 --text 'Document the recovery contract, alternatives, resource accounting and implementation sequence' && docmgr task add --ticket CTK-CL-019 --text 'Measure actual handler and cleanup demand, unhandled diagnostics and ordinary call controls' && docmgr task add --ticket CTK-CL-019 --text 'Review the measured design before production changes and upload the guide to reMarkable' && docmgr task add --ticket CTK-CL-019 --text 'Implement bounded recovery through the live Lisp condition and control services' && docmgr task add --ticket CTK-CL-019 --text 'Cover dynamic exits, native service points, argument construction, nested pressure and restoration' && docmgr task add --ticket CTK-CL-019 --text 'Run focused and checkpoint Gate profiles, publish the actual supported envelope and limits' && docmgr task add --ticket CTK-CL-019 --text 'Complete the diary, report and coordinator handoff'
npm ci --offline --ignore-scripts --no-fund --no-audit && npm run -s gate -- plan test --base 8df03f6
docmgr task check --ticket CTK-CL-019 --id 5xrq
docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/index.md --suggest-fixes && docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md --suggest-fixes && docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/log/01-heap-pressure-and-recovery-implementation-diary.md --suggest-fixes && docmgr doctor --ticket CTK-CL-019 --fail-on error
```

## Step 2 — Specify bounded delivery, lifetime and rearming

The first design now covers the allocation and control path, a concrete two-handler control, the emergency record and a method for measuring demand before choosing the allowance. The compiler remains unchanged.

### Prompt Context

Continuing the request in [Step 1](#step-1--locate-the-reservation-and-condition-boundaries).

### What I did

Read both branches in `Machine.drive` and followed `Crossing.transfer` through `unwind` and `pending`. Traced the handler and restart expansion back to the selected action closure. Linked the key owners in the guide and checked all relative links.

### Why

A local return inside the handler or cleanup does not prove the escaped transfer reached its destination. A conservative one-shot recovery would also reject a later unrelated operation in the same drive.

### What worked

The existing transfer object retains its identity across synchronous calls and protected cleanup. The existing counters support cumulative word accounting even across a moving collection.

### What didn't work

No failures observed in this step.

### What I learned

The guard can rearm at a known nonlocal destination after confirming that a measured continuation and another reserve both fit. This allows the common case of two independent handlers to work without guessing when an arbitrary clause ends.

### What was tricky to build

Keep guard eligibility separate from packet ownership. `pending` roots the packet. The rearming observation should retain only the identity necessary to recognize the selected exit.

### What warrants a second pair of eyes

The bound must be justified by measurements of the actual handlers. In particular, measure rest arguments and selected thunk execution after the first exit.

### What should be done in the future

Run the ticket-only accounting probes, then complete the guide with their results and request review before touching production.

### Code review instructions

Start with the supported execution domain and the two state diagrams. Check the `2 × B` criterion against the continuation obligations. Verify that `M` is still a hard cap.

### Technical details

```sh
docmgr doc relate --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md --file-note 'apps/common-lisp/src/world/heap.ts:Header charging, in-flight roots and the existing physical ceiling' --file-note 'apps/common-lisp/src/world/machine.ts:Fault classification, active roots and pending control transfer' --file-note 'apps/common-lisp/src/world/conditions.ts:Ordinary signal, debugger and condition construction' --file-note 'apps/common-lisp/src/world/condition-classes.ts:Allocate the standard storage condition record' --file-note 'apps/common-lisp/src/world/session.ts:Cold and restored initialization, result ownership and close' --file-note 'apps/common-lisp/src/world/recovery-macros.ts:Handler and restart expansion selects an action before unwinding' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/92-recovery.mjs:Original CL-018 host-only refusal and preflight comparison'
docmgr task check --ticket CTK-CL-019 --id ii8x && docmgr changelog update --ticket CTK-CL-019 --entry 'Trace the existing allocation boundary and specify bounded recovery, nonlocal exits and the preimplementation accounting experiment.'
python3 - <<'PY'
from pathlib import Path
import re
for d in [Path('ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md'),Path('ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/index.md')]:
    links=re.findall(r'\]\(([^)]+)\)',d.read_text())
    print(d.name,len(links))
    for link in links:
        if not (d.parent/link).exists(): print("missing",link)
PY
docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/index.md --suggest-fixes && docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md --suggest-fixes && docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/log/01-heap-pressure-and-recovery-implementation-diary.md --suggest-fixes && docmgr doctor --ticket CTK-CL-019 --fail-on error
```
