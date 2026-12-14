---
Title: Equality saturation implementation diary
Ticket: CTK-EGRAPH-001
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/egraph/src/classes.ts
      Note: Stable handles and congruence restoration
    - Path: repo://apps/egraph/src/extract.ts
      Note: Finite extraction with sharing
    - Path: repo://apps/egraph/src/saturate.ts
      Note: Match and batch complete equations
    - Path: repo://apps/egraph/test/egraph.test.ts
      Note: Independent arithmetic and structural checks
    - Path: repo://ttmp/2026/12/13/CTK-EGRAPH-001--equality-saturation-and-extraction/sources/comparison.tsv
      Note: Per expression measurements
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T21:02:20.376356882-05:00
WhatFor: ""
WhenToUse: ""
---

# Equality saturation implementation diary

## Step 1 — Establish the independent comparison

The equality-saturation child starts from the shared guide commit. The first deliverable is a reproducible independent cost fixture so the optimizer cannot select its own acceptance targets.

### Prompt Context

**User prompt (verbatim)**

> then implement all 6 (in parallel i guess? in worktrees or so?), telling them to ccommit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill) and when finished,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** Own CTK-EGRAPH-001. Supply the implementation, validation and measurements for the coordinator's comparison and vault publication.

**Inferred user intent** Evaluate a proposed toolkit facility using code and independent observations.

### What I did

Created the worktree with `git worktree add -b ctk-repro/egraph /tmp/ctk-repro-egraph 532e962`. Read the previous probe, the toolkit's rules and stage interfaces, the application workspace setup and the Gate policies. Opened a separate implementation log using docmgr. Probed `cargo --version`, `rustc --version` and `npm --version`.

### Why

The published design includes a proposed saturation driver. The installed greedy driver calls `replaceWith`, discarding alternatives. Keep the equivalence classes in the application and reuse the CTK expression builders, parsed patterns and greedy passes.

### What worked

In `scripts/02-egg` the command `CARGO_HOME=/tmp/ctk-egraph-cargo/home cargo run --target-dir /tmp/ctk-egraph-cargo/target < input.txt > /tmp/ctk-egraph-cargo/egg.tsv` built egg 0.9.5 and emitted all 16 records. Cargo and rustc were 1.88.0, npm 11.16.0. The build used an isolated cache and target directory. The common doubling case gave cost 4. Each input required egg to reach saturation.

### What didn't work

The browser lookup of `https://docs.rs/egg/0.9.5/egg/struct.Runner.html` reported "Internal Error ()" and "is not accessible via this tool." The same happened for SymbolLang and Extractor. The Cargo probe directly exercised these APIs. No repository suite has run at this point.

### What I learned

The tree metric cannot distinguish a shift from a unary doubling. Both cost one node in addition to their operand. Test minimum cost and execution, regardless of syntax chosen on ties.

### What was tricky to build

The fixture generator needs a fresh dependency cache and a lockfile, while Gate needs only a deterministic text fixture. Keeping generation in the ticket and the data under the workspace test tree separates those needs.

### What warrants a second pair of eyes

Confirm the three directed rewrites and the unit tree cost are identical across languages. The fixture's comparison domain includes identity cycles and repeated parameters.

### What should be done in the future

Add the application and compare the two existing greedy orders to the saturated form. Capture a deliberately failed case, restore it and request a checkpoint.

### Code review instructions

Compare `scripts/02-egg/src/main.rs` with `apps/egraph/test/egg.tsv`. Use `sh scripts/03-fixtures.sh` with the actual ticket-relative path from the repository root to reproduce the data on stdout.

### Technical details

The TSV records input, Rust AstSize and Rust extraction. The files in the ticket include the dependency lock and the full input set.

The first `npm install --offline --no-audit --no-fund` reported `Error: spawnSync /tmp/ctk-repro-egraph/node_modules/esbuild/bin/esbuild EPERM`. The same offline command with approval installed 33 packages and changed just the two workspace entries in the lockfile. A public import with `node --conditions=ctk-source --input-type=module` observed parameter name x at index 0, return operand kind add, interpreted value 42, and no installed `tk.std.saturate`. A parsed `add(x, const 0)` pattern exposed a variable and a literal child.

I introduced a prefix reader for the exact fixture notation, a modular arithmetic IR and a single set of typed rewrite recipes. Their constructors can produce CTK values or equivalent class IDs. The first code milestone preserves both greedy orderings. Its compiler behavior is awaiting Gate.

