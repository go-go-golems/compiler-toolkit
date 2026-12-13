---
Title: A Common Lisp calling convention for values and transfers
Ticket: CTK-CL-002
Status: active
Topics:
    - backend
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/forms.ts
      Note: Supported forms and program-wide result capacity
    - Path: repo://apps/common-lisp/src/index.ts
      Note: Internal Mid ABI and host observations
    - Path: repo://apps/common-lisp/src/lower.ts
      Note: Control-flow and cleanup lowering
    - Path: repo://apps/common-lisp/test/transfer.test.ts
      Note: Expected outcomes and recursive frame restoration
    - Path: repo://apps/common-lisp/test/transfer.ts
      Note: Trusted input shared by the tests and SBCL comparison
    - Path: repo://ttmp/2026/12/13/CTK-CL-002--cross-function-common-lisp-values-and-exits/scripts/compare.mjs
      Note: Same-source SBCL comparison with Mid, Wasm and native
ExternalSources: []
Summary: Lower Common Lisp multiple values, catch and cleanup across separate Mid functions.
LastUpdated: 2026-12-13T17:25:06.139476073-05:00
WhatFor: ""
WhenToUse: ""
---

# A Common Lisp calling convention for values and transfers

## Question and scope

In [the preceding study](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/design-doc/01-compiling-common-lisp-with-the-compiler-toolkit.md), the compiler could name both pending results directly in the same function. A cleanup that calls another function cannot depend on those names. What storage stays live across the call and who decides whether a new result replaces the old one?

Milestone A accepts a closed, single-threaded program expressed as typed forms. It supports direct fixed-arity calls, integer arguments, special variables, equality branches, ordered effects, multiple values, keyword catch and throw, and nested protected regions. Every integer input and intermediate must fit signed 64 bits. Every executed throw addresses a live catch. The program has bounded stack use. The input represents already read and resolved source. The frontend reader, generic dispatch, heap objects and moving collection belong to later milestones.

Use the existing Mid program builder, control labels and shadow-stack frames. The shadow stack is memory managed by generated code for addressable locals. Each live call frame owns its slots until that activation returns. Lower each source definition to a separate Mid function. A call takes pointers to the dynamic context, argument vector and caller-owned result area. Each definition knows its exact arity. There is no closure payload in this profile. The general design's dynamic argument count and closure slot have no consumer yet. A call returns a single `i32`, zero for normal completion and a nonzero active destination for a transfer. Store a count and aligned `i64` values through the result pointer. Size all result areas from the largest producer in the closed program. This supports larger return sequences without allocating an arbitrary array in every frame.

A context entry stores the innermost destination for each keyword tag. A catch saves the old entry, gives its activation a distinct token, executes its body and restores the previous entry on every completion. A special binding uses the same save and restore discipline. A protected body writes directly to its caller's area. Cleanup uses a distinct area in the enclosing function's frame. If cleanup returns normally, ignore its results and resume the pending completion. If it transfers outward, copy its result sequence and propagate its destination. A nested transfer caught inside cleanup therefore leaves the protected result intact.

The simplest alternative would be to use one global result buffer. In that scheme an ordinary cleanup destroys pending values. Returning a fixed vector from each internal function would require every function signature to change with the largest producer. Passing storage explicitly avoids both problems. An exported harness can still report a fixed observation vector to CTK hosts.

Compare the same program with SBCL, preserving ordered writes as well as counts and values. Use the standard app gate to exercise Mid and Wasm behavior in both checks modes, with a local differential suite for SBCL. Record exact commands, observations and limits below as implementation proceeds.

## Lowering a dynamic completion

The [entry point](../../../../../../apps/common-lisp/src/index.ts) declares all definitions before lowering their bodies. This allows forward references and recursive calls. The [layout walk](../../../../../../apps/common-lisp/src/forms.ts) visits every branch and every cleanup, including the result forms of `THROW` and the bodies of non-entry functions. A `VALUES` form writes its explicit operands. `SETQ` writes one value. Every other supported form either forwards a result or selects one of its children. Consequently the maximum of these producer counts bounds **every** result, including those of recursive invocations. Recursion increases the number of simultaneously live areas but never increases the width of a single area.

