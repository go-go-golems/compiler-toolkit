---
Title: Moving three language compilers onto shared facilities
Ticket: CTK-LANG-001
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/index.ts
      Note: Observation and layout
    - Path: repo://apps/common-lisp/src/lower.ts
      Note: Control transfers
    - Path: repo://apps/elixir/src/compiler.ts
      Note: Ex graph and execution
    - Path: repo://apps/elixir/src/mid/session.ts
      Note: Term exchange
    - Path: repo://apps/scheme/src/calls.ts
      Note: Known targets
    - Path: repo://apps/scheme/src/index.ts
      Note: Direct and checked entry points
ExternalSources: []
Summary: "Migrate three language entry points with explicit stage ownership and preserve their existing language observations."
LastUpdated: 2026-12-14T11:11:58.093385868-05:00
WhatFor: "Analysis, design and implementation guide for CTK-LANG-001."
WhenToUse: "Before changing the implementation and when reviewing the resulting migration."
---

# Moving three language compilers onto shared facilities

**CTK-LANG-001 · CTK-ARCH-003 · Design baseline 6e5cf36**

## 1. What this migration must preserve

An editor can ask a compiler for an intermediate program, a target or the result of running a program. Those requests have different lifetimes. Reading an intermediate tree should not run a user's code. Producing another target should not mutate the source of an earlier result. Returning a language value can require copying data out of a heap before the next invocation.

This ticket moves three real compilers onto the declaration and composition conventions of CTK-COMPILER-001. It consumes the optimizer decisions from CTK-MID-002 and the runtime construction results from CTK-RUNTIME-001. Start by reading the landed contracts in those tickets. All graph shapes below are proposals. Preserve a simpler implementation when it supplies the same explicit dependencies, ownership and observations.

**Domain.** Preserve the supported closed Scheme programs, sequential Elixir modules and trusted Common Lisp source and resolved forms described in the three application READMEs. Preserve all currently supported execution routes for each subset, including the existing differences in what each host can represent. This is a compiler migration. No broader language compatibility claim follows from the suite counts.

## 2. Shared structure, different results

The frontend converts input into language-specific data. Lowering takes that representation to Mid, the shared typed intermediate representation. `MidProgram` in `packages/mid/src/program.ts` ties function bodies to the declaration table and features. `tk.std.verifySSA` checks structural properties of definitions and uses. `verifyMid` checks Mid types, frames and facts. Neither verifier understands the order in which a Scheme call evaluates operands or the way a Lisp cleanup restores bindings.

```text
source + options -> language representation
                           |
               +-----------+------------+
               |                        |
       inspect / direct route        lower to Mid
                                        |
                                verified program
                                 /      |      \
                           instance    Wasm    native
                               |
                       invoke with fresh inputs
                               |
                   decode while memory is valid
```

Only expose routes that exist for that language and host. For example, a direct Ex call uses the program that created a closure. A native Common Lisp example may project heap objects into scalar results. The application should own that distinction. For each route write down the argument representation, return representation, required runtime bindings and lifetime of memory.

## 3. Scheme — share expansion, choose a Core language

### Current behavior

In `apps/scheme/src/index.ts`, `compile` reads text, expands it to Core and calls `emit`. `compileNanopass` obtains input forms and checked L3 Core from `experiment` in `apps/scheme/src/nanopass/pipeline.ts`. Both call the ordinary lowerer. The result includes forms, Core, a program, an instantiation function, IR snapshots, Wasm emission and a convenience runner.

A Core binding is an object with identity and an owner. A new record with the same printed name cannot stand in for that object. `nanopass/languages.ts` checks canonical bindings, scopes and grammar restrictions. `nanopass/passes.ts` normalizes sequences, names predicates and captures intermediate operands. `calls.ts` identifies stable known callees. The language restriction at one step is a precondition of the next step.

### Proposed graph

```text
text + file -> forms -> expanded <--- modules
                          |    |
                          |    +--> L0 -> L1 -> L2 -> L3
                          |                           |
                     direct Core                 checked Core
                          |                           |
heap options ------> direct program          checked program
       |                                              ^
       +----------------------------------------------+
```

Use a single function to attach lowering for each endpoint. A direct demand must not evaluate the checked path. Two explicit output nodes are easier to reason about than a selector that depends on both programs. If inspection shows that lowering edits the shared Core, isolate that edit before exposing two consumers. Confirm that an initial binding and any decorated call information belong to the same Core instance.

