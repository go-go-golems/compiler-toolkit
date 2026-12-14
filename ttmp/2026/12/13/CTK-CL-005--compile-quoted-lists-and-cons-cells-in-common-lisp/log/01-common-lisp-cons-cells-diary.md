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

## Step 3. Rerun the inventory and inspect each new candidate

The compiler and regression suite landed at `b8ff53d`. I extended the original inventory driver with explicit pair observations and a short, separate record for specialized helpers. The baseline ledgers remain unchanged.

### Prompt Context

See step 1. The coordinator requested review of unexpected newly compilable cases and a ready-to-push branch.

### What I did

Compared the registered expected sequence with SBCL first. Encoded proper and dotted pairs recursively with explicit field separators on both sides. Reviewed the 66 first accepted originals, then seven helper-assisted bodies, then 30 additional originals. Stored exactly these 103 names in the new review list. The unverified declaration in auxiliary/defclass-aux.lsp is generated with backquote and splice syntax. It remains outside execution.

### Why

The list of names used by the oracle must evolve independently of general compiler acceptance. The seven equality-helper cases and ten single-predicate NOTNOT-MV cases depend on specialized test infrastructure.

### What worked

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base 5490a1b --suites cl/coverage --no-supersede` passed tree 51484234c775d84b with all first 66 new original expressions. `CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- checkpoint --here --base 5490a1b --suites cl/coverage,test/apps/common-lisp,typecheck/apps/common-lisp --no-supersede` passed local x64 tree efd9921a8ae1617c, 88 checks per mode, type checking and the full registry. `python3 ttmp/2026/12/13/CTK-CL-004--inventory-the-complete-common-lisp-ansi-registry/scripts/04-save.py /home/manuel/.cache/ctk-gate/gated/local-jobs/fb714a-j4/log ttmp/2026/12/13/CTK-CL-005--compile-quoted-lists-and-cons-cells-in-common-lisp/sources` saved a complete ledger. Running `python3 ttmp/2026/12/13/CTK-CL-005--compile-quoted-lists-and-cons-cells-in-common-lisp/scripts/01-transitions.py` joined the populations.

### What didn't work

No failed checkpoint here. Looking for a gate typecheck log before that job started produced `grep: /home/manuel/.cache/ctk-gate/gated/local-jobs/bb8725-j3/log: No such file or directory`. The gate subsequently reported typecheck success.

### What I learned

All 146 existing verified names remain. Added 86 original source checks and separately verified 17 expressions with specialized harness definitions. The sole unverified successful compilation is CLASS-ACCESSORS-HAVE-GENERIC-SETF-FUNCTIONS. Another 21,579 entries remain blocked.

### What was tricky to build

The macro NOTNOT-MV generally preserves all secondary values. Specializing a function for it is justified only for the ten reviewed one-predicate forms. A second source occurrence and any other outer operation are excluded from that path.

### What warrants a second pair of eyes

Check the explicit helper column. The ordinary count excludes any predicate-wrapper specialization. Confirm the first-pass selection of 372 original list-only cases yielded 69 verified names and left 303 to investigate.

### What should be done in the future

Complete the dual-host narrowed checkpoint, then publish an article on the representation and the empirical changes.

### Code review instructions

Check scripts/05-reviewed-lists.txt in CTK-CL-004. Compare sources/transitions.json with the two TSVs. Review apps/common-lisp/test/ANSI.md for reproduction.

### Technical details

`npm run -s gate -- unlink` removed exactly the two linked ticket configurations. `npm run -s gate -- plan checkpoint --base 5490a1b` listed workspace tests on both architectures and x64 type checking. Submitted `npm run -s gate -- checkpoint --base 5490a1b --suites test/apps/common-lisp,typecheck/apps/common-lisp --no-supersede` in tmux.

## Step 4. Publish the technical analysis and hand off the branch

The inventory evidence landed in `930a422`. The report connects source behavior, the Mid memory representation and the observed transition counts.

### Prompt Context

See step 1. The coordinator retains ownership of CTK-COVERAGE-001, vault publication and PR integration.

### What I did

Wrote the project report and related the documentation to the source, evidence and gate submission. Preserved the dual-host receipt separately from the live tmux output.

### Why

The name-by-name transition matrix permits auditing coverage without adding translated, specialized or unverified bodies to the core figure.

### What worked

`docmgr doctor --ticket CTK-CL-005 --stale-after 30` reported all checks passed. `git diff --check 5490a1b..HEAD` passed. Checkpoint r5659 was submitted on tree 14cc7e13814bbde8 with 17 items.

### What didn't work

The remote checkpoint was still queued at handoff, with one outcome and two queued jobs. The local result is a completed x64 checkpoint. The remote submission is not a completed dual-host verdict.

### What I learned

Of the 303 remaining list-only candidates, 224 report an unclassified missing call. Strings and characters lead individual language families with 348 cases.

### What was tricky to build

The earlier report and baseline retain their historical results while the inventory scripts now compare pairs and classify specialized helpers.

### What warrants a second pair of eyes

Confirm the remote scheduler verdict before making any dual-host validation claim.

### What should be done in the future

Use the same per-name comparison for the next feature. The coordinator can query `npm run -s gate -- wait r5659` in tmux or inspect sources/checkpoint.txt as the existing session completes.

### Code review instructions

Read the report, then inspect scripts/01-transitions.py and sources/summary.json. Compare the supported surface against apps/common-lisp/README.md.

### Technical details

Branch ctk-cl/inventory, base 5490a1b. Both temporary links are removed. The older untracked CTK-CL-003 receipts remain untouched. The only new live receipt is CTK-CL-005/sources/checkpoint.txt in tmux session ctk-cl5-checkpoint.

## Step 5. Close the ticket against the merged inventory and distributed receipts

PR #112 merged at 5b1d2ad. The final receipts landed in #113 at 1f9552a. All tasks were checked before integration, but the ticket status was still active.

### Prompt Context

“merge all PRs as they go and you think is reasonable”

### What I did

Checked the merged name-by-name ledger, the edition of the report in go-go-parc and the final app results. Updated the ticket status and links.

### Why

Preserve the original baseline as well as the expanded result.

### What worked

The 232 verified originals and 17 helper-assisted matches are disjoint. Another printed form compiled without sufficient source evidence. The remaining 21,579 names have classified refusals.

### What didn't work

The status field still read active after the last checked task. Closed it with docmgr. No tests failed in r5659 or r5668.

### What I learned

The extra three workspace fixtures exercise gaps in upstream syntax observations and do not contribute to the ANSI total.

### What was tricky to build

CTK-CL-004 and CTK-CL-005 describe successive revisions. Never sum their verified counts.

### What warrants a second pair of eyes

A macro-generated acceptance without original source evidence remains separate.

### What should be done in the future

Future work can use the per-operation HyperSpec index to choose the next language feature.

### Code review instructions

Read CTK-COVERAGE-001/sources/cl-reference.md and cl-r5668.txt. The 88-case run r5659 is preserved in CTK-CL-005.

### Technical details

The go-go-parc reports were published in 2f708b4 and fcece53 with final checkpoint details in 94c137f. The final x64 and AArch64 checkpoint reported 91 passing tests per mode on each host, with 17 of 17 scheduled items passing.
