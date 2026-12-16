---
Title: Collector diary
Ticket: CTK-CL-RET4
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/51-graphs.ts
      Note: Gate registration
    - Path: repo://ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/scripts/10-cycles.scm
      Note: Bounded cycle workload
    - Path: repo://ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/scripts/10-graphs.mjs
      Note: Shared graph observations
    - Path: repo://ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/scripts/10-graphs.scm
      Note: Compiled graph construction and identity observation
    - Path: repo://ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/10-probe.txt
      Note: Known-cycle control
    - Path: repo://ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/10-results.txt
      Note: Archive field definitions, results and replay
ExternalSources: []
Summary: Measure shared graph observations across Common Lisp and Scheme collectors.
LastUpdated: 2026-12-15T20:08:35.188625287-05:00
WhatFor: Reproduce and review experiment A of CTK-CL-RET4.
WhenToUse: When reviewing graph identity and reclamation across Lisp collectors.
---

# Collector diary

## Step 1 — Locate the two observation boundaries

I started on branch `ctk-cl/ret4-graphs` from `84ba92f12a12c16b67eea4a04eead18f104a5d30`. This branch owns experiment A of the [RET4 design](../design-doc/01-reviewing-object-layouts-and-library-boundaries-across-compiler-clients.md). A correct result needs to distinguish which paths survived, whether they still alias and when collection happened.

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

**Assistant interpretation** Run the two collectors against a shared oracle and determine the useful boundary of reuse.

**Inferred user intent** Exercise the same behavior across compiler clients before factoring out representation-specific code.

### What I did

I checked `git status --short --branch`, `git rev-parse HEAD`, both existing heap tests, the two collectors, CL primitive registration, Scheme lowering and host imports. I read the toolkit README, manual, design and API checklist and Gate's user guide chapters 1 and 8 and feature test playbook. `docmgr doc add --help` confirmed the log document command before creating this diary.

### Why

One graph can have multiple paths to a vertex. A count of reachable vertices cannot detect mistaken aliases. A collection during construction can leave accidental local roots live. Both cases require a check at the precise boundary where only selected roots remain reachable.

### What worked

`node -v` reported v24.18.0, `npm -v` reported 11.16.0 and `tmux -V` reported 3.4. `npm install --offline --ignore-scripts` added 40 packages with no tracked changes. The existing `(ctk observe)` extension supports synchronous observations and the Scheme heap exports three counters.

### What didn't work

`ls -d node_modules*` reported `zsh:1: no matches found: node_modules*`. The offline install supplied the missing workspace links.

### What I learned

CL `Heap.alive` checks current membership without collecting. The Scheme heap exports cumulative collection and reclaimed-byte counts, while `__copied` is only the payload plus headers at the latest collection. The `main` function resets those counters. Scheme's `pollHeap` runs at each procedure entry with a nonempty heap under stress.

### What was tricky to build

The existing `app.instantiate()` uses the Mid interpreter. For a compiled fixture I will request the Scheme compiler's Wasm output and probe a small `%observe` import, mirroring the identity result from the standard host. The callback can read the module's counters without retaining pointers across moves. The existing application heap tests still cover its standard host.

### What warrants a second pair of eyes

The callback must not accidentally collect, publish another root, or preserve a stale address. The selected-root container must be the only route into the graph at the first collection after construction.

### What should be done in the future

Run the minimal cycle before compiling the full graph fixture. Test one missing edge independently of the exhaustive generator.

### Code review instructions

Start with `apps/scheme/src/heap.ts` at `pollHeap`, `forward` and `collect`. Compare `apps/common-lisp/src/world/heap.ts` at `roots`, `compact` and `alive`. The graph domain is defined in the last third of `apps/common-lisp/test/heap.test.ts`.

### Technical details

Three vertices have nine possible directed edges including self-loops. The eight possible root sets yield 4,096 cases. Two expansions of the three-bit root mask find every vertex because any shortest simple path has at most two edges.

