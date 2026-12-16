---
Title: Implementation diary
Ticket: CTK-CL-017
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Version and validate compiled files, support package and dependency resolution, exercise pinned systems and document image and foreign call boundaries."
LastUpdated: 2026-12-15T10:05:44.458074571-05:00
WhatFor: "Version and validate compiled files, support package and dependency resolution, exercise pinned systems and document image and foreign call boundaries."
WhenToUse: "Read before planning or changing this subsystem."
---

# Implementation diary

## Step 1 — Reproduce stale macro expansion and find the UIOP port boundary

I started a design checkout at `7a2a98a`, the RET5 source under qualification. The earlier guide predicted the effect of changing ADVANCE. I exercised the actual file phases and a fresh reference build before designing any new path.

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

**User prompt (verbatim)**

> ok continue with the main work, this is good enough for now

> continue

**Assistant interpretation** Resume the roadmap at the next integration boundary. Prove the current implementation and pin the external code before deciding how to extend it.

**Inferred user intent** A working compiler that can run real systems and maintain them across changes, with evidence of correctness and reproducible limits.

### What I did

- Created the four SAMPLE sources, reference driver and CTK probe. Captured Gate logs under `sources/00-sample.log`.
- Read the current implementation of UnitBuilder, the activation and file boundaries, the collectors and the class metadata. Reviewed the system plans and prior ticket evidence.
- Selected upstream archives using their Debian source manifests and stored sizes, SHA-256 hashes and paths in `scripts/01-systems.json`. Registered the six archives as one checked Gate input and used its content digest for the directory name.
- Evaluated independent package files. Reassembled the 40 sources in upstream make-asdf.sh order and tried a complete source boot, without modifying the implementation or source.

### Why

A cached result can contain a wrong macro expansion even when the file under test is unchanged. A pass over forms in a fixed order cannot demonstrate that an ASDF system plans and executes its dependencies.

### What worked

The corrected Gate probe `e8bb4d8b24b0ea02` passed both demands. SBCL 2.2.9.debian with ASDF 3.3.1, CTK VM and CTK native agreed on 41, 42 and 42, 44. A fresh VM began at 41 again. A stale consumer and the edited macro produced 41 and 42. Gate `5cadcbf23e7bb06a` verified all six archives and evaluated the initial UIOP, Alexandria and CL-PPCRE package files.

### What didn't work

- `ls /usr/share/common-lisp /usr/include/sqlite3.h` reported `ls: cannot access '/usr/share/common-lisp': No such file or directory`. The SQLite header exists. The repository already supplies a pinned SQLite amalgamation.
- In the first Gate probe, `cl/system-asdf on laptop: read outside its inputs: ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/sample/package.lisp`. The trailing slash did not select children. Changed it to `sample/*`. The two invocations used the same command.
- The first mirror lookup for `c/cl-flexi-streams` and `c/cl-trivial-gray-streams` and a follow-up for `c/cl-ppcre-unicode` reported `curl: (22) The requested URL returned error: 404`. The source packages are under f/flexi-streams and t/trivial-gray-streams. Unicode is another system in the CL-PPCRE archive. The checksums below are for the working paths.
- The CTK ASD probe returned `Error: <string>:15: unknown package ASDF`. Gate `651ab5b7f4bea4a6` completed the diagnostic and recorded `Error: asdf.lisp:49448: ASDF is not supported on your implementation. Please help us port it.` in `sources/02-boot.log`. Its successful exit is for the probe, not an ASDF success.

### What I learned

The 717,306 code units get through the package layer and stop at uiop/common-lisp.lisp:24–25. The feature list is (:COMMON-LISP :CTK). A CTK/Linux port must supply the actual host operations. ASDF's methods still define the planner.

### What was tricky to build

The file carries both verified Core and bytecode. A bigint can stand for a World-local Word in the template or an arbitrary integer in the literal table. The destination can rerun bytecode lowering to avoid encoding two independent programs.

### What warrants a second pair of eyes

Review ASDF's bootstrap file list and the portability branches of Trivial Gray Streams. Verify the distinction between a program loaded under the reference system and one loaded by CTK.

### What should be done in the future

Update the intern guide from the recorded results. Check the guide and deliver it to reMarkable before beginning implementation.

### Code review instructions

Start at scripts/00-probe.mjs and follow the edited reader through the two compilation orders. Compare scripts/01-systems.json with the corresponding source manifests and inspect sources/02-boot.log.

### Technical details

```sh
git worktree add -b ctk-cl/017-system /tmp/ctk-cl-017-system 7a2a98a
npm install --offline --ignore-scripts --no-audit --no-fund
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/60-before.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7a2a98a --no-supersede --suites cl/system-asdf,cl/system-before; npm run -s gate -- unlink 60-before.local.ts
for pkg in cl-asdf cl-alexandria cl-ppcre cl-flexi-streams cl-trivial-gray-streams cl-rt cl-bordeaux-threads cl-fiveam; do echo "$pkg"; curl --proto '=https' -fSsL "https://deb.debian.org/debian/pool/main/c/$pkg/" | grep -oE 'href="[^"]+\.orig\.tar\.[^"]+"' | tail -4; done
for pkg in f/flexi-streams t/trivial-gray-streams b/bordeaux-threads c/cl-asdf c/cl-alexandria c/cl-ppcre c/cl-rt c/cl-trivial-backtrace c/cl-ppcre-unicode c/cl-split-sequence c/cl-flexi-streams; do echo "$pkg"; curl --proto '=https' -fSsL "https://deb.debian.org/debian/pool/main/$pkg/" | grep -oE 'href="[^"]+(\.orig\.tar\.[^"]+|\.dsc)"' |tail -8; done
for src in c/cl-asdf/cl-asdf_3.3.7.3-2 c/cl-alexandria/cl-alexandria_20240125.git8514d8e-1 c/cl-ppcre/cl-ppcre_20250606.gita2ea581-1 f/flexi-streams/flexi-streams_20240427.git4951d57-1 t/trivial-gray-streams/trivial-gray-streams_20240217.gita7ead68-1 c/cl-rt/cl-rt_20090812.gita6a7503-1; do echo "$src"; curl --proto '=https' -fSsL https://deb.debian.org/debian/pool/main/"$src".dsc | grep -E '^ [0-9a-f]{64} .+\.orig\.tar'; done
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/61-pinned.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7a2a98a --no-supersede --suites cl/system-pins; npm run -s gate -- unlink 61-pinned.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/61-pinned.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7a2a98a --no-supersede --suites cl/asdf-before; npm run -s gate -- unlink 61-pinned.local.ts
```

## Step 2 — Reconcile the file, environment and restore designs before implementation

