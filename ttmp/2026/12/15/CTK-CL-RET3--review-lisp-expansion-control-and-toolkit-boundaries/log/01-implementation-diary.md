---
Title: Implementation diary
Ticket: CTK-CL-RET3
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Review live expansion, lexical analysis, dynamic unwind and source provenance. Measure retention in an interactive session and remove unwarranted duplication at the toolkit boundary."
LastUpdated: 2026-12-15T10:03:56.161540224-05:00
WhatFor: "Review live expansion, lexical analysis, dynamic unwind and source provenance. Measure retention in an interactive session and remove unwarranted duplication at the toolkit boundary."
WhenToUse: "Read before planning or changing this subsystem."
---

# Implementation diary

## Step 1 — Establish the ownership experiment after the recovery implementation

The preceding ticket introduced real handler and restart scopes and a host debugger. Measurements on the final local revision showed stable Lisp object counts after repeated execution. The design now asks whether compiling new forms has the same property and whether a cached graph has correct roots while stages are evaluated separately.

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

- Traced the application from Reader.read through expansion, resolution, bytecode, a linked literal pool and the copied file graph.
- Compared the proposed measurement to the actual CL-013 and RET1 probes. Located the independent Scheme expansion scopes in `apps/scheme/src/expand.ts`.
- Revised the proposed checks to include generated names between dependent graph stages and the case where an imported symbol loses its home package. Read the toolkit's existing passive inspection and invocation counters.
- Created the intern guide and `sources/guide-review.txt`, related seven sources, ran `docmgr doctor --ticket CTK-CL-RET3 --stale-after 30` and published the guide before modifying compiler code for this ticket.

### Why

A symbol printed at a debugger stop or returned by a macro must survive even when it has no direct binding in a package. The collector cannot infer those owners from host references to bigint values.

### What worked

The preceding measured service was committed in `764d206` and `3166060`. A clean doctor report and the remote directory listing confirm that the design is available. The upload returned `OK: uploaded CTK-CL-RET3 Reviewing compiler and runtime after recovery.pdf -> /ai/2026/12/15/Compiler-Toolkit/Common-Lisp`.

### What didn't work

The first file lookup assumed `packages/toolkit/src/graph.ts`. `rg -n 'get\(|describe\(|revision|class Graph' packages/toolkit/src/graph.ts` reported `rg: packages/toolkit/src/graph.ts: IO error for operation on packages/toolkit/src/graph.ts: No such file or directory (os error 2)`. Searching for the StageGraph declaration located `packages/toolkit/src/stages.ts`.

### What I learned

The current graph already knows when a computation ran and when a producer invalidated a dependent. A compiler macro can also return its input unchanged. The current observer records accepted expansions. Use separate observations for those two questions.

### What was tricky to build

A package can own a symbol with a different or absent home. A code pool can own words stored only in debugging metadata. Those cases cannot be tested by running a closed numeric program once.

### What warrants a second pair of eyes

Review the scope assumptions in the design. In particular, check whether a separately consumed graph remains usable while its source occurrence is live.

### What should be done in the future

Measure first. A new heap extension earns its place only if the direct alternatives do not cover real escaping references.

### Code review instructions

Read the guide's ownership table, the live symbol and cell maps in `world.ts`, `Heap.compact` and the local variables captured by the Scheme expander. Follow the `exercise` comparison in the preceding ticket's `scripts/02-probe.mjs`.

### Technical details

```sh
remarquee upload bundle ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/design-doc/01-reviewing-the-compiler-and-runtime-after-recovery-became-programmable.md --name "CTK-CL-RET3 Reviewing compiler and runtime after recovery" --remote-dir "/ai/2026/12/15/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
```

The final CL-013 ledger establishes 311 Common Lisp and 56 Workbench tests per mode on x64 as well as 1,666 reviewed test identities. All future comparisons must report the two original cohorts separately.

## Step 2 — Measure fresh compilations and isolated cycles