## Step 2 — Preserve alternatives, then measure them against stronger controls

The first comparison showed a one-node improvement over the better of the two original greedy orders. That was enough to justify trying a simpler control. With both simplifications in a single greedy rule pass, the fixed-point control matched saturation on every case.

### Prompt Context

See Step 1 for the request. This step implements and measures the design.

**Commits**

- `0def26b` — define the i32 IR, greedy controls and Rust fixtures.
- `f4ab500` — saturate canonical classes, extract finite trees and compare four greedy controls.

### What I did

- Implemented stable node handles, union and deferred canonicalization. A complete scan without a merge establishes the validity of the memo table.
- Reused CTK's parsed patterns and the same right-hand recipes as the greedy controls. The match loop accumulates a full round before admitting additions. The optional allowance takes at most two new nodes per match, derived from the factor recipe.
- Implemented extraction from finite child costs. Selected nodes and source-to-handle mappings remain available for inspection.
- Ran `node --conditions=ctk-source "$D"/scripts/04-costs.mjs`, where D is this ticket's path, and recorded the comparison TSV. The initial 16 rows yielded totals 77, 65, 53 and 52 for input, strength first, factor first and saturation. Moving cleanup earlier matched all 16 results.
- Added a final case in which factoring itself reveals a zero identity and generated all 17 rows with `CARGO_HOME=/tmp/ctk-egraph-cargo/home cargo run --locked --offline --manifest-path "$D/scripts/02-egg/Cargo.toml" --target-dir /tmp/ctk-egraph-cargo/target < "$D/scripts/02-egg/input.txt" > /tmp/ctk-egraph-cargo/egg17.tsv`. Copied the result into `apps/egraph/test/egg.tsv`.

### Why

A single fixed ordering is a weak control. The toolkit already supports a greedy pass with multiple rule sets. A small probe of `tk.pass('simple').rules(zero,fact)` produced cost 4 for the original hidden-factor input. Including it avoids overstating the benefit of the new representation.

### What worked

The final 17 rows in [comparison.tsv](../sources/comparison.tsv) sum to 87 input nodes, 75 for strength first, 59 for factor first, 58 with cleanup at both ends, and 57 for joint greedy, saturation and Rust egg. The searches interned 81 initial nodes and allocated 151 nodes in all, ending with 85 classes after 66 merges. The 46 rounds examined 199 matches. No row was limited. The default `npm run -s demo -w apps/egraph` reported 17 matches and cost 4.

### What didn't work

`npm run -s gate -- plan test --base 532e962` initially reported `error: unable to create temporary file: Read-only file system` and `fatal: updating files failed` during the temporary Git index operation. With escalated Git access, the plan included 31 demands due to the workspace addition. The application check selected only the new suite and its typecheck. The following step records its results.

### What I learned

Even on the seventeenth case, the existing joint greedy solver reached the same minimum cost. These small examples support retaining the experiment in the application. They do not justify generalizing the e-graph into the toolkit.

### What was tricky to build

If a merge invalidates the key of an earlier node, a single forward scan leaves stale grandparents. The regression test deliberately inserts a grandparent before its child alternative. A later pass must merge it. The identity rule also introduces a self-cycle. Initializing unknown costs to infinity prevents choosing that cycle before a finite derivation exists.

### What warrants a second pair of eyes

Each equality is valid for signed wrapping arithmetic. Reusing any of these identities under a different arithmetic contract needs a new proof. The search records merge reasons, without claiming a minimum proof sequence.

### What should be done in the future

Before adding a new shared facility, compare its cost and explanations against strong greedy controls in a second domain.

### Code review instructions

Read `apps/egraph/src/rules.ts`, then `classes.ts`, `saturate.ts` and `extract.ts`. Inspect the source IDs and emitted class IDs attached to the result. The default example exposes the five merge reasons.

### Technical details

The Rust fixture and independent BigInt evaluation serve different roles. Rust supplies a reference minimum and candidate tree. The test uses exact arithmetic reduced to signed words for the 233 input assignments implied by the fixture arities and boundary set. This measures arithmetic behavior independently of which equal-cost tree was chosen.

## Step 3 — Confirm detection of a planted fault and validate the clean implementation

The two shared hosts lacked memory for an immediate fault-injection run. I used Gate's in-process scheduler for the small application checks and handed off the dual-host checkpoint to the integration coordinator.