The result area separates the number of values from the number of available slots. The layout of a result with capacity `N` is an `i32` count at byte offset zero, four bytes of padding for alignment and `N` words of eight bytes. A direct call uses `(ctx: ptr, argv: ptr, out: ptr) -> i32`. The argument vector holds the caller's already evaluated scalar arguments. A zero-argument callee never reads that vector. The three pointer arguments use Mid's 32-bit linear-memory addresses. At the host boundary `run` initializes a fresh dynamic context. The host decoder receives an observation vector with the result count, a payload padded to program capacity and all final special cells. Unused payload words do not count as values.

The [lowerer](../../../../../../apps/common-lisp/src/lower.ts) uses a `MidControl` label with one parameter to join paths. The parameter carries the destination. The result pointer is already available to every producer in that region. A body such as `(throw :done (values 7 8))` therefore writes 7 and 8 into its result area, sets the count to 2, loads the current destination for `:DONE` and propagates the token. If evaluation of the result form itself transfers, that inner transfer takes precedence. Mode 9 in the fixture tests this case directly.

The context has a slot per special variable, a catch depth and a slot per keyword used as a tag. At each catch, save the old slot and depth in SSA values, increment the depth and install that number in the slot. Active catches are properly nested, so depth distinguishes simultaneous activations even when their source names coincide. On leaving a catch, restore the previous slot and depth. Convert the destination to zero only when it matches the departing activation. Depth reuse is sound within the profile because tokens cannot escape their dynamic extent as Lisp values.

### Protected computations

