---
Title: Native memory snapshot diary
Ticket: CTK-CL-RET5
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://packages/run/src/native/host.c
      Note: Native process memory and export lookup
    - Path: repo://packages/run/src/native/instance.ts
      Note: Long-lived synchronous host client
    - Path: repo://packages/run/src/native/snapshot.ts
      Note: Checked page-based host reply decoding
    - Path: repo://packages/run/test/instance.test.ts
      Note: Protocol, growth and lifetime controls
    - Path: repo://ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/scripts/20-memory-probe.mjs
      Note: Design probe of decoder and growth behavior
    - Path: repo://ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/scripts/21-results.mjs
      Note: Paired Scheme result representation experiment
    - Path: repo://ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources/24-transfer-review.md
      Note: Transfer contract and experimental boundaries
ExternalSources: []
Summary: Implement and measure bounded reads from a persistent native instance.
LastUpdated: 2026-12-15T21:54:15.114525462-05:00
WhatFor: Reproduce the exact rational result and review transport checks.
WhenToUse: When changing the native host or consuming memory from a compiled result.
---

# Native memory snapshot diary


## Step 1 — Locate ownership and measure the rational result footprint

I used the new review worktree at `eb52f45`. I traced a scalar result through the same compiler and host a caller would use, then instrumented the WebAssembly decoder for the valid byte ranges. This gives a useful observation before selecting an encoding.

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

**Assistant interpretation** — add the smallest Run operation that lets a Scheme caller observe graph-valued results. Keep the distinct Common Lisp activation contract intact.

**Inferred user intent** — verify real clients, keeping the reusable component independent of their language-specific encodings.

### What I did

- Read the ticket guide and compared `nativeInstance`, `nativeWindow`, Scheme's `decode`, `ctkw_export` and the allocation and growth code in `runtime.c`.
- Registered `gate/68-snapshot.ts` for `cl/review-snapshot` and ran `scripts/20-memory-probe.mjs` through the local Gate.
- Probed the Node hex reader, a Mid memory that grows from zero to one page and the two Scheme compiler routes. Saved the raw [job](../sources/20-probe.txt) and [verdict](../sources/20-preflight.txt).

### Why

The long-lived process already retains globals and a linear memory per instance. The alternative of borrowing a Lisp scratch image cannot preserve this module's state. A result checksum alone cannot exercise a graph decoder.

### What worked

Local `r1` passed on tree `2524fc000ac511fb`. Both routes returned a valid native scalar, and WebAssembly yielded the expected text. Memory growth returned the old size zero, then −1 at the declared maximum.

### What didn't work

No development command failed. The assertion for a truncated WebAssembly prefix intentionally observed `RangeError`. Piping a directory listing to `head` displayed `ls: write error: Broken pipe` after finding the job directory. This did not affect the Gate job.

### What I learned

The decoder read 224 distinct bytes in [66,120, 68,208), a span of 2,088 bytes. The smallest absolute prefix is 68,208 bytes for this layout. A full read uses 131,072 bytes. Native and WebAssembly both returned the word 68,195 here. Only the decoded result is a correctness requirement.

### What was tricky to build

The probe of `Buffer.write(str, 'hex')` wrote one byte for `ŦŦ`. Checking the count alone is insufficient. Explicitly require ASCII hexadecimal and exact length. Use fresh unpooled backing storage so a reader cannot reach unrelated bytes through `DataView.buffer`.

### What warrants a second pair of eyes

Verify the complete range against the live extent in the native host, including zero-length reads and the exclusive end. Check that a later call cannot mutate a previous copy.

### What should be done in the future

Add `snapshot(offset, length): DataView` to `NativeInstance`, then test actual decoded output, growth, corrupted replies and isolation on both native hosts.

### Code review instructions

Compare the output with `apps/scheme/src/values.ts` and inspect the size update in `packages/run/src/native/runtime.c`. The local command exercised x64 only.

### Technical details

```sh
docmgr doc add --ticket CTK-CL-RET5 --doc-type log --title "Native memory snapshot diary"
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/gate/68-snapshot.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base eb52f45 --no-supersede --suites cl/review-snapshot
```

## Step 2 — Expose one owned snapshot operation and test cross-page transfers

The owning object is the persistent native instance. The new method accepts explicit byte counts, returns only the requested bytes and leaves the source module unchanged. I tried a page offset fault to confirm that ordinary scalar checks cannot substitute for tests of the copy itself.

### Prompt Context

See Step 1 for the request. Probe commit `7fcff2a` measured baseline reads. Implementation commit `8415440` added the host, client, documentation and tests.