I used the implementation-entry observations from `6343645` to revise the guide. The bootstrap failure and the initializer result decide what to test first. I also corrected the previous description of when verification happens.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Traced the literal table, optional inputs and assigned targets, implicit TAGBODY NIL, the relocated graph, Machine.run, heap metadata, package cells and the native extension path.
- Recorded the architecture, API examples, phase diagrams, wire and identity rules, pinned test systems, remaining standard names, callback lifetimes and performance experiment. Added direct references to the ANSI, ASDF and SQLite interfaces.
- Ran docmgr doctor, marked the design task complete and uploaded the revised guide to reMarkable. Verified the remote listing.

### Why

A trusted in-memory unit already contains two stages. Accepting both in a file creates a consistency requirement. A single portable code authority removes it. An image also has to retain shared state that the file deliberately reconstructs.

### What worked

The 8,661-word Markdown guide passed docmgr doctor. The folder listing included `CTK-CL-017 Building a Lisp system with portable code and restorable state`.

### What didn't work

One speculative link for the internal time functions, `https://www.lispworks.com/documentation/HyperSpec/Body/f_g_inte.htm`, returned `Internal Error` in the web lookup. It is not used as a source. The shell commands in this step succeeded.

### What I learned

The current fast-path link installs a precomputed bytecode stage. An external reader can instead regenerate bytecode after relocation. Names in program metadata and value slots in the literal vector have different reachability owners.

### What was tricky to build

The reference loads SBCL-specific code in some systems. Only a CTK-native ASDF plan and the real RT and Gray Streams clients can establish that those systems work under this implementation.

### What warrants a second pair of eyes

Check the separation between portable file effects and image resumption. Read the visitor examples for numeric IDs and Word fields together with bytecode lowering.

### What should be done in the future

Divide the work into independent worktrees for files, platform and systems. Develop the runtime image and integrated workloads on the coordinating branch.

### Code review instructions

Follow the SAMPLE example, the first false cache hit and the trusted artifact boundary through the introduction. Compare the owner table in the image section with actual heap attachments.

### Technical details

```sh
docmgr doctor --ticket CTK-CL-017 --stale-after 30
docmgr task check --ticket CTK-CL-017 --id su8e
remarquee upload bundle /tmp/ctk-cl-017-system/ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/design-doc/01-loading-versioned-compiled-files-and-complete-lisp-systems.md --name "CTK-CL-017 Building a Lisp system with portable code and restorable state" --remote-dir "/ai/2026/12/15/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
remarquee cloud ls /ai/2026/12/15/Compiler-Toolkit/Common-Lisp | grep -F 'CTK-CL-017 Building'
```

## Step 3 — Separate program installation from invocation and restore identity

I followed the collector and program tables to identify what a saved session owns. A restoration that re-executes code would conceal drops in the namespace and repeat user effects. A byte copy of the heap would preserve stale hashes and code addresses.

### Prompt Context

Continuing the request in Step 1.

### What I did

- In `36fe3d0` imported the file owner's `183f811` frame implementation. Gate `39cc9051381e534d` exercised Unicode framing, owner counts and EQ hashing in ordinary and stress sessions. The observer is `scripts/40-observe.mjs`.
- `04a3aa4` names primitive and binder code, separates pool publication from execution, retains the verified Core with the program, and adds reindexing of Lisp hash tables. Preserved the existing source path that publishes its entry frame before calling the native linker.
- Integrated typed Core from `c88370b` in `35cda1a` and initial ASDF, pathname and platform dependencies in `f836d75`. Extracted their positional field grammar in `46f8e95`. Replaced the first independent draft of the image field helpers with this shared grammar.
- Implemented a checked identity table, kernel registration lookup, toplevel cell, symbol and package state, cyclic graph relocation and raw numeric handling. Roots hold reservations until all edges link.

### Why

A negative host procedure code is meaningful only inside its own machine. An EQ hash is derived from a session-specific word. A symbol may be present in several packages yet have only one home. These three identities require separate reconstruction rules.

### What worked

Before the later platform additions a fresh kernel had 960 arena objects and 1,156 symbols. 122 host closures lacked a direct installed entry. Forced collection produced the same observed bootstrap order, but the EQ hashes differed. I chose names over relying on the order. Gate `2b6d7c5cdb86bca8` passed three pool, identity and rehash tests per mode and the typecheck. `c779f33b04d6252f` passed after the namespace additions. `6c26cfe2e4f084a6` passed the six file and three image tests per mode. `10417dcd99cf0190` passed six image tests in each mode plus typechecking.

### What didn't work

No failed Gate requests during this step. An exploratory search for `invalid Core record|invalid Core list|invalid Core string` in the application tests returned no matches. I verified the changed helper messages using the file suite.

### What I learned

The first usable representation of an app-wide field codec existed in the parallel file branch. Its read, write and map operations apply to both Core and symbol metadata. No general serializer for arbitrary JS functions is needed.

### What was tricky to build

Use a reservation before following each mutable field. Immutable ratios and complex components can be installed by numeric level after allocating their constituents. Hold aliases via the same image number even if the value is also a separate symbol value.

### What warrants a second pair of eyes

Review the original binding check after restoring a primitive whose symbol was redefined. Check the last limb sign and the weak package index retire callback when both an old and a new package object exist in the destination.

### What should be done in the future

Persist generic and class state, bind streams, install restored pools and exercise separate processes and native code.

### Code review instructions

