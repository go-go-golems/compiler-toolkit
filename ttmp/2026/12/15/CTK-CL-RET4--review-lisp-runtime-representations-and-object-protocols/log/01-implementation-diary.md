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

## Step 4 — Integrate collector observations and consolidate the prior Gate configuration

I integrated the graph fixtures in `68c9a50` and the standard and condition class work through `75a81c7`. The two branches used separate test drivers. Their diaries are linked from the ticket. I then checked what a combined Gate request would actually exercise.

### Prompt Context

Continuing the request in Step 1.

### What I did

The exhaustive study (`1b4daaf`, `7fe25c2`, `2928031`) defines one comparison on graph identities, with a codec for each collector. The condition study (`e94cea6`, `2461eb5`, `4692af4`, `b5cc16f`) replaces two independent computations of effective fields. I reviewed the resulting code at the boundary where a type check can call Lisp.

`gate/85-prior.ts` imports the 44 previous configuration functions in ticket order. `scripts/05-replay.sh` composes them with the current checks and the two Scheme workspace checks. I used a small Gate plan to verify imports across ticket directories before depending on them.

### Why

Linking dozens of individual scripts hid which inputs the campaign included. Explicit composition keeps each existing suite responsible for its inputs, phase, architecture and expected outcomes. The wrapper rejects pre-existing links to protect other work on this checkout.

### What worked

`r7501` exercised the graph and heap controls on both hosts. The detailed observations in `sources/10-graphs.csv.gz` cover 4,096 graph and root combinations in three executions, followed by one pressure run for each. All agreed. The plan contained the previous 63 named CL checks and 13 additional named checks. `r7506` ran those 13 independently and passed. In particular the additional catalog, phase and reference checks can stay in the replay.

### What didn't work

An initial scratch import generator raised `AssertionError` when its short names for the two structure suites collided. I used separate names in the static file. The first sandboxed Gate planning probe failed when the tree snapshot attempted `git -C /home/manuel/code/wesen/go-go-golems/compiler-toolkit add -A`, with `error: unable to create temporary file: Read-only file system` and `fatal: updating files failed`. The authorized rerun printed both demands. See `sources/40-compose-probe*.txt` and `40-prior-plan.txt`.

### What I learned

A common assertion about the observed graph survives a change of collector and word width. An implementation of object copying assumes much more, including who owns a forwarding address and which values have to be rewritten.

### What was tricky to build

The earlier shell list also narrowed the selected suites. Reading only the script count would have missed the 13 additional demands.

### What warrants a second pair of eyes

Audit the imports against their original ticket scripts and check the two cases where `structures` is part of the file name. Review the graph codec's check for equal values with unequal identity.

### What should be done in the future

Probe a standard instance that migrates while a store is pending. Verify the combined tree and all the linked checks independently.

### Code review instructions

