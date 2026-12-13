---
Title: Compiling Common Lisp source and preserving multiple values
Ticket: CTK-CL-003
Status: active
Topics:
    - backend
    - testing
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "How CTK compiles lexical cells, primary-value contexts and nonlocal transfers from Common Lisp source."
LastUpdated: 2026-12-13T18:57:07.542651451-05:00
WhatFor: "Project report for the Go Go Parc vault."
WhenToUse: "Understanding Common Lisp lowering, reproducing source observations or extending coverage."
---

# Compiling Common Lisp source and preserving multiple values

Consider a Common Lisp function that returns the old value of a variable, increments it, and then returns the new value. In an ordinary function call each argument contributes one value. In the body of a `MULTIPLE-VALUE-BIND`, the producer can supply any number of values. These two rules meet in a short program.

```lisp
(defun main (x)
  (multiple-value-bind (a b c)
      (values x (incf x))
    (values a b c x)))
```

Calling `(main 9)` returns `9 10 NIL 10`. The first argument of the inner `VALUES` must remember 9 even after `INCF` changes the parameter's location to 10. The producer supplies two values for three bindings. The third binding gets NIL. The outer `VALUES` reads the parameter again after the increment.

This report follows the program from source through CTK’s intermediate representation, Mid, and then examines the additional control flow needed when a producer exits through a different function. The implementation is in [apps/common-lisp](file:///home/manuel/code/wesen/go-go-golems/compiler-toolkit/apps/common-lisp/README.md). CTK-CL-003 added a source reader, a binding operation and a way to compare original ANSI test expressions with SBCL. Its immediate predecessor, CTK-CL-002, established the calling convention on resolved TypeScript forms.

## The application interface

Compilation accepts either a source module or a single expression. In a module, `DEFUN` introduces a named function and `DEFPARAMETER` supplies the initial value for a dynamically scoped variable. The selected entry function defaults to `MAIN`. A final expression creates an anonymous zero-argument entry. The caller supplies signed integers as JavaScript bigint values.

```ts
import { compileSource } from '@go-go-golems/ctk-common-lisp';
import { instantiate } from '@go-go-golems/ctk-run';

const compiled = compileSource(text, { file: 'example.lisp' });
const machine = instantiate(compiled.program);
const raw = machine.invoke('run', compiled.encode(9n));
const result = compiled.decode(raw);
```

The result contains the returned values and a separate observation of the final special variables. The example has no specials. Its decoded result is `{ values: [9n, 10n, 'NIL', 10n], specials: {} }`. The compiler returns the Mid program itself so that clients can inspect it, emit WebAssembly or assemble native code. The reader never invokes a host Lisp implementation.

The input domain is a closed program in one package. It admits unescaped ASCII symbols, keyword symbols, quoted atoms, integers, conditional and sequencing forms, ordinary fixed-arity calls, mutable lexical variables, special bindings, multiple values and structured transfers. Arithmetic operates on integers and stays within the signed 63-bit range. The syntax inventory in the [README](file:///home/manuel/code/wesen/go-go-golems/compiler-toolkit/apps/common-lisp/README.md) identifies the supported built-ins and control forms. The module uses one 64 KiB page for its shadow stack, the part of linear memory that holds addressable call frames. Every activation must fit that page and the engine’s call stack.

## Encoding a value and encoding a sequence

The [reader](file:///home/manuel/code/wesen/go-go-golems/compiler-toolkit/apps/common-lisp/src/read.ts) records a source position on every atom and list. It folds ordinary symbol names to uppercase, accepts semicolon comments and expands a quote prefix into a `QUOTE` form. An unsupported reader dispatch such as `#.` is diagnosed at its token. This restricted reader has no read-time evaluation.

Mid stores a language value in one 64-bit word. [Atoms](file:///home/manuel/code/wesen/go-go-golems/compiler-toolkit/apps/common-lisp/src/atoms.ts) assigns an even word `2n` to the integer `n` and an odd word `2i + 1` to the symbol at index `i` in a per-program table. NIL occupies index zero. The low bit makes NIL distinguishable from every integer, including zero and negative integers. Addition works directly on encoded integers since `2a + 2b = 2(a + b)`. The range condition excludes arithmetic overflow.

An internal call accepts three pointers. The context pointer names shared dynamic bindings and active transfer destinations. The argument pointer names a private argument vector. The output pointer names space allocated by the caller for the returned values. The producer writes a count and the corresponding payload, then returns one 32-bit destination token. A zero token denotes ordinary completion. A nonzero token identifies an active transfer destination.

The count is essential even when the payload consists of a single word. The following states have different meanings.

| Source | Count | Active payload words | Value in an ordinary operand |
|---|---:|---|---|
| `(values)` | 0 | none | NIL |
| `(values nil)` | 1 | 1 | NIL |
| `(values 0)` | 1 | 0 | 0 |
| `(values 9 10)` | 2 | 18, 20 | 9 |

The [layout pass](file:///home/manuel/code/wesen/go-go-golems/compiler-toolkit/apps/common-lisp/src/forms.ts) finds the largest producer in the closed program. It reserves one aligned eight-byte slot for the count and one for each possible payload. The opening function has a maximum width of four. Its output area is therefore 40 bytes. A count of two in a 40-byte area means that two payload words are live. An older value may still occupy a later slot. Reading it as a current result would be a language error.

## How the compiler preserves the first operand

The [resolver](file:///home/manuel/code/wesen/go-go-golems/compiler-toolkit/apps/common-lisp/src/resolve.ts) translates source to the same resolved forms that the original ABI tests exercise. It introduces one operation, `bind`, for consuming a producer. It also uses that operation for a single primary-value context. The following schematic expansion omits the implicit function block and the final operand temporaries.

```text
bind [saved-x] from (values x)
  bind [incremented] from (setq x (+ x 1))
    bind [a b c] from (values saved-x incremented)
      (values a b c x)
```

The first binding reads its producer before any later operand runs. A compiler could preserve a literal by reusing its encoded word, which the resolver already does. A variable reference needs stronger treatment. The second operand can assign to the same lexical location, so postponing the first load would produce 10 in both positions.

At a binding boundary the [Mid lowerer](file:///home/manuel/code/wesen/go-go-golems/compiler-toolkit/apps/common-lisp/src/lower.ts) emits a continuation that receives the producer’s destination token. It handles a nonzero token first, forwarding the existing output area unchanged. On ordinary completion it reads the count. Each binding receives its matching payload word when present and the language’s missing-value word otherwise. For an index outside the statically computed capacity it emits the missing value directly, avoiding an out-of-bounds load.

In the example the pre-increment parameter slot contains 18. The first temporary receives 18, the parameter changes to 20, and the second temporary receives 20. The first two bindings therefore contain 18 and 20. The third receives 1. The final vector before decoding contains a count of four followed by `18 20 1 20`.

A deliberate fault replaced the missing word by zero. Four source tests failed in each toolkit checks mode. In one, a nested zero-value expression between two integer operands returned `[4n, 0n, -9n]` where the expected result was `[4n, 'NIL', -9n]`. The [fault evidence](file:///home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/13/CTK-CL-003--compile-common-lisp-source-and-lexical-bindings/sources/fault-local.txt) records the failing run. This experiment tests the distinction between absence and an ordinary integer independently of the success of the reader.

## Binding lifetime and transfers

A lexical variable is identified by the surrounding source binding. A special variable is identified by the current dynamic binding of its name. A function invoked from inside a special binding can observe that binding even if its definition lies elsewhere.

The compiler represents lexical variables by a map from names to Mid memory locations. A parameter uses its private caller-allocated argument slot. A local binding gets a slot in the current frame. Lowering a nested scope saves the outer map and restores it once emission for the nested scope finishes. At runtime, mutations write to the selected location. Function exit releases the frame. A special variable uses a cell in the shared context. Its value must be saved on entry and restored on every exit, including transfers.

The timing of installation explains the difference between `LET` and `LET*`. Within an outer binding of `x` to 7, `(let ((x 8) (y x)) (values x y))` returns 8 and 7. Both initializers run before the new locations become visible. With `LET*`, the second initializer sees the newly bound `x` and the program returns 8 and 8. The resolver expresses the first case with one multi-binding producer and the second with nested producers.

The [recursive example](file:///home/manuel/code/wesen/go-go-golems/compiler-toolkit/apps/common-lisp/examples/bindings.lisp) exercises a longer lifetime. Its base case throws the values 20 and 22 to an outer catch. Every recursive activation has an `UNWIND-PROTECT` cleanup that increments a special counter. Each cleanup writes its own result into a temporary area. When it completes normally the protected result and its destination survive. An escaping transfer from a cleanup replaces both.

| Input depth | Cleanups executed | Returned sequence |
|---:|---:|---|
| 0 | 1 | `42 NIL 10 11 1` |
| 1 | 2 | `42 NIL 10 11 2` |
| 8 | 9 | `42 NIL 10 11 9` |

The base case itself owns a cleanup, so every row has one more cleanup than the input depth. The [test](file:///home/manuel/code/wesen/go-go-golems/compiler-toolkit/apps/common-lisp/test/source.test.ts) checks the final counter separately, repeats calls against the same module and confirms that the Mid stack pointer returns to its initial position. The same fixture runs on WebAssembly and the native host. The host receives the full i64 words through its batch protocol.

## What the ANSI comparison measures

The original ABI tests included 24 examples translated into TypeScript. Those fixtures used integer markers for symbols and, in one case, special variables in place of lexical locals. A correct ABI result could therefore coexist with a defective reader or lexical environment.

The [direct source experiment](file:///home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/13/CTK-CL-003--compile-common-lisp-source-and-lexical-bindings/scripts/01-ansi.mjs) uses the pinned [SBCL ANSI test suite](https://github.com/sbcl/ansi-test/tree/b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b/data-and-control-flow). It checks the archive digest, extracts the reviewed bodies from their original source files and passes their text to `compileSource`. The [SBCL driver](file:///home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/13/CTK-CL-003--compile-common-lisp-source-and-lexical-bindings/scripts/02-source.lisp) independently reads the files with read-time evaluation disabled. It evaluates only the selected expressions and the one required named helper. It checks all returned values against each test's own expectation. The comparison then requires every decoded Mid result to equal the SBCL observation in order and in count.

The [recorded output](file:///home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/13/CTK-CL-003--compile-common-lisp-source-and-lexical-bindings/sources/ansi-output.txt) contains **127 passing expressions** among 265 top-level test forms in 20 reviewed files. Every one of the original 24 names appears in the new selection. That gives 103 additional unique cases. The complete registered suite contains 21,829 cases, including much larger language areas. The 138 remaining forms in the reviewed files include macro environments, lists, condition tests and unstructured control. These results establish a specific subset of control and value semantics.

The [local gate](file:///home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/13/CTK-CL-003--compile-common-lisp-source-and-lexical-bindings/sources/final-local.txt) independently reports 62 offline tests with toolkit checks disabled and 62 with checks enabled, plus the type check and SBCL comparison. The two modes observe the same tests. The native and WebAssembly evidence concerns the recursive fixture. The ANSI expression comparison uses Mid. The distributed checkpoint is tracked in the [ticket diary](file:///home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/13/CTK-CL-003--compile-common-lisp-source-and-lexical-bindings/log/01-common-lisp-source-diary.md).

The next representation decision concerns nonempty lists. A quoted list requires allocation, an object identity that remains meaningful through calls, and a decoder that can traverse shared structure. The current odd-word encoding gives every such word to an interned symbol. Adding heap references therefore calls for a revised word layout and a lifetime model. The result-area protocol can remain unchanged as long as each language value still fits in one word.
