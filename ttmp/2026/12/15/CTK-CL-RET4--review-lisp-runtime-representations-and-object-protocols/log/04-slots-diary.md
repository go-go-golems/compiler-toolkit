---
Title: Slots diary
Ticket: CTK-CL-RET4
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/class-forms.ts
      Note: Common pure declaration fold and traced dependencies
    - Path: repo://apps/common-lisp/src/world/class-layouts.ts
      Note: Standard layout storage and retained versions
    - Path: repo://apps/common-lisp/src/world/classes.ts
      Note: Shared slot protocol and receiver selection
    - Path: repo://apps/common-lisp/src/world/condition-classes.ts
      Note: Condition declaration and order lifetimes
    - Path: repo://apps/common-lisp/src/world/object-protocol.ts
      Note: Object protocol with previous adapter removed
    - Path: repo://apps/common-lisp/src/world/session.ts
      Note: Session ownership of condition and standard class registries
    - Path: repo://apps/common-lisp/test/condition-classes.test.ts
      Note: Inherited, reentrant and old instance behavior
    - Path: repo://ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/scripts/20-compare.mjs
      Note: Compute elapsed ratios from matched uu observations
    - Path: repo://ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/scripts/20-lifetime.mjs
      Note: Condition registry ownership across collection and redefinition
    - Path: repo://ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/scripts/20-slots.mjs
      Note: Matched allocation and timing workloads
ExternalSources: []
Summary: Experiment B, class and condition slot declarations, initialization and storage
LastUpdated: 2026-12-15T20:32:50-05:00
WhatFor: Reproduce the measured tradeoff between per-object slot names and a shared immutable order.
WhenToUse: Changing class or condition declaration processing, slot lookup or retention.
---

# Slots diary

## Step 1 — Locate the two slot protocols at 84ba92f

I started the slot experiment in the `ctk-cl/ret4-slots` worktree after the RET4 design update. The standard layout already combines inherited slot declarations. The condition implementation computes part of that answer repeatedly and stores a name for each local value.

### Prompt Context