## Step 2 — Verify an observation inside a suspended caller

Both paths preserved the two-vertex cycle and kept distinct indices distinct. A single entry to `suspend` increased `__collections` from 27 to 28 on both Wasm programs. CL retained two vectors occupying eight words above its initialized world, rejected the disconnected self-loop and returned to the original count once I released the root.

### Prompt Context

**User prompt** See step 1.

**Assistant interpretation** Check a known cycle and the profiling hook before scaling the study.

**Inferred user intent** Eliminate any dependence on an assumed compiler operation or unreliable collector counters.

### What I did

I linked `gate/51-graphs.ts` with `npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/51-graphs.ts`. I used the compiler's direct and checked stages and compiled each to a Wasm module, then installed a `%observe` import which echoes its argument and samples three exported counters. The CL test gets the actual EQ primitive from the registered procedures for a World.

### Why

An observed count after `main` would include collections during the vector constructors. The script checks the two markers occur in the intended order. The first marker follows the return of `build`, and the second precedes the first graph read.

### What worked

The elevated plan selected `cl/ret4-graphs` on x64 and arm64. In `ret4-graphs-probe` I ran the following command, the local Gate command for subsequent entries.

```sh
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 84ba92f --no-supersede --suites cl/ret4-graphs
```

The narrowed x64 Gate test passed on tree `2a648e49bc2e66e9`, local request `r1`, job `d7d41e-j2`. The [probe results](../sources/10-probe.txt) retain the application output.

### What didn't work

- `npm run -s gate -- plan test --base 84ba92f --suites cl/ret4-graphs` reported `gate: Command failed: git -C /tmp/ctk-cl-ret4-graphs add -A`, `error: unable to create temporary file: Read-only file system` and `fatal: updating files failed`. The linked worktree uses the parent repository's Git directory. The same plan succeeded with escalation.
- `tmux capture-pane -pt ret4-graphs-probe -S -100` returned `error connecting to /tmp/tmux-1000/default (Operation not permitted)`. Elevated capture succeeded.
- The Gate guide's jobs path did not contain this local run. `tools/gate/src/here.ts` uses `gated/local-jobs`. In checking the job code `rg -n 'running|logs|log' tools/gate/src/{here,executor}.ts` reported `rg: tools/gate/src/executor.ts: No such file or directory (os error 2)`. `rg -n 'output|max|bytes|tail' tools/gate/src/{log,hostd}.ts` reported `rg: tools/gate/src/log.ts: No such file or directory (os error 2)`. The other two matched files supplied the directory and remote log length limit.

### What I learned

The probe's copied count was 120 bytes, the sum of two 40-byte vertex vectors and the 40-byte root container. The cumulative reclaimed count was already 248 bytes and did not change across the interval. Dead construction temporaries can disappear before the helper. This makes the separate bounded reclamation experiment necessary.

### What was tricky to build

The import runs while `main` is active. A synchronous call to a Wasm counter export returned an ordinary number without running another Scheme procedure. Each marker is an immediate integer, so the host holds no Scheme pointers.

### What warrants a second pair of eyes

Counting a retained root container as a vertex would give a false discrepancy between CL and Scheme live storage. Keep its cost separate.

### What should be done in the future

Extend the probe in place with the full matrix. Verify a deliberately removed edge fails.

### Code review instructions

Check `scripts/10-graphs.mjs` at this checkpoint alongside the first two records in `sources/10-probe.txt`. Run the local Gate command with the ticket suite linked.

### Technical details

The selected graph has rows 4, 2 and 1 with root mask 1. Its reachable mask is 5. CL uses three fields plus one header per vertex. Scheme includes a payload length in each vector and a separate three-element selected-root vector.

## Step 3 — Compare every three-vertex graph and test the comparator

I replaced the known-cycle probe with a single parameterized Scheme program per lowering and a CL traversal over stable handles. All three clients agreed across all 4,096 cases. A planted mutation preserved the observed root, reachability and outgoing masks but merged two identities. The pairwise equality checks caught it on case 259.

