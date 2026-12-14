---
Title: Protecting program meaning across shared compiler operations
Ticket: CTK-CORE-001
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://packages/mid/src/opt/gcroots.ts
      Note: Root placement and repair
    - Path: repo://packages/mid/src/opt/inline.ts
      Note: Legality of copying a callee
    - Path: repo://packages/toolkit/src/function.ts
      Note: Revision domains and cloning
    - Path: repo://packages/toolkit/src/lower.ts
      Note: Typed registration
    - Path: repo://packages/toolkit/src/value.ts
      Note: Use lists and edits
    - Path: repo://ttmp/2026/12/14/CTK-CORE-001--compiler-soundness-and-responsibility-audit/scripts/01-alias.mjs
      Note: Payload sharing observation
ExternalSources: []
Summary: Audit mutation, clone isolation, inlining, verification and pass preconditions, then move demonstrated safety obligations to their owners.
LastUpdated: 2026-12-14T11:11:52.929066157-05:00
WhatFor: Analysis, design and implementation guide for CTK-CORE-001.
WhenToUse: Before changing the implementation and when reviewing the resulting migration.
---

# Protecting program meaning across shared compiler operations

**CTK-CORE-001 · CTK-ARCH-003 · Design baseline 6e5cf36**

## 1. A caller with work left to do

Suppose `outer` calls `wrapper` and adds one to the result. The last action of `wrapper` is to transfer control to `answer`. If `answer` returns 41, the required result of `outer` is 42. Inlining replaces a call by a copy of the callee's instructions. Simply copying the tail transfer into `outer` can cause `answer` to return directly to the caller of `outer`. The addition disappears.

That is the type of error this audit must prevent. It can occur even when every instruction has a valid type. The safety question belongs where the compiler decides whether it may copy a body. Applications should be able to use a shared optimization without independently discovering every instruction that makes copying unsafe.

**Scope.** Review supported IR edits through the toolkit mutation API, plain metadata and side tables, function analyses, module clones, replay on stable inputs, typed operation lowerings, and Mid programs with the existing direct and indirect tail transfers and collection conventions. The example above is a proposed regression case. No miscompiled native result is claimed. One clone behavior was measured directly in this ticket.

**Result to deliver.** An ownership and legality audit, targeted fixes with regression tests, and a public account of which component establishes each invariant. Begin here before adding editable plans in CTK-MID-002 or migration dependencies in CTK-COMPILER-001.

## 2. Follow an edit through the toolkit

An intermediate representation (IR) has operations such as addition or a conditional branch. A function contains basic blocks. Each block ends in a terminator naming the next possible blocks. Those connections form the control-flow graph (CFG). A value also records the operations that use it. Replacing a value must keep the operand references and the reverse use lists consistent.

```text
old definition <------ use before edit
       |                      |
       | replaceWith(new)     | update argument
       v                      v
    detached           use -----> new definition
                            <---- reverse use list

      function revision changes
                  |
       analyses checked on next lookup
```

Read `packages/toolkit/src/value.ts` starting at `replaceWith`. `replaceUses` redirects users but leaves the old definition available for later removal. `erase` removes an unused value. `setArg` maintains the lists for one operand. A value may be used twice by one operation. Test replacing one input of `add(x,x)` and check the remaining relationship to `x` before deleting anything. Writing the argument array directly would bypass the bookkeeping.

`Fn._log` in `packages/toolkit/src/function.ts` advances the function revision and the owning module revision. Changes to block structure, edge targets and relevant terminator edits also affect `cfgRevision`. `fn.get(analysis)` caches by the analysis identity and the chosen revision. A change to a branch operand may change which paths a constant analysis considers feasible without changing the set of outgoing edges.

| Question | Valid dependency | Discriminating edit |
|---|---|---|
| Is block B structurally reachable? | CFG | Redirect an incoming edge |
| Can this branch be taken for these constants? | Operand values and CFG | Replace its condition without changing targets |
| Is a load removable? | Facts about the instruction and memory assumptions | Change the proof or program assumptions |
| Is a previous optimizer result reusable? | Stable input, implementation identity, slots and retained checkpoint | Edit the second of two same-named passes |

The simplest safe default for a function analysis is its full revision. Use `tk.analysis(name, compute, {on: 'cfg'})` only after showing that nonstructural edits cannot change the answer. A dependency on a mutable external table is different. Either derive the fact again at the stage that owns that table or give it a stable lifetime. No function revision can track an arbitrary host object.

### A first regression you can write

Build a function with entry, left and right blocks. Both successor blocks return distinct constants. Record a structural reachability analysis and an analysis of the actual constant predicate. Give each compute callback its own counter. Demand both twice before editing. Each counter should be one, because the second read sees the same revision. Now change just the condition from true to false with the operand API. Both successors still exist. The structural count should remain one and the predicate count should advance to two. A fresh lookup should report the other answer. Finally redirect an edge so one block has no predecessor and verify that structural reachability is recomputed.

