---
Title: Environment and synchronous native calls diary
Ticket: CTK-CL-017
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/foreign/bridge.h
      Note: Checked N-API conversions and scoped C callbacks
    - Path: repo://apps/common-lisp/src/foreign/emit.ts
      Note: C11 code generation and ABI checks
    - Path: repo://apps/common-lisp/src/node-foreign.ts
      Note: Typed C binding stages
    - Path: repo://apps/common-lisp/src/node-sqlite.ts
      Note: Pinned SQLite client
    - Path: repo://apps/common-lisp/src/world/calendar.ts
      Note: Exact civil time and internal clock arithmetic
    - Path: repo://apps/common-lisp/src/world/host-call.ts
      Note: Foreign handle lifetime and transfer roots
    - Path: repo://apps/common-lisp/src/world/inspection.ts
      Note: Apropos search and interactive inspection
    - Path: repo://apps/common-lisp/src/world/platform.ts
      Note: Session-owned host providers, module resolution and terminal recording
    - Path: repo://apps/common-lisp/src/world/tracing.ts
      Note: TIME expansion and TRACE observations
    - Path: repo://apps/common-lisp/test/sqlite.ts
      Note: Live handle, callback and restore integration tests
    - Path: repo://apps/common-lisp/test/tracing.test.ts
      Note: Stress GC, identity and values through recursive TRACE output
    - Path: repo://ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/39-environment.mjs
      Note: Paired ANSI tests and standard package census
    - Path: repo://ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/39g-alien.lisp
      Note: Independent SBCL callback adapter
    - Path: repo://ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/39h-runs.py
      Note: Balanced worker driver and full answer checks
    - Path: repo://ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/39h-workload.lisp
      Note: Shared SQLite query, nested rollback and scan
    - Path: repo://ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/39i-report.py
      Note: Validate the timing rotation and regenerate its measurements
    - Path: repo://ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/39j-no-detach.diff
      Note: Controlled missing root detach experiment
    - Path: repo://ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/39j-release.mjs
      Note: Weak observations of seven Lisp objects across nested SQLite callbacks
    - Path: repo://ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/39i-method.md
      Note: Measured boundaries, workload and counter definitions
    - Path: repo://ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/39i-results.md
      Note: Wall time, worker CPU, RSS and runtime counters on uu
    - Path: repo://ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/cl17-foreign.jsonl
      Note: Full nine-worker rotation and calibration records
    - Path: repo://ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/cl17-foreign.state.txt
      Note: CPU assignment and sibling traffic on uu
ExternalSources: []
Summary: Platform services, module resolution and scoped foreign call ownership.
LastUpdated: 2026-12-15T22:41:29.396250159-05:00
WhatFor: Reproduce the environment and foreign function integration evidence.
WhenToUse: Review the standard names, host boundary, tests and remaining risks.
---

# Environment and synchronous native calls diary


## Step 1 — Establish the platform contract and probe the host

I started with `54feebc`, which contains the revised CTK-CL-017 guide. The work here covers the 23 platform functions outside file compilation and loading, and the synchronous C interface. The first probe checked the host and a reference implementation before introducing a new binding.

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

**Assistant interpretation** Implement and qualify the platform and foreign-function portion of this milestone. The coordinator owns the combined checkpoint and publication.

**Inferred user intent** Real systems should be able to select implementation features, perform standard calls and own native resources across nested callbacks safely.

### What I did

- Read the ticket's guide, repository conventions and gate instructions, then checked the toolkit's documented component APIs and current runtime.
- Ran `docmgr doc add --ticket CTK-CL-017 --doc-type log --title 'Environment and synchronous native calls diary'`. Renamed the new entry to 05 to keep the parallel diaries distinct.
- Exercised the current names, clock and delay primitives and SBCL under local Gate. See [the probe](../scripts/30-probe.mjs) and [its transcript](../sources/30-probe-results.txt).

### Why

The first ASDF port depends on real implementation identifiers, module lookup and the same LOAD call an interactive session uses. A release-quality interface also has to distinguish CPU from elapsed time and avoid reading undeclared resources.

### What worked

Gate tree `aa754a36ce2eafba` passed the diagnostic. CTK returned six NILs. The host provided CPU microseconds, real nanoseconds and an immediate timed-out wait. SBCL treated case distinctly for module names. With a positive zone of five, it decoded time zero to 19:00 on Sunday, December 31, 1899.

### What didn't work

