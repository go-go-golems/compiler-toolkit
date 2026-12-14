---
Title: Language runtime implementation diary
Ticket: CTK-RUNTIME-001
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/elixir/src/mid/heap.ts
      Note: Trace i32 semispace words
    - Path: repo://apps/scheme/src/heap.ts
      Note: Trace i64 compacting heap
    - Path: repo://packages/mid/src/trace.ts
      Note: Shared tagged range traversal
ExternalSources: []
Summary: Extract the common generated walk and preserve each collector, allocation boundary and host contract.
LastUpdated: 2026-12-14T12:07:59.44574746-05:00
WhatFor: Trace implementation decisions, commands and evidence.
WhenToUse: When reviewing this branch or repeating the checks.
---

# Language runtime implementation diary

## Step 1 — Follow references through the two moving heaps

I started from `207a9bd` in the language worktree. Extract the common generated walk and preserve each collector, allocation boundary and host contract. I recorded the reference boundaries before changing code so that a new result can be compared to a specific existing observation.

### Prompt Context

**User prompt (verbatim)** "Ok, impement, parallelize if you want, and have the agents commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)"

**Assistant interpretation** Extract the common generated walk and preserve each collector, allocation boundary and host contract.

**Inferred user intent** Make shared components useful for real compilers and leave a reviewable account of the changes.

### What I did

- In Scheme, `apps/scheme/src/lower.ts` identifies every i64 as a potential root at a call reaching `collect`. A tagged pair points past an eight-byte header. Collection forwards from fixed cells and stack, scans fields of temporary copies, uses the final compacted payload address in a forwarding record and reinstalls live text in a weak chain. The compiled host decodes while the instance owns the heap. `test/heap.test.ts` keeps a pair through 4,096 iterations under a 512-byte bound.
- In Elixir, `term` sets Mid's GC_ROOT marker. A four-byte reference points at a semispace object header plus one. Forwarding updates the header before scanning captures. The first closure word and every positive or negative integer limb are raw. Payload words are adjacent. Roots occupy eight-byte slots. `session` transfers an input graph before calling an export, then decodes before reset.
- Common Lisp's allocator checks and grows a per-call arena. JavaScript's Rtq runtime has its own slow allocation, root overflow, card table and class-based visitors. Neither is a second instance of these particular loops.

### Why

A return value alone can hide an incorrect mutation, leaked root frame or a missed error. I checked how existing tests observe these effects before selecting additional cases.

### What worked

`npm install --offline --ignore-scripts --no-audit --no-fund` linked 36 packages with no tracked changes. I read the gate policy, feature testing playbook, ticket guides, application code and reference fixtures.

### What didn't work

No runtime setup failures.

### What I learned

The root writer, clearer, reader and generated collector must agree on slot stride. The queue end may move as a child is copied. Only individual ranges have a stable end.

### What was tricky to build

The integration spans parallel branches. We agreed on toolkit endpoint labels and the Mid strategy input before editing the language clients.

### What warrants a second pair of eyes

Check coverage by route and distinguish offline reference fixtures from fresh external comparisons.

### What should be done in the future

Run the affected workspace suites and checkpoint against the branch base.

### Code review instructions

Open the application tests above and inspect `.gate.d/10-suites-packages.ts`. Compare the fixtures with the corresponding generation path.

### Technical details

The pre-change gate minima per checks mode are 100 Scheme, 26 Elixir and 62 Common Lisp. The coordinator handles the combined tree and shared-target qualification.

## Step 2 — Share the fixed walk and pin memory observations

I replaced the two language-specific pairs of loops with an emitter at the Mid control layer. The selected word width determines the load, store and packed field stride. Precise roots always advance by the Mid root-slot size. Forwarding is a code generation callback, so a caller can emit either a call or inline operations.

### Prompt Context

See Step 1. **Commit (code)** `5e0792f` — mid: emit fixed tagged ranges for Scheme and Elixir with precise root strides

### What I did