That last operation may also change operand bookkeeping. Assert results and recomputation across demands rather than an exact internal revision delta. Run this case through the existing test suite in both check modes. The cache contract must remain useful even when diagnostic guards are disabled.

## 3. What a clone actually copies

A module clone allocates new functions, blocks and values, remaps operands and branch targets, reconstructs use lists and preserves origin links. Plain nested arrays and objects in module and function metadata go through `copyData`. Operation attributes are copied with an object spread. The code for side tables maps a new IR key to the payload retrieved from the original key. `tk.attr` in `packages/toolkit/src/data.ts` uses a weak map. Its optional replacement-following behavior is separate from cloning.

### Measured example

From the repository root, set `T` to `ttmp/2026/12/14/CTK-CORE-001--compiler-soundness-and-responsibility-audit` and run `node --conditions=ctk-source "$T/scripts/01-alias.mjs"`. The fixture builds an identity function, stores a list inside a value attribute table and puts a separate list inside plain module metadata. It clones the module, mutates both lists through the copy, then replaces only the copy's table entry. See `sources/alias.json`.

```text
source parameter A ----> payload {notes: []}
                                  ^
clone parameter B ----------------+

after setting a replacement on B

A ----> {notes: ["edited through copy"]}
B ----> {notes: ["replacement"]}
```

The parameters had different identities. The table payloads were identical by reference. The original metadata list stayed empty. Mutating the shared list changed the original observation. Replacing the entry for B did not change A's entry. None of this alone demonstrates a defect in a production client. It does disprove a blanket promise that every mutation through a clone is isolated.

**Proposed rule.** Treat attached facts as immutable values by default. Replace the entry to change it. Where a client truly needs a mutable payload, isolate it in the copy operation that owns the fork. `tk.replay(input, {copy, capture})` already supports a custom copy. Inspect every writer and every reader of the affected table. A payload holding IR references may need remapping to cloned values. A recursive copy of arbitrary JavaScript objects would lose identity semantics and would not resolve those references correctly.

```text
fork(input):
    work = input.clone()
    for each client-owned mutable table:
        locate corresponding old and new keys
        derive fresh payloads for the new keys
    return work
```

Use that pattern only for confirmed mutable data. Start with Query's `operator` in `apps/query/src/lower.ts` and the root marker `GC_ROOT` in `packages/mid/src/opt/gcroots.ts`. The latter holds a Boolean marker, for which payload mutation is irrelevant. If two unrelated clients need key remapping, consider exposing the mapping the clone already builds rather than making them reconstruct it from ordinal positions.

## 4. Put the tail-transfer check in the right layer

Read `packages/mid/src/opt/inline.ts` at `inlineCalls`. It collects direct call sites, checks metadata and recursion, applies size policy and copies a snapshot of an eligible callee. Elixir marks functions containing `tail.call` in `apps/elixir/src/mid/lower.ts`. Wasm marks functions with `return_call` or `return_call_indirect` in `apps/wasm/src/translate.ts`. Scheme can emit both Mid operations in `apps/scheme/src/lower.ts`. Verify the actual optimization route before attributing any failing result to Scheme.

```text
outer:      t = call wrapper()
            return t + 1
wrapper:    tail transfer answer()
answer:     return 41
```

A direct transfer names a function. An indirect transfer obtains the callee from a table. Both discard the current continuation, which is the work that would normally follow a call. Build each shape directly with `mid.program` in `packages/mid/test/opt.test.ts`. Reuse the local differential helper and an explicit expected value. Define a second case with an ordinary return, so a fix that disables all inlining would be detected.

Proposed conservative decision at the inliner, subject to the reproduction and inspection of other copy paths.

```text
canCopy(callee):
    if callee explicitly prohibits inlining: decline
    if copied body contains a tail transfer
       and copying cannot preserve the caller's continuation:
        decline
    apply existing recursion and growth rules
```

Check self-copying, nested copies, forced inlining and any snapshot taken before cleanup. A preference such as `alwaysInline` cannot establish semantic legality. If the current copying algorithm cannot repair either kind of tail transfer, first decline such bodies. A general rewrite to ordinary calls and joins is more complex and may change stack behavior. Leave that for a separate need. Retain unrelated uses of `noinline`, including user annotations and collector identity. Delete redundant frontend scans only after auditing all consumers of their metadata.

## 5. Collection, lowering and verification

A moving garbage collector can relocate an object during a call. A caller with a live pointer needs the new address. `keepGcRoots` finds live values, stores selected roots and in precise mode reloads them. In `packages/mid/src/opt/gcroots.ts`, `reaching` propagates information from collectors through direct callers, including tail transfers. An indirect path is handled conservatively. A transfer can discard its own frame while the original caller still has live roots.

