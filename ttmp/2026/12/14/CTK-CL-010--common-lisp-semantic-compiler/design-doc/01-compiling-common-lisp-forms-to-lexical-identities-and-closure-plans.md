---
Title: Compiling Common Lisp forms to lexical identities and closure plans
Ticket: CTK-CL-010
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/resolve.ts
      Note: Original fixed-arity source resolver
    - Path: repo://apps/hm/src/closures.ts
      Note: Propagation of grandparent captures
    - Path: repo://ttmp/2026/12/14/CTK-CL-010--common-lisp-semantic-compiler/scripts/core-contract.ts
      Note: Core interface for CTK-CL-011
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-14T23:21:01.25876354-05:00
WhatFor: ""
WhenToUse: ""
---

# Compiling Common Lisp forms to lexical identities and closure plans

## One form and its meaning

Consider the function below. Calling `(make-counter 4)` creates a function. Calling the result with no arguments returns 5 and NIL. Calling that same result with 3 then returns 8 and T. Calling `make-counter` again constructs a separate counter.

```lisp
(defun make-counter (n)
  (lambda (&optional (delta 1 provided))
    (setq n (+ n delta))
    (values n provided)))
```

The compiler must answer three questions before any of these calls. Which declaration does each occurrence of `n` denote? What does the new function retain after the creator returns? Which expressions may deliver more than one result? A **binding** identifies the declaration. A **capture** describes a dependency on a binding outside the current function. A **value context** specifies how the surrounding expression consumes a result. These decisions form the semantic intermediate representation, or Core.

This guide specifies the CTK-CL-010 implementation in `apps/common-lisp/src/world/`. Start at `resolve.ts`. The original application in `apps/common-lisp/src/resolve.ts` at 6c90fb0 accepts an entire module with fixed arities. Its `primary` helper saves operands before later mutations. Keep that evaluation order here. The original Mid lowering commits immediately to a calling convention. The interactive world requires persistent definitions, dynamic variables and escaping closures, so this compiler stops before assigning machine storage.

```text
  World (007) ─── symbol identity and special declarations
      │                         │
  Heap (008)                    ▼
      │                ┌───────────────────────┐
  Reader (009) ──────► │  resolved  →  core    │  CTK-CL-010
       Occurrence      │         scope checks  │
                       └───────────┬───────────┘
                                   ▼
                      CoreProgram with entry 0
                                   │
                         execution VM (011)
```

### Input domain

The reader associates one location with each occurrence of a datum. A word is a bigint encoding a Lisp value or heap handle. Repeated occurrences can share a word while having different locations. The input is one live `Occurrence` from CTK-CL-009, in its originating `World`. Executable syntax uses proper lists with child occurrences. The executable part is an ordinary tree. A quoted datum may have sharing or cycles because compilation uses its word directly. Unquoted scalar literals, vectors, NIL, T and keywords evaluate to themselves. Other symbols name variables. The table defines the source supported by this pass. Function availability and arithmetic domains depend on the VM.

| Area | Source |
|---|---|
| Functions | Ordinary symbol calls, inline lambda applications, `function`, `lambda`, `defun`, `flet` and `labels` with ordinary lambda lists and symbol function names |
| Variables | `let`, `let*`, `setq`, `defvar`, `defparameter`, local `declare special` and `locally` |
| Expressions | `quote`, `if`, `progn`, `when`, `unless`, `and`, `or`, `cond`, `prog1`, `prog2`, `setf` on variables, `incf` and `decf` on variables |
| Results | `values`, `multiple-value-bind`, `multiple-value-call`, `multiple-value-prog1`, `multiple-value-list` |
| Control | `block`, `return-from`, `return`, `tagbody`, `go`, `catch`, `throw`, `unwind-protect` |

