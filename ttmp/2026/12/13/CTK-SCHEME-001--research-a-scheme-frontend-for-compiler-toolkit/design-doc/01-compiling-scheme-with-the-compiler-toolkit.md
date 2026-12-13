---
Title: Compiling Scheme with the compiler toolkit
Ticket: CTK-SCHEME-001
Status: complete
Topics:
    - backend
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://packages/backend/src/common/entries.ts
      Note: Discover selected function entries
    - Path: repo://packages/backend/src/x64/module.ts
      Note: Discover tail-call entry wrappers
    - Path: repo://packages/mid/src/opt/gcroots.ts
      Note: Precise roots and reloads
    - Path: repo://packages/mid/src/program.ts
      Note: Create and declare a Mid program
    - Path: repo://packages/run/src/native/runtime.c
      Note: Tail invocation and native host loop
    - Path: repo://ttmp/2026/12/13/CTK-SCHEME-001--research-a-scheme-frontend-for-compiler-toolkit/scripts/03-probe.mjs
      Note: Build and execute both strategies
    - Path: repo://ttmp/2026/12/13/CTK-SCHEME-001--research-a-scheme-frontend-for-compiler-toolkit/scripts/04-control.scm
      Note: Observe control and hygiene in Guile and Racket
    - Path: repo://ttmp/2026/12/13/CTK-SCHEME-001--research-a-scheme-frontend-for-compiler-toolkit/sources/checkpoint-sample.txt
      Note: Strict repaired evidence
ExternalSources: []
Summary: Compiling Scheme through CTK, from tail-call experiments to binding, continuation and memory semantics.
LastUpdated: 2026-12-13T17:22:28.828287891-05:00
WhatFor: Choose the production boundary and reproduce the original native counterexample.
WhenToUse: Before adding a Scheme workspace or sharing runtime primitives between frontends.
---

# Compiling Scheme with the compiler toolkit

A Scheme compiler must preserve two things when it runs a program. A variable identifies a storage location that a closure may retain. A return identifies pending work that the program may save and run again. In the examples below, the first property explains why a counter remembers its value. The second explains why `(answer 1)` should produce 104, even though its innermost call returns 4.

**Recommendation.** Build a private `apps/scheme` frontend that reads and expands Scheme into a small language of resolved bindings. Compile that language to a control graph with explicit procedure applications and continuations. Lower the graph through Mid, CTK's shared typed intermediate representation. Mid uses static single assignment (SSA), so each computed value has a single definition and control edges can pass new values to a block's parameters. Keep Scheme locations, values and dynamic environments under Scheme's control. Let CTK handle typed control flow, optimization, root placement, native instruction selection, Wasm emission and execution.

The reason to introduce a Scheme control graph is observable in a program with just three procedures. A tail call must reuse the caller's continuation. A non-tail caller must receive the eventual result. A saved continuation may receive results repeatedly, even after the first return. The first two obligations yielded an executable experiment and a native code correction. The third determines the design of the runtime.