Read world/machine.ts installPool and the ordered phases in world/image-arena.ts. Compare the graph tests in test/image.test.ts with sources/40-objects.log.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/68-state.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7a2a98a --no-supersede --suites cl/image-owners; npm run -s gate -- unlink 68-state.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/69-image.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7a2a98a --no-supersede --suites cl/image,typecheck/apps/common-lisp; npm run -s gate -- unlink 69-image.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/69-image.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7a2a98a --no-supersede --suites cl/image,typecheck/apps/common-lisp; npm run -s gate -- unlink 69-image.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/62-files.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/69-image.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7a2a98a --no-supersede --suites cl/image,cl/portable-files,typecheck/apps/common-lisp; npm run -s gate -- unlink 69-image.local.ts; npm run -s gate -- unlink 62-files.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/69-image.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7a2a98a --no-supersede --suites cl/image,typecheck/apps/common-lisp; npm run -s gate -- unlink 69-image.local.ts
```

## Step 4 — Restore direct and historical class storage and callable method owners

A class name can be rebound while an old instance still points at a previous layout. Copying only the newest table would either index the wrong vector or lose the old slots before UPDATE-INSTANCE-FOR-REDEFINED-CLASS runs. Commit `cbdef61` records the live descriptor graph, including pending shared initialization.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Merged the array verifier at `97357ee`, host and calendar work at `c79a085`, portable units at `113e924` and nested file entry points at `5160767`.
- Traced nominal identities, structure storage, conditions, layout chains and shared cells. Kept weak removal indices weak by filtering dead method handles.
- Replaced host closures over slot names with Machine.binders. A single named registration per accessor kind sees one traced slot symbol in the closure. JS kernel methods retain stable keys. Generic ownership is linked only after all method records exist. Added focused CLOS coverage to the ticket suite.

### Why

Reinstalling a Lisp class from its source would run its initializers. Recreating its current methods would discard previous methods held independently by Lisp.

### What worked

The new direct/effective field test moved all words and then changed a shared cell. The old layout saw the update, while an unrelated slot with exactly the same initial value stayed unchanged. Local Gate tree `001797275870f324` passed typechecking, 7 image tests per mode and 54 class, condition and generic tests per mode. The aggregate rerun is separate.

### What didn't work

`git merge --no-ff 3efc474 -m 'Integrate portable compiled files and optional wire field handling'` reported `CONFLICT (content): Merge conflict in apps/common-lisp/src/index.ts`. Combined the new runtime export of CompiledFile with the platform type exports. The initial broad run below reported `test/generics.test.ts(20,80): error TS2353: Object literal may only specify known properties, and 'captures' does not exist in type 'SystemMethod'.` The stale test also raised `Error: unknown heap handle` under forced collection. Moved its traced capture to the actual binder and retained every ownership assertion. See `sources/41-captures.txt`. A log lookup using `while read path; do echo $path; tail -2 $path/log|cut -c1-160;done` in zsh reported `zsh:1: command not found: tail` and `zsh:1: command not found: cut`. Using `dir` as the loop variable fixed it. A duplicate Gate label reused the earlier object probe filename. Moved the new evidence to `sources/cl17-object-model.txt` and recovered the earlier file from HEAD.

### What I learned

A shared slot has independent identity from its contents. The CLOS codec numbers host cells within the owning table, independently of the Lisp arena. Immutable layouts can share a mutable cell.

### What was tricky to build

The object's attached collector callback closes over the kernel method record in the destination. Restoring that record in place preserves the traced edges. Other saved methods receive a fresh callback.

### What warrants a second pair of eyes

Review the fixed order of the version and class tables and the separate treatment of detached methods. Compare the argument list passed to a named binder with the extra invocation argument used by a Lisp DEFMETHOD.

### What should be done in the future

Exercise both the reader state and full object protocols through a complete session round trip. Finish the overlapping full application test and record the aggregate outcome.

### Code review instructions

Read class-wire.ts before class-layouts.ts, then generic-wire.ts and generics.ts. Compare test/generics.test.ts with the earlier method lifetime assertions.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/69-image.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7a2a98a --no-supersede --suites cl/image,typecheck/apps/common-lisp,test/apps/common-lisp; npm run -s gate -- unlink 69-image.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/69-image.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7a2a98a --no-supersede --suites cl/image,typecheck/apps/common-lisp; npm run -s gate -- unlink 69-image.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/69-image.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7a2a98a --no-supersede --suites cl/image,typecheck/apps/common-lisp,cl/image-objects; npm run -s gate -- unlink 69-image.local.ts
```

## Step 5 — Reconnect an idle session, the reader and its execution resources

The saved counter now returns 43 in a fresh session with no call to its initializer. The image has an explicit host boundary and an explicit program entry. The transfer test uses the same bytes under a different execution backend.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Committed `14baaa0` for stream, readtable, formatter and printer restoration. Joined the platform and ASDF branches in `9bb495c` and `f20759a`, the common native build code in `2e2089e` and the hardened loader in `d141419`.
- Added `2c405d0` for session images and `4df7939` for host signature matching and the original-function guard. Joined the resource leases in `e059ae5` and the pathname correction in `b415126`.
- Split the heap mark phase out of compaction. World roots contribute to the saved strong graph. A separate host retain can keep an object alive during a save without moving its weak referent to the destination.
- Restored ASDF registrations at `3a2d393`. Integrated the optional Gray protocol at `6f20f29` and made both the bootstrap summary and the saved digest list aware of optional libraries.

### Why

Host pointers, compiled machine code and closures over old JavaScript objects cannot be moved to another process. The session must recover its Lisp identity graph and give its verified functions to the new runtime. A registry also needs to distinguish a trusted replacement for a kernel operation from the operation itself.

### What worked

- Gate `1242665f48d8d5bd` passed nine image checks per mode, including the unread chunk and the concatenation suffix. The first complete session test passed both executions even in the initial failed typecheck run. After the repair, `97c463d3b0305966` passed 16 and `558f39152232d02b` passed 18 per mode plus typechecking.
- Actual REQUIRE loaded a file once, then survived restoration with no file provider. An open file prevented export. After closing it the restored pathname remained available. A platform binding with fixed arity two was accepted for a saved two-to-two signature. One argument and two-or-more arguments were both rejected.
- Local Gate `d4a61e44d74327af` passed separate Node producer and consumer processes in all four backend combinations. The test verified the gzip transport and digest on 43,916 compressed bytes. The stress consumer collected 1,337 times. The ASDF export captured 16,149 image identities including immediate values, 1,043 programs and 4,500,322 total bytes. The later ASDF change also records cache history. `53d35f4aff57d2b0` passed typechecking, 19 checks per mode, and the ASDF image exercise after Gray integration.

### What didn't work

The outstanding aggregate run from Step 4 completed with 704 checks passing and the old captures test failing once in each mode. Its final unlink reported `gate: no .local link 69-image.local.ts in .gate.d/ (none)` because a focused request had removed that link after submission. The test had already been migrated and verified independently. `cl17-session.txt` reported a typecheck failure. `sources/42-check.log` records `error TS2341: Property 'world' is private and only accessible within class 'Machine'.` at the five accesses. Made the internal machine's existing owner readonly and accessible to its serializer. `git merge --no-ff c9d95e36 -m 'Integrate the full set of standard environment entry points'` reported `CONFLICT (content): Merge conflict in apps/common-lisp/src/world/machine.ts`. The next merge command for 64fe4da reported `error: Merging is not possible because you have unmerged files.` Preserved hostCode and the richer code inspection, committed and retried. The repeated merge reported `CONFLICT (content): Merge conflict in apps/common-lisp/src/index.ts`. Retained runtime exports and host types once each. `git merge --no-ff 223f68e -m 'Include the generic stream protocol and aggregate constant identity fix'` reported `CONFLICT (content): Merge conflict in apps/common-lisp/README.md`. Kept both new sections and separated their headings.

### What I learned

An image loader can restore the program pool without ever calling its entry. A later explicit start resolves the saved name against its current definition. Registering a host operation must not overwrite the original trusted identity checked by a native arithmetic region.

### What was tricky to build

Readtable wrappers have an independent serial for ordinary and dispatch operations. Their original handlers and their callable identities survive, but an arbitrary external function cannot be serialized. A closed file needs descriptive fields without a descriptor. A consumed concatenation prefix can already contain dead handles and must not be traversed.

### What warrants a second pair of eyes

Check the order of collection, live owner filtering and the single assignment of shared cells. Check that startup summaries use only automatically loaded modules and digest validation includes optional ones. Verify that an escaped host continuation is rejected before producing bytes.

### What should be done in the future