Keep the file identifier with reading, the module map with expansion and the heap policy with program generation. An edit to the module map requires a new immutable input or explicit assignment. Altering a map through another reference is invisible to stage versions. Different invocations should create fresh runtime state as required by the existing entry points.

### Regression to understand first

```scheme
(let ((f (lambda (x) x)))
  (f (begin (set! f (lambda (x) 0)) 42)))
```

The current compiler reads the operator before evaluating the argument. The argument changes the cell holding `f`, but the already-read procedure returns 42. A normalization that rereads every operator after its operands would call the replacement and return zero. The test in `apps/scheme/test/nanopass.test.ts` also covers a case where a mutable value is read before a later write. Keep the precise exception for proven immutable targets. Recording extra temporaries can hide useful direct-call information.

Check that direct and checked routes agree on ordered observations, closures, rest calls, continuations, heap stress and repeated entry. Reuse `apps/scheme/test/engines.test.ts` for the existing cross-engine cases. The pinned Chibi reference requires 1,240 observations on Mid. One enclosing form can generate several events. The cross-engine tests cover selected programs. A complete Chibi run on Mid does not establish complete Chibi coverage on every other engine. The earlier CTK-REPRO-001 probe recorded 258 known targets on each route for its particular fixture. Treat that as a planning diagnostic, never as an instruction-count requirement.

## 4. Elixir — make Ex a reusable stage

### The current ownership problem

`apps/elixir/src/node.ts` invokes a short-lived Elixir parser to produce structured source. `apps/elixir/src/compiler.ts` groups clauses by name and arity, emits ordered decisions and executable Ex operations, discovers nested functions and captures bindings. `compile(source)` returns a module, snapshot support, a direct runner and lifted function information.

`apps/elixir/src/mid/lower.ts` currently calls `compile(source)` inside `lower`. This is convenient for a single backend request. A client that has already inspected an Ex module and then requests lowering performs the frontend work again. An apparent fix that passes only `ex.module` loses information used by dispatch. The lowerer also reads source clauses to determine publicly exported functions.

```text
quoted Source --> Ex compilation bundle -------> direct run
      |                |                        decision view
      |                |
      +-----------> language lowering <--------- specialize
                         ^                       heap policy
                         |
               runtime declarations
                         |
                verified Mid bundle
                  /       |       \
               Mid       Wasm     native
```

### Proposed cutover

Move the body of language lowering behind a function taking the actual Ex compilation and the associated source information together. A practical first representation is a record containing the source and the existing compile result. Derive exports from those same clauses. Preserve lifted definitions, the atoms associated with lowering, the compiled program, root statistics and elimination counts. A declaration must never mix an Ex graph from one module with another module's function table.

```text
frontend(source):
    return {source, ex: compile(source)}

lowerBundle(bundle, options):
    plan = computeLocalReplacements(bundle.ex, options)
    emit runtime, lifted dispatch and procedure bodies
    establish exports from bundle.source
    verify program
    insert precise roots and satisfy tail-call obligations
    apply selected Mid policy
    verify result and return execution bundle
```

Keep the existing session constructors in `apps/elixir/src/mid/index.ts` and `apps/elixir/src/native.ts`. Their shared `session` in `mid/session.ts` packs terms, calls the compiled export and decodes the result. A host closure from the Ex interpreter carries its defining program. This cannot be replaced by the printed function name or encoded as an ordinary portable JSON argument. Close native resources after use, including when a comparison fails.

### How to distinguish a useful optimization from an incorrect one

Use `apps/elixir/test/mid.test.ts`. Its allocation example calls `walk` for 12 iterations. The mathematical sum is 78. With specialization disabled the fixture expects a tuple, list cell and closure per iteration, giving 36 allocations. With specialization enabled it expects zero dynamic allocations for that loop. These are existing fixture expectations, not new measurements.

A program that eliminates all constructors but skips a field evaluation may also skip an arithmetic failure. Retain `first_error`, bad arity and guard behavior. Compare encoded terms or the existing expected failure names with the BEAM reference data and verify shared tails by identity. Exercise repeated collection and confirm the root top is restored. A turn of the specialization option should leave Ex compilation untouched.

