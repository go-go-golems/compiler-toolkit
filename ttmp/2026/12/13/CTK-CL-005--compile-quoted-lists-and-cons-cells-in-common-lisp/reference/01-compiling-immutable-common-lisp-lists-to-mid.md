---
Title: Compiling immutable Common Lisp lists to Mid
Ticket: CTK-CL-005
Status: active
Topics:
    - testing
    - backend
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "List values, identity, allocation and name-matched ANSI evidence."
LastUpdated: 2026-12-13T21:26:41.270080115-05:00
WhatFor: "Explain the implementation and measured outcome."
WhenToUse: "Reviewing or extending CTK Common Lisp."
---

# Compiling immutable Common Lisp lists to Mid

The CTK Common Lisp frontend originally communicated integer and symbol values through a caller-owned result area. That arrangement already represented zero values, multiple values, dynamic bindings and nonlocal exits. A cons cell introduces a different requirement. Two variables can refer to the same cell, and the program can observe that fact by comparing their identities. The compiler must preserve both the contents of a cell and the identity of the reference to it.

This chapter develops that extension from source semantics to Mid instructions and independent test observations. It also measures the change against a fixed set of 21,829 ANSI test names. The earlier compiler verified 146 original expressions. The extension preserves all 146 and verifies 86 more, for **232 original expressions**. Seventeen additional original bodies agree with SBCL when the compiler is supplied with specialized test helpers. The two counts are kept separate throughout the measurement.

## The observable behavior of a pair

A cons consists of two fields, named CAR and CDR. A proper list consists of zero or more cells whose successive CDRs eventually reach NIL. In a dotted list, the final CDR can be another value. Quoting `(a b . c)` therefore requires two cells. Their fields contain A and a reference to the second cell, then B and C. Treating every CDR as an array index would preclude the final symbol.

