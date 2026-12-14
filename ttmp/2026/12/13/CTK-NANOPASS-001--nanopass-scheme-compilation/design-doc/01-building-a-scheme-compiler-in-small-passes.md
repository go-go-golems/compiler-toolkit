---
Title: Building a Scheme compiler in small passes
Ticket: CTK-NANOPASS-001
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/scheme/src/core.ts
      Note: Binding identity and grammar
    - Path: repo://apps/scheme/src/expand.ts
      Note: Expansion and continuation conversion
    - Path: repo://apps/scheme/src/lower.ts
      Note: Closure layout and evaluation order
    - Path: repo://apps/scheme/test/chibi/coverage.tsv
      Note: Reference event IDs
    - Path: repo://apps/scheme/test/chibi/whole.ts
      Note: Whole file observer
    - Path: repo://ttmp/2026/12/13/CTK-NANOPASS-001--nanopass-scheme-compilation/scripts/01-probe.mjs
      Note: Reproducible design experiment
ExternalSources:
    - https://www.cs.tufts.edu/comp/150FP/archive/kent-dybvig/nanopass.pdf
    - https://docs.racket-lang.org/nanopass/index.html
    - https://github.com/ashinn/chibi-scheme/blob/3e5654a8226770679848c692fc14f228a8c57269/tests/r7rs-tests.scm
Summary: "Can the production Scheme front end support small, separately checkable transformations?"
LastUpdated: 2026-12-13T20:43:34.274942271-05:00
WhatFor: "Design and evaluate the compiler reproduction."
WhenToUse: "Before implementing or reviewing this study."
---

# Building a Scheme compiler in small passes

**CTK-NANOPASS-001 · child of CTK-REPRO-001 · design based on main at 5490a1b**

A compiler often handles many language features at the same time. The Nanopass method gives each transformation a small job and describes the language before and after that job. In this experiment, begin with the existing Scheme compiler. Introduce a sequence of narrower forms between expansion and Mid lowering. Determine whether the extra boundaries make errors easier to localize and whether the cost of constructing and checking those forms is acceptable.

The principal acceptance criterion is demanding. Run the same complete pinned Chibi program through the experimental pipeline and preserve all **1,240 ordered observations**. The production pipeline has that recorded result today. The proposed pipeline has no conformance result yet.

## 1. Where a small Scheme expression goes

Start with a closed source file. An import makes the base library available. A `let` introduces a lexical binding, which means a particular declaration to which occurrences of a name refer. A lambda expression creates a procedure. Calling it with 2 binds y to 2 while retaining access to the earlier x.

```scheme
(import (scheme base))
(let ((x 40))
  ((lambda (y) (+ x y)) 2))
```

The expected numeric answer is 42. The spelling of x does not identify its declaration. An inner binding with the same spelling can denote a different value. Expansion replaces references by objects representing bindings. Because the lambda uses an x declared outside itself, x is a free variable of the procedure. A closure pairs the procedure with the values or locations needed for such references.

The local probe called the exported `read` and `expand` on this file. It observed a `let` at the root, **58 procedures** and the following part of procedure 0. Most generated procedures serve the implementation of the source language. Counting source lambdas would drastically underestimate the traversal work.

| Role | Name | Binding ID | Storage |
|---|---|---|---|
| Parameter | y | 1 | Direct value |
| Capture | x | 0 | Direct value |
| Capture | %wide-+ | 2 | Cell |

The procedure body is a call. The helper in a cell handles numeric addition beyond a simple machine operation. A cell is shared mutable storage. Capturing its address allows a recursive initializer or mutation to change what a later read obtains. Replacing that address with the current contents would change program behavior. The script also found many distinct bindings with spelling x. IDs in this table describe this experiment, not the required numbering of future versions.

## 2. Current implementation and the experimental boundary

Read `apps/scheme/src/index.ts:11-31` first. `compile(source,file?,modules?)` reads datums, expands them to Core and calls `lower(core)` to build a Mid program. The returned object exposes the intermediate values, a fresh instance, a decoded run result and a Wasm emitter. Mid is the representation used by the shared execution machinery. Observe the program on Mid for this comparison so that backend variation cannot explain a mismatch.

```text
read(source) -> Datum[]
     |
expand(forms, modules)
     |  resolves names, expands syntax, adds library code
     |  converts continuations if capture is used
     v
  Core L0 --------------- direct lower ---------+
     |                                         |
     +-> L1 -> L2 -> L3 -> same lower ---------+
                                               v
                                      Mid + Scheme host
                                               |
                                      ordered observations
```

Study four implementation details before editing.

