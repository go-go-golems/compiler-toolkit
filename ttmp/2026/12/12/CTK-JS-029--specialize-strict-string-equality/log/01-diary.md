---
Title: Diary
Ticket: CTK-JS-029
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T13:02:58.837930812-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — Establish the comparison contract

I published the profiling report before starting the compiler change. The vault commit is 3d82f0f on go-go-parc main. The new ticket starts from dfee823 with native cost attribution available.

### Prompt Context

**User prompts (verbatim)**

> ok, first,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault) about the work on trace-repl / perf / etc...
>
> then continue, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> when done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

> (for CTK-Js-029, stop after that and its vault report, and show me benchmark numbers)

**Assistant interpretation** Complete only CTK-JS-029 and publish a second report on the result.

**Inferred user intent** Use the native measurements to improve strict comparisons, with an actual benchmark against Node.

### What I did

Published a new dated note after checking the saved trace, the profile and the vault's earlier CTK notes. Read image.ts, profile.ts, whole.ts, tjs.ts and strings.rtq. Designed the guard in design-doc/01.

### Why

A quick pointer comparison for arbitrary strings is incorrect. An early runtime branch already penalized some callers. Aim to remove the outer helper call where a canonical literal and a checked dynamic value permit it.

### What worked

The vault push advanced origin/main from 7cabb6e to 3d82f0f. Existing unrelated untracked research files stayed untouched. The type proof for the literal follows from Image.string and the empty string root.

### What didn't work

The vault check for AGENT* returned “no matches found”. Used the vault skill and the neighboring project reports. No publication error.

### What I learned

A profile's string bit does not distinguish a concatenation from a canonical literal. Failed assumptions can resume the existing generic comparison.

### What was tricky to build

A later operation may be reached through a branch that skipped the first test. Reuse needs dominance and value identity.

### What warrants a second pair of eyes

Check that a small integer is rejected before map access and that the bailout precedes comparison without repeating prior effects.

### What should be done in the future

Measure the current ticket and stop after its vault report.

### Code review instructions

Compare the design with CTK-JS-028 sources/switch.json and CTK-JS-027 sources/hotspots.tsv.

### Technical details

The existing timing baseline r4699 is 1,639.68 ms for CTK and 343.81 ms for Node. It precedes the opt-in profiling changes. No timing of a profiled Callgrind process is used.

The initial `batch node --conditions=ctk-source --stack-size=4000 --test apps/js/test/string-equality.test.ts` failed as expected at line 35 with “0 !== 1”. The compiler emits no internalized string check before this change. This is a code-shape failure, not a language semantics failure.

## Step 2 — Specialize literal comparisons in speculative code

I implemented the checked operand and identity comparison after the test checkpoint e4cba72. The native test now passes, including a path that never ran the first comparison and a dynamically assembled equal string.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Share guards across eligible literal comparisons with the existing bailout protocol.

**Inferred user intent** Remove dispatch at the callers without slowing down every strict equality operation in the runtime.

### What I did

- Added check_internalized_string and string_identity to tjs. Marked both as neutral in maps.ts and safe in virtual.ts. Neither mutates a map or calls JavaScript.
- In whole.ts, require slowBails and strict_eq feedback containing only strings. Check either literal position. Store per-operand checked values with their ign blocks. Use the toolkit's dominator analysis lazily.
- In mid, reject small integers before dereferencing x. Accept either internalized string map, using one bailout state before the comparison. Return the original tagged operand. Lower identity to compareTagged.
- Checked the test also asserts the exact guarded value feeds all three comparisons.

### Why

A guard at the first use avoids executing the check on paths that never compare. Sharing the checked SSA result makes the dependency explicit to later passes. Numeric equality and the generic region stay unchanged.

### What worked

The original focused test passed with checks off. After the stronger assertion, `batch env TK_CHECKS=1 node --conditions=ctk-source --stack-size=4000 --test apps/js/test/string-equality.test.ts` passed one native test. The fixture includes a two-byte literal, the empty root, dynamic text, a small integer, null and a visit counter.

### What didn't work

`node_modules/.bin/tsc -p apps/js --pretty false` initially returned TS2367 at string-equality.test.ts lines 35 and 36, “This comparison appears to be unintentional” for the two new names. The inferred op-name union omits fragment definitions. Used the toolkit AnyValue type when inspecting the IR and reran the type-check without diagnostics. An exploratory glob for apps/js/test/*inline* reported “no matches found”. I searched all test sources instead.

### What I learned

The profile already represents the union of operand kinds at a slot. An exclusively string slot is sufficient to choose speculation. Only the runtime check permits pointer identity.

### What was tricky to build

The two failure branches represent one semantic guard. The first participates in forced bailout selection and the second reuses its state. Dominance is checked in the original function because the speculative blocks are still being constructed. Widened versions and the generic region cannot use these checks.

### What warrants a second pair of eyes

A call that mostly receives noncanonical strings may repeatedly take the generic path. The first comparison then governs the remainder of that invocation. Check real call counts before drawing a performance conclusion.

### What should be done in the future

Measure the requested React workload and record any residual comparison costs.

### Code review instructions

Start with stringSite and checkedString in apps/js/src/whole.ts and follow their two tjs operations to the mid lowering in the same file.

### Technical details

The compiler can compare against a canonical literal on either side because both operands have already been evaluated and strict equality performs no coercion.
