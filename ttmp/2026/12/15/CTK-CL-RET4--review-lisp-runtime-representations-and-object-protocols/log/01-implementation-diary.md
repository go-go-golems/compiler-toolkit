---
Title: Implementation diary
Ticket: CTK-CL-RET4
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Reconcile the data, class and condition protocols and audit reusable storage and dispatch components against other toolkit clients."
LastUpdated: 2026-12-15T10:05:12.89230397-05:00
WhatFor: "Reconcile the data, class and condition protocols and audit reusable storage and dispatch components against other toolkit clients."
WhenToUse: "Read before planning or changing this subsystem."
---

# Implementation diary

## Step 1 — Replace planning estimates with the completed object protocol

I reviewed `235f3ad` and updated the [design and implementation guide](../design-doc/01-reviewing-object-layouts-and-library-boundaries-across-compiler-clients.md) before starting any implementation. The preliminary research remains in the earlier planning diary.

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

**Assistant interpretation** Review the actual runtime after CL-015. Use two applications to test what can be shared.

**Inferred user intent** Reduce the amount of representation-specific code without weakening semantics or introducing a general framework without users.

### What I did

I read the standard layout and condition constructors, class and dispatch invalidation, the two collectors, current tests and paired evidence. I wrote a follow-up experiment for unrelated class definitions and one for the condition representation. I identified the existing Scheme observation API and added file relationships, checked the ticket and uploaded the guide.

### Why

The earlier guide expected a three-field standard record. The implementation needs four fields to tag the record. The existing record/vector pair occupies six words before any local slot. A four-field condition is now the crossover for that alternative.

### What worked

Docmgr related five more sources and doctor reported all checks passed. Remarquee reported OK for the revised RET4 guide in /ai/2026/12/15/Compiler-Toolkit/Common-Lisp. The previous evidence includes two architectures and a repeatable 79-item replay.

### What didn't work

The initial storage estimate understated the actual cost by one arena word. The two existing collectors also encode vector lengths in different locations. I corrected the guide before taking measurements.

### What I learned

The nominal ancestry cache and method selection already have explicit owners. An additional cross-language cache abstraction would hide their different invalidation and tracing semantics.

### What was tricky to build

The function used by the collector to visit plans must not allocate or run a resolver. Read-only inspection must never change counters or warm the cache.

### What warrants a second pair of eyes

A subgraph edit can affect a descendant through a previously unresolved superclass. Keep full invalidation when an edit changes a name association unless stronger evidence is available.

### What should be done in the future

Run the shared graph fixture, condition layout study and dispatch edit study independently on the pinned source. Recombine, measure and rerun the historical evidence.

### Code review instructions

Start with the three integration experiments near the end of the guide. Compare each baseline to the linked CL-015 observation. Use the code references for the release criteria.

### Technical details

```sh
git rev-parse --short HEAD
docmgr doctor --ticket CTK-CL-RET4 --stale-after 30
remarquee upload bundle ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/design-doc/01-reviewing-object-layouts-and-library-boundaries-across-compiler-clients.md --name "CTK-CL-RET4 Review of runtime representations after the object system" --remote-dir "/ai/2026/12/15/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
```

## Step 2 — Relate method selection to the precedence lists read during its search

