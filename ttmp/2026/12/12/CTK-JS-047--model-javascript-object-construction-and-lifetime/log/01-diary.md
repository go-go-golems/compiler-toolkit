---
Title: Diary
Ticket: CTK-JS-047
Status: complete
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Implementation decisions, evidence and validation of property construction specialization.
LastUpdated: 2026-12-12T20:24:58.23404582-05:00
WhatFor: Review the construction pass and its runtime requirements.
WhenToUse: When reproducing CTK-JS-047.
---

# Diary

## Step 1 — Identify the exact destination operations and design their guards

I started at `61e0f96` after the profiling investigation. I checked which values survive from allocation to the megamorphic writes in the selected compiler. The hot region retains both the fresh object and the identity of the copied key.

### Prompt Context

**User prompt (verbatim)** “ok, create all 3 tickets with design doc, and ten implement them, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)  .”

“you can use subagents if you want”

“after each ticket,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
 Commit and push the bsidian vault when done (go-go-parc vault).”

**Assistant interpretation** This ticket is the construction and lifetime IR, the third of the three. The coordinator handles benchmark runs and vault publication.

**Inferred user intent** Use measured evidence to improve the JS frontend while retaining reusable shared compiler infrastructure.

### What I did

I inspected CTK-JS-044's retained `capture/c/stages.json.gz` with Python's gzip and json readers, the `exports.createElement` call counts, and the shapes of its TJS values. I traced named and computed stores through whole.ts, ics.ts and runtime/ics.rtq. I checked the local IR definitions in ssr-props.ts, iteration.ts and virtual.ts. I sampled the actual driver key hashes with a transcription of strings.rtq's ComputeHashField.

### Why

A field proof for a source does not prove the destination slot. A first assignment to an empty object at a dynamic site can have different keys for identical receiver maps. Existing map-only named caches cannot safely handle this alone.

### What worked

The retained TJS supplies `%16 = empty_object`, `%520 = iteration_load %6, %51, %518` and `JSSetKeyed %16, %51, %520`. The two named writes use that exact destination. The generic resume copies use different parameters. The prototype epoch and double handler machinery already exists.

### What didn't work

My first `python3 -` dump used `o.get('site','').split('@')` on a null site. It raised `AttributeError: 'NoneType' object has no attribute 'split'`. I used `(o.get('site') or '').split('@')` instead. No compilation or test has run.

### What I learned

A transition already has a reference to the exact added name through the new map. A checked dynamic hit can use it without adding a new tagged word or a new GC root mechanism.

### What was tricky to build

The unobserved literal prefix from JS-036 and guarded dynamic assignments have different escape conditions. The latter can invoke a setter and must preserve the object's identity. Separate those proofs in a shared construction vocabulary.

### What warrants a second pair of eyes

Review reentrancy of setters, changes to prototype epochs, wrong-key collisions at the same old map and representations of numeric fields.

### What should be done in the future

Implement after the three designs are ready. Coordinate changes to whole.ts with the other tickets and compare the result against the preceding build.

### Code review instructions

Read design-doc/01, then virtual.ts's use classification and StoreICHit, StoreICMiss and TransitionHandler in runtime/ics.rtq. Check the retained source and destination sites in JS-044.

### Technical details

Nine distinct copied names in the driver occupied four of four hash buckets and eight of sixteen. A collision must preserve full assignment semantics.

## Step 2 — Project construction assignments and retain the existing map and GC machinery

The compiler now identifies a copy at a real store using a source expression from the iteration graph. Its value stays at the original location, so a getter can still throw or mutate the prototype before assignment. I kept static field reasoning in the same JS frontend module and left reconstruction across bailout edges in the existing virtual-object pass.

### Prompt Context

**User prompt** See step 1. **Assistant interpretation** Implement the shape-aware destination optimization and explain how it composes with the other frontend passes. **Inferred user intent** Keep object lifetime and property semantics explicit where the JS compiler can use them.

**Commit (design)** `24da35e` recorded the plan. The coordinator owns the implementation commit, including the matching integration in whole.ts. The preceding compiler checkpoint is `3f0f06c`.

### What I did

- Replaced `ssr-props.ts` with `construction.ts`. The local graph keeps `fresh`, `define` and `read`, and introduces `materialize`, `indexed`, `assign` and `copy`. A shared use classifier in the JS frontend now expresses which ordinary operations an unobserved prefix and the existing virtual-object pass can consider.
- Kept physical assignments at their original TJS sites. The graph represents each loaded value and each distinct source or destination key by parameters. Its matching rule requires the same key twice. Projection rechecks the actual key identities and verifies the graph. An eligible computed copy lowers through `construction_store`. Constant-name writes on that destination take the preexisting named cache.
- Added `ConstructionStore` to `apps/js/runtime/ics.rtq`. Entries reuse the feedback vector, including its normal tracing and clearing of generalized double fields. A transition stores the actual target map. The final descriptor on that map supplies the name used to reject a collision before trying `StoreICHit`. Both the named and dynamic code share the same miss logic in `UpdateStoreIC`.
- Wrote `apps/js/test/construction.test.ts`. Its shape diversity exceeds the profile's receiver limit and includes two distinct names sharing the same low four hash bits. It also exercises key skipping, a numeric key, double generalization, inherited setters, a getter, throwing assignment and object publication.
- Sent the exact integration points and validation request to the coordinator. The compiler enables the optimization as part of the existing iteration selection, with a separate count. The private prefix pass can still run separately.

