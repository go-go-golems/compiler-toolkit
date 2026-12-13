---
Title: Compiling Common Lisp with the Compiler Toolkit
Ticket: CTK-CL-001
Status: active
Topics:
    - backend
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://packages/mid/src/control.ts
      Note: Typed exits and joins
    - Path: repo://packages/mid/src/opt/gcroots.ts
      Note: Precise root placement and SSA repair
    - Path: repo://packages/workbench/src/adapter.ts
      Note: Trace and lineage contracts
    - Path: repo://ttmp/2026/12/13/CTK-CL-001--port-common-lisp-to-compiler-toolkit/scripts/01-transfer.lisp
      Note: Shared Common Lisp fixture
    - Path: repo://ttmp/2026/12/13/CTK-CL-001--port-common-lisp-to-compiler-toolkit/scripts/02-lower.mjs
      Note: Mid compilation of the trusted fixture
    - Path: repo://ttmp/2026/12/13/CTK-CL-001--port-common-lisp-to-compiler-toolkit/scripts/03-compare.mjs
      Note: Cross-engine comparison with fault controls
    - Path: repo://ttmp/2026/12/13/CTK-CL-001--port-common-lisp-to-compiler-toolkit/scripts/04-oracle.lisp
      Note: SBCL-only semantic exercises
ExternalSources: []
Summary: How a Common Lisp implementation could use CTK, with an executable transfer experiment compared to SBCL.
LastUpdated: 2026-12-13T17:05:12.060185031-05:00
WhatFor: "Choose a first Common Lisp implementation on CTK and reproduce the measured transfer experiment."
WhenToUse: "Before implementing Lisp calls, multiple values, cleanup or a language-specific collector."
---

# Compiling Common Lisp with the Compiler Toolkit

A Common Lisp function may deliver zero values, one value or several. A caller that requires one value uses the first and substitutes `NIL` if the function delivered none. A caller that collects all the values can distinguish an empty result from one `NIL`. This difference reaches the calling convention. It also reaches cleanup code, because a function can leave a protected region with several values that must survive a call made by the cleanup.

This study explains how to build a Common Lisp implementation on the Compiler Toolkit (CTK). CTK supplies programmable intermediate representations, analysis and rewriting, and a shared low-level intermediate representation called Mid. The language implementation must specify bindings, values, execution context and object lifetimes. The feasibility question is which of those responsibilities can be expressed with the toolkit's existing primitives.

## 1. An executable question