Read, compile and execute successive definitions in order. A special proclamation is visible to the next compile when its definition has executed. Applications of standard macros in the table are direct source rewrites. This ticket does not implement a general macro expander. The ordinary lambda list grammar follows [CLHS 3.4.1](https://www.lispworks.com/documentation/HyperSpec/Body/03_da.htm). Symbol identity, including the package, selects a standard operator. Naming a function `other::if` alone cannot turn it into the conditional operator.

## Public operations and ownership

```ts
// In the world/ directory
import { reader } from "./reader.ts"
import { compileForm, compiler } from "./resolve.ts"
const input = reader(world, "(lambda (x) (lambda () x))")
const form = input.read()!
const program = compileForm(world, form)
const entry = program.lambdas[0].body

// Extend a compilation with a measurement.
const g = compiler(world, form).node('layout', ['core'], p =>
  p.lambdas.map(f => f.captures.length))
const descriptions = g.stages().describe()  // no resolution yet
const fields = g.get('layout')              // compute dependencies now
```

Use one toolkit `tk.graph` for the lifetime of one form and a fixed set of world declarations. `compiler` creates the graph and `compileForm` requests its `core` stage. The graph caches its inputs. Changing a mutable world outside the graph does not invalidate that cache. Start a new graph when compiling the next form. See `packages/toolkit/docs/guide.md` section 15 and `apps/hm/src/index.ts` for the implementation pattern. `stages().get('core').help()` describes an output without running it. Attribute documentation to individual stages so additions such as `layout` can document their own results.

- `syntax` supplies the occurrence, including file and half-open UTF-16 offsets. Each expression copies its span. Never retain the entire read tree just to report an error.
- `resolved` contains expression nodes and binder owners. It has no computed closure metadata.
- `core` produces fresh binding and lambda records containing capture and assignment facts. It checks scope while computing those facts. It shares immutable expression trees with `resolved`. A consumer can run `verifyCore` after editing a private copy of a plan with `verifyCore(copy)`.
- CTK-CL-011 owns the executable image. A word is a bigint understood by CTK-CL-008. Keeping a JavaScript reference to a bigint does not root a heap object. Do not call the reader’s next `read()` or `close()` until the receiver has registered the program's constants with the heap, or root the form explicitly before advancing the reader.

## How to read the program

Use `scripts/core-contract.ts` beside this guide for the full TypeScript draft. `CoreProgram.bindings[id]` identifies a binding. `CoreProgram.lambdas[id]` identifies a function definition. The two index spaces are independent and local to the program. The entry function has index zero and no parameters. The VM may compile or interpret its body without separately dispatching top-level forms. An activation holds the live bindings of one function call. The implicit named block below is valid for that call. The inner function never returns from the named block, so its closure needs no target for it.

```text
lambda 0   defun MAKE-COUNTER → lambda 1
lambda 1   parameter n    │
           block MAKE-COUNTER
               lambda 2 ──┘ captures n
lambda 2   optional delta = 1, supplied-p provided
           seq
             set n ← call + (read n, read delta)   discard
             values (read n, read provided)        all
```

There is one binding for the declaration of `n` regardless of how many times it occurs. Its owner is 1 and both `assigned` and `captured` are true. The optional parameter and its supplied flag belong to owner 2. Neither needs a captured cell. The definition of `+` is retrieved through a global function identity. A call to an existing closure after a redefinition retains access to its original cell.

| File and symbol | Purpose |
|---|---|
| `world/world.ts`, `World.symbol(word)` | Read symbol metadata including package and special status |
| `world/reader.ts`, `Occurrence` | Separate the read value from each source location where it appeared |
| `world/core.ts`, `Expr`, `Binding`, `Params`, `Lambda` | Define the portable semantic contract inside one world |
| `world/resolve.ts`, `compileForm`, `compiler` | Request a finished program or a composable graph |
| `world/analyze.ts`, `verifyCore` | Check ownership, references and the computed closure layout |
| `test/world-compiler.test.ts` | Inspect semantic output independently of VM instruction selection |

### Namespaces, scope and declarations

A lexical environment associates **symbol words** with binding IDs. It has independent variable, function, block and tag lookup. A linked scope or copied map can implement extension. Use the simplest local maps because the generic HM resolver has one name space and no dynamic special declarations. Scheme's `apps/scheme/src/core.ts` models lexical bindings directly but gives function and variable names the same meaning. Neither resolver can encode the following example unchanged.

```lisp
(let ((f 9))
  (flet ((f () f))
    (values f (f) #'f)))
```

The first result reads the variable. The call reads the local function. Its body captures the outer variable. The third result returns the function object. A missing lexical variable produces `global(name)` and a missing function produces `function(name)`. Global reads stay symbolic so the VM can consult the appropriate cell at the time of execution. A lexical `set` has a numeric target, a dynamic or global `set` a word target.

```text
for each binding in source order
    resolve initializer in initial scope for LET
                          or current extended scope for LET*
    make binding with current owner
    extend variable scope
resolve body in extended scope
```

For `flet` resolve all definitions in the original function environment. For `labels` install all function bindings before resolving any definition. The VM must first create all recursive cells, then fill them with closures. The `recursive` bit requests this protocol. The `sequential` bit on a let requests visibility of earlier bindings while later initializers run. See [LET and LET*](https://www.lispworks.com/documentation/HyperSpec/Body/s_let_l.htm) and [FLET and LABELS](https://www.lispworks.com/documentation/HyperSpec/Body/s_flet_.htm).

A binding with kind `special` instructs the VM to push a dynamic value under the symbol's identity. Access uses `global` or a word target. A closure compiled in its scope does not capture that activation. The declaration `(declare (special x))` also works without a local binding and requests dynamic access for the declared region. A new lexical binding inside that region may shadow the local declaration. Globally special names remain special at every binding. Resolve default expressions only with declarations visible there. See [SPECIAL](https://www.lispworks.com/documentation/HyperSpec/Body/d_specia.htm).

### Ordinary lambda lists

```lisp
(lambda (a &optional (b a got-b) &rest tail
           &key ((:size n) b got-n) &allow-other-keys
           &aux (total (+ a n)))
  (values total tail got-b got-n))
```

`Params` records binding IDs for required arguments. Each optional or keyword entry carries a compiled default expression and an optional supplied-p ID. Resolve a default before introducing its own parameter. The next default can see both the parameter and its supplied flag. The example's `b` defaults to `a` and `n` defaults to `b`. Missing defaults compile as literal NIL. The supplied flag distinguishes an explicit NIL from an omission.

The rest binding receives all remaining arguments, including the keyword pairs. The keyword section refers to those same arguments. Explicit names such as `:size` retain their word. Otherwise intern a keyword with the variable's symbol name. An absent `keys` field means there was no `&key`. An empty array means `&key` appeared without any declared keywords. The VM applies the leftmost supplied value, evaluates only absent defaults and then initializes auxiliary variables in order. For arguments `(3 8 :size 4)`, the remaining list is `(:size 4)` and the four results are 7, that list, T and T. Body forms inside named functions receive an implicit block named for the function. A parameter initializer lies outside that block.

### Value contexts and control flow

A context belongs to a source use. `one` selects the primary value and supplies NIL for zero values. `all` preserves the full result sequence. `discard` preserves effects while ignoring results. The code generator can consume context directly when choosing what to keep. An evaluator can first compute the values and then apply the context. Both must respect left-to-right evaluation.

| Producer | Child contexts |
|---|---|
| `if`, `seq` | Test consumes one. Each branch and the last sequence form inherit demand. Earlier sequence forms discard. |
| `call` and `values` | Each argument and function expression consumes one. |
| `mvCall`, `mvBind` | The function consumes one. Value producers supply all. A bind body inherits demand. |
| `mvProg1` and `protect` | Save the protected result before running the remaining forms for effects. |
| `return`, `throw` | The payload supplies all even if the transfer itself appears in a discarded position. A computed tag consumes one. |

The first operand of `prog1` supplies one value. In `multiple-value-prog1` it supplies all values. For an effectful test whose primary value might become the result, as in `(or (next) fallback)` or a one-form `cond` clause, save that primary in a fresh lexical binding and test a read of the binding. Reading it again must not call `next` again.

For `(block done (unwind-protect (return-from done (values 1 2)) (cleanup)))` resolution introduces a binding with kind `exit`. The return has its numeric ID. The VM resolves this ID to a live activation, runs cleanup and delivers both values. Another invocation of the same code has the same static ID and a distinct dynamic target. A closure crossing a function boundary must capture the target. A dynamic `catch` has no lexical binding. Its key is evaluated and matched during execution.

For `tagbody` first map every symbol or integer tag to the index of the following executable statement. Then resolve statements with all targets visible, including forward jumps. A final tag's index equals the number of statements. `go` carries both a destination binding and an index, so an inner tagbody can transfer to an outer one. The VM returns NIL on normal fall-through. See [TAGBODY](https://www.lispworks.com/documentation/HyperSpec/Body/s_tagbod.htm).

## Computing and checking the closure plan

A closure can retain every currently visible variable, but that approach prolongs the lifetime of unrelated objects. Use a bottom-up traversal to record the lexical identities actually needed. This extends the capture propagation in `apps/hm/src/closures.ts` to mutable variables, defaults, lexical exits and recursive bindings. Analysis occurs before selecting physical locations so different code generators can consume it.

```text
analyze(function, visible)
    start an empty set of captures
    visit parameter defaults and body with lexical scope
    when a binding is used
        require it to be visible
        if it is assigned, mark assigned
        if its owner differs from this function
            record its ID and mark it captured
    when a nested function is constructed
        analyze the nested function with the current visible bindings
        use each of its captures at the point of construction
    emit the sorted capture IDs
```

In `(let ((x 1)) (lambda () (lambda () x)))` the outer closure must relay `x` even though it never reads `x` for itself. A flat scan of direct reads loses this dependency. Conversely, a visible shadowed binding with the same name has a different identity. Capture only the identity referenced by the inner use. Mutable captures share one cell per activation and recursive functions need cells during initialization. An immutable captured variable can be copied by value.

The same traversal can rederive facts to verify transformed programs. Check that every declaration belongs to the current owner, references are in scope, transfers refer to the correct construct, and computed assignment and capture facts agree. An unbound `(return-from lost 1)` is diagnosed during resolution with the location and text `unknown block`. That is different from returning to a block that was in scope at compile time but whose activation has expired. The latter can be detected only by the VM.

## Build and evaluate

1. Introduce `core.ts` from the contract and implement source resolution. Start with literals, binding identity and function scope. Add parameter defaults before computing captures, because defaults can create closures.
2. Add lexical control and value contexts. Inspect the counter example through the resolved stage. A discarded assignment still evaluates its right side in a one-value context.
3. Implement the checking traversal and `compiler` graph. Record a diagnostic fixture with an invalid captured ID and verify it fails independently of the VM.
4. Run the repository Gate from the repository root with `npm run gate -- test --base 6c90fb0 --here --no-supersede`. Check the Common Lisp workspace. Compare the required fields in a nested closure against the count obtained by retaining all enclosing parameters. Report both a sparse case and one using every parameter. This measures layout size, not speed.
5. Coordinate with CTK-CL-011 on the counter across collection and redefinition. Add independent cases for mutually recursive local functions, a special binding restored on transfer and cleanup that replaces a pending transfer.

### Later

- General macro expansion and compiler environments need ordered compile-time definitions.
- Destructuring lambda lists and generalized places need macro binding and place expansion.
- A native backend needs a calling convention for returned values, dynamic targets and root maps.
- A reusable toolkit scope algorithm merits extraction only when another implementation can share its control and traversal requirements.
