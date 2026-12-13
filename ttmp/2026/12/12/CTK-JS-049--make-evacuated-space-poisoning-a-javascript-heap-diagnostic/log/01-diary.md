---
Title: Diary
Ticket: CTK-JS-049
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Evidence, delivery, implementation and measurement of the retired-space fill policy."
LastUpdated: 2026-12-12T20:49:13.809796505-05:00
WhatFor: "Review the experiments and their limits."
WhenToUse: "When reproducing CTK-JS-049."
---

# Diary

## Step 1 — Determine who still reads the old space

I started at `3fc372c` on `ctk-js-045/ssr-construction`. Before deciding where the write belongs, I looked for tests that would fail if it disappeared. One test uses a deliberately incomplete field visitor and disables automatic verification. A verifier-only switch would take away the specific diagnostic the test exercises.

### Prompt Context

**User prompt (verbatim)**

> Ok, create 049, write design doc, Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
>
> Then implement, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

**User follow-up (verbatim)** “Leave timing to the coordinator”

**Assistant interpretation** Deliver the design before applying the runtime change. Use the existing React workload and keep validation local and focused.

**Inferred user intent** Evaluate the least expensive remaining SSR opportunity while preserving the collector's debugging facilities.

### What I did

- Probed `docmgr status --summary-only`, `docmgr ticket list --ticket CTK-JS-049` and `remarquee --help`. The workspace contained 96 tickets and no 049. The installed upload tool exposes the upload command. Node is v24.18.0 and Valgrind is 3.22.0.
- Used `docmgr ticket create-ticket`, `docmgr doc add` and `docmgr task add`. The `docmgr milestone record` dry run covered tasks and changelog. Applied operation `investigation`.
- Read the collector in `apps/js/runtime/gc.rtq`, option bindings in `src/rtq/gc.ts`, class initialization in `src/rtq/lower.ts`, and the host-memory probes in `test/gc.test.ts`. Checked CTK-JS-005 section 5.9 against current code and inspected `CTK-JS-044*/sources/edges.tsv` and `CTK-JS-047*/sources/count.json`.

### Why

The native helper also initializes real objects. A global change to memory.fill would alter other callers and corrupt the meaning of the experiment.

### What worked

The GC caller alone had 111 fills costing 465,571,185 inclusive instructions in 044. The current collector still performs one full fill after verification. The runtime already exposes both the effective verifier setting and stress interval.

### What didn't work

- `ls apps/js/*AGENTS*` reported `zsh:1: no matches found: apps/js/*AGENTS*`. Confirmed with `find apps/js -name AGENTS.md` that the root rules apply.
- `rg -n 'MemoryFill\(|memory.fill|gc_interval|GcInterval|verify: false|interval: 1' apps/js/{src,rtq,test,runtime} --glob '!*.listing'` included an extra path and reported `rg: apps/js/rtq: No such file or directory (os error 2)`. The bindings are under `apps/js/src/rtq`. Direct file reads confirmed them.

### What I learned

The post-collection verifier writes object-start and box bitmaps into the retired region. Filling before verification would leave some of the region unpoisoned. The stress interval can be set independently of verification.

### What was tricky to build

The visitor test uses the same class description for verification and evacuation. A missing field can escape both walks. Stress-only poisoning lets the test inspect the stale field before a separate class-invariant check.

### What warrants a second pair of eyes

Ensure `PrepareNextSpace` can still replace a too-small region in every mode, and check which writes initialize live objects.

### What should be done in the future

Write and publish the policy matrix and a worked example before changing the implementation.

### Code review instructions

Start at `gc.rtq:138–172` and `gc.test.ts:389–423` at `3fc372c`. Compare the probe with the current `VerifyHeapEnabled` binding and `GcInterval` global.

### Technical details

`0xf1` repeated eight times produces a word with low bits 01. The forwarding word has low bits 11. One is deliberately invalid and the other must remain readable during evacuation.

## Step 2 — Establish a matched input and draft the design

The previous measurements came from two separate revisions. To attribute the difference to the runtime change I started a fresh baseline from the branch tip. The 045 harness archives exactly the requested frontend, verifies both input hashes and checks the native output against Node.