Run both architecture transfers with a matching final kernel, repeat the aggregate application test and measure cold, warm, edited and restored systems on uu.

### Code review instructions

Start with world/image.ts, then the saved component methods and Heap.imageLiveness. Reproduce with scripts/43-process.mjs and 44-live-system.mjs through ticket Gate config 70. Read the full negative verdict in sources/cl17-class.txt as well as the repaired checks.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/69-image.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7a2a98a --no-supersede --suites cl/image,typecheck/apps/common-lisp; npm run -s gate -- unlink 69-image.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/69-image.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7a2a98a --no-supersede --suites cl/image,typecheck/apps/common-lisp; npm run -s gate -- unlink 69-image.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/69-image.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7a2a98a --no-supersede --suites cl/image,typecheck/apps/common-lisp; npm run -s gate -- unlink 69-image.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/69-image.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7a2a98a --no-supersede --suites cl/image,typecheck/apps/common-lisp; npm run -s gate -- unlink 69-image.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/69-image.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7a2a98a --no-supersede --suites cl/image,typecheck/apps/common-lisp; npm run -s gate -- unlink 69-image.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/70-image-transfer.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7a2a98a --no-supersede --suites cl/image-process,cl/image-system,cl/image-stress,cl/image-emit; npm run -s gate -- unlink 70-image-transfer.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/70-image-transfer.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 7a2a98a --no-supersede --suites cl/image-emit,cl/image-process,cl/image-stress,cl/image,cl/image-objects,typecheck/apps/common-lisp; npm run -s gate -- unlink 70-image-transfer.local.ts
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7a2a98a --no-supersede --suites typecheck/apps/common-lisp,cl/image,cl/image-system;
```

## Step 6 — Rebind the program in a new process and separate compilation costs from the calls

The two producer hosts exercised fresh child processes, the VM, the native window and a forced-collection consumer. The independent cross-host consumption request is still running. Direct entry calls remove wrapper compilation from the per-call measurements.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Integrated Gray streams in `07081bb`, declared foreign signatures in `2ac8508`, typed availability in `07c9f82`, SQLite integration in `5ba799b` and ASDF client and cache work in `a3aa089`.
- Committed `50f6ea3` for `KernelSession.call`, its shared entry path, direct redefinition tests, re-framed invalid payloads and transport. `43-verify.py` checks the exact digest and architecture in each archived compressed record.
- Reproduced the octet issue, merged the array design as `b983782`, uploaded the addendum and verified its title with `remarquee cloud ls`. The library follows a text path for a vector incorrectly upgraded to T. The numeric store of 256 also succeeded on the old implementation.
- Prepared a controller for VM, eager native, selected native and SBCL. Each one owns a temporary filesystem and three independent processes. Added `46-protocol.lisp` to observe ASDF's own component methods. Probed `wait4` and `save-lisp-and-die` before relying on the fresh process boundary. Added a native application selection through the existing Backend.compile extension point.

### Why

A fresh process reveals references into the original arena and host-only caches. Calling a name checks redefinition. Calling a retained closure distinguishes a historical binding from a new one. Inspecting only process time would confuse a faster application with a faster bootstrap or a hidden cache miss.

### What worked

- Gate r8292 passed all nine requested items on tree `e0da29f750f8e622`, including both emitters and both stress consumers. The records decoded to 330,326 bytes on x64 and 330,332 bytes on arm64. The transport asserts each producer's SHA-256 without requiring equal bytes across platforms.
- Tree `85f7a44a09d4a1fe` passed type checking and all 21 image tests twice. A dynamic callee returned both live values across collection. The re-framed images failed at the intended library, entry, literal pool or closure validation.
- The pilot saved a 39,622,672 byte SBCL process core and reported 43 after resuming from 42. The selected policy passed the complete correctness controller at `bb866c4be4d719e2`. The initial SAMPLE call crossed into generated code four times.
- `npm run -s gate -- plan timing` selected one x64 timed item, independently of the suite link for the other transport work.

### What didn't work

- `git diff --cached --check` reported `log/01-implementation-diary.md:331: trailing whitespace.` Trimmed the reproduced command before `decd18c`.
- `git merge --no-ff e6dcf27 -m 'Route stream operations through the extensible protocol and include Flexi coverage'` reported `CONFLICT (content): Merge conflict in apps/common-lisp/src/world/streams.ts`. Preserved both the image ownership test and the capture guard. A following merge before resolution reported `error: Merging is not possible because you have unmerged files.` Retried `git merge --no-ff 2d63588c -m 'Integrate the declared C ABI and validate its signatures before resuming calls'`. The README conflicted. Kept the two independent sections on the stream protocol and C bindings.
- `rg -n 'timing\(|type.*Timing' tools/gate/src/config* |head -18` produced `no matches found: tools/gate/src/config*`. Used `tools/gate/docs/config-api.md`.
- The first worker request below at `8159b46912d4687f` returned `Error: expected an absolute provider root` on both CTK jobs, followed by `BrokenPipeError: [Errno 32] Broken pipe` during cleanup. Passed the temporary absolute path from the controller and allowed an already closed pipe at cleanup. The SBCL observation failed with `AssertionError: ({'commit': 'local', 'label': 'check', 'engine': 'sbcl', 'role': 'restore', 'rotation': 0, 'order': 0, 'version': '2.2.9.debian'}, 'repeat', [['L', 'package', '0'], ['L', 'ops', '0'], ['L', 'reader', '0']], ())`. Preserved product stamps until the restored worker exits. See `sources/46-initial-*.txt`.
- `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8292 cl/image-emit@x64 --tail 10` first reported `no fetch ctk-lisp-systems-a1425b5890d6d9794c234af99ecb242f493c6b6011bbcca4b97afa8d02be67bc (g.fetch)` after config 70 was unlinked. The measurement config now installs the pins itself if absent. `npm run -s gate -- plan test --base 7a2a98a --suites cl/system-sbcl` reached `error: unable to create temporary file: Read-only file system` during temporary indexing. Reran with Git directory write access. `npm run -s gate -- plan timing --label cl17-systems` reported `gate: unknown argument --label`. Removed the label from plan.
- Diagnostic `tail -3` on a brace expansion of multiple logs reported `tail: option used in invalid context -- 3`. Used `tail -n 3`. Trying to read a path variable still being set during a concurrent upload reported `cat: undefined: No such file or directory`. Checked the actual filename once the upload command returned.

### What I learned

Changing a product stamp is visible to the resumed ASDF plan. A repeat-load test that mutates the filesystem between image save and restore no longer tests unchanged inputs. Use a separate role for a deterministic strictly newer edit.

### What was tricky to build

The caller can pass a borrowed result packet directly to call. The machine roots its function designator and arguments before executing the operation, and the Session owns the returned packet until the next submission. The API forbids reentrant public submissions even from a synchronous callback.

### What warrants a second pair of eyes

Review which Core span selects native lowering, and compare action lists, program counts and native entries across all roles. Old transfer records remain useful evidence only for their matching kernel. Reissue both directions after changing the octet layout.

### What should be done in the future

Run a balanced rotation on uu, then combine the ASDF image with a real database callback. Retain the consumer evidence for each layout.

### Code review instructions

Read `world/session.ts` beside `machine.ts`, then the last two cases of `test/image.test.ts`. Review the pilot's negative results before interpreting any timing table.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/70-image-transfer.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 7a2a98a --no-supersede --suites cl/image-emit,cl/image-process,cl/image,cl/image-stress,typecheck/apps/common-lisp; npm run -s gate -- unlink 70-image-transfer.local.ts
set -e; for arch in x64 arm64; do ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8292 cl/image-emit@$arch --tail 10 | sed -n "s/^.*| IMAGE /IMAGE /p" > ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/43-$arch.txt; done; python3 ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/43-verify.py
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/70-image-transfer.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 7a2a98a --no-supersede --suites cl/image-receive,cl/image-system; npm run -s gate -- unlink 70-image-transfer.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/69-image.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7a2a98a --no-supersede --suites cl/image,typecheck/apps/common-lisp; npm run -s gate -- unlink 69-image.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/71-system-bench.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7a2a98a --no-supersede --suites cl/system-worker; npm run -s gate -- unlink 71-system-bench.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/71-system-bench.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7a2a98a --no-supersede --suites cl/system-vm,cl/system-native,cl/system-sbcl,typecheck/apps/common-lisp; npm run -s gate -- unlink 71-system-bench.local.ts
npm run -s gate -- plan timing --label cl17-systems; CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7a2a98a --no-supersede --suites cl/system-selected
remarquee upload bundle /tmp/ctk-cl-017-system/ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/design-doc/02-specialized-octet-vectors-for-bivalent-gray-stream-i-o.md --name "CTK-CL-017 Octet arrays and the Gray stream protocol" --remote-dir "/ai/2026/12/15/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
```