### Prompt Context

**User prompt** See step 1.

**Assistant interpretation** Make aliasing, reclamation and collection timing independently verifiable.

**Inferred user intent** Find a real common contract without coupling the production heap implementations.

**Commit (probe)** `1b4daaf` — Probe cycle survival across both Scheme lowerings and the Common Lisp heap.

### What I did

I added `scripts/10-graphs.scm`, `scripts/10-cycles.scm` and a second suite for the two applications' existing heap tests. The driver first checks three hand-written examples. The first two differ by one edge on the only path from 0 to 2. It checks every CL result against a mask oracle, then each Scheme result against the corresponding CL result. Both lowerings use the same compiler stage graph. Each gets its own Wasm module and memory. The matrix suite runs with the toolkit's checks off and on.

For each graph I registered just the selected roots with CL, compacted the heap, compared the graph and every occupied or absent field, released the roots and checked that heap words and object count returned to the pre-graph baseline. Scheme returns just a vector of selected roots, polls inside the called procedure and reports scalar observations in the caller. A separate bounded workload allocates and discards cyclic pairs while retaining one original pair.

### Why

A shortest path needs at most two edges, so the oracle takes two mask expansions. Traversal instead visits vertices recursively, remembering the first arrival at each destination index. A successful alias count must equal the number of selected roots plus observed edges minus reached vertices. Compare every pair of reached indices as well. There are `(n² − n) / 2` such pairs. This catches two indices mapped to the same object even when both masks and alias counts are correct.

The two collectors already use their own precise representations of strong ranges. A shared description of offsets would not remove their different liveness, forwarding, weak scanning or root publication rules. I kept the common test oracle in the ticket. I reused the CL primitive registry for actual EQ calls and Scheme's existing `%observe` contract. No new production primitive or compatibility layer is needed.

### What worked

- The local command in step 2 passed on tree `4c509287671ab7f7` after correcting the zero-count calculation. The first full run measured 424, 464, 504 and 544 copied bytes in both Scheme programs according to the number of reached vertices. The final check calibrates these quantities from the empty graph and one selected vertex. It requires the same increase per vertex without fixing an absolute compiler footprint.
- On the final local matrix tree `3be35e4f08627fc6`, job `81b6ea-j2`, both toolkit check modes reported 9,216 reached vertices, 10,752 successful repeated references and 8,064 distinct pairs on each path. Every interval held exactly one collection. CL moved 4,096 words and reclaimed 12,288 words over those intervals. Each Scheme lowering reclaimed 122,880 bytes. The two collectors' units and storage layouts differ.
- The two existing application heap files passed 22 tests per check mode in `cl/ret4-heap-controls` on the planted-fault request. These include the limb resembling a heap handle, weak spellings and a suspended caller. The planted fault only affected the new Scheme program.

### What didn't work

The local command in step 2 on tree `85629618c48e15f0`, job `0e47b5-j2`, reported `AssertionError [ERR_ASSERTION]: Common Lisp case 0`, `+   0`, `-   -0`. JavaScript's `n * (n - 1) / 2` has a negative zero for the empty graph. I used `(n * n - n) / 2` so strict equality can stay in place.

I deliberately replaced `(select! b (quotient id 64) a b c)` with `(select! b (quotient id 64) a b a)` in the Scheme fixture, then ran this command in `ret4-graphs-fault`.

```sh
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 84ba92f --no-supersede --suites cl/ret4-graphs,cl/ret4-heap-controls
```

Tree `d520157f3f405dbd`, job `fda802-j2`, failed with `AssertionError [ERR_ASSERTION]: Scheme direct case 259`. The actual observation was `[259,3,7,0,4,0,0,2]`, expected `[259,3,7,0,4,0,0,3]`. Only the last column changed. I restored the correct destination and proved it in the final local matrix.