- `src/reader.ts:2-4,169` represents source locations on atoms and forms. `src/expand.ts:57-67` assigns a binding ID, records its owner and tracks captures. Locations must survive any inserted expression.
- `src/core.ts:7-25,53-72` defines `Binding`, `Procedure`, `Expr` and `Core`. The lambda node contains a procedure number. Its body lives in the separate procedure table. Traversing only `main` misses procedure bodies.
- `src/expand.ts:445-446` returns `continuations(core)`. In `src/continuations.ts:3-25` this is an identity operation when `%capture` is absent. Otherwise it represents a return path as a procedure. This is already a form of continuation-passing style. A new pass after expansion must handle both cases.
- `src/lower.ts:48-57,254-311,372-398` uses the outer recursive binding group for roots, establishes recursive cells before evaluating their initializers, and uses the same free-variable order at closure creation and entry. It evaluates a call operator before its operands. Preserve this compiler's order for reproducibility.

## 3. Specify each intermediate language

Read [Sarkar, Waddell and Dybvig](https://www.cs.tufts.edu/comp/150FP/archive/kent-dybvig/nanopass.pdf) for the motivation and the [Racket Nanopass manual](https://docs.racket-lang.org/nanopass/index.html) for `define-language`, language extension and `define-pass`. The Racket framework can generate traversal for unchanged productions. In TypeScript the first experiment uses the existing discriminated union and one exhaustive rebuilding traversal. Each pass states the production it changes and has a structural verifier. This tests the method without building a macro system.

**Supported inputs** are closed programs already accepted by this revision of CTK Scheme and their supplied module maps. The internal input is the complete expanded Core, including library procedures, recursive groups, rest arguments and the existing continuation conversion. The stages below restrict subsequent Core trees. No subset is selected at runtime and no form is silently sent back through the direct pipeline.

| Stage | Added restriction | Reason |
|---|---|---|
| L0 | Current Core invariants | Preserve the production baseline |
| L1 | A begin has multiple items and no immediate begin child | Make sequence order explicit |
| L2 | Every if test is a literal, constant or binding read | Separate predicate evaluation from control transfer |
| L3 | Every call operator and call or primitive operand is an atomic value read or literal/constant | Make evaluation order inspectable |

L3 is a restricted, ANF-style form. Administrative normal form gives names to intermediate computations. This experiment leaves branching and recursive initialization in Core's existing shapes. It does not claim a canonical ANF for every production. Keep the types for each stage as checked wrappers with the pass's output type accepted by the next function. Only a verifier can construct a checked wrapper. The AST inside remains ordinary Core, which lets the current lowerer consume it directly.

### L1. Normalize sequences

Rebuild every child, including each initializer and every procedure body. Splice a nested `begin` directly inside another `begin` into its parent. Replace a sequence containing a single item by that item. The final expression remains in tail position, where the enclosing procedure returns its result directly. Keep the original source span on each child. Do not flatten across a binding, conditional or lambda boundary. Restrict the traversal to the existing nonempty Core sequences.

### L2. Name a test in the scope in which it runs

Consider `(if (p x) (f x) (g x))`. Allocate a fresh binding t and replace the expression with `(let ((t (p x))) (if t (f x) (g x)))`. Only the selected branch executes. Hoisting the two calls would change both effects and termination. Use Scheme truth as already implemented by `lower`. In particular zero is true.

### L3. Preserve the instant at which each operand is read

A mutable binding read is syntactically simple but its value can change during evaluation of a later operand. In the expression below, CTK reads x before updating it. Deferring that read to the final call would pass 2 as the first argument.

```scheme
(let ((x 1))
  (cons x (begin (set! x 2) x)))
```

Use the base import from the first listing. The expected pair under the current lowering order is `(1 . 2)`. The simplest safe initial policy is to bind the operator and **every** operand once, left to right, using fresh nonrecursive one-binding lets. Even an initially simple read is frozen. The extra lets are a measurable cost. A later optimization could remove temporaries after proving that no intervening evaluation can affect the read.

```text
rewriteCall(e, owner):
    parts = [e.operator] followed by e.args
    rhs = map(rewriteChildrenAndSelf, parts)
    vars = freshBindings(parts.locations, owner)
    tail = copy e with operator = get(vars[0])
                       and args = gets(vars[1..])
    for i from last index down to zero:
        tail = letOne(vars[i], rhs[i], tail)
    return tail
```

The construction loop runs backward so the outermost let evaluates the first expression. The result of the call remains in the original tail position. For primitives omit the operator slot. Keep the `small` and `spread` fields on calls. Revisit only the input nodes. Recursively normalizing the new call again would introduce an endless sequence of temporaries. Leave the outer recursive group intact and transform its right-hand sides independently.

## 4. Implement the experiment inside the workspace

Keep the experimental route in `apps/scheme/src/nanopass/`. A separate workspace would require exporting Scheme host internals or copying the fixture harness. The existing test tree already has access to both. Preserve the default `compile` path as the comparison the research requires.

```text
normalizeSequences(Core) -> Checked<L1>
namePredicates(Checked<L1>) -> Checked<L2>
nameOperands(Checked<L2>) -> Checked<L3>
verify(stage, core) -> checked stage value
experiment(source, modules) -> stage graph
```

1. In `walk.ts` implement an exhaustive child traversal over `Expr.kind`. Start with an identity transformation and verify that every body and initializer is visited. Copy changed procedure records. Share the original binding objects, free sets and text table read-only. Copy the bindings array before appending temporaries. Use the next array index as the new ID, the current procedure ID or main owner, and `cell=false`. The generated lets never span procedures.
2. In `languages.ts` verify that every binding reference denotes its canonical object, every procedure reference resolves and each stage restriction holds. Check scope in evaluation order. For a recursive group put all binders in scope before visiting initializers. For the generated single lets visit the initializer first. Check a procedure relative to its parameter, rest and captured bindings, including the runtime's root convention. Read `src/continuations.ts:105-141` before writing this verifier. In the converted program, global recursive locations are roots and can be omitted from a free set. The existing `captures` routine mutates ownership and clears free sets, so calling it on shared records would contaminate the baseline.
3. Implement `sequences.ts`, `predicates.ts` and `operands.ts`. Record counts of newly introduced bindings and locations per pass. A location on a generated let should identify the original expression being named.
4. In `pipeline.ts` use `tk.graph` with one node per checked stage. See `packages/toolkit/src/stages.ts:33-83` and `apps/query/src/compile.ts:97-103`. Adding a Core-specific walker locally covers binding scopes that a toolkit value rewrite does not encode. Avoid converting Core to a parallel family of toolkit operations and back merely to demonstrate use of the API.
5. Factor the existing program-instantiation portion of `src/index.ts` into a shared internal function if needed. `src/host.ts:21-34` already provides `createInstance(program,observe,system)`. Both routes must use the same host services, decoding and fixture module. Each run gets fresh memory.

A verifier should identify its stage, the offending kind and source location. For example, finding a call as an L2 predicate should report `L2 expected atomic test at <location>`. A single end-to-end mismatch is harder to diagnose because it gives no indication of the first malformed representation.

## 5. Run the experiment against independent evidence

Start with the original source above, a shadowed temporary from `apps/scheme/examples/03-hygiene.scm`, the mutable operand case, mutual recursion and a captured continuation. For a failure, lower each already valid prefix of the pipeline and find the first divergent result. A mismatch after L3 with unchanged procedure IDs points first to the sequence of generated bindings. A mismatch only on shared objects points to a cell copied as a value or an observation decoded too late.

For the full run, parameterize `apps/scheme/test/chibi/whole.ts:11-24` by a compilation callback. Keep one implementation of the observation loop and use the same `harness`, `judge` and pinned fixture. Its `cases.ts` checks the input digest. The pinned [Chibi program](https://github.com/ashinn/chibi-scheme/blob/3e5654a8226770679848c692fc14f228a8c57269/tests/r7rs-tests.scm) supplies 1,106 enclosing forms. Some produce many events.

```text
for route in [production, nanopass]:
    instantiate one compiled whole program
    on each observation:
        decode now using the current memory view
        compare value and raised status to next reference
        retain event ID and first discrepancy
    compare observed count with fixture count
```

The sequence `1099.1` through `1099.6` in `test/chibi.test.ts:31-39` follows mutation of a pair. Saving raw words and decoding at the end destroys earlier observations. Treat missing, extra or reordered events as discrepancies. Preserve the existing reference. A match between two CTK routes alone cannot detect a shared error.

Reproduce the front-end inspection with `node --conditions=ctk-source PATH` from the repository root, substituting this ticket's `scripts/01-probe.mjs`. For implementation, run `npm run gate -- plan test --base "$BASE"` then the corresponding `test` and `checkpoint` events with the actual branch start. Update `.gate.d/10-suites-packages.ts:53` for new test counts, retaining both modes and architectures. Capture stage sizes, verifier visits, added bindings and Mid operation counts. Use the parent timing protocol to report compile and execution costs separately.

### Later

- Compare an always-explicit CPS pipeline after measuring the existing conditional conversion. This changes calling conventions and deserves its own evidence.
- Generalize the walker only if another compiler needs the same scoped traversal. The current proposal is specific to Scheme Core.
- Test additional targets once they can provide the same host services. A Wasm binary alone cannot establish Chibi observation parity.