Start in `gate/85-prior.ts`, then `scripts/05-replay.sh` and `sources/10-results.txt`. Compare `class-forms.ts` and `condition-classes.ts` to `84ba92f`.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/85-prior.ts && npm run -s gate -- plan test --base 235f3ad --suites cl/object-cache >ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/40-compose-probe.txt 2>&1; npm run -s gate -- unlink 85-prior.local.ts;tail -8 ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/40-compose-probe.txt|cut -c1-168
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/85-prior.ts && npm run -s gate -- plan test --base 235f3ad --suites cl/object-cache >ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/40-compose-probe2.txt 2>&1; npm run -s gate -- unlink 85-prior.local.ts;tail -8 ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/40-compose-probe2.txt|cut -c1-168
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/85-prior.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 235f3ad --no-supersede --suites cl/identity-catalog,cl/io-catalog,cl/list-library-probe,cl/standard-catalog,cl/ansi-iteration,cl/ansi-cons,cl/ansi-more,cl/ansi-control,cl/ansi-io-loop,cl/classes-reference,cl/object-catalog,cl/object-reference,cl/object-fixtures; npm run -s gate -- unlink 85-prior.local.ts
docmgr task check --ticket CTK-CL-RET4 --id ekk2,93g4
```

## Step 5 — Preserve slot identity across reentrant validation and initialization

A field offset obtained before a Lisp call can refer to a different field by the time the call returns. I reproduced silent corruption with an explicit initializer and with a type predicate. `85dff0b` changes the only standard assignment path and adds regression tests.

### Prompt Context

Continuing the request in Step 1.

### What I did

I wrote `scripts/32-reentrant-slots.mjs` to allocate an instance with PAYLOAD followed by SPARE, bind SPARE to :UNTOUCHED, and run DEFCLASS while assigning PAYLOAD. Reading SPARE inside the callback migrates that same instance. I repeated the experiment using a SATISFIES type predicate and an explicit initform. I added three stress tests in `test/classes.test.ts` for a second supplied value of NIL, a second initform replaced during migration, and an allocation change to a shared integer.

`Classes.shared` now roots the original name and initarg plan, rechecks each candidate initializer against the current layout and preserves its value over assignment. `Classes.access` runs the predicate and resolves the name again if the instance layout changed. `Layouts.write` has a single job, a store with no intervening Lisp.

### Why

The name determines the destination. A previous layout may be collected once migration publishes its successor. A host reference to a descriptor cannot keep a Lisp closure alive. The type and allocation on the new destination can also differ.

### What worked

The focused Gate run on `f8aa63b222ea115d` passed three items including type checking, both modes of the 21 class tests and the independent SBCL run. CTK now prints `(T (:CHANGED) T :UNTOUCHED)` and reports exactly one callback in each case. SBCL 2.2.9.debian omitted the type predicate, and returned `(NIL NIL T (:CHANGED))` for the initializer. I recorded the latter discrepancy as a separate observation. The CTK invariant always requires both the target and the neighbor. I make no portable conformance claim about changing this class during its own initialization.

### What didn't work

The first two invocations of the probe failed with `AssertionError [ERR_ASSERTION]: type`, actual `'(NIL NIL T (:CHANGED))'`, expected `'(T (:CHANGED) T :UNTOUCHED)'`. The second recorded both forms before asserting. On the integrated uncorrected tree, the three new class tests failed with `Error: classes.lisp:124: unbound slot OTHER`, `Error: classes.lisp:526: unknown heap handle` and `Error: cannot print record readably`. The last reported the returned object when the new constraint should have rejected the value. I made that unexpected success produce :ACCEPTED in the final assertion. The raw logs are in `sources/32-*.log`.

### What I learned

A discrepancy against a reference can expose the same behavior on both sides. Here observing the previously bound neighbor supplies an independent check. [SHARED-INITIALIZE](https://www.lispworks.com/documentation/HyperSpec/Body/f_shared.htm) and [redefining classes](https://www.lispworks.com/documentation/HyperSpec/Body/04_cf.htm) explain the ordinary operations in this composition.

### What was tricky to build

Resolving the current offset just before the first store fixes the visible swapped value but still leaves stale initializer handles in the loop. The stress heap found that second problem.

### What warrants a second pair of eyes

Inspect assignment from the generated writer, explicit SETF, a supplied keyword and an initializer. All reach the checked access path. Check how the original plan and the newly computed value remain reachable.

### What should be done in the future

Measure the cost of resolving names in the integrated standard class path, then run the milestone checkpoint and cumulative replay.

### Code review instructions

Read `sources/32-observations.log` beside the two earlier failures. Review `Classes.shared` followed by `Classes.access` and `Layouts.write`. The new stress tests are at the end of `apps/common-lisp/test/classes.test.ts`.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/55-reentrant-slots.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 235f3ad --no-supersede --suites cl/reentrant-slots; npm run -s gate -- unlink 55-reentrant-slots.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/55-reentrant-slots.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 235f3ad --no-supersede --suites cl/reentrant-slots; npm run -s gate -- unlink 55-reentrant-slots.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/55-reentrant-slots.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 235f3ad --no-supersede --suites cl/ret4-classes; npm run -s gate -- unlink 55-reentrant-slots.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/55-reentrant-slots.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 235f3ad --no-supersede --suites cl/ret4-classes,cl/reentrant-slots,typecheck/apps/common-lisp; npm run -s gate -- unlink 55-reentrant-slots.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/92-slots-timing.ts && PATH="/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources tools/bench/uu.sh 20-ret4-slots-integrated; npm run -s gate -- unlink 92-slots-timing.local.ts
```

