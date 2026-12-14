---
Title: Common Lisp cons cells diary
Ticket: CTK-CL-005
Status: active
Topics:
    - testing
    - backend
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Compile list data and measure the effect across the ANSI suite."
LastUpdated: 2026-12-13T21:15:33.415813354-05:00
WhatFor: "Measure immutable list support in the Common Lisp frontend."
WhenToUse: "Reviewing CTK-CL-005."
---

# Common Lisp cons cells diary

## Step 1. Select the list representation from the full inventory

The full inventory in CTK-CL-004 measured 146 verified originals and 7,432 blocked originals with list operations. I started the next ticket on the same branch so the new inventory can report transitions by name.

### Prompt Context

User, verbatim

> how is common lisp coming along?
>
> what do we use for coverage?
>
> ok, what do you suggest next?
>
> yes, go ahead. make tickets or design docs if you think you need them.

The agreed direction was to classify all 21,829 names and implement the highest-impact features. The coordinator requested quoted lists, cons operations, focused helpers, compiled tests and a new inventory.

### What I did

Read the Common Lisp source pipeline, Scheme memory and decoder conventions, and the original helper definitions in auxiliary/ansi-aux.lsp. Created CTK-CL-005 using docmgr.

### Why

The 372 originals with only list hints provide the largest focused language group. Some additional names also use equality helpers.

### What worked

The existing Mid data segments and linear memory APIs support a stable literal image and observation of computed objects.

### What didn't work

The lookup `rg "memory|interface Instance" packages/run/src/{index,instance,web}.ts` reported `No such file or directory`. The Scheme compiler demonstrates the active API `instance.mem0().dv`.

### What I learned

The original NOTNOT function compiles as-is. EQ(T), EQL(T) and EQUAL(T) wrappers use APPLY and MAPCAR to normalize predicate results. Keep auxiliary definitions and their provenance visible.

### What was tricky to build

The integer tag must retain both positive and negative extremes while making two distinct classes of odd values available.

### What warrants a second pair of eyes

Verify stable literal identity across calls and distinct freshly allocated lists. Check the exported memory after running WebAssembly.

### What should be done in the future

Implement and remeasure the subset.

### Code review instructions

Read the design alongside atoms.ts and Scheme lower.ts. Verify the baseline report against f180a1d.

### Technical details

CTK-CL-004 final report is in 71ec97f. A git diff whitespace check on that report first caught a trailing blank line, corrected before commit.

## Step 2. Compile static and dynamically allocated pairs

The design landed in `e9497ef`. The coordinator published the CTK-CL-004 report in the go-go-parc vault at `2f708b4`. I implemented cell construction, selection, identity, structural comparison and observation using ordinary Mid operations.

### Prompt Context

See step 1. Keep the shared gate minimum unchanged. The coordinator asked to confirm whether the gate listing needs updating.

### What I did

I changed source tags so even words denote 63-bit integers, odd values ending in 01 denote symbols, and words ending in 11 refer to pairs. The compiler emits quoted cells as data and allocates fresh cells from a per-run context. I added resolved helper routines for EQUAL, LENGTH, COPY-LIST, APPEND and REVERSE. Operand bindings preserve left-to-right evaluation and PUSH/POP target variable places. MULTIPLE-VALUE-LIST collects all live result slots, skipping the operation when a transfer escapes.

### Why

A repeated reference to one literal must be stable. Runtime constructors require fresh cells. The caller-supplied result area already supplies the count needed to build a list of multiple values.

### What worked

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base 5490a1b --suites cl/coverage,test/apps/common-lisp,typecheck/apps/common-lisp --no-supersede` passed tree d4740942478969b9 with all 62 prior tests per mode and 66 newly compiled original bodies plus one unverified printed form. `CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base 5490a1b --suites test/apps/common-lisp,typecheck/apps/common-lisp --no-supersede` passed tree 6a2614db34b0a405 with 82 tests per mode. The combined command passed 95443595db085768 with 87 per mode after multiple-value collection and place operations. The listing changed from six to eight dynamically discovered batches. The plan fixture has `items: "listed"` and no file list, so no fixture or shared minimum was changed.

### What didn't work

The exploratory search for `apps/scheme/src/heap.ts` reported `No such file or directory`. The allocator is in lower.ts. A search for `cons/car.lsp` in the suite likewise reported `No such file or directory`. The per-name ledger gives the matched file. No gate failure in these runs.

### What I learned

The helper probe already verified all 66 additional literal bodies after introducing an observation format for pairs. A separate memory-growth test is included in the pending checkpoint.

### What was tricky to build

During APPEND and LIST construction the spine is built from the right. Later operands may mutate earlier bindings. I used saved primaries before assembling anything. The decoder keeps a per-observation pair map to preserve shared tails.

### What warrants a second pair of eyes

Inspect the heap frontier reset, the odd-word mask, the dotted-pair reader and the failure path for a non-cons selector argument. Check that native dynamic allocation from a program with no literal cells works.

### What should be done in the future

Finalize the original-expression comparisons and a remote narrowed checkpoint, then report the observed changes.

### Code review instructions

Review atoms.ts first, then cons.ts, lists.ts, resolve.ts and lower.ts. The pairs.lisp example returns only projected scalar values so native host checks remain independent of host pointer representations.

### Technical details

The first 64 KiB remain devoted to shadow frames. At 16 bytes per pair, 4,096 cells occupy one complete page. The boundary test fills exactly that page before allocating another cell.
