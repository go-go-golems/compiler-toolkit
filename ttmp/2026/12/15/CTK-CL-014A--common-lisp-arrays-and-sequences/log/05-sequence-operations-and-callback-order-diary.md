---
Title: Sequence operations and callback order diary
Ticket: CTK-CL-014A
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/sequences.ts
      Note: Sequence views and callbacks
    - Path: repo://apps/common-lisp/test/sequences.test.ts
      Note: Sequence tests and transfer coverage
    - Path: repo://ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/scripts/20-audit.mjs
      Note: Bounded window and transfer audit
    - Path: repo://ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/scripts/20-sequences.mjs
      Note: Focused SBCL comparison
    - Path: repo://ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/sources/20-final.txt
      Note: Final traces and test results
ExternalSources: []
Summary: Compare sequence results and callback order against SBCL and implement the operators over shared storage.
LastUpdated: 2026-12-15T12:34:15.359965789-05:00
WhatFor: Record algorithm choices, Gate measurements and known limits.
WhenToUse: Read alongside the sequence implementation.
---

# Sequence operations and callback order diary

## Step 1 — Record the SBCL sequence reference

Compare sequence results and callback order against SBCL and implement the operators over shared storage. The implementation is based on the revised design at e8df641.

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

**Assistant interpretation** Implement the sequence portion of CTK-CL-014A against the same machine and storage as array operations.

**Inferred user intent** Industrial Common Lisp requires dependable sequence semantics and evidence for callback order under mutation and collection.

### What I did

- Read the revised guide, the list traversal, type, keyword, VM and array interfaces, and the HyperSpec sequence entries linked in the guide.
- Registered `gate/71-sequences.ts` for the named suite `cl/sequences` and ran `scripts/20-sequences.mjs` in a local Gate job with SBCL. Unlinked only the 71 script.

### Why

A final value can mask evaluation-order defects. The reference includes a reduction whose combining function records its arguments while the key function records each visit.

### What worked

Gate tree `a4bfdd522590478c` passed. Job `d717a2-j2` produced 15 packets in `sources/20-sbcl.txt`. SBCL returned `-2` for right reduction of 1, 2, 3 by subtraction with seed 4 and showed each key immediately followed by its corresponding call. A singleton applied KEY once.

### What didn't work

The initial file check `tail -12 ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/sources/20-gate-sbcl.txt` reported `No such file or directory`. The link existed but the request had not been run. Running it through tmux produced both files. No reference form failed.

### What I learned

Empty rightward search returns the end of the selected range. With a fill pointer of 0, MAP-INTO still wrote two slots and published a length of 2.

### What was tricky to build

MERGE may consume its input lists. The oracle allocates them at execution time, keeping the literal key-value pairs read-only.

### What warrants a second pair of eyes

The comparison should avoid using SBCL-specific numbers of calls for sorting. Its result order is observable, whereas exact comparator scheduling is implementation-dependent.

### What should be done in the future

Run these same forms through a Session under forced collection and add focused tests for overlapping views and nonlocal exits.

### Code review instructions

Read `scripts/20-sequences.mjs` next to `sources/20-sbcl.txt`. Link `gate/71-sequences.ts` with the Gate CLI. In tmux run `npm run -s gate -- test --here --base 7964fd9 --no-supersede --suites cl/sequences` and unlink `71-sequences.local.ts`.

### Technical details

The SBCL process receives the forms on standard input with initialization files disabled. MULTIPLE-VALUE-LIST snapshots the entire packet in a single printed line. The registry of Gate suites is private to the ticket link.

## Step 2 — Implement traversal, construction and Lisp callbacks

A sequence view holds either a checked list spine or a logical vector owner. Each primitive has a single path for all three vector storage classes and for lists. Lisp calls run in the current control machine, which owns dynamic bindings, multiple values and transfers.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Build the registered sequence procedures and the shared coercion path.

**Inferred user intent** Reuse existing Lisp semantics under GC and avoid duplicated implementations for list, array and string operations.

**Commit (reference)** `fd3cc14` — test(common-lisp): capture SBCL sequence direction and callback probes

### What I did

- Added `world/sequences.ts` using `spine`, `arrayInfo`, the logical array accessors, `parseKeywords`, `eql`, `w.types.arrayType`, `indexFault` and `machine.call`. The parent agent registered the three exported entry points and removed prior implementations.
- Added checking for fixed result lengths, amount and direction of removal, alternate predicates and keys. Both sorting operators and MERGE use the same stable choice between two ordered inputs.
- Extended the SBCL driver with an actual Session, then included five repository tests via the ticket suite.

