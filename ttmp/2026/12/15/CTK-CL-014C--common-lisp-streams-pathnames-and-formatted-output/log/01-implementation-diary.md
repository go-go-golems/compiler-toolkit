---
Title: Implementation diary
Ticket: CTK-CL-014C
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Model stream identity, character and binary operations, reading and printing, pathname transformations and formatted output."
LastUpdated: 2026-12-15T10:04:37.692507956-05:00
WhatFor: "Model stream identity, character and binary operations, reading and printing, pathname transformations and formatted output."
WhenToUse: "Read before planning or changing this subsystem."
---

# Implementation diary

## Step 1 — Recheck the stream design against the working library

Before implementation I traced active input, output and ownership at `a428eb0`. The implementation guide now includes a contract for each service, file authority decisions and an executable baseline. I uploaded the revised guide to the reMarkable folder.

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

**Assistant interpretation** Continue the industrial Common Lisp roadmap in measured, independently reviewed increments.

**Inferred user intent** Produce a usable compiler and a reusable toolkit, preserving evidence that a new contributor can independently evaluate.

### What I did

Reviewed CL-013 Conditions, Restarts and Output, the compiler and REPL loops, CL-014A array storage, CL-014B heap attachments and the C and WASI file implementations. Collected a static five-chapter inventory and ran 19 SBCL observations plus Node provider probes via Gate. Read the relevant standard chapters and the Linux descriptor documentation. See the references in the guide.

### Why

The original proposal predates runtime definitions. A second syntax parser or separate debugger buffer would make the same stream behave differently according to which part of the compiler invoked it. The existing WASI MemFS already has file entries and directory operations.

### What worked

Local tree `4ee57fdeac91860c`, job `578859-j2`, passed. The probe preserved a four-byte character in MemFS, rejected a malformed UTF-8 suffix in a fatal decoder, created and read a child of a directory descriptor and observed ELOOP at a symlink. The Lisp examples include the index interval, dynamic readtable callback and echo replay. The reviewed document has about 6,500 words. Remarquee reported `OK: uploaded CTK-CL-014C Streams, pathnames and formatted output - revised implementation guide.pdf -> /ai/2026/12/15/Compiler-Toolkit/Common-Lisp`.

### What didn't work

No Gate failure in this stage. An initial path guess, `head -30 packages/run/src/wasi.ts`, returned `head: cannot open 'packages/run/src/wasi.ts' for reading: No such file or directory`. The export map in `packages/run/package.json` points to `src/run/wasi-host.ts`.

### What I learned

Ordinary READ consumed exactly one separator after 12. Its preserving variant retained it. READ-LINE returned a missing-newline flag on both the last unterminated line and the subsequent explicit end value. The fill-pointer variant of the string output macro preserved both body values.

### What was tricky to build

The Node filesystem interface resolves names. A lexical prefix check would miss an intermediate symlink. The provider must limit each path component at the operation and own its directory descriptors. I measured the availability of the required calls before selecting that implementation.

### What warrants a second pair of eyes

Check the ownership contract for the provider, lifecycle of dynamic reader callbacks, integration with host reader diagnostics and the controls that qualify original sources separately from generated forms.

### What should be done in the future

Implement the services against this common interface. Recheck I/O errors while execution is stopped inside a handler. Run both native hosts and replay earlier chapters.

### Code review instructions

Read the implementation review at the end of the design guide, then compare `sources/01-sbcl.jsonl` to `scripts/01-probe.mjs`. Use `sources/00-inventory.tsv` as the fixed target for registration accounting.

### Technical details

```sh
python3 ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/scripts/00-inventory.py ttmp/2026/12/13/CTK-CL-006--compile-common-lisp-strings-and-characters/sources/inventory.tsv
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/60-stream-reference.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base a428eb0 --no-supersede --suites cl/stream-reference; npm run -s gate -- unlink 60-stream-reference.local.ts
remarquee upload bundle ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/design-doc/01-building-lisp-stream-protocols-and-portable-file-operations.md --name "CTK-CL-014C Streams, pathnames and formatted output - revised implementation guide" --remote-dir "/ai/2026/12/15/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
```

## Step 2 — Separate the file cursor from the provider

Committed the implementation review in `5b8b69d` and the first positioned file codec in `4c95e2d`. The file provider talks in octets. Common Lisp character IO consumes one scalar per read. A binary stream consumes one upgraded integer element per read. Both use a single byte position.

### Prompt Context

Continuing the request in Step 1.

### What I did