- Added `emitTraceRange` and `ROOT_SLOT_BYTES` in `packages/mid/src/trace.ts`, applied the stride to reservation, zeroing, stores, reloads and statistics in `opt/gcroots.ts`, and exported and documented the API.
- Changed both collectors to select root and field ranges. Each keeps its forwarder, dynamic scan, capacity checks and reclamation logic.
- Added a memory observation in `test/gcroots-precise.test.ts`. Incrementing instead of copying makes any missed or duplicate visit visible, including a write to padding.

### Why

A callback lets the test emit arithmetic and the compilers emit their own forwarding calls. Existing Mid controls handle edges including the loop backedge. A new runtime package or a common heap policy would require dependencies without eliminating additional duplication. Scheme grows geometrically with an exact fallback and Common Lisp uses an arena. I kept their different allocation routines.

### What worked

`git diff --check` passed. The escalated planner found five relevant workspace demands. `npm run -s gate -- test --base 207a9bd --suites test/packages/mid,test/apps/scheme,test/apps/elixir --detach` submitted r6169, tree `56bcb7c569afb4f4`, 78 items.

### What didn't work

`npm run -s gate -- plan test --base 207a9bd | head -25` initially reported

```text
gate: Command failed: git -C /tmp/ctk-arch-languages add -A
error: unable to create temporary file: Read-only file system
error: apps/elixir/src/mid/heap.ts: failed to insert into database
error: unable to index file 'apps/elixir/src/mid/heap.ts'
fatal: updating files failed
```

Reissued the planner with permission to write the worktree index. The tool submitted the selected suites normally.

### What I learned

Both collectors can take a single snapshot of the root limit. Updating an object may copy a child, so the outer scan still reads the current destination top for every object.

### What was tricky to build

The i32 fixture assigns distinct values to positions 0 and 8, stores sentinel words at 4 and 12, then packs fields at 16 and 20. An i64 increment carries into the high half. The zero-length range starts after the last field. These observations distinguish incorrect width, stride and inclusive end tests independently.

### What warrants a second pair of eyes

Review the caller's choice of the first field and skipping integer limbs, closure code IDs and Scheme text. Check the slot ordering in `keepPreciseRoots`.

### What should be done in the future

Collect the remote verdict and examine the pressure fixture logs.

### Code review instructions

Start at `trace.ts`, compare the final branches in the two collectors and review `git show 5e0792f`. Reproduce with the Gate request above.

### Technical details

The helper consumes fixed, aligned ranges whose final increment fits memory32. It opens the loop header and seals it after emitting the backedge. It allocates no runtime object or tag dispatch.


## Step 3 — Correct test fixture typing and measure both heap policies

The first runtime suite passed on both application hosts, then a separate TypeScript checkpoint caught the fixture's overly narrow parameter type. I changed the fixture to accept the actual module type and select the precise metadata at the one place that needs it. I measured calls on a reserved uu timing core using the same worktree as the language migration.

### Prompt Context

See Step 1. Additional user prompts (verbatim)

> so does "mid" play a special role as an IR in the compiler, or is it just an IR like any other that happens to be really fleshed out?

> alright, revise the docs accordingly, and then lets go

**Assistant interpretation** Express the shared runtime operation directly on Mid controls and document when the callbacks run. Mid is an ordinary IR in the toolkit with its own mature memory and control abstractions.

**Inferred user intent** Make the operations composable at their actual point of use and avoid extra frameworks.

**Commits (code)** `d33efb8` — test(mid): use the actual Mid module type for moving collector fixtures. `bd5e8eb` adds the shared timing protocol under CTK-LANG-001.

### What I did

- Applied the existing `ir.meta as ModuleMeta` convention in the test harness and removed two casts of entire modules to `never`.
- Updated the design guide with code-generation and inspection callbacks, the precise width/stride matrix and the rationale for direct emission.
- Ran the isolated language timing harness under the [language ticket](../../CTK-LANG-001--migrate-scheme-elixir-and-common-lisp/scripts/measure.mjs). Reviewed all pressure results and source comparisons.

### Why

Runtime tests verify generated behavior. Gate's workspace typecheck is a separate suite. Using a correctly typed test fixture is safer than a third cast that would hide a mismatch in the module's interface.

### What worked