### Why

A forward overwrite can corrupt a source that shares backing storage even when identities differ. REPLACE takes a snapshot of the shorter range. Reads and writes between the snapshot and its publication do not allocate Lisp storage. For callbacks, root the partially built result and retain only the live reduction accumulator during projection.

### What worked

- `npm run -s gate -- test --here --base 7964fd9 --no-supersede --suites cl/sequences,typecheck/apps/common-lisp` passed at `25779375db6e5973` with 15 comparisons, then at `b646376ad4774a9c` with the five additional tests. Both requests ran through tmux.
- `sources/20-basic.txt` records exact packets from both engines. The tests also distinguish displaced aliases, inactive vector slots, proper-list validation, exact result type, callback primary value and short circuiting.

### What didn't work

No mismatch or typecheck failure in either request.

### What I learned

A single owner handle suffices across potential adjustment. Even for two different array views, the same row-major operations handle both scalar and general vector slots. A projected key must stay rooted over a second key callback.

### What was tricky to build

MAP-INTO alone needs capacity for the destination while it honors active lengths for every source. A seed of NIL participates in a reduction as a real seed. Internal absence uses undefined. The accumulator root is released by a finally block even on an outward transfer.

### What warrants a second pair of eyes

The view method for destructive filtering can shorten a fill pointer, unlink list cells or allocate a new shorter fixed array. More tests are needed for each shape and for masked test arguments.

### What should be done in the future

Exercise all directional edit variants, tie order, callback projections and nonlocal exits. Check the independent ANSI extraction for valid counterexamples.

### Code review instructions

Start with `sequence`, `build` and `result`. Trace a callback through `installSequenceCalls` into the current Machine. Check the finite-list rejection in `test/sequences.test.ts` and the call/operand interleaving in `sources/20-basic.txt`. Use the command under What worked after linking the ticket suite.

### Technical details