**User prompt (verbatim, from [the coordinating diary, step 1](01-implementation-diary.md#step-1--replace-planning-estimates-with-the-completed-object-protocol))**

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

**Assistant interpretation** Measure the shared declaration calculation, storage and lifetime of condition and standard class slots in experiment B.

**Inferred user intent** Use two real consumers to find a simpler unit of reuse and keep its limits visible.

### What I did

- Confirmed `pwd`, `git status --short --branch`, `git rev-parse --short HEAD` as `/tmp/ctk-cl-ret4-slots`, `ctk-cl/ret4-slots`, `84ba92f`.
- Read the repository rules, toolkit README, guide, design and API checklist. Read RET4's design, Gate guide chapters 1 and 8, feature test playbook and CL-015 timing example.
- Checked `docmgr status --summary-only` and `docmgr doc add --help`, then created this diary with `docmgr doc add --ticket CTK-CL-RET4 --doc-type log --title 'Slots diary' --summary 'Experiment B, class and condition slot declarations, initialization and storage'`. Renumbered the generated 03 file to 04 to avoid collision with the parallel experiment.

### Why

One effective description can answer questions about names, keys, types, defaults and shared cells. Standard instances still require forward transitions between versions. Conditions need only the original local offsets and the current class definition.

### What worked

`node --version` reported v24.18.0. `tmux -V` reported 3.4. `npm install --offline --ignore-scripts` added 40 packages with no tracked change.

### What didn't work

`ls -d node_modules` returned `ls: cannot access 'node_modules': No such file or directory` in this fresh worktree. The offline install resolved that.

### What I learned

The nominal type symbol occupies the first record field. Type classification, printing and load forms depend on that position. Changing it would spread a condition representation decision across those clients.

### What was tricky to build

An instance may continue to hold an old local after the parent is redefined. Reusing current offsets would silently return another value. A shared vector of local names can preserve the creation order without retaining old initializers or reports.

### What warrants a second pair of eyes

The type checks and defaults can invoke Lisp. When a nested declaration replaces an ancestor during those calls, the old effective declaration must remain traceable for the duration of the outer operation.

### What should be done in the future

Measure the original representation with the same compiled workload as the candidate. Exercise reorder, inherited type checks, old values and reentrant defaults under stress collection.

### Code review instructions

Follow `class-forms.ts` through `Layouts.build` and `ConditionClasses.make`. Check the public slot path in `Classes.access` and `recordSlots`.

### Technical details

The baseline has `2 + 2n` arena words per condition and `6 + n` per standard object for n local slots. These counts include headers and exclude shared state. Compare zero, one, four (the crossover) and eight (twice the crossover).

## Step 2 — Probe old conditions and the compiled measurement fixture

I built `scripts/20-slots.mjs` around the existing Session compiler and the CL-015 direct machine-call protocol. The Gate test path does no timing. A pilot on uu will measure one complete byte sweep per phase. It will set the work per observation for the full run.

### Prompt Context

**User prompt** See step 1.

**Assistant interpretation** Establish the observable baseline before implementing the alternative.

**Inferred user intent** Avoid changing the meaning of a live old object while reducing its cost.

### What I did

Added `gate/52-slots.ts`, `gate/92-slots-timing.ts`, a timing wrapper and a driver. Added condition tests for multiple parent revisions, old locals, NIL, shared state, the two object constructors, typed inherited writes and a handler report.

### Why

The benchmark calls compiled functions, separating reading, registration, creation, steady reads, writes and redefinition. Initializers are deliberately absent for locals in the timing workload. The tests separately cover their dynamic ordering and effects.

### What worked

`npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/52-slots.ts` linked the suite. The planner selected both architectures. The first small driver completed on local x64, `r1` tree `b4cdb47a882e7eee`, 1/1 in 23 s.

### What didn't work

`npm run -s gate -- plan test --base 84ba92f --suites cl/ret4-slots` returned the following in the sandbox.

```text
gate: Command failed: git -C /tmp/ctk-cl-ret4-slots add -A
error: unable to create temporary file: Read-only file system
error: package-lock.json: failed to insert into database
error: unable to index file 'package-lock.json'
fatal: updating files failed
```

The same planner with permission to write the shared Git metadata succeeded. Gate runs in tmux with this access.

### What I learned

Even a ticket-only change can select an explicitly linked suite. Gate's `--here` excludes the second architecture and labels that omission.

### What was tricky to build

Live words after an explicit collection do not show total allocation. The driver adds the change in reclaimed words to the change in used words before the final collection. An explicit host root holds the instances, then the runner checks each handle after removing the root.

### What warrants a second pair of eyes

The single-shot first construction includes all demand-driven initialization. Compare that cost separately with the held batch.

### What should be done in the future

Use the pilot to size steady runs. Pair by phase, family, width and repetition.

### Code review instructions

The first local run and the subsequent run with the new tests used this command in `ret4-slots-probe` and `ret4-slots-baseline`.

```sh
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 84ba92f --no-supersede --suites cl/ret4-slots
```

### Technical details

Each row contains the SHA-256 of the generated source, VM and case identifiers, checksum, heap allocations and words, collection count, retained objects and words, elapsed milliseconds and a separate collection interval. Only the isolated timing request reads a clock.

The second local run passed, `r1` tree `a1192d8f5a25b4b2` in 27 s with both new tests in both modes. The current class supplies its shared cell and the set of existing names. A new local on an older condition appears unbound, and trying to write it reaches the existing `missing condition slot` diagnostic. The old shared value died after replacing its only owner. These are observations of the existing implementation.

## Step 3 — Calibrate on the isolated timing host

The first pilot found a genuine constraint in the workload. A standard shared slot retains its value across a redefinition. Its condition counterpart gets a new cell. I changed the order of the workload so both versions exercise matching inputs, leaving the final write until all redefinitions have completed.

### Prompt Context

**User prompt** See step 1.

**Assistant interpretation** Measure only equivalent observations, and report real costs separately from correctness.

**Inferred user intent** Base the representation decision on repeatable, controlled measurements.

**Commit** `e94cea6` — Probe inherited condition slots and measure costs before sharing layouts.

### What I did

I sent two timing requests in tmux, inspected the failed job and used the corrected pilot for sizing. Each of the following commands ran from `/tmp/ctk-cl-ret4-slots`.

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/92-slots-timing.ts && PATH="/tmp/ctk-cl-ret4-slots/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-ret4-slots/ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources tools/bench/uu.sh 20-ret4-slots-pilot; rc=$?; npm run -s gate -- unlink 92-slots-timing.local.ts; exit $rc
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r7491 --job j7492
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/92-slots-timing.ts && PATH="/tmp/ctk-cl-ret4-slots/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-ret4-slots/ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources tools/bench/uu.sh 20-ret4-slots-sizing-pilot; rc=$?; npm run -s gate -- unlink 92-slots-timing.local.ts; exit $rc
```

### Why

The earlier CL-015 benchmark used 256 iterations as a pilot and sized each phase relative to the longest pilot interval. Here the smallest warm observation in each phase determines the repeat count for every width and both families, preserving a matched comparison.

### What worked

The second pilot `r7493`, job `j7494`, tree `329dc22fcb19b381` passed on uu. The held batch of 256 conditions used 512, 1024, 2560 and 4608 words. The corresponding standard objects used 1536, 1792, 2560 and 3584. Every held instance was collected once released.

### What didn't work

The first timing request, `r7491`, tree `b383f58d0d26d16c`, failed in `scripts/20-slots.mjs:73:16` with

```text
AssertionError [ERR_ASSERTION]: revise

65280 !== 256
```

The final write stored 255, making the next 256 reads total 65280. The two-iteration test ended at 1, the same as the shared initializer. The revised small test uses three iterations so its terminal write is 2. I discarded the incomplete pilot rows.

### What I learned

A fresh receiver does not reset a shared class slot. Constructing fresh instances was insufficient to make these two workloads comparable.

### What was tricky to build

Timing a single publication or first access mostly measures cold work. I kept those observations separate. The warm pilot's longest interval was 55.983454 ms. Dividing this by the shortest warm interval for each phase, then rounding up, yielded 4 sweeps for publishing, 18 for construction, 4 for revising, 27 for reads and 29 for writes. Five repeated phase measurements permit the median to tolerate two outliers.

### What warrants a second pair of eyes

The standard workload with local slots supplies an initarg and allocates a temporary validation witness. Compare live objects after collection separately from total allocations.

### What should be done in the future

Use these same counts and this same driver with both revisions.

### Code review instructions

Inspect `20-ret4-slots-sizing-pilot.jsonl` filtering on `round === 1`. Each row records the actual workload count.

### Technical details

The driver reads `Heap.describe()` before and after the measured call. The explicit post-call collection is outside the elapsed interval, recorded separately in `collectMs`. Startup, compilation and root checks are outside that interval as well.

## Step 4 — Compute effective fields once, keeping names on each object

I moved the inheritance rules and slot declarations' root enumeration into `class-forms.ts`. This first variant keeps the old physical condition representation. That isolates the benefit of computing effective declarations and avoids attributing it to a later storage change.

### Prompt Context

**User prompt** See step 1.

**Assistant interpretation** Remove duplicate declaration logic where both clients agree. Retain callback timing in each client.

**Inferred user intent** Preserve two distinct language protocols while giving their common rules a single implementation.

**Commit** `2461eb5` — Calibrate matched slot workloads and isolate writes to shared class cells.

### What I did

The full baseline ran on uu as `r7497`, tree `26d1b0765486fb28`, job `j7498`, CPU 15. It completed in 23 seconds, recording 248 rows. The link and timing command below ran before the production changes.

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/92-slots-timing.ts && PATH="/tmp/ctk-cl-ret4-slots/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-ret4-slots/ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources tools/bench/uu.sh 20-ret4-slots-before; rc=$?; npm run -s gate -- unlink 92-slots-timing.local.ts; exit $rc
```

I removed the intermediate declaration arrays from `fields`. It now computes ordered defaults, first supplied initializers, local indices, shared cell identities, keyword sets and the full sequence of constraints. `Layouts` retains its version owners. `ConditionClasses` keeps just the currently demanded layouts and clears the map when installing any condition. The slot protocol asks for existence directly instead of materializing a name array. Standard allocation uses the existing heap's filled vector operation.

### Why

A common class registry would impose the standard instance migration protocol on conditions. The actual shared operation is a pure fold over the ordered declarations. Only the storage owners can decide which declaration remains current.

### What worked

The ticket's local Gate test from step 2 passed again on tree `7d688a6a6b8d949a`, 1 item in 29 s. New tests include a pure declaration check and a default that redefines the parent while the old lexical initializer still needs to run.

### What didn't work

`git diff --cached --check` reported `20-ret4-slots-sizing-pilot.state.txt:3: trailing whitespace.` I stripped the trailing blanks from the CPU utilization line with `sed -i 's/ *$//'` before recording timing state. The JSONL measurements remain unmodified.

### What I learned

An effective declaration is useful even with the original array of alternating names and values. It removes repeated grouping, type selection and shared-cell lookup.

### What was tricky to build

A condition initializer can replace its own ancestors while the outer call still references inherited thunks. The active constructor registers the old effective edges as temporary roots and releases them in `finally`. An individual checked write keeps outstanding type constraints across predicates.

### What warrants a second pair of eyes

Validate that an unrelated definition does not strand a newly inactive descriptor. Only the current registry should own a live initializer after construction returns.

### What should be done in the future

Try a shared immutable local order. Compare it to this implementation for tiny records and for old instances.

### Code review instructions

Read the new pure test as a minimal call, composed extension and passive inspection of `fields([base])`, `fields([child, base])` and `slotNames(layout, true)`. These are internal functions. No author-facing API changes.

### Technical details

A slot initialized by an explicitly supplied NIL remains bound. Zero-valued words are valid. The first matching argument in the supplied map wins even when a parent declared that key. No executable initializer runs during field derivation.

## Step 5 — Give each condition its creation order

I tried sharing only effective declarations, then shared the immutable sequence of local names. The first representation remained available as a commit for the comparison. The second keeps each value directly in the record and the nominal name at field zero.

### Prompt Context

**User prompt** See step 1.

**Assistant interpretation** Determine whether sharing the order pays its own cost and verify the old instance behavior independently.

**Inferred user intent** Remove redundant translation and make ownership of storage and roots visible.

**Commit** `4692af4` — Share effective slot declarations and root pending condition initializers.

### What I did

The declarations-only run `r7499` passed on uu, tree `6c8526816277f366`, job `j7500`, CPU 15, 21 seconds. The 248 rows matched the baseline on source digest, engine, phase, round, operation count and checksum. For widths 0, 1, 4 and 8, the medians of paired elapsed time divided by baseline were 0.86, 0.86, 0.82, 0.81 for condition reads and 0.82, 0.86, 0.82, 0.78 for writes. For constructing they were 1.05, 0.92, 0.83, 0.78. For editing before each construction they were 0.98, 1.04, 1.04, 1.07.

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/92-slots-timing.ts && PATH="/tmp/ctk-cl-ret4-slots/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-ret4-slots/ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources tools/bench/uu.sh 20-ret4-slots-fields; rc=$?; npm run -s gate -- unlink 92-slots-timing.local.ts; exit $rc
```

I stored an empty condition as its name alone, one local as the original three fields and multiple locals as the type, a vector of local names and the sequence of values. Layouts with multiple locals own a fresh order vector. A singleton order uses the symbol itself. An instance and the active registry can each keep that order alive. I also removed the `ForeignSlots` interface and `recordSlots` adapter. The session supplies its condition registry to `Classes` at construction, and structure operations use the existing `Structures` owner.

### Why

With an equal current order, the offset is the effective index plus two. A different order may still describe an existing instance. Its old names suffice to find the local by identity. Old initializers and obsolete class cells have no role in that lookup. A separate test exercises a two-local condition occupying four record fields, the same count used by a standard record with a different marker.

### What worked

The linked local Gate suite passed on tree `c54a6a4a341a4118` in 25 s. After removing the adapter, the default remote test `r7520`, tree `e48f3307cc614a00`, passed 270 of 270 in 1:45. Both uu and bling ran 637 tests in each mode. Both x64 application type checks passed.

```sh
tmux new-session -d -c /tmp/ctk-cl-ret4-slots -s ret4-slots-offsets '(CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 84ba92f --no-supersede --suites cl/ret4-slots) > ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/20-offsets.log 2>&1; echo status=$? >> ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/20-offsets.log'
tmux new-session -d -c /tmp/ctk-cl-ret4-slots -s ret4-slots-protocol '(ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 84ba92f --no-supersede) > ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/20-protocol.log 2>&1; echo status=$? >> ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/20-protocol.log'
```

### What didn't work

An initial documentation search `rg -n 'condition.*slot|slot.*condition|DEFINE-CONDITION' apps/common-lisp/README.md apps/common-lisp/docs/*.md` returned `zsh:1: no matches found: apps/common-lisp/docs/*.md`. I changed it to `rg -n 'condition.*slot|slot.*condition|DEFINE-CONDITION' apps/common-lisp --glob '*.md'`.

For the deliberate fault I changed `if (order === layout.locals)` to `if (order === layout.locals || layout.size > 1)`. The linked Gate test failed as intended on tree `afe77ba39a12bc4e` after 16 s. Thirteen tests passed and three failed. I restored the original condition immediately.

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/52-slots.ts
tmux new-session -d -c /tmp/ctk-cl-ret4-slots -s ret4-slots-fault '(CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 84ba92f --no-supersede --suites cl/ret4-slots) > ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/20-fault.log 2>&1; echo status=$? >> ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/20-fault.log'
tail -70 /home/manuel/.cache/ctk-gate/gated/local-jobs/d1b2ba-j2/log
```

```text
Error: <string>:63: field index out of bounds
AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal:
actual: [ '(:BEFORE)', ':FIRST', '(:CHANGED)', ':LAST', '(:AFTER)', 'NIL' ],
expected: [ ':FIRST', '(:BEFORE)', '(:CHANGED)', ':LAST', '(:AFTER)', 'NIL' ],
```

### What I learned

The reentrant default test exposes a silent slot exchange. Testing a shorter obsolete record alone would only establish bounds safety.

### What was tricky to build

The name vector may be allocated before a callback in the constructor that replaces the definition. Keeping it in the active heap scope protects the exact creation order independently of changes to the registry.

### What warrants a second pair of eyes

On any condition edit I clear the derived layout map. This is simple and bounds retention. Unrelated edits can cause a previously current condition to take the historical name search. The profile's edit phase measures a related edit per constructor.

### What should be done in the future

Compare release after two edits to release at session close. Measure the full representation with unchanged repetitions.

### Code review instructions

Follow `Classes.access` for missing slots, unbound markers and NIL. Then inspect the condition header, historical offset and typed writes in `condition-classes.ts`. Check that structure reads return their value directly and structure unbinding reports its existing error.

### Technical details

The warm payload is 2 words for zero local values, 4 for one, and `3 + n` for n greater than one. In the latter case the first new record on a declaration adds `1 + n` words for a name vector, paid once per demanded order.


### Ownership observation after the restored check

I added `scripts/20-lifetime.mjs` to the linked suite. It reads the session's condition registry in the dedicated probe and asserts reachability of individual handles. The measured compiler and the timing driver have no instrumentation for this. The augmented suite on tree `47bd405618aaa718`, request `r7525`, passed both native hosts in 30 s.

```sh
tmux new-session -d -c /tmp/ctk-cl-ret4-slots -s ret4-slots-lifetime '(ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 84ba92f --no-supersede --suites cl/ret4-slots) > ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/20-lifetime.log 2>&1; echo status=$? >> ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/20-lifetime.log'
npm run -s gate -- unlink 52-slots.local.ts
for arch in x64 arm64; do ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r7525 cl/ret4-slots@$arch --tail 250 | sed -n "s/^.*| slots {/{\"gate\":\"r7525\",\"arch\":\"$arch\",/p"; done > ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/20-lifetime.jsonl && cat ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/20-lifetime.jsonl && sed -i 's/ *$//' ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/20-ret4-slots-fields.state.txt
```

On x64 the live word counts after definition, holding two instances, the first edit, the second edit, release and close were 3176, 3195, 3200, 3200, 3181, 3157. On ARM64 they were 3173, 3192, 3197, 3197, 3178, 3154. The two instances add fourteen words and their shared order five. The first edit retains a second five-word order. The old captured class value and the intermediate order both die while the first two objects are still live. After releasing the two objects and the original order, each host retains five more words than at definition time. One current layout with five effective fields stays live alongside eleven direct definitions, including the built-ins. The layout count and direct definition count both reach zero on session close. The remaining VM data includes the session world's interned objects. The complete records are in `sources/20-lifetime.jsonl`.

## Step 6 — Measure the selected representation twice

I measured the complete candidate twice against the original compiler and the declarations-only commit. The two four-slot conditions from step 5 illustrated a retention benefit. This run quantifies it for a batch and records the cost of a single-use order.

### Prompt Context

**User prompt** See step 1.

**Assistant interpretation** Report both wins and costs with enough information to replay the experiment independently.

**Inferred user intent** Keep one production implementation backed by concrete language and memory observations.

**Commit** `b5cc16f` — Share immutable local orders across conditions and remove the foreign slot adapter.

### What I did

The first candidate timing ran on uu as `r7528`, tree `a8909cc82b19e133`, job `j7529`, 21 seconds. Standard class publication at width eight took longer than expected, so I repeated the same workload in a fresh process. Request `r7530`, tree `1f23ebc4495fc18c`, job `j7531`, passed in 24 seconds. Each used CPU 15 with no other scheduled work in its L3 group. The state files include clock and neighboring CPU use. The measured node was v24.18.0.

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/92-slots-timing.ts && PATH="/tmp/ctk-cl-ret4-slots/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-ret4-slots/ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources tools/bench/uu.sh 20-ret4-slots-after; rc=$?; npm run -s gate -- unlink 92-slots-timing.local.ts; exit $rc
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/92-slots-timing.ts && PATH="/tmp/ctk-cl-ret4-slots/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-ret4-slots/ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources tools/bench/uu.sh 20-ret4-slots-after-repeat; rc=$?; npm run -s gate -- unlink 92-slots-timing.local.ts; exit $rc
sed -i 's/ *$//' ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/20-ret4-slots-after.state.txt && node ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/scripts/20-compare.mjs > ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/20-pairs.csv && wc -l ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/20-pairs.csv && cat ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/20-ret4-slots-after.state.txt
sed -i 's/ *$//' ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/20-ret4-slots-after-repeat.state.txt && node ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/scripts/20-compare.mjs > ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/20-pairs.csv && node ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/scripts/20-compare.mjs after-repeat > ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/20-pairs-repeat.csv && wc -l ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/20-pairs*.csv && cat ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/20-ret4-slots-after-repeat.state.txt
```

Each timing command ran in its own `tmux` session. The comparison commands read the saved files with no compiler invocation. I retained the two candidate runs independently. Every one of the 248 measurements in each run matched its baseline on source digest, Node release, family, width, operation, repetition, count and returned value. The `+` on revisions denotes a working tree containing additional ticket files. The measured runtime code and driver were committed before each full run.

### Why

A cold descriptor adds work each time a definition changes and only one instance is made. Many values of the same definition pay that cost only once. These are different workloads, so combining them would obscure the decision.

### What worked

Here are arena words after collecting at each boundary. First includes the descriptor if one is needed. Batch holds 256 more live objects. Residual counts only the extra words above the just-published class after all 257 handles have become unreachable.

| Locals | Baseline first | Candidate first | Baseline batch | Candidate batch | Residual candidate | Standard batch |
|---:|---:|---:|---:|---:|---:|---:|
| 0 | 2 | 2 | 512 | 512 | 0 | 1536 |
| 1 | 4 | 4 | 1024 | 1024 | 0 | 1792 |
| 4 | 10 | 12 | 2560 | 1792 | 5 | 2560 |
| 8 | 18 | 20 | 4608 | 2816 | 9 | 3584 |

Each condition batch allocates 256 objects and keeps 256. The first multi-local instance allocates two objects. At width four, 4,608 consecutive warm constructions allocate 32,256 words against 46,080 originally. At width eight they allocate 50,688 against 82,944. None of these 4,608 transient objects survives collection. A standard batch with supplied initargs allocates 768 objects, of which 512 survive until release. The original and declarations-only versions have identical per-phase arena allocation and retained-word deltas. Both candidate runs agree on all allocation, allocated-word, live-object and live-word deltas. Every standard allocation and retention delta agrees with baseline.

The timing table gives median elapsed ratios in the order declarations-only / full candidate / repeated full candidate. The denominator in all columns is the original implementation, matching each of the five warm rounds by ordinal. Below one means less elapsed time. Rows in `sources/20-pairs.csv` and `sources/20-pairs-repeat.csv` provide all individual ratios, ranges and median wall times in milliseconds including the separate first observations. The same baseline was reused for both candidate comparisons.

| Family | Locals | Publish | Construct | Edit, construct and read | Read | Write |
|---|---:|---:|---:|---:|---:|---:|
| condition | 0 | 1.01 / 1.03 / 1.03 | 1.05 / 1.05 / 1.04 | 0.98 / 0.89 / 0.89 | 0.86 / 0.80 / 0.80 | 0.82 / 0.78 / 0.77 |
| condition | 1 | 1.01 / 0.99 / 0.97 | 0.92 / 0.98 / 0.92 | 1.04 / 1.04 / 1.00 | 0.86 / 0.84 / 0.80 | 0.86 / 0.82 / 0.79 |
| condition | 4 | 1.06 / 1.06 / 1.03 | 0.83 / 0.82 / 0.79 | 1.04 / 1.04 / 1.01 | 0.82 / 0.79 / 0.75 | 0.82 / 0.78 / 0.76 |
| condition | 8 | 1.04 / 1.03 / 1.06 | 0.78 / 0.71 / 0.69 | 1.07 / 1.05 / 1.04 | 0.81 / 0.74 / 0.69 | 0.78 / 0.70 / 0.66 |
| standard | 0 | 0.80 / 0.88 / 0.89 | 0.97 / 0.97 / 0.95 | 1.11 / 1.01 / 0.99 | 1.02 / 1.05 / 0.99 | 1.03 / 1.04 / 0.98 |
| standard | 1 | 0.96 / 0.97 / 1.02 | 0.95 / 0.96 / 0.94 | 1.01 / 1.02 / 1.00 | 0.97 / 1.02 / 0.98 | 0.98 / 1.00 / 0.99 |
| standard | 4 | 0.94 / 1.12 / 1.03 | 1.02 / 1.05 / 1.05 | 0.96 / 0.96 / 0.98 | 0.99 / 1.02 / 0.98 | 1.00 / 1.00 / 0.97 |
| standard | 8 | 0.97 / 1.15 / 1.09 | 1.00 / 1.06 / 1.02 | 0.97 / 0.98 / 0.97 | 0.99 / 1.00 / 0.96 | 0.98 / 0.98 / 0.97 |

### What didn't work

Wide edits adding just one condition per publication pay the extra order allocation each time. For 1,024 edits at width eight, arena use rose from 40,960 allocations and 138,240 allocated words to 41,984 allocations and 140,288 words. No additional words survived that phase. Median elapsed ratios were 1.05 and 1.04. For width zero the single-process construction ratios spanned 0.88–1.27 in the first run. The sign of that change is uncertain.

Standard publication for eight locals took 1.11–1.20 times the baseline per pair in the first candidate run, and 1.03–1.21 in the second. The declarations-only range was 0.90–1.05. Standard construction at width four was also slower in both candidate runs, with a median of 1.05. The difference from the declarations-only commit includes session wiring and slot access selection. The underlying standard layout builder is unchanged between those two versions. The timings do not isolate the cause.

Two command details came up during preparation. `git diff --cached --check` reported `04-slots-diary.md:375: new blank line at EOF.` I removed that blank before committing. An early `head -3 ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/20-ret4-slots-after.state.txt` returned `No such file or directory` while the job was still running. I read the completed file after Gate returned.

### What I learned

For k constructed conditions with n greater than one, the arena savings on one order are `k * (n - 1) - (n + 1)` words. Two instances already save words for n equal to four or eight. For n equal to two, four instances are needed to save one word. The direct zero- and one-slot cases keep the old size. The current vector remains live between uses until an edit or session close.

### What was tricky to build

Using the intermediate commit avoids conflating the benefit of the declaration fold with all later changes. At width eight, candidate read and write times divided by declarations-only times had paired medians 0.91 and 0.89 in the first measurement and 0.84 and 0.85 in the repeat. The comparison includes removing a layer of slot delegation. The arena result follows directly from the payload and descriptor counts.

### What warrants a second pair of eyes

A reviewer should inspect standard class publication costs in the integrated compiler. These measurements used separate processes in a fixed order and give no process-randomized confidence interval. The full baseline was measured once. The ticket's `20-lifetime` test checks host registry counts and live heap handles. JavaScript object sizes and copied bytes were not measured.

### What should be done in the future

The coordinator is comparing the combined compiler on this same script and running the historical conformance campaign. An integrated run labelled `20-ret4-slots-integrated` can be summarized with `node ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/scripts/20-compare.mjs integrated`.

### Code review instructions

Use `2461eb5` for the original runtime with the calibrated driver, `4692af4` for declarations-only and `b5cc16f` for the selected layout. Compare `git diff 84ba92f..2461eb5 -- apps/common-lisp/src` and `git diff 2461eb5..b5cc16f -- ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/scripts/20-slots.mjs ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/scripts/20-slots.sh` to verify those parts stayed fixed. Only the full candidate's linked Gate suite inspects its order registry. Use the matching commit's own test suite when replaying older candidates. The production change is 222 additions and 228 deletions across six files from `84ba92f`.

### Technical details

I kept the shared immutable order for the retained-word reduction, the improvements in repeated condition accesses, and the observed release of obsolete declarations. A separate standard record and vector for every condition would increase the arena cost for small cases. The simpler declarations-only variant preserves the original per-object names and already improves steady accesses. It cannot deliver the observed arena reduction at width four or eight.

The CSV columns ending in `_min`, `_median` and `_max` summarize ratios for one phase and width. Columns ending in a round number record the underlying division. Raw JSONL includes source signatures, caller counts, checksums, allocations, collected live objects, explicit post-operation collection times and absolute arena totals. The measured timing excludes these explicit collections. Heap activity inside the operation remains included. Raw results for the successful sizing pilot, original runtime, intermediate implementation and both runs of the selected implementation remain in this ticket. After recording the commands and failures I removed my temporary session transcripts and the incomplete first pilot.

The ten related source and script references resolve from this diary. Both `docmgr validate frontmatter --doc ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/log/04-slots-diary.md` and `docmgr doctor --ticket CTK-CL-RET4 --stale-after 30` passed. I also checked `git diff --check 84ba92f..HEAD` and unlinked both ticket suites after use.
