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

## Step 3 — Measure the recovery path on an unchanged compiler

The initial design is `336bba9`. The first measurements now justify a candidate 44-word allowance. They also show why a single preconstructed record does not solve recovery at a full live heap.

### Prompt Context

Continuing the request in [Step 1](#step-1--locate-the-reservation-and-condition-boundaries).

### What I did

Added `01-probe` for the charging equation and existing condition hierarchy, `02-demand` for complete recovery paths, and `03-before` for a finite arena padded at a live service call. Kept the historical negative test in its own Gate file so the later implementation never inherits its expectation of failure.

### Why

A case with hundreds of words still free cannot distinguish a viable recovery strategy from one that attempts allocation at a full physical limit. The original CL-018 oversize test and this new exact-boundary test are both needed.

### What worked

Gate on local x64 passed the probe, demand and before suites. Both checks modes entered the VM and native paths. The 96 demand rows included collection stress. A successful cleanup cost six words. Exact handling cost 29 with a prepared condition and 37 with preflight. The longest restart, callback and debugger paths cost 36 and 44 respectively.

### What didn't work

The expected negative control at 8,192 live words returned `02-demand.lisp:1274: heap word limit exceeded` three times with no installed cleanup witness. `03-before.mjs` was run by the exact `cl/storage-before` command below. The third trial reached the handler with zero additional words charged but could not run its allocating body. The other tests passed.

### What I learned

The failing source position is the cleanup's `(list *place* :cleanup)`. Without the pre-handler marks the final diagnostic would hide the difference between a failed dispatch and a successful entry into an underprovisioned handler.

### What was tricky to build

Retain the padding only after the protected dynamic bindings are active and collect it before verifying the target. Release it in a host finally after the submission. Calculate end charges before the snapshot call or Lisp printing can change counters.

### What warrants a second pair of eyes

The 44-word figure is an upper bound for the tested work, not a minimum required live set. Keeping this distinction explicit is more useful than tuning the allowance to the smallest passing value.

### What should be done in the future

Collect the identical hardware profiles in r9274 and r9279 before finalizing the guide. The application and toolkit sources are untouched.

### Code review instructions

Inspect `sources/23-before-local.txt` for the full, declining and successful controls. Then compare `sources/21-demand-local.txt` with the prepared and preflight paths in `scripts/02-demand.lisp`.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/70-pressure.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/storage-probe; npm run -s gate -- unlink 70-pressure.local.ts
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/70-pressure.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/storage-demand; npm run -s gate -- unlink 70-pressure.local.ts
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/70-pressure.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --detach --base 8df03f6 --no-supersede --suites cl/storage-probe,cl/storage-demand; npm run -s gate -- unlink 70-pressure.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r9274
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/71-before.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/storage-before; npm run -s gate -- unlink 71-before.local.ts
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/71-before.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --detach --base 8df03f6 --no-supersede --suites cl/storage-before; npm run -s gate -- unlink 71-before.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r9279
docmgr doc relate --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/01-probe.mjs:Trace five charged words and check exact class and parent dispatch' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/02-demand.lisp:Twelve protected paths including caller, handler, restart, debugger and host callback' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/02-demand.mjs:Measure charged words across moving collection and controlled exits' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/03-before.mjs:Historical full-heap and preallocated-record controls' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/70-pressure.ts:Reproducible demand and accounting requests' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/71-before.ts:Historical negative control only'
docmgr changelog update --ticket CTK-CL-019 --entry 'Measure cumulative recovery allocation on the unchanged VM and native engines. Reproduce an actual full live heap and show why preallocating a condition alone fails.'
docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/index.md --suggest-fixes && docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md --suggest-fixes && docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/log/01-heap-pressure-and-recovery-implementation-diary.md --suggest-fixes && docmgr doctor --ticket CTK-CL-019 --fail-on error
```

## Step 4 — Find a literal-construction boundary that masks pressure

Commit `1466e79` contains the original accounting and exact-boundary controls. A separate audit of local exception translators found a problem that requires a reader test. Both x64 worker jobs in r9274 now pass.

### Prompt Context

Continuing the request in [Step 1](#step-1--locate-the-reservation-and-condition-boundaries).

### What I did

Checked the reader literal wrapper, path and file services, the host callback lease and machine escape boundary. Built a hexadecimal literal taking 46 words, verified its exact value without pressure, then read it under an active Lisp handler with only 44 words free. Coordinated reader and condition-service ownership with the CL-020 and CL-021 agents.

### Why

The reader turns construction errors into syntax diagnostics, and the intended `LispFault` is an Error. Losing its identity would silently bypass the storage handler even after changing the allocator.

### What worked

The corrected x64 probe passed on both engines and checks settings. Every original call returned `READER-ERROR` and charged eight words. This result is the historical expectation that must change. Jobs j9275 and j9277 passed on uu. The 96 hardware demand rows agreed with the 44-word allowance measured locally.

### What didn't work

The first source search used an unmatched shell glob and produced `zsh:1: no matches found: apps/common-lisp/src/world/numeric*.ts`. A later guess gave `rg: apps/common-lisp/src/world/reading.ts: IO error for operation on apps/common-lisp/src/world/reading.ts: No such file or directory (os error 2)`. Searching for `class Reading` located `read.ts`. The first Gate probe failed with `Error: expected an indexed object` at `Heap.indexed`, `heap.ts:310:40`, when `04-reader.mjs:15:23` called `heap.length(n)` for a raw integer. The failed [job log](../sources/25-reader-local.txt) is preserved.

### What I learned

The public indexed-object accessor deliberately excludes raw limbs. Constructing the same numeric value again and subtracting the existing charge counters verifies its actual representation cost without relying on an internal accessor.

### What was tricky to build

Keep the entire literal in a complete input stream before retaining the pad. Otherwise the probe can hit a setup allocation instead of `Reader.literal`.

### What warrants a second pair of eyes

The reader fix must allow typed storage conditions to propagate while keeping malformed local literals on their ordinary reader path.

### What should be done in the future

Attach the remaining hardware observations when the scheduler completes. Ask the coordinator to review and deliver the guide before production edits.

### Code review instructions

Read the historical `04-reader.mjs` and `04-reader.lisp` together. Check that normal construction verifies the exact power of two and that the pressure test keeps the handler live inside READ.

### Technical details

```sh
rg -n 'catch\s*(\([^)]*\)\s*)?\{' apps/common-lisp/src/world/{arrays,primitives,world,conditions,machine,types,image,sequence*,numeric*,hash*,callbacks,streams}.ts |head -39; sed -n '1,136p' apps/common-lisp/test/heap.test.ts
rg -n 'catch\s*(\([^)]*\)\s*)?\{' apps/common-lisp/src/world/ --glob '*.ts' | sed 's@apps/common-lisp/src/world/@@' |head -84
sed -n '220,242p' apps/common-lisp/src/world/heap.ts; rg -n 'function rational|rational\(' apps/common-lisp/src/world/reader.ts; sed -n '585,629p' apps/common-lisp/src/world/reader.ts; rg -n 'READ\b|reader\(' apps/common-lisp/src/world/reading.ts |head -24; rg -n 'close\(|new (Reader|Input)|next\(' apps/common-lisp/src/world/reading.ts | head -18
rg -n 'class Reading|\.define\(.READ.' apps/common-lisp/src/world/ --glob '*.ts' | head -20
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/71-before.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/storage-literal; npm run -s gate -- unlink 71-before.local.ts
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/71-before.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/storage-literal; npm run -s gate -- unlink 71-before.local.ts
docmgr doc relate --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md --file-note 'apps/common-lisp/src/world/reader.ts:Literal error translation must preserve active storage refusals' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/04-reader.mjs:Valid 46-word integer classified as a reader error with 44 free words' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/26-reader-local.txt:Preimplementation VM and native observations with checks off and on'
docmgr changelog update --ticket CTK-CL-019 --entry 'Demonstrate that the current reader reports an oversized but valid bignum as READ failure. Add a separate regression for active literal construction.'
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate explain r9274; ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate explain r9279
for suite in storage-probe storage-demand; do ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9274 cl/$suite@x64 --tail 150; done
docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/index.md --suggest-fixes && docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md --suggest-fixes && docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/log/01-heap-pressure-and-recovery-implementation-diary.md --suggest-fixes && docmgr doctor --ticket CTK-CL-019 --fail-on error
```

## Step 5 — Protect the measured allowance inside the hard ceiling

The coordinator reviewed design commit `828c0e1`, uploaded it to reMarkable and verified the remote listing before authorizing production changes. The first two commands below were run by the coordinator from the main worktree. This step changes the arena and its focused tests.

### Prompt Context

Continuing the request in [Step 1](#step-1--locate-the-reservation-and-condition-boundaries).

### What I did

Introduced a single internal reservation on `Heap`. The normal ceiling triggers the existing compact-and-protect path even when the backing store has spare capacity. Persistent pressure opens the allowance before raising the supplied refusal. The original `maxWords` check remains the hard ceiling. Added focused tests for in-flight strong, repeated and weak inputs, exact charging, a full allowance and lazy rearming.

### Why

A vector can exhaust ordinary space when a backing array still has capacity. Checking only backing growth misses that case. The existing collector already knows how to trace inputs under construction, so both limits use it.

### What worked

Gate r9274 passed all four jobs. Sixteen worker profiles had identical charges on each of twelve measured paths, including 44 words for all three longest paths. The focused local type check and 18 heap tests in each checks mode passed on the changed source.

### What didn't work

No failures observed in this step.

### What I learned

The test with a selected pair exercises the equality case. After removing a six-word pad, only the pending pair remains. Exactly one continuation and one new reserve fit, so a larger pending vector must trigger the ordinary refusal again.

### What was tricky to build

A phase that marks the possibility of rearming is distinct from having enough space to do it. The latter decision occurs at allocation after compaction has protected the inputs.

### What warrants a second pair of eyes

The reservation service is internal. It holds no Lisp words and must be installed exactly once for a synchronous outer drive. Nested execution shares the same state.

### What should be done in the future

Connect the reservation to the existing condition service and transfer destinations. Keep the emergency record alive only through its owning service.

### Code review instructions

Inspect `Heap.make` before handle publication and `heap.test.ts` at the three new boundary cases. Compare the hardware records in `sources/22-demand-*.txt`.

### Technical details

```sh
remarquee upload bundle /tmp/ctk-cl-019-storage/ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md --name "CTK-CL-019 Recovering from bounded heap pressure" --remote-dir "/ai/2026/12/16/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
remarquee cloud ls /ai/2026/12/16/Compiler-Toolkit/Common-Lisp | grep 019
docmgr task check --ticket CTK-CL-019 --id k8m4 && docmgr changelog update --ticket CTK-CL-019 --entry 'Coordinator reviewed 828c0e1 and verified the design guide in /ai/2026/12/16/Compiler-Toolkit/Common-Lisp on reMarkable before authorizing runtime changes.'
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/72-focused.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/storage-heap,typecheck/apps/common-lisp; npm run -s gate -- unlink 72-focused.local.ts
for suite in storage-probe storage-demand; do ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9274 cl/$suite@arm64 --tail 150; done
rg 'BOUND ' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/22-demand-{x64,arm64}.txt --no-filename | sed -r 's/.*"peak":([0-9]*),.*/\1/' |sort |uniq -c; rg 'DEMAND ' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/22-demand-{x64,arm64}.txt --no-filename | sed -r 's/.*"mode":"([^"]+)","source":"([^"]+)","total":([0-9]+),.*/\1 \2 \3/' |sort |uniq -c
docmgr doc relate --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/22-demand-x64.txt:Unchanged compiler on uu under 96 measured paths' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/22-demand-arm64.txt:Unchanged compiler on bling under 96 measured paths' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/22-verdict.txt:Independent Gate outcomes for both workers in r9274' --file-note 'apps/common-lisp/test/heap.test.ts:Compaction and exact-boundary reservation checks'
docmgr task check --ticket CTK-CL-019 --id t842 && docmgr changelog update --ticket CTK-CL-019 --entry 'All sixteen demand profiles reached the same peak of 44 charged words. Implement compaction before refusal and a single active reservation within the hard ceiling.'
docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/index.md --suggest-fixes && docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md --suggest-fixes && docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/log/01-heap-pressure-and-recovery-implementation-diary.md --suggest-fixes && docmgr doctor --ticket CTK-CL-019 --fail-on error
```

## Step 6 — Deliver bounded storage faults while dynamic recovery remains live

Commit `4051cc2` established arena ownership. This step integrates that single reservation with the machine, condition service and session lifecycle.

### Prompt Context

Continuing the request in [Step 1](#step-1--locate-the-reservation-and-condition-boundaries).

### What I did

Added `Conditions.prepareStorage`, called after library installation or image restoration, and released its temporary owner on close. Routed both machine fault boundaries through `dispatchFault`. Matched the transfer escaping delivery with its exact control destination to permit rearming. Preserved typed storage through `Reader.literal` and documented the budget. Added seven permanent test cases including restored user-held records and a direct debugger call.

### Why

User handlers, restart identity, dynamic scope, native service points and pending transfers already use one condition and control protocol. A classifier in the embedder would run too late. A second handler stack could not reliably reconstruct the same destination.

### What worked

The unchanged historical full-data request r9279 passed both worker jobs. Forty observations matched the initial x64 control. The changed local session suite passed seven cases in each mode plus the application type check. The adjacent six test files passed 82 cases in each mode.

### What didn't work

A local diagnostic pipeline that selected the most recent Gate job with `ls -t | head -1` printed `ls: write error: Broken pipe` when the consumer exited. The explicit job logs for da97ec-j2 and da97ec-j3 and the completed verdict confirmed success. No production or Gate failure occurred in this step.

### What I learned

The same prepared record can be delivered repeatedly, stored by user code and retained across GC. A fresh target condition after restoration has a different identity. Once a user global is cleared, its temporary runtime owner no longer contributes to the image live set, and close releases the last root.

### What was tricky to build

The ordinary error path can hit the protected threshold while constructing a type error. The machine permits one handoff to the distinguished pressure fault. A second hard-limit refusal during that delivery must unwind through the existing path.

### What warrants a second pair of eyes

Check transfer matching in `Machine.unwind` against a local catch in protected cleanup. A broad rearm on every block exit would mistakenly start a second delivery in the middle of the first one.

### What should be done in the future

Run the full constrained workload through VM and emitted native execution, including synchronous host callbacks, the historical declining handler and the active reader. Verify both ISAs and checkpoint.

### Code review instructions

Read `storage-pressure.test.ts` in order, followed by the two fault catch sites in `machine.ts`. The source changes are confined to the application. The public change is the passive `recoveryWords` description and the bounded session's behavior.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/72-focused.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/storage-session,typecheck/apps/common-lisp; npm run -s gate -- unlink 72-focused.local.ts
for arch in x64 arm64; do for suite in storage-before; do ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9279 cl/$suite@$arch --tail 36; done; done
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/72-focused.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/storage-regressions; npm run -s gate -- unlink 72-focused.local.ts
docmgr doc relate --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/24-before-hardware.txt:Historical zero-margin and measured-margin trials on both workers' --file-note 'apps/common-lisp/test/storage-pressure.test.ts:Permanent bounded session, reader, image and reentrancy regressions' --file-note 'apps/common-lisp/README.md:Embedding API and practical recovery limits'
docmgr changelog update --ticket CTK-CL-019 --entry 'Deliver bounded pressure through the live machine, protect pending exits, preserve typed reader refusals and rebuild the retained condition on restore.'
for job in da97ec-j2 da97ec-j3; do tail -42 /home/manuel/.cache/ctk-gate/gated/local-jobs/$job/log |cut -c1-184; done
docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/index.md --suggest-fixes && docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md --suggest-fixes && docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/log/01-heap-pressure-and-recovery-implementation-diary.md --suggest-fixes && docmgr doctor --ticket CTK-CL-019 --fail-on error
```

## Step 7 — Verify live recovery and controlled hard failure across both architectures

Revision `c07e5ea` is the runtime under qualification. Gate r9459 and r9473 passed twelve hardware jobs. The full checkpoint r9296 is a separate request and is still running.

### Prompt Context

Continuing the request in [Step 1](#step-1--locate-the-reservation-and-condition-boundaries).

### What I did

Moved the shared driver into `exercise.mjs`, keeping the original Lisp scripts and allocation marks. Added a real near-full drive for empty vectors, partial rest-list allocation and secondary faults. Replayed the earlier CL-018 Lisp sources with updated expectations. Added a hard exhaustion control on the handler path and on the cleanup path. Qualified and inspected all records with `09-assess.py` through Gate.

### Why

A prepared error on an unconstrained heap is a model of expected charge. The direct comparison needs the same code on an arena whose ordinary capacity is entirely occupied. The separate hard control proves that delivery cannot keep borrowing space past the limit.

### What worked

The first local runs passed. Gate r9459 passed ten jobs and r9473 passed two. The record reader verified 288 constrained calls, 96 completed destination transfers and 32 hard-limit failures. The post-refusal maximum was 36 words. Charges never crossed the 44-word allowance. All eight valid reader cases now report `STORAGE-CONDITION` and every legacy witness reflects the updated signal count.

### What didn't work

The relative-link inventory initially printed `missing ../../../../../../apps/common-lisp/README.md#recovering-from-a-bounded-lisp-heap` because it treated the fragment as part of the filename. Splitting off the fragment and checking the actual heading confirmed the link. All runtime requests passed.

### What I learned

The largest sampled occupancy was 8,168 of 8,192 words in ordinary execution. The forced-collection schedule reduced it to 8,162. The total charged words account for the full cost even when some temporary garbage is already gone.

### What was tricky to build

The hard cleanup can release its original padding and run an unrelated local catch. It must still be able to allocate through the last physical word. The original selected exit remains pending at that point.

### What warrants a second pair of eyes

The driver uses a named host callback to observe the pending packet. Check the host callback lease and the exact identity of the selected exit before generalizing this result to another calling convention.

### What should be done in the future

Measure the ordinary cost of the new branch and the explicit bounded policy separately. Keep the two baseline revisions and both budget modes distinct. Collect the full checkpoint when ready.

### Code review instructions

Start with `sources/40-records-local.txt`. Compare the retained historical state in `sources/34-hardware-raw.txt` with the destination sequence and full physical occupancy in `sources/36-exits-raw.txt`.

### Technical details

```sh
npm run -s gate -- plan checkpoint --base 8df03f6 | tail -15
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base 8df03f6 --no-supersede --detach
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r9296
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/70-pressure.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/storage-demand,cl/storage-full; npm run -s gate -- unlink 70-pressure.local.ts
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/70-pressure.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/storage-literal,cl/storage-historical; npm run -s gate -- unlink 70-pressure.local.ts
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/70-pressure.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --detach --base 8df03f6 --no-supersede --suites cl/storage-probe,cl/storage-demand,cl/storage-full,cl/storage-literal,cl/storage-historical; npm run -s gate -- unlink 70-pressure.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r9459
for arch in x64 arm64; do for suite in storage-probe storage-demand storage-full storage-literal storage-historical; do ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9459 cl/$suite@$arch --tail 220; done; done
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/70-pressure.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/storage-exits; npm run -s gate -- unlink 70-pressure.local.ts
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/70-pressure.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --detach --base 8df03f6 --no-supersede --suites cl/storage-exits; npm run -s gate -- unlink 70-pressure.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r9473
for arch in x64 arm64; do for suite in storage-exits; do ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9473 cl/$suite@$arch --tail 68; done; done
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/74-records.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/storage-records; npm run -s gate -- unlink 74-records.local.ts
docmgr doc relate --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/exercise.mjs:Shared marks for prepared and physically constrained recovery' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/06-historical.mjs:New assertions for unchanged CL-018 budget and preflight fixtures' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/07-exits.mjs:Hard-failure and repeated rearming controls' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/34-hardware-raw.txt:288 constrained runtime rows and matching controls on two hardware workers' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/36-exits-raw.txt:128 exit and nested-exhaustion attempts on both workers' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/40-records-local.txt:Verified comparison of every backend, collection schedule and trigger'
docmgr task check --ticket CTK-CL-019 --id z4pl && docmgr task check --ticket CTK-CL-019 --id p6pv && docmgr changelog update --ticket CTK-CL-019 --entry 'r9459 and r9473 passed 12 jobs on both workers. Account for 288 constrained recoveries and 128 rearm or hard-failure attempts in the archived record review.'
python3 - <<'PY'
from pathlib import Path
import re
for d in [Path('ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md'),Path('ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/index.md')]:
    links=re.findall(r'\]\(([^)]+)\)',d.read_text())
    print(d.name,len(links))
    for link in links:
        if not (d.parent/link).exists(): print("missing",link)
PY
python3 - <<'PY'
from pathlib import Path
import re
for d in [Path('ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md'),Path('ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/index.md')]:
    links=re.findall(r'\]\(([^)]+)\)',d.read_text())
    print(d.name,len(links))
    for link in links:
        if not (d.parent/link.split('#',1)[0]).exists(): print("missing",link)
PY
rg -n '^### Recovering from a bounded Lisp heap' apps/common-lisp/README.md
docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/index.md --suggest-fixes && docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md --suggest-fixes && docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/log/01-heap-pressure-and-recovery-implementation-diary.md --suggest-fixes && docmgr doctor --ticket CTK-CL-019 --fail-on error
```

## Step 8 — Prepare an isolated ordinary-allocation comparison

The complete constrained evidence is `f9e8fda`. The coordinator requested a separate quantitative check for the cost of adding a reservation test and enabling the bounded service. This step prepares the timing study. No local timing data were collected.

### Prompt Context

Continuing the request in [Step 1](#step-1--locate-the-reservation-and-condition-boundaries).

### What I did

Reused the CL-015 source kernels. Derived two package digests from `git archive` and a reverse patch touching only the application's five changed source files. Built an isolated package consumer per variant and checked the public import path. Added a driver for ordinary direct CONS calls, a nonallocating loop and a list workload. Registered a staging check and eight independent version, budget and backend checks.

### Why

Toggling the policy in a single session would share runtime state. Two unrelated requests for the two revisions would also expose the comparison to different scheduling and clock conditions. Separate processes in balanced order within one timed request let each variant occupy each position once.

### What worked

The minimal staging probe verified both 148-file source inventories, loaded their public modules, obtained checksum 32,640 in each engine, and observed 256 list allocations versus zero charged objects in the arithmetic loop. The first set of nine local Gate checks passed. The final driver also emits an explicit fingerprint binding every timed variant to its precise scripts, source digest and workload. The qualified worker request is r9501.

### What didn't work

A source lookup printed `rg: tools/gate/src/toolchain.ts: No such file or directory (os error 2)`. The toolchain declarations live in `tools/gate/types.ts` and `tools/gate/agent.ts`. The ordinary workspace tool list and explicit SHA-256 inventory cover the comparison inputs.

### What I learned

Live data from a single current list could already exceed half the pilot capacity, which is relevant to arena doubling. The worker therefore starts with the next ordinary capacity and verifies that it stays fixed. Each budgeted version has a cap one further growth step away.

### What was tricky to build

Use a stable ordering and one common repetition count per backend and workload. The exact original graph is reconstructed only inside a temporary comparison root. Neither runtime imports an alternative implementation from the application.

### What warrants a second pair of eyes

The benchmark includes the cost of `Session.call` and checking the result. The standalone host CONS case is per primitive call, while the loop cases include all 256 inputs per invocation.

### What should be done in the future

Wait for the qualified uu fingerprints, then submit the timed command through `tools/bench/uu.sh`. Compare the observed fingerprints, charged words and actual invocations before interpreting ratios.

### Code review instructions

Review `gate/73-compare.ts` and `scripts/08-timing/runner.py`. Check the four balanced orders and the digest inputs. Run `python3 scripts/08-timing/sources.py` from the ticket only to regenerate the two historical manifests, in a checkout containing the source revisions.

### Technical details

```sh
sed -n '17,49p' ttmp/2026/12/15/CTK-CL-015*/scripts/47-input.lisp; cat .gate.d/lib.ts |rg -n 'NATIVE_TOOLS|TOOL|git' |head -16; sed -n '1,92p' ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/81-roots.mjs; rg -n 'patch|\bgit\b' tools/gate/src/{inputs,toolchain}.ts |head -12; rg -n '^.*\$\(' ttmp/2026/12/15/CTK-CL-017*/scripts/39h-runs.py |head
rg -n 'type Tool\b|interface Toolchain\b|const TOOLS\b|toolchain\(' tools/gate |head -9
python3 ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/08-sources.py && cat ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/08-sources.json && wc -lc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/08-before.patch
mkdir -p ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/08-timing/ && mv ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/08-sources.py ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/08-timing/sources.py && mv ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/08-before.patch ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/08-timing/before.patch && mv ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/08-sources.json ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/08-timing/sources.json
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/73-compare.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/storage-stage; npm run -s gate -- unlink 73-compare.local.ts
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/73-compare.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/storage-stage,cl/storage-check-a-vm,cl/storage-check-a-native,cl/storage-check-b-vm,cl/storage-check-b-native,cl/storage-check-c-vm,cl/storage-check-c-native,cl/storage-check-d-vm,cl/storage-check-d-native; npm run -s gate -- unlink 73-compare.local.ts
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/73-compare.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --detach --base 8df03f6 --no-supersede --suites cl/storage-stage,cl/storage-check-a-vm,cl/storage-check-a-native,cl/storage-check-b-vm,cl/storage-check-b-native,cl/storage-check-c-vm,cl/storage-check-c-native,cl/storage-check-d-vm,cl/storage-check-d-native; npm run -s gate -- unlink 73-compare.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r9501
docmgr doc relate --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/73-compare.ts:Check each ordinary workload independently before measuring' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/08-timing/sources.py:Pin the two source revisions by independently generated digests' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/08-timing/runner.py:Balanced order and exact fingerprint for each worker' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/08-timing/worker.mjs:Use the real Lisp kernels and the direct CONS primitive' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/37-stage-local.txt:Verify imports, occupancy and the charged words used for the cost model'
docmgr changelog update --ticket CTK-CL-019 --entry 'Pin isolated before and candidate app graphs, qualify the staged public imports and register independent ordinary workload fingerprints for uu timing.'
docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/index.md --suggest-fixes && docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md --suggest-fixes && docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/log/01-heap-pressure-and-recovery-implementation-diary.md --suggest-fixes && docmgr doctor --ticket CTK-CL-019 --fail-on error
```

## Step 9 — Checkpoint the runtime and audit the short allocation samples

The ordinary measurement driver is `120ed7b`. The full checkpoint on the application at `c07e5ea` passed 366 of 366 items across the workers. That evidence covers the production code. The measurement work changes only this ticket.

### Prompt Context

Continuing the request in [Step 1](#step-1--locate-the-reservation-and-condition-boundaries).

### What I did

Collected r9296 and the nine independent qualification jobs in r9501, then submitted r9517 through the timing wrapper on uu. Added `cl/storage-costs` to check the chronology, source digests, fingerprints, exact charges, checksums and native executions of every record. Saved the raw worker and timing rows with the derived report.

### Why

The new guard participates in every ordinary reservation. Separate the effect of the candidate implementation on old code from the effect of setting an explicit hard limit.

### What worked

The checkpoint included 807 Common Lisp tests per checks mode on both workers, 56 Workbench tests per mode on x64 and both x64 typechecks. All 390 timing rows matched the eight independently qualified fingerprints. Counter behavior matched across configurations. In each physical worker group, the first, warm and measured batches were separated.

### What didn't work

There was no gate failure. The single warm-up failed to establish a stable estimate. All twenty paired effects changed sign. The native list sample took roughly 1.4 times its warm-up even though all measured batches lasted at least 100 ms. The scheduler reported `the server runs gate code b24aba9e4bbc; this tree's tools/gate is f00d4eacdefd`. The branch retained the server’s recorded verdict and exact configuration. The first metadata check joined a here-document terminator and an additional command on one line. Python read the directory name and reported `SyntaxError: leading zeros in decimal integer literals are not permitted; use an 0o prefix for octal integers`. Retried with a newline after the terminator.

### What I learned

In the brief VM list workload, enabling the new finite allowance varied from −7.27% to +2.81%. The controls also varied. An isolated median should not be interpreted as a product speedup.

### What was tricky to build

The scheduler’s state text includes a single trailing space after the last CPU percentage. Original SHA-256 `68c1e6afd5013ecc642e4f275f56431f1657641063fbc148e92e77461c62d0da`. Removed that trailing space only. All timing JSONL records are unchanged.

### What warrants a second pair of eyes

Review the balanced order and distinguish per-call and per-kernel costs. The CPU and wall ratios were similar. The run did not establish that Node had finished optimizing the worker.

### What should be done in the future

Measure six equal batches in the same fresh process after the first invocation and warm-up. Compare an early and late median of three using fresh fingerprints. Preserve the shorter run as an independent result.

### Code review instructions

Read `sources/31-verdict.txt` and `sources/42-costs-local.txt`, then inspect the checks in `scripts/10-costs.py`. The reference guide contains the numerical interpretation and follow-up design.

### Technical details

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base 8df03f6 --no-supersede --detach
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r9296
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/73-compare.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --detach --base 8df03f6 --no-supersede --suites cl/storage-stage,cl/storage-check-a-vm,cl/storage-check-a-native,cl/storage-check-b-vm,cl/storage-check-b-native,cl/storage-check-c-vm,cl/storage-check-c-native,cl/storage-check-d-vm,cl/storage-check-d-native; npm run -s gate -- unlink 73-compare.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r9501
for suite in storage-stage storage-check-a-vm storage-check-a-native storage-check-b-vm storage-check-b-native storage-check-c-vm storage-check-c-native storage-check-d-vm storage-check-d-native; do ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9501 cl/$suite@x64 --tail 30; done
rg -o '"fingerprint": "[0-9a-f]{64}"' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/39-workers-raw.txt |sort|uniq -c; rg -c '^r9501 ' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/39-workers-raw.txt
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/73-compare.ts && PATH="/tmp/ctk-cl-019-storage/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-019-storage/ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources tools/bench/uu.sh cl19-ordinary-120ed7b; npm run -s gate -- unlink 73-compare.local.ts
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/75-costs.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/storage-costs; npm run -s gate -- unlink 75-costs.local.ts
sha256sum ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-ordinary-120ed7b.state.txt && sed -i 's/ *$//' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-ordinary-120ed7b.state.txt
docmgr doc relate --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/31-verdict.txt:Full production branch checkpoint on both workers' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/39-workers-raw.txt:Unclocked evidence for each separately fingerprinted comparison' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-ordinary-120ed7b.jsonl:Paired ordinary allocation timing on uu' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/10-costs.py:Validate fingerprints and counters then compute per-round ratios' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/42-costs-local.txt:Short-batch differences and warm-up sensitivity'
docmgr changelog update --ticket CTK-CL-019 --entry 'Checkpoint r9296 passed 366 items and timed request r9517 matched all eight qualified fingerprints. Record the mixed-sign short-batch results and design repeated sampling.'
# Failed here-document command
python3 - <<'PY'
from pathlib import Path
import re
for d in [Path('ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md'),Path('ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/index.md')]:
    links=re.findall(r'\]\(([^)]+)\)',d.read_text())
    print(d.name,len(links))
    for link in links:
        if not (d.parent/link.split('#',1)[0]).exists(): print("missing",link)
PY && docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/index.md --suggest-fixes && docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md --suggest-fixes && docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/log/01-heap-pressure-and-recovery-implementation-diary.md --suggest-fixes && docmgr doctor --ticket CTK-CL-019 --fail-on error
# Corrected
python3 - <<'PY'
from pathlib import Path
import re
for d in [Path('ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md'),Path('ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/index.md')]:
    links=re.findall(r'\]\(([^)]+)\)',d.read_text())
    print(d.name,len(links))
    for link in links:
        if not (d.parent/link.split('#',1)[0]).exists(): print("missing",link)
PY
docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/index.md --suggest-fixes && docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md --suggest-fixes && docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/log/01-heap-pressure-and-recovery-implementation-diary.md --suggest-fixes && docmgr doctor --ticket CTK-CL-019 --fail-on error
```

## Step 10 — Check the actual job identity before repeating timings

Short-batch evidence and the repeated-batch design are in `0fa140f`. Added two groups of three measured samples. A previous verdict surfaced even though the measured workload changed.

### Prompt Context

Continuing the request in [Step 1](#step-1--locate-the-reservation-and-condition-boundaries).

### What I did

Inspected the recorded job identifiers and phase names. Added the full workload digest to each job definition and its independent check in the Python worker. Ran the stage, baseline VM and candidate native probes locally. Submitted the complete nine checks on uu.

### Why

The name of the test and a passing verdict cannot establish which version of a script was executed. At this branch’s base, the Gate tree index excludes files below `ttmp/` and its job definition hashes the supplied command.

### What worked

The new driver emits `sample-1` through `sample-6`. Three local jobs passed with matching content digests between the configuration and received files. The first timing was already verified against its own source and driver fingerprints.

### What didn't work

Request r9523 completed with `9 items, 0 run, 0 shared, 9 already proven`. The logs were for the earlier j9502–j9510 and contained `sample` from the shorter comparison. Excluded these from the repeated-batch qualification. During source discovery, zsh printed `zsh:1: no matches found: /home/manuel/*/go-go-parc`. The vault path is explicit in the writing skill. The source search printed `rg: tools/gate/src/index.ts: No such file or directory (os error 2)`. The relevant implementation lives in tools/gate/cache.ts and tools/gate/src/inputs.ts. The post-probe glob `ls .gate.d/73*.local.ts` returned `zsh:1: no matches found: .gate.d/73*.local.ts`, consistent with the successful unlink.

### What I learned

The coordinator identified a later client fix for inert files in RET7. This isolated comparison uses the old branch and its explicit digest.

### What was tricky to build

The command pin covers the driver, fixture, timing wrapper and CPU calibration program. The separate per-worker digest covers the runtime inventory, actual fixture, driver, backend and budget. The two serve different checks.

### What warrants a second pair of eyes

Inspect `scripts/08-timing/measure.sh` for the positions of all five arguments in the timed subprocess and verify the job pin matches the qualification command.

### What should be done in the future

Retrieve r9524 and inspect all the individual fingerprints and phase names. Submit the timing only after the checks pass on the new driver.

### Code review instructions

Compare `sources/43-verdict.txt` with `sources/44-pin-local.txt`. Read `gate/73-compare.ts` and `scripts/08-timing/sources.py` together.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/73-compare.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --detach --base 8df03f6 --no-supersede --suites cl/storage-stage,cl/storage-check-a-vm,cl/storage-check-a-native,cl/storage-check-b-vm,cl/storage-check-b-native,cl/storage-check-c-vm,cl/storage-check-c-native,cl/storage-check-d-vm,cl/storage-check-d-native; npm run -s gate -- unlink 73-compare.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r9523
for suite in storage-stage storage-check-a-vm storage-check-a-native storage-check-b-vm storage-check-b-native storage-check-c-vm storage-check-c-native storage-check-d-vm storage-check-d-native; do ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9523 cl/$suite@x64 --tail 42; done
ls -d /home/manuel/*/go-go-parc /home/manuel/go-go-parc /home/manuel/code/wesen/go-go-golems/go-go-parc /home/manuel/Obsidian/go-go-parc 2>/dev/null || true
rg -n "ticket|ttmp|fingerprint|match\\(" tools/gate/{inputs.ts,src/inputs.ts,src/index.ts,docs/user-guide.md} |head -58
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/73-compare.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/storage-stage,cl/storage-check-a-vm,cl/storage-check-d-native; npm run -s gate -- unlink 73-compare.local.ts
ls .gate.d/73*.local.ts
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/73-compare.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --detach --base 8df03f6 --no-supersede --suites cl/storage-stage,cl/storage-check-a-vm,cl/storage-check-a-native,cl/storage-check-b-vm,cl/storage-check-b-native,cl/storage-check-c-vm,cl/storage-check-c-native,cl/storage-check-d-vm,cl/storage-check-d-native; npm run -s gate -- unlink 73-compare.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r9524
docmgr changelog update --ticket CTK-CL-019 --entry 'Detect stale pre-RET7 ticket fingerprints in r9523. Pin the workload in the Gate command, verify its received bytes and prepare independent repeated-batch probes.'
```

Request r9524 passed with nine fresh jobs. Retrieved the raw logs before freezing the repeated driver. All eight fingerprints differ from the previous eight. The six sample labels each occur twenty times, along with twenty first and twenty warm batches.

```sh
for suite in storage-stage storage-check-a-vm storage-check-a-native storage-check-b-vm storage-check-b-native storage-check-c-vm storage-check-c-native storage-check-d-vm storage-check-d-native; do ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9524 cl/$suite@x64 --tail 42; done
rg -o '"fingerprint": "[0-9a-f]{64}"' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/45-repeat-raw.txt |sort|uniq -c; rg -c '^r9524 ' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/45-repeat-raw.txt; rg -o '"phase": "[^"]+"' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/45-repeat-raw.txt |sort|uniq -c
```

## Step 11 — Compare late process behavior with the first measured batch

Pinned driver `ea0e106` ran on uu as r9535. Validated all 791 records against the fresh jobs before comparing the last three batches in each process.

### Prompt Context

Continuing the request in [Step 1](#step-1--locate-the-reservation-and-condition-boundaries).

### What I did

Extended `scripts/10-costs.py` to consume the short and repeated observations using their respective qualification records. Tested both through Gate. Audited each batch count, the median within a process, and the four paired changes between processes.

### Why

The first sample in the native list test was about 1.4 times the warm-up batch. Measuring the trend can reveal whether a one-batch timing is representative.

### What worked

The scheduler reserved CPU 15 and reported exit 0. The later three native list samples had median elapsed times of 0.77–0.81 times those of the first three, depending on the variant. All 160 unclocked observations and all 791 timed rows had the expected workload identities and exact counts.

### What didn't work

Every paired current budget comparison changed sign across rounds. A higher count would have been necessary to meet 100 ms for 77 of the VM list and 65 of the native list batches after earlier optimization. All observations remain in the data. No gate failed.

### What I learned

For direct host CONS calls with an explicit limit, all four late ratios of candidate to baseline were positive. This difference was smaller or reversed in the short measurement. The direct case has a distinct invocation pattern because it creates an outer drive per pair.

### What was tricky to build

Cumulative word charges match between variants, while the late medians have different scales from early batches. The original state file digest before stripping its trailing space was `6d6d4361ef655baa9f07e5654709fdd3d3162c16a685d05ab1a45a970f81adca`. Timing JSONL unchanged.

### What warrants a second pair of eyes

The history of sum and list operations in the same worker may affect the subsequent direct primitive case. The measurements alone do not isolate the cause.

### What should be done in the future

Separate the direct primitive from the preceding kernels. The fastest observed direct call determines a count of 4,096 groups of 256 calls per measured batch. Independently qualify each isolated worker.

### Code review instructions

Read `sources/47-late-local.txt` beside `sources/47-short-local.txt`. Verify the `D / B` direct CONS row separately from `D / C`.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/73-compare.ts && PATH="/tmp/ctk-cl-019-storage/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-019-storage/ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources tools/bench/uu.sh cl19-repeat-ea0e106; npm run -s gate -- unlink 73-compare.local.ts
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/75-costs.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/storage-costs,cl/storage-late; npm run -s gate -- unlink 75-costs.local.ts
sha256sum ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-repeat-ea0e106.state.txt && sed -i 's/ *$//' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-repeat-ea0e106.state.txt
docmgr doc relate --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/43-verdict.txt:Exclude the reused single-batch qualification at the historical Gate base' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/45-repeat-raw.txt:Qualify eight fresh fingerprints with six sample positions' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-repeat-ea0e106.jsonl:Balanced six-batch measurement on uu' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/47-late-local.txt:Check paired differences and early-versus-late drift'
docmgr changelog update --ticket CTK-CL-019 --entry 'Verify all 791 records from the repeated uu comparison r9535. Separate the mixed budget effect from the consistently slower finite direct-call result, and design a focused run.'
```

## Step 12 — Isolate the effect of a fresh drive per primitive call

The two full-application series and the targeted experiment design are in `faa2048`. Kept the earlier driver at `ea0e106` reproducible through its commit. Added the separate direct-only selection to the same worker and coordinator.

### Prompt Context

Continuing the request in [Step 1](#step-1--locate-the-reservation-and-condition-boundaries).

### What I did

Loaded the same application fixture but selected only CONS. Configured four distinct host checks for the two source versions and both choices of finite limit. Pinned every workload byte and verified the 32 untimed records before requesting measurement.

### Why

The original direct calls ran after arithmetic and list kernels in each process. Those prior executions change the history of the worker. Isolating the direct workload tests a more precise question about the effect of frequent new drives.

### What worked

The four local jobs and all four fresh jobs in r9693 passed. Every unclocked phase occurred four times, once per configuration. Four worker fingerprints shared the script and fixture pin `1225fbe42ef699a9a85497222359b5bcb7c82761b0be11a6d94b656b4b11e6ed`.

### What didn't work

No failures observed in this step.

### What I learned

The qualifying jobs establish identity and verify a single group of 256 applications in each phase. Timing at the prespecified higher count must still establish the actual cost and collection behavior.

### What was tricky to build

A host primitive call uses the ordinary application entry point and does not require emitted machine code. The explicit host profile checks zero native invocations.

### What warrants a second pair of eyes

The finite baseline also pays for the existing hard ceiling. Compare against both the old finite baseline and the new unlimited session.

### What should be done in the future

Request the long direct batches on uu via tools/bench/uu.sh and cross-check the resulting records against r9693.

### Code review instructions

Read the small selection in `gate/76-host.ts` alongside the shared `gate/73-compare.ts` and the worker in `scripts/08-timing`.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/76-host.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/storage-check-a-host,cl/storage-check-b-host,cl/storage-check-c-host,cl/storage-check-d-host; npm run -s gate -- unlink 76-host.local.ts
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/76-host.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --detach --base 8df03f6 --no-supersede --suites cl/storage-check-a-host,cl/storage-check-b-host,cl/storage-check-c-host,cl/storage-check-d-host; npm run -s gate -- unlink 76-host.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r9693
for suite in storage-check-a-host storage-check-b-host storage-check-c-host storage-check-d-host; do ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9693 cl/$suite@x64 --tail 25; done
rg -o '"fingerprint": "[0-9a-f]{64}"' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/49-host-raw.txt |sort|uniq -c; rg -c '^r9693 ' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/49-host-raw.txt; rg -o '"phase": "[^"]+"' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/49-host-raw.txt |sort|uniq -c; rg '^    \| #gate cl/storage-' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/49-host-raw.txt |awk '{print $NF}'|sort|uniq -c
```

## Step 13 — Confirm the per-drive regression and design a lifetime experiment

Driver `5d26273` produced the isolated direct measurement in r9698. The longer batches exposed a regression of about fourteen percent per call at the finite budget. The coordinator asked for a simpler lifetime model if justified by an unchanged workload. This step updates the design before any new production edit.

### Prompt Context

Continuing the request in [Step 1](#step-1--locate-the-reservation-and-condition-boundaries).

### What I did

Ran the focused timing on uu. Extended the archive reader to check the direct profile and executed the exact combined Gate command intended for the article. Read the prior CL-016 and RET5 report structure and the requested vault and textbook writing skills. Recorded how to test one reservation per session while keeping active ownership per outer drive. Corrected a transcription of the early measurement commit to `1466e79` in Step 4.

### Why

The aggregate list kernels do not isolate an outer entry per object. A separate measurement also removes the preceding workloads from this process history. The confirmed result gives a specific reason to reconsider what is allocated on every drive.

### What worked

Gate confirmed the 32 qualifying observations and 128 recorded rows on CPU 15. All 96 measured batches exceeded one second, each with 1,048,576 calls, 3,145,728 charged words and 245 collections. D/C was +12.36% and D/B +13.97%. Both controls crossed zero. All four archival checks passed.

### What didn't work

The isolated finite regression remained positive in every block (+13.66% to +18.58%). The observed timing cannot yet isolate the cause. A source search printed `rg: tools/gate/cli.ts: No such file or directory (os error 2)`. The CLI is in `tools/gate/src/cli.ts` and the multi-link implementation in `tools/gate/load.ts`.

### What I learned

Stable budget values and the refusal marker belong to the session. Only the phase, active owner and transfer selection depend on the current drive. Their ownership can be separated without an additional handler mechanism.

### What was tricky to build

Every timed record retains its original application and instrumentation digest. The incoming scheduler state file SHA-256 was `044b105459e635eb4bffe68de02ebe312175880db20a557c3eabe6bb30676b7a` before removing the trailing CPU-list space. The raw timing data are unchanged.

### What warrants a second pair of eyes

The proposed controller must remain inert outside an outer Lisp drive. A nested drive shares the active phase. It must not overwrite pending selection or clear the association.

### What should be done in the future

Obtain coordinator review and a fresh guide upload. Only then try the new reservation lifetime, validate every profile and compare the same four direct workloads.

### Code review instructions

Read `Measured cost of an isolated call` and `Experiment with reservation lifetime` in the design guide. See `sources/51-direct-local.txt` and the production source at `c07e5ea`.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/76-host.ts && PATH="/tmp/ctk-cl-019-storage/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-019-storage/ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources tools/bench/uu.sh cl19-direct-5d26273; npm run -s gate -- unlink 76-host.local.ts
ticket=ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure
(
  set -e
  npm run -s gate -- link "$ticket/gate/74-records.ts" "$ticket/gate/75-costs.ts"
  trap 'npm run -s gate -- unlink 74-records.local.ts 75-costs.local.ts' EXIT
  npm run -s gate -- test --here --base 8df03f6 --no-supersede \
    --suites cl/storage-records,cl/storage-costs,cl/storage-late,cl/storage-direct
)
sha256sum ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-direct-5d26273.state.txt && sed -i 's/ *$//' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-direct-5d26273.state.txt
rg -n 'command.*link|case .link.|-- link |-- unlink ' tools/gate/{docs/user-guide.md,cli.ts} |head -21
for f in /home/manuel/code/wesen/go-go-golems/go-go-parc/Projects/2026/12/16/*CTK-CL-{016,RET5}*.md; do wc -w "$f"; head -35 "$f"; rg -n '^## ' "$f"; tail -16 "$f"; done
docmgr doc relate --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/49-host-raw.txt:Independent isolated primitive qualifications' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-direct-5d26273.jsonl:Long direct-call workload on the original implementation' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/51-direct-local.txt:Measured 13.97 percent paired finite regression on 1048576 calls per batch' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/51-consolidated.txt:Exact article command verifies four archived data cohorts'
docmgr changelog update --ticket CTK-CL-019 --entry 'Confirm the narrow direct-call slowdown on uu in r9698, +13.97 percent for the finite budget. Design the reusable reservation experiment with an unchanged timing workload.'
docmgr task add --ticket CTK-CL-019 --text 'Measure and review reservation lifetime while preserving nested calls, root ownership and recovery evidence'
python3 - <<'PY'
from pathlib import Path
import re
for d in [Path('ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md'),Path('ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/index.md')]:
    links=re.findall(r'\]\(([^)]+)\)',d.read_text())
    print(d.name,len(links))
    for link in links:
        if not (d.parent/link.split('#',1)[0]).exists(): print("missing",link)
PY
docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/index.md --suggest-fixes && docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md --suggest-fixes && docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/log/01-heap-pressure-and-recovery-implementation-diary.md --suggest-fixes && docmgr doctor --ticket CTK-CL-019 --fail-on error
```

## Step 14 — Activate a session-owned reservation only during outer execution

The coordinator reviewed `b579eb9` and verified its updated guide in `/ai/2026/12/16/Compiler-Toolkit/Common-Lisp/CTK-CL-019 Heap recovery and reservation lifetime - design and measurements.pdf` before authorizing changes. Production candidate `01ccbcf` uses one reservation per bounded session. The original `c07e5ea` results remain alongside it.

### Prompt Context

Continuing the request in [Step 1](#step-1--locate-the-reservation-and-condition-boundaries).

### What I did

Replaced immediate reservation creation with a passive `Heap.reservation` and three operations. The session retains one owner. Entering and leaving an outer drive attach and detach it. Removed the second reservation field on the machine. Added a heap test for collision, wrong-owner detach and reentry, and an application test for idle capacity, active-close refusal and shutdown. Re-ran all six constrained profiles on both hardware workers and checked the original and candidate records separately.

### Why

A finite heap and a prepared condition already outlive a single call. A single reservation owns the same limits and refusal object for the same period. The heap should only observe it when executing Lisp.

### What worked

The first local checks passed typecheck and 19 heap, 8 session and 82 adjacent tests in each mode. The final test form passed locally and in the 20 fresh jobs of r9855. The new constrained audit confirmed 288 full-data rows, 192 demand rows, 96 completed transfers and 32 bounded hard failures with unchanged allocation charges and expected native entry counts. The post-release live-set range stayed within 3,410 to 3,413 words. No application runtime test failed.

### What didn't work

A file search reported `zsh:1: no matches found: apps/common-lisp/test/host-call*.ts`. Repeated against the test directory. Looking up an intermediate test log via `ls -t | head -1` printed `ls: write error: Broken pipe` after head stopped reading. Switched the lookup to `sed -n 1p` to consume the complete list. Neither issue affected a Gate job.

### What I learned

The recorded ownership is simpler because the configured service is the only durable owner. The active heap field is empty between calls, independently of whether the last drive exited through a typed condition or a hard diagnostic.

### What was tricky to build

The saved world remains independent of the runtime’s temporary owner. No new Lisp values were allocated by the lifetime change. A nested host callback observes exactly the same transfer identities as before.

### What warrants a second pair of eyes

Review the order of setting the armed phase and attaching the active owner. Confirm that a different owner cannot detach the active reservation, and that a failed drive leaves all remaining words available to the idle caller.

### What should be done in the future

Finish the independent checkpoint and exact direct timing. Compare both costs and correctness before finalizing the implementation choice.

### Code review instructions

Inspect `git show 01ccbcf -- apps/common-lisp`, `sources/54-verdict.txt` and `sources/57-replay-local.txt`. The prior totals are in `sources/40-records-local.txt`.

### Technical details

```sh
rg -n 'cannot close an active session|after close|close\(\);.*close|close twice|reenter|nested' apps/common-lisp/test/{session,storage-pressure,heap,image,host-call,native-machine}*.ts |head -30
rg -l -F '#gate typecheck/apps/common-lisp:' /home/manuel/.cache/ctk-gate/gated/local-jobs/*/log | xargs -r ls -t | head -1 | xargs -r tail -4 |cut -c1-174
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/72-focused.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/storage-heap,cl/storage-session,cl/storage-regressions,typecheck/apps/common-lisp; npm run -s gate -- unlink 72-focused.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base 8df03f6 --no-supersede --detach
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r9842
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/70-pressure.ts ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/72-focused.ts ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/76-host.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --detach --base 8df03f6 --no-supersede --suites cl/storage-probe,cl/storage-demand,cl/storage-full,cl/storage-literal,cl/storage-historical,cl/storage-exits,cl/storage-heap,cl/storage-session,cl/storage-check-a-host,cl/storage-check-b-host,cl/storage-check-c-host,cl/storage-check-d-host; npm run -s gate -- unlink 70-pressure.local.ts 72-focused.local.ts 76-host.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r9855
for arch in x64 arm64; do for suite in storage-probe storage-demand storage-full storage-literal storage-historical; do ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9855 cl/$suite@$arch --tail 220; done; done
for arch in x64 arm64; do for suite in storage-exits; do ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9855 cl/$suite@$arch --tail 68; done; done
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/72-focused.ts ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/75-costs.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/storage-heap,cl/storage-session,cl/storage-costs,cl/storage-late,cl/storage-direct; npm run -s gate -- unlink 72-focused.local.ts 75-costs.local.ts
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/74-records.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/storage-records,cl/storage-replay; npm run -s gate -- unlink 74-records.local.ts
docmgr doc relate --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/54-verdict.txt:Twenty fresh Gate jobs on the session-owned candidate' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/54-hardware-raw.txt:Rerun of the original full-data and trigger set' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/54-exits-raw.txt:Nested and hard-limit transfer observations after the lifetime change' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/57-replay-local.txt:Independent profile and charge summary of the second implementation' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/54-host-raw.txt:Four fresh worker qualifications with the original direct workload'
docmgr changelog update --ticket CTK-CL-019 --entry 'Coordinator reviewed and uploaded b579eb9 before 01ccbcf. Reuse the prepared reservation on each outer drive. All 20 hardware items and both constrained record audits passed.'
```

## Step 15 — Measure the session-owned candidate and check the baseline spread

The timing input revision is `3960f94`. The resource tests for `01ccbcf` and their independent reader were committed in `8ddf511`. The timing order, worker, fixture and wrapper were unchanged from `5d26273`.

### Prompt Context

Continuing the request in [Step 1](#step-1--locate-the-reservation-and-condition-boundaries).

### What I did

Archived the two exact source inventories, prepared the patch for the original baseline and requalified four workers. Submitted the same direct-only timing through uu. Kept the earlier graph attached to its historical measurements and the new graph attached to this run. Extended the archive check to consume all four timing results.

### Why

A fixed source and schedule allow comparison of the finite revision and budget effects within each individual measurement. Editing the shared inventory in place would attribute earlier timing records to the wrong candidate.

### What worked

Request r9842 ran all 366 items afresh. Each worker reported 809 CL tests in each checks mode plus the x64 workbench and typechecks. The six archive readers passed. In r9879 each of the 96 measured batches took longer than one second for the expected 1,048,576 direct calls, 3,145,728 words and 245 collections. The CPU and elapsed changes in both bounded comparisons matched to two decimal places.

### What didn't work

D/B remained +16.98% in the aggregate and positive in every block. D/C was +8.55%, with each block positive. The control change B/A ranged from −13.99% to +3.83%. CPU 11 finished in 286 seconds with 2.8–9.4% activity on other cores in the group. These results cannot determine how much of the slowdown came from setting up the reservation on each invocation. There was no failing test or command in this step.

### What I learned

The runtime and schedule are controlled independently of host load. A qualified worker with matching checksum and charges can still have different performance when other processors are busy. The SHA-256 of the incoming state file was `4731a8e189eb31cce4278de82640e095f0e92769b5d4428c880b5637cc19f72d` before removing the trailing space on the CPU list for the Git check. The JSONL records were retained unchanged.

### What was tricky to build

The workload pin changes even though the program exercised by the runner is identical. The driver inventory includes the application manifests and reverse patch. The new pin `d501553f78001777e96f2f0df15f362edbd58b97c8fc5b0809dce72e2d6483f7` was verified by all four unclocked probes and the timed driver.

### What warrants a second pair of eyes

The late median of the numerator divided by the late median of the denominator can differ from the median of the four paired ratios. Use the latter for all percentage changes.

### What should be done in the future

Repeat the same qualified timing once under a new label. Preserve both observations. Revisit the remaining sources of overhead before deciding what to keep.

### Code review instructions

Inspect the direct-call outputs beside one another, then verify the application graph change from `c07e5ea` to `01ccbcf` in `sources/53-*.json` and the Git diff under `scripts/08-timing`.

### Technical details

```sh
cp ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/08-timing/sources.json ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/53-c07e5ea.json
python3 -B ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/08-timing/sources.py && cp ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/08-timing/sources.json ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/53-01ccbcf.json && cat ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/08-timing/sources.json && git diff --exit-code 5d26273 -- ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/08-timing/{measure.sh,worker.mjs,runner.py,probe.py,probe.mjs} ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/{73-compare,76-host}.ts ttmp/2026/12/15/CTK-CL-015*/scripts/47-input.lisp tools/uu/{timed.sh,calib.c} && git diff --stat -- ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/08-timing/
for suite in storage-check-a-host storage-check-b-host storage-check-c-host storage-check-d-host; do ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9855 cl/$suite@x64 --tail 25; done
rg -o '"fingerprint": "[0-9a-f]{64}"' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/54-host-raw.txt |sort|uniq -c; rg -c '^r9855 ' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/54-host-raw.txt; rg -o '"phase": "[^"]+"' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/54-host-raw.txt |sort|uniq -c; rg '^    \| #gate cl/storage-' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/54-host-raw.txt |awk '{print $NF}'|sort|uniq -c
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/76-host.ts && PATH="/tmp/ctk-cl-019-storage/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-019-storage/ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources tools/bench/uu.sh cl19-direct-3960f94; npm run -s gate -- unlink 76-host.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate explain r9879
wc -lc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-direct-3960f94*; cat ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-direct-3960f94.state.txt; grep '^PASS' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/56-direct.txt
sha256sum ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-direct-3960f94.state.txt && sed -i 's/ *$//' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-direct-3960f94.state.txt
ticket=ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure
(
  set -e
  npm run -s gate -- link "$ticket/gate/74-records.ts" "$ticket/gate/75-costs.ts"
  trap 'npm run -s gate -- unlink 74-records.local.ts 75-costs.local.ts' EXIT
  npm run -s gate -- test --here --base 8df03f6 --no-supersede \
    --suites cl/storage-records,cl/storage-replay,cl/storage-costs,cl/storage-late,cl/storage-direct,cl/storage-reused
)
docmgr doc relate --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/53-01ccbcf.json:Inventory of the session-owned implementation in the timed source pair' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/53-c07e5ea.json:Original per-drive inventory kept with all earlier timing records' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/53-verdict.txt:All 366 fresh checkpoint items with 809 CL tests per mode and worker' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-direct-3960f94.jsonl:Direct host call repeats with the prepared reservation' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-direct-3960f94.state.txt:Cache group activity during r9879' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/58-reused-local.txt:Paired medians with wide dispersion in the unchanged controls for r9879'
docmgr changelog update --ticket CTK-CL-019 --entry 'Production checkpoint r9842 passed 366 fresh items. The first timing replay r9879 had higher activity on the cache group and large baseline drift. Keep it and request an exact second replay.'
```

## Step 16 — Replicate the residual cost and isolate the additional root source

The first session timing and complete checkpoint are in `5e52c7a`. An identical replay on the same CPU reduced sibling activity to 0.1–0.2%. The cost remained positive in every block. I discussed a second ownership experiment with the coordinator and kept it separate from further changes to the product.

### Prompt Context

Continuing the request in [Step 1](#step-1--locate-the-reservation-and-condition-boundaries).

### What I did

Repeated the original four qualified workers as r9881. Added a local registration probe using `Heap.roots`. Its first run checked a pair of independently created worlds. The second checks live words before and after retaining NIL in the same world. Planned the inert comparison using the existing application graphs. Only the preparation for B and D changes, from a finite bound to one additional reference to the already live NIL in an unlimited session.

### Why

The session stability change removed repeated reservation creation without eliminating the cost. An extra root registered before evaluating any timed Lisp code changes the set to which several temporary owners are added and removed on each host call. Isolate this one variable before considering any further design.

### What worked

The restarted host timing yielded 128 matching rows, D/C +11.68% and D/B +12.54% with mixed-sign baseline controls. Seven archive checks passed. Both checks modes confirmed six idle sources for an unlimited session, seven for an unlimited session retaining NIL and seven for the current implementation with a finite budget. Direct CONS temporarily adds two. The invalid CAR path temporarily adds five. Closing left the same three readers in every case.

### What didn't work

The performance hypothesis about constructing the reservation had insufficient explanatory power. No command or suite failed. A potential unstable test compared absolute live words in distinct sessions. The refined run included 3,247 and 3,250 words in two independent unlimited worlds, confirming why the revised within-world measurement matters.

### What I learned

A temporary collector root can remain live for a whole session without becoming an image root. The presence of one additional registration is observable independently of its Lisp referent. The incoming replay state SHA-256 was `4c898934c174351742ee4689a47b20ac5cd968945fc0d119b78a5f03652375c6` before stripping a single trailing space from the processor list.

### What was tricky to build

The coordinator also observed high sibling activity on a concurrent independent workload. I postponed subsequent timings until the coordinator confirms the other replay has completed. This does not affect qualification and unclocked checks.

### What warrants a second pair of eyes

The A/C groups use no added registration. B/D represent the inert reference in this experiment only. The two application graphs and all four initial heap sizes are unchanged.

### What should be done in the future

Requalify the four workers, run the isolated experiment when the timing resource is free, and review the decision with the coordinator before any product edits.

### Code review instructions

Compare `scripts/08-timing/{worker.mjs,runner.py}` against `3960f94`. The timed loop should be unchanged. Compare `sources/60-repeat-local.txt` with `sources/58-reused-local.txt`.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/76-host.ts && PATH="/tmp/ctk-cl-019-storage/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-019-storage/ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources tools/bench/uu.sh cl19-direct-3960f94-replay; npm run -s gate -- unlink 76-host.local.ts
wc -lc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-direct-3960f94-replay*; cat ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-direct-3960f94-replay.state.txt; grep '^PASS' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/59-direct.txt
sha256sum ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-direct-3960f94-replay.state.txt && sed -i 's/ *$//' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-direct-3960f94-replay.state.txt
ticket=ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure
(
  set -e
  npm run -s gate -- link "$ticket/gate/74-records.ts" "$ticket/gate/75-costs.ts"
  trap 'npm run -s gate -- unlink 74-records.local.ts 75-costs.local.ts' EXIT
  npm run -s gate -- test --here --base 8df03f6 --no-supersede \
    --suites cl/storage-records,cl/storage-replay,cl/storage-costs,cl/storage-late,cl/storage-direct,cl/storage-reused,cl/storage-repeat
)
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/77-owners.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/storage-owners; npm run -s gate -- unlink 77-owners.local.ts
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/77-owners.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/storage-owners; npm run -s gate -- unlink 77-owners.local.ts
docmgr doc relate --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-direct-3960f94-replay.jsonl:Quiet-host replay with identical userspace digests' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/60-repeat-local.txt:Independent check of the remaining 12.54 percent direct penalty' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/11-owners.mjs:Count peak registrations across successful and exceptional submissions' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/61-refined-local.txt:One inert owner reproduces the extra bounded root count without allocating Lisp data'
docmgr changelog update --ticket CTK-CL-019 --entry 'Quiet replay r9881 confirms +12.54 percent D/B medians. Isolate the additional source with one inert NIL root and unchanged application graphs.'
```

## Step 17 — Establish root turnover and observe the last required collection during shutdown

The ownership experiment uses the driver at `624a799` and the unchanged production candidate `01ccbcf`. A separate source reader currently lets conditions outlive replacement of the result packet, including a collecting foreign disposer at shutdown.

### Prompt Context

Continuing the request in [Step 1](#step-1--locate-the-reservation-and-condition-boundaries).

### What I did

Ran both hardware workers for the source counts and independently requalified the four x64 timing workers. Inspected the exact shutdown order in `KernelSession` and `HostCalls`. Added a control using real `HostCall.own` to replace the ordinary result, collect in its disposer and deliberately throw. Checked both fresh and restored sessions. Recorded the lifetime constraint in the design before any consolidation.

### Why

Moving a root to an owner with similar entry behavior can accidentally change the order in which a call and its state expire. The current result reader detaches earlier than the condition owner. During the interval, host disposal code can invoke the collector. First determine whether the actual condition is still live there.

### What worked

r9885 passed six freshly run items. In all four hardware and checks combinations, the additional NIL owner reproduced the finite session’s exact registration count. All 32 timing probes showed an unlimited ceiling. Each of the 16 observations on the candidate showed no protected words. r9892 passed on both architectures, covering eight initialization, checks and architecture combinations. Each disposer ran once, could still see the prepared condition, and failed to start a fresh call after shutdown began. None of these dispositions leaked the condition after final close.

### What didn't work

The source search printed `rg: apps/common-lisp/test/host-call.test.ts: No such file or directory (os error 2)`. Read `apps/common-lisp/src/world/host-call.ts` and the existing platform tests directly. All probes passed.

### What I learned

Clear borrowed results and deny registration of new calls immediately at shutdown. Keep the reader active through the host disposers. Release it in the same finally path that closes the condition subsystem.

### What was tricky to build

The intentionally throwing disposer uses an object-identity check at the outer call. A different failure, including an assertion inside the disposer or lost handle during collection, cannot accidentally pass that check.

### What warrants a second pair of eyes

Review the ordering in `scripts/12-dispose.mjs` and `session.ts`. An idle world can own unrelated roots after closing its Session. The test directly checks the prepared object and excludes persistent user references.

### What should be done in the future

Measure the effect of the inert registry entry before recommending any product change. Hold the timed job until the coordinator’s independent series finishes.

### Code review instructions

See `sources/62-verify.txt` and `sources/62-close-verdict.txt` with corresponding raw files. The timing driver fingerprint is `53a6df626add4378baa9b2792b3c1356d26ddb91b62ad5838d208c847e636d76`.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/76-host.ts ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/77-owners.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --detach --base 8df03f6 --no-supersede --suites cl/storage-owners,cl/storage-check-a-host,cl/storage-check-b-host,cl/storage-check-c-host,cl/storage-check-d-host; npm run -s gate -- unlink 76-host.local.ts 77-owners.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r9885
for suite in storage-check-a-host storage-check-b-host storage-check-c-host storage-check-d-host; do ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9885 cl/$suite@x64 --tail 25; done
for arch in x64 arm64; do for suite in storage-owners; do ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9885 cl/$suite@$arch --tail 12; done; done
rg -o '"fingerprint": "[0-9a-f]{64}"' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/62-host-raw.txt |sort|uniq -c; rg -c '^r9885 ' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/62-host-raw.txt; rg -o '"phase": "[^"]+"' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/62-host-raw.txt |sort|uniq -c; rg '^    \| #gate cl/storage-' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/62-host-raw.txt |awk '{print $NF}'|sort|uniq -c; rg -o '"budget": "[^"]+"|"protected": [0-9]+|"maxWords": [0-9]+|"sha256": "[0-9a-f]{64}"' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/62-host-raw.txt |sort|uniq -c; rg '\| \{' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/62-owners-raw.txt
rg -n "context.own|ctx.own|invoke\(\)|\.close\(\)" apps/common-lisp/test/{host-call,platform}.test.ts
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/77-owners.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/storage-dispose; npm run -s gate -- unlink 77-owners.local.ts
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/77-owners.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --detach --base 8df03f6 --no-supersede --suites cl/storage-dispose; npm run -s gate -- unlink 77-owners.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r9892
for arch in x64 arm64; do for suite in storage-dispose; do ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9892 cl/$suite@$arch --tail 14; done; done
python3 - <<'PY'
from pathlib import Path
import re
for d in [Path('ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md'),Path('ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/index.md')]:
    links=re.findall(r'\]\(([^)]+)\)',d.read_text())
    print(d.name,len(links))
    for link in links:
        if not (d.parent/link.split('#',1)[0]).exists(): print("missing",link)
PY
docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/index.md --suggest-fixes && docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md --suggest-fixes && docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/log/01-heap-pressure-and-recovery-implementation-diary.md --suggest-fixes && docmgr doctor --ticket CTK-CL-019 --fail-on error
docmgr doc relate --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/62-owners-raw.txt:Registration counts in both checks modes on both hardware workers' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/62-host-raw.txt:Four fresh unbounded worker fingerprints for the extra-source experiment' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/12-dispose.mjs:Exercise the exact shutdown boundary during a collecting and throwing resource release' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/62-close-raw.txt:Eight shutdown observations before changing the condition root'
docmgr changelog update --ticket CTK-CL-019 --entry 'Qualify the independent source-count probe in r9885. Verify the prepared condition survives a collecting finalizer on fresh and restored sessions in r9892.'
```

## Step 18 — Isolate a single retained reference from the bounded allocator

The coordinator reviewed the ownership and shutdown design, including the preceding work in `a75b075`. The guide was uploaded and verified as `CTK-CL-019 Root ownership and the lifetime of a prepared condition.pdf`. The approved decision was conditional on finding a corresponding cost in the uncontrolled allocator. After the other timer completed, r9895 tested the inert reference.

### Prompt Context

Continuing the request in [Step 1](#step-1--locate-the-reservation-and-condition-boundaries).

### What I did

Ran the isolated four-way comparison from `624a799` using the worker qualifications from r9885 and an unchanged measured loop. Verified all 128 records and read the occupancy controls back through the exact local commands documented for the article.

### Why

The pre-ticket application does not include a reservation or a prepared condition. Slower calls there when only NIL gains another registered owner would be independent evidence about the effect of that registration.

### What worked

At 0.1–0.3% activity in the other CPUs of the group, all four before pairs and all four revised pairs had positive changes. B/A was +10.87% and D/C was +11.07%. All 96 measured batches had 245 collections and 3,145,728 charged words. Both graphs remained unbounded. All eight archive readers passed.

### What didn't work

No failures observed in this step.

### What I learned

One extra retained reference is sufficient to reproduce most of the narrow direct-call penalty. The observation does not identify an engine-internal hash, compaction or allocation mechanism.

### What was tricky to build

The measured state file had SHA-256 `1fcdf3a7f75b8f9d67301a6c164a767d251fbb050249e5dc5d0623837c243862` before trimming the trailing CPU-list space. The JSONL content remains unchanged. The recorded Gate revision is `a75b075+`. The driver sources still match `624a799`, as verified by the exact diff and worker identities.

### What warrants a second pair of eyes

The letters B and D change meaning only in this experiment. They select unlimited with one inert owner. Every other timing uses B and D for finite budgets.

### What should be done in the future

Consolidate the runtime condition with the session reader under the approved lifetime model. Return the worker to its original finite-budget controls, requalify and repeat the measurements. Keep exact state and result checks.

### Code review instructions

Review `sources/64-inert-local.txt` with `sources/62-host-raw.txt`. Compare `git diff 3960f94..624a799 -- ttmp/2026/12/16/CTK-CL-019*/scripts/08-timing`.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/76-host.ts && PATH="/tmp/ctk-cl-019-storage/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-019-storage/ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources tools/bench/uu.sh cl19-inert-624a799; npm run -s gate -- unlink 76-host.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate explain r9895
git diff --exit-code 624a799 -- ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/08-timing/ ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/{73-compare,76-host}.ts apps/common-lisp/src tools/uu/{timed.sh,calib.c}; git status --short
wc -lc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-inert-624a799*; cat ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-inert-624a799.state.txt; grep '^PASS' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/63-inert.txt
sha256sum ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-inert-624a799.state.txt && sed -i 's/ *$//' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-inert-624a799.state.txt
ticket=ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure
(
  set -e
  npm run -s gate -- link "$ticket/gate/77-owners.ts"
  trap 'npm run -s gate -- unlink 77-owners.local.ts' EXIT
  npm run -s gate -- test --here --base 8df03f6 --no-supersede \
    --suites cl/storage-owners,cl/storage-dispose
)
ticket=ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure
(
  set -e
  npm run -s gate -- link "$ticket/gate/74-records.ts" "$ticket/gate/75-costs.ts"
  trap 'npm run -s gate -- unlink 74-records.local.ts 75-costs.local.ts' EXIT
  npm run -s gate -- test --here --base 8df03f6 --no-supersede \
    --suites cl/storage-records,cl/storage-replay,cl/storage-costs,cl/storage-late,cl/storage-direct,cl/storage-reused,cl/storage-repeat,cl/storage-inert
)
docmgr doc relate --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-inert-624a799.jsonl:Same two unlimited graphs with and without one inert reference' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/64-inert-local.txt:Measured +10.87 and +11.07 percent direct-call changes in the inert experiment' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/64-verify.txt:Independent checks for two constrained and six timing datasets'
docmgr changelog update --ticket CTK-CL-019 --entry 'Coordinator reviewed and uploaded the root design. r9895 gave +10.87 and +11.07 percent medians for an inert reference alone, with both applications running unlimited.'
```

## Step 19 — Share one temporary session reader and preserve shutdown semantics

The isolated result at `a4d7685` satisfied the approved experimental condition. I implemented the new ownership boundary in `6d2adb3` and returned the timed worker and runner to the original budget workload at `3a2c81b`.

### Prompt Context

Continuing the request in [Step 1](#step-1--locate-the-reservation-and-condition-boundaries).

### What I did

Moved the prepared condition word into the existing machine storage record. Included it in the session’s temporary root callback at collection. Cleared the result immediately on close, denied new submissions and deferred detachment until the existing finally after disposers run. Added a permanent test whose disposer collects and throws. Reinstated A/B and C/D at the two original budgets, regenerated the source manifest and reverse patch and reran the hardware cohort and its independent archive reader.

### Why

One runtime reader is sufficient to cover both values. Replacing the packet can never clear the storage preparation. Removing the separate owner is justified by the controlled extra-source experiment. The stronger test ensures a future refactor cannot detach the reader before running a collecting host disposer.

### What worked

Each local checks mode passed 19 heap, 9 pressure and 82 adjacent tests. Both independent probes and the application typecheck passed. Gate r9903 ran 24 fresh items. All four registration profiles now report six idle sources for the bounded session, eight during the normal operation, eleven during CAR failure and three after close. All eight disposer visits still saw a live condition, and none survived shutdown. All three archive readers passed. Each produced exactly the same 288 constrained cases, 96 completed transfers and 32 hard failures. Each native profile had 999 and 291 invocations in its two respective runs.

### What didn't work

No failures observed in this step.

### What I learned

The session already knew when its runtime-only references were needed. Keeping the preparation in the same record as the marker avoids both the second managed field and a non-null assertion in condition dispatch. The active reservation remains scoped to the outer machine drive.

### What was tricky to build

The changed root reader runs only on collection. It does not append a word to any packet observed by a Lisp or host caller. During shutdown the release callback is saved in a local before the session is marked closed. A host failure propagates only after detachment in the finally block.

### What warrants a second pair of eyes

Review the order of condition preparation and publishing machine.storage. Verify the absence of new Lisp allocations between creation and publication, and the release order when a disposer raises the exact exception used by the test.

### What should be done in the future

Finish the final checkpoint and timing requests. Compare all within-block effects while preserving earlier negative observations.

### Code review instructions

See `git show 6d2adb3 -- apps/common-lisp`, `sources/66-owners-raw.txt` and `sources/67-constrained-local.txt`. The command below verified the timing programs against `5d26273`. The new script pin is `19593408fae3a6b844805e5018b6eae580732ac3a6f8bc63e757281690d9b646`.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/72-focused.ts ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/77-owners.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/storage-heap,cl/storage-session,cl/storage-regressions,cl/storage-owners,cl/storage-dispose,typecheck/apps/common-lisp; npm run -s gate -- unlink 72-focused.local.ts 77-owners.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base 8df03f6 --no-supersede --detach
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r9897
python3 -B ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/08-timing/sources.py && cp ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/08-timing/sources.json ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/53-6d2adb3.json && cat ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/08-timing/sources.json && git diff --exit-code 5d26273 -- ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/08-timing/{measure.sh,worker.mjs,runner.py,probe.py,probe.mjs} ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/{73-compare,76-host}.ts ttmp/2026/12/15/CTK-CL-015*/scripts/47-input.lisp tools/uu/{timed.sh,calib.c} && git diff --stat -- ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/08-timing/
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/70-pressure.ts ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/72-focused.ts ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/76-host.ts ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/77-owners.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --detach --base 8df03f6 --no-supersede --suites cl/storage-probe,cl/storage-demand,cl/storage-full,cl/storage-literal,cl/storage-historical,cl/storage-exits,cl/storage-heap,cl/storage-session,cl/storage-owners,cl/storage-dispose,cl/storage-check-a-host,cl/storage-check-b-host,cl/storage-check-c-host,cl/storage-check-d-host; npm run -s gate -- unlink 70-pressure.local.ts 72-focused.local.ts 76-host.local.ts 77-owners.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r9903
for suite in storage-check-a-host storage-check-b-host storage-check-c-host storage-check-d-host; do ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9903 cl/$suite@x64 --tail 25; done
rg -o '"fingerprint": "[0-9a-f]{64}"' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/66-host-raw.txt |sort|uniq -c; rg -c '^r9903 ' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/66-host-raw.txt; rg -o '"phase": "[^"]+"' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/66-host-raw.txt |sort|uniq -c; rg '^    \| #gate cl/storage-' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/66-host-raw.txt |awk '{print $NF}'|sort|uniq -c; rg -o '"budget": "[^"]+"|"protected": [0-9]+|"maxWords": [0-9]+|"sha256": "[0-9a-f]{64}"' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/66-host-raw.txt |sort|uniq -c
for arch in x64 arm64; do for suite in storage-probe storage-demand storage-full storage-literal storage-historical; do ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9903 cl/$suite@$arch --tail 220; done; done
for arch in x64 arm64; do for suite in storage-exits; do ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9903 cl/$suite@$arch --tail 68; done; done
for arch in x64 arm64; do for suite in storage-owners storage-dispose; do ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9903 cl/$suite@$arch --tail 14; done; done
rg -c 'its items passed' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/66-*-raw.txt; rg '^    \| \{' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/66-owners-raw.txt
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/74-records.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/storage-records,cl/storage-replay,cl/storage-constrained; npm run -s gate -- unlink 74-records.local.ts
docmgr doc relate --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/65-focused.txt:Consolidation regression typecheck, pressure, heap and adjacent suites' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/66-verdict.txt:Twenty-four fresh qualifications and probes after consolidation' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/66-owners-raw.txt:Revised idle root count and exceptional close on both architectures' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/66-hardware-raw.txt:Revised full-pressure, literal and historical measurements' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/66-exits-raw.txt:Revised transfers and exact hard-limit attempts' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/67-constrained-local.txt:All constrained charges and generated invocation totals in the new session' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/66-host-raw.txt:Requalified direct budget control after consolidation'
docmgr changelog update --ticket CTK-CL-019 --entry 'Share the condition with the session root reader in 6d2adb3. Preserve collecting disposal during errors. Gate r9903 passed 24 fresh items and every hardware profile retained its charges and invocation counts.'
```

## Step 20 — Check the final implementation under concurrent host load

The hardware audit is committed at `d40993c`. The complete follow-up checkpoint passed. The first consolidated timing had visible interference during startup and the measured interval. Its numerical change is useful for a high-load control and insufficient for a speedup claim.

### Prompt Context

Continuing the request in [Step 1](#step-1--locate-the-reservation-and-condition-boundaries).

### What I did

Checked the final checkpoint wait log, measured direct calls from `3a2c81b` using `tools/bench/uu.sh`, reviewed scheduler state and the timing log, and ran all ten archival tests from the report. Updated the ticket index and the guide to separate the historical proposals and the current implementation.

### Why

The same steady-state call comparison must isolate the candidate after the registry change. Even when the workload is identical, a timer that warns of activity on its sibling threads deserves special attention.

### What worked

The branch passed all 366 fresh items in r9897. The reports gave 810 Common Lisp tests per checks mode on both machines, 56 Workbench tests per mode on x64 and both typechecks. In r9933 all 128 rows matched the independently qualified workers. Every measured batch matched the charge and collection counts. All ten archive analyses passed. D/B was −4.24% (−13.48% to −3.97%) and D/C was −8.88% (−10.84% to +1.85%).

### What didn't work

The timer warned `CPU 15's group stayed busy for 2 minutes: timing anyway, see the state file`. The three latest pre-measurement checks showed CPU 31 at 100%. The average other activity in the cache group during the 323-second interval was 6.8–9.7%. Checking for output files while Gate was still running printed `zsh:1: no matches found: ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/*3a2c81b*`. The first request for the pending log reported `r9933: no item that has an outcome failed (npm run gate -- log r9933 SUITE: a demand's jobs anyway; status r9933: what is pending)`. The same log command after completion returned the actual job output. No correctness suite failed.

### What I learned

The common reader removed the persistent positive D/B changes in this comparison, though a large shift in the current source-independent control made a quieter replication necessary. Time spent waiting for a quieter cache group is outside the measured interval.

### What was tricky to build

The incoming state SHA-256 was `7916501d8bed26c7481cfe69f802beb6b8089ca7e17b9f9bb9a5dc9fb5e14edf` and the last-16-line scheduler log was `902bf9e42d5c5e95e214cd6201617ae6b9bb392d6ff4e3fe71222d7752a24517`. Removed the trailing space on the CPU summary from both. Preserved all JSONL bytes.

### What warrants a second pair of eyes

Read the last lines of `sources/68-timing-log.txt` against the measured processor state and the controls. D/B was negative in all four blocks, but the baseline B/A control itself changed from mixed signs to a positive shift in all four.

### What should be done in the future

Complete the vault draft for coordinator review. Wait for the ongoing full-system qualification to free more throughput cores, then send an unchanged direct replay under its own label. Keep both state files and every row.

### Code review instructions

Use the reproduction command in the guide. Verify the three inventory files against the corresponding source revisions, then review the ratios for the three direct budget candidates and the distinct NIL experiment.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/76-host.ts && PATH="/tmp/ctk-cl-019-storage/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-019-storage/ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources tools/bench/uu.sh cl19-direct-3a2c81b; npm run -s gate -- unlink 76-host.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate explain r9933
ls -l ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/*3a2c81b* 2>/dev/null || true
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate hosts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9933 bench/timed@x64 --tail 14
wc -lc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-direct-3a2c81b*; cat ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-direct-3a2c81b.state.txt; grep '^PASS' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/67-direct.txt
sha256sum ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-direct-3a2c81b.state.txt && sed -i 's/ *$//' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-direct-3a2c81b.state.txt
docmgr task check --ticket CTK-CL-019 --id g80a
ticket=ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure
(
  set -e
  npm run -s gate -- link "$ticket/gate/74-records.ts" "$ticket/gate/75-costs.ts"
  trap 'npm run -s gate -- unlink 74-records.local.ts 75-costs.local.ts' EXIT
  npm run -s gate -- test --here --base 8df03f6 --no-supersede \
    --suites cl/storage-records,cl/storage-replay,cl/storage-constrained,cl/storage-costs,cl/storage-late,cl/storage-direct,cl/storage-reused,cl/storage-repeat,cl/storage-inert,cl/storage-session-cost
)
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate hosts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9933 bench/timed@x64 --tail 16
sha256sum ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/68-timing-log.txt && sed -i 's/ *$//' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/68-timing-log.txt
docmgr doc relate --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/65-verdict.txt:Final 366-item checkpoint and both 810-test Common Lisp configurations per architecture' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-direct-3a2c81b.jsonl:Budget comparison after root consolidation on the occupied host' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/68-timing-log.txt:Host conditions and the explicit timing warning for the occupied processor group' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/68-cost-local.txt:All direct cost medians for the consolidated candidate under simultaneous work' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/68-verify.txt:Ten tested archive readers over every distinct workload to this stage'
docmgr changelog update --ticket CTK-CL-019 --entry 'Checkpoint r9897 passed all 366 fresh items including 810 Common Lisp tests per architecture and mode. The D/B comparison in r9933 was −4.24 percent on a heavily occupied host. Keep it as the loaded measurement and replicate.'
```

## Step 21 — Compare the quieter control and prepare the technical report

The high-load control and its warning are committed at `24c40bc`. After the coordinator reported a possible gap in the integrated run, I checked the current scheduled work twice. The two four-worker application campaigns ended, leaving six long-running jobs. I submitted an unchanged replay on the same CPU and completed the technical report.

### Prompt Context

Continuing the request in [Step 1](#step-1--locate-the-reservation-and-condition-boundaries).

### What I did

Drafted and reviewed the article for the go-go-parc vault using the Obsidian and textbook skills. Used the existing CL-016 and RET5 report structure. Moved the packet definition before its ownership diagram, separated the small printed result from the longer callback trace, shortened repeated explanations and preserved the failed approaches. Extended the archive reader to include the quieter repetition. Verified that the shell block listed in the article is the command executed through Gate.

### Why

The first consolidated measurement used a busy processor group. Keeping that result alongside a repetition with little neighboring activity distinguishes measurements in two execution contexts from a claim about intrinsic instruction costs.

### What worked

Gate r10176 completed on CPU 15 in a measured interval of 252 seconds. Sibling utilization was 0.1–0.3%. All 128 rows matched the earlier qualified workers, including the original 245 collections and 3,145,728 charged words in every timed batch. D/B was +1.24% (+0.26% to +1.58%). D/C was +0.67% (−1.87% to +4.17%). C/A and B/A had mixed signs. All eleven archive readers passed. Frontmatter, docmgr doctor, 196 guide links, 25 index links and Git checks passed.

### What didn't work

The residual finite change is positive in all four paired blocks. The quieter comparison does not reproduce the apparent improvement in the heavily loaded comparison. Claims of a general speedup or a completely free recovery protocol would exceed the evidence. There were no failed commands in this final measurement.

### What I learned

The controlled extra registration reproduced most of the original direct-call cost. Reusing the reservation alone did little. Sharing the session reader retained the same semantics and left a much smaller change in the measured direct path. A separate heap registry or a second dispatch path is unnecessary.

### What was tricky to build

The incoming state SHA-256 was `1dcbc1362da13fbb1d0da3935120c9d5ede2825c1d07d4323c3c515dc66c6d58` before removing the processor-list trailing space. Kept the raw JSONL unchanged. The article draft contains 5,944 words and 12 closed code or diagram blocks. Its SHA-256 at handoff was `e90e8c2327795886d6f7aaccff8e4cdf0feb1d5386f303212a18270d6a44429c`.

### What warrants a second pair of eyes

Review the three lower-activity D/B effects (+13.97%, +12.54%, +1.24%) beside the inert controls and the raw high-load warning. The percentages are paired medians within each run. The machine-level evidence includes the separate hard-cap cases and the shutdown exception control.

### What should be done in the future

The coordinator owns final ticket closure, reMarkable publication and moving the article into the vault for review, commit and push. The working draft is intentionally left untracked at `sources/article.md`. The compiler branch has not been published.

### Code review instructions

Start with `index.md` and the decision section of the implementation guide. Review `git diff 8df03f6..6d2adb3 -- apps/common-lisp`. The eleven-reader gate command below checks the recorded counts and driver identities without new timing reservations.

### Technical details

```sh
git status --short; git diff --check 8df03f6..HEAD; git diff --exit-code 3a2c81b -- ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/08-timing/ ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/{73-compare,76-host}.ts apps/common-lisp/src tools/uu/{timed.sh,calib.c}; rg -n '^## Step|^### Technical details' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/log/01-heap-pressure-and-recovery-implementation-diary.md |tail -8; grep -n '^\x60\x60\x60' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/article.md || true
rg -n '^```' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/article.md; rg -n '`|£\{|TODO|FIXME|\.\.\.' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/article.md || true
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate hosts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate hosts
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/76-host.ts && PATH="/tmp/ctk-cl-019-storage/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-019-storage/ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources tools/bench/uu.sh cl19-direct-3a2c81b-replay; npm run -s gate -- unlink 76-host.local.ts
wc -lc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-direct-3a2c81b-replay*; cat ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-direct-3a2c81b-replay.state.txt; grep '^PASS' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/69-direct.txt
sha256sum ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-direct-3a2c81b-replay.state.txt && sed -i 's/ *$//' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-direct-3a2c81b-replay.state.txt
ticket=ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure
(
  set -e
  npm run -s gate -- link "$ticket/gate/74-records.ts" "$ticket/gate/75-costs.ts"
  trap 'npm run -s gate -- unlink 74-records.local.ts 75-costs.local.ts' EXIT
  npm run -s gate -- test --here --base 8df03f6 --no-supersede \
    --suites cl/storage-records,cl/storage-replay,cl/storage-constrained,cl/storage-costs,cl/storage-late,cl/storage-direct,cl/storage-reused,cl/storage-repeat,cl/storage-inert,cl/storage-session-cost,cl/storage-final
)
wc -wl ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/article.md; sha256sum ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/article.md; rg -n '^(## |\x60\x60\x60)' ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/article.md; git status --short; git diff --stat; git diff --check 8df03f6
docmgr doc relate --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/69-direct.txt:Direct replay on the same CPU with only six other scheduled jobs' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-direct-3a2c81b-replay.state.txt:Other CPUs in the same group had 0.1–0.3 percent activity during the repetition' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-direct-3a2c81b-replay.jsonl:Low-activity repetition of the same four direct-call budget variants' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/70-final-local.txt:Final paired finite revision change +1.24 percent' --file-note 'ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/70-verify.txt:Eleven fresh checks covering every hardware and timing dataset in the reproduction guide'
docmgr task check --ticket CTK-CL-019 --id 6z09 && docmgr changelog update --ticket CTK-CL-019 --entry 'Quiet replay r10176 leaves +1.24 percent D/B and mixed +0.67 percent D/C. Preserve the small residual and the loaded-host control. Keep 6d2adb3. All eleven archival checks passed and the article draft is ready for coordinator review.'
python3 - <<'PY'
from pathlib import Path
import re
for d in [Path('ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md'),Path('ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/index.md')]:
    links=re.findall(r'\]\(([^)]+)\)',d.read_text())
    print(d.name,len(links))
    for link in links:
        if not (d.parent/link.split('#',1)[0]).exists(): print("missing",link)
PY
docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/index.md --suggest-fixes && docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md --suggest-fixes && docmgr validate frontmatter --doc ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/log/01-heap-pressure-and-recovery-implementation-diary.md --suggest-fixes && docmgr doctor --ticket CTK-CL-019 --fail-on error && git diff --check 8df03f6 && git diff --exit-code 3a2c81b -- ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/08-timing/ ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/{73-compare,76-host}.ts apps/common-lisp/src tools/uu/{timed.sh,calib.c}
```
