---
Title: Persistent native product implementation diary
Ticket: CTK-CL-PERF-06
Status: active
Topics:
    - backend
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-16T11:34:11.512256661-05:00
WhatFor: ""
WhenToUse: ""
---

# Persistent native product implementation diary

## Step 1: Locate a reusable, checked product

The grouped installation experiment completed at `ee9741a`. I took its eight-function application and looked at the cost of restoring it. The selected native link already has a complete program and frame widths. A hit there can eliminate backend work without storing a Lisp heap handle or loading an arbitrary native file from an application.

### Prompt Context

**User prompt (verbatim)**

> Then implement, you can use subagents when appropriate. All should commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each milestone / significant work is done:
>  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** — Implement native code persistence with checked installation, tests of live Lisp behavior, a deployment comparison and a report for the coordinator to publish.

**Inferred user intent** — Reduce repeated compiler time for real applications while preserving caller control over compilation and the integrity of installed code.

### What I did

- Created `/tmp/ctk-perf06-products` on `ctk/cl-perf-06` from `ee9741a` and merged `1d883cc` for masked frame verification. The shared baseline is `c7b7d82`.
- Ran `npm install --offline --ignore-scripts --no-audit --no-fund` and `docmgr doc add --ticket CTK-CL-PERF-06 --doc-type log --title "Persistent native product implementation diary"`.
- Read the ticket design, implementation tasks, PERF-03 evidence, Run loader and descriptor checks, Mid serializer, Lisp artifact, image, platform filesystem and ASDF APIs. Revised the guide before implementing code.

### Why

The complete Mid in `WindowLink` captures resolved compiler decisions and object layout assumptions in instructions or prefix widths. A private target product can be independent of receiving-world mutable state.

### What worked

The previous installation policy already takes a first-class native link. The merged application and Run work needed no conflict resolution.

### What didn't work

No command failed during setup. Earlier whole-image keying would invalidate unrelated machine code on a single Lisp edit. The actual installation boundary gives a simpler product-local input.

### What I learned

The native loader already checks descriptor ABI and prefix width. It cannot establish executable provenance. Only a private trusted publication boundary can provide that property here.

### What was tricky to build

A key from Mid text alone omits target features and frame widths. A checksum alone cannot authorize running native instructions. The guide separates compiler identity, permission to publish and validation of the receiving program.

### What warrants a second pair of eyes

Review publication concurrency, the actual coverage of Mid serialization for the allowed instruction subset, and the decision to require an explicit deployment build contract.

### What should be done in the future

Probe the Linux descriptor and publication operations on both hosts, then implement the shared link. Add the ASDF provider change and matched fresh-process workload before making any latency claim.

### Code review instructions

Start at the [revised guide](../design-doc/01-restoring-a-compiled-lisp-application-without-rebuilding-its-native-code.md), then read [window-image.ts](../../../../../../packages/run/src/native/window-image.ts) and [the Mid encoder](../../../../../../packages/mid/src/serial.ts).

### Technical details

The PERF-04 stack option is off. Each integration with a new compiler or ABI uses a distinct deployment revision. No native library is distributed in the ticket.

## Step 2: Validate and publish independently owned native windows

The revised design is `dddf342`. I probed the Linux operations first, then implemented the store in Run. The normal link and the stored link still pass through the same input proof, private loader name, Node descriptor validation and release path. Publication happens after `window.open` validates the newly built image.

### Prompt Context

**User prompt** — Same implementation, diary and report request as Step 1.

**Assistant interpretation** — Make the deployment feature real while retaining verification, bounded storage and caller-owned lifetimes.

**Inferred user intent** — Avoid rebuilding native products across launches without duplicating runtime proofs or treating executable bytes in a portable file as trusted.

### What I did

- Ran `npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-06--persistent-native-code-and-fast-lisp-application-startup/gate/50-probe.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base c7b7d82 --suites cl/product-probe` with an intentionally inverted digest assertion. Captured [uu](../sources/01-x64.txt) and [bling](../sources/01-arm64.txt) logs. Restored the normal suite command and submitted `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base c7b7d82 --suites cl/product-probe`.
- Added `windowStore(directory, build, capacity)` and an internal lookup between verification and target preparation. Used Mid's `writeMid` together with the ordered widths, target, feature settings, build identity and ABI sources. Used the Linux directory-descriptor approach from the host filesystem without importing an application from Run.
- Added four permanent Run cases checking verified copy, independent mappings, rollback to ordinary compilation, revision and layout changes, invalid aliases, permissions, publication contention and aggregate capacity. Documented the API, including eviction and stale staging.
- Ran `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base c7b7d82 --suites test/packages/run,typecheck/packages/run`.

### Why

A published file participates only in the decision to omit the target compiler. It must never bypass validation of the incoming program or substitute an old execution frame. Waiting for the descriptor check before publication rules out saving an output that its own loader cannot open.

### What worked

- [r10704](../sources/01-probe.txt) passed both hosts. The earlier negative logs also confirm the dedicated directory owner check, exclusive creation under a checked procfs descriptor, atomic rename and stable digest of a cloned Mid input. The hosts used Node v24.18.0 and v26.8.1.
- [r10724](../sources/02-run.txt) passed 21 items including 33 tests per mode per host and x86-64 type checking. The test for a hit saw `window.lookup` and `window.open` without `window.target` or `window.assemble`. The handle stayed callable after removal of the disk record and closure of an independent owner.