Consider the [compiled example](file:///home/manuel/code/wesen/go-go-golems/compiler-toolkit/apps/common-lisp/examples/pairs.lisp).

```lisp
(defun main (n)
  (let* ((tail '(2 3))
         (xs (cons n tail))
         (ys (copy-list xs)))
    (values (first xs) (length xs)
            (eq tail (rest xs))
            (equal xs ys) (eq xs ys))))
```

With the argument 8, the result sequence is `8, 3, T, T, NIL`. The third result establishes that constructing XS keeps the original tail. The fourth checks that copying preserves the fields. The fifth checks that the copy has its own first cell. Any observation restricted to the printed list would miss the distinction between the last two results.

The supported input is a trusted, closed, single-package program. Its values are signed 63-bit integers, interned symbols and finite immutable cons graphs. Lists can share structure. Constructors can produce dotted pairs. Operations such as LENGTH and REVERSE consume proper lists. Recursive traversals must fit the existing shadow stack. The current frontend provides no mutable pair operations or circular literals.

## Preserving integer range and pointer identity

Mid provides integer operations, linear memory, direct calls and typed control flow. The Lisp-specific information lives in the frontend. Source values still occupy one i64 word. The preceding implementation used the low bit to distinguish integers from symbols. The extension partitions the odd words according to their second bit.

| Value | Encoded word | Decoding |
| --- | --- | --- |
| Signed integer n | 2n | Arithmetic shift right by one |
| Interned symbol i | 4i + 1 | Index the per-program symbol table with i |
| Cell at byte address p | p + 3 | Subtract three and load two 64-bit fields |

NIL and T are the first two symbols, encoded by 1 and 5 respectively. The alignment of each cell is sixteen bytes, so a reference can use the two low bits without discarding address information. The test for a cons masks both bits. Checking only the low bit would also accept symbols. This change leaves negative integers and the extremes of the signed 63-bit input range unaltered.

The source resolver walks a quoted list from the tail toward the head. It appends the two encoded fields of each cell to a compile-time image. The initial tail is NIL for a proper list and the encoded final datum for a dotted list. A nested list produces its own cells before the enclosing cell stores the reference. Mid places the image directly after the first 65,536 bytes of linear memory, which remain dedicated to the existing shadow stack. A function returning the same literal on two calls therefore returns the same encoded address.

## Runtime allocation and the lifetime of a result

Every invocation of the exported `run` function starts with the next free byte immediately beyond the literal image. The runtime allocator receives the address of the current execution context and the two already evaluated source words. It reads the next address from the context, advances it by sixteen bytes and checks for address wraparound. The allocation frontier is shared by all Lisp functions in that invocation.

Every memory page contains exactly 4,096 complete cells. The implementation can decide whether a new page is necessary by comparing the page number of the next cell with the current memory size. It emits a Mid `memory.grow` operation only at the existing end of memory. After allocation it stores CAR at offset zero, CDR at offset eight and returns the tagged reference. The stack pointer continues to address the first page. A call returning a pair can release its own frame without invalidating the pair.

The same lifetime determines how a host should observe the program.

```ts
const app = compileSource("(let ((x '(a . b))) (values x (cons 1 x)))");
const vm = instantiate(app.program);
const raw = vm.invoke('run', []);
const { values } = app.decode(raw, vm.mem0().dv);
```

The host acquires the DataView **after** invocation, since memory growth can replace its backing buffer. Decoding assigns one object to each tagged address and processes pending cells iteratively. It reuses the address map across every returned value and special binding in the observation. Here the CDR of the second decoded result is the exact object returned as the first result. A later invocation can reuse the same memory addresses. Complete the observation before invoking the program again.

The Scheme frontend already uses Mid linear memory and a DataView observation boundary. The Common Lisp implementation adopts those shared facilities. Its fixed-size cells have different tag assignments and its allocation frontier is a field of the existing Lisp call context. The allocator in this implementation is limited to that layout. There is no new general-purpose allocation package.

## Evaluation order and multiple values

LIST must evaluate its arguments from left to right. Constructing the final spine requires the tail before its preceding cell. These two orders have observable consequences.

```lisp
(let ((n 0))
  (list n (incf n) (incf n)))
```

The result is `(0 1 2)`. The resolver binds each primary value before evaluating the next argument, including a direct read of a mutable variable. Once those values are stable, it constructs the cells from the last element to the first. LIST* uses its final argument directly as the tail. APPEND copies the preceding list spines and reuses the final argument. PUSH similarly computes its item before reading the variable that will receive the updated list.

MULTIPLE-VALUE-LIST presents a separate case. Its argument can return a dynamic count. The frontend already computes a maximum capacity from all visible producers in a closed program. The lowering first executes the producer into the existing result area. If it returns a transfer token, that token continues to the active destination together with the untouched payload. For normal completion, the lowering traverses the candidate slots from highest to lowest, loading a slot only if its index is less than the actual count. A present value becomes the CAR of a fresh cell whose CDR is the partial result. Finally the lowering replaces the area with one value, the completed list. A producer of zero values produces NIL as the sole result of this operation.

EQUAL, COPY-LIST, LENGTH, APPEND and REVERSE use private resolved definitions emitted only when referenced. They pass through the same calling convention and verifier as user functions. The supported values make default TREE-EQUAL and EQUALP equivalent to structural comparison with EQL at the leaves. Future character, string or numeric representations will require reconsidering that equivalence.

## Measuring the change by test name

The inventory reran the unchanged registration process against [the pinned ANSI suite](https://github.com/sbcl/ansi-test/tree/b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b). Each original expression matched its registered name, chapter and body. The set approved for execution grew in three reviews of 66, seven and 30 expressions. No arbitrary registry entry was authorized by compiler acceptance alone. SBCL checked each reviewed expression against its registered expected sequence. The CTK program then returned its own complete sequence. Comparing nested CAR and CDR values separately preserves dotted tails and distinguishes NIL from an empty result sequence.

| Previous outcome | New outcome | Names |
| --- | --- | ---: |
| Verified | Verified | 146 |
| Blocked | Verified original | 86 |
| Blocked | Matched using specialized helpers | 17 |
| Blocked | Compiled printed form without a verified source | 1 |
| Blocked | Blocked | 21,579 |

The new direct results require no synthetic helper definitions. Of the 17 assisted cases, ten use NOTNOT-MV on one predicate already known to produce one value. The remaining seven use EQT, EQLT or EQUALT to normalize generalized booleans. These specialized definitions preserve the observed behavior for the reviewed arguments. The SBCL comparison uses the real test definitions. The experiment provides no evidence about general macro expansion or about preserving arbitrary secondary values in NOTNOT-MV.

The single unresolved successful compilation concerns CLASS-ACCESSORS-HAVE-GENERIC-SETF-FUNCTIONS. The suite generates its expression in `auxiliary/defclass-aux.lsp` using backquote and splicing. Its printed registered expression compiled. The original source generator remains unsupported, so this result cannot count as an original test.

## Interpreting the remaining failures

The earlier inventory identified 372 originals whose only recorded family was list processing. Of these, 69 now verify and 303 remain blocked. Among those 303, 224 first encounter an unclassified missing call and 31 first encounter an unclassified variable. Even a focused syntax-based selection can contain requirements that the classifier does not track. The 103 newly compared expressions, including assisted cases, span 73 cons tests, 24 data and control flow tests, five sequence tests and one symbol test.

The largest remaining single language family in the same measurement is now strings and characters, with 348 original cases. A follow-up should first split those by literal decoding, character operations and sequence operations, then repeat the name-based comparison. The collector also finds 629 original bodies that can be compiled with substitute helper signatures. Those signatures supply no semantics. They remain excluded from every successful result above.

## Reproduction and review

The [application notes](file:///home/manuel/code/wesen/go-go-golems/compiler-toolkit/apps/common-lisp/test/ANSI.md) give the gate replay commands. The local x86-64 checkpoint at `efd9921a8ae1617c` ran the complete inventory, type checking and 88 workspace tests in each of the two toolkit check modes. The runtime suite checks decoded memory in Mid and WebAssembly and projected results on the native host. A boundary case fills one literal page, then allocates a new cell. Another native program begins with no literal image, forcing growth on its first allocation.

The compiler implementation landed in `b8ff53d` and the measurement in `930a422`. The [per-name inventory](file:///home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/13/CTK-CL-005--compile-quoted-lists-and-cons-cells-in-common-lisp/sources/inventory.tsv) contains the source evidence and helper column. Running [the analysis script](file:///home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/13/CTK-CL-005--compile-quoted-lists-and-cons-cells-in-common-lisp/scripts/01-transitions.py) on both ticket inventories reproduces the [transition counts](file:///home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/13/CTK-CL-005--compile-quoted-lists-and-cons-cells-in-common-lisp/sources/transitions.json) without executing the suite again.
