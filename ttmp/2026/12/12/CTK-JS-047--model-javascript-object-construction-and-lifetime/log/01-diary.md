---
Title: Diary
Ticket: CTK-JS-047
Status: active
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
