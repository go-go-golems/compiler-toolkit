---
Title: Condition classes diary
Ticket: CTK-CL-013
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: apps/common-lisp/src/world/types.ts
      Note: "Nominal ancestry and current membership checks."
    - Path: apps/common-lisp/src/world/condition-classes.ts
      Note: "Class definitions, initialization, slot operations and reporting."
    - Path: apps/common-lisp/test/condition-classes.test.ts
      Note: "Condition type, storage and relocation tests."
ExternalSources: []
Summary: "Design and qualify nominal type membership and condition construction."
LastUpdated: 2026-12-15T10:20:02.492761428-05:00
WhatFor: "Follow the state, slot roots and dynamic initialization of condition classes."
WhenToUse: "Read before extending conditions or merging their metadata with general class support."
---

# Condition classes diary

## Step 1 — Define one relationship for conditions and type queries

I read the CTK-CL-013 design and its reference trace, then checked the planned API against the active changes in World, Machine and MacroRuntime. My assigned scope is nominal type membership, condition classes, accessors and their tests.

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

**Assistant interpretation** Use the live Lisp machine to construct and inspect standard and user-defined conditions. Coordinate dynamic handling, reports, debugging and integration with their respective owners.

**Inferred user intent** Bind condition behavior to actual Lisp objects so a handler can inspect the same datum and use a restart under moving collection.

### What I did