### Why

The destination in an iteration copy has no stable final static layout. A compact dynamic transition check can specialize each addition independently. A fixed offset learned from the source would fail when skipped keys change the destination positions. A general lifetime transformation at this late stage would also need to reconstruct the exception and bailout state already maintained by TJS.

### What worked

Static inspection of `whole.ts` confirmed that the coordinator reserved one entry range per selected operation in the image vector and passed the destination, key, value, vector, index and count in the same order as the runtime signature. A dynamic site uses the square of the existing per-site polymorphism bound. Named sites reuse the existing bound and one inline entry.

### What didn't work

No additional diagnostic during implementation. The observation that `tags` and `title` collide in the first layout is intentional test coverage. Performance under collisions still requires a real workload observation. Build and native checks are coordinated centrally.

### What I learned

`StoreICMiss` starts by trying an ordinary, static-name hit. Calling it directly on a dynamic key collision would apply a valid transition for the wrong property. Factoring out the miss-only logic lets the dynamic path reject that case while reusing every semantic check.

### What was tricky to build

An assignment can execute an inherited setter. That makes the destination a potentially published object. Restricting replacements to calls already permitted to run JavaScript by `allowsReturningCall` preserves the preceding map analysis. The IR carries a real object throughout the copy, even when a later key has the same name. Named store replacement also requires that nobody reads the original call's result.

### What warrants a second pair of eyes

Review calls across collection during representation changes, equal-map wrong-name collisions, strict assignment and the object a setter retains. Check that the runtime uses only transition entries for the computed cache. A cached own-field update would have no target descriptor to validate.

### What should be done in the future

Measure against the preceding compiler checkpoint. Keep collision-policy alternatives conditional on a measurable cost. Record the focused test and workload results at the coordinator's validation milestone.

### Code review instructions

Read `constructionUse` and `selectAssignments` in construction.ts, then `ConstructionStore` in ics.rtq. Compare the miss logic to `StoreICMiss` before this change. Confirm that virtual.ts still rejects unknown uses and rebuilds real objects at resume points, and that whole.ts lowers the new operator using its own vector range.

### Technical details

A power-of-two capacity of sixteen entries at 32 bytes each is 512 bytes for a selected computed site. All copies remain ordinary JavaScript assignments and caller exception edges retain their original order. Getter effects execute before every assignment. The map of the destination is checked after those effects.

## Step 3 — Integrate the dependent pass and check the runtime

The coordinator integrated the construction graph just after iteration in compileWhole. This ensures that iteration_load exposes the key and copied value before the destination sites are selected. The experiment reports a separate selection count. No new user option is needed.

### Prompt Context

See step 1. Integrate the local graph into the same configuration as the previous two steps.

### What I did

In whole.ts added feedback-vector reservation, lowering to ConstructionStore, and an entry in IC_MISS_HANDLERS to keep that helper out of common inline expansions. Updated the reporting type and registered the pass only when iteration and inline caches are active.

### Why

The helper needs storage distinct from adjacent named sites. The graph requires the source proof that iteration creates. Its effect, fallback and position belong to the individual store.

### What worked

`batch env TMPDIR=$A/scripts/work node --conditions=ctk-source --test --test-concurrency=1 apps/js/test/literal-init.test.ts apps/js/test/construction.test.ts` passed both cases. A denotes the 045 ticket. The second test exercised collisions, prototype changes and setter exceptions under native execution.

### What didn't work

`batch node node_modules/typescript/bin/tsc --noEmit -p apps/js/tsconfig.json` reported `apps/js/src/construction.ts(162,58): error TS2345: Argument of type '"empty_object"' is not assignable to parameter of type 'OpNames<…>'`. Iterate over the existing AnyValue view and test the kind there because TJS extends its operation set dynamically. Fixed the 046 test at the same time. The same type check passed.

### What I learned

The copied result can be observed by a setter. Assignment selection has to preserve the original effects even after a clean initialization prefix ends.

### What was tricky to build

ConstructionStore must skip a named cache's ordinary map-only lookup after a collision. Its key check precedes reuse of StoreICHit. Only the shared miss and update logic can safely be reused after a key mismatch.

### What warrants a second pair of eyes

Check the width of each reserved feedback range and the handler proofs for inherited properties.

### What should be done in the future

Measure the committed frontend beside 046. Distinguish source projection counts from executed calls.

### Code review instructions

Trace compileWhole to selectConstruction and then ConstructionStore. Read the regression case and verify that the error path remains a returning JS call with its exception test.

### Technical details

