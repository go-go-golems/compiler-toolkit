---
Title: Strings diary
Ticket: CTK-CL-011
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-14T23:50:26.151569435-05:00
WhatFor: ""
WhenToUse: ""
---

# Strings diary

## Step 1: Reconcile the missing text procedures

The first VM replay revealed a substantial character and string gap. The amendment to CTK-CL-011 requests the closed source compiler's text semantics in the live world. I am responsible for string primitives, their tests and a bounded string allocator. The coordinator owns source-level place expansion and keyword handling, while the primitive registry owner handles arity and integration.

### Prompt Context

**User prompt (verbatim):**

> ok, create an umbrella docmgr ticket that keeps track of the overall roadmap (and allows us to adjust it down the line), and then create the tickets you have here (or at least enough to be reasonably certain they are the right ones), and Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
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

**Assistant interpretation:** Reuse the existing comparison table and cover the complete CL-006 character and string domain in the interactive world.

**Inferred user intent:** Verify that a new compiler architecture preserves earlier supported behavior.

### What I did

- Reviewed `src/text.ts` and `src/text-forms.ts` before implementation, then read `test/text.test.ts`, the updated implementation guide, the heap and primitive registry.
- Reviewed `/home/manuel/.cache/ctk-gate/gated/local-jobs/698082-j2/log`. The baseline showed 275 matches across 435 selected cases. The text failures included absent predicates, conversions, comparisons and constructors, together with two invocations of STRING= that used keywords.
- Confirmed the Common Lisp HyperSpec entries for [string comparisons](https://www.lispworks.com/documentation/HyperSpec/Body/f_stgeq_.htm), [character comparisons](https://www.lispworks.com/documentation/HyperSpec/Body/f_chareq.htm) and [MAKE-STRING](https://www.lispworks.com/documentation/HyperSpec/Body/f_mk_stg.htm).
- Probed `node --input-type=module -e "import { constants } from 'node:buffer'; console.log(constants.MAX_STRING_LENGTH, [...new BigInt64Array(3).fill(11n, 1, 3)])"`. The result `536870888 [ 0n, 11n, 11n ]` confirms typed array fill uses an exclusive upper index.

### Why

The closed compiler emits Mid instructions and the live VM installs host procedures. Reuse the comparison metadata and the standard symbol inventory. Use the shared primitive registration helpers and the keyword parser shared with lambda lists. Encoded character comparison should operate on scalar values independently of the host's UTF-16 string ordering.

### What worked

The compiler already exports `comparison`. The reader already exports `characterNames`. The primitive owner agreed to provide the string-designator conversion and registration helper via `Registration`.

### What didn't work

No unexpected diagnostic in this step. The observed replay failures motivated the scope change.

### What I learned

The previous implementation classified ASCII letters and digits, preserved other scalar values, used the first supplied value for duplicate keywords and returned a position in the first string for successful ordering and inequality comparisons.

### What was tricky to build

The previous allocation path for a host string creates an intermediate word array. A request for a huge repeated string should encounter the heap limit before an intermediate allocation. The coordinator approved a small extension to Heap for that operation.

### What warrants a second pair of eyes

Verify prefix comparisons at a nonzero start, supplementary characters before a mismatch and lexical evaluation order in the SETF rewrite.

### What should be done in the future

Run the scoped workspace tests, then coordinate a repeat of the full selected corpus.

### Code review instructions

Read `src/text-forms.ts` for the suffix vocabulary and `src/text.ts` for the earlier behavior. Compare the VM's `src/world/strings.ts` with those rules.

### Technical details

The ordered comparison result is the first mismatch index in the first range. A matching shorter prefix ends at that range's upper bound. Generalized place expansion remains a separate compiler task.

## Step 2: Execute text procedures and protect transient arguments

The implementation now uses `installStrings(world, registration)` beside the bootstrap registry. The same argument checks, string-designator conversion and keyword parser serve other primitives. The compiler and VM owners integrated the internal SET-CHAR entry point. The new direct tests exposed one caller-lifetime error and the corrected suite passed in both modes under local Gate.

### Prompt Context

**User prompt (verbatim):** See Step 1.

**Assistant interpretation:** Compare behavior both directly at the primitive boundary and through source evaluation.

**Inferred user intent:** Preserve supported behavior while exercising new runtime lifetimes.

### What I did

- Introduced `src/world/strings.ts`. It uses `comparison` from `src/text-forms.ts` for the same relations and folds, `characterNames` from the reader and `parseKeywords` from `src/world/keywords.ts`.
- Added `Heap.makeString`, which fills the typed arena only after the existing allocation path has enforced the budget. The length ceiling is the earlier text backend's `0x1ffffffd` scalar slots, derived from the largest aligned count of eight-byte words below four GiB minus one header.
- Added eight tests in `test/world-strings.test.ts`. Direct tables cover all twelve CHAR relations and their STRING counterparts for less, equal and greater pairs. Every digit in radix 2 through 36 round-trips. Session tests exercise case ranges, initialized strings, surrogate boundaries, supplementary characters and place evaluation under forced collection.
- Ran `npm run -s gate -- test --here --base 6c90fb0 --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp` twice using tmux sessions `cl011-text-1` and `cl011-text-2`.

### Why

Comparing scalar values avoids UTF-16 code unit order. A single scalar outside the basic multilingual plane can be ordered incorrectly against U+E000 by a raw JavaScript string comparison. A mismatch index must count scalars from the beginning of the original first string. In the direct tests a supplementary character precedes the compared range.

### What worked

- Second local x64 Gate test r1, tree `f60ea759f2d89341` at HEAD 253fb2d plus changes, PASS in 18 s, 29 items, checks-off 213, checks-on 213 and typecheck OK. Job `e600e9-j2` recorded eight passing string tests in 1380.008311 ms and 618.177672 ms respectively. These are test-run durations, not benchmark measurements. The checkout advanced during the run.
- The separate differential log at `/home/manuel/.cache/ctk-gate/gated/local-jobs/8c6011-j2/log` recorded all 408 verified cases and 27 verified-with-helper cases matching. The wider selection matched 766 of 800. The additional group still had missing functions and unsupported compiler constructs, recorded by the differential ticket owner.

### What didn't work

First local x64 Gate test r1 on `014e4ae47e21a09c` reported `checks-off 212 (1 failed), checks-on 212 (1 failed)`. The log `/home/manuel/.cache/ctk-gate/gated/local-jobs/c691b8-j2/log` at `test/world-strings.test.ts:32:24` recorded `Error: unknown heap handle` in the direct relation table. The fixture allocated the second string without first protecting the first. I wrapped the arguments in `heap.scope` and passed each allocation through `keep`. With forced collection enabled, both modes now pass.

### What I learned

Even ordinary allocation with no stress flag may compact a small full heap. A host array containing an encoded word does not extend the referenced object's lifetime. Direct tests need exactly the same argument-root contract as VM dispatch.

### What was tricky to build

A folded comparison of two equal ranges returns T only for STRING-EQUAL. A successful non-strict ordering returns the position immediately after the compared part of the first string. CHAR/= and CHAR-NOT-EQUAL test every pair, while other ordering predicates check neighboring operands. The implementation uses a set of normalized code points for the all-different condition.

### What warrants a second pair of eyes

The live implementation uses the same single character layout for all supported MAKE-STRING element declarations. It does not implement specialized string element storage or Unicode case folding. The trusted-session contract still requires an explicit heap budget for a deployment with a fixed memory limit.

### What should be done in the future

The coordinator owns the combined checkpoint and broader replay. Extend character classification beyond ASCII only after specifying its effect on EQUALP, case conversion and scalar positions.

### Code review instructions

Read `src/world/heap.ts` at `makeString` and `make`, then `src/world/strings.ts` at `view`, `range` and the comparison loop. Compare the root handling in the direct tests with `Machine.invoke`. The keyword call tests and destructive mapping cases exercise observable aliasing.

### Technical details

The comparison descriptors come from the old compiler table through the world's standard-name list. The VM's `Registration` helper provides the conversion from a single result or predicate into a value packet. Mutation writes the live heap field via `set`, which verifies the character tag and the scalar index.