Read `types.ts`'s proposed interface in the 013 guide, `World`'s cell roots, `Heap.allocate`, `Machine.install`, `Machine.call`, `MacroRuntime.macro` and the Syntax helper. Reviewed [DEFINE-CONDITION](https://www.lispworks.com/documentation/HyperSpec/Body/m_defi_5.htm) and [MAKE-CONDITION](https://www.lispworks.com/documentation/HyperSpec/Body/f_mk_cnd.htm).

### Why

A common type service is needed by handler discrimination, ordinary TYPEP calls and the later packages and array work. Register nominal names by Word identity. Build a condition's instance slots in a traced heap record. Keep class definitions and dynamic expressions alive through the class service.

### What worked

The existing machine already supports nested function calls and SETF function identities. An EVAL-WHEN form can expose definitions at compile time and reconstruct them during loading using ordinary generated syntax.

### What didn't work

An early grep pattern in `names.ts` contained an unescaped star and produced `grep: warning: * at start of expression`. I used explicit names in subsequent checks. No execution requests were made outside Gate.

### What I learned

A shared slot's initializer runs in the definition environment. Local slots evaluate missing defaults in the dynamic environment of construction. Both need the defining lexical bindings, so generated closures are appropriate for both.

### What was tricky to build

Multiple inheritance can expose the same slot declaration through multiple paths. A precedence order and one effective slot per name avoid double initialization and lost inherited readers.

### What warrants a second pair of eyes

Check every initialization function and class value across GC, duplicate keyword arguments, and class metadata replacement on redefinition.

### What should be done in the future

Test source and compiled-file paths in separate worlds, shared slots, multiple parents and negative calls. Reconcile the runtime type service with the later CTK-CL-014B algebra.

### Code review instructions

Start in `apps/common-lisp/src/world/types.ts` and `condition-classes.ts`. Inspect record layout and primitive registration before exercising `test/condition-classes.test.ts`.

### Technical details

The baseline branch commit for Gate is `c94d12a`. I will use the existing compiler environment, checked primitive form, collector roots and fault carrier. No new loader or VM facility is needed here.

## Step 2 — Implement membership and compile class definitions

The machine can install host procedures and call Lisp closures in the same dynamic environment. I used both mechanisms. DEFINE-CONDITION now emits ordinary EVAL-WHEN code that installs a class during compilation and load. Each initializer is a lexical closure, and each named accessor dispatches using the actual object's condition ancestry.

### Prompt Context

**User prompt (verbatim)** See Step 1.

**Assistant interpretation** Build the reusable type and condition operations first, then verify that nested callbacks and compiled definitions use the same runtime.

**Inferred user intent** The implementation should support recovery with real Lisp data and real user-defined behavior.

**Commit (code)** `a4f6b88` — "feat(common-lisp): share nominal type membership and ordered condition ancestry"

**Commit (code)** `73e88e9` — "feat(common-lisp): compile condition initializers, reports and inherited slot access"

### What I did

- Defined `Types.of`, `matches`, `define`, `derives` and `precedence`. Shared `compareReal` with the arithmetic primitive implementation. The coordinator added its export and owns the World and machine integration.
- Implemented [the class precedence ordering](https://www.lispworks.com/documentation/HyperSpec/Body/04_cea.htm) over direct ancestry constraints. A tie selects the direct parent of the most recently emitted subclass. The ordering is cached by type name and invalidated by a definition.
- Added standard slot readers and nominal types, with SIMPLE-CONDITION defaulting its format arguments to NIL. Implemented user slots, multiple initialization keys, default-initarg and initializer closures, shared values, lexical report functions, inherited readers, named and SETF writers.
- Registered slot introspection through the same access and update helpers at the coordinator's request. A private uninterned symbol distinguishes an unbound instance slot from a slot containing NIL.
- Exercised condition family ancestry, swapped parent order and inconsistent ordering, type intersections, numeric boundaries, standard slot fields and identity, lexical captures, class defaults and reporting, failures and independent file loading.

### Why

Class precedence is visible when names, readers or defaults overlap. Preorder traversal of a diamond can reach a common ancestor before a more specific branch. Registering the same generic name repeatedly as a plain closure would lose methods of previously defined conditions. One ordinary host entry per name selects the applicable declaration at invocation.

### What worked

Gate tree `a3d6a780c975ae97` passed 51/51 items with 297 passing tests in each mode plus typecheck. This run covered the class/slot implementation before the later explicit SLOT-VALUE registration. The source and compiled paths both retained inherited initializers and callable reports. See `sources/classes-classes.txt`.

### What didn't work

The shared Gate command for these attempts was

```sh
npm run -s gate -- test --here --base c94d12a --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp
```

- The first `tmux new-session -d -s cl013-classes-types` submission wrapping that command failed with `The automatic permission approval review did not finish before its deadline. Do not assume the action is unsafe based on the timeout alone. You may retry once, or ask the user for guidance or explicit approval.` The authorized retry succeeded.
- Tree `cb0c54f2da18e3ba` reported `TYPEP primitives recognize intersections, exact interval endpoints and typed literals: unknown heap handle`. See `sources/classes-types.txt` and `sources/classes-type-failure.txt`. The reader releases the previous form at the start of `read()`. My fixture held an unregistered word across a second read. Parsing both operands as the children of one occurrence retained the correct lifetime.
- Tree `6e3fc07888de75f4` passed the type tests and typechecking. The remaining two file-level failures were `recovery.lisp:0: unbound variable *HANDLERS*` in the parallel recovery work before Session integration. See `sources/classes-lifetime.txt`. The subsequent integrated run passed.
- An early file search using the pattern `apps/common-lisp/src/world/*condition*` returned `zsh:1: no matches found: apps/common-lisp/src/world/*condition*` before the class files existed. I used the agreed interfaces and then rechecked the new integration code.

### What I learned

Reconstructing class definitions at load time is sufficient to relocate captured functions. The compiler can instantiate a condition immediately in a compile-time-only form, then shut down before a fresh target loads and constructs instances.

### What was tricky to build

A child can reuse an inherited slot name and provide a new initarg. Its own initializer has priority, and if absent the inherited initializer must remain visible. Effective slot selection collects declarations along the linearized ancestry, checks supplied argument order across all matching keys, and evaluates defaults only when required.

### What warrants a second pair of eyes

Check redefinition and collection of old metadata. The current object service implements condition-specific dispatch. CTK-CL-015 will supply the general class and method system.

### What should be done in the future

Re-run after the SLOT-VALUE additions and the coordinated list type-error refactor. Retain the integrated ANSI ledger separately from these scoped application results.

### Code review instructions

Read `Types.linearize` and `ConditionClasses.make`. Follow the lexical report test into the Session's report service. For the lifetime correction compare `Reader.read` at the previous `close()` with the one-occurrence test fixture.

### Technical details

The record starts with the nominal name, followed by pairs of slot names and values. The class metadata holds shared cells, defaults, report closures and documentation. The service's root source enumerates the current definitions. `close` unregisters this source.

## Step 3 — Check lifetime, inherited defaults and direct slot operations

The integration owner requested SLOT-VALUE and ordinary slot operations for condition instances. I wired them to the same accessors and added tests for missing slots, unbound slots, supplied NIL, shared class slots and metadata lifetime. Later type algebra and general CLOS support can build on the current behavior without exposing the record layout to application code.

### Prompt Context

**User prompt (verbatim)** See Step 1.

**Assistant interpretation** Verify both the normal public path and collector ownership when a class is replaced.

**Inferred user intent** Keep standard and generated accessor operations coherent, and prove that unrelated worlds remain independent.

**Commit (code)** `73e88e9` — "feat(common-lisp): compile condition initializers, reports and inherited slot access"

**Commit (code)** `aa14f52` — "test(common-lisp): verify class redefinition releases roots and lexical reports see inherited defaults"

### What I did

- Added `SLOT-EXISTS-P`, `SLOT-BOUNDP`, `SLOT-VALUE` and its canonical SETF function, plus `SLOT-MAKUNBOUND` for condition instances. Assigned values use the same declared-type checks as named writers.
- Replaced a condition definition while keeping a separate world with the original definition. A direct heap liveness query confirms the old shared list is reclaimed.
- Tested inherited defaults, duplicate initargs and a report selected by a lexical FLET binding. An inherited default with a side effect runs once and a more specific definition overrides the parent's other default.
- Captured the complete local verdict and per-test observations in `sources/classes-slots.txt` and `sources/classes-observations.txt`.

### Why

An instance slot containing NIL is bound. A slot removed by SLOT-MAKUNBOUND remains defined. A class slot belongs to a single defining class even when it is observed through two different instances. The implementation has to distinguish all three situations during both reads and mutation.

### What worked

The Step 2 Gate invocation on tree `dc08ee4201e4af9b` passed all 51 selected x64 items. Checks-off and checks-on each passed 301 tests, including all ten tests in `condition-classes.test.ts`. Typechecking passed. The coordinator's subsequent list-argument migration ran on tree `09aa766909a62aa2` and passed 53/53 items, including 310 tests in each mode and typechecking. See `sources/cl013-typed.txt`.

### What didn't work

No case in the scoped run failed. During the independent ANSI replay, a preliminary setup reported `define-condition-17:0: unbound function CONDITION-17-REPORT`. The fixture registered the named function after its use. The replay owner checked the original source and confirmed it defines the function first. I left the lexical FUNCTION implementation intact and relayed the dependency to the replay owner.

### What I learned

For the tested redefinition, replacing the class registry entry and invalidating ancestry order is sufficient to release the old shared storage while preserving access by name. The representation makes no general instance migration guarantee after arbitrary slot layout changes.

### What was tricky to build

The slot writer must validate the full chain of redeclarations before updating storage. Unbinding skips the value check and returns the instance. Ordinary assignment returns the stored value. A separate implementation for SLOT-VALUE would have duplicated these rules.

### What warrants a second pair of eyes

At the CTK-CL-015 boundary, review generic method combination and layout migration. The current precedence and dispatch rules apply to condition accessors. The CTK-CL-014B guide tracks type normalization, compound type relations and the certainty requirements of SUBTYPEP.

### What should be done in the future

The coordinator owns full two-host qualification and the reviewed ANSI result ledger. Keep these results separate from local unit and integration counts.

### Code review instructions

Read the three final tests in `apps/common-lisp/test/condition-classes.test.ts` and compare the conditional access logic in `ConditionClasses.read`, `bound` and `write`. Follow the root provider while the redefinition test changes the declared parent from WARNING to ERROR.

### Technical details

The selected observations come from local Gate job `58550b-j2`. The fixture exercises both signed and unsigned type constraints, standard slot names, lexical report forms, priority of defaults, slot sharing, independent compiled-file loading, and explicit collections. No speed claim is inferred from instrumented test durations.

## Step 4 — Separate inherited initialization from inherited storage

On reviewing [slot inheritance](https://www.lispworks.com/documentation/HyperSpec/Body/07_ec.htm), I identified a difference between an inherited class slot and a redeclared class slot that inherits its initializer. A child can explicitly request shared allocation for a slot of the same name. It owns a new cell even when the initializer still comes from the parent.

### Prompt Context

**User prompt (verbatim)** See Step 1.

**Assistant interpretation** Apply the same effective slot declaration order to shared and instance initialization.

**Inferred user intent** Preserve the semantics of actual user-defined conditions when declarations overlap.

**Commit (code)** `0a34cd5` — "fix(common-lisp): inherit shared slot initializers in class precedence order"

### What I did

- Extracted the grouping of slot declarations by name. Added prospective ancestry lookup so the new definition can find inherited initializers without seeing a stale declaration during replacement.
- Evaluated the most specific initializer present and checked inherited type requirements before publishing the newly initialized shared value.
- Added a regression for a parent, a subclass redeclaring its shared slot and a descendant inheriting that second cell, plus unsigned-byte endpoint cases. Re-ran the Gate invocation in Step 2 after the coordinator's list-checking migration in `764d206`.

### Why

The declaration controlling the allocation and the declaration providing the initialization expression can be different. Evaluating only an initializer present in the most specific declaration would leave the newly allocated cell unbound.

### What worked

The regression read 1 from the parent, 2 from the subclass and 2 from the descendant. The initializer had executed twice. Mutation through the descendant was visible in the subclass alone. Local Gate tree `ebfc9a4546cd6e0e` passed 53 of 53 selected items on x64. Both modes passed 311 tests, including all eleven condition-class cases. Typechecking passed. See `sources/classes-inherited.txt`.

A separate observation on the independent replay job `5680cb-j2` confirmed all 55 selected numbered CONDITION-* cases matched after the fixture correction. This is a subset observation on the prior tree. The broader replay in `sources/ansi-replay2.txt` still recorded a WARN.14 disagreement owned by the signal path.

### What didn't work

The pre-correction implementation applied inherited initializer selection only to instance construction. I found the omission by code review. The corrected run had no failures. I did not run the new test against the pre-correction revision.

### What I learned

A prospective class order makes inherited defaults available while the old definition is still installed, without mutating the registry to inspect it.

### What was tricky to build

The current class binding must be excluded from its own inherited declaration search during redefinition. Passing the proposed direct parents through the precedence computation handles this case while preserving inherited methods and defaults.

### What warrants a second pair of eyes

A later general method system should reuse the precedence algorithm and decide how existing instances migrate when slots change. This service implements nominal condition dispatch with named slots and basic compound membership. It does not claim full type or CLOS conformance.

### What should be done in the future

Keep the three-class regression through the CLOS migration. The coordinator owns the final two-host and full regression evidence.

### Code review instructions

Inspect `Types.precedence` with explicit parents, `fields` and `ConditionClasses.install`. Compare the final test in `test/condition-classes.test.ts` with the earlier slot and redefinition tests.

### Technical details

The first appearance of a slot in the ordered declarations determines the storage owner. Searching those same declarations for the first supplied initializer determines the expression. The new shared value is retained across validation and registration.