The diagnostic describes missing CTK bindings. It does not assert that those bindings work. Some guessed HyperSpec URLs for the clock functions returned `Internal Error` through web lookup. I used the [module reference](https://www.lispworks.com/documentation/HyperSpec/Body/f_provid.htm), [time encoding](https://www.lispworks.com/documentation/HyperSpec/Body/f_encode.htm) and [decoding](https://www.lispworks.com/documentation/HyperSpec/Body/f_dec_un.htm) entries, along with the observations above.

### What I learned

Machine.call preserves dynamic bindings and roots its arguments. The surrounding host primitive must retain temporary packets if collection can happen between callbacks.

### What was tricky to build

An INPUT callback returns a chunk. A terminal may consume only one character, then replay it through unread-char. Transcript recording has to be owned by the stream rather than a callback over chunks.

### What warrants a second pair of eyes

Check that all host observations except terminal traffic originate from selected capabilities. A preflight run is deliberately separate from feature correctness.

### What should be done in the future

Add module and identity bindings first. Hand that revision to the ASDF worktree. Then extend clock, inspection, transcript and native integration tests.

### Code review instructions

Read the gate declaration next to the probe and source log. Compare the case distinction, epoch boundary, and missing names.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/66-platform.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/platform-probe; npm run -s gate -- unlink 66-platform.local.ts
```

## Step 2 — Give module resolution one dynamic owner

The ASDF port needs implementation identities before the larger host interface. I made `Session.platform()` the documented owner of host-specific choices and gave REQUIRE access to the existing dynamic bindings. Commit `e470f74` is the first revision other worktrees can integrate.

### Prompt Context

Continuing the request in [Step 1](#step-1--establish-the-platform-contract-and-probe-the-host).

### What I did

- Added the nine implementation and host observations, dynamic *MODULES*, PROVIDE and REQUIRE, along with the optional module locator. Added minimal, composed and inspection examples in the application README.
- Used the same Machine.call entry as higher-order primitives. The runtime asks for the actual LOAD function at each call. The loader's owner handles the file effects.
- Added stress tests for case, rebinding and pending paths that the previous load disconnects from the argument list. Tested that inspecting docs cannot invoke a locator.

### Why

Reusing the symbol's dynamic cell makes a LET of *MODULES* authoritative within that call chain. A second, private set would disagree with Lisp when it changes that list.

### What worked

Local Gate tree `8ea776d6bbe7b3a2` passed the application type check and three focused tests per checks mode. The two test processes reported 3.49 s and 3.33 s respectively. [Saved observations](../sources/31-modules-results.txt) include the test names. The first revision was shared with the UIOP port.

### What didn't work

`git diff --cached --check` initially reported `ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/30-probe-results.txt:12: new blank line at EOF.` Removed the extra final empty line emitted by console.log with `sed -i '${/^[[:space:]]*$/d;}' ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/30-probe-results.txt`. Restaged and repeated the check successfully.

### What I learned

A path list is itself mutable. Copying its words into a JS array does not root them. Register this array during ordered LOAD calls.

### What was tricky to build

The PATH argument to a user-defined load operation may replace a reference to later paths. The test retains those paths only through the call scope and forces a collection in the first callback.

### What warrants a second pair of eyes

The focused test for path ordering installs an instrumented LOAD. The real nested loader is separate work and needs its own integrated exercise.

### What should be done in the future

Implement integer calendar conversion, time sources, real disassembly, bounded inspection and terminal recording.

### Code review instructions

Read src/world/platform.ts beside the module probes and apps/common-lisp/test/platform.test.ts. Confirm per-session facts are detached on describe() and that the callback runs only for a missing module.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/66-platform.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/platform,typecheck/apps/common-lisp; npm run -s gate -- unlink 66-platform.local.ts
```

## Step 3 — Share named host registration with the system loader

The ASDF work needs synchronous host operations for cache digests and action observations. The C bindings will use the same function namespace. This gives a second caller for a single installation API.

### Prompt Context

Continuing the request in [Step 1](#step-1--establish-the-platform-contract-and-probe-the-host).

### What I did

Added `platform.install(symbol, arity, procedure)`. It checks for an interned function name or an accessor with an interned name. Machine.install publishes the checked function in the World and records the installed identity for image restore. The platform keeps its World and Machine private.

### Why

Host functions survive image restore by package and symbol name. A fresh uninterned name cannot identify the corresponding host code in a different session.

### What worked

[Local Gate tree 03a4346f2c8a388a](../sources/31-named.txt) passed both modes and type checking. The host echo function collects during an ordinary Lisp call. The bad-arity case reaches Lisp HANDLER-CASE.

### What didn't work

The first run of the command below failed type checking. `src/world/platform.ts(72,33): error TS2341: Property 'world' is private and only accessible within class 'Machine'.` The corrected implementation uses the World supplied to the platform constructor. During an earlier history search `rg -n 'DOCUMENTATION.FUNCTION.T.9|UNBOUND function|UNBOUND\s+function|missing\.length|\b26\b' ttmp/2026/12/15/CTK-CL-015*/scripts/*.{js,mjs} 2>/dev/null |cut -c1-170|head -24` hit `zsh:1: no matches found: ttmp/2026/12/15/CTK-CL-015*/scripts/*.js`. Searching the directory directly found the documentation test.

### What I learned

The existing checked helper already implements exact and ranged arities and emits the same Lisp fault as standard functions.

### What was tricky to build

SETF names are themselves uninterned. Validate the home of the underlying accessor.

### What warrants a second pair of eyes

Callbacks that retain words beyond an individual host call need their own World roots. The installation API stores code only.

### What should be done in the future

Use the same registration path for synchronous generated C calls.

### Code review instructions

Read the host example in apps/common-lisp/README.md, world/platform.ts and the ECHO-HOST test.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/66-platform.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/platform,typecheck/apps/common-lisp; npm run -s gate -- unlink 66-platform.local.ts
```

## Step 4 — Exercise exact calendar arithmetic against SBCL

Commit `992fbb06a1cd3049145c7895dd584454bbcfb304` installed named host functions. The next group consists of six missing standard functions, the internal time constant and a shared conversion for FILE-WRITE-DATE.

### Prompt Context

Continuing the request in [Step 1](#step-1--establish-the-platform-contract-and-probe-the-host).

### What I did

Moved GET-UNIVERSAL-TIME into world/calendar.ts. Added both internal clocks, GET-DECODED-TIME, ENCODE-UNIVERSAL-TIME, DECODE-UNIVERSAL-TIME and SLEEP. The platform owns clock and delay callbacks. Added an SBCL comparison at every UTC month end from 1900 through 2299 in four zones, plus stress tests of two-digit years, leap centuries, a bignum year, subsecond times and clock independence.

### Why

The Gregorian calendar repeats every 400 years. The year estimate counts 365 days per year inside one cycle. At most 97 leap days remain in that cycle, so the estimate can be high by at most one year. One correction followed by a month scan works even for arbitrarily large years. A host Date conversion would limit the year range.

### What worked

The [oracle](../sources/32-reference-results.txt) checked all nine decoded values and exact encode round trips in 19,200 cases. Four focused tests passed in each mode, [3.14 s and 2.95 s](../sources/32-calendar-results.txt). [Gate fa76cff200bbbbff](../sources/32-calendar-verified.txt) rechecked types, both modes and the comparison after restoring the planted fault.

### What didn't work

I temporarily omitted the 400-year exception from daysInMonth. The second command below failed as intended with `AssertionError [ERR_ASSERTION]: 3160857599 59 59 23 29 2 2000 1 NIL 0`. The [diff](../sources/32-century-fault-results.txt) shows March 1 in place of February 29. I restored the exception and repeated the first command.

### What I learned

[Decoded time](https://www.lispworks.com/documentation/HyperSpec/Body/25_ada.htm) allows two-digit years in a sliding century. Explicit zones count rational hours west in whole seconds. CTK chooses a fixed UTC session, which also avoids reading local clock configuration.

### What was tricky to build

Rounding after adding the epoch delta avoids truncating a negative Unix timestamp toward zero. Convert a requested SLEEP duration to the ceiling of its exact rational value in microseconds. The delay is injectable, so the tests never require a wall-clock threshold.

### What warrants a second pair of eyes

Node supplies all three clocks and synchronous Atomics.wait. Embeddings without a CPU clock or a blocking primitive must supply their own callbacks. Documented this bound in the app README.

### What should be done in the future

Use the existing stream and machine context for dynamic APROPOS, INSPECT, DISASSEMBLE, ROOM and DRIBBLE.

### Code review instructions

Read world/calendar.ts, src/host.ts and the cross-check in scripts/32-calendar.mjs. The comparison script runs only on x64 with SBCL. The deterministic platform tests run in both checks modes.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/66-platform.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/platform,typecheck/apps/common-lisp,cl/calendar-reference; npm run -s gate -- unlink 66-platform.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/66-platform.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/calendar-reference; npm run -s gate -- unlink 66-platform.local.ts
```

## Step 5 — Record terminal interaction and guard image creation

After `985e0d29099fde284760b6365d72861b2224ff90`, the remaining standard platform names include DRIBBLE. A public transcript must remain live across calls and be closed when its session ends.

### Prompt Context

Continuing the request in [Step 1](#step-1--establish-the-platform-contract-and-probe-the-host).

### What I did

Added a terminal observer at the two physical endpoints in world/streams.ts. Platform opens its transcript through the actual Lisp OPEN, holds the stream in a heap root, and closes it using the file cursor. Added platform.assertIdle(), a detached dribble flag, and platform.record(text) for REPL input lines and printed results. An ordinary Session.close commits an open transcript before the stream system aborts other outstanding files.

### Why

Wrapping the dynamic standard streams would interfere with user bindings and miss writes through older aliases. At the terminal leaves, a replayed character and a peek have separate code paths from a new consumed character. The interactive client processes its own lines and result strings outside these streams.

### What worked

[Local Gate 58e0bfd6577ad8c0](../sources/33-dribble.txt) passed type checking, the SBCL calendar check and [five tests per mode](../sources/33-dribble-results.txt). The transcript retained Unicode, appended to its original file, switched files, survived collection and recorded a two-line REPL form just once. Opening without a provider signaled a Lisp FILE-ERROR as expected.

### What didn't work

No failures observed in this step.

### What I learned

An existing recording is closed when another starts. This is an implementation choice allowed by [DRIBBLE](https://www.lispworks.com/documentation/HyperSpec/Body/f_dribbl.htm). The OPEN path uses explicit APPEND and CREATE options, as the existing APPEND default rejects a missing file.

### What was tricky to build

A read request can pull a whole chunk, including characters the caller never consumes. The transcript writes just the characters returned by the terminal cursor, so later characters can appear in a different transcript.

### What warrants a second pair of eyes

Check that Session.close still runs Streams.dispose if finishing a transcript raises a file error. Interactive hosts with their own input loops should record their UI through platform.record().

### What should be done in the future

Extend the same idle check to synchronous foreign calls and open handles.

### Code review instructions

Read the DRIBBLE test with world/streams.ts, world/repl.ts and world/platform.ts. Verify the open file count falls to zero on an explicit stop.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/66-platform.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/platform,typecheck/apps/common-lisp,cl/calendar-reference; npm run -s gate -- unlink 66-platform.local.ts
```

## Step 6 — Complete inspection and package search through live object protocols

Commit `cb79800a551f13bb3e84cb67105446151c9469dd` handled DRIBBLE. This step completes the remaining five environment operations, making 23 substantive bindings in the platform branch. File loading and compilation have their own owner.

### Prompt Context

Continuing the request in [Step 1](#step-1--establish-the-platform-contract-and-probe-the-host).

### What I did

Added APROPOS-LIST and APROPOS to package operations using the existing spelling, package resolution, inherited symbols, case rules and binding cells. Added ROOM, DISASSEMBLE and INSPECT beside DESCRIBE. The command loop navigates and edits CLOS slots, conses, arrays and symbol bindings through established Lisp functions. Machine.functionCode borrows the verified program and function while the closure is live.

### Why

The existing Lisp object system already owns slot access, SETF and acceptable value types. A private editor would diverge from those rules. Sharing the bytecode pool gives disassembly literal values and instruction spans from the actual loaded code.

### What worked

[Gate 242b75cbe28a466b](../sources/34-verified.txt) passed type checking and [eight tests in both checks modes](../sources/34-verified-results.txt), including a CLOS instance containing a vector of lists. The query stream navigated to the second cons, changed its car to 42, read it back, navigated up the path and replaced the vector element. Durations were 7.13 s and 7.23 s. Submitted remote r8215 for both CPU architectures and the SBCL comparison.

### What didn't work

The first focused Gate command failed in the APROPOS fixture. [The assertion](../sources/34-inspection-results.txt) reported `actual: [ '3', 'T', 'T' ], expected: [ '2', 'T', 'T' ]`. The reader had already interned :PROBE-TARGET in KEYWORD. I counted all three matching identities and explicitly checked that the inherited identity occurs once. Normalized trailing spaces in the saved assertion. `rg -n 'define\(.READ.|READ-EVAL|function read' apps/common-lisp/src/world/reading.ts |head -18` reported `rg: apps/common-lisp/src/world/reading.ts: IO error for operation on apps/common-lisp/src/world/reading.ts: No such file or directory (os error 2)`. The file is read.ts.

### What I learned

[APROPOS](https://www.lispworks.com/documentation/HyperSpec/Body/f_apropo.htm) returns zero values. [DISASSEMBLE](https://www.lispworks.com/documentation/HyperSpec/Body/f_disass.htm) compiles a lambda expression without installing a definition. [ROOM](https://www.lispworks.com/documentation/HyperSpec/Body/f_room.htm) has three detail levels. [INSPECT](https://www.lispworks.com/documentation/HyperSpec/Body/f_inspec.htm) permits an implementation-specific interactive protocol.

### What was tricky to build

A command can allocate, transfer control, mutate the object under inspection or reach an earlier object via a cycle. A traced path keeps ancestors live. Each command is rooted only while processed and the path is released on every exit.

### What warrants a second pair of eyes

DISASSEMBLE reports the common verified code even when an executable is attached to it. Host functions display their identity. The query reader binds *READ-EVAL* to NIL and reads replacement data literally.

### What should be done in the future

Probe the Node-API and SQLite behavior before relying on those features for foreign calls.

### Code review instructions

Read world/inspection.ts together with world/output.ts and the three focused tests. Compare scope handling in world/packages.ts with the adjacent package iterators.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/66-platform.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/platform,typecheck/apps/common-lisp; npm run -s gate -- unlink 66-platform.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/66-platform.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 54feebc --no-supersede --suites cl/platform,cl/calendar-reference; npm run -s gate -- unlink 66-platform.local.ts
```

## Step 7 — Build the second Node addon and probe SQLite before generating bindings

Commit `c9d95e36c6894cc2b423575cbed0bc6d60c06c85` completed the environment behavior. The next step needed a shared compile operation for two in-process C clients that use different calling conventions.

### Prompt Context

Continuing the request in [Step 1](#step-1--establish-the-platform-contract-and-probe-the-host).

### What I did

Searched for Node-API builders. The native window in packages/run used the only one. Extracted buildNodeAddon(output, args) there, retained the compiler, header lookup and atomic rename, and gave the window the same explicit source and linker inputs it used before. Added a two-source package test, an argument-type check and a ticket probe using SQLite 3.54.1.

### Why

Both clients load a .node file from a private directory. Both need the installed Node headers and atomic publication. The window consumes a fixed scratch array and cannot offer callbacks or own resources. The probe uses only the shared build step.

### What worked

[Gate 9790a73eb827cb6e](../sources/35-ffi-probe.txt) built a temporary addon and SQLite. The [probe](../sources/35-probe-results.txt) round-tripped INT64_MIN, a Uint8Array and a tagged external. SQLite supplied Unicode, empty text and NULL to a scoped callback. Returning one stopped after that row. A second query and close succeeded. [Gate 9cbdccfd89b82e5f](../sources/35-native-build.txt) type-checked packages/run and passed 24 tests in each mode. Remote r8231 was submitted for both hosts.

### What didn't work

An initial filename guess `cat packages/run/src/native/index.ts |head -42` reported `cat: packages/run/src/native/index.ts: No such file or directory`. `rg -n 'buildWindowLoader|nativeWindow' packages/run/src/{index.ts,native/window*}` reported `rg: packages/run/src/index.ts: No such file or directory (os error 2)`. Package exports point to src/run/native.ts. After the probe completed, `ls -ld /tmp/ctk-ffi-probe-* 2>/dev/null |head -2` returned `zsh:1: no matches found: /tmp/ctk-ffi-probe-*`. Its temporary directory had already been cleaned up.

### What I learned

[Node-API type tags](https://nodejs.org/api/n-api.html#napi_type_tag_object) work on externals. [sqlite3_exec](https://www.sqlite.org/c3ref/exec.html) returns SQLITE_ABORT after a nonzero callback result. The first probe confirmed both contracts in this environment before adopting them in generated code.

### What was tricky to build

The native test includes an external with a lifetime limited to one invocation. A general binding needs retirement, checks against the registering declaration, and an independent callback record for every active invocation.

### What warrants a second pair of eyes

The helper accepts trusted compiler arguments and provides no sandbox. A guest must never receive this entry point. The C probe uses a fixed reviewed callback only. Generated wrappers will catch and defer errors before returning through SQLite.

### What should be done in the future

Compile reviewed typed operations over borrowed buffers, owned handles and synchronous callbacks. Connect each to the platform registration path and test resource lifetime through nonlocal exits.

### Code review instructions

Review packages/run/src/native/build.ts and window-image.ts, then scripts/35-node.c and 35-node.mjs. SQLite is the existing pinned data dependency from the C and workbench suites.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/67-foreign.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/ffi-probe,typecheck/packages/run; npm run -s gate -- unlink 67-foreign.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/67-foreign.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites test/packages/run,typecheck/packages/run; npm run -s gate -- unlink 67-foreign.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/67-foreign.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --detach --base 54feebc --no-supersede --suites cl/ffi-probe,test/packages/run,typecheck/packages/run; npm run -s gate -- unlink 67-foreign.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r8231
```

## Step 8 — Fetch the exact SQLite archives on a fresh Gate runner

The local build in `d4f9388d645f8eaa1e85084370858d03bcbaff78` used a source tree already present on this machine. Remote [r8215](../sources/34-platform-hosts.txt) passed both platform architectures and the SBCL calendar oracle. The separate native probe exposed a missing input on bling.

### Prompt Context

Continuing the request in [Step 1](#step-1--establish-the-platform-contract-and-probe-the-host).

### What I did

Replaced the preinstalled-data constraint with g.fetch. The fetch script loads the existing C manifest, checks version 3.54.1 and delegates archive verification and extraction to fetchProject. This uses the same data name, SHA-256 pins and source directory as the workbench and C workloads.

### Why

Gate can prepare a missing dependency on the assigned machine before the job starts. Making this explicit is reproducible on a fresh runner.

### What worked

[Gate r8245](../sources/35-fetch-verdict.txt) built the Node-API module and ran the scoped SQLite callback probe on both uu x64 and bling arm64.

### What didn't work

The first command below reported `cl/ffi-probe: error: no arm64 host has data:sqlite-3.54.1` and `(no log: no job ran them)`. While locating the existing implementation `rg -n 'fetch|extract' apps/c/realworld/{README*,*.ts} |head -35` returned `zsh:1: no matches found: apps/c/realworld/README*`. The file listing located apps/c/realworld/fetch.ts.

### What I learned

Data pinning and data availability are separate in Gate. The existing real-world suite declared the archive identities. Its setup alone did not download them for a new host.

### What was tricky to build

This check uses the public amalgamation archive and the full source archive referenced by the manifest. Avoid creating a second directory with the same pin and incomplete contents.

### What warrants a second pair of eyes

The version check prompts a deliberate review when the C workload pin changes.

### What should be done in the future

Use this same fetch for the generated SQLite binding test.

### Code review instructions

Read gate/67-foreign.ts, scripts/35-sqlite.mjs and apps/c/realworld/fetch.ts.

### Technical details

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8231 cl/ffi-probe@arm64 --tail 40
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/67-foreign.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --detach --base 54feebc --no-supersede --suites cl/ffi-probe; npm run -s gate -- unlink 67-foreign.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r8245
```

## Step 9 — Retain synchronous exits and lease handles through nested calls

Commit `c9bdc1ad37323cacf5ef6ad9811bb435beafaee7` fixed host data placement. The portable half of a native invocation can now be tested independently of C code generation.

### Prompt Context

Continuing the request in [Step 1](#step-1--establish-the-platform-contract-and-probe-the-host).

### What I did

Installed names use a per-call HostCall context. It roots callback closures and input packets, counts active borrows, registers opaque records with Heap.attach and holds a pending transfer until the host procedure returns. The JavaScript resource table is keyed by Lisp record identity. Disposer identity selects the exact binding. A released record contains only a type marker. The platform exposes open handle, active call and retained callback counts to inspection and checks for active resources at image creation.

### Why

A nested Machine.call stops at the current frame floor. Its Crossing packet is temporarily absent from the active VM frames. A collection after returning to C would discard a newly built return list unless that pending packet had a separate root.

### What worked

[Gate 67687bc7b1944d08](../sources/36-ownership.txt) passed [ten tests per mode](../sources/36-ownership-results.txt). A nested callback threw two newly allocated list values. The host collected after each callback had returned and the outer CATCH still received both lists. The independent handle test observed exactly one disposal for explicit release, one after collection and one at session close. [Gate 6c21e2f81b503e36](../sources/36-verified.txt) repeated both checks modes and the type check after restoring the planted fault.

### What didn't work

Removing the transferRoots loop deliberately caused [Gate a8cc6a341a869677](../sources/36-missing-packet.txt) to fail with `Error: unknown heap handle` in [the post-transfer printer](../sources/36-packet-fault-results.txt). Restoring the loop fixed it. `rg -n 'collect|stress|CTK.*GC|native\(' apps/common-lisp/test/{native,session}.test.ts |head -18` reported `rg: apps/common-lisp/test/native.test.ts: No such file or directory (os error 2)`. The native tests are in native-machine.test.ts.

### What I learned

Heap.attach retirement executes during collection. Like Streams.reap, the host table queues work for a later safe point. File cursors always abort orphaned streams. Foreign records carry a distinct disposer per declaring module. Keeping their queues with those respective owners avoids mixing resource types or adding an ownership protocol to Heap.

### What was tricky to build

A borrowed resource cannot be closed by a nested call. Each invocation owns its retained count, references and pending transfer. The callback converts a transfer to a stop signal immediately. The enclosing finally drops borrows and roots before handing the same cause back to the unwinder.

### What warrants a second pair of eyes

The C destructor must be synchronous and supplied by the trusted host. An inert record has no address, token or authority that could be activated by restoring an image.

### What should be done in the future

Generate C scalar, octet, string, handle and callback converters. Exercise the real C path through SQLite and a separate C library.

### Code review instructions

Inspect world/host-call.ts, transferRoots in machine.ts, the platform lifecycle and the two focused tests. Check that neither detaching a callback nor closing a handle can accidentally drop a parent invocation.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/66-platform.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/platform,typecheck/apps/common-lisp; npm run -s gate -- unlink 66-platform.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/66-platform.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/platform; npm run -s gate -- unlink 66-platform.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/66-platform.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/platform,typecheck/apps/common-lisp; npm run -s gate -- unlink 66-platform.local.ts
```

## Step 10 — Lower typed C declarations and verify the complete call path

I advanced the worktree from `d5f47a68922d39056f983d3370e76b773a5ced63` to the coordinator’s `4df79399dc7e0c2c7da49b5fd9cb6d482ad6f4c6` with `git merge --ff-only 4df7939`. This included the image format, named host procedures, arity checks, module loading and the file provider. A C signature now has an image identity as well as a checked native prototype.

### Prompt Context

Continuing the request in [Step 1](#step-1--establish-the-platform-contract-and-probe-the-host).

### What I did

Added the Node-only bindings(package) grammar. Its operation handles share Documented and Collection with the toolkit. The builder takes a snapshot, indexes ownership declarations in the abi stage, emits C11 prototype checks and Node-API entry points in the c stage and builds one addon in the module stage. Added a scalar and octet library that independently allocates counters, visits bytes, reenters Lisp and reports its own live resource count. Platform.install accepts an optional ABI identifier, leaving existing untyped image identities unchanged.

### Why

Automatic C integer conversions and an arity match are insufficient type checks. A signed and unsigned same-width declaration may call the same number of arguments with different value semantics. The compiler checks the exact prototype. The image reader matches the saved operation signature before linking any stored program.

### What worked

The [additional probe](../sources/35-types-results.txt) confirmed C11 _Generic checks, exact uint64 values, NUL detection, Node arrays and pending exception clearance. [Gate 6403e648905ddb63](../sources/37-verified.txt) passed both checks modes in [9.86 s and 8.04 s](../sources/37-verified-results.txt). The tests cover signed and unsigned 8/16/32/64-bit extrema, adjacent rejected integers, a displaced fill-pointer vector, changed Lisp storage during a visit, nested calls in the VM and native backend, and image refusal on a same-arity ABI change. [Gate 25b54a9ab4babe33](../sources/37-owned-exit.txt) also passed after adding the interrupted constructor. The initial [r8231 verdict](../sources/35-native-hosts-verdict.txt) confirmed both architectures passed all 24 runtime tests per mode. Its sole missing data item had already been corrected in r8245.

### What didn't work

The first [integrated test](../sources/37-ffi-results.txt) used word identity for freshly allocated bignums. The assertion failed with `actual: [ 98703n, 98719n, 10677n, 10681n ]` and `expected: [ 98927n, 98943n, 10677n, 10681n ]`. I changed the comparison to integer values and retained identity comparison for keyword symbols. The negative C probe deliberately mismatched an unsigned 64-bit return and a 32-bit declaration. The [compiler](../sources/37-drift-results.txt) reported `error: static assertion failed: "signature mismatch for wrong"`. An exploratory `rg -n 'collect|stress|CTK.*GC|native\(' apps/common-lisp/test/{native,session}.test.ts` used the wrong native test filename as recorded in Step 9. The saved Gate console output has trailing spaces removed for Git.

### What I learned

A constructor can produce a fresh native pointer after its callback requested a nonlocal exit. No Lisp caller will receive this handle. The HostCall adopts that result by immediately disposing it before propagating the pending exit. The C library’s live counter confirms no pointer survives.

### What was tricky to build

Each C trampoline opens its own Node handle scope. Byte and text inputs have C-owned copies before entering the reviewed operation. Borrowed C output strings become Node values in the callback and are then copied into rooted Lisp data. Opaque externals receive unique Node-API type tags, while the Lisp record stores only a type marker.

### What warrants a second pair of eyes

Compilation runs trusted C in process. No compiler option, pointer or arbitrary native symbol is available to Lisp. The supported ABI uses fixed widths, explicit lengths, borrowed UTF-8 messages, synchronous callbacks and a typed release operation. Actual program behavior is governed by the host’s reviewed code.

### What should be done in the future

Exercise the generated ABI with a pinned in-memory SQLite client, nested SQL, a real image round trip and error paths. Collect [r8278](../sources/37-ffi-hosts.txt) on both CPU architectures.

### Code review instructions

Read src/node-foreign.ts from plan to module, foreign/signature.ts and foreign/emit.ts, then foreign/bridge.h and foreign/module.ts. Compare the C declaration in test/foreign.test.ts with the declaration builder. Trace queue cleanup in world/host-call.ts.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/67-foreign.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/ffi-types; npm run -s gate -- unlink 67-foreign.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/67-foreign.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites typecheck/apps/common-lisp; npm run -s gate -- unlink 67-foreign.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/67-foreign.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/ffi,typecheck/apps/common-lisp; npm run -s gate -- unlink 67-foreign.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/67-foreign.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/ffi,cl/ffi-drift,typecheck/apps/common-lisp; npm run -s gate -- unlink 67-foreign.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/67-foreign.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/ffi,typecheck/apps/common-lisp; npm run -s gate -- unlink 67-foreign.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/66-platform.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/67-foreign.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --detach --base 54feebc --no-supersede --suites cl/platform,cl/ffi,cl/ffi-drift; npm run -s gate -- unlink 67-foreign.local.ts; npm run -s gate -- unlink 66-platform.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r8278
```

## Step 11 — Run the generated bridge against the SQLite amalgamation

The C bridge from `2d63588` now has a real consumer. A host can compile the reviewed SQLite library, register its declarations in multiple sessions and pass a Lisp function to each query. Gate r8278 confirmed the bridge, platform and intentional prototype mismatch on all five requested jobs. The next check exercises nested calls through the SQLite statement executor.

### Prompt Context

Continuing the request in [Step 1](#step-1--establish-the-platform-contract-and-probe-the-host).

### What I did

- Probed the exact SQLite 3.54.1 private-memory flags, authorizer, nested query and cancellation in `scripts/38-probe.c` before making them part of the binding.
- Added the `node-sqlite` entry point. It declares a connection, close operation and execute call through the same typed builder as every C binding. The Lisp source defines `WITH-DATABASE` and `EXEC`.
- Added GC-stressed VM and native runs, including SQL rollback, NULL, empty text, Unicode, nested callbacks, cancellation, a wrong query, an in-callback close, Lisp condition handling, THROW and RETURN-FROM. Added a separate saved-image round trip.
- Moved `@go-go-golems/ctk-run` from devDependencies to dependencies. The node-foreign entry point now invokes its Node-API builder at runtime. A package-lock-only offline install updated precisely those two lines.

### Why

The simple choice was `sqlite3_exec` with an immediate copied text row. It supplies an actual synchronous native callback and supports nested statement execution. A prepared-statement API would preserve arbitrary binary fields and parameter binding, but those require extra object ownership and a distinct caller contract. The supported domain here is trusted SQL returning NUL-free text in a private database.

### What worked

The independent C probe completed the nested query and returned SQLITE_ABORT to its outer call. ATTACH, PRAGMA and VACUUM INTO were denied. The first x64 Gate run passed both checks modes against the actual amalgamation and the TypeScript check. Saving an open database failed as intended. Closing it allowed a save. Restore without declarations failed as intended. With declarations installed, the saved closed handle remained inert and a new handle completed a fresh query. See `sources/38-results.txt`. Remote r8324 is in progress.

### What didn't work

No failures observed in this step.

### What I learned

A nonzero row result means either an ordinary early stop or a pending Lisp exit. The C adapter maps only a stopped row with SQLITE_ABORT to the regular stop result. The host call checks for pending transfers before it returns a Lisp value. A SQLite diagnostic unrelated to cancellation is copied into an ordinary Lisp error.

### What was tricky to build

The cleanup form must retain the actual resource even if the body assigns to the caller's variable. The macro binds a hidden gensym and uses that binding in UNWIND-PROTECT. An allocation stress test overwrites the public binding before returning two values. Host assertions inspect both the returned values and the live-handle count.

### What warrants a second pair of eyes

Review [sqlite3_exec](https://www.sqlite.org/c3ref/exec.html), [the authorizer](https://www.sqlite.org/c3ref/set_authorizer.html), [memory databases](https://www.sqlite.org/inmemorydb.html) and [connection options](https://www.sqlite.org/c3ref/c_dbconfig_defensive.html) alongside `src/foreign/sqlite.c`. The library runs in the host process and assumes reviewed code and SQL.

### What should be done in the future

Confirm both architecture verdicts. Review the pinned ANSI environmental tests and the remaining standard function census.

### Code review instructions

Start with `apps/common-lisp/src/node-sqlite.ts`, follow `src/foreign/sqlite.lisp` into `src/foreign/sqlite.c`, and read `test/sqlite.ts` alongside `scripts/38-sqlite.mjs`. Check the callback counts during GC and after the last transfer.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/67-foreign.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/sqlite-probe; npm run -s gate -- unlink 67-foreign.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/67-foreign.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/sqlite,typecheck/apps/common-lisp; npm run -s gate -- unlink 67-foreign.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/67-foreign.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --detach --base 54feebc --no-supersede --suites cl/sqlite; npm run -s gate -- unlink 67-foreign.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r8324
npm install --ignore-scripts --offline --no-audit --no-fund --package-lock-only
```

## Step 12 — Share the octet array checks and verify condition payloads

SQLite reached `99600f7`. I fast-forwarded the local branch to the combined `fd1299c`, including `d647bf2`, which adds specialized octet storage and new image and unit versions. The ABI now has a second user of the same element check. The investigation also caught a diagnostic problem that ordinary value and error-class assertions missed.

### Prompt Context

Continuing the request in [Step 1](#step-1--establish-the-platform-contract-and-probe-the-host).

### What I did

- Sent both T vectors and specialized `(UNSIGNED-BYTE 8)` arrays through a displaced, fill-pointer-limited view. During the native scan, Lisp mutates the backing vector. The second callback must still see the original byte. A later independent scan must see the mutation.
- Added assertions that a rejected datum fails TYPEP with its own TYPE-ERROR-EXPECTED-TYPE. Covered negative sleep durations, impossible dates, offset range and precision, negative universal time, invalid octets, text and multidimensional arrays.
- Used `checkElement(w, 'OCTET', item)` from the shared array implementation on the foreign path. Removed the independent integer-range predicate. Added bounded Lisp type specifiers to the civil time and duration checks.

### Why

Saying a rejected negative value requires REAL, or a rejected octet 256 requires UNSIGNED-BYTE, leaves an interactive caller with a type the rejected value already satisfies. The handler case can expose that contradiction without matching a particular diagnostic string.

### What worked

The revised tests pass all 10 platform and 5 C binding tests in each checks mode, including the VM and native callbacks under forced collection. TypeScript also passes. The same copy and handle code serves specialized and general arrays.

### What didn't work

The first focused run failed two new assertions. The platform log shows `AssertionError [ERR_ASSERTION]: (sleep -1)`. The C ABI log shows `AssertionError [ERR_ASSERTION]: #(256)`. Both emitted `actual: [ 'T' ]` and `expected: [ 'NIL' ]`. See `sources/39-constraints-2.txt` and `sources/39-constraints-3.txt`. A file search with `rg -n 'seed|RANDOM-STATE' apps/common-lisp/src/world/*random*` returned `zsh:1: no matches found: apps/common-lisp/src/world/*random*`. Searching the tree located the library-defined state and its test fixture.

### What I learned

Tests that catch the condition type alone can pass while datum metadata remains misleading. Reusing the array check makes the condition for an out-of-range octet identical to the condition produced by array assignment.

### What was tricky to build

Time zone validity has two parts. A rational hour count must be in [-24,24]. The computed offset in seconds must also be an integer. For an invalid fraction, the second check reports the exact rational seconds as the datum. Similarly, a combination of valid date parts can put the derived universal time before the epoch.

### What warrants a second pair of eyes

Check the typed and general views in `apps/common-lisp/test/foreign.test.ts` and follow them to `checkElement`. The owner of a displaced array stays reachable while allocating an error condition.

### What should be done in the future

Finish the merged-tree paired environment sweep and collect the Gate verdicts from both worker architectures.

### Code review instructions

Read the two red logs next to `sources/39-boundaries-3.txt` and `sources/39-boundaries-4.txt`. Re-run the second command group below under Gate to verify the corrected path.

### Technical details

```sh
git merge --ff-only fd1299c
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/66-platform.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/67-foreign.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/ffi,cl/platform; npm run -s gate -- unlink 67-foreign.local.ts; npm run -s gate -- unlink 66-platform.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/66-platform.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/67-foreign.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/ffi,cl/platform,typecheck/apps/common-lisp; npm run -s gate -- unlink 67-foreign.local.ts; npm run -s gate -- unlink 66-platform.local.ts
```

## Step 13 — Cross-check the standard bindings and all 171 applicable environment tests

With `5add07d` in place, the first test group now includes 153 directly located and 18 macro-generated cases. The earliest environment census in CL-015 could not call SYMBOL-FUNCTION on 26 names. That missing-binding exception is absent from this script. The original DOCUMENTATION.FUNCTION.T.9 now returns its single archived NIL.

### Prompt Context

Continuing the request in [Step 1](#step-1--establish-the-platform-contract-and-probe-the-host).

### What I did

- Reviewed the pinned archive and the original setup dependencies. Linked the CL coverage archive provider to a dedicated Gate suite. Used the CL-011 registrar and CL-015 RT fixture to check source identity, registration order, archived packets and observed values.
- Extended the CL-004 SBCL driver with an explicit producer proof. The producer macro is expanded once per call, then its name, pending state, body and expected values must match the registered entry before SBCL observes the form. CL-015’s CPL driver has the same small NDJSON append loop. Its proof is specific to two CPL macros so the new ticket keeps the environment-specific proof alongside this fixture.
- Checked every upstream name for external visibility. Independently scanned the function, accessor and generic-function lists with FBOUNDP before executing DOCUMENTATION.
- Repeated the run with the merged array and ABI changes and a reproducible initial random state, preserving every original loop iteration. Saved both mode summaries and exact packets. Attached file references with docmgr.

### Why

The symbol package only guarantees name lookup. FBOUNDP catches a missing binding. The original RT assertions then exercise behavior, including specialized strings, exact time arithmetic, package scope, output and arity. Two checks modes help expose assumptions in construction and execution.

### What worked

The local merged-tree Gate job passed in both checks modes. Every one of 978 expected symbols is external. The upstream lists contain 544 functions, 67 accessors and 24 generic functions with zero missing entries. CTK matches all 171 case expectations, 169 of them also checked by SBCL. SQLite Gate r8324 passed x64 and arm64. Its 16:10 wall time includes a queue wait of more than 14 minutes. Gate reported `waiting for memory on uu: 3.1 GiB predicted, 49.8 GiB of 50.2 GiB planned`. The cross-host follow-up r8372 is pending.

### What didn't work

The first command below, run twice while refining the assertion, yielded `AssertionError [ERR_ASSERTION]: APROPOS.ERROR.2: reference-error T	SIMPLE-ERROR SBCL mismatch APROPOS.ERROR.2	observed NIL` and then `AssertionError [ERR_ASSERTION]: APROPOS-LIST.ERROR.2: reference-error T	SIMPLE-ERROR SBCL mismatch APROPOS-LIST.ERROR.2	observed NIL (%X,(&AUX,(*COMPLEXES*,…`. See the full failures in `sources/39-ansi-error.txt` and `sources/39-arity-error.txt`. The common registrar writes `; compilation unit aborted` and `;   caught 1 fatal ERROR condition` during the upstream registration phase, including on passing runs. It still checks the archive count independently.

### What I learned

SBCL accepts a third APROPOS argument, returning normally. The test suite expects a program error. A mismatch here must not remove either identity from the work. The script recognizes only the two specific reference packets and marks each archive-only. Every other packet must be checked.

### What was tricky to build

The final DISASSEMBLE.ERROR.3 form is explicitly under #-sbcl in the upstream source. Only the first thirteen registrations have an SBCL registry identity. The VM reads the corresponding section, then checks registered names and order against the paired set. The generated cases retain a separate source offset and provenance.

### What warrants a second pair of eyes

The upstream function census comments out ED and excludes macros. A zero result for these three lists is a bounded observation. The remaining 38 environment registrations need their own review. We also do not claim that 171 environment clients imply full ANSI language conformance.

### What should be done in the future

Extend the guide before implementing the remaining chapter. Keep the runtime grant for ED explicit. The Lisp home directory must use virtual filesystem names, never process variables.

### Code review instructions

Inspect `scripts/39-reference.lisp` for the producer proof, then `scripts/39-environment.mjs` for the paired and archive-only classifications. Compare the two SUMMARY records and DOCUMENTATION.FUNCTION.T.9 in `sources/39-updated-results.txt`. Use the numbered ticket configurations for remote verification.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/gate/74-inventory.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/66-environment.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/platform-ansi; npm run -s gate -- unlink 66-environment.local.ts; npm run -s gate -- unlink 74-inventory.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate explain r8324
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/66-platform.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/67-foreign.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --detach --base 54feebc --no-supersede --suites cl/platform,cl/ffi,cl/sqlite,cl/platform-ansi; npm run -s gate -- unlink 67-foreign.local.ts; npm run -s gate -- unlink 66-platform.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r8372
docmgr doc relate --doc ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/log/05-environment-and-synchronous-native-calls-diary.md --file-note 'apps/common-lisp/src/world/platform.ts:Session-owned host providers, module resolution and terminal recording' --file-note 'apps/common-lisp/src/world/calendar.ts:Exact civil time and internal clock arithmetic' --file-note 'apps/common-lisp/src/world/inspection.ts:Apropos search and interactive inspection' --file-note 'apps/common-lisp/src/world/host-call.ts:Foreign handle lifetime and transfer roots' --file-note 'apps/common-lisp/src/node-foreign.ts:Typed C binding stages' --file-note 'apps/common-lisp/src/foreign/emit.ts:C11 code generation and ABI checks' --file-note 'apps/common-lisp/src/foreign/bridge.h:Checked N-API conversions and scoped C callbacks' --file-note 'apps/common-lisp/src/node-sqlite.ts:Pinned SQLite client' --file-note 'apps/common-lisp/test/sqlite.ts:Live handle, callback and restore integration tests' --file-note 'ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/39-environment.mjs:Paired ANSI tests and standard package census'
```

## Step 14 — Plan the remaining environment chapter before implementation

The paired tests from `2df006f` passed remotely as r8372, seven of seven jobs. Reviewing the upstream symbol definitions exposed an omitted ED binding, three unregistered macros and a home directory service that always returned NIL. I reviewed the additional 38 cases with the coordinator and wrote the [design addendum](../design-doc/03-complete-the-environment-chapter-with-runtime-tracing-time-editor-and-directory-grants.md) before starting implementation.

### Prompt Context

Continuing the request in [Step 1](#step-1--establish-the-platform-contract-and-probe-the-host).

### What I did

- Read the [TRACE and UNTRACE](https://www.lispworks.com/documentation/HyperSpec/Body/m_tracec.htm), [TIME](https://www.lispworks.com/documentation/HyperSpec/Body/m_time.htm), [ED](https://www.lispworks.com/documentation/HyperSpec/Body/f_ed.htm) and [home pathname](https://www.lispworks.com/documentation/HyperSpec/Body/f_user_h.htm) specifications.
- Located the existing macro compiler, name normalization, packet dispatch, generic method table, debugger display and native identity checks.
- Probed all five bindings and measured the function identity effect of the reference tracer. Set a synthetic slash directory in the child process. Replaced SBCL's editor callbacks with a single in-memory handler. No external editor ran.

### Why

A list of ordinary functions does not test macro registration or optional editor support. The minimal probe establishes the missing behavior independently of the intended implementation.

### What worked

The probe confirmed all three CTK macros were absent and both ED and USER-HOMEDIR-PATHNAME needed work. In SBCL the editor callback received REPORT-VALUE, the directory was #P"/", and the trace emitted output while preserving two values. Its function identity check returned NIL. CTK can observe the shared call service while retaining the original callable.

### What didn't work

The first probe request used only the ticket link. Gate reported `gate: 66-environment.local.ts: suite cl/platform-ansi: no fetch ctk-ansi-registry (g.fetch)`. Adding the existing coverage configuration fixed it. Static source searches also corrected two filenames. `sed -n '1,72p' apps/common-lisp/src/world/iteration.ts` returned `sed: can't read apps/common-lisp/src/world/iteration.ts: No such file or directory`. `rg -n '\b(pathname|parse|directory|DEFAULT-PATHNAME)\b' apps/common-lisp/src/world/paths.ts` returned `rg: apps/common-lisp/src/world/paths.ts: IO error for operation on apps/common-lisp/src/world/paths.ts: No such file or directory (os error 2)`. The actual modules are loop.ts, files.ts, pathnames.ts and path-operations.ts. A lookup of `https://www.sbcl.org/manual/index.html` returned `URL https://www.sbcl.org/manual/index.html is not accessible via this tool.` The canonical [SBCL manual](https://sbcl.org/manual/index.html) documents `sb-ext:*ed-functions*`. The initial `git diff --cached --check` reported `sources/39a-results.txt:12: new blank line at EOF.` I removed that blank line.

### What I learned

The omitted-host case requires a pathname. An absolute virtual directory can meet that requirement without discovering the host process's home directory or granting filesystem access.

### What was tricky to build

A traced generic function must remain the same object when a method is added or removed. The proposal uses a call observer and a Lisp cell for names, preserving image state without serializing reporters.

### What warrants a second pair of eyes

Review the distinction between an ordinary packet and a nonlocal transfer. Check the roots held around any dynamic output operation, including Gray output that can call Lisp.

### What should be done in the future

Implement the services and macros, then run direct and paired tests before refreshing the cross-host images.

### Code review instructions

Start with the probe output in `sources/39a-results.txt` and the design addendum. The 171-case verdict in `sources/39-verdict.txt` establishes the prior boundary.

### Technical details

```sh
docmgr doc add --ticket CTK-CL-017 --doc-type design-doc --title 'Complete the environment chapter with runtime tracing, TIME, editor and directory grants'
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/66-environment.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/environment-probe; npm run -s gate -- unlink 66-environment.local.ts
npm run -s gate -- link ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/gate/74-inventory.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/66-environment.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/environment-probe; npm run -s gate -- unlink 66-environment.local.ts; npm run -s gate -- unlink 74-inventory.local.ts
docmgr doc relate --doc ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/design-doc/03-complete-the-environment-chapter-with-runtime-tracing-time-editor-and-directory-grants.md --file-note 'apps/common-lisp/src/world/machine.ts:Call redirection, native guard and ordinary packet delivery' --file-note 'apps/common-lisp/src/world/platform.ts:Per-session host grants' --file-note 'apps/common-lisp/src/world/inspection.ts:Dynamic output and selected function names' --file-note 'apps/common-lisp/src/world/syntax.ts:Fresh symbols and function-name normalization' --file-note 'apps/common-lisp/src/world/expand.ts:Kernel macro registration' --file-note 'ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/39a-services.mjs:Pre-implementation comparison and explicit SBCL editor hook' --file-note 'ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/39-environment.mjs:Original RT registrations and packet comparison'
```

## Step 15 — Grant the guest an editor and a local virtual home

The pre-implementation design in `77899ee` now has an executable grant path. The default local home is the guest root. Hosts can select another virtual directory and supply one synchronous editor per session.

### Prompt Context

Continuing the request in [Step 1](#step-1--establish-the-platform-contract-and-probe-the-host).

### What I did

- Removed the unconditional NIL home-directory operation from path-operations.ts. Registered it with the other session capabilities in Platform.
- Used existing pathnames and `coordinates` to normalize a physical virtual directory. The test covers a relative path, a root escape, a wildcard and a normalizable directory.
- Added editor selection through `Platform.editor` and ED delegation using HostCalls. A granted in-memory editor records changes to separate buffers, resumes the previous buffer for NIL, and handles file and function designators.
- Tested grant revocation, active-call accounting, fresh defaults on image restore and explicit re-grant through setup. Updated the application README.

### Why

The existing file service is the authority to read and write. A home directory supplies only a name. Similarly, only the host can select an editor. This keeps both capabilities useful for embedded Lisp sessions with no process environment access.

### What worked

The focused Gate run type-checked the application and passed 11 platform tests under each checks setting. ED survived a forced collection, suppressed invocation on invalid input, and returned control to an idle host. OPEN still reported FILE-ERROR without a file service despite having a home directory.

### What didn't work

No failures observed in this step.

### What I learned

The existing file-coordinate converter also performs wildcard checks and canonicalizes parent segments. Reusing it avoided a second implementation of virtual path processing.

### What was tricky to build

A pathname can be stored as ordinary Lisp data in an image, but platform policy is a property of the new host. The active-session test changes both grants only in the new process setup and checks default behavior separately.

### What warrants a second pair of eyes

The designator passed to an editor is borrowed during the call. The test deliberately keeps detached strings in its buffer map and asserts that the callback is included in activeCalls.

### What should be done in the future

Complete the tracing macros at the shared machine call boundary and evaluate the full set of paired cases.

### Code review instructions

Read Platform.home and Platform.editor alongside the final test in platform.test.ts. Check the membership of ED in the normal function cell, and compare how Session.restore configures its host.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/66-platform.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/platform,typecheck/apps/common-lisp; npm run -s gate -- unlink 66-platform.local.ts
```

## Step 16 — Observe actual calls and pass the complete pinned environment chapter

The home and editor grant landed as `6eff865`. TIME, TRACE and UNTRACE now run through the ordinary macro compiler, execution services and output paths. All 209 registrations from the pinned environment chapter pass under both toolkit checks settings.

### Prompt Context

Continuing the request in [Step 1](#step-1--establish-the-platform-contract-and-probe-the-host).

### What I did

- Expanded TIME into two lexical clock samples and a protected form. The cleanup sends elapsed and CPU differences to the dynamic trace stream.
- Added a passive callee selector to the internal machine. It produces entry and return reporters only when a function is selected. The same selector excludes an observed primitive from a native fast path. Redirects through APPLY accumulate return reporters in reverse call order.
- Added a Lisp-owned name selection cell and explicit return-packet roots. The helper supports SETF names, method changes, recursive calls, untracing and image restore.
- Extended the registry sweep to all 209 entries. Set HOME to the synthetic guest root and supplied only an in-memory editor guard in the reference process. Added independent checks for ED and the three macros.
- Ran a controlled negative experiment by removing the extra root just while reporting. The ticket patch describes that exact mutation. The same command restored it after the test. Verified restoration with `git apply --check`.

### Why

Call identity is significant for generic function maintenance. The callback must also cope with a dynamic output stream that executes arbitrary Lisp while a result packet is between frames. Using the existing call boundary and the normal roots avoids a second function namespace and a new image record.

### What worked

The four focused tests passed twice. VM and native runs verified timing deltas of 9 and 3 microseconds from synthetic providers, recursive calls, APPLY, method and writer names, identity, repeated trace requests, guarded primitive calls, transfer behavior and empty packets. A reentrant Gray reporter and a restored traced SETF definition passed. The complete registry check passed twice with 209 observed packets, zero setup failures and 191 original plus 18 generated registrations. 207 agree with SBCL. The two APROPOS extension differences remain archive-only. See `sources/39c-results.txt`.

### What didn't work

The first run failed both backend variants with `Error: cannot print record readably`, `type: 'PRINT-NOT-READABLE'`. The test harness was asking its readable printer to serialize the unneeded method object returned by DEFMETHOD. I evaluated that setup for its effect and kept independent observations of the actual generic function. The deliberate unrooted variant failed only the reporting stream test with `Error: unknown heap handle`. See `sources/39d-tracing-results.txt` and `sources/39e-negative.txt`.

### What I learned

A packet is temporarily outside both the callee stack and the receiving frame when output runs. Without a root, printing the trace itself succeeds, then a Gray method collects the packet and the caller receives invalid words. Keeping the packet through all return reporters removes that gap.

### What was tricky to build

The native backend inspects candidate function cells before executing a region. The selector therefore defers printing and all argument-dependent work until it actually receives the arguments. This also keeps passive guard inspection from generating an extra event.

### What warrants a second pair of eyes

The same closure is observed when reached indirectly through its function cell. Verify that an unrelated FLET function with the same spelling receives no output. Inspect saved names after image restoration and note the absence of persistent JS reporters.

### What should be done in the future

Collect r8495 and implement the isolated uu foreign-call measurement alongside the system measurements.

### Code review instructions

Read `src/world/tracing.ts`, `Machine.invoke` and the DONE case together. Compare the controlled mutation in `scripts/39e-unroot.diff` with the Gray stream test. Link both 74-inventory and 66-environment for the ANSI suite. The cross-host submission reused those active links while the local ANSI suite ran.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/gate/74-inventory.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/66-environment.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/platform-ansi,typecheck/apps/common-lisp; npm run -s gate -- unlink 66-environment.local.ts; npm run -s gate -- unlink 74-inventory.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/66-platform.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/tracing,typecheck/apps/common-lisp; npm run -s gate -- unlink 66-platform.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/66-platform.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/tracing; npm run -s gate -- unlink 66-platform.local.ts
git apply --check ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/39e-unroot.diff && git apply ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/39e-unroot.diff && ( npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/66-platform.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/tracing; npm run -s gate -- unlink 66-platform.local.ts ); git apply -R ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/39e-unroot.diff
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/66-platform.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/67-foreign.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --detach --base 54feebc --no-supersede --suites cl/platform,cl/tracing,cl/ffi,cl/sqlite,cl/platform-ansi,typecheck/apps/common-lisp; npm run -s gate -- unlink 67-foreign.local.ts; npm run -s gate -- unlink 66-platform.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r8495
```

## Step 17 — Probe the independent SBCL path through the same C code

Commit `a006024` reached the integrated worktree. Gate r8495 returned ten passes. The full environment chapter ran on uu (where SBCL is installed), while the tracing, platform, generated C and SQLite suites ran on uu and bling. The next experiment isolates foreign-call costs from the ASDF and image measurements.

### Prompt Context

Continuing the request in [Step 1](#step-1--establish-the-platform-contract-and-probe-the-host).

### What I did

Added `39g-build.sh`, `39g-alien.c`, `39g-alien.lisp` and `39g-probe.lisp`. The SBCL shared object imports `apps/common-lisp/src/foreign/sqlite.c`. The only new work at the C boundary is adapting linkage and exposing the four fields of a pair of `ctk_strings` to SBCL. `visit-rows` catches callback errors, returns a cancellation marker to SQLite, then re-signals the error after C returns.

### Why

The simplest reference would use a preinstalled SQLite wrapper. That would vary the SQLite build, database policy, NULL conversion, callback behavior and cancellation path. Reusing the production C source and the pinned amalgamation holds them constant. The prototype used `-O0` to check the ABI. The comparison uses `-O2` in both builders.

### What worked

`39g-flat.txt` and `39g-results.txt` preserve the Gate verdict and actual Lisp answers. SBCL read the outer vector `#("3.54.1" "水🙂" NIL "")`, executed the nested query on the same connection, observed `#("42")`, stopped the outer statement, propagated a callback error, rejected ATTACH and performed a final query.

### What didn't work

The first three runs used the same command listed below, changing only the declaration after each diagnostic. `39g-alien-error.txt` records `can't use :OUT or :IN-OUT on pointer-like type:` followed by `UTF8`. I used a lexical `with-alien` and passed its address. `39g-pointer-error.txt` then reported a callable function value `is not of type` the function-pointer parameter, `when binding SB-ALIEN::VALUE`. Converting that value with `alien-sap` reached the callback. The by-value struct count produced `Heap exhausted during allocation: 1045692416 bytes available, 1096890521797584 requested.` (`39g-pointer-value-error.txt`). Passing the same count and vector fields as separate arguments resolved this on the installed SBCL.

### What I learned

A successful alien declaration does not establish callback ABI compatibility. The row-count and label assertions gave a way to distinguish signatures on actual nested invocations.

### What was tricky to build

The adapter must never retain a SQLite text pointer or a visitor beyond `execute_sql`. `bench_row` receives a pointer to the local callback variable, valid throughout the synchronous invocation. SBCL creates a fresh string vector at entry, before calling any Lisp code that may execute more SQL.

### What warrants a second pair of eyes

Check the use of dynamically scoped `*db-row*` and `*db-escape*`, the mapping of SQL NULL to NIL and the identical `SQLITE_TEMP_STORE` and `SQLITE_OMIT_LOAD_EXTENSION` flags.

### What should be done in the future

Check the complete shared guest program through all three workers, then time it on uu in all three engine positions.

### Code review instructions

Read `39g-probe.lisp` first. Follow the call through `visit-rows`, `bench_exec` and `deliver-row`. Compare `39g-results.txt` with the expected inner and outer rows.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/67-foreign.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/alien-probe; npm run -s gate -- unlink 67-foreign.local.ts
```

## Step 18 — Exercise shared Lisp queries and nested transaction cancellation in three engines

Commit `d56c8e1` established a working SBCL path. Gate r8520 then executed the CTK checked-bytecode VM, CTK native code and SBCL workers on uu with ordinary collection and the clocks disabled.

### Prompt Context

Continuing the request in [Step 1](#step-1--establish-the-platform-contract-and-probe-the-host).

### What I did

Added the balanced worker driver `39h-runs.py`, `39h-workload.lisp`, two runtime front ends, the uu timing entry point and `gate/67-measure.ts`. Every process creates a private in-memory database. Each worker compiles its own SQLite 3.54.1 shared object at `-O2` with the same C connection logic. Both use `apps/common-lisp/src/foreign/sqlite.lisp` as their Lisp API.

### Why

The shortest program exercises open, execute, one callback and close. The transaction program isolates the much larger cost of visiting many rows including the nested query and exercises both commit and rollback. The first scenario alone could hide a per-row or retention regression.

### What worked

All three workers passed. Each transaction iteration observed 258 rows including one nested aggregate, one commit and one cancelled statement followed by rollback. The remaining IDs sum to 32,640. NULL and empty text remain distinct. The other 254 values occupy 1,016 scalar positions and 2,286 UTF-8 bytes. The selected CTK backend reported native invocations when requested. Accessed through the worker audit, the handle and callback counters returned to zero.

### What didn't work

`git diff --cached --check` on the preceding probe found `sources/39g-pointer-value-error.txt:8: new blank line at EOF.` I removed the extra blank line and re-ran the staged diff check before `d56c8e1`. No worker failed r8520.

### What I learned

The callback stopping `sqlite3_exec` suppresses the pending COMMIT without ending the transaction. The nested aggregate sees 257 rows summing to 32,896 before the rollback. The next scan sees 256 rows, proving restoration independently of the SQL return code.

### What was tricky to build

The audit calls a registered observer from Lisp while other calls are still live. CTK subtracts the observer itself from the active host-call count. SBCL binds one visitor per execute and checks the dynamic binding becomes unbound again. The separate forced-collection tests in `38-sqlite.mjs` exercise root preservation under movement.

### What warrants a second pair of eyes

Compare the measured boundaries. The process-to-bound phase includes C compilation. The later Lisp load starts after binding and precedes the first call. The per-request wall clock includes the pipe exchange while the worker CPU counter covers the Lisp call. A repeated batch crosses the pipe once.

### What should be done in the future

Run one balanced rotation per engine position through `tools/bench/uu.sh`, retain the raw records and inspect run-state interference.

### Code review instructions

Begin with `39h-workload.lisp`, check `cases` in `39h-runs.py`, then trace the audit protocol through both workers. Gate evidence lives in `39h-hosts.txt` and `39h-verdict.txt`.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/67-measure.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --detach --base 54feebc --no-supersede --suites cl/ffi-vm,cl/ffi-native,cl/ffi-sbcl; npm run -s gate -- unlink 67-measure.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r8520
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate explain r8520
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8520 cl/ffi-vm@x64 --tail 14 |cut -c1-165
```

## Step 19 — Prove actual collection independently of host activity counters

After committing the comparative workers in `26a098d`, I submitted the balanced run to uu. While the scheduler waited for a quiet CPU group, I added an independent check of callback root release. This uses a different Gate job and separate forced collections outside the timed workload.

### Prompt Context

Continuing the request in [Step 1](#step-1--establish-the-platform-contract-and-probe-the-host).

### What I did

Added `39j-release.mjs` and `gate/67-release.ts`. A Lisp program executes nested SQLite queries on one connection and calls a registered `WATCH` observer in each visitor. The observer checks the argument kinds, records the numeric identities of seven objects and forces a collection. The outer and inner callbacks each contribute a closure, one row and one label vector. They share the same database handle.

### Why

A zero active-call counter alone cannot prove the heap stopped retaining callback closures. `Heap.alive` checks object table membership after a collection. Rooting an observer's own list of watched objects would have kept them alive. Numeric handles outside the heap's registered roots work here because the allocator assigns fresh identities monotonically.

### What worked

The positive control places all seven objects in `*HELD*`. All seven survived the first post-call collection despite the database being closed. Clearing the variable released them all. Normal completion, explicit stop, THROW, RETURN-FROM and ERROR each left zero survivors. The final run covered VM and native compilation with checks disabled and enabled.

### What didn't work

The intentional negative experiment applied `39j-no-detach.diff` to `HostCalls.invoke`. Calls with callbacks returned to zero active calls and retained visitors while their heap root providers remained registered. Gate reported `AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:` followed by `5 !== 0` at `39j-release.mjs:74:14`. The EXIT trap restored the source. `git diff --exit-code -- apps/common-lisp/src/world/host-call.ts` verified the reversal. One preliminary editing command for the analysis script failed in the orchestration layer with `SyntaxError: Unexpected string` before invoking a shell. I corrected the quoted replacement text.

### What I learned

The negative experiment showed why two observations are useful. Idle bookkeeping and actual callback reachability can differ even when the connection was closed and every call returned.

### What was tricky to build

The observer runs during a live call, so its GC must retain the outer closure and row while executing the inner callback. After returning to the host only Lisp references count. The result of the operation is a keyword, so the session result slot cannot hold the watched row by accident.

### What warrants a second pair of eyes

The database handle remains an ordinary, inert Lisp record after close. Retaining that record in `*HELD*` must never preserve the underlying connection. The probe checks the host's independent idle invariant before checking heap reachability.

### What should be done in the future

Record the measured CPU state, calibrated wall and CPU times, packet totals and source loading costs directly from the uu output once the timing rotation completes.

### Code review instructions

Read `39j-release.mjs` with `39j-objects.txt`, `39j-leaked-objects.txt` and `39j-verified-objects.txt`. The contents of `39j-no-detach.diff` are deliberately absent from the production files.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/67-release.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/ffi-release; npm run -s gate -- unlink 67-release.local.ts
git diff --exit-code -- apps/common-lisp/src/world/host-call.ts && git apply --check ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/39j-no-detach.diff && git apply ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/39j-no-detach.diff && ( trap 'git apply -R ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/39j-no-detach.diff' EXIT; npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/67-release.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/ffi-release; npm run -s gate -- unlink 67-release.local.ts ) && git diff --exit-code -- apps/common-lisp/src/world/host-call.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/67-release.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/ffi-release; npm run -s gate -- unlink 67-release.local.ts
docmgr doc relate --doc ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/log/05-environment-and-synchronous-native-calls-diary.md --file-note 'ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/39j-release.mjs:Weak observations of seven Lisp objects across nested SQLite callbacks' --file-note 'ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/39j-no-detach.diff:Controlled missing root detach experiment'
```

## Step 20 — Measure the balanced SQLite rotation on uu and preserve all 228 observations

Worker commit `26a098d` preceded Gate request r8593. The benchmark snapshot was `de0eaf6fdce53c24`, marked `26a098d+` because the timing client wrote its as-yet untracked transcript before the upload. Separate commit `a8db8d7` records the collector probe. Its deliberate mutation happened in the local worktree after the measured tree was already uploaded.

### Prompt Context

Continuing the request in [Step 1](#step-1--establish-the-platform-contract-and-probe-the-host).

### What I did

Ran `tools/bench/uu.sh cl17-foreign` through the existing tailnet wrapper and reserved timing service. Saved the entire JSONL result, CPU state and Gate transcript. Wrote `39i-report.py` with an independent check of every packet, expected engine order, callback counts, payload lengths, transaction counts, calibration decisions and collected audit samples. Added the report suite and the detailed method and interpretation notes. Linked the files to this diary via docmgr.

### Why

All three engines must occupy each order position once. A single trial could conflate process startup, normal execution and warmup. The raw rows also let another reader inspect an outlier before making a decision about native lowering.

### What worked

Gate r8593 passed after 12:43 including queue time. The timing process ran for 268 seconds on CPU 15. Its clock changed from 3,795 to 3,794 MHz. The other seven CPUs sharing the L3 reported 0.6% to 1.8% activity. Both independent report checks passed. The medians for VM, native and SBCL were 225.39, 324.24 and 30.85 µs per short operation and 41.97, 65.53 and 6.03 ms per transaction operation. The runtime and SQL result checks cover all nine workers and all 228 records.

### What didn't work

Native execution took 1.44 times the VM time on the short path and 1.56 times on the transaction path. The four-repetition native transaction sample measured 347.84 ms wall against 284.93 ms CPU. No sample was excluded. Gate queued the run until the other work on uu reached the configured 12-core limit. The housekeeping command `ls -1 .gate.d/*local*` reported `zsh:1: no matches found: .gate.d/*local*`. `find` confirmed that all ticket links had been removed.

### What I learned

The transaction makes seven database operations and delivers 258 callback rows. The native worker recorded a median 8,237 physical entries into compiled regions per transaction and zero VM instructions. A large number of service transitions is a plausible contributor to the cost. The counters alone do not identify its share of the slowdown.

### What was tricky to build

The isolated repetitions run inside Lisp. The pipe exchange occurs once per batch. An individual steady batch may finish sooner than its preceding 100 ms calibration. The shortest native query batch measured 76.96 ms, so a 1 ms disturbance in that sample contributes about 1.3%. The methodology identifies that limit and separates worker RSS, CPU and elapsed boundaries. I stripped one trailing space from the CPU-state text and re-ran the report check on the file to be committed. The JSONL samples are unmodified.

### What warrants a second pair of eyes

Check the different scopes of C compilation, process start, Lisp loading and first use across the workers. The large startup numbers include a fresh SQLite compilation per process. The per-operation ratios cover SQL plus Lisp, data conversion, nested callbacks, checks and cleanup. Do not use them as estimates of one isolated call instruction.

### What should be done in the future

A useful follow-up is to profile runtime services and the frame words transferred per compiled region while keeping this SQL workload and its validation fixed. The parent owns integrated checkpoint and publication work.

### Code review instructions

Read `sources/39i-method.md`, then `sources/39i-results.md`. Use `gate/67-report.ts` to regenerate the table from `sources/cl17-foreign.jsonl` and `sources/cl17-foreign.state.txt` without rerunning the timing service. The verdict files `39h-timed.txt`, `39i-report.txt` and `39i-replay.txt` preserve request and tree identifiers.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/67-measure.ts && PATH="/tmp/ctk-cl-017-platform/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-017-platform/ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources tools/bench/uu.sh cl17-foreign; npm run -s gate -- unlink 67-measure.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate explain r8593
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate hosts |head -23 |cut -c1-120
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8520 cl/ffi-native@x64 --tail 14 |rg '"phase":"steady"'
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/67-report.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/ffi-report; npm run -s gate -- unlink 67-report.local.ts
rg -l -F '#gate cl/ffi-report:' /home/manuel/.cache/ctk-gate/gated/local-jobs/*/log |xargs -r ls -t |head -1 |xargs -r sed -n '/^# SQLite foreign calls/,$p' |sed 's/[[:blank:]]*$//' >ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/39i-results.md
sed -i 's/[[:blank:]]*$//' ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/cl17-foreign.state.txt
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/67-report.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/ffi-report; npm run -s gate -- unlink 67-report.local.ts
find .gate.d -maxdepth 1 -name '*.local.ts' -print
docmgr doc relate --doc ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/log/05-environment-and-synchronous-native-calls-diary.md --file-note 'apps/common-lisp/src/world/tracing.ts:TIME expansion and TRACE observations' --file-note 'apps/common-lisp/test/tracing.test.ts:Stress GC, identity and values through recursive TRACE output' --file-note 'ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/39g-alien.lisp:Independent SBCL callback adapter' --file-note 'ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/39h-workload.lisp:Shared SQLite query, nested rollback and scan' --file-note 'ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/39h-runs.py:Balanced worker driver and full answer checks' --file-note 'ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/39i-report.py:Validate the timing rotation and regenerate its measurements' --file-note 'ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/39i-method.md:Measured boundaries, workload and counter definitions'
docmgr doc relate --doc ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/log/05-environment-and-synchronous-native-calls-diary.md --file-note 'ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/39i-results.md:Wall time, worker CPU, RSS and runtime counters on uu' --file-note 'ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/cl17-foreign.jsonl:Full nine-worker rotation and calibration records' --file-note 'ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/cl17-foreign.state.txt:CPU assignment and sibling traffic on uu'
```