The design in `b33701b` predicted that code and symbol counters could disagree. I added a world description and measured named source programs in the normal and collection-before-allocation modes. The initial ledger reproduced both a metadata leak and an arena leak.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Added `World.describe()` to report the number of package and symbol records and count records without a home package. The count measures actual map entries, independently of the global ID counter.
- Implemented `scripts/01-owners.mjs` and `gate/88-owners.ts`. Each workload runs in a new world and repeats the same series after initialization. The ten different argument values cover the same number of inputs as the ten behavioral families in this experiment.
- Preserved the raw `SERIES`, `RETAINED` and `GRAPH` observations from job `75cea8-j2` in `sources/before.txt`.

### Why

Direct execution, a declining compiler macro, compilation generating new names and temporary cyclic data have different lifetimes. A combined result would hide which path kept an owner alive.

### What worked

`npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/gate/88-owners.ts && npm run -s gate -- test --here --base f42eef7 --no-supersede --suites cl/owners; npm run -s gate -- unlink 88-owners.local.ts` passed the behavior comparisons on `0369fcc003943410`. Both heap policies produced the same increments in both measured rounds. Retained syntax kept its shared symbols. The reader stayed open during graph inspection.

### What didn't work

The retention experiment failed the intended bounded-growth criterion. `restart` added 40 symbol records per round, `handler` added 30, and `load` added 20. `cycle` added ten records and ten heap objects per round. `property` added 40 records and 30 objects. The baseline reports rather than asserting zero growth, so Gate's exit result alone is insufficient evidence of a fix.

### What I learned

An ordinary call and a declining compiler macro showed zero growth. Even otherwise successful submissions retain the host record for each generated lexical temporary. A symbol whose cell refers to a list containing that same symbol is also a root under the old policy.

### What was tricky to build

Graph lifetime cannot be tested simply by dropping the reader. That would violate its public contract. The script keeps the reader open, forces collection, checks the generated binding names and repeats after explicit invalidation.

### What warrants a second pair of eyes

Check that a graph can still expose a name after collection and that a name reachable through a package edge survives removing its original home entry. Confirm the condition class table and the dynamic stack root every non-package name they own.

### What should be done in the future

Introduce conditional metadata reachability. Keep both the original input population and the negative findings. Turn the two stable rounds into exact assertions only once the representation supports them.

### Code review instructions

Inspect `World.describe`, `sources/before.txt` and `scripts/01-owners.mjs`. The first and second deltas are measured after resetting the session's borrowed result to a scalar and collecting.

### Technical details

The one code path is tested in two heap policies. Every workload retained three code pools for its setup definitions. `property` additionally accumulated 90 words per round. The output numbers exclude storage used by JavaScript strings and collection infrastructure.

## Step 3 — Trace the graph across the host and the arena

Commit `ef1c9da` preserved the old behavior. I then treated package entries as roots, symbol fields as conditional edges and a loaded program as metadata on the literal pool shared by its closures. A single mark traversal now follows paths crossing either boundary.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Added `Heap.attach` and integrated its outgoing edges into the existing work list. Weak slots are decided after marking. Metadata retirement runs after the weak slots are processed. Neither callback may allocate a Lisp object.
- Rooted dynamic binding names, the type relation, condition definition identities, generated syntax and names in live bytecode. Kept module destruction in the machine's existing prune path.
- Added permanent tests for a weak reference to a cycle, an identity imported into two packages, the SETF pair, delayed stage reads and a closure whose instructions refer to a private global. Added exact steady-state assertions to `01-owners.mjs`.

### Why

Clearing uninterned entries at a submission boundary would invalidate retained expanded forms, debugger labels and saved code. Conditional tracing handles all three, including cycles.

### What worked

`npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/gate/88-owners.ts && npm run -s gate -- test --here --base f42eef7 --no-supersede --suites cl/owners,test/apps/common-lisp,typecheck/apps/common-lisp; npm run -s gate -- unlink 88-owners.local.ts` passed on tree `53253c1762965d36` with 312 tests per mode, typechecking and the ownership script. All ten series in `sources/all-names.txt` had zero symbol, program, primitive and arena growth on both measured rounds under both policies.

