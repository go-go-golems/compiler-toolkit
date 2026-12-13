---
Title: Diary
Ticket: CTK-JS-046
Status: complete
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

## Step 2 — Recover the counter at the header and preserve the checked exit

I added a rule before local retyping in `apps/js/src/retype.ts` and a focused TJS graph in `apps/js/test/induction.test.ts`. It handles a forwarded initial value and deliberately includes a second incoming edge in the negative cases. The implementation is ready for the coordinator's validation.

### Prompt Context

**User prompt** See step 1.

**Assistant interpretation** Treat an integer checked after increment as an integer on the next iteration, while preserving the full numeric value and program state when a check fails.

**Inferred user intent** Address the conversion sequence in the observed output loop and other programs with the same structure.

**Commit (design)** `2ef9273` — “CTK-JS-045: design fresh array initialization and CTK-JS-046 loop retyping”.

### What I did

- Read the feature-test playbook, the toolkit guide on block arguments and edge mutation, and the existing `simplify` and `sinkStates` implementations. The retained profile shows a direct arithmetic result guard, followed by the exact widening of its integer result.
- Added `integerIndices`. It recognizes checked double addition or subtraction with a signed integer constant and an indexed use of the same header parameter. Each incoming edge must derive from an explicit `int32_to_float64`, possibly forwarded through a chain of single-edge block parameters. A visited set terminates cycles. Resume entries, cold blocks and OSR versions are excluded.
- Replaced the incoming operands with their exact signed integer sources, changed the header representation and restored an exact double view for other users. Keyed accesses take the integer operand. The original conversion guard becomes a checked arithmetic operation at the same position. Existing state sinking can reconstruct the exact sum in the continuation.
- Added one graph fixture with an optional heap read and executable arithmetic path. It checks an integer key, completion for a fractional limit, overflow at the signed boundary with the original value passed for resumption, and rejection of fractional and negative-zero seeds carried over another edge.
- Ran `git diff --check -- apps/js/src/retype.ts`. The coordinator owns compilation, all test invocations and benchmark runs.

### Why

Changing `numberTypes` would require excluding paths that are still present when it runs. The retyping pass sees the graph after speculative exits and can use the already established integer fact. The array access lowering is already able to consume it.

### What worked

The toolkit provides block parameters, `ARG_REP`, `setEdge`, `setArg` and `replaceWith`. No shared toolkit or Mid edits were needed. The whitespace check passed. Validation of the changed execution remains pending at this checkpoint.

### What didn't work

Source searches for example tests guessed filenames that do not exist. `sed -n '1,88p' apps/js/test/osr.test.ts` printed `sed: can't read apps/js/test/osr.test.ts: No such file or directory`. `sed -n '1,140p' apps/js/test/iteration.test.ts`, `sed -n '1,95p' apps/js/test/ssr-output.test.ts` and `sed -n '1,110p' apps/js/src/front/index.ts` produced the same diagnostic for their respective paths. The relevant examples were `test/map-effects.test.ts` and `test/retype.test.ts`. The public JS entry point is `src/index.ts`.

### What I learned

The toolkit deduplicates predecessor blocks. A conditional can still carry two different values to one destination. The proof inspects actual edges and rejects a forwarded parameter with more than one possible input.

### What was tricky to build

A guard can overflow after an effectful callback. Moving the guard earlier would change the order of observable effects. The original exact double sum is retained for bailout uses and existing sinking places the reconstruction on the cold path where legal. The edge updates precede changes to other operand uses so that neighboring slots sharing a terminator retain their proper representation.

### What warrants a second pair of eyes

Review whether all incoming sources dominate the selected edges, including a preheader's forwarded value. The test's keyed access is checked structurally because TJS provides no host evaluator for `keyed_load`. The actual workload exercises it in native code.

### What should be done in the future

Compare the optimized key and back edge with the retained profile. Inspect an unexpected guard failure before drawing conclusions from instruction counts or timing.

### Code review instructions

Start in `integerIndices` and `sinkStates` in `src/retype.ts`. Check `test/induction.test.ts` against the graph in design section 2. The coordinator will record test and benchmark commands here.

