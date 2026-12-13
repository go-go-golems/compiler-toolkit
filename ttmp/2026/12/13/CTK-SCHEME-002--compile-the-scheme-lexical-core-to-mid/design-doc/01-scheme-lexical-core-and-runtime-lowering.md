---
Title: Scheme lexical core and runtime lowering
Ticket: CTK-SCHEME-002
Status: complete
Topics:
    - backend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/scheme/src/expand.ts
      Note: Lexical identity and free bindings
    - Path: repo://apps/scheme/src/lower.ts
      Note: Dispatch, locations and checked arithmetic
    - Path: repo://apps/scheme/test/chibi/COPYING
      Note: Chibi redistribution terms
    - Path: repo://apps/scheme/test/chibi/r7rs.scm
      Note: Selected upstream cases
    - Path: repo://apps/scheme/test/scheme.test.ts
      Note: Behavioral checks
    - Path: repo://ttmp/2026/12/13/CTK-SCHEME-002--compile-the-scheme-lexical-core-to-mid/scripts/02-extract-chibi.mjs
      Note: Reproduce pinned extraction and count omissions
    - Path: repo://ttmp/2026/12/13/CTK-SCHEME-002--compile-the-scheme-lexical-core-to-mid/sources/guile-output.txt
      Note: Seven comparisons on three engines
ExternalSources: []
Summary: How the Scheme frontend resolves bindings and represents closures, verified against seven Guile examples.
LastUpdated: 2026-12-13T17:35:58.230941634-05:00
WhatFor: ""
WhenToUse: ""
---

# Scheme lexical core and runtime lowering

## What the milestone implements