[UNWIND-PROTECT](https://www.lispworks.com/documentation/HyperSpec/Body/s_unwind.htm) always runs its cleanup, including when the protected computation leaves by [THROW](https://www.lispworks.com/documentation/HyperSpec/Body/s_throw.htm). [MULTIPLE-VALUE-PROG1](https://www.lispworks.com/documentation/HyperSpec/Body/s_mult_1.htm) runs its following form only after ordinary completion. Both must preserve all earlier values when the following form ends normally. One lowering operation, `preserve`, implements that common requirement. A Boolean distinguishes the initial branch. The following pseudocode names the frame and both result locations.

```text
saved = protected(context, arguments, out)
if this is MULTIPLE-VALUE-PROG1 and saved is nonzero:
    propagate saved
scratch = stack.slot(frame, bytes_for_capacity)
replacement = cleanup(context, arguments, scratch)
if replacement == 0:
    propagate saved
memory.copy(out, scratch, 8 * (1 + scratch.count))
propagate replacement
```

The extra word covers the count and alignment padding, even for zero values. A cleanup with zero ordinary results leaves `out` intact. A cleanup transferring zero values overwrites its count with zero. Copying the count is therefore necessary even when no payload is copied. A `PROGN` tail has no preservation requirement, so it can reuse `out` after an ordinary completion and skip its tail on transfer.

Special bindings are restored at their own joins. In accordance with [the transfer rules](https://www.lispworks.com/documentation/HyperSpec/Body/05_b.htm), each cleanup sees the binding environment that existed when its protected region began. The implementation relies on the input contract that every selected exit is still live. It does not implement general exit validation, conditions or restarts.

The compiler uses Mid's [frame operations](../../../../../../packages/mid/src/ir.ts) with a mutable stack-pointer global. [Frame legalization](../../../../../../packages/mid/src/legalize.ts) places slots in a native or WebAssembly frame. The interpreter allocates each executed slot from the same stack contract. The bounded profile uses one WebAssembly page, the minimum positive linear memory allocation. The caller must stay within that page after legalization and within the host call depth. There is no long-lived heap. Every source function sends normal and transferring paths through one `frame.leave` before returning its token.

## A worked transfer across six functions

Take the [shared input](../../../../../../apps/common-lisp/test/transfer.ts). The application compiler consumes its typed forms directly. The [comparison driver](../scripts/compare.mjs) also renders the same forms in Common Lisp syntax, adding `DEFPARAMETER` declarations, function definitions and an observation loop. The driver runs SBCL on that file, then compares every result against three CTK executions. No computed SBCL results enter code generation.

```lisp
(defun probe (mode base)
  (catch :outer
    (let ((*scale* (+ base 10)))
      (multiple-value-prog1
          (catch :done
            (unwind-protect (protected-call mode)
              (cleanup mode)))
        (setq *observed* (- 0 *observed*))))))

(defun protected-call (mode)
  (let ((*scale* (+ *scale* 100)))
    (unwind-protect (produce mode)
      (inner-cleanup mode))))
```

For `(probe 6 0)`, the active outer destination is 1 and the inner destination is 2. The two `LET` forms install 10 and 110 in sequence. The following table traces the code generated for this input. Tokens and buffer contents follow from the lowering rules. The gate recorded the final observations, not a runtime trace of the internal stores.

| Execution point | Pending destination | Pending values | Visible `*SCALE*` |
|---|---:|---|---:|
| `PRODUCE` transfers to `:DONE` | 2 | 110, 9 | 110 |
| `INNER-CLEANUP` records 110 and transfers to `:OUTER` | 1 | −31, 110, 5 | 110 |
| `PROTECTED-CALL` restores its special binding before returning | 1 | −31, 110, 5 | 10 |
| `CLEANUP` records 10 and handles a local throw | 1 | −31, 110, 5 | 10 |
| `CLEANUP` returns 999, 888 normally | 1 | −31, 110, 5 | 10 |
| Outer binding restored and `:OUTER` consumed | 0 | −31, 110, 5 | 0 |

The third active catch is created inside `CLEANUP`. It also has the tag `:DONE` and its own token, 3. It invokes `LOCAL-EXIT`, which increments `*CALLS*` and throws three values. This transfer is contained entirely within the cleanup, so its result cannot replace the pending outer transfer. The trailing negation of `*OBSERVED*` is skipped. A compiler accidentally accepting every transfer at the inner catch would record −10 instead of 10.

Now consider mode 7. The inner cleanup returns normally, leaving destination 2 pending. The outer cleanup installs and removes its local catch of the same name. A subsequent throw to `:DONE` must resolve to the restored destination 2 and supply the single value 77. The catch consumes that transfer and the observer runs. These modes distinguish an escaping cleanup from one that only calls another function and handles a local transfer.

### Sizes and lifetime

This program's largest producer, mode 5, returns five values. The capacity walk therefore selects 48 bytes per result area. The context contains four 8-byte special cells, a 4-byte depth and two 4-byte tag entries. It occupies 44 bytes before frame alignment. The boundary returns ten fields, one count, five payload words and four final special cells. None of the six internal functions needs to know the host vector shape.

```mermaid
flowchart TD
  A["run creates context C and pending area P"] --> B["probe writes to P"]
  B --> D["protected-call writes to P"]
  D --> E["produce writes to P"]
  D --> F["inner-cleanup uses scratch S1"]
  B --> G["cleanup uses scratch S2"]
  G --> H["local-exit also writes to S2"]
  B --> I["observer assignment uses scratch S3"]
  F -. escaping transfer .-> D
  G -. escaping transfer .-> B
```

Solid arrows describe the call relationships and the observer computation. A dashed arrow represents copying the replacement into the pending area. Scratch storage belongs to the caller that needs to preserve a result. The three generated copy sites correspond to the two protected regions and the value-preserving observer. This is a count of instructions in the emitted Mid program. The number of copies actually executed depends on the selected path.

## Measured behavior

The [recorded output](../sources/abi-output.txt) lists each case. The following table gives the complete mode coverage for base zero. Every row also restores `*SCALE*` to zero, records 110 in `*INNER*` and increments `*CALLS*` exactly once. The observer distinguishes paths passing through the inner catch from those bypassing it.

| Mode | Distinguishing event | Value count | Values | `*OBSERVED*` |
|---:|---|---:|---|---:|
| 0 | Protected body completes normally | 2 | 110, 8 | −10 |
| 1 | Body transfers to the inner catch | 2 | 110, 9 | −10 |
| 2 | Outer cleanup replaces the transfer | 2 | 71, 10 | 10 |
| 3 | Body transfers no values | 0 | empty | −10 |
| 4 | Body transfers one zero | 1 | 0 | −10 |
| 5 | Body returns the largest sequence | 5 | 110, −4, 3, 2, 1 | −10 |
| 6 | Inner cleanup replaces the transfer across another cleanup | 3 | −31, 110, 5 | 10 |
| 7 | Local catch has restored the shadowed tag | 1 | 77 | −10 |
| 8 | Replacement has an empty result | 0 | empty | 10 |
| 9 | A transfer occurs while computing another throw's results | 1 | 50 | 10 |

The other two bases isolate distinct representation risks. At −23, the outer binding becomes −13 while the inner one remains positive. At `2^53 + 1`, a conversion to a JavaScript `number` cannot preserve the input. The test passes `bigint` through the Mid and Wasm hosts. The native protocol encodes signed integers as unsigned 64-bit hexadecimal words and reconstructs signed results. The high input produced 9,007,199,254,741,103 as the inner binding on all three engines.

| Measurement | Observation |
|---|---|
| SBCL version | 2.2.9.debian |
| Differential outcomes | 30 per engine on Mid, WebAssembly and native x86-64, all agreeing |
| Mid shape before backend legalization | 7 functions including the harness, 6 direct call sites, 3 replacement copies |
| Wasm module | 1,639 bytes |
| Native assembly | 676 textual lines |
| Workspace verification | Type-check passed, 12 tests with checks off and the same 12 with checks on |

The [workspace gate record](../../CTK-ROADMAP-001--composable-compilers-and-elixir/sources/language-first.txt) includes the two successful Common Lisp suites. That first combined request failed in the separate JVM suites. The [second coordinated gate](../../CTK-ROADMAP-001--composable-compilers-and-elixir/sources/language-second.txt) passed all 14 selected items, including the Common Lisp type-check and both test modes. The [focused SBCL request](../sources/abi.txt) passed. These are scoped results on local x86-64. The assembly line count includes directives and gives neither binary size nor timing. No test fixes code shape or byte output.

The [workspace tests](../../../../../../apps/common-lisp/test/transfer.test.ts) independently assert the expected values. A separate recursive program establishes a special binding at each activation, throws through all activations, and adds each restored level's local value during cleanup. Starting at 4 yields the sum `4 + 3 + 2 + 1 + 0 = 10`. The test checks the result, the original binding and the interpreter's exact stack pointer after each invocation. It therefore tests a lifetime property that the fixed-depth differential fixture does not establish. An additional lowering check exercises a call with the wrong fixed arity.

## Reproduction

From the repository root, use Node 22.18 or newer with the workspace installed. The ordinary application tests need no Lisp installation. The focused suite also requires SBCL and the native build tools used by CTK's x86-64 host. The following replay isolates the Common Lisp work. The original combined workspace request included the parallel JVM work as well.

```sh
npm run -s gate -- test --here --base bbaa365 --suites test/apps/common-lisp,typecheck/apps/common-lisp --no-supersede
ticket=ttmp/2026/12/13/CTK-CL-002--cross-function-common-lisp-values-and-exits
npm run -s gate -- link "$ticket/gate"
npm run -s gate -- test --here --base bbaa365 --suites cl/abi --no-supersede
npm run -s gate -- unlink 72-cl.local.ts
```

The [gate script](../gate/72-cl.ts) keeps SBCL out of the ordinary workspace tests. The differential client generates its source from the trusted fixture, instantiates one program per engine and compares decoded observations. The compiler uses the public toolkit and Mid packages. The test client imports the public runner and backend. No shared runtime or backend modifications were necessary.

## Assessment and later work

The experiment resolves the first study's cross-function question for integer values. Mid's existing typed labels, calls, frame operations and memory copies express the required lifetime and replacement rules. The observed effects make it possible to check transfer routing independently of result equality. The next uncertainty is object reachability. A pending cons that survives an allocating cleanup requires scanner support in addition to the integer protocol.

- Add a reader, packages and resolver that produce the same form identities before lowering.
- Introduce closures and general argument lists when direct fixed-arity calls cease to suffice.
- Add tagged object layouts and a precise scanner for the context, arguments, pending areas and scratch results before permitting moving collection.
- Extend control semantics to lexical block exits, handler search and restarts after their environment lifetimes are represented.

## ANSI control tests

The earlier SBCL comparison supplied independent execution of a CTK-designed program. A second experiment uses independently authored programs and expectations from [Paul Dietz's ANSI test suite in SBCL's mirror](https://github.com/sbcl/ansi-test/tree/b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b/data-and-control-flow). The revision is `b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b`. [Common-Lisp.net](https://www.common-lisp.net/implementations/) reports this family of tests for multiple implementations. Here the question is restricted to the integer and control ABI.

The [manifest](../scripts/ansi.json) records the exact SHA-256 of five files. The [gate fetch](../scripts/fetch-ansi.mjs) checks each file even on a cache hit. The [suite README](https://github.com/sbcl/ansi-test/blob/b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b/README) and the selected headers give no explicit redistribution license for the test bodies. The notice on [the regression test harness](https://github.com/sbcl/ansi-test/blob/b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b/rt.lsp) describes the harness. We leave original sources in the external third-party cache and keep independently written typed cases in the workspace.

The [SBCL script](../scripts/read-ansi.lisp) reads the files with read-time evaluation disabled. It selects the requested `DEFTEST` forms and the one named helper required by `catch.11`. It evaluates each selected body and checks the entire list of returned values against the original expectation. This step executes reviewed tests from the pinned files. It is not a general test-runner sandbox or an invocation of the complete RT suite.

The [audit driver](../scripts/compare-ansi.mjs) verifies unique test names, preserved order and one reply per case. It compares each encoded observation with both the offline expectation and the actual CTK Mid execution of the corresponding [typed form](../../../../../../apps/common-lisp/test/ansi.ts). SBCL supplies the reader. The CTK path begins at the ABI. [The translation notes](../../../../../../apps/common-lisp/test/ANSI.md) record every case and the representational substitutions. Distinct symbol payloads use negative integer markers, literal predicates become equality tests and the isolated mutable counters in one case become special cells. No test establishes general lexical scope, macro expansion or object identity.

| Upstream group | Cases | Observation |
|---|---:|---|
| `VALUES` | 8 | Widths from zero to nineteen, preserving order |
| `IF` | 6 | Selected arms forward the complete result sequence |
| `CATCH` | 6 | Normal and transferred results, skipped trailing forms and a transfer from a separate callee |
| `PROGN` | 2 | Only the final sequence is observable |
| `MULTIPLE-VALUE-PROG1` | 2 | Preserving the first sequence while executing remaining effects |

The [source audit](../sources/ansi.txt) passed all 24 selected cases under SBCL 2.2.9.debian and the Mid interpreter. The [job output](../sources/ansi-output.txt) records all five SHA-256 values and every observation. The largest sequence, `values.19`, requires 160 bytes for a count and nineteen aligned words. The earlier six-function fixture required 48 bytes per area. This difference exercises the result-capacity calculation. A second useful case is `catch.11`, where an out-of-line function transfers its argument and the caller must skip a subsequent form returning a different value.

The [ordinary workspace replay](../sources/ansi-replay.txt) passed type-checking and 36 tests in each checks mode. This total comprises the original 12 and the 24 translated cases. The source audit validates the same 24 cases, so it contributes no further independent cases. The earlier 30-case native differential and the ANSI replay cover different inputs and engines.

```sh
npm run -s gate -- test --here --base 4fe4250 --suites test/apps/common-lisp,typecheck/apps/common-lisp --no-supersede
ticket=ttmp/2026/12/13/CTK-CL-002--cross-function-common-lisp-values-and-exits
npm run -s gate -- link "$ticket/gate"
CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base 36cd25b --suites cl/ansi --no-supersede
npm run -s gate -- unlink 72-cl.local.ts
```

A complete source-level run remains dependent on the reader, packages, ordinary variable binding, macro expansion and the wider object model. The next useful increment is to compile the original integer `VALUES` bodies directly from source and remove their typed translations once the reader supports them.