### Prompt Context

See Step 1. This step supplies reproducible correctness evidence for the implementation and the requested report.

### What I did

Temporarily changed `x << 1` to `x << 2`. Submitted `npm run -s gate -- test --base 532e962 --suites test/apps/egraph,typecheck/apps/egraph --detach` as r5584 and restored the original shift after upload. The earlier clean local tree 846740ea77a37038 passed nine cases per mode and typechecking through the in-process Gate.

### Why

The planned fault changes arithmetic without changing the shape of the equivalence classes. A passing tree-cost comparison alone cannot detect it.

### What worked

The final `npm run -s gate -- test --base 532e962 --suites test/apps/egraph,typecheck/apps/egraph --here` returned `PASS  test ctk-repro/egraph (r1) on tree a0a5d54f5840899a after 0:05: 3 items, 3 run, 0 shared, 0 already proven` on f4ab500. Both modes of the single test file passed ten cases on x64. Typecheck reported ok 1. Gate records transient local request IDs, so use the tree hash to distinguish local runs.

### What didn't work

`npm run -s gate -- explain r5584` showed `waiting for memory on uu: 6.3 GiB predicted, 49.3 GiB of 50.2 GiB planned` and `waiting for memory on bling: 6.0 GiB free, 19.5 GiB predicted, 4.0 GiB kept free`. The request still had zero running jobs and three queued on the last check. I issued `npm run -s gate -- cancel r5584` for my own fault run, then repeated the planted change under `npm run -s gate -- test --base 532e962 --suites test/apps/egraph --here`. Tree 03a6f84d63081d58 returned `FAIL  test/apps/egraph @x64                laptop    checks-off 8 (2 failed), checks-on 8 (2 failed)` in three seconds. I restored the shift before the clean run.

### What I learned

The tests detect a realistic arithmetic error in both check modes. Local Gate validated typechecking and execution but provides no remote proof for arm64.

### What was tricky to build

Adding one workspace changed planning for other typechecks. Restricting this step to the application avoided occupying the shared hosts with unrelated jobs while the coordinator assembled all five workspace changes.

### What warrants a second pair of eyes

Review the integrated dual-host verdict and plan fixture changes in CTK-REPRO-001.

### What should be done in the future

Use the parent integration evidence for cross-architecture status. This ticket's local run covers x64 only.

### Code review instructions

Inspect `apps/egraph/test/egraph.test.ts`, the pinned TSV and `.gate.d/10-suites-packages.ts`. Use `scripts/04-costs.mjs` to reproduce the table.

### Technical details

The clean result measured the entire focused Gate request, not a compiler benchmark. All performance comparisons in the README are structural counts.

## Step 4 — Exercise an optimizer with competing factorizations

The first experiment gave a useful negative result. The best simple greedy control could express the local algebra as effectively as saturation. The next question is what happens when the best rewrite requires considering operand order and choosing which products to group.

### Prompt Context

**Additional user prompt (verbatim)**

> don't skimp on proper implementations either, btw, we don't want to just do toy studies.

**Assistant interpretation** Generalize the experimental optimizer and validate it against an independently solved family of arithmetic kernels.

**Inferred user intent** An implementer should be able to use the result to optimize a different workload with a stated objective.

### What I did

Reviewed the existing application and the exported CTK Pattern form. The new domain is the sparse bilinear form, a sum of products of a row variable and a column variable. The first workload will exercise factoring and term regrouping with an independent minimum-cost calculation over sets of products.

### Why

A locally attractive factorization can hide a later one. Greedy rewrites cannot apply unrestricted swaps repeatedly because a swap has no preferred direction. An e-graph can retain both orders. The experiment will compare the resulting costs against explicit greedy and global controls.

### What worked

The original branch is clean at 523e1de. The toolkit's public matcher provides a reusable pattern tree. The existing cost-only and Rust fixture measurements remain untouched.

### What didn't work

The previous unit-cost, fixed-rule API could not express this new domain. No external build failure occurred during the initial review.

### What I learned

Parameter IDs must be mapped back to names for comparisons across different variable orders. A pair of variables with the same test value is still two symbols.

### What was tricky to build

The local matcher must preserve alias and repeated-variable constraints on class IDs while distinguishing them from bound numeric attributes. A numeric literal and a class index may have the same integer representation.

### What warrants a second pair of eyes

