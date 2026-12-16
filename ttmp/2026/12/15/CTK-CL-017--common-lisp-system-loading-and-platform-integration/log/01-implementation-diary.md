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
