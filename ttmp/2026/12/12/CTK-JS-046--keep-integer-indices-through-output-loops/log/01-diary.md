---
Title: Diary
Ticket: CTK-JS-046
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Recover a checked integer loop counter for direct keyed access while preserving overflow and bailout semantics.
LastUpdated: 2026-12-12T20:24:54.336073101-05:00
WhatFor: Profile-guided numeric representation selection in the JS frontend.
WhenToUse: When investigating repeated tagging and numeric conversions on loop back edges.
---

# Diary

## Step 1 — Trace the integer fact through the predecessor blocks

I inspected the retained CTK-JS-044 graph before changing the compiler. The counter's preheader is a parameter of an earlier loop. Its only surviving input in the profiled graph is an integer widened to a double. The checked increment supplies the other input to the hot loop.

### Prompt Context

**User prompt (verbatim)** “ok, create all 3 tickets with design doc, and ten implement them, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)  .”

**Additional user instructions (verbatim)** “you can use subagents if you want” and “after each ticket,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
 Commit and push the bsidian vault when done (go-go-parc vault).”

**Assistant interpretation** I own the middle ticket's design, implementation and focused test. The coordinator handles builds, benchmarks, final verification and publication.

**Inferred user intent** Improve the general compiler's loop representation and verify the effect on the measured renderer.

### What I did

- Read the 044 Ign and TJS operations for `flushSubtree` from `capture/c/stages.json.gz` with Python gzip and json, restricting output to the relevant offsets and incoming jumps.
- Inspected `numbers.ts`, `narrow.ts`, `retype.ts`, `virtual.ts`, `inline.ts`, `tjs.ts` and `whole.ts`. Checked toolkit builder and edge mutation APIs against the guide.
- Wrote the design before touching compiler code or tests.

### Why

The checked numeric increment was already present. The static number analysis must account for unobserved paths. TJS after speculative simplification has stronger evidence on the remaining edges.

### What worked

The recorded graph exposed `b171 → b250(%7)` and `called → b250(%166)`. The latter argument is a widening of `checked_float64_to_int32`. The former is a forwarded widening of zero.

### What didn't work

No command failures. An immediate-producer match would miss the forwarded entry argument, so the design includes that case.

### What I learned

The runtime callback is already inlined and its invocation must precede the overflow guard. An integer key is already supported by the JS frontend's keyed load and store lowering.

### What was tricky to build

An earlier loop contributes the initial index. Its cold path leaves through a bailout. The static graph and the later speculative graph therefore have different possible incoming values.

### What warrants a second pair of eyes

Check that resume entries never change their argument contract and that the overflow path reconstructs the full sum.

### What should be done in the future

Implement after the other tickets' designs are ready. Verify the generated hot key and integer recurrence against the same output workload.

### Code review instructions

Read design section 2, then `retype.ts`, `whole.ts:2073–2085` and the retained 044 graph.

### Technical details

The starting revision is `61e0f96`. No builds or test jobs launched here. The measured 7.35% is the self cost of the entire function.