During inspection `rg -n 'emit|checks-on|checks-off|node-test' tools/gate/src/report*` reported `zsh:1: no matches found: tools/gate/src/report*`. `rg -n 'checks-on|node-test' tools/gate/{reporter.ts,src/job.ts}` reported `rg: tools/gate/src/job.ts: No such file or directory (os error 2)`. The relevant files are `tools/gate/reporter.ts` and `tools/gate/job.ts`. The preview `grep '^ROW ' "$log" | head -n 6` printed six lines before `grep: write error: Broken pipe`. The complete log had 12,292 lines beginning with ROW, including the CSV header.

### What I learned

The pressure control must have an actual initialized budget. A CL heap with only `maxWords` and no initial capacity grew to just two pairs and collected on each subsequent allocation. Setting both `initialWords` and `maxWords` to the active budget gave 204 automatic collections and 12,240 reclaimed words before explicit cleanup. Each Scheme lowering reported 1,025 collections, 98,304 reclaimed bytes and 328 bytes copied by the last collection.

### What was tricky to build

The Scheme program constructs the three vertices in a helper. Any liveness retained by that frame ends before the first marker. The second marker must be unique and precede the first result. The visited table is allocated after the second marker and therefore cannot retain dead vertices at the measured boundary. Only booleans and exact small integers cross the observation hook.

### What warrants a second pair of eyes

The Scheme pressure fixture has a fixed retained cost beyond the original pair. Total copied bytes at one collection do not estimate total collector work. Compare the active budget with measured copied bytes and use the cumulative reclaimed count only for its own interval.

### What should be done in the future

Verify the same tree on both Gate hosts and retain the per-case dataset with source identifiers.

### Code review instructions

Read `build`, `trial`, `scan` and `visit` in the Scheme fixture. Compare `expected`, `lisp`, `scheme` and `pressure` in the driver. Review the expected count from a root set, then trace case 259 to see why the disjointness checks matter. Run the two-suite command above after linking the ticket's Gate file.

### Technical details

The bounded case uses the existing Scheme pressure test's 512-byte active budget and its 4,096 trips. A pair has three eight-byte words in both clients. The discarded cycles require at least 98,304 bytes over the run, 192 times the active capacity. Even leaving the entire budget occupied at the end, the collector must reclaim at least 97,792 bytes. The CL control samples before explicit cleanup and confirms one pair survives, then zero after release. Scheme's counter is read after `main`. Its stress policy is disabled for pressure.

## Step 4 — Qualify both hosts and publish the case records

Gate request `r7501` passed all four selected items on the clean fixture commit. The x86-64 and AArch64 hosts each ran the new graph and bounded-pressure driver in both toolkit check modes and passed the two existing heap files with 22 tests per mode. The [results and replay instructions](../sources/10-results.txt) identify each input, storage unit and ownership boundary.

### Prompt Context

**User prompt** See step 1.

**Assistant interpretation** Deliver a reproducible, scoped validation result for integration with the other RET4 experiments.

**Inferred user intent** Reuse a verified common behavioral contract without requiring the two compilers to adopt one physical layout.

**Commit (code)** `7fe25c2cd98f0a23cb79f9c69b6c290307461e03` — Compare 4096 graph identities and bounded cycle reclamation on both Lisp collectors.

### What I did