### What didn't work

- `npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/gate/88-owners.ts && npm run -s gate -- test --here --base f42eef7 --no-supersede --suites cl/owners; npm run -s gate -- unlink 88-owners.local.ts` failed at `World.symbol` with `Error: unknown symbol 50333` on tree `b3a44eaf0a85096f`. See `sources/graph-failure.txt`. The reader still owned the source, but the generated NEW binding had been retired after resolution. Attached generated names and generated heap values to the input occurrence's existing lifetime and kept the scope for synchronous work.
- `npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/gate/88-owners.ts && npm run -s gate -- test --here --base f42eef7 --no-supersede --suites cl/owners,test/apps/common-lisp,typecheck/apps/common-lisp; npm run -s gate -- unlink 88-owners.local.ts` on tree `2f2658a9c6ec08ad` failed the new setter test in both modes with `name conflict in COMMON-LISP-USER for READ`. The package inherited the standard entry. I changed the test's private name to READ-SCORE and removed a redundant quotation from the saved-closure test so its only live use was in instructions.

### What I learned

The first correct traversal pays for fields of every package name on every collection, even unused ones. The new instrumented heap counts metadata callbacks independently of wall clock time.

### What was tricky to build

The same symbol can be a package entry, an instruction operand, a dynamic binding and the target of a weak reference. The original home package alone cannot describe who owns it.

### What warrants a second pair of eyes

Check that the reader releases a stage's lease when advancing to the next top-level form. Compare `Machine.names` with the full bytecode instruction union.

### What should be done in the future

Measure indexing only bound package definitions. Repeat all ten series and preserve external references before choosing the final representation.

### Code review instructions

Start in `test/ownership.test.ts`. Read `heap.ts` at `compact`, `world.ts` at `references`, `reader.ts` at `occurrence` and `machine.ts` at `run`.

### Technical details

In the stressed direct round, 55 collections called metadata providers 60,403 times. In the stressed restart round, 1,295 collections made 1,431,418 calls. An edge-provider count does not measure total runtime or resident host memory.

The corrected run used `npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/gate/88-owners.ts && npm run -s gate -- test --here --base f42eef7 --no-supersede --suites cl/owners,test/apps/common-lisp,typecheck/apps/common-lisp; npm run -s gate -- unlink 88-owners.local.ts` on `8a6fdd5e7380a722`. I normalized the text file while the process was writing it and lost the final verdict line. The saved batch output from `51f2a4-j2` shows all five new tests passing in each mode. Use the separate final runs for qualification.

## Step 4 — Index bound definitions and repeat the same experiment

The complete-graph version at `172573b` gives a simple reference for a new representation. The permanent export list dominates the number of symbol callbacks even on a short call. I compared two versions with identical instruments in isolated checkouts before selecting the bound-cell index.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Added a detachable metadata registration. A symbol counts its present package entries. Its first entry disconnects conditional tracing and publishes its bound cells. The last removal reverses this. NIL and T have one additional permanent owner.
- Reused cells for both directions of the SETF relation. Changing visibility leaves the binding version untouched. A world-owned index pairs the definition roots with the heap and current symbol records.
- Recorded `sources/bound.txt`. I expanded the observer in `scripts/01-owners.mjs` to count fields, replayed the previous commit in a detached worktree and removed that worktree after comparing the copied script. `scripts/03-scan-counts.py` joins the two resulting tables. The offline npm install probe added 40 packages in the detached checkout.
- Reviewed the cross-client result at `8e927df` and `15fbd12`. The existing hook reports attempts, the observer reports rewrites, and passive graph descriptions do not execute producers.

### Why

Count root fields too. Moving a callback's output into a direct root provider could reduce callback dispatch with no reduction in fields examined.

### What worked