## Step 7 — Release compiler metadata and exercise a restored database application

A second native build of the CL-PPCRE test system exhausted V8 on both hosts. A minimized program showed that keeping the result of linking one native window retained the original and cloned Mid objects. A separate lifetime for the returned methods removed both references without changing the calling convention.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Merged the specialized arrays and artifact versions in `fd1299c`. `2f4aec6`, `b00d505` and `6b1bc4c` integrate the ABI checks, runtime revision in ASDF cache evidence and descriptor validation. Integrated the 171 environment checks in `160beac` and the remaining service design in `dfa00b6`. Verified the third design in the reMarkable catalog.
- Added `scripts/49-window.mjs`. Its control passed with a dead weak reference after a task boundary and explicit V8 collection. The previous implementation retained both IRs even after close. Commit `1116b1c` puts the wrapper factory in packages/run and keeps only the original receiver and byte count. Added a two-handle test with detached methods. The subsequent signal returned 42 even after both IRs were collected. Launched the exact second-build exercise through `49-reload.mjs` without raising any heap limit.
- `16b9b75` contains the system controller and its probes. All three original policies passed a second correctness job on tree `953e7db26577ec9b`. Submitted the four-policy balanced comparison as r8362. The script controls clocks only within the reserved timing request.
- Restored the ASDF client with fresh SQLite registrations and no access to the bootstrap. Forced collection at row delivery. Rebuilt three dependent components after changing the macro with the same source timestamp.
- Read all five system-construction test files, module helpers and sandbox inputs from the verified registry archive. Reused the original CL-011 and CL-015 infrastructure. Executed the complete set of system construction registrations in both modes and both backends on x64. Added a union ledger based on the original CL-015 input manifests. `runpy.run_path` returned eight prior input paths and a 21,829-row inventory without invoking its main block.

### Why

The linker and compiler have different owners and lifetimes. Using a larger heap would leave every installed function retaining the same graph. Separately, a database client surviving restoration requires a real program, fresh foreign authorities and a continued ASDF world. Individual interfaces could all work in isolation and still break this combination.

### What worked

- `sources/49-control.txt`, `49-before.txt` and `49-after.txt` are separate Gate runs. The runtime package returned 25 passes per mode on `8175423d75d9b4a6`.
- Both directions of the initial image transfer and both live SAMPLE exports passed in r8327. The specialized array process tests subsequently passed on x64. The saved SQLite report occupied 4,531,813 bytes. On tree `1777d51f13861341` the native application produced 50 window calls on its first restored report and 172 across the full test, including the recompile. See `sources/48-results.txt`.
- The original 77 system-construction RT comparisons matched across the four runs on `451e68fa155abe87`. In each native mode there were 2,381 invocations. Reference execution established 74 matches. Two registry names are omitted by the original driver. One test issues a style warning. SBCL's observed result lacked the expected warnings flag. The comparison now names this discrepancy exactly. The original and generated environment cases increase the distinct union to 15,231 after removing 57 repeated names. Two APROPOS arity differences are also preserved.

### What didn't work

- In the ASDF ticket worker's original native workload `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 54feebc --no-supersede --suites cl/asdf-ppcre-upstream,cl/asdf-native-ppcre-upstream,cl/asdf-native-alexandria` (r8285), the log ended with `FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory`. See `sources/28-native-full.txt` and the ASDF diary for the complete multi-suite command.
- `rg 'nativeWindow|compile|const ' packages/run/src/window.ts` returned `No such file or directory (os error 2)`. The implementation is in `packages/run/src/native/window-image.ts`. `rg ... ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/gate/*replay*.ts` and `ls ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/*systems*` found no shell glob matches. Used the actual historical `87-review.ts` and the timing client log respectively. A diagnostic `tail -5` with multiple operands again required `tail -n 5`.
- The first reference run reported `SBCL mismatch COMPILE-FILE.2`. It is not a CTK regression. The exact received packet is in `sources/50-results.txt`. A style warning affects the warnings result and by itself leaves the failure result false. Reviewed against the linked COMPILE-FILE standard entry.

### What I learned

Even a trivial wrapper can retain the whole environment of the initiating function. A detached publisher also helps readers see what a native handle owns. Importantly, the published methods still need the correct N-API receiver.

### What was tricky to build

The ASDF runtime installs its method and reference tracking in the Lisp world, but its filesystem permission belongs to a fresh host. Attaching services before restoring symbols keeps their identities. The saved database closure creates a new connection per call. Each callback sees exactly one handle, two active calls and one retained callback.

### What warrants a second pair of eyes

Inspect the ATTACH and resource restrictions in `foreign/sqlite.c`, the ASDF registry identity checks and the order in which the script calls `resume`. The weak reference test is a diagnostic for this Node engine, with exact result and receiver behavior as the portable requirements.

### What should be done in the future

Check the full native program, include file write dates and complete the environment census. Repeat the final version transports. Review the results of the timing and address failures in the application checkpoint.

### Code review instructions