I ran the following from the worktree in `ret4-graphs-remote`, using the roadmap's existing Gate transport. I collected the summaries from `ret4-graphs-summary` and unlinked the worktree-local suite after the verdict.

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 84ba92f --no-supersede --suites cl/ret4-graphs,cl/ret4-heap-controls
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r7501 cl/ret4-graphs --tail 16
npm run -s gate -- unlink
```

I saved [the job summaries](../sources/10-hosts.txt) from `j7502` and `j7503`, removing Gate formatting and unrelated lines. The [compressed CSV](../sources/10-graphs.csv.gz) comes from the matching local graph job. The remote log view is bounded, so the full local log supplies the per-case rows. The only change to the checkout by the end of the remote run was the new archive, as verified by `git diff --name-only 630743961bdb4c3f 7d574b6d7def0bfa`.

### Why

Each row records one claim for one fixture. A total alone would hide a swapped destination or a missing interval. Retaining a compressed copy keeps the evidence small and the results file explains how to regenerate it.

### What worked

Gate reported `PASS  test ctk-cl/ret4-graphs (r7501) on tree 630743961bdb4c3f after 1:18: 4 items, 4 run, 0 shared, 0 already proven`. This is a narrowed test verdict. The application code is unchanged from `84ba92f`. The server identified its Gate implementation as `b24aba9e4bbc` and the checkout's as `f00d4eacdefd`. The request used the submitted suite definitions, configuration `f4e8b4a30e30`.

The gzip 1.12 probe `printf 'abc\n' | gzip -n | gzip -dc` returned `abc`. Python's CSV reader decoded a one-column compressed test row as `{'value': '1'}`. `gzip -t ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/10-graphs.csv.gz` passed. A separate read of the exported CSV found 12,291 data rows with revision and passing outcome, each graph ID 0 through 4,095 exactly once per path and one pressure record per path. The two local mode summaries matched each host's observed counts.

### What didn't work

`sha256sum /home/manuel/.cache/ctk-gate/gated/local-jobs/81b6ea-j2/enforce/ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/scripts/10-*` reported `zsh:1: no matches found: /home/manuel/.cache/ctk-gate/gated/local-jobs/81b6ea-j2/enforce/ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/scripts/10-*`. Gate had removed the enforced copy. `git cat-file -t 3be35e4f08627fc6` returned `tree` and `git diff --stat 3be35e4f08627fc6 HEAD` showed only the diary, proving the local and committed driver inputs matched.

The first archive inspection command below checked column 7 for the outcome. After adding the revision the outcome is column 6, and column 7 is allocations. The mistaken check exited early with `gzip: stdout: Broken pipe`.

```sh
gzip -dc ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/10-graphs.csv.gz | awk -F, 'NR==1 {print $0; next} { if(NF!=24 || $7!="pass") exit 1; key=$2 FS $3 FS $4; count[key]++; if ($3=="graphs"&&($21-$20)!=1) exit 1 } END {for(key in count) print key, count[key]; if(NR!=12292) exit 1}'
```

I corrected it to column 6, retained all rows until end of file and checked the named columns with Python's `csv.DictReader` as well. All three views agreed.

### What I learned

The two Scheme routes and the CL heap all expose enough behavior to classify identity precisely. A stable handle adds direct evidence about an absent vertex. A relocating runtime can instead measure copied storage relative to the empty graph, then demonstrate bounded reclamation separately. No reference from one heap has to reach another.

### What was tricky to build

The checks-off and checks-on summaries are separate from the direct and checked Scheme lowerings. Each mode runs both lowerings. The CSV records the checks-off run once, and the host summaries retain both modes. The reported Gate turnaround includes scheduling and validation work. This is not a performance benchmark.

### What warrants a second pair of eyes

Review case 259 in the CSV and compare it with the deliberate mutation in step 3. For the cycle rows compare automatic reclamation and cleanup separately. CL live words are measured after explicit cleanup, while the cumulative reclamation figure stops before that cleanup.

### What should be done in the future

The coordinator owns the integrated checkpoint, campaign and final report. Native stack publication belongs to RET5. This branch contributes no production code and does not change the shared Gate configuration.

### Code review instructions

Begin at [the results](../sources/10-results.txt), then read `10-graphs.mjs` in tandem with `10-graphs.scm`. Use `gzip -dc` to inspect the retained CSV.

### Technical details

The archived case IDs encode four octal digits in ascending significance, starting with root mask, then rows 0, 1 and 2. Zero, one, two and three reached vertices occurred 512, 384, 768 and 2,432 times respectively per path. The distinct-pair counts sum to 8,064. Each CL vector contributes 32 arena bytes. Each Scheme vector contributes 40 bytes to the last copy.
