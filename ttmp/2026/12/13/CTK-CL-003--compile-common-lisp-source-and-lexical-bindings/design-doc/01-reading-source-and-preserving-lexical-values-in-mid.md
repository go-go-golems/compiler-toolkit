---
Title: Reading source and preserving lexical values in Mid
Ticket: CTK-CL-003
Status: active
Topics:
    - backend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/forms.ts
      Note: Resolved IR and static capacity
    - Path: repo://apps/common-lisp/src/lower.ts
      Note: Current Mid result and transfer paths
    - Path: repo://apps/common-lisp/src/resolve.ts
      Note: Source-level binding and control
    - Path: repo://apps/common-lisp/test/source.test.ts
      Note: Cross-engine observation
    - Path: repo://ttmp/2026/12/13/CTK-CL-003--compile-common-lisp-source-and-lexical-bindings/sources/ansi-output.txt
      Note: 127 verified original expression observations
ExternalSources: []
Summary: Lower Common Lisp source and lexical binding through the multiple-value ABI.
LastUpdated: 2026-12-13T18:45:14.207081602-05:00
WhatFor: Replace manual case translations with executable input and comparable observations.
WhenToUse: Extending the Common Lisp syntax or reproducing the SBCL comparison.
---

# Reading source and preserving lexical values in Mid

## What changes for a user

The existing compiler accepts a resolved TypeScript tree. For the first time a Common Lisp source file can supply the actual program. Compile the source with `compileSource(text)`, instantiate the returned Mid program, invoke `run`, and decode the returned vector. The same input text can run in SBCL. Hand translations remain useful checks for the underlying ABI but cannot establish source coverage.

```lisp
(defun main ()
  (let ((x 9))
    (multiple-value-bind (a b c)
        (values x (incf x))
      (values a b c x))))
```

The program returns four values `9 10 NIL 10`. Reading the first operand after increment would give `10`. Loading a third value from an earlier, larger result could give an arbitrary payload. The example makes both errors visible.

## Input domain

Compile closed, trusted, single-package source with unescaped ASCII symbol names, keywords, decimal integers, ordinary parentheses, quote on atoms and line comments. A program contains fixed-arity `defun` definitions and integer or atom `defparameter` constants. Its named entry defaults to `main`. A single trailing expression can instead be the entry. Use atoms, integer addition and subtraction, equality, sequencing and conditionals, lexical and dynamic binding, assignment, multiple values, direct calls and the control transfers below. Names are case insensitive. Integer operands and intermediate results must fit signed 63 bits. The one-page shadow stack and host recursion limit from CTK-CL-002 still apply. Transfers target live bindings.

The table in the [application README](../../../../../../apps/common-lisp/README.md) is the syntax inventory for this implementation. Unsupported syntax gets an ordinary compiler diagnostic. Do not invoke host evaluation or any Common Lisp reader macro when reading the source.

## Representation and binding

Compile to the resolved forms already consumed by `compile`. Keep the original machine-word interface for this IR. A source integer occupies the high 63 bits of an even i64, so addition and subtraction operate on the encoded words directly. An odd word indexes the current program’s symbol table. Reserve the first index for NIL. A zero-valued result has count zero. A result containing only NIL has count one and payload one. An integer-only reader with negative numbers standing in for symbols would mistake a legitimate negative integer for a symbol.

Use a single new resolved operation to evaluate a producer into the current result area, propagate a transfer unchanged, and bind a list of variables to the result words. Consume only indices below the returned count and statically known capacity. Fill missing entries with NIL. A one-variable binding is also the single-value context used by operands. Evaluate operands from left to right and save each primary value before later side effects. A pure scalar shortcut would need a separate proof about later mutations.

Lexical locations live in the Mid shadow frame, while parameters already have caller-owned argument slots. An environment maps each lexical name to its innermost active cell during lowering. A separate map locates declared specials in the context shared across calls. LET evaluates every initializer before installing any bindings. LET* nests one binding at a time. This makes mutation and shadowing observable without requiring SSA construction for mutable variables. A later promotion pass can remove temporary stores.

Use `MidControl` and the existing destination token on every completion path. Special bindings save and restore the previous value for normal and transferred results. BLOCK gets a fresh internal tag tied to the lexical scope of RETURN-FROM. Symbolic CATCH uses its own namespace. Sharing a spelling between BLOCK and CATCH would otherwise send a transfer to the wrong destination.

## Evidence

- Confirm the reader rejects malformed syntax and preserves case folding, quote and semicolon comments in offline tests.
- Execute a lexical example with mutation, a recursive call and a pending transfer through cleanup on Mid and WebAssembly. Test zero, short and excess value lists at the binding boundary.
- Run selected original ANSI expressions with SBCL under an opt-in ticket gate. Pin file hashes and keep upstream source outside the repository. Report selected names and the total inspected, distinguish the earlier 24 ABI translations, then checkpoint the app on its final tree.

## Later

- Packages, general reader macros, lists and heap management need a larger object representation.
- Escaping procedures require indefinite-extent cells and a collector.
- Tagbody, conditions and user macros each need additional control or expansion machinery.

## References

Read the cached HyperSpec sections for [LET and LET*](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/s_let_l.htm), [MULTIPLE-VALUE-BIND](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/m_multip.htm) and [IF](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/s_if.htm). The [earlier ticket](../../CTK-CL-002--cross-function-common-lisp-values-and-exits/design-doc/01-a-common-lisp-calling-convention-for-values-and-transfers.md) defines destination tokens and the result-area layout.