Read the two sides of the native boundary in `window-image.ts` and `window.c`. Reproduce the ASDF and SQLite application using config 74. Review the original chapter registrations from config 75, and see `51-packets.tsv` for the current distinct names and their exact expected packets.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/72-retention.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7a2a98a --no-supersede --suites cl/gc-control; npm run -s gate -- unlink 72-retention.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/72-retention.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7a2a98a --no-supersede --suites cl/gc-window; npm run -s gate -- unlink 72-retention.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/72-retention.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7a2a98a --no-supersede --suites cl/gc-window,test/packages/run,typecheck/apps/common-lisp; npm run -s gate -- unlink 72-retention.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/71-system-bench.ts && PATH="/tmp/ctk-cl-017-system/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-017-system/ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources tools/bench/uu.sh cl17-systems; npm run -s gate -- unlink 71-system-bench.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/72-retention.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 7a2a98a --no-supersede --suites cl/gc-reload,cl/gc-window,test/packages/run; npm run -s gate -- unlink 72-retention.local.ts
test -f .gate.d/70-image-transfer.local.ts || npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/70-image-transfer.ts; CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7a2a98a --no-supersede --suites cl/image-process,cl/image-stress,cl/image
test -f .gate.d/70-image-transfer.local.ts || npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/70-image-transfer.ts; ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 7a2a98a --no-supersede --suites cl/image-emit,cl/image-process,cl/image-stress,cl/image,cl/image-objects,typecheck/apps/common-lisp
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/74-query.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7a2a98a --no-supersede --suites cl/restored-query; npm run -s gate -- unlink 74-query.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/75-construction.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7a2a98a --no-supersede --suites cl/ansi-construction; npm run -s gate -- unlink 75-construction.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/74-query.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/75-construction.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 7a2a98a --no-supersede --suites cl/restored-query,cl/ansi-construction; npm run -s gate -- unlink 75-construction.local.ts; npm run -s gate -- unlink 74-query.local.ts
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7a2a98a --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp,test/packages/run,typecheck/packages/run
remarquee upload bundle /tmp/ctk-cl-017-system/ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/design-doc/03-complete-the-environment-chapter-with-runtime-tracing-time-editor-and-directory-grants.md --name "CTK-CL-017 Tracing time and directory services" --remote-dir "/ai/2026/12/16/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
python3 ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/51-ledger.py
docmgr task check --ticket CTK-CL-017 --id 2ijj,pa6d
```

## Step 8 — Close the file and environment chapters and verify both loader lifetimes

The same close operation can be correct at the foreign boundary while a reachable JavaScript closure still holds unnecessary IR. I checked both questions and then repeated the real system build on both hosts. I also reconstructed the union of the original test identities instead of adding chapter totals.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Merged ASDF fixes through `9eac25e` and evidence through `591d5b4`, the platform work through `a006024`, and the file work through `8b6d2f8`. Reviewed the externally observable effect of invalidating an undeclared provider, the trace return-value roots and the partition of source rows for Flexi-Streams.
- At `732bd49` added all ten file date entries and checked the one SBCL discrepancy down to its observed packet. At `64d60ef` saved producer images and read the four resource logs from uu and bling.
- Updated the environment input to the complete 209-case record. Reconstructed the preceding 15,040 names from the original ticket ledgers. Wrote a phase reader for the pending timing job.

### Why

A second run in a different mode supplies compiler evidence for a name already counted. Neither a mode nor a second observation of FILE-WRITE-DATE.3 is another ANSI requirement.

### What worked

- `r8365` passed all 24 items, including package tests and the double compilation. Both machines loaded the 43 components again after the features changed. The following operation required zero recompilations. Forced collection left 1,709 programs on each machine.
- `r8418` passed the combined database and 77-case group. Local Gate tree `50a5bc2a11f4e4b0` matched the new 87 cases four times. Each native run made 3,272 entries. The identity ledger reports 15,270 observed and 6,559 without observations.
- `r8380` passed 11 items. Uncompressed image lengths were 331,000 and 331,003 bytes. Both transport hashes verified before submitting `r8512`.

### What didn't work

A file lookup under `apps/common-lisp/src/image.ts` returned `rg: apps/common-lisp/src/image.ts: IO error for operation on apps/common-lisp/src/image.ts: No such file or directory (os error 2)`. The implementation is in `src/world/image.ts`. The two-host receipt and comprehensive application runs still need their own verdicts.

### What I learned

On the two target machines 1,709 live pools correspond to different native byte counts. The current materialization set and target encoding affect that number. Compare heap, code and process counters separately.

### What was tricky to build

The suite's auxiliary definitions are ordered. The late file-date case depends on both the wildcard helper and LOOP. Leaving those dependencies implicit would let a valid test appear to be an implementation failure.

### What warrants a second pair of eyes

Inspect the archive-only and reference-error records in `sources/51-packets.tsv`. The count of observations is a history of evidence and carries no native platform claim.

### What should be done in the future

Verify image consumers and review first call, repeated load, and calibrated steady application samples on uu. Keep the controlled re-entry checks in the cumulative test request.

### Code review instructions

Start from `scripts/49-reload.mjs` and inspect `sources/49-reload-arm64.txt`. Read the new group in `scripts/50-construction.mjs` and rerun the ledger offline.

### Technical details

```sh
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 7a2a98a --no-supersede --suites cl/ansi-construction
set -e; for arch in arm64 x64; do for mode in reload window; do ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8365 cl/gc-$mode@$arch --tail 15 | sed -E 's/[[:blank:]]+$//' > ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/49-$mode-$arch.txt; done; done; rg 'RELOAD|privateIR' ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/49-*-*.txt |cut -c1-320
set -e; for arch in x64 arm64; do ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8380 cl/image-emit@$arch --tail 10 | sed -n "s/^.*| IMAGE /IMAGE /p" > ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/43-$arch.txt; done; python3 ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/43-verify.py
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/70-image-transfer.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/75-construction.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 7a2a98a --no-supersede --suites cl/image-receive,cl/image-system,cl/ansi-construction; npm run -s gate -- unlink 75-construction.local.ts; npm run -s gate -- unlink 70-image-transfer.local.ts
python3 ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/51-ledger.py
rg -n 'CTK|version|kernel|image' apps/common-lisp/src/image.ts | head -22
```

## Step 9 — Measure independent applications and repair the historical comparison paths

I integrated the ASDF, Flexi-Streams and foreign resource results. I submitted an unmodified checkpoint on the combined production source in a separate worktree. The historical replay exposed two obsolete observation paths, one affecting both processors.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Merged bounded borrowed stream loading and the Alexandria logs in `d6c9eca` and `2a67aad`, the restore and timing work in `ff7da3a`, `62a6bd3`, `81b11ec` and `5cdb178`, the disjoint Flexi-Streams audit in `3374317` and the CL-PPCRE source groups in `eb38cf6`.
- Audited the ASDF rotation with `scripts/47-summary.py`. Linked the results for short SQLite use and database transactions. Documented the file, cache, system, native module and image trust boundaries with source and test references.
- Started checkpoint r8535 and historical replay r8598. Fixed the octet-vector observation and direct C descriptor probe in `a566706` and submitted r8755 using the original replay script and expectations.

### Why

Cross-release tests must follow current runtime and build-layer data representations. Comparing printed text with a structural packet can report different syntax for exactly the same value.

### What worked

- r8362, tree `78b8100d6307ab90`, 920 rows across 48 fresh workers. The first cold answer under the native policy took a median 149.992 seconds versus 29.040 under the VM. ASDF and bootstrap consumed 147.430 and 27.423 seconds respectively. Selecting the application code for native compilation while keeping bootstrap in the VM produced a first answer in 28.904 seconds.
- r8512 passed the real image and live-system reopens in both directions and the 77-name construction comparison. Both processors completed the CL-PPCRE file groups, both engines and both checks settings in r8351. The separate source evidence accounts for 1,704 applicable cases per pass. r8593 passed the SQLite rotation. All 3,672 Flexi comparisons were present in the group audit.

### What didn't work

- The initial non-elevated `npm run -s gate -- plan checkpoint --base 7a2a98a` could not prepare temporary Git data. It reported `error: unable to create temporary file: Read-only file system`. I repeated it with the worktree's Git access. `tail -5 ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/cl17-{receive2,timing}.txt` reported `option used in invalid context -- 5`. I used `tail -n 5`.
- r8598 passed 152/155. Job j8619 reported `actual: [ 'MAKE-SEQUENCE.24' ]` against an empty difference list. The record was `["#(17,17,17,17,17)"]` versus `["#(17 17 17 17 17)"]`. The new octet-vector storage kind missed the shared encoder's logical vector branch. Jobs j8717 and j8718 failed with `TypeError: buildWindowLoader is not a function` in `12-descriptor.mjs:26`. I used the same `buildNodeAddon` inputs as `packages/run/src/native/window-image.ts` and left every positive and negative assertion intact.
- Initial lookups `packages/run/src/native/*addon*.ts`, `apps/common-lisp/src/linux*.ts`, `apps/common-lisp/src/foreign*.ts` and `apps/common-lisp/src/*/foreign*.ts` had no matches. The actual paths are `native/build.ts`, `src/node-files.ts`, `src/node-foreign.ts` and `src/foreign/`.

### What I learned

The calibrated SQLite runs showed roughly 8,237 generated region entries per transaction with 258 application callbacks. Measuring only the database or only calls to the compiled entry would leave an important cost unobserved.

### What was tricky to build

A native image owns a mapping, a temporary shared object and the compiler inputs on different lifetimes. A helper that builds a loader must pass the right C path and linker inputs without reintroducing the removed public helper. The direct descriptor test invokes the private guard because normal callers are checked earlier.

### What warrants a second pair of eyes

Check the archived source grouping and the correspondence between compiler policy and timed phases. Confirm that the historical comparison changes use the same oracle and do not suppress a mismatched result.

### What should be done in the future

Finish the combined regression runs, record the architecture-specific results and deliver the updated guide and project report.

### Code review instructions

Start with `sources/49-mismatch.txt` and `49-j8717.txt`, then inspect `a566706`. Read the action transcript in the ASDF reference and the counts in `sources/28-ppcre-counts.txt`. Use the actual C filenames in `src/node-foreign.ts` for the trust review.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/71-system-bench.ts && PATH="/tmp/ctk-cl-017-system/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-017-system/ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources tools/bench/uu.sh cl17-systems; npm run -s gate -- unlink 71-system-bench.local.ts
python3 ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/47-summary.py
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/70-image-transfer.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/75-construction.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 7a2a98a --no-supersede --suites cl/image-receive,cl/image-system,cl/ansi-construction; npm run -s gate -- unlink 75-construction.local.ts; npm run -s gate -- unlink 70-image-transfer.local.ts
git merge --ff-only 2a67aad
npm run -s gate -- plan checkpoint --base 7a2a98a
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base 7a2a98a --no-supersede --also test/packages/backend,typecheck/packages/backend,test/packages/mid,typecheck/packages/mid,test/packages/toolkit,typecheck/packages/toolkit
bash ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/scripts/48-replay.sh 7a2a98a
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8598 cl/ansi-sequences@x64 --tail 65
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8598 cl/window-descriptor@x64 --tail 65
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8598 cl/window-descriptor@arm64 --tail 65
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8598 cl/ansi-sequences@x64 --tail 3510 | grep -E "MAKE-SEQUENCE.2[45]|mismatch|encoding"
bash ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/scripts/48-replay.sh 7a2a98a
```