### Prompt Context

See Step 1. The measurement covers instructions. Timing jobs remain with the coordinator.

### What I did

- Defined `A=ttmp/2026/12/12/CTK-JS-045--initialize-fresh-packed-array-literals-directly` and `T=ttmp/2026/12/12/CTK-JS-049--make-evacuated-space-poisoning-a-javascript-heap-diagnostic` at the worktree root.
- Ran `batch bash "$A/scripts/01-count.sh" 3fc372c "$T"`. Used the same harness and destination on the retry.

### Why

The 047 measurement predates the constant extraction in `40b079f`. The table still has sixteen entries. A clean pre-change count avoids inferring binary equivalence from that fact.

### What worked

The approved batch retry reported `react-ssr200.js: OK` and `profile.json: OK` before compiling.

### What didn't work

`batch bash "$A/scripts/01-count.sh" 3fc372c "$T"` exited 134 in the sandbox before launching the workload. The queue lock failed with `OSError: [Errno 30] Read-only file system: '/run/user/1000/batch.start'`, followed by `Fatal Python error: _enter_buffered_busy: could not acquire lock for <_io.BufferedWriter name='<stderr>'> at interpreter shutdown, possibly due to daemon threads`. Waited for exit, requested escalation and retried through batch outside the sandbox.

During the guide revision, `python3 - "$D"` with inline replacements failed at `batch bash "$run" 3fc372c "$out"` with `SyntaxError: invalid decimal literal`. A quote at the end of a triple-quoted replacement closed the string early. No changes to the guide were written. Retried with a slice between two known lines and reviewed the result.

### What I learned

The invocation completed successfully. `sources/before.json` records 7,930,141,969 Ir, exactly the 047 total. The saved Node stdout line is `51078 891038458`. The harness required full native output equality before emitting the count.

### What was tricky to build

Draft review notes, made before the second pass on the guide.

- Comprehension. The first diagram introduces roots before explaining what the compiler preserves. The diagram in 1.2 uses a scan cursor before introducing the advancing top. Explain those dependencies in place. State the policy in the opening and illustrate what a caller actually passes.
- Technical corrections. The reproduction example would overwrite the ticket's own evidence. Give it a new scratch directory in the worktree. Reference the measured baseline instead of a future count. Show how the second move demonstrates real reuse, not just two surviving reads.

### What warrants a second pair of eyes

Check the difference between the 044 inclusive edge, the new baseline and the final comparison. Only the first one observes the edge directly.

### What should be done in the future

Deliver the revised guide before touching the fixture or runtime.

### Code review instructions

Compare `sources/before.json` with `CTK-JS-047*/sources/count.json`. Inspect `apps/js/src/native-costs.ts` for the exact stdout check.

### Technical details

The installed `remarquee upload bundle --help` advertises `--remote-dir`, `--toc-depth` and `--non-interactive`. The worktree-local scripts/work directory is ignored for temporary files.

## Step 3 — Deliver the intern guide

The completed guide covers how live roots are recorded, two movements of a heap number, the independent stress and verification settings, and the ownership of three different fills. I revised the examples against the source before uploading this version.

### Prompt Context

See Step 1. The design must be available to the reader before implementation.

### What I did

Ran `docmgr doctor --ticket CTK-JS-049 --stale-after 30` and the following upload. Here `D` is `$T/design-doc/01-when-a-copying-collector-can-leave-old-bytes-alone.md`.

```bash
env TMPDIR="$(realpath "$T/scripts/work")" remarquee upload bundle "$D" \
  --name "CTK-JS-049 When a copying collector can leave old bytes alone" \
  --remote-dir /ai/2026/12/12/CTK-JS-049 --toc-depth 2 --non-interactive
```

### Why

Deliver the proposed decision with the baseline and a runnable test plan. Keep the subsequent measured result in the ticket without replacing the reader's copy.

### What worked

The doctor passed. The approved upload returned `OK: uploaded CTK-JS-049 When a copying collector can leave old bytes alone.pdf -> /ai/2026/12/12/CTK-JS-049`.

