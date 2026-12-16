---
Title: Compiling Common Lisp macros and top level forms in a live environment
Ticket: CTK-CL-012
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/machine.ts
      Note: Controlled callback and cleanup execution
    - Path: repo://apps/common-lisp/src/world/resolve.ts
      Note: Lexical positions and declaration handling
    - Path: repo://apps/common-lisp/src/world/session.ts
      Note: File and interactive processing
    - Path: repo://ttmp/2026/12/15/CTK-CL-012--common-lisp-macro-expansion-and-compilation-phases/sources/baseline.txt
      Note: First 34 missing behaviors
ExternalSources: []
Summary: Compiling Common Lisp macros and top level forms in a live environment
LastUpdated: 2026-12-15T06:32:55.056394773-05:00
WhatFor: Compiling Common Lisp macros and top level forms in a live environment
WhenToUse: Read before planning or changing this subsystem.
---

# Compiling Common Lisp macros and top level forms in a live environment

## The problem an expander solves

A macro receives the form of an expression and produces a replacement form. It can introduce a binding, control evaluation, and construct syntax with the same libraries as ordinary code. The file compiler has to execute some of that code while compiling a file. A later user of the file needs the generated functions even if the compiler process has disappeared.

```lisp
(defmacro with-counter ((name initial) &body body)
  (let ((storage (gensym "COUNT")))
    `(let ((,storage ,initial))
       (flet ((,name (&optional (step 1)) (incf ,storage step)))
         ,@body))))