[Gate r6169](../sources/runtime.txt) passed all 78 items in 5 minutes 58 seconds, covering Mid, Scheme and Elixir. The pre-migration application counts were 100 Scheme and 26 Elixir per mode and host. Mid passed 94 per mode on uu. The isolated measurement r6315 passed on CPU 15 of uu. The pressure fixture returned 1 on both Scheme routes. Each ordinary run collected 1,024 times, reclaimed 98,208 bytes and copied 328 bytes in its last collection. Stress runs collected 4,097 times and reclaimed 98,280 bytes. The normal result reproduces the historical pressure observation.

### What didn't work

`npm run -s gate -- checkpoint --base 207a9bd --suites typecheck/apps/scheme,typecheck/apps/common-lisp,typecheck/apps/elixir,typecheck/packages/mid --no-supersede --detach` submitted r6302. All three applications typechecked. The Mid diagnostic at `test/gcroots-precise.test.ts(534,23)` was TS2345, ending in

```text
Types of property 'meta' are incompatible.
  Type 'Record<string, any>' is missing the following properties from type 'ModuleMeta': fnNames, funcTypes, types, imports, and 2 more.
```

`npm run -s gate -- log r6302 typecheck/packages/mid@x64` initially reported `gate: no forwarded socket from manuel@uu.local after 15 s:`. Retrying with `npm run -s gate -- log r6302 typecheck/packages/mid` returned the diagnostic. `rg -n 'run\\(' packages/toolkit/src/module.ts` reported `No such file or directory (os error 2)`. The actual module definition is in `packages/toolkit/src/function.ts`.

### What I learned

The toolkit's module exposes an open metadata record. The program builder populates the Mid-specific fields. Only reading `fnNames` needs that knowledge in the mock runtime.

### What was tricky to build

The Elixir walk keeps no object live across collection when constructors do not escape. Its 4,096 iterations allocate 12,288 times without specialization, reaching 60 occupied bytes normally and 12 with collection on every allocation. Both show zero peak copied live bytes. The separate shared-tail and closure fixtures exercise actual moves. Specialization eliminates all 12,288 allocations and both measurement variants return with a zero root top.

### What warrants a second pair of eyes

Examine high-half carry, i32 padding sentinels and the two runtime forward callbacks. The new helper follows the fixed range only. The evolving queue remains language-specific.

### What should be done in the future

Use the combined integration result for broad target qualification. The timing measurements are observations under the recorded workload.

### Code review instructions

Open [the raw JSON lines](../../CTK-LANG-001--migrate-scheme-elixir-and-common-lisp/sources/ctk-lang-001.jsonl) and the language diary for the exact invocation. See `git show d33efb8` for the scoped typing fix.

### Technical details

`npm run -s gate -- checkpoint --base 207a9bd --suites typecheck/apps/scheme,typecheck/apps/common-lisp,typecheck/apps/elixir,typecheck/packages/mid,test/packages/mid --no-supersede --detach` submitted r6342 with 26 items after the fixture correction. The full coordinator plan is separate. While r6342 queued behind another timing request, `npm run -s gate -- test --here --base 207a9bd --suites typecheck/packages/mid --no-supersede` passed the [corrected Mid typecheck](../sources/typecheck.txt) in two seconds. Local request IDs restart at r1. See the respective receipts to distinguish these runs.

### Final checkpoint

`npm run -s gate -- wait r6342` returned [a passing verdict](../sources/checkpoint.txt) after 17 minutes 23 seconds for all 26 requested items. The root test suite was part of 99 passing Mid tests per mode on x64, including other branches' recently merged Mid regressions. Scheme, Elixir, Common Lisp and Mid all passed typechecking. The elapsed time includes queuing. `npm run -s gate -- explain r6342` attributed the wait to the shared capacity limit while the timed job j6349 ran. This is a narrowed language and Mid checkpoint. The coordinator handles combined integration.

Review the corrected test at `d33efb8`, the runtime diary and guide at `0ddd9ef` and the cross-language evidence at `756baf0`. A pre-commit `git diff --cached --check` reported `02-language-runtime-implementation-diary.md:208: new blank line at EOF.` I trimmed the diary and checked again before committing. `docmgr doctor --ticket CTK-RUNTIME-001` and `docmgr doctor --ticket CTK-LANG-001` both reported all checks passed.