Compared 16 more SBCL observations, including a string input start, unread echo, empty composites, flushing and closed streams. Taught Types to derive the signed domain and required width from bands, finite unions, and members. Built `FileCursor` over the provider's positioned reads. Cached bytes remain independent of the next logical read. A write or seek invalidates the relevant cursor state.

### Why

Read-ahead through a descriptor moves the physical input past the logical character. Using provider positions prevents a peek from changing FILE-POSITION. Reusing the type analyzer also handles a synonym or a nonliteral union without a second type grammar.

### What worked

Reference tree `e79fae2f5d879380` passed. The second cursor run `ab6db0bc0340e2bf` passed four tests covering every split of a mixed-width string, a BOM within data, malformed input, incomplete elements, both endpoints of each upgraded integer representation, invalid values, lookahead, seek and overwrite.

### What didn't work

The first cursor run `564a3aa184566f18` reported `Error: unknown heap handle` at `apps/common-lisp/test/stream-file.test.ts:97:32`. Constructing the second interval in a test reclaimed the first. I retained the first operand, and protected incoming layout arguments across keyword creation.

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/56-streams.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base a428eb0 --no-supersede --suites cl/file-cursor; npm run -s gate -- unlink 56-streams.local.ts
```

### What I learned

SBCL exposes a relative FILE-POSITION on a substring, while WITH-INPUT-FROM-STRING needs the absolute index. The observable distinction is the original starting index. The two values cannot be interchanged when :START is nonzero.

### What was tricky to build

The minimum two's complement width for a negative endpoint uses the width of its complement and the sign bit. The existing range representation also has symbolic powers of two. Keeping that representation until the bit-vector limit check avoids materializing an arbitrary width.

### What warrants a second pair of eyes

Inspect `Types.streamElement` and the boundaries between the provider and `FileCursor`. The binary layout deliberately uses big-endian octets with the next whole-octet width. The external character format is UTF-8.

### What should be done in the future

Probe position changes after interleaved Lisp reads and writes through an alias. Compare block sizes on the dedicated host.

### Code review instructions

Read `stream-file.test.ts` with `stream-file.ts` and inspect `sources/01-edges.jsonl`. The host descriptor tests use the smallest block sizes to force partial operations.

### Technical details

All paths in the commands are relative to the repository root.

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/60-stream-reference.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base a428eb0 --no-supersede --suites cl/stream-reference; npm run -s gate -- unlink 60-stream-reference.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/56-streams.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base a428eb0 --no-supersede --suites cl/file-cursor; npm run -s gate -- unlink 56-streams.local.ts
```

## Step 3 — Join reader, file and printer services through one stream graph

The first integrated tree `cb808487d8fc6c2e` passed all 103 planned items on the local host. Gate reported 479 tests with checks disabled and 479 enabled, plus typechecking. A subsequent focused run on `ecfd6314ce8e9449` passed 13 new stream tests and typechecking.

### Prompt Context

Continuing the request in Step 1.

### What I did

Added a traced port state per stream. Used active ancestors for synonym cycle checks. Added the Common Lisp procedures, four managed stream macros and session controls. Moved the registration helpers out of the initial primitive installer, so a machine service can use the same argument checks and packet shapes. Exposed internal sequence views and vector growth to stream code. The REPL, compiler, debugger and file operators now share the same services.

### Why

A user can dynamically bind output, trigger a restart, call a printer from a reader macro, and resume a file read. Each operation needs access to the actual stream and active bindings. String captures alone cannot provide this.

### What worked

Reader `243ba8e`, path operations `f020b99`, FORMAT plan `a8f31cc` and execution `26db2a4` composed with the stream implementation. U+1F600, U+03B1 and one ASCII byte occupied seven file positions. Peeking left the first position intact. The resource test retained an open file through a broadcast child, dropped the last reference, collected, and observed the close only after the following submission.

### What didn't work

The automatic permission approval review for launching the first batch in tmux returned `The automatic permission approval review did not finish before its deadline.` The command did not run. Retrying the same command as allowed succeeded. Earlier independent checks of reader and FORMAT code saw missing WITH and character procedures before the joint installation.

```sh
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base a428eb0 --no-supersede --suites typecheck/apps/common-lisp,test/apps/common-lisp
```

### What I learned

FRESH-LINE on broadcast output must visit destinations independently. The last child's answer becomes the return value. A global set of visited words would incorrectly suppress the second write through two legal branches.

### What was tricky to build

The resource exposed by the variable in WITH-OPEN-FILE may be NIL. A hidden binding holds the acquired resource for cleanup, and a separate flag changes only after normal return. This preserves the entire values packet over UNWIND-PROTECT. The general :INDEX place is assigned through existing SETF expansion.