### What I did

- Added `snapshot(offset, length): DataView` in `packages/run/src/native/instance.ts`. It checks the instance is open, and delegates to `native/snapshot.ts` for one bounded read protocol.
- Extended `host.c` with a decimal request and bounded hexadecimal reply. The host looks up the instance and an exposed linear memory, then checks the live size. Each reply carries up to `CTKW_PAGE` bytes.
- Added Run tests for independent copies, release, growth from zero, empty reads, boundary overlap, malformed input and private memory. Published a typed Scheme example in `packages/run/README.md`.
- Pointed `gate/68-snapshot.ts` at `scripts/21-results.mjs` to exercise the actual native protocol on the two Scheme routes. Captured both a deliberately broken and a corrected run.

### Why

A complete snapshot can be much larger than a JavaScript string when hex encoded. The native machine already uses a 65,536-byte page and the reader used the same buffer size. Bounding replies by one page keeps temporary storage bounded and exercises multiple reads from a pipe on large replies. Each command validates the whole remaining range so an oversized read fails before allocating its destination. A separate binary protocol would duplicate the host framing and complicate the existing scalar call path.

### What worked

Local Gate passed all ten selected items on tree `a921c5c9fdc65cac`, with 23 tests in each Run mode and a clean Run type check. Both Scheme routes produced `(1/3 1/1180591620717411303424 5/2)` on the original snapshot, an exact prefix and a reconstructed span. The owned view still decoded correctly after another invocation and after close.

### What didn't work

- `npm run -s gate -- plan test --base eb52f45 --suites test/packages/run,typecheck/packages/run,cl/review-snapshot | tail -27` initially printed `error: unable to create temporary file: Read-only file system` and `fatal: updating files failed`. The plan needs Git's shared object store. Repeating the same plan with sandbox escalation succeeded.
- I deliberately replaced `offset + copied` with `offset` in the request. The first Gate command below failed three of nine items on tree `c6f39b36af3259ee`. Both Run modes read `184666684668n` where `-1162209624804426500n` was expected. Scheme read `(0 . 0)`. I restored the advancing offset before the next run. See [recorded diagnostics](../sources/21-fault-diagnostics.txt).
- `rg -l '21-results.mjs' /home/manuel/.cache/ctk-gate/gated/local-jobs/*/log |xargs -n1 grep -l 'byteReads'` returned 123 because the earlier planted-fault log lacked that string. The successful log was identified, checked and copied separately.

### What I learned

Both routes had the same counts on this fixture. An entire copy of 131,072 bytes caused 262,195 request and response bytes. A prefix of 68,208 caused 136,465. The 2,088-byte span caused 4,202. Wire counts derive from the concrete ASCII lines, including the request, prefix and newline.

### What was tricky to build

A range can start one byte into the source. The first read ends after 65,536 copied bytes here, independently of the guest's page boundaries. The test writes a word split across the transport boundary. The new request checks integer types in JavaScript, including offsets at the 32-bit exclusive end. The host independently checks the instance and uses `length <= size - offset` after checking `offset <= size`.

### What warrants a second pair of eyes

Confirm the host accepts any name for a memory export, rejects a function named memory, and reacquires the instance after growth. A new caller must get address and extent from the guest contract. A profiled range cannot be assumed valid on other inputs.

### What should be done in the future

Compare a guest-computed UTF-8 result area with these copies. Run the final ticket driver through the remote two-architecture suite and reserve uu for timings.

### Code review instructions

Read `packages/run/src/native/snapshot.ts` and `host.c` together. Then inspect `test/instance.test.ts` and [the local results](../sources/21-local-result.txt). The coordinator owns the integrated checkpoint.

### Technical details

```sh
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base eb52f45 --no-supersede --suites test/packages/run,cl/review-snapshot
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base eb52f45 --no-supersede --suites test/packages/run,typecheck/packages/run,cl/review-snapshot
```

## Step 3 — Measure what a guest-defined bytevector changes

I separated the language-level result representation from the host transport. The generated alternative evaluates the same three expressions and converts its answer to UTF-8 before returning. The host can then read an explicit count and a contiguous byte payload without following pairs, ratios and bignum limbs.

### Prompt Context

See Step 1 for the request. Commit `49e0dc3` preserved the decoder controls. Commit `935e0fe` added the guest-formatting comparison and timed driver.

### What I did