### What didn't work

[Negative control r10701](../sources/01-negative.txt) failed as intended on both hosts with `AssertionError [ERR_ASSERTION]: deliberately inverted digest comparison`. Run the probe with the `control` argument to reproduce it. No application or Run regression was observed in the normal tests.

### What I learned

One pending name can do two jobs. Exclusive creation provides a single writer for aggregate capacity accounting. A successful rename publishes one coherent record and releases the writer claim. A killed process can leave that claim occupied. The deployment owner can remove it when no publisher is running.

### What was tricky to build

A previous mapping can outlive its backing file. Reusing its path on a later open could select an earlier generation. The link copies validated bytes to the loader's normal unique private path. No new loader or permanent cache of open handles is required.

### What warrants a second pair of eyes

Confirm that distribution of the deployment ID covers all changes to compiler, toolchain, representation and service conventions. The owner controls the directory and writers. SHA-256 binds bytes to a key but cannot establish the authority of a publisher.

### What should be done in the future

Exercise the link with the PERF-03 arithmetic application, multiple receiving processes, restored ASDF and a provider edit. Keep profiling separate from the latency comparison.

### Code review instructions

Read [the product store](../../../../../../packages/run/src/native/window-store.ts), [the internal lifetime boundary](../../../../../../packages/run/src/native/window-image.ts) and [tests](../../../../../../packages/run/test/window.test.ts). Inspect the order of lookup, transformation, proof, open and publication. See [the probe](../scripts/01-probe.mjs) and [the ticket-specific Gate script](../gate/50-probe.ts).

### Technical details

The byte budget covers completed files including the digest. Terminating a process between staging and rename leaves a non-executable pending file. Gate diagnostics are stored with trailing whitespace removed.

## Step 3: Exercise a real deployment and two provider changes

The implementation commit is `4b0c109`. I reused the prior release's scalar fixture and the pinned ASDF distribution. The producer saved images. Other Node processes opened those images, first without a native product and then with one. Only the dedicated deployment owner could reach the product store. ASDF's own source and artifact tree was a separate directory.

### Prompt Context

**User prompt** — Same implementation, diary and report request as Step 1.

**Assistant interpretation** — Demonstrate checked deployment across process boundaries and genuine application changes.

**Inferred user intent** — Verify that faster launches preserve Lisp behavior and ordinary ASDF dependency tracking.

### What I did

- Added a producer, consumer, independent Python result checks, pinned Gate suite, timing wrapper and reducer under this ticket.
- Ran `npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-06--persistent-native-code-and-fast-lisp-application-startup/gate/51-products.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base c7b7d82 --suites cl/product-launch`.
- Recorded [r10754](../sources/03-deploy.txt), [the x86-64 actions](../sources/03-x64.txt) and [the AArch64 actions](../sources/03-arm64.txt). Each worker is independently started. A restored producer image is checked by hash, and the controller rejects wrong values or missed releases.

### Why

A fresh process excludes accidental reuse of live host services. Changing a macro and changing a runtime callee are different cases. A compiler may legitimately reuse unchanged consumer instructions when the receiving world supplies the new helper.

### What worked

Both jobs passed. The host test changed service registration order and result while preserving a shared captured cell. A warm scalar launch used one stored image. Under ASDF, initial compilation visited five files. An unchanged load compiled nothing. The macro edit compiled the macro and consumer, then missed only the consumer's machine code. The helper edit compiled helper and consumer, but only the helper machine code missed. Replies were 42, 43 and 45. A saved old consumer produced 42 after the macro edit and 44 after the helper edit. Each generation replayed from disk with all three product hits.

### What didn't work

No fixture failed. Native identity and ASDF dependency identity are different. Using an ASDF recompile event as a native miss counter would have overstated the cost of the helper edit.

### What I learned

The host services, initializers and cells supply values at installation or call time. A new bytecode program can lower to exactly the old native target input, yet be linked to a new live helper.

### What was tricky to build

Saved ASDF state must reconnect with the same system configuration. The producer mutates provider text with the same timestamps so the test exercises the checked source dependency mechanism. The consumers use `Systems.resume` and require empty action histories before entry. They also check the stored load counter.

### What warrants a second pair of eyes

Inspect the selector and the association between group order and native lookup observations. The claims apply to these compiler settings and exact fixtures. Counts are measurements of this implementation.

### What should be done in the future

Run the timed rotation on uu and report startup through the first response including Node startup and image read. Use separate instrumented workers to distinguish target costs from rebuilding bytecode.

### Code review instructions

Read [the worker](../scripts/02-application.mjs), [the controller](../scripts/02-run.py), [the ASDF graph](../scripts/02-sample/sample.asd) and [the deployment configuration](../gate/51-products.ts). Check old and new answers and which unedited modules avoid rebuilding.

### Technical details

The application selects helper, consumer and independent source files. The store budget permits one library the size of the largest grouped PERF-03 library plus digest for each of three files in each of three generations. The controller gives every timed empty launch a new private directory. Every warm launch uses the product of a separate receiving process.