(defun factory (start)
  (with-counter (advance start) #'advance))

(defparameter *counter* (factory 10))
(values (funcall *counter*) (funcall *counter* 5))
```

The final form returns 11 and 16. The expander gets the name ADVANCE and the symbol START, not the runtime argument 10. It calls GENSYM once per expansion. The generated LET binds the resulting fresh symbol to the value of START on each invocation of FACTORY. A function created by FLET captures that binding. Its lifetime and its need for a mutable location are exactly the questions answered by the previous runtime review. The new compiler must preserve those answers when the source was generated.

Reproduce the baseline before changing these paths. At `8345863`, [the Gate replay](../sources/cl012-before.txt) ran the original CTK-CL-011 selection. [The refusal list](../sources/baseline.txt) has 24 compilation refusals and ten missing operations among 800 expressions. Twelve declarations use FTYPE or DYNAMIC-EXTENT. FLET.17 and LABELS.17 name local writers as `(setf %f)`. Four UNWIND-PROTECT examples update CAR in a cleanup. The six remaining place failures involve CDR, NTH, AREF or ELT. MAPCAR, COPY-TREE, SYMBOL-FUNCTION, ASSERT and THE account for the missing operations. This sample gives regression tests for first-order behavior. None establishes that a user-defined expander actually runs, so the ticket needs new observations.

## Domain and boundaries

This work accepts trusted, synchronous programs using the persistent world of CTK-CL-007 through 011. A file is a source string with a logical filename. A compiled result is an in-memory sequence of verified Core programs and a graph of relocatable literals. It is reusable in sessions with the referenced packages available when their names must be linked. CL-017 owns serialization, versioning, external package dependencies and file-system discovery. The in-memory representation must contain sufficient information for a fresh session to run the code without re-reading or re-expanding its text.

The language work includes these linked parts.

- Ordinary and destructuring macro parameters, nested patterns, suppliedness, environment and whole-form variables, keyword and rest conventions, backquote at multiple depths and destructuring-bind.
- Global and lexical macro definitions, symbol macros, explicit expansion with an environment, compiler macros and scoped declarations. Treat declarations about types, function types, optimization policy and dynamic extent as compiler information. Preserve SPECIAL and NOTINLINE where they change binding or expansion. THE passes through all values for programs satisfying its declared type.
- Generalized places over the existing list, vector and text representations, symbol macros, local and global SETF names, long and short assignment definitions and source-defined expanders. Use the five-result expansion protocol for access and mutation. Multi-store places must preserve their packet width.
- Processing of top-level groups and EVAL-WHEN, definition visibility, immediate evaluation, compilation, and subsequent loading. Expansion can call other Lisp functions and transfer control across calls to library functions. The host supplies synchronous services. CL-013 owns recoverable conditions and interactive restarts.

A textual preprocessor is the simplest possible source transformation. It fails the first example because the identity of the fresh symbol, the position of each comma, and the lexical environment at the call cannot be reconstructed from string substitution. The representation of syntax here is the Lisp object itself plus a source occurrence. No second parser is needed.

## Existing code and the new boundaries

Read the following files in `apps/common-lisp/src/world/` in this order. A word is a tagged bigint. A handle names a heap object whose storage may move. Host variables containing handles are invisible to the Lisp collector unless the host registers roots.

| File | Entry point | Responsibility |
|---|---|---|
| `reader.ts` | `reader(world, text, file).read()` | Returns an Occurrence with value, file, offsets, children and an optional dotted tail. A reader owns the forms it has read until closed. |
| `world.ts` | `World.symbol`, `Cell`, `World.retain` | Resolves names to symbols and keeps bound cell contents live. Separate function and value namespaces matter for macro shadowing. |
| `heap.ts` and `primitives.ts` | `Heap.scope`, `list`, `unpack` | Supply temporary roots, cons construction and finite proper list traversal. Retain temporary syntax as it is built. |
| `resolve.ts` | `compiler` and its resolver | Differentiates operator positions, variables, tags, literal data and binding syntax. Determines the visibility of names inside defaults and bodies. |
| `analyze.ts` | `analyze`, `verifyCore` | Computes assigned variables and transitive captures. Verifies lexical and control references. |
| `bytecode.ts` | `compileBytecode`, `bytecodeCompiler` | Emits instructions, a literal pool and checked control joins from Core. |
| `machine.ts` | `Machine.run` and invocation | Executes compiled functions with explicit frames, pending cleanup packets, dynamic bindings and a table of programs identified by their literal vectors. |
| `session.ts` | `Session.evaluate` | Owns the evaluator and current result. Reads and executes successive forms, making one form's effects available to the next. |

```text
   read one occurrence
          |
          v
   classify the outer form <----------- replace with macro result
          |                                         ^
          |       lexical macro lookup ---> call expander on VM
          |
          +--> top-level group ---> process children in order
          |
          +--> ordinary form
                    |
          resolve within lexical environment
          expand at expression positions
                    |
              verified Core
              /            \
     bytecode and VM     save Core and literal references
        immediate                 |
                       relocate into a fresh world
                                  |
                         bytecode and optional backend
```

A generic traversal that expands every sublist would call macros in quoted data, lambda lists and function names. A standalone expansion walker can do the job only if it duplicates the resolver's understanding of all those positions. Keep recursive expansion beside lexical resolution. A top-level processor needs only the small set of forms with special file semantics. It repeatedly expands the outer form before classifying it. Pass an already examined root to resolution without running a declining compiler macro twice.

### Making generated syntax usable

Use a small `Syntax` builder over the existing primitives. It takes a World and a keep function supplied by a temporary root scope. Its `list`, `call`, `quote` and private-operator helpers construct real Lisp objects. `fresh` creates an uninterned symbol. New code can pass through a subform by its word. It must never print the subform to recover syntax. An uninterned symbol or a pair of shared conses would lose identity.

When adapting a generated word to the resolver, preserve the expansion site as a span. Retain original child spans for reused syntax where identity is unambiguous. Quoted graphs can contain cycles. Traverse a list spine only when the resolver asks for its syntax and detect cycles on a spine being interpreted as code. A trace should include the expansion kind, original source range, operator and printable before/after evidence. Invoke a subscribed observer during actual expansion. Merely describing stages, steps or documentation must remain passive. Avoid retaining raw graphs for the life of the application just to show a trace.

## Calling an expander

A macro function obeys a two-argument convention. The first argument is the complete invoking form, including the operator. The second identifies the lexical environment of the use. A macro definition has a different environment, which determines the meaning of the macro's own source. Compile the body as an ordinary function accepting these two arguments. Lower destructuring into binding code executed by that function. A host parser for the source parameter specification is appropriate. A second evaluator for initializer expressions would diverge from ordinary Lisp.

```text
compile_macro(name, parameters, body):
    form, environment := fresh symbols
    bindings := plan_destructuring(parameters, form, environment)
    emit a function (form, environment) with a named block
    execute binding code in order, then body

expand_once(word, env):
    if word is a symbol with a visible symbol macro:
        return its replacement and true
    if word is a call with a visible macro function:
        invoke that function on word and env
        return its primary value and true
    return word and false
```

For example, `(with-counter (advance (compute-start)) ...)` binds the pattern variable INITIAL to the list `(compute-start)`. Destructuring must not call COMPUTE-START. The expander inserts that list into the initializer of a generated LET. The loader defines FACTORY. A future call to FACTORY evaluates COMPUTE-START once. The expander can inspect whether ADVANCE has a macro definition in the environment supplied by its caller.

The binding plan validates the appropriate list shapes and handles inner dotted patterns. A parameter default can use earlier variables. Suppliedness depends on presence even when the value is NIL. Bind `&whole` to the object at that pattern level. Bind `&environment` in the outermost macro list and expose the caller's lexical macro information to MACROEXPAND-1, MACROEXPAND and GET-SETF-EXPANSION. The implicit block name for `(setf accessor)` is ACCESSOR. The [macro lambda list rules](https://www.lispworks.com/documentation/HyperSpec/Body/03_dd.htm) and [destructuring rules](https://www.lispworks.com/documentation/HyperSpec/Body/03_de.htm) describe related entry conventions. For a compiler macro used through FUNCALL, the whole form is still the original call, but the arguments follow both FUNCALL and its function designator.

The reader already represents backquote and comma in the CTK package. At a depth of one, a comma contributes an expression, and a splice contributes the elements of its result. At greater depth these markers are data for another expansion. Walk both the spine and the final tail. Use list construction and APPEND for splices, preserving evaluation order. The [backquote specification](https://www.lispworks.com/documentation/HyperSpec/Body/02_df.htm) permits equivalent constructions. Check observable values, sharing where required and effect order instead of expecting a particular printed expansion.

### Environments and masking

Use the same lexical nesting events that the resolver already visits. An ordinary variable binding hides an outer symbol macro. FLET bodies hide a function-position macro, but their function definitions use the surrounding function environment. LABELS also applies its names within the definitions. The definitions of a single MACROLET use the surrounding expansion environment. Environment handles passed to expanders have dynamic extent. The binding tables must keep all macro closures and expansion words reachable during that extent.

The global symbol owns separate definition cells for macro and compiler macro functions and symbol expansions. Setting a conflicting global ordinary function replaces its ordinary macro definition. A compiler macro can coexist with its ordinary function. A simple table keyed by uppercased strings conflates distinct packages and misses uninterned identities. Key by word. Canonicalize compound SETF function names using a world-owned mapping from the accessor symbol to an internal symbol. Preserve that relationship through relocation.

Use the [compiler macro rules](https://www.lispworks.com/documentation/HyperSpec/Body/m_define.htm) when a call is eligible. A compiler macro can return its input object to decline. Calls within a NOTINLINE scope and lexical function definitions must obey their local meaning. User-visible MACROEXPAND expands ordinary macros and symbol macros. It does not invoke compiler optimizations.

## Generalized assignment as a protocol

A place describes how to obtain and replace a value. A place with a side effect in its index must evaluate that expression exactly once. [GET-SETF-EXPANSION](https://www.lispworks.com/documentation/HyperSpec/Body/f_get_se.htm) returns five values, not a writer callback.

| Result | Use in `(setf (nth (incf i) xs) value)` |
|---|---|
| Temporary variables | Fresh names for index and list |
| Value forms | Evaluate `(incf i)` and XS in order |
| Store variables | A fresh name for the new value |
| Storing form | Replace the CAR of the selected tail and return the stored value |
| Access form | Read NTH using the saved index and list |

Bind the temporaries sequentially, evaluate the new value form once and use multiple-value binding for the store variables. INCF must evaluate its optional delta before accessing the old value. A regression at the previous milestone showed that reversing those two operations gives a wrong result if the delta assigns to the place. For parallel updates, retain all values until every participating computation is complete. A user-defined expander must use the same protocol as a builtin. Represent the plan once and derive assignments, read-modify-write operations, exchange and rotation from it. A symbol macro encountered as a SETQ target needs place expansion too.

## Re-entering the same machine

Ordinary calls between bytecode functions already stay in one explicit frame stack. A host procedure such as MAPCAR also needs to invoke Lisp. It must observe the current dynamic environment, and a callback can return from a block in the original caller. A second Session would install fresh procedures and lose both the active block and the definition table. Instead, record the depth at entry to a nested invocation. Stop the VM driver when it returns to that depth. If a transfer crosses the nested boundary, propagate the transfer through the host callback and resume the existing unwinder in the caller. A saved packet remains a registered root through intervening cleanup code.

```text
block done
  call MAPCAR
      host iteration
          call Lisp closure
              return-from done with a list
          abandon iteration
  deliver the list to the live block
```

The compiler uses this facility both to call an existing expander and to evaluate a generated lambda. Keep the public Session non-reentrant. Use an internal invocation primitive for controlled nested work. Test a callback that returns zero values, one that traverses a cleanup and one that transfers to a no-longer-active block.

## File phases and relocation

In an ordinary interactive evaluation, EVAL-WHEN selects EXECUTE. For file compilation maintain a Boolean mode called compile-time-too. It is false at file entry. For a top-level EVAL-WHEN let C, L and E denote COMPILE-TOPLEVEL, LOAD-TOPLEVEL and EXECUTE. The following is a compact form of [the file compiler table](https://www.lispworks.com/documentation/HyperSpec/Body/03_bca.htm).

```text
alsoNow = C or (E and compileTimeToo)
if L:
    process each child as top level, using mode alsoNow
else if alsoNow:
    evaluate the body in the compiler's environment now
else:
    skip the body
```

Process top-level PROGN, LOCALLY, MACROLET and SYMBOL-MACROLET in their established environments. Macro definitions encountered at top level must support subsequent compilation even in ordinary mode. A definition emitted for load must recreate its macro function in the destination world. Record special proclamations while compiling subsequent forms without prematurely executing the initializer of a DEFVAR or DEFPARAMETER. For ordinary top-level forms in compile-time-too mode, execute the prescribed immediate effect and also produce loadable code. Non-top-level EVAL-WHEN follows the ordinary execution rule. Use the [special operator examples](https://www.lispworks.com/documentation/HyperSpec/Body/s_eval_w.htm) as a cross-check.

An in-memory unit should own its constants independently of the compiling heap. Represent each referenced object by a slot in a literal graph. Encode symbols by package and name, uninterned symbols by slot, and compound function names by their accessor references. Preserve integer values, ratios, float formats, complex components, characters, strings, bit vectors, conses and general vectors. Reserve slots before visiting children so that circular data terminate. On loading, allocate shells for recursive data, then fill their fields. Keep the partially loaded graph rooted through every allocation and user callback. Core contains words in bindings, global targets, function names, keywords and literals. Relocate them all, preserving the distinction between numeric binding IDs and tagged bigints. Reverify Core before it enters the bytecode emitter. A source bundle would be simpler to save but would replay macro side effects and could bind new definitions. A raw heap copy would preserve stale world identities.

## Public callers and execution evidence

```ts
const compiler = new Session();
const events: string[] = [];
compiler.observe(event => events.push(event.kind));
const file = compiler.compile(source, 'counter.lisp');
const summary = file.describe();             // passive
const target = new Session().use(backend);   // optional target policy
try {
  target.load(file);
  target.evaluate('(funcall *counter*)');
} finally {
  compiler.close();
  target.close();
}
```

Use a dedicated compiling session when compile-time definitions should be isolated from the running application. A compiling session intentionally retains its compile-time effects across submissions. The loaded result is the last unit's packet borrowed until the next submission. A trace consists of host descriptions which can outlive the corresponding temporary syntax. Retain any other heap word needed across submissions with `world.retain`.

The simplest caller remains `new Session().evaluate(text)`. The compiler and target sessions may be distinct. Inspection must not run a macro twice or install a definition. A target recompiles verified Core into its chosen executable representation. Capturing the compiler's JavaScript closures inside the file would make loading depend on the original machine.

1. Start with generated syntax and the machine's nested call boundary. Exercise collection before allocation. Use a fresh reader per submitted string.
2. Implement the binding and place protocols independently. Test defaults, shadowing, ambiguous names, evaluation order, errors and shared data.
3. Integrate expansion with the resolver, phase selection and in-memory units. Verify all eight situation sets in both top-level modes, at non-top-level positions, and across a load into another session.
4. Run the first example interactively, from a compiled unit and against SBCL. Use a counter inside an expander to measure compile and load side effects separately. Change its definition between loads. Verify that old units preserve their expansions.
5. Replay the fixed 800 names and report individual gains or losses. Missing harness support remains distinct from an incorrect result. Run the two-host application checkpoint through Gate and retain the commands, revision and exact failed diagnostics. A larger test count alone cannot prove semantic equivalence.

## Later

- CTK-CL-013 will turn host failures into resumable Lisp conditions and expose suspended execution to a debugger.
- CTK-CL-014 will extend place protocols to additional array, stream and library types as their storage becomes available.
- CTK-CL-017 will define the external artifact trust boundary, file format and dependency invalidation for separately compiled systems.