The private application compiles closed, single-file Scheme programs with a final integer or Boolean expression through public CTK packages. It follows [the Scheme study](../../CTK-SCHEME-001--research-a-scheme-frontend-for-compiler-toolkit/design-doc/01-compiling-scheme-with-the-compiler-toolkit.md) and [R7RS small expressions](https://standards.scheme.org/corrected-r7rs/r7rs-Z-H-6.html) for binding and evaluation. Code is private to `apps/scheme`. No changes to a shared calling convention or target are needed.

The input uses proper lists, line comments, identifiers, decimal signed 32-bit exact integers and Booleans. The subset includes named procedure and variable definitions, fixed arity procedures, sequencing, lexical mutation, ordinary and named `let`, `let*`, `letrec*`, branching and arithmetic. The reference environment supplies the selected base library. A small positional `syntax-rules` subset illustrates hygienic expansion. The expander resolves use-site names and definition-site references separately. A local `+` must override the addition primitive in user code without changing its meaning inside a macro defined outside the binding.

A **closure** keeps a procedure's code identity and the bindings it needs from its defining environment. A **tail call** returns its answer directly to the calling procedure's own caller. These two rules interact when the called procedure is computed at runtime. CTK's shared intermediate representation, Mid, lets the compiler carry a new closure and argument vector along an ordinary control edge while preserving a non-tail caller's pending work. Seven programs exercised this representation. Every result matched Guile in Mid, WebAssembly and native x64 execution.

## Decisions

**Control.** A single Mid dispatch function has a typed block parameter for the closure, argument count and each argument up to the largest declared procedure arity. A switch on closure code selects a procedure body. Tail applications transfer directly to the dispatch header, whereas non-tail applications call the dispatch function and use its result. This extends the study's local group to all closures in a closed program. The simplest alternative, direct recursive application, consumes a native or interpreter frame per tail call. An explicit heap continuation dispatcher would also support resumption, but this milestone has no capture of control.

**Storage.** Resolve names before lowering. Keep immutable local values in static single assignment (SSA) form. Copy free values into closures and store recursive or mutated bindings in shared locations. A nested lambda may need to relay a cell to its own children even if it never reads that cell. Represent a source integer, Boolean or closure by a tagged `i64`. Use linear memory for captured fields and mutable cells, with storage reclaimed as a unit at the end of an invocation. The lifetime is enough for escaping procedures inside a closed program. Repeated dynamic allocation still grows retained memory and requires a tracing collector for long-running programs.

**Evidence.** Check behavior against independent Guile execution on the example sources. Include the nested-caller counterexample from the previous ticket, a repeated tail transfer, lexical shadowing, shared state between sibling closures and a macro capture test. Verify both Mid SSA and Mid types. Test outputs on compiled artifacts. Do not gate graph text or machine code identity.

## Implementation report

### Read one program all the way to a result

The implementation at `01b769b` compiles seven example sources. The compiler evaluates the verified Mid artifact, emits a Wasm binary or supplies a Mid program to the native backend. The [workspace manual](../../../../../../apps/scheme/README.md) gives the complete supported grammar and command syntax. There is one language implementation. The three execution paths consume the same lowering.

Consider [mutual recursion](../../../../../../apps/scheme/examples/01-mutual.scm). This is the research counterexample with an explicit library declaration and a final call. It no longer requires the Racket reader, a hard-coded group of known procedure names or a host-generated argument vector.

```scheme
(import (scheme base))
(define (left n a b)
  (if (= n 0) (+ a b) (right (- n 1) b (+ a 1))))
(define (right n a b)
  (if (= n 0) (- b a) (left (- n 1) b (+ a 2))))
(define (answer n)
  (+ 100 (left n 5 2)))
(answer 65537)
```

Each pair of tail transfers transforms `(n,a,b)` into `(n−2,a+1,b+2)`. After 32,768 pairs the program enters `left` with `(1,32773,65538)`. The remaining transfer enters `right` with `(0,65538,32774)`. Its subtraction gives −32,764. A return to the pending addition must produce −32,664. Losing that final addition was the original native compiler defect. This implementation gets the expected result on all three engines.

[`compile`](../../../../../../apps/scheme/src/index.ts) retains three representations to inspect during a debugging session. The located forms record the source spelling and file position. The resolved core gives each variable an identity, a storage decision and a scope owner. The Mid module contains the actual control flow and memory operations.

```text
source
  read         → forms with file, line and column
  expand       → main expression, procedure bodies and resolved bindings
  lower        → Mid functions alloc, apply and main
  verify       → toolkit SSA check and Mid type check
  execute      → Mid interpreter, Node WebAssembly or CTK native host
```

Each view corresponds to retained compiler data. `snapshots()` calls the workbench's `printFunction` on each Mid function, preserving the source location attached through `b.loc`. The command-line and programmatic interfaces are the entry points in this milestone.

### Which binding did the compiler resolve?

[`read`](../../../../../../apps/scheme/src/reader.ts) uses an explicit stack of open lists, preserving the location of each opening parenthesis and atom. [`expand`](../../../../../../apps/scheme/src/expand.ts) interprets the first identifier of a list in a lexical environment. Entries distinguish keyword, primitive, macro and variable bindings. For example, a local binding of `if` to `+` makes `(if 40 2)` an ordinary two-argument application returning 42. A parser that decided a form's meaning solely from the first token would lose this distinction.

The [hygiene example](../../../../../../apps/scheme/examples/03-hygiene.scm) introduces two independent opportunities for capture.

```scheme
(define-syntax add-one
  (syntax-rules ()
    ((_ operand) (let ((tmp 1)) (+ tmp operand)))))
(let ((tmp 41) (+ -)) (add-one tmp))
```

For one flat positional template the implementation needs much less machinery than the general scope-set expander in the study. It assigns a fresh lexical key to introduced identifiers per invocation. When resolving a template identifier, an introduced binder with that key takes precedence. Otherwise the expander looks up the binding recorded from the transformer's defining scope. Actual operands keep their original keys. In the [saved resolved form](../sources/hygiene.json) the two reads of `tmp` use IDs 4 and 0. The operator is primitive addition despite the caller's variable named `+`, ID 3, holding a procedure for subtraction. Evaluating `1+41` yields 42.

This design is deliberately limited to macros over expressions and fixed positional arguments. An empty literal list and a single non-repeating pattern make simple substitution of matched syntax sufficient. Nested ellipses need a structure for repeated matches. Macros that introduce new definitions into an enclosing body need a more general treatment of definition contexts. Neither behavior is inferred from this example.

### Why a closure sometimes captures an address

An assignment updates a location, and all observers of that location must see the same value. The [shared-counter source](../../../../../../apps/scheme/examples/04-shared.scm) returns a procedure selecting one of two sibling closures. One increments `n`. The other reads it. A fresh call to the enclosing factory creates a distinct location even though the same lexical binding is being executed again.

The [captured environments](../sources/shared.json) show the following compile-time layout. A free binding is one declared outside the procedure that needs it. A cell is an addressable word containing the current value.

| Procedure ID | Role | Captured fields |
|---:|---|---|
| 0 | Factory | None |
| 1 | Increment | Cell for `n`, binding 1 |
| 2 | Read | Cell for `n`, binding 1 |
| 3 | Select operation | Closure values `increment` and `current`, bindings 2 and 3 |

The factory's parameter is marked as a cell because the increment closure assigns to it. The factory allocates that cell once per activation. Both sibling closures copy its address. The selector then captures the two closures as immutable values. After two updates, reading the first factory's cell yields 12 and reading the second yields 10. The difference is 2. Capturing a copy of the original integer or sharing one cell across all factory calls would yield 0.

The resolver propagates a free binding through every intervening procedure up to its owner. This covers a procedure that merely creates another closure. Its own generated code must be able to fill the nested closure's fields. Resolving all uses before lowering also ensures an assignment encountered late in the source changes the storage used by earlier references.

### A single application convention

In [`lower`](../../../../../../apps/scheme/src/lower.ts), the function `apply` accepts a tagged closure value, a raw argument count and tagged argument words. The count of argument words is the largest fixed arity declared in the closed program. Shorter calls pad unused positions with zero. The supplied count is checked against the closure header before any body can read the parameters. This makes distinct arities share a single typed Mid control edge. The cost is extra operands at narrow calls in programs with a wide procedure.

At the dispatch header, `%5` is the current closure and `%6` is the supplied count. Removing the reference tag gives the address `%17`. The first word contains a 32-bit code ID and a 32-bit arity. Captured fields begin at offset eight. These are selected lines from the [emitted Mid](../sources/mutual.mid).

```text
%18 = i32.load %17 offset=4 align=4
%19 = i32.eq %6, %18
…
%21 = i32.load %17 align=4
switch %21 [0 -> proc0_5(), 1 -> proc1_6(), 2 -> proc2_7()], invalid2()
…
jump dispatch1(%62, %103, %82, %9, %102)
…
jump dispatch1(%144, %185, %164, %9, %184)
```

Each jump passes the next procedure, the count and the entire new argument tuple together. The two recursive edges do not create additional native or JavaScript activations. The `left` call inside `answer` has a pending consumer. It returns into the same block sequence that evaluates the addition.

```text
%187 = i64.const 400
…
%193 = call apply(%189, %192, %7, %190, %191)
…
%199 = i64.shr_s %187, %198
%205 = i64.shr_s %193, %204
%206 = i64.add %199, %205
```

The constant 400 is the tagged encoding of 100. An application of a user procedure in a procedure's tail position transfers to the dispatch label. A source call in an operand preserves the caller through `call apply`. The compiler passes a result destination through the chosen arms of `if`, the body of a binding form and the last expression of `begin`. This structural rule handles computed procedure values too. It avoids relying on an optimizer to prove mutual recursion, as required by [R7RS tail contexts](https://standards.scheme.org/corrected-r7rs/r7rs-Z-H-5.html).

A jump to a shared header handles every callee in this closed program, so separate Mid tail instructions are unnecessary. For a large library split across compilation units, the per-program switch and maximum arity become costs worth measuring against a procedure table. Capturing a continuation would require a persistent representation for the pending addition. The current non-tail activation only lives until its ordinary return.

### Numeric and allocation invariants

An integer is shifted left by two bits. A closure has low tag 1. A cell capture is an untagged linear address in a field whose binding is known statically to require a cell. The words 2 and 6 encode false and true respectively. Only equality with 2 selects the alternative of an `if`, which explains the true branch for integer zero in [example 7](../../../../../../apps/scheme/examples/07-branch.scm). Exact source arithmetic accepts signed 32-bit integers. Products of two such integers fit a signed 64-bit intermediate. The lowerer compares the arithmetic result with its signed 32-bit round trip before retagging it. This preserves exactness throughout the supported range without silently turning overflow into a different Scheme integer.

Linear memory begins with an unused word to keep a nonzero, aligned allocation address. Each object starts at an eight-byte boundary. The allocator detects wraparound and calls `memory.grow` only when the new end requires more pages. [Example 6](../../../../../../apps/scheme/examples/06-growth.scm) creates 4,096 closures in the loop. Each has one header word and one captured word, so the loop alone requests 65,536 bytes, exactly one Wasm page. The initial objects and reserved word force page growth. The escaping final closure reads 1 after crossing this boundary.

Tail-control space and heap space are different here. In the mutually recursive example each iteration uses existing closures and integer arguments. In the growth example each iteration allocates a closure even though the previous closure becomes unreachable. The allocator does not recover that space until the arena resets. A proper general-purpose implementation needs collection before it can support arbitrarily long allocating loops in bounded live space.

## Reproducing the evidence

Run these commands from the repository root to inspect the same artifacts. The CLI writes the selected representation to standard output.

```sh
cd apps/scheme
npm run -s scheme -- examples/01-mutual.scm mid
npm run -s scheme -- examples/03-hygiene.scm core
npm run -s scheme -- examples/04-shared.scm core
npm run -s scheme -- examples/01-mutual.scm
```

The coordinator's [workspace gate](../../CTK-ROADMAP-001--composable-compilers-and-elixir/sources/language-second.txt) on tree `7b22d99c340b5b7d` passed TypeScript and [eight application tests](../../../../../../apps/scheme/test/scheme.test.ts) with checks off and on. The separate [Guile gate](../sources/guile.txt) ran on tree `6745f213ff7c13b9`. Its [script](../scripts/01-guile.mjs) evaluates the trusted sources independently in Guile, then compares those values with CTK's Mid executor, Node's Wasm engine and the CTK x64 native host. The suite needs Guile installed on the local host. Run the next commands from the repository root.

```sh
ticket=ttmp/2026/12/13/CTK-SCHEME-002--compile-the-scheme-lexical-core-to-mid
npm run -s gate -- link "$ticket/gate"
npm run -s gate -- test --here --base bbaa365 --suites scheme/guile
npm run -s gate -- unlink 71-scheme.local.ts
```

[The recorded worker](../sources/guile-output.txt) used Guile 3.0.9 and Node v24.18.0 on x64. Every CTK result agreed with Guile, giving 21 comparisons across seven programs. The three CTK paths use one source compiler, so a source-level misunderstanding could cause all three to agree with each other and still be wrong. That is why the Guile column matters.

| Program | Guile | Mid | Wasm | x64 | Mid values | Wasm bytes | Assembly text bytes |
|---|---:|---:|---:|---:|---:|---:|---:|
| Mutual recursion | −32664 | −32664 | −32664 | −32664 | 327 | 921 | 9275 |
| Shadowing | 42 | 42 | 42 | 42 | 105 | 354 | 4935 |
| Hygiene | 42 | 42 | 42 | 42 | 102 | 346 | 4864 |
| Shared locations | 2 | 2 | 2 | 2 | 186 | 630 | 6836 |
| Higher order | 42 | 42 | 42 | 42 | 193 | 633 | 6804 |
| Growth | 1 | 1 | 1 | 1 | 155 | 543 | 6113 |
| Branch | `#t` | `#t` | `#t` | `#t` | 117 | 391 | 5115 |

The closed integer experiment in CTK-SCHEME-001 produced 154 bytes of Wasm for the recursive group and its ordinary caller. The new source program produces 921 bytes and includes a main entry, allocation, tagged arithmetic, ordinary and computed application and checked dispatch. These artifacts perform different work, so their 767-byte difference cannot be attributed to any single feature. Assembly bytes count printed text. This ticket did not measure throughput or executable size.

### Review exercise

Change only the last transfer inside `left` to add one after receiving the result of `right`. Which edge must change, and what space behavior follows? The pending addition makes the application non-tail. The lowerer must emit an ordinary `call apply` there. The edge from `right` back to `left` is still a tail edge. The example now retains one pending return per pair of steps.

## Upstream R7RS coverage

The seven program comparisons use examples written for this compiler. An independent suite can express a semantic distinction that the implementor overlooked. Consider the two Chibi Scheme assertions at [lines 143–151](https://github.com/ashinn/chibi-scheme/blob/3e5654a8226770679848c692fc14f228a8c57269/tests/r7rs-tests.scm#L143-L151). Both start with `x = 2` and `y = 3`. An inner binding group sets `x` to 7 and `z` to the sum of `x` and `y`. Under `let`, the initializer for `z` sees the outer `x`, so the product of `z` and the inner `x` is 35. Under `let*`, it sees the newly installed `x`, so the same product is 70. An implementation using a single name map updated in place for both forms would give the wrong answer for the first case.

The [checked-in fixture](../../../../../../apps/scheme/test/chibi/r7rs.scm) contains 27 unchanged assertion sites and their necessary setup from [Chibi Scheme's R7RS suite](https://github.com/ashinn/chibi-scheme/blob/3e5654a8226770679848c692fc14f228a8c57269/tests/r7rs-tests.scm). Each marker identifies the upstream line containing the assertion. The [BSD three-clause terms](https://github.com/ashinn/chibi-scheme/blob/3e5654a8226770679848c692fc14f228a8c57269/COPYING) and copyright are retained [beside the fixture](../../../../../../apps/scheme/test/chibi/COPYING). This is an executable selection from a third-party suite. It is separate from both the R7RS report and the Guile differential.

[The test harness](../../../../../../apps/scheme/test/chibi.test.ts) isolates each site. For a literal oracle, the host reads the expected Boolean or integer from the original assertion. A single positional syntax rule expands the test form to its original expression, preserving definitions and enclosing lexical scopes. CTK compiles the resulting program, verifies Mid and runs it. The host compares the returned integer or Boolean using strict equality. This substitution is valid for these literal expectations. Chibi's full harness can compare structures, approximate inexact values and observe other effects. Those comparisons are outside the subset. The harness never interprets an unsupported case as a passing assertion.

| Reviewed section | Plain assertion sites | Selected | Excluded | Examples of excluded requirements |
|---|---:|---:|---:|---|
| 4.1 Primitive expressions | 27 | 10 | 17 | Quote, strings, vectors, rest parameters |
| 4.2 Derived expressions | 73 | 5 | 68 | `cond`, `case`, `and`, `or`, `letrec`, promises, multiple values |
| 5 Program structure | 15 | 2 | 13 | List operations, records, `define-values` |
| 6.2 Numbers | 214 | 5 | 209 | Numeric tower, variadic arithmetic, conversions |
| 6.3 Booleans | 18 | 5 | 13 | Quoted data, lists, `boolean?` and `boolean=?` |
| Total | 347 | 27 | 320 | |

The denominator counts lines beginning with optional whitespace, `(test` and a space or another whitespace character. Across the full pinned file there are 986 such sites. The remaining 639 outside these five sections were not reviewed for inclusion. This count does not represent all runtime checks because special assertion forms and generated tests have different syntax. The 320 exclusions in the table were not run. Two pairs of selected sites repeat source text in different chapters, yielding 25 distinct fragments. The test names retain the 27 upstream locations so both source references survive an update.

### Rebuilding the selected data

The workspace suite requires neither network access nor a Chibi installation. To reproduce the fixture independently, the [offline extraction script](../scripts/02-extract-chibi.mjs) checks the complete upstream file's SHA-256 before selecting inclusive line ranges. Run the following from the workspace root with an existing local copy of that pinned file at `/tmp/r7rs-tests.scm`.

```sh
node ttmp/2026/12/13/CTK-SCHEME-002--compile-the-scheme-lexical-core-to-mid/scripts/02-extract-chibi.mjs /tmp/r7rs-tests.scm > /tmp/chibi-selected.scm
diff -u apps/scheme/test/chibi/r7rs.scm /tmp/chibi-selected.scm
```

- The pinned revision is `3e5654a8226770679848c692fc14f228a8c57269`.
- The SHA-256 of `tests/r7rs-tests.scm` is `1d712e27d81f7a04c2efefb004d786db512c4855bc6028100990501564810be5`.
- The SHA-256 of the retained `COPYING` file is `86805fe7af1bd20d5f5050d86c61d6fe038452cb08c6106a08761e010d37da43`.

### Observed result

The [workspace gate](../sources/chibi.txt) passed on local x64, tree `1918a31a5b4940dd`. The [individual case log](../sources/chibi-cases.txt) records all 27 assertions passing with toolkit checks disabled and enabled. Along with the initial eight workspace tests this gives 35 passing tests per mode and a successful TypeScript check. These new cases exercise Mid execution only. The independent Wasm and native evidence applies to the original seven programs.

## Later

- Precise moving collection needs an object traversal description, root placement and forced movement cases.
- First-class continuations need explicit reifiable return records and dynamic environments.
- Richer numbers, compound literals, general macros and library loading require additional language coverage.
- AArch64 and other target comparisons need their own gated execution evidence.