### What didn't work

No delivery failures.

### What I learned

The uploaded file is the reviewed design as of this step. Cloud acceptance is the available evidence, with physical device sync unobserved.

### What was tricky to build

The trace has to distinguish the forwarding header from the number payload. Inspecting the header for unchanged bytes would give the wrong expectation in a successful ordinary collection.

### What warrants a second pair of eyes

Check the option table against explicit `verify: false` even when toolkit checks are enabled.

### What should be done in the future

Run the proposed ordinary-mode check against the unchanged collector first.

### Code review instructions

Start with Sections 2, 3 and 5 of the guide, then compare Section 7 with the test.

### Technical details

The bundle has one Markdown input and a two-level table of contents. The evidence file names are relative to the ticket.

## Step 4 — Keep the write in both diagnostics and test ordinary reuse

The two-move test failed on the old collector at the retired payload, with the live copy still correct. After guarding the write in `CollectGarbage`, the ordinary case and the existing diagnostic cases passed. No allocation path, visitor, root handling, verifier or host operation changed.

### Prompt Context

See Step 1. **Commit (design)** `9630881` — “CTK-JS-049: document the collector fill policy and measure the starting workload”.

### What I did

- Changed the local `gcModule` test helper to take named verification and interval settings. Reused the existing `unverified()` module for the ordinary case. The intentionally broken class test now explicitly requests stress without verification. The graph case uses `ZAP_BYTE` for its positive check.
- Ran `batch node --conditions=ctk-source --test --test-name-pattern='ordinary collection' apps/js/test/gc.test.ts` against the existing runtime. Compared its observed failure with a direct decoding of the poison pattern.
- Guarded the single `MemoryFill(from, 241, fromEnd - from)` with `VerifyHeapEnabled() || GcInterval() != 0`. Adjusted comments in `src/rtq/{gc,lower}.ts` and the app README. Used `HeapView.read` on live copies in the final test to also validate their maps. The retired payload is a raw host read because the header is now a forwarding word.
- Ran `batch node --conditions=ctk-source --test --test-name-pattern='ordinary collection|keeps exactly|visitor misses' apps/js/test/gc.test.ts` and `batch node node_modules/typescript/bin/tsc --noEmit -p apps/js/tsconfig.json`. All queued commands used the approved access to the shared lock.

### Why

Placing the condition in rtq directly expresses the policy and reuses the two existing predicates. A new build setting would add a third control for a behavior already specified by the two diagnostics.

### What worked

Four focused tests passed. The graph case in the existing runtime fixture checked verification-only behavior through both of its memory adapters, Mid and WebAssembly. The new ordinary case and the missed-visitor case use the fixture's Mid memory view. The workspace type check exited 0. These are direct collector checks, independent of the native application benchmark.

### What didn't work

The deliberate regression run before the fix reported `AssertionError [ERR_ASSERTION]: no fill of the retired space` at `apps/js/test/gc.test.ts:317:10`. Actual `-7.478635795308384e+240`, expected `42.5`. `node -e "console.log(Buffer.alloc(8, 0xf1).readDoubleLE())"` printed exactly `-7.478635795308384e+240`. No unexpected failures.

### What I learned

The occurrence of `0xF1` can be tested without any new counters. Reading the original payload before reuse detects the write, while reading a different live value after reuse shows the destination did receive the second copy.

### What was tricky to build

The original test intentionally selected `verify: false` to inspect a damaged object. That alone now selects an ordinary collection. Its stress-only setting both preserves the corruption evidence and distinguishes the new policy from a verifier-only guard.

### What warrants a second pair of eyes

Check the guard's scope against both calls that follow it. Neither capacity planning nor limit reset may become conditional. A latent missed reference may now survive longer before showing symptoms in ordinary mode.

### What should be done in the future

Take the post-change native count at the next committed revision.

### Code review instructions

Review the small change in `apps/js/runtime/gc.rtq` first. In `gc.test.ts` compare the unverified fixture's two copies, the graph test's `ZAP_BYTE` check and the broken visitor's manual verifier call.

