---
Title: Diary
Ticket: CTK-JS-041
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T16:40:53.528479761-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary


## Step 1 — Set up a matched native profile

The experiment starts from the guarded configuration at `d8466cc`. I kept the JS-040 pass list and used the 200-render workload for both metrics so they refer to the same machine code.

### Prompt Context

**User prompt (verbatim)**

> ok, profile, and then address the findings. Create a new ticket, and commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

**Assistant interpretation** Profile the optimized React SSR configuration from CTK-JS-040, address a measured cause and check its effect against Node.

**Inferred user intent** Find out where the remaining execution time goes and make a demonstrable improvement without conflating earlier work.

### What I did

Opened the ticket with docmgr. Reused the JS-023 input, expected output and Callgrind reader, the JS-027 symbol mapping and the JS-040 selection list. Started `batch bash "$Q/scripts/01-profile.sh" before` from the worktree root.

### Why

An old profile includes a large equality cost since removed. A sampled instruction address shows where execution spends cycles. Inclusive edges identify which operations caused the work.

### What worked

`perf --version` reported 6.8.12. `batch perf stat -e cycles:u -- true` returned 377059 cycles outside the sandbox.

### What didn't work

`batch true` in the sandbox failed with `OSError: [Errno 30] Read-only file system: '/run/user/1000/batch.start'` and the analogous error on `batch.lead`. The approved external invocation succeeded. `ls ttmp/2026/12/{11,12}/CTK-JS-02{7,8,9}*/scripts` reported `zsh:1: no matches found: ttmp/2026/12/11/CTK-JS-027*/scripts`. The three tickets are all under December 12.

### What I learned

The existing cost reader accepts absolute paths. Setting argv for the import avoids writing its original ticket's reports.

### What was tricky to build

Numbers in native symbols refer to a particular build. Each profile gets its own names file, host and binary under the ignored scripts/work directory.

### What warrants a second pair of eyes

Inspect self costs separately from inclusive edges. Nested edges count some instructions multiple times.

### What should be done in the future

Select the next optimization from this profile and verify the affected boundary.

### Code review instructions

Read scripts/01-build.ts for the options and scripts/02-costs.py for symbol mapping. `Q` denotes this ticket directory.

### Technical details

The native binary runs under the WASI host. The script checks the fresh Node capture against the pinned output and checks the output after each profiler. Sampling uses the previous JS-027 frequency of 997 Hz.

## Step 2 — Trace the repeated work behind enumeration

Checkpoint `799cca3` established the inputs. The cycle profile spread across several functions, but the call graph exposed a single expensive pair of own-key queries in every specialized enumeration.

### Prompt Context

See Step 1 for the verbatim request. This step continues the guarded React SSR investigation.

### What I did

Reviewed `sources/before.self.tsv` and `sources/before.edges.tsv`, the generated body of `__ctkw_f264`, and the implementations of `SSREnumerate`, `OwnPropertyKeys`, `ShapeChanged` and `ObjectCreateMap`. Submitted `batch bash "$Q/scripts/03-timing.sh" js041-before` as r4714 before changing runtime sources.

### Why

A single 4.30% sampled function understates the whole operation. The walk also builds multiple arrays and appends one name at a time.

### What worked

`batch bash "$Q/scripts/01-profile.sh" before` passed. Perf recorded 3,186 samples. Valgrind 3.22.0 counted 11,331,583,623 instructions, with output `51078 891038458` on both runs. The selector reported strings 1, dispatch 3, indexed 14, scan 1, output 1.

### What didn't work

Early `head -30 "$Q"/sources/before.self.tsv` and `head -58 "$Q"/sources/before.edges.tsv` reported `No such file or directory` while Callgrind was still running. Waited for its completed profile. `cat "$D"/CTK-JS-038*/design-doc/02*` and `head -45 "$D"/CTK-JS-035*/scripts/*timing*.sh` hit `no matches found`. Used JS-038's 01 and JS-040's timing patch.

### What I learned

The 613,200 enumeration entries caused twice as many own-key calls. SortedDictionaryEntries ran 613,200 times. Matching counts alone do not identify the sorted object.

### What was tricky to build

The general list builder serves both the terminal parent and the receiver. Separate those paths in the change so their remaining work can be identified.

### What warrants a second pair of eyes

Indexed element transitions can occur independently of ShapeChanged. A cached statement about named keys must never hide an element. A second concern is reconfiguration of an existing hidden property without a new dictionary entry.

### What should be done in the future

Implement the guarded enumeration shortcut, check prototype mutation and verify whether the dictionary sorts actually disappear.

### Code review instructions

Start at apps/js/runtime/keys.rtq and compare the two new guards against OwnPropertyKeys. Check the lifetime of info on a prototype map in maps.rtq.

### Technical details

`batch bash "$Q/scripts/03-timing.sh" js041-before` uses the existing temporary JS-040 patch with only Node and the guarded configuration selected. No permanent benchmark switches. The gate uploaded the baseline tree before implementation.

## Step 3 — Reuse the prototype proof and fill receiver snapshots directly

The measured baseline is committed as `17a29ec`. The change belongs in the JS runtime implementation of the existing optional enumeration operation. Neither the choice of IR nor the recognized source program changed.

### Prompt Context

See Step 1 for the verbatim request. This step continues the guarded React SSR investigation.

### What I did