## Step 6 — Separate the checked assignment from the name lookup and measure both

I merged `a93ed8b` in `f58fd34`, composed the prior campaign in `411aea9` and compared three correct implementations of standard slot assignment. Each trial used the same existing source and sample ordinals.

### Prompt Context

Continuing the request in Step 1.

### What I did

I timed `85dff0b` as `integrated` on CPU 15 of uu (`r7532`), then a variant refreshing the plan only after calls (`r7534`, `reuse`). I extracted the store of a known effective field into `Classes.assign`. That step has the same validation logic for direct writers and construction. The caller can reuse an effective field until a callback invalidates it. I ran that variant twice (`r7536` and `r7538`). Each request retained 248 observations. I also added a holdout changing the class in an accessor's predicate. A missing slot handler receives its original name, value and operation once, and the adjacent value remains intact.

### Why

Looking up a field on every pass of a loop repeated an operation in a region where no Lisp could run. Resolving the already selected supplied field again cost another lookup. The acquisition and validation steps have different inputs. The unsafe alternative would skip validation when those inputs were already available.

### What worked

The local Gate cases and type check passed for all three variants and again on the holdout tree `d80123a09c2fd759`. Eight-slot construction medians relative to the original ticket baseline were 1.14, 1.09, 1.01 and 1.00. Four slots gave 1.12, 1.13, 1.02 and 1.05. I retained the last variant. `20-compare.mjs` confirmed identical workload signatures, case counts, checksums and pair keys. On the selected implementation, eight-slot condition reads measured 0.70 and 0.69, writes 0.69 and 0.67, construction 0.70 and 0.69. Revision measured 1.07 and 1.02. The two repeated requests use one baseline, so these are descriptive ratios.

### What didn't work

The first optimization alone gave mixed results. The `reuse` form made four-slot construction slightly slower in the recorded medians. An earlier `git diff --cached --check` on the prior evidence stopped with `40-compose-probe.txt:7: new blank line at EOF.` I removed the final blank line and reran the commit. A diagnostic `ls .gate.d/*local*` returned `zsh:1: no matches found: .gate.d/*local*` when no links existed. I switched to `find .gate.d -type l`. In an earlier listing `ls -t /home/manuel/.cache/ctk-gate/gated/local-jobs | head -6` reported `ls: write error: Broken pipe` after the six requested names.

### What I learned

The gain comes from carrying a known effective slot to the single checked store while it remains valid. A change of class can remove that slot altogether. Reentering the name-based protocol in the changed case preserves SLOT-MISSING as well as the new constraints.

### What was tricky to build

A predicate may cause redefinition without touching the instance. Querying `require` after it returns forces a pending migration before comparing effective field identities. A cached descriptor alone would have missed that case.

### What warrants a second pair of eyes

Look at the supplied-argument loop in `Classes.shared`. The only path that carries a field across iterations without an intervening layout check has an unchanged layout and an untyped field. It runs no Lisp. See the final test in `test/classes.test.ts` for the deleted name.

### What should be done in the future

Run the normal checkpoint on the selected compiler and the combined replay on both hosts. Publish the implementation guide and detailed retrospective.

### Code review instructions