The benchmark uses the same iteration option, the same bundle and the same profile as the 045 and 046 snapshots.

## Step 4 — Measure the projected writes and make the hash table size explicit

**Commit (code)** 311a698. The 200-render instruction count fell by 201,259,098. A review of the sizing decision found that tying the mask width to named polymorphism would let a future named-cache change silently alter the dynamic site's hashing.

### Prompt Context

See step 1. Verify the outcome for the optimized application as well as the isolated test.

### What I did

Ran `batch bash "$A/scripts/01-count.sh" 311a698 "$C"` with the 045 script and 047 destination. Inspected source sites 107, 111, 144, 186 and 201. Recomputed the static low bits from `ComputeHashField` for all names in the driver. Checked in the small table and named the independent power-of-two constant COPY_SLOTS.

### Why

The dynamic table uses a mask. Ordinary named inline caches count receiver variants. Those two parameters have different purposes. The original square of four and the explicit sixteen reserve exactly the same number of entries.

### What worked

The workload matched Node. The pass selected six stores in the compiler graph. At 111 the measured assignment split into 360,800 construction calls and 40,000 general calls. For named assignments the direct StoreICMiss count reached 120,402 across the two sites. This is not necessarily the number of uncached assignments.

### What didn't work

The first static sample reported nine names and eight occupied slots at width sixteen. It omitted the outer page argument `items`. Including that argument gave ten and nine. The corrected design and sources/key-slots.tsv distinguish the sample from an executed hit-rate measurement. No further command failures.

### What I learned

The direct computed-key call accounts for only part of the instruction improvement. The named sites are important. Ordinary array work at 186 is unchanged. Do not add inline helper deltas to the total and count them again.

### What was tricky to build

The second named path spends most calls outside the inline first entry. The existing helper probes the remaining entries. Interpreting its name as proof of an uncached transition would be incorrect.

### What warrants a second pair of eyes

Review the collision test and the assumption that sixteen slots is a sensible memory cost for other iteration copies. The existing hash sample is a justification for this workload only.

### What should be done in the future

Study measured collision and transition frequencies before changing the replacement policy.

### Code review instructions

Read the two 046/047 count files side by side and the static key table. An isolated native check after the sizing clarification used `batch env TMPDIR=<absolute 045 scripts/work> node --conditions=ctk-source --test --test-concurrency=1 --test-name-pattern='copies guard|enumeration rechecks' apps/js/test/construction.test.ts apps/js/test/ssr-enumeration.test.ts`. Both tests passed.

### Technical details

Whole-program instructions were 8,131,401,067 before and 7,930,141,969 after. The static bucket counts for 4, 8, 16 and 32 entries are 4, 7, 9 and 9.

## Step 5 — Publish the measured construction result and close the series

The report connects the local construction graph to TJS and the runtime using the same source sites that motivated the work. I verified the figures from the stored site counters before publication.

### Prompt Context

See step 1. The follow-up status question was “so 045 - 047 aar done?” I distinguished the completed implementation and focused validation from publication work still underway.

### What I did

Wrote design-doc/02. Verified the grouped costs in Python from the three sources/count.json files and the occupied slot counts from key-slots.tsv. Prepared the project report in the dated go-go-parc project directory. Compared it with the intended file, committed only this note and pushed the vault as `77f82cd`.

### Why

A setter cannot be eliminated just because an object started out private. The article distinguishes private fields, materialized assignment and the lifetime decision. Keeping these decisions separate made the differences in helper traffic interpretable.

### What worked

At offset 111 inclusive direct helper cost fell from 293,781,334 Ir to 266,933,941 Ir. At 144 and 201 the totals were 204,353,487 and 16,743,889. The latter figure excludes work now done inline. The checksums matched Node in all three 200-render runs. The vault accepted all three pushes.

### What didn't work

No new command failures. The instruction measurements do not determine a runtime ratio. No additional timing or full test request was made in this step.

### What I learned

The contribution of the later fixed-name sites was substantial. A call to StoreICMiss can still find a valid entry after the inline first probe, so direct helper counts do not yield the actual cache miss rate.

### What was tricky to build

The deployment had to preserve unrelated vault files. Each push stages the one dated article and uses `git commit --only`. The compiler repository remains local.

### What warrants a second pair of eyes

Review dynamic key identity before the shared hit path and the runtime's prototype-epoch validation. A normal setter and a setter that publishes its receiver have the same need for correct receiver identity.

### What should be done in the future

Keep the 200-render input as an integration case. Consider a separate inquiry into array writes to holes at 186. No design for that feature is included in this series.

### Code review instructions

Read all three design-doc/02 articles. The corresponding go-go-parc commits are ce12e3b, 273e6f7 and 77f82cd. Implementation commits daf85f2, 3f0f06c and 311a698 identify the measured snapshots. A later sizing clarification is 40b079f.

### Technical details

The baseline recorded 8,443,798,867 instruction references. The combined snapshot recorded 7,930,141,969. This is a 6.08% reduction in simulated Ir. It is not a wall-clock measurement.