### Technical details

The rule changes a proven integer representation only. Bounds and presence checks, callback execution, the double loop limit, ordinary double consumers and existing generic resume entries remain in place.

## Step 3 — Check the arithmetic and measure the real loop

The coordinator validated 3f0f06c on its own committed frontend snapshot. The TJS counter at offset 269 is now an int32 and offset 283 sends an int32 to the header. The TJS still includes recovery arithmetic for the overflow case.

### Prompt Context

See step 1. The decision depends on the actual selected SSR workload and the observable state when a guard fails.

### What I did

Ran `batch bash "$A/scripts/03-focused.sh" 3f0f06c apps/js/test/induction.test.ts` and `batch bash "$A/scripts/01-count.sh" 3f0f06c "$B"`. Here A and B are the 045 and 046 ticket directories. Inspected the captured operands and checked types with the combined worktree.

### Why

A correct synthetic recurrence alone would not show whether inlining produced a matching entry in flushSubtree. The native workload closes that gap.

### What worked

Both focused cases passed. The 200-render run returned `51078 891038458`, the same result as Node. Instruction references dropped from 8,217,079,667 to 8,131,401,067. The back edge, load and overflow check all use integer values.

### What didn't work

`batch node node_modules/typescript/bin/tsc --noEmit -p apps/js/tsconfig.json` reported `error TS2345: Argument of type '"keyed_load"' is not assignable to parameter of type 'OpNames<…>'` at induction.test.ts:39 and similarly for checked_int32_add and checked_float64_to_int32. TJS registers these operations dynamically. Annotated the test function as `Fn<any>`, matching retype.ts. The same command passed after the parallel 047 typing fix.

### What I learned

The instruction reduction was 1.04% of the whole program. The 7.35% attributed to the enclosing function in 044 included required string construction and safety checks.

### What was tricky to build

A site can still have a floating-point addition in the resume block. Check its block and its consumer, not just whether the op occurs anywhere.

### What warrants a second pair of eyes

Check the mutation of all incoming edges, and the treatment of implicit resume arguments.

### What should be done in the future

Publish the detailed report and preserve the cumulative baseline for 047.

### Code review instructions

Compare the operation lists in 045 and 046 sources/count.json at 269, 280 and 283.

### Technical details

The post-capture change here only annotates the test. The JS compiler in the measurement is exactly 3f0f06c.

## Step 4 — Verify with internal checks and publish the article

The full project report now accompanies the compiler and its evidence. The article distinguishes the common integer update from recovery work at the same source position.

### Prompt Context

See step 1 and the request to publish each technical deep dive in go-go-parc.

### What I did

Validated `6c780cc`'s typed test on the combined source using `batch env TK_CHECKS=1 node --conditions=ctk-source --test --test-concurrency=1 --test-name-pattern='a checked counter|fractional or negative-zero|an inlined int32 sum' apps/js/test/induction.test.ts apps/js/test/retype.test.ts`. Wrote the article in design-doc/02, compared its rendered copy to the vault file and pushed vault commit `273e6f7`.

### Why

The extra graph verification targets the representation edits and the pre-existing rule for sinking overflow state. The article explains the remaining wide comparison separately.

### What worked

Three selected tests passed under internal checks. Only the intended report was committed in the vault.

### What didn't work

No new validation failures. Verified support for `cp --update=none` before copying to an absent destination.

### What I learned

The returning argument now carries the integer while `resume22.s4` still contains the wide calculation. An opcode count without block identities would miss that distinction.

### What was tricky to build

The 33-instruction normalization divides the whole-program difference by loop trips. The report identifies it as an estimate.

### What warrants a second pair of eyes

Confirm the cost denominator is the 045 snapshot, not the earlier baseline.

### What should be done in the future

Consider more general entry proofs only for additional measured loops.

### Code review instructions

Read design-doc/02 and inspect the two count files. The exact code and test revisions are `3f0f06c` and `6c780cc`.

### Technical details

The vault article is under Projects/2026/12/12. Compiler commits remain local.