## Step 10 — Qualify the application and repeat the historical comparisons after the driver change

The shared checkpoint exercised both packages changed here. I also ran the complete set of preserved Lisp comparisons from the earlier tickets. I had to repeat the second operation because the first verdict mixed two versions of an executable comparison.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Integrated the Gray and portable stream receipts (`222a4ee` in `2946b25`) and both VM CL-PPCRE TEST-OP results (`f5a5990` in `f05afd9`).
- Preserved the checkpoint plan and all results from request `r8535`. Ran the final revision against the historical suite set, then compared reuse with the experiments under CTK-CL-RET7.
- Selected the same 155 demands under a distinct configuration using `gate/89-replay.ts`. The file exports the same definitions and is an historical record of how this was forced before the corrected client was in this branch.

### Why

The octet-vector oracle and descriptor checks were changed after an earlier submission. Most of the earlier successes could be valid, but a record from another driver cannot establish correctness for this revision.

### What worked

The [checkpoint](../sources/cl17-checkpoint.txt) executed all 2,719 items on `9f73e4355c5aaec5`. The Common Lisp suite ran 767 tests in each mode on each host. Run ran 25 in each. The [new comparison](../sources/cl17-historical3.txt) on `bea19cb8286af120`, request `r9302`, passed all 155 items in 19:45, with zero shared or reused items.

### What didn't work

The first [historical verdict](../sources/cl17-historical2.txt) reported `PASS  test ctk-cl/017-system (r8755) on tree a868830dfd2159fe after 38:58: 155 items, 3 run, 0 shared, 152 already proven`. The RET7 lineage audit found 23 declared-input mismatches in those 152. I excluded that result from the release evidence. There was no execution error.

### What I learned

A shared Git repository can have multiple clients with different algorithms. The corrected client in `e9d46aa` fingerprints explicitly declared ticket inputs. This replay used a distinct configuration and all-new jobs independently of that fix.

### What was tricky to build

The final replay had to keep the same planned families and select them explicitly using the plan printed by the first run. A weaker selection could easily have concealed the issue.

### What warrants a second pair of eyes

Compare the selected family list and the number of executed items in the two manifests. Inspect the archived changes to `04-differential.mjs` and its direct readers in RET7.

### What should be done in the future