Use the chain `caller -> wrapper -> collector`. The caller reads a live object after return. The wrapper tail-transfers. Exercise a collection that actually moves the object, then read a field by way of the caller's surviving value. Check release of the departing frame separately from preservation of the older caller. Coordinate the fixture with CTK-RUNTIME-001. A count of emitted stores alone cannot prove the reloaded value reached its uses.

At an IR boundary, `tk.lower(from,to,name).op(kind, callback)` supplies a typed source value, target builder, lowered arguments and block map. `.run(module)` constructs the destination module. Review the broad casts at the constructors in `packages/backend/src/x64/select.ts`, `packages/backend/src/a64/select.ts` and `packages/backend/src/rv32/select.ts`. Try typing one literal registration and one family of dynamically chosen keys. Record the actual diagnostics. Prefer narrowing the local key table. Extend shared generics only when the same deficiency occurs in another selector. Runtime checks of operation membership cannot substitute for type checks on the callback.

Verification involves distinct claims.

- `tk.std.verifySSA` in `packages/toolkit/src/std/passes.ts` checks structure and dominance for functions. A definition must be available on every relevant incoming path. Expression graphs require their own checks.
- `verifyMid` in `packages/mid/src/verify.ts` covers types, frame operations and the placement of facts. It does not prove each supplied assumption.
- The language oracle checks observable behavior. A valid IR can still return 41 in the example where 42 was required.

## 6. Work plan and exit evidence

1. Build a table of mutation sites, tracked revisions, external dependencies, consumers and existing verification. Start with `packages/toolkit/test/blocks.test.ts` and `packages/toolkit/test/replay.test.ts`. Write a regression for each confirmed gap. Include checking enabled and disabled.
2. Reproduce the tail cases and precise root chain separately. Make the smallest fix in the owner of each confirmed issue. Compare behavior with and without the affected transformation, including a legal optimization that must still be available.
3. Qualify typing changes with accepted and rejected registrations in `packages/toolkit/test/types.test.ts`. Update `packages/toolkit/docs/guide.md` alongside public changes. Correct the outdated statement about variable SSA construction in `packages/toolkit/README.md` against `src/std/ssa.ts`.
4. Through Gate, plan against the actual base and request targeted tests followed by a checkpoint. Cover both toolkit modes, distribution declarations, QuickJS and affected native targets. For changes to shared lowering or Mid retain reached real-world suites. Record gate IDs and remaining uncertainty in the diary.

The handoff to COMPILER specifies how to fork a reusable input. MID receives the tested inlining and root-order obligations. RUNTIME receives the caller-survival case. Distinguish facts established by tests from cases still under investigation.

### Later

- Whole-program proof certificates need a defined consumer and proof language. Local evidence and differential checks cover this audit.
- General tail-call rewriting needs a stack and continuation argument beyond the conservative legality decision.
- Automatic deep copying of arbitrary host graphs has no defined semantics for the current payloads.

## Implementation audit

| Invariant | Owner and action | Regression or diagnostic |
|---|---|---|
| Reverse uses count operand slots | `Value.setArg` and `replaceUses` maintain the indexed reverse lists. Direct writes bypass this API. | `test/linear.test.ts` checks duplicate operands and slot positions. |
| Cached facts depend on the right revision | `Fn._log` and the edge fragment advance revisions. A branch operand can change without a new successor. | `test/blocks.test.ts` counts both analysis callbacks around a predicate change and a redirected edge. |
| A branch owns its changes | `Module.clone` copies arrays and plain metadata. Side tables remap keys and retain payload references. Set a replacement on the branch. | `scripts/01-alias.mjs` demonstrates the hazard. `test/replay.test.ts` edits a returned result and reuses the sealed checkpoint. |
| Selection is a typed lowering | `Lowering.op` checks every operation name using the source IR. A64 and x64 generate names dynamically, so only that argument needs an assertion. RV32 needs none. | `test/types.test.ts` rejects the source builder in the destination callback. Backend tests exercise the actual selectors. |
| A normal caller must resume | `inlineCalls` examines the exact snapshot it would copy. A direct or indirect tail transfer rejects the copy even with a forced request. | Gate r6165 returned 4 where the outer continuation should produce 104. The guarded version passed both native hosts in r6175. The regression invokes the optimized binary via WebAssembly. |
| A caller keeps its live roots across a tail transfer | `keepGcRoots` already accounts for both tail instructions in reachability. `packages/run/test/tail.test.ts` lets a collector advance the live address by one word. | r6193 ran ten cases per mode on each host. The second invocation proves the reservation is reusable. |

The inliner deliberately retains calls whose bodies contain a tail transfer. Converting the transfer into a call and a continuation would also require an argument, result and exception policy. No client needs that extra transformation to protect program meaning.