### Technical details

Each collection uses the saved source bounds. In the ordinary case the only object's header changes on evacuation. The memory check looks eight bytes past that header's address. The first and second payload values are exactly representable in binary floating point.

## Step 5 — Measure the committed runtime

I used the same archived-frontend build and native Callgrind harness as Step 2. The only executable runtime change is the predicate around the fill. No broad suite, gate request or scheduled timing was submitted.

### Prompt Context

See Step 1. **Commit (code)** `c5aeeef` — “CTK-JS-049: poison evacuated JS heap space only during verification or stress”.

### What I did

- Ran `batch bash "$A/scripts/01-count.sh" c5aeeef "$T"` with the Step 2 paths. The input script verified the bundle and profile hashes before building.
- Inspected `git diff 3fc372c..c5aeeef -- apps/js/runtime/gc.rtq` to check the location of the condition and the independent capacity and allocation-limit updates.

### Why

The baseline and candidate start from the same branch and use the same input and host. The existing SSR harness checks the benchmark's output directly and includes the native host in the total.

### What worked

Valgrind 3.22.0 reported `I   refs:      7,464,570,229`. The output matched Node 22.23.5 (`51078 891038458`) and the native object remained 3,645,360 bytes. The counts for all six selections agreed with the baseline. The saved list of 43 selected operations and all 14 observed call counts agreed too.

### What didn't work

No count or output mismatch. This harness retains an excerpt of JS call sites and the whole-program count. It does not emit every runtime edge. The 111 fills are historical evidence from 044, not an independent recount here.

### What I learned

The saving is 465,571,740 Ir, or 5.870913% of the pre-change count. It exceeds the 044 inclusive edge by 555 Ir. The agreement makes the hypothesis credible without needing another profile. The residual is too small to warrant another experiment and cannot be assigned to a specific instruction with these records.

### What was tricky to build

The recorded JS call at `retryNode#2bd39b956f0b@112 JSAllocateArrayLiteral` fell from 212,148,156 to 124,067,016 inclusive Ir despite still running 451,600 times. This is the only saved call row whose cost changed. Descendant work charged to an allocation can change without removing the allocation. The 88,081,140 Ir difference is part of the 465,571,740 Ir total.

### What warrants a second pair of eyes

Keep the default-mode stale-reference trade-off visible when interpreting the result. Neither peak heap usage nor elapsed time is measured in this experiment.

### What should be done in the future

The coordinator can use `3fc372c` and `c5aeeef` for matched wall-clock measurements. There is no timing request from this ticket.

### Code review instructions

Compare `sources/before.json` and `sources/count.json` in this ticket. The same comparison can be made in a scratch directory with the guide's Section 7 commands, substituting `c5aeeef` for HEAD. Review `git diff 3fc372c c5aeeef -- apps/js` for the implementation and tests.

### Technical details

The bundle SHA-256 was `817d8a8a1d82d2a1f7ba88669b5ae41f3419709f04512c5b3b5d67cf1a8083f0`. The profile SHA-256 was `ba198dd43ecd7e0033401c99d674604c9ea2a81cabd337c866f38826221acb13`. The selection counts were strings 1, dispatch 3, iteration 34, construction 6, scan 1 and output 1. Both captures used the same five explicitly enabled experiments. Construction is selected by iteration.

`docmgr ticket close --ticket CTK-JS-049` marked the index complete, and `docmgr doctor --ticket CTK-JS-049 --stale-after 30` passed. Verified relative links and code fences in the index, guide and diary, all task checkboxes and the JSON arithmetic. `git diff --exit-code 9630881 -- "$D"` confirmed that the delivered design remains unchanged.

## Step 6 — Reconstruct the call costs for the vault article

The follow-up requests a published project report. I used the existing 049 ticket for the full article and the existing dated Projects folder for the vault copy. The design uploaded earlier describes the intended policy. A retrospective can now teach an additional result about how inclusive costs move when an allocation triggers collection.

### Prompt Context

**User prompt (verbatim)**

> write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
> Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** Write a standalone report in the same series as 045–047, commit the report alone in the vault and push that commit.