- `npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/gate/88-owners.ts && npm run -s gate -- test --here --base f42eef7 --no-supersede --suites cl/owners,test/apps/common-lisp,typecheck/apps/common-lisp; npm run -s gate -- unlink 88-owners.local.ts` passed on `037121b0a55fab79` with 317 tests per mode, typechecking and ownership checks.
- `cd /tmp/ctk-cl-ret3-172573b && npm install --offline --ignore-scripts --no-audit --no-fund && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/gate/88-owners.ts && npm run -s gate -- test --here --base f42eef7 --no-supersede --suites cl/owners; npm run -s gate -- unlink 88-owners.local.ts` passed at `5419c6b90390eabb`. This detached checkout used the first collector and the final field-counting driver.
- The regression command below passed all eight suites on `40ebb645f3bd8655`. That includes the original 800 and 866 selections. `python3 ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/scripts/03-scan-counts.py` confirms equal allocation and collection counts and retained observations.

### What didn't work

`npm run -s gate -- checkpoint --base f42eef7 --no-supersede` failed with `gate: ssh to manuel@uu.local failed (exit 255): ssh: Could not resolve hostname uu.local: Name or service not known`. The local checkpoint can qualify x64 only. The ARM repeat remains on the roadmap.

### What I learned

In the first stressed restart round, there were 2,370,045 words yielded by root and metadata providers with all names, and 998,010 with the index. The number includes the explicit heap verification pass that also reads roots. The index reduced traversal demand without needing to specialize a list of standard names.

### What was tricky to build

Calling export repeatedly on an already present name must not add owners. Exporting an inherited identity into another package must add one owner. Both cases are represented in the same test.

### What warrants a second pair of eyes

Check the unpublished state of a newly created symbol, weak reference clearing and the exact ordering of `LispPackage.install` and `remove`. Verify the index handles a definition created after publication.

### What should be done in the future

Use direct word counts for implementation work. Collect timing measurements only through the timing service. Track dispatch cache lifetimes when CLOS introduces methods.

### Code review instructions

Read `sources/scans.csv` alongside the watcher methods in `scripts/01-owners.mjs`. Check the saved Gate verdicts and `sources/oracle-counts.txt` for independent observations.

### Technical details

The regression request was

```sh
npm run -s gate -- link ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/gate/74-inventory.ts && \
  npm run -s gate -- link ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/gate/79-vm-oracle.ts && \
  npm run -s gate -- link ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/gate/86-conditions.ts && \
  npm run -s gate -- link ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/gate/87-ansi-recovery.ts && \
  npm run -s gate -- link ttmp/2026/12/15/CTK-CL-012--common-lisp-macro-expansion-and-compilation-phases/gate/83-expansion.ts && \
  npm run -s gate -- link ttmp/2026/12/15/CTK-CL-012--common-lisp-macro-expansion-and-compilation-phases/gate/84-pattern.ts && \
  npm run -s gate -- link ttmp/2026/12/15/CTK-CL-012--common-lisp-macro-expansion-and-compilation-phases/gate/85-places.ts && \
  npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/gate/88-owners.ts && \
  npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/gate/89-stages.ts && \
  CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base f42eef7 --no-supersede --suites cl/vm-oracle,cl/ansi-recovery,cl/recovery,cl/expansion,cl/pattern-oracle,cl/places-oracle,cl/owners,cl/stages
npm run -s gate -- unlink 89-stages.local.ts
npm run -s gate -- unlink 88-owners.local.ts
npm run -s gate -- unlink 85-places.local.ts
npm run -s gate -- unlink 84-pattern.local.ts
npm run -s gate -- unlink 83-expansion.local.ts
npm run -s gate -- unlink 87-ansi-recovery.local.ts
npm run -s gate -- unlink 86-conditions.local.ts
npm run -s gate -- unlink 79-vm-oracle.local.ts
npm run -s gate -- unlink 74-inventory.local.ts
```

## Step 5 — Run both host architectures and time the two collector representations