Read [the experiment](#1-what-must-survive-a-tail-transfer) for the evidence, [the frontend](#3-from-text-to-bindings) for lexical semantics, [the control model](#5-how-to-represent-a-return-that-can-happen-twice) for first-class continuations and [the delivery sequence](#8-implementation-and-acceptance) to start work. This ticket contains research, executable fixtures and their results. It does not install a Scheme compiler.

## 1. What must survive a tail transfer?

A **continuation** describes what to do with the values produced by an expression. In `(+ 100 (left n 5 2))` the continuation of the inner call adds 100, then sends that sum to the caller of `answer`. A call in tail position inherits the continuation of its enclosing procedure. No additional return to that procedure is needed. [R7RS small, section 3.5](https://standards.scheme.org/corrected-r7rs/r7rs-Z-H-5.html) requires proper tail recursion, including calls whose return may occur via a continuation captured earlier.

Consider the complete source of [the first experiment](../scripts/01-mutual.scm).

```scheme
(define (left n a b)
  (if (= n 0)
      (+ a b)
      (right (- n 1) b (+ a 1))))

(define (right n a b)
  (if (= n 0)
      (- b a)
      (left (- n 1) b (+ a 2))))

(define (answer n)
  (+ 100 (left n 5 2)))
```

The recursive applications are tail calls. Argument expressions must complete before the transfer. The final applications of `+` and `-` in the base cases are also in tail position. This example specializes them to integer operations.

Two successive transfers send `left(n,a,b)` to `right(n−1,b,a+1)` and then `left(n−2,a+1,b+2)`. After `k` such pairs the data are `(5+k, 2+2k)`. If `n=2k` the result is `7+3k`. If `n=2k+1` the remaining transfer ends in `right`, which gives `4−k`. The outer caller must add 100 in either case.

| Input | Last procedure | Result of `left` | Result of `answer` |
|---:|---|---:|---:|
| 0 | left | 7 | 107 |
| 1 | right | 4 | 104 |
| 2 | left | 10 | 110 |
| 65,536 | left | 98,311 | 98,411 |
| 65,537 | right | −32,764 | −32,664 |

The argument exchange serves a second purpose. An implementation that assigns `a := b` and then reads `a` to compute `a+1` loses the old value. Compute argument expressions against the original environment in the chosen evaluation order. Only then transfer the complete argument vector.

### 1.1 What the experiment compiles

[The reader](../scripts/02-reader.rkt) uses Racket's `read` on the trusted fixture. Its JSON consists of proper lists, strings denoting symbols and exact integers. [The compiler](../scripts/03-probe.mjs) accepts the three definitions above in that order, one body per definition, and the indicated variable, binary arithmetic, comparison, conditional and application forms. All intermediate integers in the chosen calls fit signed 32 bits. Here `=` supplies a branch predicate directly. This simplification would fail for a general Scheme conditional because even zero counts as true.

The test enumerates `n=0…5` for the first two exits and repeated exchanges. It adds `2^16` and its successor to exercise both exits after many transfers while staying within the toolkit's execution fuel. It invokes both `left` with `5,2` and `answer` for each `n`. Guile evaluates the original source independently of the JSON reader and lowerer. The formula above gives another way to audit the answers.

The [Mid program builder](../../../../../../packages/mid/src/program.ts) owns indices and signature interning. The experiment declares every function before building a body, so forward calls do not require synthetic code. Each function body receives a builder and its arguments. The treatment of the two recursive calls is the only control choice. This excerpt from the experiment shows the two branches.

```js
const args = e.slice(1).map(value);
if (fused) c.goto(labels.get(e[0]), ...args);
else {
  b['tail.call'](...args, { func: p.index(e[0]) });
  c.ret(literal(0));
}
```

**Closed group.** Give `left` and `right` typed labels inside a single Mid function. [`MidControl`](../../../../../../packages/mid/src/control.ts) creates the block parameters, conditional edges and returns. Each transition uses `c.goto(label, ...args)`. This is possible because the fixture enters the group only at `left`, and neither binding is reassigned or used as a first-class value. An excerpt from [the emitted graph](../sources/checkpoint-sample.txt) shows the actual transfer to `right`.

```text
  left1:
    %3 = arg
    %4 = arg
    %5 = arg
    %9 = i32.const 0
    %10 = i32.eq %3, %9
    br %10, base3(), step4()
  …
  step4:
    %12 = i32.const 1
    %13 = i32.sub %3, %12
    %14 = i32.const 1
    %15 = i32.add %4, %14
    jump right2(%13, %5, %15)
```

Both `%5` and `%15` use the old activation's data. The only ordinary call in the whole program is now inside `answer`. The repetitive part of the machine computation can stay within a single frame. This is a structural argument for this graph. A successful long run alone would be insufficient.

**Separate procedures.** Declare each procedure, evaluate all operands and issue `tail.call` with the resolved target index. Mid models the operation as an effect followed by a typed return. The experiment follows [the Wasm translator's `return_call` convention](../../../../../../apps/wasm/src/translate.ts) with a dummy `i32` value. The pending transfer must supersede this dummy before a regular caller sees any results. The normal caller is identical in both compilations.

```text
fn answer(%0) {
  entry:
    %1 = i32.const 100
    %2 = i32.const 5
    %3 = i32.const 2
    %4 = call left(%0, %2, %3)
    %5 = i32.add %1, %4
    ret %5
}
```

[`treFunction`](../../../../../../packages/mid/src/opt/tre.ts) already recognizes eligible self calls, including specialized accumulating arithmetic. It cannot establish the language guarantee for a mutually recursive group, an unknown procedure argument or a tail call through `apply`. Mark tail position during frontend translation independently of any optimization settings. William Clinger's [Proper Tail Recursion and Space Efficiency](https://www.cs.tufts.edu/~nr/cs257/archive/will-clinger/proper-tail-space.pdf) treats space use as a semantic property. That distinction explains why the validation plan measures retained control data in addition to testing final answers.

### 1.2 How the native experiment failed

Both graphs passed `tk.std.verifySSA` and `verifyMid`. Both obtained the expected answers in [CTK's Mid executor](../../../../../../packages/run/src/runtime.ts), which handles a `TailCall` in its invocation loop. Yet the original native code disagreed on seven of sixteen calls. All seven were calls through `answer` with positive `n`. For example, `answer(1)` yielded 4. Direct entry at `left(1,5,2)` also yielded 4, correctly.

The [native runtime](../../../../../../packages/run/src/native/runtime.c) explains this pattern. A selected tail operation requests storage with `ctkw_tail_direct` and fills the argument slots. The loop in `ctkw_tail_invoke` runs a pending request, discards obsolete request frames and eventually copies the result back. A host call gets that loop. A native caller of a procedure that can request a transfer also needs an entry that finishes the chain before returning.

Originally the native module generator identified those entries by scanning decoded Wasm bodies for `return_call`. A fresh Mid program creates a module description with empty decoded bodies. The regular call inside `answer` therefore lacked the required callee wrapper. The host could finish the pending chain only after `answer` had already returned, replacing the outer result with the inner one.

At commit `1463e2a` the experiment inserted diagnostic `return_call` markers into the empty module shell, preserving the executable Mid. The markers were deliberately incomplete Wasm bodies, never serialized or executed. They restored both wrappers and all results. This isolated the metadata dependency. The first two gates reported success because the suspect native path was recorded as an observation. See [initial samples](../sources/first-sample.txt) and [metadata control](../sources/metadata-sample.txt).

The coordinator repaired the shared implementation in `94542b6`, documented in [CTK-MID-001, step 4](../../CTK-MID-001--mid-program-construction-and-execution/log/01-design-diary.md#step-4-discover-native-tail-entries-from-selected-mid-instructions). The [x64 selector](../../../../../../packages/backend/src/x64/select.ts) records tail sites through [`NativeEntries.direct` and `indirect`](../../../../../../packages/backend/src/common/entries.ts). The entry planner combines those observations with functions reachable through the module. The final ticket script removes all markers and requires every comparison to agree.

| Lowering on x64 | Functions / blocks / Mid values | Tail sites / native tail bodies | Assembly text bytes | Native matches per mode |
|---|---:|---:|---:|---:|
| Closed group | 2 / 8 / 33 | 0 / 0 | 2,964 | 16/16 |
| Original separate procedures | 3 / 7 / 30 | 2 / 0 | 4,166 | 9/16 |
| Same Mid with diagnostic markers | 3 / 7 / 30 | 2 / 2 | 4,979 | 16/16 |
| Repaired separate procedures | 3 / 7 / 30 | 2 / 2 | 4,979 | 16/16 |

The closed group also produced a 154-byte Wasm module that matched all 16 results in Node. Assembly text length includes symbols and formatting. Measure executable size and speed separately. The native implementation allocates a request with `calloc` on each transfer. The block graph avoids that request for this case. Throughput and peak live memory remain unmeasured.

### 1.3 Reproduction

From the workspace root, with dependencies installed, use the [ticket gate](../gate/71-scheme.ts). Its command runs twice, with toolkit checks off and on. The recorded host used Node v24.18.0, Guile 3.0.9, Racket 8.10 CS and the local x64 native toolchain. Only the checked-in Scheme sources are trusted for execution. A gate link is local to the checkout.

```sh
ticket=ttmp/2026/12/13/CTK-SCHEME-001--research-a-scheme-frontend-for-compiler-toolkit
npm run -s gate -- link "$ticket/gate"
npm run -s gate -- test --here --base a4ece2a --suites scheme/tail
npm run -s gate -- checkpoint --here --base a4ece2a --suites scheme/tail
npm run -s gate -- unlink 71-scheme.local.ts
```

The strict [test](../sources/after.txt) and [checkpoint](../sources/checkpoint.txt) ran on the repaired worktree. [Complete checkpoint output](../sources/checkpoint-sample.txt) includes the graph and value vectors. Only this suite ran here. Separate-procedure Wasm, AArch64 and RV32 were outside the experiment. The inference applies to these graphs on the listed engines.

## 2. Choose a language contract before choosing a machine representation

Use the [corrected R7RS small report](https://standards.scheme.org/) as the semantic reference. It specifies lexical scope, tail contexts, macros, control and libraries while leaving the representation open. A new dialect with Lisp syntax would make the first examples easier but would remove our independent basis for deciding whether a result is right. The proposed initial compiler supports the following staged domain. Each row adds to the preceding one. Only the fixture in section 1 currently compiles.

| Stage | Supported programs at completion | Observable contract |
|---|---|---|
| Lexical core | Closed sequential source using `(scheme base)` bindings for `define`, `lambda` with fixed arity, `if`, `begin`, `let`, `letrec*`, `set!`, application, Booleans and signed integers with intermediates in the immediate range of section 6 under `+`, `-`, `=` | Fresh parameter locations, lexical capture, mutable locations, one returned value and proper tail calls, including unknown callees |
| Data and expansion | Quoted data, pairs, lists, vectors, symbols, strings, integer `<`, `syntax-rules`, local syntax, derived binding forms and statically resolved source libraries | Identity, sharing, binding-aware expansion and import resolution |
| Control | Variable arity, `apply`, `values`, `call-with-values`, `call/cc`, `dynamic-wind`, parameters, exception procedures and the simple output bindings `write` and `newline` | Preserved result counts, re-entry and correctly ordered changes of dynamic environment |
| Numeric and library coverage | Standard numeric representations described in section 6, text and binary ports, the remaining selected library procedures and syntax | A published inventory of supported bindings and the behavior tested for each |

Require well-formed programs within each stage's declared language. Use checked immediate arithmetic at first. Only narrow to ordinary `i32` operations where the compiler can prove range bounds for the specified input domain. For example a known nonnegative entry range ending at 65,537 permits the proof in section 1. A general exported Scheme function taking arbitrary exact integers needs checked operations and a widening path. Do not infer a range from the test vectors.

The two ticket sources are procedure and expression fragments evaluated in preloaded reference environments. For a standard program add `(import (scheme base))` to the first and `(import (scheme base) (scheme write))` to the second. The latter performs the printing itself.

The program compiler chooses operator first, then operands left to right, then application. [R7RS expressions](https://standards.scheme.org/corrected-r7rs/r7rs-Z-H-6.html) permit other sequential orders. An oracle comparison should use programs whose results are independent of the choice. For language-level tests where the order matters, compare with the documented CTK choice and record why another implementation may differ.

### The transformations and their owners

```text
Scheme source and library imports
    read          → syntax occurrences and datum graph
    expand        → lexical binding IDs and core expressions
    analyze       → captures, assignment, arity, tail contexts
    convert       → graph of applications, returns and continuations
    lower         → MidProgram, runtime routines and object layout
    place roots   → updated Mid values around collecting calls
    optimize      → existing Mid pipeline
    select        → native code or Wasm
```

The frontend owns reading through lowering, including the runtime's memory layout. The remaining transformations use shared CTK passes and backends. A primitive should be recognized by the imported binding's identity. A source spelling such as `+` tells us very little until expansion has resolved it. The [JavaScript frontend's scope pass](../../../../../../apps/js/src/front/scopes.ts) is useful evidence for separating binding decisions from code generation. Its JavaScript declaration semantics cannot resolve Scheme syntax.

For the control graph, use [the toolkit's IR operations, edges and passes](../../../../../../packages/toolkit/docs/guide.md). The [Elixir IR](../../../../../../apps/elixir/src/ir.ts) and [compiler](../../../../../../apps/elixir/src/compiler.ts) already show how to combine `tk.ir`, `tk.frag.edges`, a verifier and workbench snapshots. Direct translation from an expression tree to Mid suffices for the measured program. It becomes difficult to audit when procedure calls may capture their surroundings. A graph with named return points makes that decision inspectable before it becomes a memory layout.

## 3. From text to bindings

### 3.1 A reader must preserve two kinds of identity

A **datum** is a value described by external syntax. A **syntax occurrence** associates a use of that syntax with a source span and lexical context. Several occurrences can denote the same datum. The reader needs to retain both facts. For example, the external representation `#1=(a . #1#)` describes one pair whose cdr refers to the pair itself. A tree traversal that prints or duplicates the cdr recursively will not finish.

Use a datum table indexed by identity and a separate table of occurrences with file, span and links to child occurrences. Reserve the label's identity when its definition starts, fill it on completion and scope it to the containing outer datum. Quotation preserves the resulting sharing. At startup allocate shells for the compound literals, then populate their fields with references. Preserve immutable literal data separately from mutable `cons` cells so a legal mutation of a fresh pair cannot change a literal. [R7RS lexical conventions](https://standards.scheme.org/corrected-r7rs/r7rs-Z-H-4.html) also cover escapes, case directives, nested block comments, datum comments, abbreviated quote syntax, dotted lists, vectors and bytevectors.

The production reader should be TypeScript in the app. Racket input plus JSON is an effective experiment because it removes parser work from the control measurement. The ticket encoding loses source locations, symbol versus string distinctions and cycles. Extending that bridge to carry the full production syntax would require another process and a new serialization format. A direct reader can also supply the runtime `read` grammar's fixtures. It must keep numeric spelling and exactness prefixes until numeric conversion has chosen the appropriate representation.

### 3.2 Hygiene is a constraint on binding resolution

The second [fixture](../scripts/04-control.scm) contains this example.

```scheme
(define-syntax add-one
  (syntax-rules ()
    ((_ operand) (let ((tmp 1)) (+ tmp operand)))))

(let ((tmp 41) (+ -)) (add-one tmp))
```

Both Guile and Racket produced 42. The pattern variable `operand` carries the use site's reference to the outer `tmp`. The introduced temporary binds only the introduced use of `tmp`. The template's `+` denotes the addition binding available where the macro was defined. Text substitution without lexical identity could bind the wrong temporary and select subtraction.

Represent each identifier with its spelling, a set of lexical scopes and its source provenance. A binding receives an immutable ID. A binding is a candidate when its spelling matches and its scopes are contained in those of the reference. Select the candidate whose scopes include all other candidates' scopes. The [Racket syntax model](https://docs.racket-lang.org/reference/syntax-model.html) describes this algorithm. We need the R7RS subset of hygiene, without Racket's full system of procedural transformers and phases.

When expanding a binding form, add a fresh lexical scope to its binders and the region where they are visible. Give template-introduced identifiers their definition context and a fresh introduction scope per application. Carry matched syntax through substitution with its use-site context. Include use-site scopes for definitions produced by macros so introduced definitions and caller variables remain distinguishable when a definition context expands incrementally. Lower only resolved identities.

```text
let tmp#outer = 41, plus#local = minus#base
  let tmp#introduced = 1
    apply plus#base(tmp#introduced, tmp#outer)
```

A complete `syntax-rules` matcher tests literal identifiers by binding equivalence, including the report's unbound-identifier case. It represents repeated matches by their nesting depth and index path. A flat list of matches cannot reconstruct two nested ellipses when each inner repetition has a different length. Test custom ellipsis identifiers, lists with improper tails, vectors, nested repetition, literal shadowing, `let-syntax` versus `letrec-syntax` and a macro that introduces a local definition. [R7RS section 4.3](https://standards.scheme.org/corrected-r7rs/r7rs-Z-H-6.html) governs these cases.

### 3.3 Top-level and library identity

A file compiler starts by resolving import sets. Store a library's exported names as references to its binding IDs. `only` and `except` filter the table. `prefix` and `rename` change the visible keys. None of those operations allocates another copy of the exported variable. A transformer may refer to a private helper in its defining library. Keep the defining bindings alive through expansion, including those helpers.

For the initial statically linked domain use a finite acyclic dependency graph. Expand dependencies first, retain both transformer definitions and runtime initialization requirements, then emit one initializer per library instance. Choose a single instance for each resolved library in the program. Initialize the needed instances in dependency order and process program forms in source order. Read `include` or `include-ci` in the including context and evaluate `cond-expand` against the target's actual feature set. Keep imported-location restrictions distinct from updates made inside the defining library. Consult [R7RS programs and libraries](https://standards.scheme.org/corrected-r7rs/r7rs-Z-H-7.html) for the distinction between expansion and runtime dependencies.

For the top-level `left` and `right` program, allocate a module location for each defined name and resolve the closure bodies against those identities. Initialize definitions in program order. Constructing `left` need only retain the location of `right`. Calling it later reads the installed value. A top-level update to a mutable binding must reach that same location. Lower a call directly to a fixed index only after proving the target cannot change.

Internal definitions in a procedure body have a related but distinct rule. Expand a group of them with `letrec*` semantics. Allocate the locations first, then evaluate and install initializers left to right. In `letrec` all initializers must instead be evaluated under its simultaneous binding rules before installing the results. In an ordinary `let` the initializers see the outer bindings. A single mutable name map applied uniformly to these three cases would change which locations the code reads.

## 4. Locations, closures and the control graph

A **location** is storage that can be read and assigned. It survives as long as a procedure or continuation can still reach it. A procedure call allocates fresh parameter locations. Optimization may replace a location with an SSA value when identity and assignment cannot be observed.

```scheme
(define (counter n)
  (lambda ()
    (set! n (+ n 1))
    n))
(let ((a (counter 10)) (b (counter 10)))
  (let ((x (a))) (let ((y (a))) (list x y (b)))))
```

The result is `(11 12 11)`. The two calls to `counter` allocate distinct cells. The first returned procedure keeps the same cell across repeated calls. The inner lets sequence the effects explicitly so the test is portable. A closure environment containing a copy of the integer and reinitialized on every call would yield `(11 11 11)`.

Start with assignment conversion after expansion. Represent a binding subject to `set!` by one heap cell, even when no ordinary closure captures it. A saved continuation can observe mutation too. For immutable bindings, copy values into environments. Recursive procedure groups may use shared, initially unfilled slots, populated before the group runs. Keep the procedure's arity descriptor, code identifier and captured fields separate. The simplest allocation reduction is to replace a provably unshared cell by SSA only after proving it cannot escape through a saved continuation.

The table gives schematic operations for the proposed graph. `K` identifies who receives the result and `D` identifies the dynamic environment, including active handlers and parameter bindings. The names describe the proposed Scheme language layer.

| Operation | Meaning | What the optimizer must preserve |
|---|---|---|
| `literal`, `project` | Materialize a constant or read an immutable capture | Literal identity and capture index |
| `cell-new`, `cell-read`, `cell-write` | Allocate and access a location | Allocation identity and intervening writes |
| `closure` | Associate code, arity and a captured environment | Escaping identity and lifetime |
| `branch`, `jump` | Transfer within the current procedure | Only `#f` takes the false edge |
| `invoke f args K D` | Apply a procedure with return continuation `K` and dynamic environment `D` | Evaluate operands once and preserve the specified receiver |
| `deliver K values D` | Supply a count and ordered sequence of values | Zero values and multiple values remain distinct |
| `capture`, `resume` | Reify the current continuation or enter a saved one | Retained locations and ordered dynamic transitions |

Use ordinary toolkit edges for local joins. Give nonlocal transfers explicit operands and effectful semantics. For instance an expansion of `counter` loads the same cell before and after the update. Mark the update and any potentially mutating call as effects. Claiming purity because the input is an SSA reference would allow invalid load elimination. Verify binding availability, transfer arity, receiver shape and that every path finishes with a transfer. Then lower and run the existing SSA and Mid verifiers.

## 5. How to represent a return that can happen twice

A continuation can be represented by code and its free variables. **Continuation-passing style** (CPS) makes the recipient of every result explicit. A compiler can keep a local recipient as a block, or allocate a persistent record if the procedure it calls might retain that recipient. [Guile's compiler documentation](https://www.gnu.org/software/guile/manual/guile.pdf#page=940) describes a conversion from its higher-level tree language to CPS, including the treatment of assigned variables. CTK can make its own control choices without importing Guile's virtual machine.

### 5.1 Lower one application

Return to `answer`. In the following proposed graph `K` is the continuation received from the caller, `D` is a pointer to its dynamic environment, and `Add100` is code that consumes one result.

```text
answer(n, K, D)
    next = frame(Add100, parent=K, dynamic=D)
    invoke left (n, 5, 2) next D

left(n, a, b, K, D)
    if n == 0 then deliver K (a+b) D
    else invoke right (n-1, b, a+1) K D

Add100(v, frame)
    deliver frame.parent (100+v) frame.dynamic
```

Only `answer` creates a frame here. The two mutually recursive procedures both reuse `K`. A chain of tail applications has constant additional live continuation space, provided the current activation is dropped and the runtime does not retain every argument vector. A chain of non-tail calls has real pending work and may retain one frame per return. A program that deliberately stores every intermediate value can grow its heap independently of either property.

The simplest direct recursive implementation would use the host stack to represent `Add100`. That works until a procedure saves its continuation and invokes it after the native frame has gone away. Copying stack segments at capture would require knowledge of native frames, register state, root updates and foreign stack boundaries on each backend. Prefer persistent heap records for Scheme control that might escape. A record contains a resume code ID, parent continuation, saved dynamic environment, result receiver description and only the live captured values. Keep those records immutable, with mutable Scheme locations referenced by identity.

Hieb, Dybvig and Bruggeman's [Representing Control in the Presence of First-Class Continuations](https://www.cs.tufts.edu/~nr/cs257/archive/kent-dybvig/stack.pdf) gives a serious alternative using stack storage without copying the entire active stack at capture. Their analysis identifies allocation, collection and locality costs of heap frames. Measure those costs before changing strategies. Heap records here buy a portable representation with explicitly described pointer fields.

Use one dispatcher for the first general implementation. A fixed address in linear memory identifies the active Scheme state. Its fields include the next code ID, procedure or frame, current continuation, dynamic environment and result or argument vector. Each compiled entry has the same Mid signature, for example `step(state: ptr) → i32`, returning the next action. The dispatcher uses `ProgramBuilder.tableIndex` and `call_indirect` inside a loop. The code ID is the table slot, distinct from the Mid function index. The callee stores its successor state and returns to that loop. Terminal delivery to the host ends the loop.

This scheme compiles each body to Mid instructions. The loop selects the next code entry, without interpreting individual Scheme expressions. Tail transfer replaces the current state. A non-tail call first installs a persistent receiving frame. Clear obsolete argument slots or shrink the traced range before the next allocation. There must be no chain of host callbacks holding previous activations. The dispatcher itself must not retain old roots across iterations except the shared state.

Closed groups such as `left` and `right` can become local labels inside one step. A direct native `tail.call` is an optimization candidate where the calling convention, lifetime and root safety are proved. Keep the general state protocol for applications capable of saving control. The measured native fix solves ordinary nested tail returns. It cannot reconstruct an arbitrary native continuation after the enclosing stack unwinds.

### 5.2 Multiple results and required tail calls

Track a count and an ordered sequence. Using just the first result would conflate different result counts. In particular, zero values, one empty list and one vector-valued result must remain distinguishable. A receiver can consume one result, a known sequence, an arbitrary sequence or ignore results in an effect position. Preserve this description in captured continuations. Never silently truncate a multiple-value delivery to the first element.

```scheme
(call-with-values (lambda () (values 5 2)) -)
```

The producer runs with a receiver that knows the consumer and the original `K`. It delivers two values, so that receiver invokes `-` with arguments `5,2` and the original `K`. The observed result is 3. The consumer application is required to be a tail call relative to `call-with-values`. Similarly, `apply` appends the elements of its final list to the preceding arguments and transfers to its procedure with the current continuation. A rest parameter receives a freshly allocated list for excess arguments. Detect a tail context structurally through final body expressions, selected conditional arms, binding bodies and the final expression of a sequence. Expand derived forms without losing the tail positions required by [R7RS section 3.5](https://standards.scheme.org/corrected-r7rs/r7rs-Z-H-5.html).

### 5.3 Repeated entry and dynamic extent

`call-with-current-continuation` packages the current `K` and `D` as a callable procedure and tail-applies its argument to that procedure. Invoking the saved procedure abandons the invoking continuation and delivers the supplied values to the saved one. The saved continuation has indefinite extent and may be invoked more than once. It does not restore a private copy of the heap.

[The control fixture](../scripts/04-control.scm) records a continuation inside a `dynamic-wind` body. Here is the central expression with the surrounding state shown.

```scheme
(let ((log '()) (saved #f) (count 0))
  (define (push x) (set! log (cons x log)))
  (let ((v (dynamic-wind
            (lambda () (push 'before))
            (lambda ()
              (call-with-current-continuation
               (lambda (k) (set! saved k) 0)))
            (lambda () (push 'after)))))
    (push v)
    (set! count (+ count 1))
    (if (< count 3) (saved count) (reverse log))))
```

| Entry into the pending return | Log added in order | Updated count | Next transfer |
|---|---|---:|---|
| Initial call | `before after 0` | 1 | Invoke saved continuation with 1 |
| First resumption | `before after 1` | 2 | Invoke saved continuation with 2 |
| Second resumption | `before after 2` | 3 | Return the reversed log |

Guile and Racket produced `(before after 0 before after 1 before after 2)`. The same mutable count survives the two invocations, and the trailing `after` runs before `v` is logged. This is a reference-language observation only. CTK does not yet execute this program.

An invocation of `dynamic-wind` calls `before`, starts a new dynamic extent for the thunk and calls `after` on exit, preserving the thunk's results. Represent the dynamic environment as a parent-linked sequence of records for winders, parameter bindings and exception handlers. Identify each installed extent by record identity, even when two extents use the same procedures. To resume a saved continuation, compute the shared ancestor of the current and target sequences.

1. Leave the current suffix from innermost to outermost. For a winder, restore its parent environment before calling `after`.
2. Enter the target suffix in reverse traversal order. Call `before` in the corresponding parent environment, then install that winder.
3. Deliver the saved result vector in the target environment. Preserve it and the remaining transitions as traced state while running callbacks.

Thus a jump from `A/B/C` to `A/D/E` runs `after-C`, `after-B`, `before-D`, `before-E` in order. The shared extent `A` remains installed. Unconditional cleanup in a host `finally` block handles neither the shared prefix nor repeated entry. [R7RS control features and exceptions](https://standards.scheme.org/corrected-r7rs/r7rs-Z-H-8.html) also limit what is specified for transfers into or out of a before or after call. Avoid using those cases as portable expected outputs.

Store a parameter's converted value in its dynamic binding when entering `parameterize`. Re-entry restores that environment, without running the converter again. Install handler records for `with-exception-handler`. When dispatching to the current handler, use the previous handler for any exception raised by the handler itself. A continuable raise can deliver the handler's results to the interrupted computation. A non-continuable raise cannot resume it by an ordinary handler return. Implement these as control transfers that reuse the same dynamic records. A native trap has insufficient information to implement this protocol.

## 6. Representing Scheme data

### 6.1 One word at a procedure boundary

[Mid](../../../../../../packages/mid/src/ir.ts) has 32-bit linear-memory pointers and 64-bit integers. For the first general implementation, use `i64` for a Scheme value, with low tag bits and an aligned heap offset for a reference. Four classes need two tag bits. Align objects to eight bytes to hold whole tagged words. The following layout is a proposal and intentionally keeps feature-specific data outside the machine type system.

| Low bits | Meaning | Payload |
|---|---|---|
| `00` | Small exact integer | Signed value shifted left two bits |
| `01` | Heap reference | Aligned, nonzero linear-memory offset with tag added |
| `10` | Singleton | Distinct IDs for false, true, empty list, end of file and internal sentinels |
| `11` | Character | Unicode scalar value |

This gives the immediate integer range `[−2^61, 2^61−1]` and makes the all-zero word a nonpointer, compatible with zeroed precise root slots. An `i32` representation would save space on 32-bit targets but reduce the immediate range and diverge from the eight-byte root stack convention. Boxing every integer would make a counting loop allocate on most arithmetic operations. Keep specialized `i32` values within proved regions such as the experiment and restore the tagged representation before crossing a general call boundary.

A header identifies an object's layout and size. A pair has two traced fields. A closure has code and arity data plus traced captures. A continuation has raw resume data and traced saved state. Symbol interning makes equal names resolve to one live symbol. Text, bytevectors and number payloads need distinct scanning rules. `eq?` may use object identity for pairs. `eqv?` must account for numeric exactness and the report's specified numeric distinctions. `equal?` compares recursive structures and must terminate on circular data. A worklist with visited pairs of identities handles cycles without confusing sharing with inequality. See [R7RS equivalence predicates](https://standards.scheme.org/corrected-r7rs/r7rs-Z-H-8.html).

### 6.2 Exactness and numeric widening

The numeric tower describes containment of integers in rationals, reals and complex numbers. Exactness is a separate property. A number such as `2.0` is mathematically integral yet inexact. The [numeric specification](https://standards.scheme.org/corrected-r7rs/r7rs-Z-H-8.html) gives implementations latitude in supported ranges. This design chooses arbitrary-size exact integers, reduced rational pairs, binary64 inexact reals and rectangular complex numbers. That choice is more ambitious than the fixture and needs independent library work.

Use checked addition and subtraction for small exact integers. For multiplication use a checked operation or a widening algorithm before truncation. A wrapped Mid result cannot recover discarded high bits. On overflow enter a signed limb routine and normalize back to the immediate representation when possible. Implement exact division as reduction by greatest common divisor with positive denominator, so `(/ 6 4)` gives `3/2`. Keep exact literals such as `#e1.25` in decimal or rational form until the exact value `5/4` is known. A parse through binary64 would lose information for many decimal inputs.

Box inexact values initially, keeping negative zero and the supported infinities and NaNs observable where specified. Build complex values from real components using the report's exactness rules. In tests separate mathematical equality from representation equivalence, and exercise conversion and printing across each boundary. A host `Number` for every Scheme number would make two consecutive sufficiently large exact integers indistinguishable. Host `BigInt` helps calculate expected integer test results but is unavailable as a uniform native Mid representation.

## 7. Keeping values alive across collection

A **root** is a reference from which the collector can reach live heap objects. [The JavaScript collector integration](../../../../../../apps/js/src/rtq/gc.ts) and [its original design](../../../08/CTK-JS-005--apps-js-a-precise-garbage-collector-for-compiled-javascript/design-doc/01-a-precise-copying-collector-for-compiled-javascript.md) show how the frontend marks tagged values, reserves space for a root stack and derives object traversal from layouts. JavaScript's object maps, tagging and image barriers are specific to that runtime. Share Mid's precise root machinery immediately. Start the Scheme runtime with a single copying heap and Scheme object descriptors.

A copying collector moves reachable objects to another region, recording each old object's replacement so that repeated references still identify the same object. Scan each copied object's traced fields until every reachable pointer has been updated. Two equal-sized regions simplify this algorithm because every live object from the first region must fit in the second. The remaining space may still be too small for the next allocation. Determine growth from the post-collection live set, allocation request and target memory limit. A bump-only allocator cannot reclaim transient argument vectors in a tail loop, even when control space stays bounded.

### Live roots and the order of compiler passes

A procedure can retain a reference in a local SSA value during a call that collects. A stale raw address would still point into the old region. The existing [`keepGcRoots` pass](../../../../../../packages/mid/src/opt/gcroots.ts) supplies the compiler-side protocol. Mark each produced tagged value and parameter with `GC_ROOT`. Supply the collector entry names, root stack `sp` and `limit` globals and the overflow routine. Preserve collector calls with `keepCollectorsCalled`. Run the precise pass before the [Mid optimizer](../../../../../../packages/mid/src/opt/pipeline.ts), so later transformations see the saves and reloads.

```text
Before collection can move a pair          Required post-pass dependency

p = pair(...)                              p = pair(...)
address = cdrAddress(p)                    saveRoot(slot, p)
x = allocatingCall()                       x = allocatingCall()
use(load(address), x)                      p2 = reloadRoot(slot)
                                           use(load(cdrAddress(p2)), x)
```

Emit the field-address computation after the call in the frontend. The root pass repairs uses of the tagged value and can diagnose some derived addresses under checks. It cannot generally reconstruct the origin of arbitrary integer arithmetic. In addition to live SSA roots, trace global locations, the active state, saved frames, dynamic environments, literal tables and runtime-maintained handles. The collector must know which fields are raw code IDs, counts or offsets.

The pass recognizes ordinary direct and indirect calls as possible collection points. It releases its reservation on exits including tail transfers. A transfer containing movable references therefore needs a precise ownership rule. In the dispatcher design, publish the successor's tagged fields into the permanently scanned state before leaving a step. Until that publication is complete, protect the old state and any newly allocated argument vector. A collecting call must never observe a partly initialized traced object. Zero its slots first or finish initialization without an intervening allocation.

The native pending-request slots used in section 1 are outside this Scheme heap protocol. Reusing that path for tagged data requires either a proved interval with no Scheme collection up to the recipient's root establishment, or a traced transfer record. The integer trial establishes neither. The state-based route makes the owner explicit.

### Which parts belong in shared infrastructure?

[The Elixir native design](../../CTK-ELIXIR-002--native-elixir-compilation/design-doc/01-terms-calls-and-collection-in-compiled-elixir.md) also needs object traversal, closure storage, properly rooted transfers and a copying collector. [The RTQ study](../../CTK-RTQ-001--runtime-language-separation/design-doc/01-testing-rtq-with-two-object-models.md) investigates whether runtime code generation can be separated from the JS object model. Use direct Mid routines for the Scheme runtime until a reusable implementation supports its field descriptions. A concrete opportunity for sharing is computing fixed and indexed traced offsets for both Scheme pairs and Elixir cons cells. Compare the actual descriptors and emitted visitors before extracting that code.

The [Common Lisp study](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/design-doc/01-compiling-common-lisp-with-the-compiler-toolkit.md) offers a second comparison for multiple-result transport. Share storage primitives if both languages need a count and ordered words. Keep result consumption rules, hygienic binding, library semantics and dynamic control in their respective frontends. A shared Lisp language layer would need to resolve distinct language rules before it could replace even the first binding pass.

## 8. Implementation and acceptance

Use the [project roadmap](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md) for integration policy and [the Mid frontend design](../../CTK-MID-001--mid-program-construction-and-execution/design-doc/01-building-and-running-mid-programs-across-frontends.md) for the program boundary. The following are proposed work units. Each should leave an observable source-to-result path in the same app.

1. **Read, bind and lower a closed program.** Add a private npm workspace, public toolkit and Mid imports, and a TypeScript reader with source spans. Compile the group from section 1 from source without Racket. Start by resolving the base library and top-level references. Show the input, resolved uses, graph, Mid and generated code side by side using the existing workbench snapshot format. A shadowed primitive and the nested `answer` comparison are acceptance cases.
2. **Make application general.** Implement closures, shared cells, the dispatcher, the explicit receiver convention and precise collection together. Compile the counter example with its final list replaced by `(if (= x 11) (if (= y 12) (= (b) 11) #f) #f)`, which should return true. Exercise an unknown tail callee passed as a procedure argument. Force movement between closure construction and invocation. Verify that all aliases see the same updates and that repeated tail calls do not increase the maximum number of live continuation records. This completes the lexical core.
3. **Expand syntax and link libraries.** Add scopes, `syntax-rules`, library import transforms, literal graphs and the supporting data procedures. Trace the identifiers in `add-one`. Run the original list-valued counter. Verify the result 42 for the macro, a macro referring to an unexported helper, renamed imports sharing a cell and quote materialization of cyclic data. Expand derived forms to the existing core rather than writing another lowerer.
4. **Support first-class control.** Implement rest lists and `apply`, multiple values, saved continuations, winders, parameter bindings and handlers. Include `write` and `newline` for the observed datums. Compile [the reference fixture](../scripts/04-control.scm) with the imports in section 2 and compare the entire log. Add a jump between sibling extents, zero results, a handler that raises to the previous handler, and a retained continuation invoked after forced movement. Trace the identities of frames and cells across both invocations.
5. **Complete the selected library profile.** Add exact widening, rational and complex arithmetic, input and output procedures, and a manifest of implemented standard libraries. Test exact boundary crossings, port behavior, reader and writer round trips and the observable order of side effects. Document remaining coverage before claiming conformance.

Start the production tests with the unoptimized graph and the same lowered program after the standard optimizer. Use Guile for supported portable forms. Compare structured data, counts, alias relationships and effect traces instead of relying on arbitrary symbol or graph printer choices. Keep graphs and machine code for diagnosis. Conformance gates should compare observable behavior. Report peak live frames, live bytes after collection, bytes allocated and transfers separately. For example, increasing allocations with stable live data indicates a different problem from a monotonically growing continuation chain. Timing measurements belong on the repository's designated timing host.

### Exercises for reviewers

1. **Trace a transfer.** Calculate the successive procedure arguments and the result for `answer(3)`. Which continuation is reused?
2. **Diagnose a binding error.** The `add-one` expression yields 2. Which lexical identity did the expander probably lose, assuming it selected addition?
3. **Test an implementation claim.** A compiler passes the long tail test and the counter test, but a saved continuation re-entry restarts the count at zero. Which representation decision would explain this, and what should be measured?

**Checks.** The first trace is `left(3,5,2) → right(2,2,6) → left(1,6,4) → right(0,4,7)`. The final difference is 3. The same pending addition yields 103. In the second case the use-site operand probably resolved to the introduced temporary, making both operands 1. In the third case a value snapshot may have replaced a reference to a mutable location. Record the count cell's logical identity and updates before and after capture, movement and each resumption. Raw addresses can legitimately change during collection.

### Later

- An interactive REPL and runtime `eval` need a persistent expandable environment beyond the closed source compiler.
- Foreign calls that can suspend or re-enter Scheme require an explicit host boundary for saved control.
- Additional native targets need the same execution and root-lifetime evidence before the target matrix expands.
- Stack allocation of nonescaping frames and specialized direct entry should follow measurements of the general dispatcher.