### What warrants a second pair of eyes

Verify the dynamic binding of *TERMINAL-IO*, the unit of string positions and the collector's retirement callback. No descriptor operation belongs inside that callback. The host owns the provider and the Lisp object owns each file.

### What should be done in the future

Run the reviewed ANSI catalog, repeat both native platforms, measure buffered input, and rerun the historical suites before closure.

### Code review instructions

Start at `Session` and `Streams.walk`. Read `stream-ops.ts` for user-level arguments, `stream-macros.ts` for cleanup and `test/streams.test.ts` for the interactions with Lisp code.

### Technical details

The exported input callback is `InputSource` in the package entry point because the resolved compiler already uses the name `Source` for a program. The private stream module uses `Source`.

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/56-streams.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base a428eb0 --no-supersede --suites cl/streams,typecheck/apps/common-lisp; npm run -s gate -- unlink 56-streams.local.ts
```

## Step 4 — Reproduce the archive fixtures and classify the I/O results

The completed selection on tree `969da5f395e890df` ran 1,184 cases from 4,176 registrations. Of the 1,176 cases with an SBCL packet, 16 were already accounted for in the earlier union. This brings the count from 7,652 to 8,812. The [review](../reference/01-reviewing-input-and-output-conformance-and-reader-measurements.md) contains the per-chapter table, comparison rules, source provenance, constraints on file access and exclusions.

### Prompt Context

Continuing the request in Step 1.

### What I did

Extended CL-004's registrar with a dynamically scoped sandbox and CL-011's registry with an option to snapshot fixture bytes. I wrote the selector, fixture installer, reference configuration, execution checks, manifest digest and independent ledger extractor. I used an isolated MemFS for each Lisp observation. I also compared the more detailed 35 stream packets against SBCL, including cleanup and closed streams.

### Why

The archive's file tests depend on earlier changes to the working directory. Calling SBCL from the checkout or copying its state after execution would invalidate the experiment. Repeating the literal program and the relevant setup from a clean fixture gives independently checkable results.

### What worked

The file and stream protocols in `d465130` and the correction in `9cecb88` passed the third direct comparison on `5a6d8c784612e3f1`. The printer work and additional fixtures brought the I/O comparison from 1,104 matching results to 1,154 and finally 1,184. The ledger requires both the exact approved identity set and a match for every selected observation.

### What didn't work

- The first catalog failed with `gate: 55-ansi-io.local.ts: suite cl/ansi-io: no fetch ctk-ansi-registry (g.fetch)`. I linked the existing inventory fetch. The next job, `21e130-j2`, failed with `7659 !== 7652`. I had filtered by the outcome column instead of history in CL-014B. Seven upstream-only rows had slipped into the base count.
- The selector failed with `AssertionError: COPY-PPRINT-DISPATCH.1`. Its FORMAT string contained the text `#.'~S`. I allowed that specific literal, keeping the reader evaluation check. The first execution job `3dc7b4-j2` found `AssertionError [ERR_ASSERTION]: OPEN.OUTPUT.30`, actual `'disabled'`, expected `'pending'`. The manifest now reads the state recorded in the registry.
- In `52ffc8-j2`, FILE-LENGTH.ERROR.4 returned `["NIL","3"]` against `["T"]`. I corrected the domain and added the missing initial print-dispatch fixture. The 30 remaining disagreements in `b33f9f-j2` included case conversion, PPRINT-D.9's fixture and the symbol `123!`. I reviewed these with the printer implementation agent.
- The first direct comparison `63de77-j5` returned `(:CLOSED T NIL)` against `(NIL T NIL)`. A first replacement missed an already changed offset expression. The second job `c9f7ed-j5` still reported `Error: <string>:81: stream is closed`. I separated closed direction queries from actual reads.

### What I learned

A zero-length array of NIL elements can agree with an empty string under the original RT content comparison. Four observed packet differences use exactly that equivalence. The driver records both raw values, and the stream tests exercise representation separately.

### What was tricky to build

A reader-evaluation token in a string has no evaluation authority. A review of the exact syntax allowed one literal in the selector without permitting arbitrary reader evaluation. File cleanup had to run even when PRINTABLE-P took the condition path.

### What warrants a second pair of eyes

Inspect the helper substitutions, especially MAPCAN in the pathname fixture, and the eight individually named upstream-only results. The latter count only toward checks against the original expected results.

### What should be done in the future

Use CL-014D's LOOP implementation to remove the fixture substitution and review the remaining LOOP programs. Keep the unresolved directory actions confined to a disposable host root.

### Code review instructions