The indexed implementation in `c5658f8` passed the full local checkpoint. The user's suggestion to inspect Tailscale then enabled a real two-host checkpoint and a scheduled timing comparison. The route and parent task are in `96defcd`.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Used `CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- checkpoint --here --base f42eef7 --no-supersede` and `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base 8345863 --no-supersede`. The second base covers the expanded compiler, recovery and collector work together.
- Adapted the existing CTK-LANG-001 timing recipe. Probed the installed Gate timing override by scheduling the index with `tools/bench/uu.sh`. Recreated the original all-symbol version in a detached checkout, copied only the identical timing driver and configuration and collected a second scheduled result there.
- Verified both state files and checksums. Ran `python3 ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/scripts/05-timing-report.py` and saved `sources/timing.csv`. Compared each copied script before removing the temporary worktree.
- Revised the guide with measured counts and timings and uploaded the two-host edition.

### Why

Word counts describe the collector's traversal. A timing request tests whether that difference is visible when executing complete programs. The bootstrap case is particularly important because it exercises registration costs as well as collection.

### What worked

Local tree f6283f6ad8348d28 passed all 72 items. Remote Gate r6952 passed all 126 on 7a7da5722113cc4c, with 319 Lisp tests per mode on each architecture, both type checks and Workbench's 56 tests per mode. The index ran as r6948. The first representation ran as r6950. Both used CPU 15. The two runs matched every checksum, collection count and live-name count.

### What didn't work

The deployed scheduler revision differs from the checkout's. Recorded the diagnostic without redeploying. The direct increment timing ranges overlap, so a reliable speedup for that case remains unproven.

### What I learned

The median startup batch decreased from 5,515.78 to 2,308.98 ms. Forced collection after each evaluation decreased from 496.43 to 172.09 ms. The restart batch decreased from 809.05 to 690.82 ms. These are observations of the complete x64 batches with two correct implementations.

### What was tricky to build

Bootstrap timings include describing each CL package. The collector is only one contributor. The driver uses the number of exported names as the batch size and retains the complete individual samples.

### What warrants a second pair of eyes

Audit that the detached worktree contains `172573b` with only the same instrumentation. Check `sources/cl-ret3-*.state.txt` to assess timing conditions and `scripts/05-timing-report.py` for the equivalence checks.

### What should be done in the future

Measure retained program pools with real systems in CL-017. Test the same ownership obligations for any host-backed data structure added in CL-014A through CL-015.

### Code review instructions

Review `test/ownership.test.ts`, `scripts/01-owners.mjs`, `scripts/04-measure.mjs` and the table at the end of the guide. The x64 SBCL comparisons are separate from the two-architecture app verdict.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/gate/91-collection-timing.ts && PATH="/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/sources tools/bench/uu.sh cl-ret3-c5658f8-index; npm run -s gate -- unlink 91-collection-timing.local.ts
git worktree add -q --detach /tmp/ctk-cl-ret3-172573b 172573b && cp ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/scripts/04-measure.* /tmp/ctk-cl-ret3-172573b/ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/scripts/ && cp ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/gate/91-collection-timing.ts /tmp/ctk-cl-ret3-172573b/ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/gate/ && git -C /tmp/ctk-cl-ret3-172573b status --short
cd /tmp/ctk-cl-ret3-172573b && npm install --offline --ignore-scripts --no-audit --no-fund && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/gate/91-collection-timing.ts && PATH="/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/sources tools/bench/uu.sh cl-ret3-172573b-all; npm run -s gate -- unlink 91-collection-timing.local.ts
remarquee upload bundle ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/design-doc/01-reviewing-the-compiler-and-runtime-after-recovery-became-programmable.md --name "CTK-CL-RET3 Compiler lifetimes - ARM64 and x64 results" --remote-dir "/ai/2026/12/15/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
```

The upload returned `OK: uploaded CTK-CL-RET3 Compiler lifetimes - ARM64 and x64 results.pdf`. A later relative link spelling reflects the docmgr note rename in the parent.

The measurement commit is `a034eef`. I reviewed and published the article `Projects/2026/12/15/PROJECT REPORT - CTK-CL-RET3 - Tracing symbol definitions and compiler metadata in a persistent Lisp heap.md` with the failed resolution case, both designs, field counts and timing intervals. A scoped vault commit and `git -C ../go-go-parc push origin main` advanced the remote from `4338367` to `e9f85a3`. Two unrelated untracked items in Research were left untouched.