In `base.rtq` I renamed the unused tagged field of PrototypeInfo. Extracted `EnsurePrototypeInfo` from `ObjectCreateMap` in `maps.rtq`. `ShapeChanged` clears the proof in `ics.rtq`. Added `EmptyEnumerableParent` and `OwnEnumerationKeys` in `keys.rtq`. Extended `ssr-enumeration.test.ts` with a native comparison against Node.

### Why

An empty enumeration is a fact about the individual prototype. A general map can be shared by different objects, and dictionary entries can change without changing their map. Only a marked private prototype may acquire the proof. An array snapshot still belongs to one invocation of the loop.

### What worked

r4714 completed both timing jobs successfully. CTK took 1,105.880 ms after startup subtraction. `node --conditions=ctk-source apps/js/src/cli.ts rtq check` accepted 46 classes and 621 builtins. `batch bash "$J/scripts/02-test.sh" --test-name-pattern='SSR enumeration rechecks' apps/js/test/ssr-enumeration.test.ts` passed 1/1 in checks mode. Its Node reference covers adding a hidden key, making it enumerable, deleting it, adding an index, custom prototypes, an extended chain and a wrapped string.

### What didn't work

No implementation or test failures at this step. The source declaration of `DescriptorKey` returns Object, so the new loop uses that type before excluding symbols. The timing state text had trailing spaces stripped before the evidence commit.

### What I learned

`MarkPrototype` can succeed for the global object without making the map private. `MapIsPrototypeMap` is therefore checked separately. Array elements can be changed without a named shape change, and wrapped strings have virtual indices. Those cases require a check each time.

### What was tricky to build

`AllocateJSArray(capacity, 0, PackedElements())` initializes unused slots as holes. The loop writes only enumerable non-symbol keys and publishes length once, with no intervening user calls. No receiver values or lists are reused across iterations.

### What warrants a second pair of eyes

Review shape changes before named additions, attribute edits, deletion and prototype replacement. Check that copying a prototype map preserves the same owner's PrototypeInfo and that the Object.create result map stays intact.

### What should be done in the future

Complete the post-change profile and timing. Use the same code revision for both.

### Code review instructions

Follow `apps/js/runtime/keys.rtq:180–237` into `apps/js/runtime/ics.rtq:72` and `apps/js/runtime/maps.rtq:610`. The new test is the second in `apps/js/test/ssr-enumeration.test.ts`. `J` denotes the JS-040 ticket.

### Technical details

The parent proof is initially undefined, true only after observing the empty list and undefined after invalidation. Root maps and ineligible parents keep their ordinary inspection. The child snapshot takes at most one slot per descriptor. `ForInNext` and property value reads retain their original positions.

## Step 4 — Measure the finished renderer and identify residual costs

Implementation commit `25c3b40` changes the two steps of the existing JS enumeration operation together. Matched profiling confirmed the parent repeatedly contributed no keys, while descriptor-backed receivers could build their snapshots directly. The scheduled timing comparison showed an 11.47% reduction.

### Prompt Context

See Step 1 for the verbatim request. This step continues the guarded React SSR investigation.

### What I did

Ran `batch bash "$Q/scripts/01-profile.sh" after` followed by `batch bash "$Q/scripts/03-timing.sh" js041-after`. Compared the two self and edge tables. Reviewed the emitted calls in the retained assemblies and used `tools/bench-js/render.ts:32–45` to recompute adjusted medians from both scheduler JSON files. Checked all eight startup and renderer cells against their expected results.

### Why

The sample ranking alone cannot distinguish rare execution from completely eliminated code. The call graph separates parent queries from the receiver fallback. The reserved timing CPU gives an independent execution measurement.

### What worked

Both profiler executions matched Node. Perf reported 2,822 samples. Whole-process Ir fell from 11,331,583,623 to 10,027,323,016. The parent called OwnPropertyKeys once and no receiver needed it. Collections fell from 159 to 120. Request r4717 passed both jobs on uu. The CTK medians were 1,105.880 and 979.089 ms. The Node medians were 307.778 and 311.094 ms.

### What didn't work

No measurement failures. When documenting input preparation, `head -30 "$O"/scripts/01*sh` and the subsequent `rg` on `"$O"/scripts/01*.sh` reported `no matches found`. The correct generator is `01-input.ts`. I inspected it and documented the fresh-checkout command. The files were already present here so this run reused them. Removed trailing spaces from the after state report as for the baseline.

### What I learned

`ForInNext` kept all 1,093,800 calls. Only the snapshot construction changed. The instruction count of GetProperty stayed constant while its share of cycles grew. Both runs still had 1,595,863 LoadICMiss entries.

### What was tricky to build

The per-function native symbols differ across builds. I used each binary's own index mapping. One incoming edge can include a collection charged to the allocating caller, so the collector and enumeration reductions are reported separately.

### What warrants a second pair of eyes

Review `sources/after.edges.tsv` for the single fill, the missing receiver fallback edge, and the unchanged next-key calls. Node and CTK compare within each timing request. These are independent builds, not a controlled estimate of the two individual shortcut effects.

### What should be done in the future

Check which bytecode offsets cause the recurring LoadICMiss calls. The training data suggests inherited function properties, but the current functional edge report cannot prove that site-level attribution.

### Code review instructions

Read design-doc/01 for the lifecycle of the proof, exact commands, input hashes and limits. Verify that `git diff -- tools/bench-js/js.ts` is empty. No compiler push, full suites or integration request.

### Technical details

The baseline and changed timing trees were `ba36f23d9992b453` and `f6184ab57b2d91ed`. The timing patch was reversed after each request. The complete local profile outputs remain ignored and the compact TSV and JSON evidence is tracked.