Finish the separate native x64 run of the upstream regular-expression tests and include the exact work and artifact format boundaries in the release notes.

### Code review instructions

Read `sources/cl17-checkplan.txt`, the two PASS summaries and `gate/89-replay.ts`. The normal way to request these jobs in a checkout with the corrected client remains the RET5 replay script.

### Technical details

```sh
npm run -s gate -- plan checkpoint --base 7a2a98a
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base 7a2a98a --no-supersede --also test/packages/backend,typecheck/packages/backend,test/packages/mid,typecheck/packages/mid,test/packages/toolkit,typecheck/packages/toolkit
bash ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/scripts/48-replay.sh 7a2a98a
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/89-replay.ts && suites=$(awk '$1 == "required" && $2 ~ /^cl\// { print $2 }' ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/cl17-historical2.txt | sort -u | paste -sd, -) && test -n "$suites" && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 7a2a98a --no-supersede --suites "$suites" --also cl/flow-probe; npm run -s gate -- unlink 89-replay.local.ts
```

## Step 11 — Complete the direct test-operation matrix and publish the system study

At `835cf24` I integrated `c37bf7d` from the system port. The x64 native worker completed both check modes. The upstream application has an observation for each combination of backend, ISA and checks. The historical eager build plus full suite still has only the older failed run at this revision. I included that precise history in the combined review.

The [vault report](https://github.com/go-go-golems/go-go-parc/blob/main/Projects/2026/12/16/PROJECT%20REPORT%20-%20CTK-CL-017%20-%20Compiling%2C%20loading%20and%20restoring%20Common%20Lisp%20systems.md) is at `dd24b0b34db54f07470373f4d1a85588f9a07912`. The remote main reference was identical after the push.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Checked the compressed native verdict, both ASDF events, compiler and load histories and the native invocation deltas in the [count sheet](../sources/25-test-op-counts.txt).
- Marked the pre-implementation observations as a baseline. Replaced the original implementation checklist with a review of artifacts, evidence, limits and reproduction.
- Uploaded and confirmed the final guide together with the ASDF implementation chapter. Wrote an independent project report with the invalidation counterexample, ownership, memory and timing studies.

### Why

Installing the same sources and then running the full test has a higher live-set requirement than directly executing TEST-OP. One successful run should not silently replace the other.

### What worked

r8359 finished after 312:20. Each x64 mode reported 43 compilations and 43 loads. Both completed the Perl, character and simple groups and the two ASDF test events. Reached code had already passed r8535, and r9302 supplied the fresh historical evidence. The upload is `CTK-CL-017 Loading systems, ASDF, images and native applications - completed study`.

### What didn't work

A report lookup with `rg -n -E 'callback|\\*|pass' apps/common-lisp/src/foreign/sqlite.lisp` reported `rg: error parsing flag -E: grep config error: unknown encoding: callback|\*|pass`. I read the file directly. `rg -n 'r[0-9]{4}' ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/cl17-foreign.txt` reported `No such file or directory (os error 2)`. The actual archived files are `39i-method.md`, `39i-results.md`, `cl17-foreign.jsonl` and its state file. The published report cites them.

### What I learned

A complete operation has a higher evidentiary value than matching a progress count. The upstream run must also finish the optimized predicate group and return from both ASDF operations.

### What was tricky to build

A replay of the same control can expose hidden memory costs. It needs to run at the same ordinary host limit without asking for a host collection in between.

### What warrants a second pair of eyes

Verify that only the integrated CL-023 measurement is used for the post-fix eager history. Check the distinction between bytecode and native invocation counts and actual input cases.

### What should be done in the future

Follow the CL-018 release matrix separately from the combined compiler and runtime in CL-023.

### Code review instructions

Start with the assessment at the end of the design document and section 7 of the ASDF chapter. The two compressed native logs can be re-read by the count script in scripts/25-test-op-evidence.sh.

### Technical details

```sh
git merge --no-ff c37bf7d -m 'cl: integrate all eight completed upstream system operations including native x64'
remarquee upload bundle /tmp/ctk-cl-017-system/ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/design-doc/01-loading-versioned-compiled-files-and-complete-lisp-systems.md /tmp/ctk-cl-017-system/ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/reference/01-how-ctk-runs-asdf-and-validates-a-lisp-build.md --name "CTK-CL-017 Loading systems, ASDF, images and native applications - completed study" --remote-dir "/ai/2026/12/16/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
remarquee cloud ls /ai/2026/12/16/Compiler-Toolkit/Common-Lisp | grep 017
test ! -e '../go-go-parc/Projects/2026/12/16/PROJECT REPORT - CTK-CL-017 - Compiling, loading and restoring Common Lisp systems.md' && test -z "$(git -C ../go-go-parc log --oneline origin/main..HEAD)" && mkdir -p '../go-go-parc/Projects/2026/12/16' && mv ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/article.md '../go-go-parc/Projects/2026/12/16/PROJECT REPORT - CTK-CL-017 - Compiling, loading and restoring Common Lisp systems.md' && git -C ../go-go-parc add -- 'Projects/2026/12/16/PROJECT REPORT - CTK-CL-017 - Compiling, loading and restoring Common Lisp systems.md' && git -C ../go-go-parc diff --cached --check -- 'Projects/2026/12/16/PROJECT REPORT - CTK-CL-017 - Compiling, loading and restoring Common Lisp systems.md' && git -C ../go-go-parc commit -m 'Document how Common Lisp compiles, installs and resumes real systems' -- 'Projects/2026/12/16/PROJECT REPORT - CTK-CL-017 - Compiling, loading and restoring Common Lisp systems.md' && git -C ../go-go-parc push origin main && git -C ../go-go-parc rev-parse HEAD && git -C ../go-go-parc ls-remote origin refs/heads/main
docmgr task check --ticket CTK-CL-017 --id 78oo && docmgr doc relate --ticket CTK-CL-017 --file-note "apps/common-lisp/src/world/unit-wire.ts:Compiled file graph and work limits" --file-note "apps/common-lisp/src/world/image.ts:Install an exported world and reattach its services" --file-note "apps/common-lisp/src/system-facts.ts:Observe transitive inputs and installed products" --file-note "apps/common-lisp/src/systems.ts:Load ASDF and perform system actions" --file-note "apps/common-lisp/src/node-foreign.ts:Receive a synchronous foreign module" --file-note "packages/run/src/native/window-image.ts:Detach the executable from compiler temporaries" --file-note "ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/25-test-op-counts.txt:Original load plus test history and completed direct operation" && docmgr ticket close --ticket CTK-CL-017 --changelog-entry "All eight direct CL-PPCRE operations passed, including native x64 in r8359. Fresh checkpoint r8535 and inherited r9302 passed. Documented the original eager memory failure and scheduled that history separately in CL-023. Verified the final guide and ASDF chapter on reMarkable and the vault report at dd24b0b." && docmgr doctor --ticket CTK-CL-017 --stale-after 30
```
