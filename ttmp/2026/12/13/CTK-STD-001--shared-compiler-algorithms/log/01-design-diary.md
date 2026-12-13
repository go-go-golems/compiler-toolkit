---
Title: Design diary
Ticket: CTK-STD-001
Status: active
Topics:
    - tooling
    - js
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Share sealed-block SSA construction and live-value analysis while keeping language policy at call sites."
LastUpdated: 2026-12-13T10:32:16.482944034-05:00
WhatFor: "Share sealed-block SSA construction and live-value analysis while keeping language policy at call sites."
WhenToUse: "Resume the design and trace decisions to the source snapshot."
---

# Design diary

## Step 1 — Establish the initial scope

Share sealed-block SSA construction and live-value analysis while keeping language policy at call sites. Compare RegSsa in translate.ts with SsaBuilder in Mid and compare the three live-value consumers before moving code.

### Prompt context

> Ok, create the tickets, and then create a design doc for each ticket. Start with a top-level parent ticket that contains a detailed ROADMAP.md so that we have a full context file to refer to, especially as we flesh out the tickets after a compaction.

This ticket owns item 4 in the [parent roadmap](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md). The request covers design and planning.

### Evidence and decisions

I reviewed `packages/mid/src/ssa.ts`, `apps/js/src/translate.ts`, `packages/mid/src/opt/gcroots.ts` at `39f7e27` and wrote the [design](../design-doc/01-ssa-construction-and-liveness-over-block-parameters.md). Check block argument mapping, loop repair and unreachable blocks before removing the old implementations.

### Remaining work

No implementation, compiler gate or commit yet. The [task list](../tasks.md) tracks the work. See the [parent diary](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md) for workspace setup and validation.

## Step 2. Move block-argument SSA and updater repair into the toolkit

Ign and Mid already shared the sealed-block algorithm. Ign depended on a separate Mid subpath to get the algorithm and mutated its internal parameter table. The GC repair code also built its own temporary merge parameters.

### Prompt Context