Consider the [Common Lisp definition of `UNWIND-PROTECT`](https://www.lispworks.com/documentation/HyperSpec/Body/s_unwind.htm). Cleanup executes when control leaves the protected computation. A normal cleanup leaves the pending result intact. A new transfer from cleanup can supersede it. If the protected form established a temporary binding, the binding's lifetime determines which value the cleanup can observe. A test of the final integer alone therefore loses evidence.

The investigation uses a single-threaded, bounded subset. The first experiment asks whether Mid block parameters can express pending destinations, result counts, values and the relevant dynamic state. A second question is how the general design must change when a callee cannot know the number of values in advance. The distinction between these questions prevents a proof about a fixed-width prototype from becoming an accidental restriction on the language.

### 1.1 Read the program

The examples use prefix notation. In `(+ base 10)` the operator comes first and its operands follow. A *special variable* has a dynamic binding. A reference to it reads the current binding in the calling computation, even when a different function performs the read. An ordinary lexical binding is selected by the structure of the program. `DEFPARAMETER` both establishes a global value and proclaims a variable special. The asterisks in `*scale*` are a naming convention. The declaration supplies the semantics. See [DEFPARAMETER](https://www.lispworks.com/documentation/HyperSpec/Body/m_defpar.htm) and [SPECIAL](https://www.lispworks.com/documentation/HyperSpec/Body/d_specia.htm).

A `CATCH` establishes a destination that is active while its body runs. `THROW` selects the innermost active catch whose tag is `EQ` to the supplied tag and transfers the results of its second argument to that destination. Here the tags `:done` and `:outer` are distinct keyword symbols. They evaluate to themselves. Both catch forms can also return normally. See [CATCH](https://www.lispworks.com/documentation/HyperSpec/Body/s_catch.htm) and [THROW](https://www.lispworks.com/documentation/HyperSpec/Body/s_throw.htm).

The following is the plain variant of [the fixture](../scripts/01-transfer.lisp), shown with its enclosing function written out. The harness binds `*scale*` to `base` and `*observed*` to −1 before calling it.

```lisp
(defparameter *scale* 0)
(defparameter *observed* -1)

(defun probe (mode base)
  (catch :outer
    (let ((*scale* (+ base 10)))
      (catch :done
        (unwind-protect
             (let ((*scale* (+ *scale* 100)))
               (if (= mode 0)
                   (values *scale* 8)
                   (if (= mode 3)
                       (throw :done (values))
                       (if (= mode 4)
                           (throw :done (values 0))
                           (throw :done (values *scale* 9))))))
          (setq *observed* *scale*)
          (if (= mode 2)
              (throw :outer (values 71 *scale*))
              (values 999 888)))))))
```

Evaluate `(probe 1 3)`. The first `LET` installs 13. The second initializer reads that binding, adds 100 and installs 113. The throw evaluates its result in the innermost context, so the two values are 113 and 9. Exiting the inner `LET` restores 13 before the cleanup assigns `*observed*`. The cleanup produces 999 and 888 normally. Those two numbers are discarded. The active `:done` catch receives 113 and 9. Exiting the outer `LET` restores 3.

Now evaluate `(probe 2 3)`. The protected computation again requests a transfer of 113 and 9. The cleanup observes 13 and initiates a different transfer, this time with values 71 and 13 addressed to `:outer`. That transfer crosses the inner catch and the outer binding. Keeping the old values, running cleanup with 113, or leaving `*scale*` set to 13 would each violate a different observable property.

| Mode with base 3 | Result count | Result sequence | Observation in cleanup | Binding on return |
|---:|---:|---|---:|---:|
| 0 | 2 | 113, 8 | 13 | 3 |
| 1 | 2 | 113, 9 | 13 | 3 |
| 2 | 2 | 71, 13 | 13 | 3 |
| 3 | 0 | empty | 13 | 3 |
| 4 | 1 | 0 | 13 | 3 |

These are observations from [the recorded run](../sources/observer-output.txt). The trace represents unused numeric slots as zero. Modes 3 and 4 therefore have identical payload words. Their result counts distinguish the two programs' observations. The symbol `NIL` would be another possible single result in a full implementation. It would still have a count of one.

### 1.2 Translate the same syntax tree twice

The fixture uses SBCL, Steel Bank Common Lisp, to read a trusted source file. It constructs one Lisp form for each variant and sends each form down two paths. SBCL's `COMPILE` turns a lambda containing the form into a function. The harness uses [MULTIPLE-VALUE-LIST](https://www.lispworks.com/documentation/HyperSpec/Body/m_mult_1.htm) to capture all its results. Independently, a small encoder publishes the form as arrays of integers and symbol names. The CTK experiment consumes those arrays. No SBCL machine code or computed answer enters the lowering.

This encoding relies on a closed vocabulary. `["THROW",":DONE",["VALUES",0]]` has one possible interpretation in the fixture. In a general file two symbols can have the same print name and different identities. The encoding would then be inadequate. Section 4 explains how to preserve identity.

The CTK path uses [`mid.program()`](../../../../../../packages/mid/src/program.ts) to declare `probe(i32, i32)` with six `i32` results. A Mid block can have parameters. An incoming jump supplies the corresponding expressions, so a join receives one set of values chosen by the path that actually ran. [`MidControl`](../../../../../../packages/mid/src/control.ts) creates these typed labels and their edges. The six arguments have the following interpretation.

| Position | Meaning | Domain of this experiment |
|---:|---|---|
| 0 | Pending destination | 0 for normal completion, 1 for `:done`, 2 for `:outer` |
| 1 | Number of values | 0, 1 or 2 |
| 2, 3 | Results | Signed machine integers, with zero padding |
| 4 | `*observed*` | Most recent observable write |
| 5 | `*scale*` | Currently active binding value |

The first four components describe the result or pending transfer. The last two describe state that can be modified during cleanup. The compiler needs both at once. The term *completion* below means the destination and result sequence together.

```mermaid
flowchart TD
  A["Evaluate protected form with scale 113"] --> B["Save destination and values"]
  B --> C["Leave inner LET and restore 13"]
  C --> D["Run cleanup and record 13"]
  D -->|ordinary return| E["Resume saved completion"]
  D -->|new throw| F["Use replacement completion"]
  E --> G["Inner CATCH handles only :done"]
  F --> G
  G --> H["Leave outer LET and restore 3"]
  H --> I["Outer CATCH handles :outer"]
```

The [lowerer](../scripts/02-lower.mjs) builds a forward edge for every way out of the protected computation. In the recorded plain listing, `%23` is the value of the outer binding, `%49` the value of the inner binding. The shortened excerpt below keeps the actual value numbers and omits the block parameter declarations.

```text
unbind7:
  jump cleanup5(%42, %43, %44, %45, %46, %23)

resume6:
  %76 = select %36, %30, %36
  %77 = select %37, %31, %36
  %78 = select %38, %32, %36
  %79 = select %39, %33, %36
  jump catch4(%76, %77, %78, %79, %40, %41)
```

The jump to `cleanup5` replaces the current binding with `%23`. The saved result components arrive in `%30` through `%33` at cleanup entry. Those definitions dominate the resumption block, meaning that control must pass through their definition before reaching any of their uses there. A second set of parameters, `%36` through `%41`, receives the outcome of cleanup. In Mid, `select yes, no, test` chooses the first operand when the test is nonzero. The four selects therefore take the new completion only when cleanup initiated a transfer. The last two operands of the final jump are always the new state. Selecting all six fields from the saved computation would undo legitimate writes.

Here `%36` is both the destination returned by cleanup and the Boolean test for replacing the pending completion. A nonzero destination can be forwarded without interpreting its identity in this block.

This is a specialized implementation of a specific dynamic environment using ordinary function-local values. No general symbol table, heap, arbitrary `LET` body or interprocedural stack search is hidden in the code. The parser for these trusted forms is SBCL's. The ticket compiler handles the exact fixture shapes. Its specialized cleanup lowering assumes the first cleanup effect records the active binding and the second produces a completion.

### 1.3 Demonstrate what a passing test can miss

In the first variant, both catches ultimately pass the same numbers to the caller. Change the implementation so that an inner catch consumes **any** incoming transfer, regardless of its tag. The destination becomes wrong in mode 2. Neither the final payload nor the observation changes. All 15 comparisons still pass.

The second variant wraps the entire inner catch in the following form. Here `inner-form` denotes the source subtree before expansion of the test fixture.

```lisp
(multiple-value-prog1
    inner-form
  (setq *observed* (- 0 *observed*)))
```

[MULTIPLE-VALUE-PROG1](https://www.lispworks.com/documentation/HyperSpec/Body/s_mult_1.htm) retains every value of its first form and evaluates the trailing forms on ordinary completion. A transfer directed to the outer catch skips that negation. For base 3, correct mode 2 leaves the observation at 13. The faulty catch converts the pending transfer into a normal return, and the observation becomes −13. The sign exposes the path without changing the result sequence.

| Deliberate change in Mid lowering | Plain mismatches out of 15 | With observer out of 15 |
|---|---:|---:|
| Drop the second result | 9 | 9 |
| Resume the saved exit even when cleanup throws | 3 | 3 |
| Omit binding restoration | 15 | 15 |
| Accept a transfer at any catch | 0 | 3 |

The [comparison script](../scripts/03-compare.mjs) tests these deliberately faulty variants in the Mid interpreter. For the correct variants it first requests `tk.std.verifySSA` and `verifyMid`. It then compares the outputs of the Mid interpreter, generated WebAssembly and a compiled x86-64 shared object invoked through the [native spec host](../../../../../../packages/run/src/native/host.c). The two variants each run five branch modes with bases 0, 3 and 41. The correct implementations agree with the SBCL oracle on 30 distinct cases in each toolkit checks mode. These are repeated executions of the same 30 semantic cases.

| Program | Mid blocks | Mid values | Wasm module bytes | x86-64 assembly lines |
|---|---:|---:|---:|---:|
| Plain | 16 | 100 | 275 | 197 |
| With observer | 17 | 109 | 287 | 202 |

The additional observation cost one block and nine Mid values in this particular lowering. The assembly count measures textual lines, including directives. It cannot establish native code size or execution speed. The [full gate transcript](../sources/observer.txt) and [per-job output](../sources/observer-output.txt) record both modes. The experiment establishes that CTK can express this control shape and preserve its results through two backends. It also identifies an essential validation rule for the port. Put an independent observation between any two destinations whose returned values can coincide.

## 2. What to build

The recommended project is a new private TypeScript workspace, `apps/cl`, using the same CTK packages as the existing language applications. A Common Lisp implementation has three tasks. It must construct a graph of Lisp objects from a character stream, determine which bindings each form uses and how to expand it, and execute the resulting operations in an environment with defined lifetimes. A generated executable also needs a runtime that preserves these properties when linked and loaded. The ticket prototype implements only the transfer experiment above.

### 2.1 Select a supported domain

The first implementable profile is a single-threaded, closed program in one compilation unit. Start with a standard uppercase readtable subset, ordinary ASCII names, keyword symbols, package-qualified names for predefined packages, interned symbols, fresh uninterned symbols, lists, quotation, string literals and decimal integers. Predefine `COMMON-LISP`, `COMMON-LISP-USER` and `KEYWORD` with only the agreed symbols. The runtime has `NIL`, `T`, signed integers, strings, conses, symbols and functions. Use integer inputs and intermediate results inside the documented immediate range for the first native slice. The later numeric milestone removes that bound.

Accept fixed-arity `DEFUN` and lambda forms, lexical and special `LET` and `LET*`, `SETQ`, `IF`, `PROGN`, `FUNCTION`, `FUNCALL`, `FLET`, `LABELS`, integer addition, subtraction and comparison, `CONS`, `LIST`, `CAR`, `CDR`, `RPLACA`, `RPLACD`, `INTERN`, `MAKE-SYMBOL`, `EQ` and `EQL`. Support `DEFPARAMETER` for the special bindings. Recognize `#'` as function quotation. Use the two-argument operations `+`, `-` and `=` and the one-place increment `INCF` on lexical variables in this profile. Include `VALUES`, `MULTIPLE-VALUE-BIND`, `MULTIPLE-VALUE-PROG1`, `MULTIPLE-VALUE-CALL`, `BLOCK`, `RETURN-FROM`, `CATCH`, `THROW` and `UNWIND-PROTECT`. Support a finite implementation limit for values large enough to meet the language minimum. Use built-in expansions for this fixed list of derived forms. The first implementation must retain the distinction between a macro and a special operator because a later stage will make macro expansion programmable.

That profile fits ordinary control tests and local closures. It excludes user macros until an evaluation environment exists, general package mutation until the incremental reader exists, and general numeric dispatch until exact arithmetic exists. Section 10 describes how to add those facilities. No ANSI conformance claim is implied by implementing the profile. The source language specified by the [Common Lisp HyperSpec](https://www.lispworks.com/documentation/HyperSpec/Front/index.htm) is the long-term reference. Each releasable subset should carry its own list of supported constructs and tests.

### 2.2 Compare routes to the first program

| Route | What it gives directly | Cost or constraint | Decision |
|---|---|---|---|
| Lower a trusted form directly to Mid | The smallest check of result and control semantics | The meaning of a form becomes intertwined with the target representation | Use for this ticket experiment |
| Build a CTK language IR with executable operations | A language-level oracle independent of tags, machine calling convention and allocation | Requires explicit definition of contexts and effects | Use for the port |
| Host the expansion stage in SBCL or Cleavir | Mature Lisp semantics in the compiler process | Exchanging lexical environments, identity, compile-time effects and macros requires a defined host boundary | Keep SBCL as an oracle and evaluate a Cleavir bridge independently |
| Compile an existing C-based implementation with CTK's C frontend | Exercises the C toolchain and upstream runtime | Does not directly expose Lisp bindings, generic calls or value contexts as CTK operations | Treat as a separate portability study |

An existing implementation worth studying for the C route is [Embeddable Common Lisp](https://ecl.common-lisp.dev/static/files/manual/ecl-26.5.5/The-compiler.html). Compiling generated C still requires a working implementation of its runtime and host interfaces on each target. This ticket did not compile ECL.

An important precedent is [Cleavir](https://github.com/s-expressionists/Cleavir), a Common Lisp compiler framework used by [Clasp](https://clasp-developers.github.io/manual.html). Its existence makes reuse a real research question. The first investigation for a bridge should transfer an expanded lambda containing two distinct uninterned symbols and a source location. If the bridge cannot retain these identities, serializing expanded lists will lose required information. A successful bridge would be valuable to a Lisp-hosted compiler. The TypeScript route here also supports an in-process workbench, a concrete requirement for this repository's compiler experiments.

## 3. Use the toolkit at distinct levels

An intermediate representation, or IR, assigns a precise meaning to each operation and a way to connect operations. CTK lets a language implementation attach an evaluator to an operation. This makes it possible to run a program after source analysis, before choosing memory layouts. Mid is a separate, shared IR whose operations already have low-level types and whose functions declare fixed result types.

```mermaid
flowchart TD
  A["Source stream plus reader context"] --> B["Lisp objects and source occurrences"]
  B --> C["Expansion and binding resolution"]
  C --> D["Executable CL operations"]
  D --> E["Language evaluator"]
  D --> F["Closure conversion and explicit exits"]
  F --> G["Mid program and runtime definitions"]
  G --> H["Precise GC roots and optimization"]
  H --> I["WebAssembly or native target"]
  C --> J["Compile-time evaluation"]
  J --> A
```

The return edge is a real dependency. A top-level definition may change how a later form is read or expanded. A compilation process that tokenizes an entire file before processing the first definition cannot implement the general reader and file compiler.

The table below links existing code to proposed uses. The API names and files exist in the inspected checkout. The `apps/cl` consumers are proposed.

| Current code | Responsibility in the new compiler |
|---|---|
| [Toolkit IR and edge grammar](../../../../../../packages/toolkit/docs/guide.md#3-fragments) | Define executable language operations and control joins with `tk.ir` and `tk.frag.edges` |
| [Elixir IR](../../../../../../apps/elixir/src/ir.ts) and [compiler](../../../../../../apps/elixir/src/compiler.ts) | Follow the organization of a language-specific evaluator with a normalized source input and inspection support |
| [Sealed SSA construction](../../../../../../packages/toolkit/src/std/ssa.ts) | Use `tk.std.ssaBuilder` for mutable variables whose locations never escape |
| [Liveness](../../../../../../packages/toolkit/src/std/liveness.ts) | Identify values spanning selected calls and the variables a closure or cleanup may need |
| [Mid program builder](../../../../../../packages/mid/src/program.ts) and [control](../../../../../../packages/mid/src/control.ts) | Declare function signatures, populate the function table, build typed joins and finalize one coherent program |
| [Mid GC roots](../../../../../../packages/mid/src/opt/gcroots.ts) | Save and reload marked values across collecting calls with a language-owned collector |
| [Mid optimization](../../../../../../packages/mid/src/opt/pipeline.ts) | Invoke `optimizeMid` on a correctly rooted lowering |
| [Wasm backend](../../../../../../packages/backend/src/wasm/pipeline.ts), [native runner](../../../../../../packages/run/src/run/native.ts) | Build artifacts from the same Mid program and compare observable outcomes |
| [Workbench trace contracts](../../../../../../packages/workbench/src/adapter.ts) | Report language and Mid stages, source occurrences, pass changes and diagnostics |

The Elixir implementation illustrates a useful limit of direct reuse. Its list representation is a sequence ending in its empty-list marker. A Common Lisp cons can have any object in its second field, can be mutated and can be part of a cycle. A structural comparison that recursively follows both fields is not an implementation of Common Lisp object identity. Reuse the construction and analysis code while supplying the object semantics locally.

The initial CL IR needs a small set of operations whose effects are unambiguous. The following is a design sketch. It illustrates the proposed boundary with host objects and is separate from the tested Mid prototype.

```ts
const Cl = tk.ir('cl')
  .use(tk.frag.edges)
  .op('pack', { args: '*', eval: xs => ({ items: [...xs] }) })
  .op('primary', { args: 1, eval: ([v], _, ctx) =>
    v.items.length === 0 ? ctx.nil : v.items[0] })
  .op('symbolValue', { args: 1, effect: 'call',
    eval: ([symbol], _, ctx) => ctx.dynamicValue(symbol) })
  .op('invoke', { args: '*', effect: 'call',
    eval: ([fn, ...args], _, ctx) => ctx.invoke(fn, args) })
```

A result record in this IR is private compiler data. Source code cannot apply `EQ` to it. The evaluator can therefore create or remove such records without changing object identity. In contrast, allocating a source cons, invoking a generic function, looking up an unbound symbol or entering a special binding can change observable state. Give these operations effects until a proven transformation makes an effect unnecessary. Declare a distinct predicate for Lisp truth. Only the symbol `NIL` is false. JavaScript truthiness would incorrectly reject integer zero and the empty string.

The evaluator's first client should compare the fixture before and after a pass that reduces fixed-arity result operations. Eliminating a `primary(pack(x,y))` can replace the result with `x` only after preserving evaluation of `y` and its effects. The corresponding negative test places a special-variable write in `y`. This is an instance where the semantics of a consumer can simplify data without permitting a change in evaluation order.

## 4. How forms acquire meaning

A symbol has a name, a package relation and an identity. An occurrence of a symbol has a position in source code and a role in a form. A binding is an association in an environment that gives an occurrence its meaning. The distinctions explain why a conventional parser that interns all identifiers in a single table of strings would discard information before analysis starts.

The [semantic exercises](../scripts/04-oracle.lisp) in this and subsequent sections run under SBCL. Their [observed results](../sources/teaching-oracle-output.txt) are requirements for future implementations. They do not extend the feature list of the Mid prototype.

### 4.1 Read objects, retain occurrences

Consider two reads of `ALPHA` and one read of `#:ALPHA` in a fresh package with the standard readtable. The first read makes a symbol accessible. The second returns the same symbol. The third creates an uninterned symbol with the same name. The exercise calls [INTERN](https://www.lispworks.com/documentation/HyperSpec/Body/f_intern.htm) twice and [MAKE-SYMBOL](https://www.lispworks.com/documentation/HyperSpec/Body/f_mk_sym.htm) once and observes `(T NIL)` for the two identity tests. A printer is free to display two uninterned symbols identically, so reparsing printed text cannot preserve the graph.

Maintain a package table with present symbols, external visibility, use lists and shadowing information. Resolve an unqualified token among accessible symbols, including inherited external symbols. `INTERN` can return an inherited symbol without installing a new local one. `P:X` names an external symbol of `P`. `P::X` uses the package's normal intern operation. `:X` denotes a keyword, which evaluates to itself. Two package lookups can return the same imported object. Allocate an identity when the symbol is created and keep it through imports and exports. Even the pair of package name and print name is insufficient as an identity. See [package concepts](https://www.lispworks.com/documentation/HyperSpec/Body/11_aa.htm) and [FIND-SYMBOL](https://www.lispworks.com/documentation/HyperSpec/Body/f_find_s.htm).

Follow the [reader algorithm](https://www.lispworks.com/documentation/HyperSpec/Body/02_b.htm) and [token rules](https://www.lispworks.com/documentation/HyperSpec/Body/02_c.htm) incrementally. The first reader can implement the agreed token subset, lists, quotation and strings. Later add escapes, reader macros, dispatch syntax and shared or cyclic literals. Maintain two layers of information.

- An object table contains canonical symbols and actual cons, number and string objects. Quotation exposes these objects to Lisp operations.
- A source occurrence table records file ranges, child occurrences, object IDs and expansion origins. Several occurrences can refer to the same symbol, even when they resolve to different bindings.

Reading the whole file before processing its top-level forms breaks programs that use [DEFPACKAGE](https://www.lispworks.com/documentation/HyperSpec/Body/m_defpkg.htm) and [IN-PACKAGE](https://www.lispworks.com/documentation/HyperSpec/Body/m_in_pkg.htm) to change how subsequent syntax is read. Have the driver request one complete top-level form, process it and resume the reader. Predefining the initial packages is sufficient for the closed profile. The incremental protocol lets the later package implementation use the same driver.

### 4.2 Separate variables, functions and control names

```lisp
(let ((f 41))
  (flet ((f (x) (+ x 1)))
    (list f (f f))))
```

SBCL returns `(41 42)`. Every occurrence of `F` names the same symbol. In the last form the first argument to `LIST` uses a variable binding. In the second argument the operator uses a function binding and its operand uses the variable binding. The [rules for compound forms](https://www.lispworks.com/documentation/HyperSpec/Body/03_abab.htm) distinguish operator positions at evaluation time. The compiler can resolve them earlier when its expansion environment is complete.

```text
bind value    V₁ for F = integer 41
bind function F₂ for F = lambda (V₃) add(V₃, 1)
v = read V₁
r = invoke F₂ with [read V₁]
invoke global function LIST with [v, primary(r)]
```

Represent value bindings, local functions and macros, block names, and `TAGBODY` tags in separate environment maps. A binding record includes its owner function and whether it is assigned or captured. A `LET` initializer resolves outside the new variable bindings. All initializers run left to right before the new bindings are established. `LET*` establishes each binding before the next initializer. Likewise the function names introduced by `FLET` are visible in its body, while `LABELS` makes them available inside its function definitions as well. These differences determine where to extend the maps. See [LET and LET*](https://www.lispworks.com/documentation/HyperSpec/Body/s_let_l.htm) and [FLET and LABELS](https://www.lispworks.com/documentation/HyperSpec/Body/s_flet_.htm).

[FUNCTION](https://www.lispworks.com/documentation/HyperSpec/Body/s_fn.htm), often written `#'`, resolves a named function in the lexical environment. A symbol passed to [FUNCALL](https://www.lispworks.com/documentation/HyperSpec/Body/f_funcal.htm) designates a global function. Retain that distinction through closure conversion. For a mutable global definition, hold a function cell with a version. The closed profile can emit a direct call for a fixed definition. When redefinition is admitted, load the cell or guard an optimized call against the recorded definition version. A reference to an already obtained function object still denotes that object.

### 4.3 Decide which bindings need storage

The [closure exercise](../scripts/04-oracle.lisp) creates two closures over the same `x`, increments through one, and reads through the other. It reports `(0 1 1)`. Copying the initial value into two closure records would yield `(0 1 0)`. The relevant unit of storage is a *binding instance*. Calling the outer function again creates a new instance. See [lexical closures](https://www.lispworks.com/documentation/HyperSpec/Body/03_ad.htm) and [extent](https://www.lispworks.com/documentation/HyperSpec/Body/03_af.htm).

| Binding | Lowering |
|---|---|
| Unassigned lexical | SSA value, copied into an environment if captured |
| Assigned lexical private to a function | SSA definitions with block parameters at joins |
| Assigned lexical shared with a closure | One heap cell per binding instance, referenced by every relevant closure |
| Mutually recursive local functions | Allocate their shared environment, then install closures that reference it |
| Special variable | Resolve the symbol's current dynamic value on each access |

In the last row, a [SPECIAL declaration](https://www.lispworks.com/documentation/HyperSpec/Body/d_specia.htm) or proclamation such as the one effected by [DEFPARAMETER](https://www.lispworks.com/documentation/HyperSpec/Body/m_defpar.htm) changes how references are interpreted. A closure reading a special must see the caller's current dynamic binding. Saving the value at closure construction gives the wrong result. Begin with a per-execution-context map from symbols to current value cells. A binding action saves the old entry on a dynamic stack and installs a new one. A matching restore action runs on every exit. A scan of the stack on every read would also work, but the map makes common reads direct and leaves restoration explicit for the transfer algorithm.


## 5. A calling convention for results and exits

### 5.1 Begin with the consumer

A call can produce zero, one or several Lisp objects. A *value context* is the rule its consumer uses to select from them. No Lisp object stands for the absence of a value in every context. In particular, `(values)` and `(values nil)` differ when the count matters. The rules for [return values](https://www.lispworks.com/documentation/HyperSpec/Body/03_ag.htm) and [VALUES](https://www.lispworks.com/documentation/HyperSpec/Body/f_values.htm) lead to a practical classification.

| Source context | Treatment of normal completion |
|---|---|
| Function argument, variable initializer, `IF` test | Take the first value, or `NIL` if the count is zero |
| Nonfinal `PROGN` form | Discard every value, preserve effects |
| Last body form, selected `IF` branch | Forward the enclosing context |
| [MULTIPLE-VALUE-BIND](https://www.lispworks.com/documentation/HyperSpec/Body/m_multip.htm) | Take one value per binding, padding with `NIL` and ignoring surplus |
| [MULTIPLE-VALUE-CALL](https://www.lispworks.com/documentation/HyperSpec/Body/s_multip.htm) | Evaluate the function form first, concatenate all results of argument forms in order |
| [MULTIPLE-VALUE-PROG1](https://www.lispworks.com/documentation/HyperSpec/Body/s_mult_1.htm) | Preserve the first form's entire result while running remaining forms for effect |

For example, `(list (values) (values 7 8))` returns `(NIL 7)`. In `(multiple-value-call #'list (values 1 2) (values) (values 3))` the empty result contributes **no argument**, giving `(1 2 3)`. Both outcomes are in the oracle. The distinction persists across calls whose bodies are unavailable to the optimizer.

### 5.2 Make the result lifetime explicit

A general call has two obligations. It must tell its caller where to continue and give that caller access to a variable-length sequence of results. The fixture can use two fields because its programs never return more than two values. A fixed pair cannot serve as the public convention. [MULTIPLE-VALUES-LIMIT](https://www.lispworks.com/documentation/HyperSpec/Body/v_multip.htm) is an exclusive bound with a minimum of 20. A general implementation also needs dynamic argument counts when the number of values contributed to `MULTIPLE-VALUE-CALL` is unknown. Use the following single convention at general Lisp call boundaries.

```text
entry(context: ptr, closure: i64, argv: ptr, argc: i32, out: ptr) -> i32
    argv    scanned range of Lisp words in caller storage
    out     handle to a scanned result area with a count and Lisp words
    return  0 for normal completion, otherwise an active destination token
```

Use nonmoving, linked argument and result areas owned by the execution context. The scanner updates Lisp references inside them. The caller registers an output descriptor before invoking the callee. The callee fills the result area and publishes the count for the initialized entries. A growing area must preserve already stored words across any allocating operation. `MULTIPLE-VALUE-CALL` evaluates successive arguments into temporary areas and appends each segment to the argument area before reusing the temporary. A nonzero destination bypasses ordinary value selection.

A single global result register plus count would simplify one call. It loses the protected result when cleanup calls another Lisp function. Keep a separate result area for the pending completion and a scratch area for cleanup. A normal cleanup discards the scratch result. An escaping cleanup selects its own destination and result. This is a lifetime constraint even when the optimizer can keep every field in registers. [SBCL's treatment of unknown values](https://sbcl.org/sbcl-internals/Unknown_002dValues-Returns.html) gives a production example of why caller knowledge matters. Its machine conventions need not be implemented in Mid.

Use the general convention until whole-program analysis proves a result count, callee identity and transfer behavior. A known nonescaping single-value call can eventually return an ordinary scalar. Only add this specialization after measuring how much materialization survives optimization.

### 5.3 Separate selecting a target from reaching it

[CATCH](https://www.lispworks.com/documentation/HyperSpec/Body/s_catch.htm) establishes a dynamic destination. [THROW](https://www.lispworks.com/documentation/HyperSpec/Body/s_throw.htm) uses the innermost matching active tag according to `EQ`. In contrast, [RETURN-FROM](https://www.lispworks.com/documentation/HyperSpec/Body/s_ret_fr.htm) names a lexical [BLOCK](https://www.lispworks.com/documentation/HyperSpec/Body/s_block.htm), and [GO](https://www.lispworks.com/documentation/HyperSpec/Body/s_go.htm) names a lexical [TAGBODY](https://www.lispworks.com/documentation/HyperSpec/Body/s_tagbod.htm) destination. A recursive call can establish a fresh activation of the same source block. A closure referring to the outer block needs the token of that particular activation. Static block IDs and dynamic tag objects are both insufficient as destination tokens.

Give each active exit an identity in the execution context. A catch additionally stores a searchable tag. Resolve a transfer to an identity before walking the stack. A nonescaping lexical target can use a local branch once all intervening actions have been accounted for. A potentially escaping transfer needs the destination return channel at each call boundary it crosses.

[Transfer of control to an exit point](https://www.lispworks.com/documentation/HyperSpec/Body/05_b.htm) separates two events that a naive stack walk can conflate. Intervening exit points become abandoned at initiation. Cleanup actions and restoration of dynamic bindings then occur interleaved in reverse establishment order. Keep the validity of the destination separate from the physical presence of a stack record. The target itself completes its exit when the transfer arrives.

```text
call site, in the owner of a protected region
    token = call protected(ctx, ..., saved)
    leave this protection record
    next  = call cleanup(ctx, ..., scratch)
    if next != 0: propagate(next, scratch)
    else:         continue_or_propagate(token, saved)
```

The pseudocode shows one protected region. The actual CFG puts a corresponding action on normal and transferring paths through each region. A departing special binding restores the previous cell. A frame owning the destination consumes its token and delivers the saved values or resumes at the selected tag. A cleanup may perform another transfer that is handled entirely *inside* cleanup. The original pending result survives that case. Only an exit escaping cleanup replaces it. The negative tests in Section 1.3 exercise three of these decisions with static tags. Recursion, lexical exits captured in closures and exits contained inside cleanup need separate fixtures.

A host exception is convenient in a JavaScript evaluator, but it would leave Wasm and native callers needing a second convention. Explicit completion edges work with ordinary Mid branches. They also expose cleanup paths to inspection and liveness analysis.

## 6. Conditions, handlers and restarts

A condition is an object describing a situation. Signaling searches dynamically established handlers. A restart is an available course of action established by the program. The handler can inspect the signaling context before deciding whether to invoke a restart. An implementation that unwinds on the initial signal cannot implement this ordering.

Read the `short-input` example in [the oracle](../scripts/04-oracle.lisp) from the inside out. At the signal point the active stack, from oldest to newest, is a handler group, a special binding of `*WIDTH*` to 10, a restart named `SUPPLY`, a protection record, and an inner binding to 20.

1. [SIGNAL](https://www.lispworks.com/documentation/HyperSpec/Body/f_signal.htm) finds the applicable [HANDLER-BIND](https://www.lispworks.com/documentation/HyperSpec/Body/m_handle.htm) handler. It runs in the signaling context and records 20. Temporarily exclude its handler group and more recent groups from consideration during handler execution. A handler that returns normally declines the condition, allowing the search to continue.
2. The handler calls [INVOKE-RESTART](https://www.lispworks.com/documentation/HyperSpec/Body/f_invo_1.htm) with `SUPPLY` and the argument 42. Here [RESTART-CASE](https://www.lispworks.com/documentation/HyperSpec/Body/m_rst_ca.htm) implements that choice by transferring to its clause. The transfer restores the inner binding, then runs cleanup. Cleanup records 10.
3. The clause receives 42, records 10 and returns 42. The test reverses the log accumulated with `PUSH`. SBCL prints `(42 ((:HANDLER 20) (:CLEANUP 10) (:RESTART 10)))`.

Compile [HANDLER-CASE](https://www.lispworks.com/documentation/HyperSpec/Body/m_hand_1.htm) with a transferring handler and a clause outside the protected computation. A [RESTART-BIND](https://www.lispworks.com/documentation/HyperSpec/Body/m_rst_bi.htm) restart can instead call an ordinary function and return normally. Keep handler search, restart lookup and control transfer as separate runtime operations. Restart records eventually need applicability tests and condition associations. Deferring the interactive debugger is possible because this example exercises programmatic recovery completely.


## 7. Compiling programs that execute while being compiled

### 7.1 Expansion needs an environment

A macro receives a source form and an expansion environment. Its result is another form. It can inspect the lexical environment, construct symbols and invoke functions available to the compiler. [MACROEXPAND](https://www.lispworks.com/documentation/HyperSpec/Body/f_mexp_.htm) repeatedly expands an outer macro form. A compiler must still visit the resulting structure according to the binding rules of each operator. Recursing through every list in the input would expand quoted data and resolve bodies before installing their local bindings.

Begin by implementing a small evaluator for resolved CL IR. Use it for compile-time function bodies as soon as user-defined macros are introduced. Compile each [DEFMACRO](https://www.lispworks.com/documentation/HyperSpec/Body/m_defmac.htm) definition into an expander that receives the whole form and an environment handle. That requires macro lambda lists, including destructuring, `&WHOLE` and `&ENVIRONMENT`, in addition to the [ordinary lambda list](https://www.lispworks.com/documentation/HyperSpec/Body/03_da.htm) used at runtime. Give `MACROLET` and [SYMBOL-MACROLET](https://www.lispworks.com/documentation/HyperSpec/Body/s_symbol.htm) lexical entries in the same resolver that processes ordinary bindings. Preserve the expansion origin when emitting occurrences for generated code.

A concrete test is a generalized place. In the oracle `vec` is initially `#(3 7)` in content and `i` is zero.

```lisp
(incf (aref vec (prog1 i (incf i))))
```

The result of inspecting `i` and both vector elements is `(1 4 7)`. Duplicating the indexing form in a read and a write increments `i` twice and updates the wrong element. [GET-SETF-EXPANSION](https://www.lispworks.com/documentation/HyperSpec/Body/f_get_se.htm) returns five values describing temporary variables, their initializing forms, store variables, the storing form and the access form. A schematic expansion for this particular place illustrates how a consumer uses them.

```lisp
(let* ((#:array vec)
       (#:index (prog1 i (incf i)))
       (#:new (+ (aref #:array #:index) 1)))
  (setf (aref #:array #:index) #:new))
```

Here repeated occurrences of a printed temporary denote the **same generated object**. This is schematic printing, not readable source. A program that read each `#:index` as a distinct token would get distinct identities. In a real expansion use [GENSYM](https://www.lispworks.com/documentation/HyperSpec/Body/f_gensym.htm) once per temporary and reuse the object. Bind all store variables when a place accepts multiple values. This is one reason that the evaluator and the expander need working multiple values early.

### 7.2 File compilation has two processing modes

The [top-level processing rules](https://www.lispworks.com/documentation/HyperSpec/Body/03_bca.htm) prescribe an order. A top-level `PROGN` passes its processing mode to each body form. `LOCALLY`, `MACROLET` and `SYMBOL-MACROLET` additionally extend the environment. Macro expansion can itself reveal another top-level defining form. Process such results before requesting the next form from the reader.

For [EVAL-WHEN](https://www.lispworks.com/documentation/HyperSpec/Body/s_eval_w.htm), let `C`, `L` and `E` denote presence of `:COMPILE-TOPLEVEL`, `:LOAD-TOPLEVEL` and `:EXECUTE`. The initial file compiler mode is ordinary processing. In *compile-time-too* mode the file compiler also evaluates relevant forms while processing them. The following decision procedure expresses the table in section 3.2.3.1 of the HyperSpec.

```text
alsoNow = C or (E and incomingMode == compileTimeToo)
if L:
    process body as top-level forms, using compileTimeToo if alsoNow else ordinary
else if alsoNow:
    evaluate body now in the compiler's evaluation environment
else:
    discard body
```

Outside top-level processing, `:EXECUTE` determines whether the body executes. Distinguish processing a body from immediately evaluating it. Processing can recognize nested defining forms and emit actions for the loader. Evaluation alone cannot do that.

```lisp
(eval-when (:compile-toplevel :load-toplevel :execute)
  (defun make-offset-form (x) (list '+ x 3)))
(defmacro offset (x) (make-offset-form x))
(defun offset-result (n) (offset n))
```

During file compilation the helper must be callable when the macro runs. The expander must be installed before processing the last definition. The generated body can contain a direct addition. A later load establishes the definitions in the load environment. Test this example by compiling in a new process and loading in another new process. Loading in the compiler process could hide a missing load action.

An incremental workbench must record the input readtable, package state, lexical environment and changes to compile-time definitions. Arbitrary macro functions can perform external effects. Restrict reusable expansions to recorded, replayable dependencies. Reprocess effectful forms from a known environment or explicitly mark the result as a past observation. The source text alone cannot validate a cache entry. The profile assumes trusted Lisp input. Disabling [read-time evaluation](https://www.lispworks.com/documentation/HyperSpec/Body/v_rd_eva.htm) excludes [`#.`](https://www.lispworks.com/documentation/HyperSpec/Body/02_dhf.htm) but does not isolate arbitrary macro execution.

### 7.3 What survives compilation

A first compiled module needs a literal graph, function table and ordered initialization actions. Give each serialized object an index. Allocate nodes, then patch edges so that sharing and cycles survive. Intern package symbols in the receiving environment, recreate uninterned symbols once per recorded identity and resolve code references by module-local indices. The loader can then run definition actions and [LOAD-TIME-VALUE](https://www.lispworks.com/documentation/HyperSpec/Body/s_ld_tim.htm) computations at their specified phase. The language specifies [similarity of literal objects](https://www.lispworks.com/documentation/HyperSpec/Body/03_bdbb.htm), which is more nuanced than copying host addresses or merging everything structurally equal. Extend the loader with [MAKE-LOAD-FORM](https://www.lispworks.com/documentation/HyperSpec/Body/f_mk_ld_.htm) creation and initialization when user-defined literal objects enter the supported domain.

A resumable process image is a separate deliverable. It must preserve live bindings, global function and class definitions, heap topology and module versions, and reestablish external resources under an explicit policy. A compiled module is enough for reproducible compile/load tests. Similarly, [EVAL](https://www.lispworks.com/documentation/HyperSpec/Body/f_eval.htm) can reuse the evaluator with a null lexical environment and the current dynamic context. It cannot inherit arbitrary lexical variables from the call site. [COMPILE](https://www.lispworks.com/documentation/HyperSpec/Body/f_cmp.htm) and [COMPILE-FILE](https://www.lispworks.com/documentation/HyperSpec/Body/f_cmp_fi.htm) can share expansion and lowering while using different entry environments and artifact lifetimes.


## 8. The data model and the collector

### 8.1 Choose a representation that the scanner can validate

Linear memory is the contiguous, byte-addressed storage in which this runtime places its data. A direct implementation could box every value. That simplifies arithmetic dispatch and increases allocation for every intermediate integer. A practical alternative for this implementation is one Mid `i64` per Lisp value, reserving two low bits. These are proposed CL rules, separate from the untagged `i32` prototype and from the JavaScript runtime.

| Low bits | Interpretation | Collector action |
|---|---|---|
| `00` | Signed integer payload of 62 bits | Ignore |
| `01` | Tagged aligned offset into linear memory | Locate and update a heap reference |
| `10` | Character code payload | Ignore |
| `11` | Internal marker such as an unbound cell | Ignore |

Two bits distinguish exactly these four categories. The payload of a reference must fit [Mid's 32-bit linear address model](../../../../../../packages/mid/src/ir.ts). An object layout aligned to the eight-byte Lisp word leaves the tag bits available. Zero denotes integer zero, so a zeroed root slot is safe to scan. The false value is the canonical symbol `NIL`, which also denotes the empty list. Preserve it and `T` as distinguished global references. The empty list needs the special behavior of `CAR` and `CDR` on `NIL` even though its identity is a symbol's.

Choose a header containing layout identity and object extent. A cons has two scanned fields. A closure has an unscanned function-table index and a scanned environment. An environment contains scanned captures. A string contains length and raw character data. A symbol refers to name, package, global value and function state and property list. A dynamic binding saves references to the old state. Precise layout descriptors determine which fields the collector visits. This also supports cyclic cons graphs without treating a dotted tail as a special vector terminator.

### 8.2 Arithmetic needs both representation checks and language checks

Two tag bits leave the signed immediate range `−2^61 … 2^61−1`. The sum of two decoded immediates fits a signed 64-bit temporary. Compare that sum against the payload bounds before shifting it back. A product of two such numbers may exceed even the temporary width, requiring checked multiplication or a wider intermediate before taking the fast path. The first profile bounds all intermediate integers. The full implementation must promote out-of-range integers from [FIXNUM](https://www.lispworks.com/documentation/HyperSpec/Body/t_fixnum.htm) to [BIGNUM](https://www.lispworks.com/documentation/HyperSpec/Body/t_bignum.htm) and normalize back when possible.

The arithmetic exercise combines [division](https://www.lispworks.com/documentation/HyperSpec/Body/f_sl.htm), [FLOOR](https://www.lispworks.com/documentation/HyperSpec/Body/f_floorc.htm) and addition with `MULTIPLE-VALUE-CALL`. Its result is `(1/3 -3 2 3)`. Exact division requires a reduced [ratio](https://www.lispworks.com/documentation/HyperSpec/Body/t_ratio.htm) when the result is nonintegral. For `FLOOR`, `−7 = (−3) × 3 + 2`. A truncating machine quotient of −2 is wrong and the remainder is a second result. Test adjacent fixnum boundaries, numerators with common factors and negative operands before broadening to floating point and complex arithmetic. Implement [EQ](https://www.lispworks.com/documentation/HyperSpec/Body/f_eq.htm), [EQL](https://www.lispworks.com/documentation/HyperSpec/Body/f_eql.htm) and [EQUAL](https://www.lispworks.com/documentation/HyperSpec/Body/f_equal.htm) as distinct operations. In particular, numeric equality with type sensitivity for `EQL` cannot be reduced to pointer equality on separately allocated large integers.

### 8.3 Trace a value through a collecting call

Consider a protected function returning a cons while cleanup allocates a second cons. The first cons may be reachable only through a pending result. A precise copying collector moves reachable objects and updates every reference to the new addresses. Reading a stale field address after cleanup can therefore fail even when the object itself survived.

1. Mark generated Mid definitions that hold Lisp words using `GC_ROOT`. Mark the tagged owner of a field, and recompute an interior address from the reloaded owner after a collecting call.
2. Configure the language runtime's root stack with pointer, limit and overflow globals or hooks as required by Mid. Preserve the collector entry with `keepCollectorsCalled` and run `keepGcRoots` in precise mode immediately after lowering, before `optimizeMid`. See the [current JavaScript client](../../../../../../apps/js/src/rtq/gc.ts) and [precise root pass](../../../../../../packages/mid/src/opt/gcroots.ts).
3. The Mid pass saves marked live values into root words and repairs uses to read relocated values after the call. Its dataflow covers block parameters and selections. It cannot infer the contents of arbitrary CL runtime structures.
4. The CL scanner must also visit global cells, package tables, literals, live environments, active special bindings, handlers, restarts, argument areas and every pending result area. Keep raw code indices, counts and destination tokens outside scanned fields. If `NIL` can move, obtain its current reference through a rooted global.

Read the [precise-root tests](../../../../../../packages/mid/test/gcroots-precise.test.ts) before implementing the first stress fixture. Arrange for collection inside cleanup, verify that two references to a returned cons still satisfy `EQ`, mutate through one reference and read through the other. Repeat with a replacement transfer, an older dynamic binding and a captured cell. These tests distinguish a missing root from an ordinary value-selection error.

The simplest first allocator can use a bounded region with no collection during one fixture. Use it only to establish the call protocol. A moving collector is appropriate for the next milestone because it exercises CTK's existing root machinery and reveals stale references. CL must supply its own tracing and object layout rules. The JS collector is useful implementation evidence, but its object formats would silently bind CL to JavaScript semantics.

## 9. Generic functions and class changes

The Common Lisp Object System (CLOS) gives ordinary function calls a richer dispatch mechanism. A global function cell can hold a generic function object whose entry uses the same argument and result areas as any other closure. Its discriminating function computes applicable methods, orders them, combines them and invokes the resulting effective method. Keep that operation in the language runtime until a guarded specialization is justified.

```lisp
(defgeneric identify (x))
(defmethod identify ((x integer)) :integer)
(defmethod identify ((x (eql 7))) :seven)
(mapcar #'identify '(8 7 8))
```

SBCL reports `(:INTEGER :SEVEN :INTEGER)`. A cache keyed solely by the argument class cannot distinguish 7 from 8 on this implementation. Begin with uncached [method selection](https://www.lispworks.com/documentation/HyperSpec/Body/07_ff.htm). When profiling warrants a cache, record class identities, relevant `EQL` tests and a version of the generic function's method set and participating class definitions. The exercise is a regression test for a cached implementation because the first argument populates an overly broad cache entry.

For multiple arguments, order [applicable methods](https://www.lispworks.com/documentation/HyperSpec/Body/07_ffaa.htm) by the generic function's argument precedence order and the actual argument classes' [class precedence lists](https://www.lispworks.com/documentation/HyperSpec/Body/04_ce.htm). Under [standard method combination](https://www.lispworks.com/documentation/HyperSpec/Body/07_ffb.htm) the most specific around method runs first. Its next-method call can reach further around methods and eventually the main effective method. Before methods run most specific first, the most specific primary can invoke less specific primaries, and after methods run least specific first on normal completion. Preserve all primary results while running after methods. An after method is not an unconditional unwinding action.

Implement [CALL-NEXT-METHOD](https://www.lispworks.com/documentation/HyperSpec/Body/f_call_n.htm) with lexical access to the method chain and original arguments. Explicit replacement arguments must preserve the ordered set of applicable methods. Store effective slot layouts on class descriptors, support [initialization](https://www.lispworks.com/documentation/HyperSpec/Body/07_a.htm) and [slot access](https://www.lispworks.com/documentation/HyperSpec/Body/07_e.htm), then address [class redefinition](https://www.lispworks.com/documentation/HyperSpec/Body/04_cf.htm) with layout versions, obsolete-instance migration and invalidation of derived dispatch entries. The simplest viable sequence is fixed layouts, uncached selection, standard combination, then mutable definitions. A metaobject protocol extension is independent of the ANSI target.


## 10. Implementation sequence and tests

### 10.1 Work in executable increments

Section 1 used untagged numbers and no actual Lisp-to-Lisp calls. The largest untested decision is whether the proposed result areas, dynamic stack and collector compose across *real* call boundaries. The single-function demonstration establishes only the intraprocedural part. Resolve that question before investing in a general reader or a large library.

| Deliverable | New work | Evidence required to proceed |
|---|---|---|
| A. Cross-function completion | Declare the general signature in Mid. Split the fixture into a caller, protected callee and cleanup callee. Add argument and result descriptors and a binding stack. Use a bounded region for storage. | Compare zero, one and many results with SBCL. Add nested catches with the same tag, a throw replaced during cleanup, and a cleanup containing a locally caught throw. Preserve the observer. |
| B. Source to executable CL IR | Create the private workspace, reader and package subset, resolver, closure conversion and executable IR. Implement the forms of Section 2.1. Have the language evaluator consume the actual source. | Match the identity, namespace, shared-cell and value-context cases in the oracle. Exercise recursive `LABELS` and a closure invoking a live lexical exit. |
| C. Lower the profile and collect | Generate the same Mid convention from resolved code. Add tagged-word allocation, descriptor scanning, precise roots and collection during cleanup. | Verify SSA and Mid, compare with SBCL on Wasm and native, and force collection at each allocating operation. Check identity and mutation after relocation. |
| D. Make expansion programmable | Add lambda lists, declarations, incremental package changes, macro and place expansion, file modes and a compiled-module loader. | Compile in one process, load in another. Check the index effect in Section 7.1 and helper visibility in Section 7.2. |
| E. Expand runtime semantics | Add exact arithmetic, arrays, class descriptors, generic functions and condition classes. Implement handler and restart search using the existing transfer path. | Match the arithmetic, recovery and dispatch exercises. Redefine a method and a slot layout, then repeat calls with old and new instances. |
| F. Audit breadth and portability | Catalogue remaining standard operators and libraries, build a differential corpus and track unsupported features explicitly. Document implementation-dependent choices. | Measure results by language chapter and target. Investigate disagreements against the standard before classifying them as compiler errors. |

Use one executable route as each stage becomes available. Replace the specialized test lowering with the real lowerer in the application tests. Keep the ticket's script as evidence of the original experiment. For differential testing, compare result count, object relationships and ordered effects. Avoid printed gensym numbers, disassembly text or storage addresses as assertions. SBCL is an independent implementation and a useful oracle within the supported domain. It cannot resolve every permitted implementation choice.

### 10.2 Reuse only the shared mechanisms

The [Scheme study](../../CTK-SCHEME-001--research-a-scheme-frontend-for-compiler-toolkit/design-doc/01-compiling-scheme-with-the-compiler-toolkit.md) provides a second consumer for closure analysis, fixed and variable result dataflow, and precise-root tests. A concrete candidate for extraction is a helper that registers a temporary range of tagged words across a collecting call. Test it with a Scheme argument vector and a CL pending result before moving it out of an application. Existing CTK control edges, SSA, liveness, root placement, legalization and backends already serve both without an additional abstraction.

Keep symbol rules, truth predicates, macro expansion and control semantics local. CL unifies false and the empty list in `NIL`. Scheme separates them. Scheme's proper tail recursion does not follow from ordinary self-recursion elimination in [Mid](../../../../../../packages/mid/src/opt/tre.ts). A CL call in a final syntactic position can still have a pending cleanup or an active catch to preserve. Discarding a dynamic record to enable a tail call changes the program.

For runtime construction, consult [CTK-RTQ-001](../../CTK-RTQ-001--runtime-language-separation/design-doc/01-testing-rtq-with-two-object-models.md), which asks whether the helper language used by JavaScript can separate checking from object-model policy. Start the CL experiment in direct Mid. Adopt a shared helper language if it can describe CL layouts, allocation effects and root markings independently of JS classes. The earlier [CTK-JS-005 collector design](../../../08/CTK-JS-005--apps-js-a-precise-garbage-collector-for-compiled-javascript/design-doc/01-a-precise-copying-collector-for-compiled-javascript.md) explains why the precise mode runs before optimization. Both references are relevant even if the final CL object representation differs.

### 10.3 Expose the transformations in the workbench

Use [StageGraph](../../../../../../packages/toolkit/src/stages.ts) to separate reader output, expanded forms, resolved bindings, CL IR, closure conversion, Mid, root placement, optimization and target output. Give each processing step its own input and output environment versions so the top-level loop in Section 3 becomes a sequence of dependencies across forms. A change in backend configuration can reuse the expanded and lowered program. A change to a package definition can invalidate subsequent reading itself. The dependency graph must include those environments. Intermediate snapshots should retain the source occurrence IDs and generated-form origins before mutation.

Feed [`CompileTrace` and `IRSnapshot`](../../../../../../packages/workbench/src/adapter.ts) with one snapshot per changed function and stage. Use `IRLine.loc` for source locations and the existing identity and lineage fields for transformed values. The first demonstration should let a reader select the replacement throw and find the result count, target token and restoration of the outer binding in Mid. A second view can compare the plain and observer programs. Their different behavior under a planted fault is a precise explanation of why the additional effect matters.

### 10.4 Reproduce the evidence

Run from the repository root with the npm workspace installed, Node with TypeScript support, SBCL and the x86-64 native build tools available. The [ticket suite](../gate/72-cl.ts) selects the local architecture used in this study. The commands use the starting revision recorded in the diary and remove only the ticket's local gate link.

```sh
ticket=ttmp/2026/12/13/CTK-CL-001--port-common-lisp-to-compiler-toolkit
npm run -s gate -- link "$ticket/gate"
npm run -s gate -- test --here --base a4ece2a --suites cl/transfer --no-supersede
npm run -s gate -- unlink 72-cl.local.ts
```

Read the [initial probe](../scripts/00-probe.mjs) and [its output](../sources/probe-output.txt) first if the local toolchain differs. The [last gate run](../sources/oracle.txt) includes both transfer variants with checks off and on, followed by the SBCL-only exercises. Its single required item is the ticket suite. It makes no claim about repository-wide conformance, performance, or other targets.

### Later

- Add a full readtable and user reader extensions when package state and trusted compilation are established.
- Extend the numeric tower to floating-point and complex arithmetic with explicit precision and conversion tests.
- Implement streams, pathnames, printing, remaining sequences and library facilities as part of the coverage audit.
- Investigate process images and an interactive debugger after the loader and programmatic restarts work.
- Evaluate a Cleavir integration if maintaining a native expander dominates the project.

The decisive first engineering task is A. The experiment has demonstrated how to carry a pending transfer through branches and joins. The next test must show that a separate cleanup function can allocate, invoke another function and either resume or replace the caller's pending result. Its outcome determines the calling convention on which the rest of the port depends.