Compare the manifest, the SHA-256 in scripts/40-ansi-io.mjs and scripts/41-evidence.py. Then follow a single FILE-POSITION result through the two independent evaluators.

### Technical details

The two initial catalog commands and the selector are below. The corrected catalog repeated the second command. All four execution attempts used the same Gate command. The three direct stream comparisons used the last Gate command.

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/55-ansi-io.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base a428eb0 --no-supersede --suites cl/io-catalog; npm run -s gate -- unlink 55-ansi-io.local.ts
npm run -s gate -- link ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/gate/74-inventory.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/55-ansi-io.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base a428eb0 --no-supersede --suites cl/io-catalog; npm run -s gate -- unlink 55-ansi-io.local.ts; npm run -s gate -- unlink 74-inventory.local.ts
```

```sh
python3 ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/scripts/40-select.py /home/manuel/.cache/ctk-gate/gated/local-jobs/d81605-j2/log; sha256sum ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/scripts/40-reviewed.tsv
npm run -s gate -- link ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/gate/74-inventory.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/55-ansi-io.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base a428eb0 --no-supersede --suites cl/ansi-io; npm run -s gate -- unlink 55-ansi-io.local.ts; npm run -s gate -- unlink 74-inventory.local.ts
python3 ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/scripts/41-evidence.py /home/manuel/.cache/ctk-gate/gated/local-jobs/4662a4-j2/log
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/56-streams.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/60-stream-reference.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base a428eb0 --no-supersede --suites cl/file-cursor,cl/streams,cl/stream-reference,typecheck/apps/common-lisp; npm run -s gate -- unlink 60-stream-reference.local.ts; npm run -s gate -- unlink 56-streams.local.ts
```

## Step 5 — Separate read amplification from the cost of sharing text input

In `21e1462` I replaced the two text traversal implementations with a shared scalar cursor. The file reader maintains its own byte window, which can stop in the middle of a scalar. I compared both implementations with the same text and file cases. The ANSI evidence in `c1a4c60` covers correctness independently.

### Prompt Context

Continuing the request in Step 1.

### What I did

Built a workload using the 978 standard names, a non-BMP suffix and one combined string. Counted provider calls, maximum read-ahead, and arena words after collection. Timed five paths on uu, changed the session's text path, added a stress test with recursive syntax and repeated the experiment.

### Why

I wanted to know whether the material cost was duplicating scalar handling or making an excessive number of read calls. A direct host cursor makes a useful comparison because it performs the same syntactic work without stream callbacks.

### What worked

The second corpus probe passed on `213f8e9aa9866602`. All five paths read 979 forms and 34,279 bytes with range checksum 29,389. In r7074, using a filesystem block reduced provider calls from 8,571 to 10 and median time from 28.965 ms to 17.204 ms. The two Session medians were 16.892 ms and 15.020 ms. The intervals overlap. Code sharing and the successful callback tests provide an independent reason to keep the change.

### What didn't work

Job `264096-j5` observed `(A #\\  B #\\c)` where a previous normalization expected `(A #\\Space B #\\c)`. The current printer and reference both emit the literal space. I removed the unnecessary conversion. The next tree `403e58314d23795f` passed all five items. The command `git diff --cached --check -- ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/sources/cl-streams-03.state.txt` identified `sources/cl-streams-03.state.txt:3: trailing whitespace.` I trimmed the trailing blanks in the two state captures.

### What I learned

Read-ahead and retained bytes differ. Three leading octets of a four-byte scalar may precede a full block. The high-water distance was 4,099 bytes with a 4,096-byte block. Retained arena words above baseline fell from 13,229 to 21 after the next form and explicit collection.

### What was tricky to build

A character macro can invoke READ, inspect position, unread, peek and seek. Every path must agree about the next input character even when a supplementary scalar occupies two source offsets. The new test exercises these operations during forced collection.

### What warrants a second pair of eyes

Review the first and second CSV files together. Each median uses four warm observations, alternating traversal order. The filesystem result was measured on uu. It does not predict terminal performance.

### What should be done in the future

Keep the one-byte boundary workload and separate provider counts from application throughput. Measure end-to-end file compilation when it gains persistent artifacts.

### Code review instructions

Start in scripts/03-measure.mjs. Check the timer scope, each per-form assertion, scripts/04-timing-report.py and the two machine-state captures.

### Technical details

The two corpus attempts and the two focused integration runs each reused the same command. The timing label selects the artifact name.

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/56-streams.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base a428eb0 --no-supersede --suites cl/stream-corpus; npm run -s gate -- unlink 56-streams.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/93-streams-timing.ts && PATH="/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/sources tools/bench/uu.sh cl-streams-03; npm run -s gate -- unlink 93-streams-timing.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/56-streams.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/59-reader.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/60-stream-reference.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base a428eb0 --no-supersede --suites cl/reader,cl/stream-corpus,cl/stream-reference,cl/streams,typecheck/apps/common-lisp; npm run -s gate -- unlink 60-stream-reference.local.ts; npm run -s gate -- unlink 59-reader.local.ts; npm run -s gate -- unlink 56-streams.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/93-streams-timing.ts && PATH="/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/sources tools/bench/uu.sh cl-streams-03-shared; npm run -s gate -- unlink 93-streams-timing.local.ts
```

```sh
python3 ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/scripts/04-timing-report.py cl-streams-03 |tee ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/sources/cl-streams-03.csv
python3 ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/scripts/04-timing-report.py cl-streams-03-shared |tee ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/sources/cl-streams-03-shared.csv
```

## Step 6 — Check two architectures, explain reference variation and publish the result

Gate r7123 ran the complete application checkpoint on tree `609147db35c333f1`. All 255 items passed, including 504 Common Lisp tests per check mode on each native architecture and 56 Workbench tests per mode on x86-64. Gate r7130 ran the 39-item replay on `231d5ab50e9af04b`. All 39 passed. Commit `a3b7fe9` retains the replay, measurement and correction evidence.

### Prompt Context

Continuing the request in Step 1.

### What I did

Updated the symbol assertions in expansion.test.ts, made the dispatch callback case observable on both SBCL versions, linked the guide and ledger in the application docs, executed the README and report examples, and published the guide and report.

### Why

An apparent mismatch can originate in a test that depends on a formerly escaped symbol, in two reference implementations disagreeing, or in the compiler. These cases need separate checks before deciding what to change.

### What worked

The uppercase key and original character now have independent roles in the check. The explanatory examples passed on `ca3d3ee9830fd9ef` and `f4c2245515666171`. The latter focused suite passed 18 tests. The cloud upload confirmed `CTK-CL-014C Streams, pathnames and formatted output - implementation and findings.pdf` in `/ai/2026/12/15/Compiler-Toolkit/Common-Lisp`. Vault commit `d3df693` pushed `Projects/2026/12/15/PROJECT REPORT - CTK-CL-014C - Character positions and resource lifetimes in a Common Lisp compiler.md` to main.

### What didn't work

The original checkpoint r7076 had four failed test-file items, two tests per mode on each host. Job j7077 showed `+   '(1+ 4)'` and `-   '(|1+| 4)'` in both the hook and observation tests. r7083 passed 38 of 39. The reader job j7093 showed `+   '((#\\\\X 23) 4)'` against `-   '((#\\\\x 23) 4)'` in the SBCL assertion. The failing assertion ran after asynchronous test imports, so the log also reported `A resource generated asynchronous activity after the test ended.`

### What I learned

The first comparison concerned symbol spelling. The reader round trip to 1+ proves its identity. In the second, the reference on uu folded the dispatch sub-character before passing it to the callback. [The reader algorithm](https://www.lispworks.com/documentation/HyperSpec/Body/02_add.htm) supplies the original C2 argument. The application must still return x.

### What was tricky to build

The runner compares SBCL against the two observed possibilities for this exact sub-character only. It separately checks the toolkit against the lowercase spelling. A global conversion would conceal a regression. The other local spelling difference in that packet set is the default single-float marker.

### What warrants a second pair of eyes

Review the four specialist files alongside this diary, especially the two provider implementations, logical block scope, dynamic read authority and pending file cleanup. The Gate server used scheduler code b24aba9e4bbc while the local tools tree identified itself as f00d4eacdefd.

### What should be done in the future

Revisit the 546 eligible LOOP cases and the structure readers during CL-014D. Track layout questions and additional operating-system support separately.

### Code review instructions

Use scripts/05-replay.sh for the union. Start with the README and inspect the source tables in the linked guide. Follow one supplementary character from text to the end of its file observation.

### Technical details

The same checkpoint and replay commands were used for both the original and corrected submissions. The example command was run twice, first for README and then with the report cases included.

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base a428eb0 --no-supersede
bash ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/scripts/05-replay.sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/56-streams.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base a428eb0 --no-supersede --suites cl/streams; npm run -s gate -- unlink 56-streams.local.ts
```

```sh
remarquee upload bundle ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/design-doc/01-building-lisp-stream-protocols-and-portable-file-operations.md --name "CTK-CL-014C Streams, pathnames and formatted output - implementation and findings" --remote-dir "/ai/2026/12/15/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
```