- Extended `scripts/21-results.mjs` to generate a second Scheme module using `number->string`, `string-append` and `string->utf8`. A probe on both routes exercised those library calls as compiled native code.
- Read each returned bytevector count as an unsigned little-endian 32-bit field, then copied only the payload beginning eight bytes after the base. The client derives the base from the actual result tag. This encoding remains local to the Scheme trial.
- Added `scripts/22-timing.sh` and `gate/69-snapshot-timing.ts` to isolate timed work on a reserved uu CPU. Added `scripts/23-summary.py` to check recorded observations and `sources/24-transfer-review.md` to explain range ownership.
- Submitted focused remote test `r7965` with the final production code and four-way comparison. The Gate upload names tree `91ca28b4889b8695`. Its verdict is pending at this entry.

### Why

Copying the observed span is only a profile-based control. A caller needs an explicit convention for changing data. A single bytevector provides that convention when the consumer wants printable text. A smaller payload can still take more total time if generated formatting is expensive.

### What worked

The [local comparison](../sources/22-compact-result.txt) produced the complete answer on both routes. Two snapshot calls transferred 38 payload bytes, including a four-byte count, in 123 wire bytes. This reduced copied bytes without changing the Run API. `docmgr doctor --ticket CTK-CL-RET5 --stale-after 30` reported all checks passed.

### What didn't work

No command failed in this step.

### What I learned

The printable representation has a cost the ordinary list module does not pay. Count the transfer and decode for an already computed result, then separately repeat the guest computation and read the result on every iteration. Charge the result-formatting work only in the second comparison.

### What was tricky to build

The bytevector's count occupies the low half of one eight-byte word. A decoder that used four as the payload displacement would turn the padding into visible bytes. The native test checks every answer against the complete expected string.

### What warrants a second pair of eyes

Check that both programs evaluate the same arithmetic. A UTF-8 string no longer preserves object identity or arbitrary Scheme graphs. Confirm that the compact fixture's count is read afresh on each iteration.

### What should be done in the future

Wait for `r7965`, then run the paired comparison with the timing configuration alone. Keep raw rows and the clock/interference record with the ticket.

### Code review instructions

Compare `apps/scheme/src/vectors.ts` with `payload` and `compare` in the driver. The baseline `20-memory-probe.mjs` remains reproducible on commit `7fcff2a` with its original `gate/68-snapshot.ts`. Current `68-snapshot.ts` runs the extended comparison.

### Technical details

The four strategy orders are `0132`, `1203`, `2310` and `3021`. Every method occurs once per position and every directed adjacent pair occurs once. The two-page methods make 4,864 snapshot requests per measured phase and compiler route. This matches CL-016's scalar transport batch, so each of the four rows uses `4,864 / (2 × 4) = 608` operations per method after a warm batch. Clock reads happen only in the timed path.

```sh
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base eb52f45 --no-supersede --suites cl/review-snapshot
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base eb52f45 --no-supersede --suites test/packages/run,typecheck/packages/run,cl/review-snapshot
```

## Step 4 — Qualify the persistent host on both architectures

The remote request completed after a long queue on shared hosts. Both architectures ran the original scalar tests, the fixed leaf tests and the new transport cases. The Scheme workload used the same source on both routes and returned the same three exact values.

### Prompt Context

See Step 1. Commit `5955998` added the transfer review, the calibrated timing inputs and the analysis script. The production code is still `8415440`.

### What I did

- Followed Gate `r7965` through its final verdict and inspected both relevant logs.
- Retained the [verdict](../sources/23-remote.txt), [instance test excerpts](../sources/23-package.txt) and [two-architecture output](../sources/23-representation.txt). The instance log contains the four relevant runs, omitting unrelated test files.
- Unlinked the verdict suite and submitted timing `r7988` on tree `1498db6ed0c7249c` through the dedicated timing configuration. The measurement is pending.

### Why

A one-page response spans several pipe reads. CPU, operating system and Node versions influence those boundaries. Running the same test under x64 and AArch64 checks the observable operation on both supported targets.

### What worked

Gate `r7965` passed 19 of 19 on tree `91ca28b4889b8695`. Run reported 23 passing tests per checks mode per architecture. The x64 type check and both Scheme comparisons passed. The existing `instance.test.ts` took 3.151 s with checks off and 3.192 s with checks on at uu. The corresponding times on bling were 2.695 s and 2.714 s. The arithmetic and byte counts matched on Node 24.18.0 x64 and Node 26.8.1 arm64.

### What didn't work

No failures in the focused verdict. Total latency was 11 minutes 15 seconds, above the five-minute feature target. The scheduler reported zero active jobs for this request more than five minutes after submission, then a final queued job with ten minutes already elapsed. `explain r7965` at 3.8 minutes showed other jobs occupying both hosts and a concurrent timing reservation. Splitting this small source file would not remove that queue.