The design and upload landed in `84ba92f`. I added the edit workload in `e695629`. The first implementation reuses computed class orders in each selection and checks the global revision first on the unchanged path.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Checked the existing [class redefinition rules](https://www.lispworks.com/documentation/HyperSpec/Body/04_cf.htm) and [method combination timing](https://www.lispworks.com/documentation/HyperSpec/Body/m_defi_4.htm). These constrain instance updates and when a combination can be used.
- Probed six programs with two policies. Compared 4,864 edits on an unrelated class, the receiver itself and its ancestor using the old and proposed guards.
- Changed the standard class publication step to recognize unchanged direct parent identities. Kept the layout update separate. I invalidated only cached orders containing a revised class when the binding remained the same. Name rebinding and nominal edits still clear the order cache.
- Kept the original ordered lists computed by `select` and used them in `Dispatch.valid`. Added lifetime, empty method set, recursive redefinition and retained next-method tests.

### Why

An ordinary method search computes each argument's full precedence. That evidence can validate a selection without repeating the search, including a previously missing class specializer. The guard must remain passive during marking. Reconstructing an order in a callback during collection could signal or allocate.

### What worked

Local probe `82617d-j2` recorded 8 misses for four unrelated edits. `7c78b8-j3` recorded 2 misses with the new guard, then six hits. The focused request on `59908f97764ab79a` passed all three items. `dfa37e-j3` ran 47 tests. Under collection stress the old compiled literal stayed alive across a harmless edit, then died immediately after a change to precedence. The escape test also demonstrated release of a previously captured list when a lexical next function died.

### What didn't work

The old design treated every class revision as an invalidation. In the unrelated case it incurred 9,726 invalidations and 476,672 allocations, versus zero invalidations and 43,865 allocations with the candidate. A first attempt to extract the HyperSpec tool response as a structured content list reported `TypeError: Cannot read properties of undefined (reading 'map')`. I used the returned text directly.

### What I learned

On uu, `r7487` measured 3,133.939 ms for unrelated edits versus 339.248 in `r7489`, and 3,418.618 versus 327.181 ms on field-only edits. The edited ancestor with an added-method combination had no clear speedup. It still needed to recompute the effective method. The candidate and original preserved the retained-word count on every case.

### What was tricky to build

A layout-only change must still run MAKE-INSTANCES-OBSOLETE. A direct ancestor change can affect a declaration that did not appear in the previously selected method set. A cache for one generic may contain two selections. I check both against the validity of their recorded class orders and conservatively drop the whole entry on any failed fact.

### What warrants a second pair of eyes

Review the identity shortcut in `NominalTypes.defineStandard`. A name rebound to a fresh class must never take that path. Check `Dispatch.references` and the test of an old plan's lifetime before performing an invalidating lookup.

### What should be done in the future

Compare the fast revision check with simply reading the cached order identities on every hit, then add independent SBCL observations of the reentrant workload.

### Code review instructions

Inspect `scripts/30-selections.mjs` and the two probes. Use `scripts/30-compare.py base orders` for the measurements. The edit settlement interval is reported independently of the edit loop.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/53-selections.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 235f3ad --no-supersede --suites cl/edit-selections; npm run -s gate -- unlink 53-selections.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/93-selections-timing.ts && PATH="/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources tools/bench/uu.sh ret4-select-base; npm run -s gate -- unlink 93-selections-timing.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/53-selections.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 235f3ad --no-supersede --suites cl/edit-selections,typecheck/apps/common-lisp; npm run -s gate -- unlink 53-selections.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/93-selections-timing.ts && PATH="/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources tools/bench/uu.sh ret4-select-orders; npm run -s gate -- unlink 93-selections-timing.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/40-class.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/53-selections.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 235f3ad --no-supersede --suites cl/edit-selections,typecheck/apps/common-lisp,cl/object-cache; npm run -s gate -- unlink 53-selections.local.ts; npm run -s gate -- unlink 40-class.local.ts
python3 ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/scripts/30-compare.py base orders > ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/30-results.csv
```

## Step 3 — Eliminate the world-wide class counter and test a new reentrant call

The first guarded implementation is `678a82d`. Its total version number was intended to make a normal hit faster. I then removed that redundant state and timed the same source. The comparison was close enough to keep the simpler implementation.

### Prompt Context

Continuing the request in Step 1.

### What I did

I removed the duplicate version on nominal types and generic entries. Direct membership of the original precedence arrays in the current type cache is the sole hierarchy validity test. The independent guard for the generic's own method revision and the combination definition cell remains. I wrote a held-out program with redefinition, a class change during a nested call, EQL specialization, before/after and around methods, two result values and shared slot counts.

### Why

Class selection already depends on exact lists that are owned by the type service. Any extra version number must be maintained at every graph mutation. The retained method and combination versions have different meanings, so removing those would be unsound.

### What worked

`r7495` on `59c49e3253c2fe27` passed in 26 seconds. Against direct validation, the version shortcut changed the paired factors from 0.961 to 1.021 across the six cases, with overlapping ranges throughout. The simpler variant reduced unrelated edit time from 3,133.939 ms to 344.376 ms and field-edit time from 3,418.618 to 345.754 ms, without changing checksums or retention. The [reference program](../scripts/31-holdout.mjs) matched all ten SBCL packets on three interleaved worlds under forced collection, `aaeaa5-j2`. The shared slot reached twelve in every world.

### What didn't work

The candidate made no clear improvement to a true ancestor edit with a combination. The paired factor compared to the original was 0.948. A fresh effective method is still required. Ordinary stable dispatch was 214.723 ms versus 199.650 with wide overlapping ranges. I kept the slower observations and do not infer a stable cost from them.

### What I learned

The second probe demonstrated an earlier point about the lifetime of a compiled literal. It is safe to keep it live across a slot-only update when the method set has not changed. Revising an ancestor removes the old ordering evidence immediately, including during GC before the next lookup.

### What was tricky to build

The holdout's active :OUTER method performs CHANGE-CLASS on a different receiver and invokes the generic recursively. Its nested result is :RIGHT, but the surrounding CALL-NEXT-METHOD still follows the selection captured on its original receiver.

### What warrants a second pair of eyes

Review ordering validity after a name change, nominal parent change or unresolved intermediate parent. The conservative branch still clears the whole order cache for these operations.

### What should be done in the future

Retest with the slot refactor and graph observations. Repeat the historical replay in an independent Gate request.

### Code review instructions

Compare `sources/30-results.csv` to `sources/30-no-version.csv`. The reference column is the first label supplied to the script. Read the exact reference packets in `sources/31-holdout.log`.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/53-selections.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 235f3ad --no-supersede --suites cl/edit-selections,typecheck/apps/common-lisp; npm run -s gate -- unlink 53-selections.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/93-selections-timing.ts && PATH="/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources tools/bench/uu.sh ret4-select-plain; npm run -s gate -- unlink 93-selections-timing.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/54-dispatch-holdout.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 235f3ad --no-supersede --suites cl/dispatch-reentry; npm run -s gate -- unlink 54-dispatch-holdout.local.ts
python3 ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/scripts/30-compare.py orders plain > ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/30-no-version.csv
python3 ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/scripts/30-compare.py base orders plain > ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/30-results.csv
```