**Inferred user intent** Preserve both the engineering decision and the evidence for it so a reader can assess future profile results independently.

**Prior results commit** `5c7903f` — “CTK-JS-049: record the measured SSR reduction and close the collector investigation”.

### What I did

- Checked `git -C ../../go-go-parc status -sb` and the head and layout of the existing series. The vault was on main at `018707a`. The two untracked items under Research/2026/11/26 are unrelated.
- Used `docmgr doc add` and `docmgr task add` to add the publication to this ticket. Followed the literal through `whole.ts`, `js.rtq`, `elements.rtq`, the precise mode in `packages/mid/src/opt/gcroots.ts` and the collector. Read the retained bundle at lines 4273 and 5616–5625 and the checksum comparison in `native-costs.ts`.
- Grouped `CTK-JS-044*/sources/edges.tsv` with Python's tab-delimited DictReader. Compared the paired 049 JSON files. Verified the standard YAML reader with a minimal document and probed the installed Mermaid parser with a two-node graph.

### Why

The earlier 044 capture distinguishes host calls by caller. The matched 049 counts cover selected JS sites. Separating them makes it possible to show why a direct array allocation got cheaper without promoting a historical count to a measurement of the new executable.

### What worked

Across 19 recorded callers of `[host] ctkw_memory_fill` I counted 1,301,988 calls and 574,206,161 inclusive Ir. The 111 collector calls account for 0.00853% of the calls and 81.08% of their inclusive Ir. The 049 program difference divides exactly by 111. The savings at the array site equal 21 times that quotient. The earlier array allocator entered the slow path 21 times. These are consistency checks, with no new profiling request.

### What didn't work

- `ls -d ../../*/node_modules/mermaid ../*/node_modules/mermaid` under zsh reported `no matches found: ../../*/node_modules/mermaid`. Used `find` to locate the existing pnpm installations.
- `node --input-type=module -` with `mermaid.parse('flowchart TD\n    A[Root] --> B[Object]')` in plain Node reported `TypeError: DOMPurify.addHook is not a function`. Initialized a JSDOM window and document from the installed jsdom 28.1.0 before importing Mermaid 11.15.0. The same probe then returned `diagramType: 'flowchart-v2'`.

### What I learned

The SSR driver hashes the last rendered string. Its stdout checks length and a 32-bit hash. The harness compares stdout exactly. This is a useful, bounded claim about application behavior.

### What was tricky to build

A call edge aggregates a pair of functions even when several source locations can reach one callee. The final write-up must explain the distinction before using the historical 21 calls.

### What warrants a second pair of eyes

Check the denominator for each percentage and the distinction between the call site and the shared allocator. Confirm that the poison changes neither root saving nor allocation initialization.

### What should be done in the future

Publish and check the full article against the committed vault blob, preserving other work in the vault.

### Code review instructions

Compare the two JSON files, then inspect `CTK-JS-044*/scripts/05-costs.py` for the edge grouping. Use the stable revisions in the article for source inspection.

### Technical details

The installed tools and local captures are sufficient. This is a project report about this implementation and measured workload. No external comparison or new timing run is required.

Before the final editing pass I identified three points to clarify. Define poisoning on first use and linear memory at the host call. Distinguish the historical mean fill cost from individual costs. State which two revisions the arithmetic actually compares and avoid implying that an exact quotient establishes the number of collections.

### Publication result

The article's Python example printed `19 1301988 574206161` and `465571740 88081140 (4194340, 0)`. Both Mermaid diagrams parsed as flowchart-v2 and the shell example passed `bash -n`. All three wiki targets resolved. The new note was staged alone with `git -C ../../go-go-parc add -- "$N"`, then committed with `--only`. GNU `cp -n` warned that its behavior is non-portable. File comparisons passed before and after the push. `git -C ../../go-go-parc push origin HEAD:main` advanced the vault from `018707a` to `7f9d59f`. Compared `git show "origin/main:$N"` with the 43,027-byte publication copy. Its only difference from the full ticket article is frontmatter. The earlier reMarkable design is unchanged.