### What I learned

The standalone test suite costs seconds. Wall time spent waiting for scheduling is a separate metric, so I recorded it independently of compiler and program time.

### What was tricky to build

The server identified its Gate revision as `b24aba9e4bbc` and the client's as `f00d4eacdefd`. The server ran the current worktree's declared checks with its own deployed scheduler. I retained the distinction in the verdict.

### What warrants a second pair of eyes

Confirm that the coordinator's integrated checkpoint includes the shared Run consumers. This focused test does not cover every client.

### What should be done in the future

Keep the timing run isolated and verify result counts, ordering and clock state before interpreting its distribution.

### Code review instructions

Inspect `23-remote.txt` and `23-representation.txt` before the timing evidence. The compiler must produce the expected list on both routes regardless of its cost.

### Technical details

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base eb52f45 --no-supersede --suites test/packages/run,typecheck/packages/run,cl/review-snapshot
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate explain r7965
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r7965 test/packages/run --tail 190 > ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources/23-package.txt
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r7965 cl/review-snapshot --tail 18 > ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources/23-representation.txt
npm run -s gate -- unlink 68-snapshot.local.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/gate/69-snapshot-timing.ts && PATH="/tmp/ctk-cl-ret5-transport/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-ret5-transport/ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources tools/bench/uu.sh 23-ret5-snapshot; npm run -s gate -- unlink 69-snapshot-timing.local.ts
```

## Step 5 — Separate the cost of transferring a value from producing it

The reserved run measured a large difference between copying the whole instance and copying a compact result. The two compact choices traded places when I included guest execution. I kept the checked transfer primitive and documented both the positive result and the inconclusive comparison.

### Prompt Context

See Step 1. Commit `f4a3b5d` recorded two-architecture qualification. The integrated RET5 checkpoint and publication belong to the ticket coordinator.

### What I did

- Followed `r7988` to its passing verdict. The [timing state](../sources/23-ret5-snapshot.state.txt) records a 34-second command on uu CPU 11. A single trailing space was removed from the utilization line. The 76 JSONL rows remain unedited.
- Ran `scripts/23-summary.py` to validate the matched routes, result text, permutations and batches and calculate median, minimum, maximum and paired ratios.
- Updated [the transfer review](../sources/24-transfer-review.md) with the measurements, alternatives, decision and limits. The request command unlinked the timing file.

### Why

A smaller payload can shift cost to the producing program. The read-only control holds the native result fixed. The end-to-end control invokes `main` again for each observed result. The latter includes all Scheme-side formatting and the host's scalar invocation.

### What worked

`r7988` passed on tree `1498db6ed0c7249c`. The measured CPU read 3,794 MHz before and after, and the highest sampled peer utilization in its group was 1.9%. The direct and checked routes took 1,319.8 and 1,303.3 microseconds per complete result using all memory. The measured span took 68.2 and 63.3 microseconds. The guest bytevector took 64.1 and 65.1 microseconds. See the [summary](../sources/23-summary.txt) for ranges and the [rows](../sources/23-ret5-snapshot.jsonl) for ordering.

### What didn't work

No failed test or timing command. The UTF-8 scheme did not win consistently once the cost of formatting was included. A diagnostic `ls .gate.d/*local* 2>/dev/null || true` printed `zsh:1: no matches found: .gate.d/*local*` because no worktree link remained. I used `find` for the final confirmation.

### What I learned

Read-only transfer and decoding took 29.2 and 27.2 microseconds for UTF-8 against 40.6 and 54.1 for the span. That advantage cannot be promoted to an end-to-end guarantee. The interpretable decision is to keep one checked copy operation and let the caller specify its result contract.

### What was tricky to build

The first native construction can include a host build and loader initialization. Each lowering and compile-link-open phase has just one observation. I reported these as individual records and excluded them from warm ratios.

### What warrants a second pair of eyes

The observed span is specific to this program. A decoder with a different tag or guest allocator can need other bytes. Do not encode a profiled pointer range into the shared host.

### What should be done in the future

The coordinator can merge these changes and run the integrated checkpoint. No change to the fixed-window Lisp ABI follows from this experiment.

### Code review instructions

Compare `sources/23-summary.txt` with the reproduced output. The four methods and their eligibility are described in `sources/24-transfer-review.md`.

### Technical details

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate explain r7988
python3 ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/scripts/23-summary.py > ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources/23-summary.txt
find .gate.d -name "*.local.ts" -print
docmgr doctor --ticket CTK-CL-RET5 --stale-after 30
git diff --check eb52f45..HEAD
```