From `85dff0b`, `scripts/33-reuse.patch` records the discarded variant. The selected variant is the source change and also appears as a zero-context diff in `scripts/33-assign.patch`. Use `git apply --unidiff-zero` for the latter in a disposable checkout of the base. Each timing label has its own JSONL, CPU state and paired CSV under `sources/`.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/55-reentrant-slots.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 235f3ad --no-supersede --suites cl/ret4-classes,cl/reentrant-slots,typecheck/apps/common-lisp; npm run -s gate -- unlink 55-reentrant-slots.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/92-slots-timing.ts && PATH="/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources tools/bench/uu.sh 20-ret4-slots-reuse; npm run -s gate -- unlink 92-slots-timing.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/55-reentrant-slots.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 235f3ad --no-supersede --suites cl/ret4-classes,cl/reentrant-slots,typecheck/apps/common-lisp; npm run -s gate -- unlink 55-reentrant-slots.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/92-slots-timing.ts && PATH="/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources tools/bench/uu.sh 20-ret4-slots-assign; npm run -s gate -- unlink 92-slots-timing.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/92-slots-timing.ts && PATH="/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources tools/bench/uu.sh 20-ret4-slots-assign-repeat; npm run -s gate -- unlink 92-slots-timing.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/55-reentrant-slots.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 235f3ad --no-supersede --suites cl/ret4-classes,cl/reentrant-slots,typecheck/apps/common-lisp; npm run -s gate -- unlink 55-reentrant-slots.local.ts
for label in integrated reuse assign assign-repeat; do node ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/scripts/20-compare.mjs "$label" > ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/20-pairs-"$label".csv; done
```

## Step 7 — Verify the combined tree and send the measured guide

The integrated class and dispatch code at `0a88cf6` passed both remote requests. I used separate requests for the ordinary milestone and the broader historical replay to make each verdict interpretable.

### Prompt Context

Continuing the request in Step 1.

### What I did

I submitted the checkpoint without ticket links and added Scheme because the graph experiment uses both lowering paths. Then I submitted the replay with `scripts/05-replay.sh` and the historical joins. I added the decisions, exact measurements and consequences for the next compiler to the intern guide and uploaded the reading copy.

### Why

A worktree comparison selects changed workspaces. A ticket-specific configuration also declares experimental cases and the accumulated Lisp history. The first request answers the workspace question. The second checks the language-specific decisions and earlier clients.

### What worked

`r7540` on `45309f681c1713b8` passed 319/319 items in 11:04. `r7549` on `6292500fc2c2ad29` passed 407/407 in 10:49. Both ran all items, including 644 Common Lisp and 103 Scheme checks in each mode on uu and bling. The checkpoint also includes 56 workbench checks per mode on uu. The replay added the earlier Lisp cohorts and collector observations. All links were removed. `docmgr doctor` passed. The uploader reported `OK: uploaded CTK-CL-RET4 Runtime representation and dispatch review with results.pdf -> /ai/2026/12/15/Compiler-Toolkit/Common-Lisp`.

### What didn't work

Both remote logs warn that server revision `b24aba9e4bbc` and worktree Gate revision `f00d4eacdefd` differ. Both verdicts were judged against the submitted expectations. A later file search `rg -n -w 'numeric|specialized|declined|lowerKernel|Kernel|NumericLink|Backend|Executable' ttmp/2026/12/{14,15}/CTK-CL-*/scripts/{*.mjs,*.ts}` hit `zsh:1: no matches found: ttmp/2026/12/15/CTK-CL-*/scripts/*.ts`. I used rg's own path glob instead to identify clients of the previous arithmetic pilot.

### What I learned

The replay and checkpoint overlap. Their totals cannot be added to the 15,040 distinct names in CL-015's ledger. These results corroborate the same language behaviors across two hosts and additional object transitions.

### What was tricky to build

The Git tree of the Gate request includes the active job evidence files, so its IDs differ from the compiler commit. No application source changed between these requests. I retained both exact IDs and configurations.

### What warrants a second pair of eyes

Compare the two demand lists and source cases. The SBCL reference and registry suites run on uu. Both architectures ran the application tests and the graph, slot and dispatch probes marked for both hosts.

### What should be done in the future

Publish the project report to go-go-parc, record its revision here and close this review. Carry the reentrant store invariant and root requirements into the native design.

### Code review instructions

Start with `sources/ret4-checkpoint.txt` and `sources/ret4-replay.txt`. The decisions and reproductions are at the end of the design guide. Inspect `git diff 235f3ad..0a88cf6 -- apps/common-lisp` for the runtime changes.

### Technical details

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base 235f3ad --no-supersede --also test/apps/scheme,typecheck/apps/scheme
bash ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/scripts/05-replay.sh
docmgr doctor --ticket CTK-CL-RET4 --stale-after 30
remarquee upload bundle ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/design-doc/01-reviewing-object-layouts-and-library-boundaries-across-compiler-clients.md --name "CTK-CL-RET4 Runtime representation and dispatch review with results" --remote-dir "/ai/2026/12/15/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
```

## Step 8 — Publish the runtime review and advance the parent roadmap

The final guide and qualification logs are in `05a018a`. The project report is on the remote go-go-parc main branch, commit `c11cd680ee9abb1c864da363ae726f42b9416049`.

### Prompt Context

Continuing the request in Step 1.

### What I did

I wrote the 5,244-word technical article `Projects/2026/12/15/PROJECT REPORT - CTK-CL-RET4 - Object Identity and Slot Assignment Across Lisp Callbacks.md`. I checked the local evidence paths and all four note links, committed only this article, pushed main and compared its remote commit with the local one. I updated the ticket and the roadmap to point to the experiments.

### Why

The reentrant write gives the reader an observable starting case. The lifetime calculation, method dependencies and cross-collector exercise can then be reconstructed from the code and the raw measurements. The next design can cite the article without repeating the original choices.

### What worked

All four vault references resolved to exactly one note. The nine code blocks were balanced. The remote head matched `c11cd68`. The unrelated untracked vault files were outside the commit.

### What didn't work

No failed commands in this step.

### What I learned

A single assignment can cross two independently invalidating operations, computing a value and checking a constraint. Both matter to native code motion. Registering a live handle protects the value during a call, while reacquiring its current destination protects the write.

### What was tricky to build

I separated the arithmetic for the first condition from the incremental 256-object batch, and labeled the factor convention for each timing table. Those distinctions change the interpretation of both reported costs.

### What warrants a second pair of eyes

The report describes the SBCL discrepancy as an empirical observation. The new behavior is covered by a CTK invariant. Neither the report nor the guide adds a new distinct name to the CL-015 ledger for a repeat execution.

### What should be done in the future

CL-016 will compare the representations of resumable execution with the VM before starting general native lowering.

### Code review instructions

Inspect `git show 05a018a` and the code at `0a88cf6`. In go-go-parc use `git show c11cd68`.

### Technical details

```sh
test ! -e '../go-go-parc/Projects/2026/12/15/PROJECT REPORT - CTK-CL-RET4 - Object Identity and Slot Assignment Across Lisp Callbacks.md' && test -z "$(git -C ../go-go-parc log --oneline origin/main..HEAD)" && mkdir -p '../go-go-parc/Projects/2026/12/15' && mv ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/article.md '../go-go-parc/Projects/2026/12/15/PROJECT REPORT - CTK-CL-RET4 - Object Identity and Slot Assignment Across Lisp Callbacks.md' && git -C ../go-go-parc add -- 'Projects/2026/12/15/PROJECT REPORT - CTK-CL-RET4 - Object Identity and Slot Assignment Across Lisp Callbacks.md' && git -C ../go-go-parc diff --cached --check -- 'Projects/2026/12/15/PROJECT REPORT - CTK-CL-RET4 - Object Identity and Slot Assignment Across Lisp Callbacks.md' && git -C ../go-go-parc commit -m 'Explain Lisp slot identity, method selection under revision and cross-collector observations' -- 'Projects/2026/12/15/PROJECT REPORT - CTK-CL-RET4 - Object Identity and Slot Assignment Across Lisp Callbacks.md' && git -C ../go-go-parc push origin main && git -C ../go-go-parc rev-parse HEAD && git -C ../go-go-parc ls-remote origin refs/heads/main
docmgr task check --ticket CTK-CL-RET4 --id wl3c
docmgr ticket close --ticket CTK-CL-RET4 --operation-id ctk-cl-ret4-final --changelog-entry 'Verify graphs, slot identity and selection guards on both hosts and publish the review in go-go-parc c11cd68'
docmgr doctor --ticket CTK-CL-RET4 --stale-after 30
```