See [the implementation request](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md#step-4-restart-the-implementation-on-the-merged-compiler). The aim here is to make artifact ownership explicit while preserving every supported input path.

### What I did

Moved VariableSsa into std/ssa.ts, added the typed tk.std.ssaBuilder factory and callbacks for parameter creation and initial values. Ign now adopts raw blocks directly. Mid holds the machine type array and supplies typed parameters and zeros. The shared adoptExisting and readIncoming methods index complete functions and support reads before a block's final write. Deleted the Mid subpath.

### Why

Both clients use block arguments. Duplicated handling of predecessor indices can corrupt edges when both arms of a conditional jump to the same block.

### What worked

[The focused gate](../sources/std-ssa.txt) passed 19 items including 68 toolkit tests, 14 Mid SSA and moving-root tests and two session tests per check mode. The added example forwards a temporary parameter through duplicate branch edges and emits a lazy initial value while inserting before a specified instruction.

### What didn't work

`npm run -s gate -- test --here --base 3d121ea --suites task/parameters,typecheck/apps/workbench,typecheck/apps/js,typecheck/packages/mid,typecheck/packages/toolkit` first failed in `test/blocks.test.ts(165,23): error TS2345: Argument of type 'AnyValue' is not assignable`. The saved expression lost the type of the builder. Parameterizing the builder with the existing ValueOfBuilder type fixed it.

### What I learned

A second use of the algorithm also required preserving the builder's insertion position. Restoring the current block alone resets the before cursor.

### What was tricky to build

The GC updater must distinguish the definition arriving at a block from its final reload. The callback records a provisional entry parameter so a cycle can refer to it.

### What warrants a second pair of eyes

Review duplicate edge indices at parameter removal, forwarding and clients of the typed local array.

### What should be done in the future

Check shared liveness, the distribution and QuickJS next.

### Code review instructions

Read the duplicate-edge test in packages/toolkit/test/blocks.test.ts, then compare Ign's initial policy with Mid's constOf in packages/mid/src/ssa.ts.

### Technical details

Base 513f672. The suite task/ssa combines the nine precise-root cases with the five existing construction cases.

## Step 3. Move three liveness consumers and count the retained references

After `e990150`, applications supply variable policies. The same separation works for the uses of a value during backward analysis.

### Prompt Context

See [the implementation request](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md#step-4-restart-the-implementation-on-the-merged-compiler). The aim here is to make artifact ownership explicit while preserving every supported input path.

### What I did

Added tk.std.liveness on the existing dataflow worklist and set lattice. Backward analysis visits reachable blocks by default and all blocks on request. Mid's precise roots and specialization request all blocks. Ign supplies its fused-compare operand rule and rematerialization filter. Added an explicit case for an uninitialized variable in an unreachable unary cycle.

### Why

A value used solely as a call argument need not remain live after the call. A derived pointer live across a call still matters to diagnostics even if it cannot itself be a GC root.

### What worked

[The shared analysis gate](../sources/std-liveness.txt) passed 20 items. [The cycle and release gate](../sources/std-cycles.txt) passed all 22 including 72 toolkit cases in each mode, distribution tests, QuickJS, client type checks and moving-root checks.

### What didn't work

Code review found a sealed single-predecessor chain could follow itself indefinitely if the cycle had no entry or definition. The old reachable loop examples could not expose that path. A separate uninitialized cycle and self-edge case now checks that both use the entry value. No gate command failed in this step.

### What I learned

The [measurement](../sources/visits.txt) on Ign insertion sort used 14 visits across 11 blocks. Capturing every operation used 37 arrays containing 82 value references. Recording only terminators used 11 arrays and 20 references. Freestanding C yielded 9 visits over 8 Mid blocks, reducing 26 arrays with 36 references to 8 arrays with 2 references.

### What was tricky to build

Block parameters are definitions, while incoming operands are ordinary uses of a terminator. The set before the first non-parameter operation can include a parameter even when the block's live-in set excludes it.

### What warrants a second pair of eyes

The counts compare slots in returned arrays, not allocator bytes. Both selections run on the same solution and compare each selected result.

### What should be done in the future

Separate the toolkit definition, mutation and construction files. Verify QuickJS again after changing imports.

### Code review instructions

See tests in blocks.test.ts and the script in scripts/01-live.mjs. Inspect repairUses and the precise root checks before considering further filtering.

### Technical details

The finite operand universe bounds the monotone analysis. Callers must use a fresh solution after mutation. Stable sorting of specialization arguments remains a Mid responsibility.

## Step 4. Split definitions, edits and construction without changing class identity

The new SSA policies and liveness solver are in the standard library. Commit `68d35d7` moves the shared liveness clients. The remaining part of this change makes the toolkit's own IR boundaries visible.

### Prompt Context

See [the implementation request](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md#step-4-restart-the-implementation-on-the-merged-compiler). The aim here is to make artifact ownership explicit while preserving every supported input path.

### What I did

Split the 1,544-line ir.ts into IR and operation definitions, attribute predicates and registries, values, functions and modules, builders and cursor creation. Kept every public export in src/index.ts. Rewired internal import sites to the owner of each definition.

### Why

Value mutations use a builder and builders recognize values by instanceof. A separate cursor factory uses the IR's prepared prototype and can be called from value or function code without a runtime dependency on Builder.

### What worked

[Initial checks](../sources/std-ir1.txt) passed. [The expanded gate](../sources/std-ir-all.txt) passed 49 items with 72 toolkit and 90 Mid tests per mode, JS sessions, C and JS measurements, distribution tests, QuickJS and eight type checks.

### What didn't work

No split check failed. The earlier architecture experiment disqualified a larger generic lowering dispatcher for the JS-specific failure-continuation cases.

### What I learned

The public API already exports the class objects. Direct internal imports keep a single prototype chain and avoid introducing a compatibility export file.

### What was tricky to build

Use-list bookkeeping, erase, replacement and history stay together in value.ts. Function revision, owner and stale-analysis checks stay in function.ts. The runtime imports form a directed graph even though type-only references go both ways.

### What warrants a second pair of eyes

Review cursor creation under checks, clone side tables, block parameter removal and the emitted declaration imports.

### What should be done in the future

Run the shared integration gate before landing. Use the program artifact in CTK-MID-001 for the next boundary.

### Code review instructions

Compare public exports with the pre-split index. Review existing lowering evidence in CTK-ARCH-001 design-doc/02 and the real checkedArithmetic continuations before considering more toolkit policy.

### Technical details

Files after extraction contain 253, 35, 426, 665, 116 and 61 lines for ir.ts, attributes.ts, value.ts, function.ts, builder.ts and cursor.ts. The change preserves existing tk.lower and Module.clone behavior.

## Step 5. Preserve a loop-carried input when the latch is read first

The broader integration check on the Mid builder caught a real error in the shared SSA traversal after `f249808`. The original project report was published in go-go-parc at `3037ff0`. The correction belongs in the toolkit. It is independent of the new program builder.

### Prompt Context

See [the implementation request](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md#step-4-restart-the-implementation-on-the-merged-compiler). The aim here is to make artifact ownership explicit while preserving every supported input path.

### What I did

Traced the native stdin failure back to the predecessor search. Added a toolkit test that first asks for an invariant at the latch of a complete graph. Changed single-predecessor traversal to use an iterative walk whose visited set belongs only to that chain.

### Why

A stable entry value reaches a loop header by the entry edge and reaches it again at the back edge. A search beginning at the latch must see the header's provisional parameter when it comes around again.

### What worked

The unmodified compiler passed the 35 JS cases twice. With the SSA fix, the same JS tests passed twice, including native stdin under a collection on every allocation. Both toolkit modes reported 73 passed and both Mid modes reported 91 passed on the first correction.

### What didn't work

`npm run -s gate -- test --here --base 38fb680 --suites test/packages/toolkit` on the previous implementation failed in both modes with `reading from the loop latch first finds the header definition on the back edge: Expected values to be strictly equal:`. The failing JS assertion was `ctk-js: heap verifier: broken rule 4 at address 9288`. See CTK-MID-001 Step 2 for its original command.

`CTK_THIRD_PARTY=/tmp/ctk-api-quickjs.ueeU113n npm run -s gate -- test --here --base 38fb680 --suites test/packages/toolkit,test/packages/mid,typecheck/packages/toolkit,typecheck/packages/mid,typecheck/apps/js,definitions/dist,definitions/quickjs,task/program-c,task/program-js` failed at `src/std/ssa.ts(124,52): error TS2322: Type 'Block<any> | null' is not assignable to type 'Block | undefined'.` and the C suite had no wasi-libc data. Normalized the optional predecessor and declared WASI_LIBC in the ticket suite. I cancelled my obsolete `r5040` before any of its 2,210 items ran.

### What I learned

The traversal's lifetime was too long. A cycle of single-predecessor blocks is unreachable, but a cycle passing through a join may be an ordinary reachable loop.

### What was tricky to build

readIncoming also serves GC repair. A caller asking for the value before a block's first write may already have recorded its last write. Cache the intermediate predecessors without overwriting that caller's definition.

### What warrants a second pair of eyes

Check the latch-first and disconnected cases together. In the former the invariant must stay equal to the entry parameter. In the latter an undefined variable still gets its initial value.

### What should be done in the future

Include this correction in the next distributed checkpoint with the new program code.

### Code review instructions

Start in packages/toolkit/test/blocks.test.ts. Follow readIncoming through the header's addOperands call and back to the recorded parameter.

### Technical details

The rerun command was `CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base 38fb680 --suites test/packages/toolkit,test/packages/mid,typecheck/packages/toolkit,typecheck/packages/mid,typecheck/apps/js,definitions/dist,definitions/quickjs,task/program-c,task/program-js`. The narrowed cross-frontend suites are in CTK-MID-001/gate/61-program.ts.

The rerun passed all 43 focused items. The toolkit, Mid, C and JS counts were 73, 91, 33 and 35 respectively per mode. Both distribution checks passed. The in-progress Mid changes were present in the test snapshot.

Committed the repair in `328a7b1` and verified the updated vault report at `6fa1fcb`.