Indexing the spine is linear. Merging is linear, stable sorting uses bottom-up merges with linear scratch space. The straightforward nested scans for SEARCH and duplicate matching permit arbitrary Lisp predicates including keys that allocate. Worst-case comparisons are the product of search range sizes and quadratic for pairwise duplicate matching. The semantic references are [REDUCE](https://www.lispworks.com/documentation/HyperSpec/Body/f_reduce.htm) and [REMOVE-DUPLICATES](https://www.lispworks.com/documentation/HyperSpec/Body/f_rm_dup.htm).

## Step 3 — Exercise every callback family and remove the duplicate bounds path

The expanded suite applies the same directional edit to each spelling of COUNT, FIND, POSITION, REMOVE, DELETE, SUBSTITUTE and NSUBSTITUTE. Other examples pass fresh keys through two successive projections, replace backing storage during traversal and leave the machine through a callback. After the first run the parent agent moved a duplicate index conversion into `bounds.ts` for use by arrays and sequences.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Validate the composed runtime and ensure that related operations use the same underlying bound checks.

**Inferred user intent** A supported family must remain correct across evaluation, collection, transfers, compilation and loading in a new process world.

**Commit (code)** `b488e50` — feat(common-lisp): implement sequence operators over list spines and logical vectors

### What I did

- Added the remaining directional tests for the full family, paired key comparison, stable sorting and dynamic unwinding.
- Replaced the duplicate index converter with `bounds.index`. Kept the complete type query in `tryResult`, with callers deciding whether an unrecognized result type should return to COERCE dispatch.
- Simplified no-key comparisons and protected just the element returned by FIND during predicate calls. A projected key stays rooted while a second projection runs.
- Collected temporary arrays by reading each element before appending it. Logical vectors with element type NIL have no readable cells. Allocating a dense host snapshot up front from such a vector's declared extent would be unnecessary.
- Added a runtime-specific storage adjustment example and a fresh-world compiled unit. The unit tests relocated SETF procedures, keywords, callback closures, and sequence constructors together.

### Why

SBCL comparisons cover defined sequence behaviors. Structural modification during traversal needs a separate internal lifetime check because its result is not portable. The compiled test closes the originating Session, so it cannot accidentally reuse an old Lisp identity in the target Session.

### What worked

`npm run -s gate -- test --here --base 7964fd9 --no-supersede --suites cl/sequences,typecheck/apps/common-lisp` in tmux passed twice. Tree `4b403a8f12e9b252` had ten repository tests and tree `1aecbaf9c538a372` had twelve. All 15 SBCL comparisons also matched on each tree. See `sources/20-family.txt` and `sources/20-shared.txt`. The ticket link 71 was removed after each result.

### What didn't work

No focused suite failure. The independent first upstream run by the coverage agent, `npm run -s gate -- test --here --base 7964fd9 --no-supersede --suites cl/ansi-sequences` on job `ae4cf2-j2`, did not complete all reviewed rows. Of the sequence rows, 2,230 matched, 381 had helper setup errors such as `signals-error:126: expected a function name or lambda` and three used `unknown dispatch #p`. These were distinct from a mismatching packet. The coverage agent tracks the follow-up in their diary.

### What I learned

Unwinding a reducing callback via RETURN-FROM reached its lexical block with both projected keys intact. The next MAP executed on the same machine. The equivalent test for THROW also observed restoration of the outer dynamic binding.

### What was tricky to build

A destructive operation and its copy counterpart need tests that observe the original value before later mutations. Capturing a live reference in the first result packet can mask the difference by printing its final state twice. The tests call COPY-SEQ when an earlier state matters.

### What warrants a second pair of eyes

Check the handling of arbitrary element type upgrades when the broader type service grows. The operator currently expects a concrete vector specialization or list family for new results.

### What should be done in the future

Review the upstream condition tests once the helpers execute. The parent agent owns the broader checkpoint over both modes and hosts.

### Code review instructions

Read `test/sequences.test.ts` from the table of directional edits through the relocation test. Compare `sequences.ts` to `bounds.ts` and `arrays.ts`. Re-run the focused command as described in Step 1 including the app typecheck selection from this step.

### Technical details

Each callback uses the existing `Machine.call`. The partial result root, reducer root and any projected-key roots end at synchronous lexical boundaries. The compiled test runs the operation under forced collection after its producing Session closes.

**Commit retry** The combined scoped `git add -- … && git diff --cached --check -- … && git commit -m 'test(common-lisp): verify sequence variants, relocation and callback lifetimes with shared bounds' -- …` request timed out before execution. Diagnostic was `The automatic permission approval review did not finish before its deadline. Do not assume the action is unsafe based on the timeout alone. You may retry once, or ask the user for guidance or explicit approval.` The exact path list in each position was `apps/common-lisp/src/world/sequences.ts apps/common-lisp/test/sequences.test.ts ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/sources/20-family.txt ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/sources/20-shared.txt ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/sources/20-gate-shared.txt ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/sources/20-gate-family.txt ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/log/05-sequence-operations-and-callback-order-diary.md`. Retried with separate path-scoped commands.

## Step 4 — Audit predicate order, transfers and bounded scans against the HyperSpec

The reference implementation and our first implementation used the same single reverse predicate call in MERGE. That supplies stable results, but the description of [MERGE](https://www.lispworks.com/documentation/HyperSpec/Body/f_merge.htm) assigns the first comparison operand to the first sequence. I changed the public operator to compare left to right first and distinguish equality from greater-than with a second call only when needed. This has a measurable cost of at most one extra predicate call per output element selected while both inputs are live.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Recheck destructive updates, traversal direction, control transfers, tie handling and GC boundaries against the primary specification and a real implementation.

**Inferred user intent** Maintain a serious semantic implementation with explicit evidence about choices where different implementations have different observable traces.

**Commit (code)** `9303ea8` — test(common-lisp): verify sequence variants, relocation and callback lifetimes with shared bounds

**Commit (code)** `9751416` — fix(common-lisp): honor MERGE operand order and root keys through tie detection

### What I did

- Read [MAP-INTO](https://www.lispworks.com/documentation/HyperSpec/Body/f_map_in.htm), [DELETE](https://www.lispworks.com/documentation/HyperSpec/Body/f_rm_rm.htm), [NSUBSTITUTE](https://www.lispworks.com/documentation/HyperSpec/Body/f_sbs_s.htm) and the traversal limits in [section 3.6](https://www.lispworks.com/documentation/HyperSpec/Body/03_f.htm). Checked the point where a fill pointer is updated and the ownership of arrays during callbacks.
- Checked [MISMATCH](https://www.lispworks.com/documentation/HyperSpec/Body/f_mismat.htm), [SEARCH](https://www.lispworks.com/documentation/HyperSpec/Body/f_search.htm), [REMOVE-DUPLICATES](https://www.lispworks.com/documentation/HyperSpec/Body/f_rm_dup.htm) and [two-argument tests](https://www.lispworks.com/documentation/HyperSpec/Body/17_ba.htm). Added an exhaustive range experiment over a length-three list and a length-four vector containing repeated keys.
- Retained a single interleaving algorithm for [stable sorting](https://www.lispworks.com/documentation/HyperSpec/Body/f_sort_.htm) and external MERGE. The comparator for the latter protects both projected keys through both predicate calls.
- Verified nested projections, escaping map and deletion callbacks, and a tie which requires a second allocating predicate call. The expression logs each predicate's operands. The log itself allocates enough to trigger the stress collector before the next comparison.

### Why

Checking only result packets would miss the distinction between a predicate called directly and the one-call reverse shortcut. Separating trace observations from portable results also lets us verify stable order while recording the cost of the decision. A destructive call interrupted by THROW is useful for checking this implementation's publication boundaries. Intermediate mutations can differ between implementations.

### What worked

- `npm run -s gate -- test --here --base 7964fd9 --no-supersede --suites cl/sequences` in tmux passed on `3f86182f00c1469d` and `849b42c10a9ce49b`. The latter uses fresh lists. The final request with `--suites cl/sequences,typecheck/apps/common-lisp` passed on `5b2723f191055587`. All 15 repository tests, 15 separate SBCL checks and 330 bounded comparisons passed. Gate link 71 is removed.
- The count is derived from 10 list windows multiplied by 15 vector windows and two directions, yielding 300 paired SEARCH and MISMATCH packets. The vector's 15 windows in each direction add 30 duplicate-removal packets. Both implementations returned identical results throughout that matrix. These are exhaustive for the selected input pair only.
- The separate coverage replay `78e40c-j2` before the final operand-order refinement had 2,648 matching sequence packets including the previously blocked condition fixtures and integer vector cases. `sources/30-summary.txt` records the three remaining deferred pathname reader forms.

### What didn't work

The first audit's SBCL process reported `Destructive function MERGE called on constant data: (1)`. The original ticket command above used quoted singleton lists. I replaced them with calls to LIST and reran before relying on the observation. The first warning is retained in `sources/20-audit.txt`.

The fresh-list observation in `sources/20-fresh.txt` showed identical SBCL and original VM traces. The final VM differs on purpose. For input keys 1 and 2 the VM records `((1 2))`, while SBCL records `((2 1))`. For 2 and 1 the VM records `((2 1) (1 2))` against SBCL's single `((1 2))`. Both outputs sort to `(1 2)`. On equal keys the VM uses two comparisons and emits the left item first. Stable sorting is free to use the one-call reverse comparison internally.

### What I learned

On the interrupted DELETE-IF, both implementations retained length three. The original vector had contents `#(1 2 3)`. SBCL's transient result printed as `#(2 2 3)`. The VM kept the original contents in this example because predicate evaluation collects positions before compaction. MAP-INTO stored its first result in both implementations and had not yet published a new length.

### What was tricky to build

A predicate can call a second sequence operator and trigger collection before returning false. To perform the reverse comparison the VM needs both projected keys even after the first call releases its argument root. The pairwise key projection scope now keeps both. A second regression test projects with MAP and checks with EVERY while SEARCH, MISMATCH or REMOVE-DUPLICATES is active.

### What warrants a second pair of eyes

Review adjusted-vector reads as an implementation lifetime invariant only. A user callback that adjusts the traversed vector is outside the portable scope of section 3.6. The test does not prescribe that behavior for other implementations.

### What should be done in the future

Repeat the three deferred COUNT cases when the #P pathname reader exists. The independent SBCL timeout on a zero-length vector of element type NIL remains separately documented by the coverage agent.

### Code review instructions

Read `scripts/20-audit.mjs` beside `sources/20-fresh.txt` and `sources/20-final.txt`. Search `world/sequences.ts` for `takeLeft` and `keyed`. Review the final three tests in `test/sequences.test.ts`. The same Gate suite runs all these cases.

### Technical details

The stable merge selects the left input if `less(x, y) || !less(y, x)`, consuming exactly one item per choice. A right-end MISMATCH returns `end1 - matched` when the comparison terminates without full equality. The rightmost SEARCH candidate begins at `end2 - windowLength1`. Empty patterns therefore return `end2` in that direction. Duplicate filtering keeps the first occurrence when FROM-END is true and the last otherwise. Selections operate on absolute indices, and compaction publishes kept values in original order.