Check the claimed minimum against the admitted algebra. The score counts expanded expressions. Sharing may reduce emitted work without changing it.

### What should be done in the future

Implement the reusable API, preserve the original fixtures and publish a separate result set.

### Code review instructions

Start at the application's public exports in src/index.ts. Compare candidate generation and extraction separately.

### Technical details

The smallest complete factorization of two independent sums uses four products. A three-by-three coefficient matrix can contain that rectangle, disconnected products and competing row versus column groupings.

The public pattern probe with `node --conditions=ctk-source --input-type=module` returned the expected alias, wildcard, repeated-variable and bound-attribute nodes, including a null child list for an operator-only pattern. Added those semantics to the application matcher and exposed one set of recipes to both drivers. I also added modular multiplication and positive integer extraction weights. The original stage graph can now change weights independently of saturation. Gate `npm run -s gate -- test --base 532e962 --suites test/apps/egraph,typecheck/apps/egraph --here` passed tree 82aed526575015c5 with 14 checks per mode and a successful typecheck on x64. The fixture corpus and its original recorded results were left unchanged.

## Step 5 — Measure the new family against an exact optimum

The configurable equation API is in c970789. Commit 41e4ecc adds sparse bilinear optimization and a second extraction objective. The original Rust study remains a negative control. The new study shows a gain over a stronger greedy baseline while also identifying the domain-specific solver that matches the e-graph.

### Prompt Context

See Step 4 for the follow-up asking for a substantial implementation. This milestone supplies an independent mathematical comparison and arithmetic execution evidence.

### What I did

Enumerated all four-position supports in a binary matrix with three rows and three columns. Applied joint greedy row and column factoring, then saturated those rules together with sum swapping and reassociation. Extracted two trees from each clean graph. The second charges three per row occurrence to model rematerializing an addition of two leaves. Used an independent recurrence over rectangle partitions to find exact minima. Regenerated the measurement table with `node --conditions=ctk-source "$D"/scripts/05-bilinear.mjs > "$D"/sources/bilinear.tsv` from the repository root.

### Why

A program that keeps only one greedy factorization may fail to expose a common operand later. Merely outperforming a left-associated sum could reward a fortunate syntax order. The second baseline takes the cheaper of complete row and column groupings, and the exact solver works directly from the support matrix.

### What worked

The table records 126 supports. The input, local greedy and one-sided baselines cost 1,890, 1,698 and 1,476 respectively. Saturation matched the independent minimum of 1,422, improving 99 cases over greedy and 18 over one-sided grouping. The new objective improved 24 extractions from an aggregate 2,172 to 2,124. There were 11,136 allocated nodes, 2,952 final classes, 53,244 matches and 762 rounds summed across all searches. Each of the 126 cases ran on nine basis assignments and five signed-boundary rotations against a BigInt oracle, giving 1,764 assignments per execution strategy.

### What didn't work

No execution failure occurred. For 108 supports the one-sided grouping was already as cheap as saturation. These experiments do not establish that the extra search time is warranted on a production target.

### What I learned

The support ax, ay, bx, cz illustrates re-extraction. Combining ax and bx repeats a in the other product and costs 21 after repricing. Combining ax and ay instead reuses a and costs 19. The same equivalence classes admit both choices.

### What was tricky to build

A class ID and a numeric payload can compare equal in JavaScript even though they represent different kinds of bindings. The matcher tags attributes separately and deduplicates substitutions per rule and class. The final scoring change shares the same weight function between the CTK tree description and the extraction solver. The independent rectangle recurrence does not use either implementation.

### What warrants a second pair of eyes

The exact optimum applies to positive sum-of-product identities and disjoint supports. Rules allowing cancellation, arbitrary external computations or zero-cost cycles would require a different proof. The generated sample does not establish a runtime speedup.

### What should be done in the future

The coordinator will update the shared threshold to 16 per mode and run the integrated dual-host checkpoint.

### Code review instructions

Read `apps/egraph/examples/bilinear.ts` and `apps/egraph/test/bilinear.test.ts` alongside [the table](../sources/bilinear.tsv). Trace one full rectangle and one partially overlapping support.

### Technical details

The focused Gate command from Step 4 ran in tmux. It passed twice with 16 tests per mode and typechecking on x64, first on b32fcfeae13fac78 and then on af97831bc5abc45b after consolidating scoring. The final request ran seven items in 12 seconds. No new shared Gate entry was added in this follow-up.