## 5. Common Lisp — preserve multiple results through control transfer

`apps/common-lisp/src/index.ts` has two entry domains. `compile(source)` accepts resolved forms. `compileSource(text, options)` resolves text and builds an atom table. Both use `compileProgram`. `forms.ts` describes the language and computes layout. `lower.ts` emits the control flow. Typed resolved forms are useful fixtures in their own right and must not be round-tripped through a source printer.

```text
source text -> reader and resolver -> source + atoms
resolved forms -------------------> source + own atoms
                                            |
                                  layout and literals
                                            |
                                   procedures and run
                                            |
                   raw count + values + special cells
                                            |
                                 decode using memory
```

Make the shared unit a resolved program and its associated atom information. Decide whether constructing the literal image mutates the atom table before caching that boundary. Keep the layout with the code and decoder that depend on it. The exported `run` reserves enough result words for the closed program. The first result is the actual count. The following fixed-capacity region carries values. Special variable cells follow that region, even if a particular call returns fewer values.

```text
count = raw[0]
values = decode raw[1 .. 1 + count)
specials start at 1 + layout.capacity
decode values and specials with one decoder
finish before the next invocation reuses memory
```

A zero-length result and one integer zero are different. A decoder that places specials immediately after the actual returned values will misread a short result. A decoder rebuilt for every element can lose shared identity. See `apps/common-lisp/README.md` for the source example where `multiple-value-bind` supplies NIL for a missing value.

Use this existing example from the Common Lisp README to make the distinction concrete.

```lisp
(defun main (x)
  (multiple-value-bind (a b c)
      (values x (incf x))
    (values a b c x)))
```

At input nine, the first producer result is nine. Incrementing `x` yields ten. The binding for the missing third value receives NIL. The body returns four values in order, `9, 10, NIL, 10`. Compare the count as well as all four elements. Preserve the atom table that turns the tagged representation of NIL into the host observation.

A control test in `apps/common-lisp/test/transfer.test.ts` recurses while dynamically rebinding a special variable. At zero, a throw exits to an earlier catch. Each `unwind-protect` cleanup must run during the transfer. For input four, the cleanup sum is ten, the original binding returns to 77 and the returned sequence is one zero. Check the stack pointer before and after the call. Retain list identity, dotted tails, strings and text tests alongside this control case.

## 6. Migration sequence and handoff

1. **Pin the baseline.** Read each app's README and existing test fixtures. Capture named source identities and reference outcomes, including errors and unimplemented cases. Separate upstream comparisons from internally authored examples.
2. **Move Scheme first.** Compare direct and checked branches requested in opposite orders from one owner. Track which callbacks rerun after changing a file, a module mapping or heap policy. Return the program and decoder paired.
3. **Move Elixir next.** Coordinate the landing of runtime helpers and Mid policies before editing `mid/lower.ts`. Compare Ex-only requests with inspect-then-lower requests. Remove the duplicated compile step. Update the CLI and all callers together.
4. **Move Common Lisp.** Exercise both input domains with their real calling conventions. Compare raw counts, decoded objects and restored dynamic state. Add the smallest description needed for LAB to inspect the resolved program and layout.
5. **Integrate.** Expose only supported targets and verifiers. Record the actual graph inputs and execution lifetimes in the app guides. If the shared declaration has forced an unnecessary IR or second copy of a registry, send a concrete example back to COMPILER and simplify the shared interface.

CTK-CL-006 reported 408 verified originals, 27 helper-assisted matches, one accepted printed form and 21,393 blocked names in its ANSI inventory. Preserve the distinction and compare individual names. A net increase could hide losses. For Elixir, re-evaluate the actual pinned samples and upstream cases, not a single historical count. Preserve the Chibi baseline and check current Gate minima in `.gate.d/10-suites-packages.ts`.

Use the project's Gate events against the branch base for incremental and checkpoint verification. Shared lowering changes require the corresponding full coordinator plan. Measure compile work and execution cost separately on the supported hosts. Qualify the actual combined tree. An intern should be able to reconstruct which language route was used and how each result was obtained from the diary, scripts and reference identities.

### Later

- Completing the ANSI registry is a separate language-coverage project.
- Distributed Elixir processes and arbitrary BEAM programs exceed the sequential source domain.
- Exchanging raw language closures between compiled heaps needs a separate lifetime and ABI design.
