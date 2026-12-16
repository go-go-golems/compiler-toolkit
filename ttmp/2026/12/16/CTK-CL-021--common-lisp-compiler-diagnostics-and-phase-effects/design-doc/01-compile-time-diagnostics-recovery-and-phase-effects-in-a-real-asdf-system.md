---
Title: Compile-time diagnostics, recovery and phase effects in a real ASDF system
Ticket: CTK-CL-021
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/compiler-symbols.ts
      Note: Lisp COMPILE entry
    - Path: repo://apps/common-lisp/src/world/conditions.ts
      Note: Condition dispatch and current compilation
    - Path: repo://apps/common-lisp/src/world/recovery-macros.ts
      Note: Dynamic handler groups
    - Path: repo://apps/common-lisp/src/world/resolve.ts
      Note: Source checks and spans
    - Path: repo://apps/common-lisp/src/world/session.ts
      Note: File callback and top-level processing
    - Path: repo://ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/gate/62-diagnostics.ts
      Note: Scoped Gate suites and fixture identity
    - Path: repo://ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/scripts/01-conditions.lisp
      Note: Shared diagnostic probes
    - Path: repo://ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/scripts/02-schema.mjs
      Note: Private source staging and ASDF builds
ExternalSources: []
Summary: Explore how compile-time conditions, dynamic handlers and ASDF phase effects determine a build outcome.
LastUpdated: 2026-12-16T03:25:03.802757082-05:00
WhatFor: Understand and implement diagnostic ownership during compilation.
WhenToUse: Read before editing Conditions, COMPILE or COMPILE-FILE.
---

# Compile-time diagnostics, recovery and phase effects in a real ASDF system

## 1. The build decision

A caller of Common Lisp's `COMPILE-FILE` receives the output pathname and two additional values. A build driver can use those values to decide whether to install a compiled module. The meaning of the two values therefore matters even when the generated function computes the correct answer. A compiler that records every signaled condition before Lisp's handlers run can report failure for a macro that handled its own expected condition. A compiler that records conditions only after all the handlers return can miss a warning that the caller muffled. We will measure both behaviors before editing the language implementation.

**Supported inputs.** This ticket covers compilation of trusted Lisp source already supported by the CTK reader, valid `COMPILE` function names and lambda expressions, and files on a Session's explicit provider. The measurements also include an intentionally malformed generated expression to evaluate compiler diagnostics and the ability of a Lisp build driver to recover. That is a diagnostic use case. We will not count an implementation's exact reaction to malformed source as an ANSI conformance result.

The [Common Lisp HyperSpec description of `COMPILE`](https://www.lispworks.com/documentation/HyperSpec/Body/f_cmp.htm) and [`COMPILE-FILE`](https://www.lispworks.com/documentation/HyperSpec/Body/f_cmp_fi.htm) defines the two diagnostic values in terms of conditions the compiler detected. A detected style warning sets only the first flag. A detected non-style warning or error sets both. A clean compilation returns two false flags. The primary result differs between each operation and each name convention.

| Operation | Primary value on success | Diagnostic pair |
|---|---|---|
| `(compile nil lambda-expression)` | Compiled function | Warnings, failure |
| `(compile name lambda-expression)` | Name whose global definition was updated | Warnings, failure |
| `(compile-file path)` | Output truename | Warnings, failure |

[Section 3.2.5](https://www.lispworks.com/documentation/HyperSpec/Body/03_be.htm) permits compiler handlers and implementation-specific error recovery. A compiler need not use the same continuation policy as SBCL. [`WITH-COMPILATION-UNIT`](https://www.lispworks.com/documentation/HyperSpec/Body/m_w_comp.htm) governs deferred activity. CTK currently issues diagnostics immediately, so introducing queues and a new warning policy would change another concern.

## 2. Questions to settle first

Run one Lisp probe source on the unmodified CTK branch and on SBCL. Isolate each compiler's files. Capture every value returned, the conditions visible outside the compiler and whether the next clean compile is usable. Preserve the failing output. A test harness that only checks a non-null pathname could miss a diagnostic entirely.

1. Does a local handler inside the expander prevent the diagnostic from reaching the caller and from setting the flags?
2. Does an outward warning still count if the caller transfers through a muffle restart?
3. Does a nested `COMPILE` contribute to its own flags, to both, or to neither?
4. Can a Lisp handler around compilation catch an error in an invalid generated form?
5. Can the same session compile and install the corrected definition after that error?

The initial candidate for the application experiment is a small ASDF system with a package, a schema expander, a generated codec and a client. Record the compile, load and execution events separately, compare its observable behavior with SBCL, edit one producer and repeat. Follow the [top-level processing rules](https://www.lispworks.com/documentation/HyperSpec/Body/03_bca.htm) when distinguishing situations active in `EVAL-WHEN`. The existing [phase tests](../../../../../../apps/common-lisp/test/phases.test.ts) enumerate the table. Our application experiment must exercise the composition of those rules across files.

## 3. How a Lisp call reaches the compiler

Start with a direct, anonymous compilation. `MULTIPLE-VALUE-BIND` gives each returned value a separate variable. Using an ordinary assignment for the result would discard the two flags before the build driver could inspect them.

```lisp
(multiple-value-bind (fn warned failed)
    (compile nil '(lambda (cents) (+ 1 cents)))
  (values (funcall fn 41) warned failed))
;; 42, NIL, NIL
```

A function compiled by this form uses objects in the current Lisp world. A world owns the interned package names, symbols, values and functions known to the program. The current [`COMPILE` primitive](../../../../../../apps/common-lisp/src/world/compiler-symbols.ts) resolves the function name, chooses the function or macro binding and uses a fresh lexical environment when the argument is a lambda expression. It wraps that expression in `FUNCTION` and evaluates it through the same compiler used by the rest of the session. A named compilation updates the selected binding and returns the supplied name. The standard function namespace also admits a compound name such as `(setf amount)`.

The file path has additional work. Each input form can affect the next read, for example by introducing a package or macro. The file compiler must finish processing one top-level form before reading the next, and it must produce code that another world can load. It writes a CTK compiled file, a FASL, after constructing and verifying a unit. `LOAD` instantiates that unit using the destination world's objects. The function's literals therefore have a different lifetime in an interactive compilation and in a compiled file.

```text
Lisp caller
  │
  ├── COMPILE                 compiler-symbols.ts
  │       │
  │       ├── name, existing function or lambda
  │       └── Conditions.compiling
  │               └── MacroRuntime.evaluate → KernelSession.process
  │
  └── COMPILE-FILE            file-loader.ts
          │
          ├── resolve input, output and file options
          └── Conditions.compiling
                  └── fileScope → compileSource → read
                              │
                              ├── process each top-level form
                              ├── UnitBuilder.finish
                              └── encode, publish, notify observers
```

Both calls already pass through [`Conditions.compiling`](../../../../../../apps/common-lisp/src/world/conditions.ts). It runs a callback, constructs the three-value packet on normal return and restores the previous compilation in a `finally` clause. This dynamic scope is the smallest common place to maintain per-invocation state. An alternative is to put counters on the Session or to have each caller reset a global pair of flags. A macro can call the compiler before its enclosing invocation completes. Global flags would then mix the two invocations, and separate wrappers could easily diverge.

| File and entry | What to follow while reading |
|---|---|
| [`compiler-symbols.ts`, `installCompilation`](../../../../../../apps/common-lisp/src/world/compiler-symbols.ts) | `COMPILE`, `WITH-COMPILATION-UNIT` and binding selection. |
| [`file-loader.ts`, `installFileLoader`](../../../../../../apps/common-lisp/src/world/file-loader.ts) | Call from Lisp through path translation, source decoding and output publication. |
| [`session.ts`, `KernelSession`](../../../../../../apps/common-lisp/src/world/session.ts) | Compiler callbacks, dynamic file scope, recursive top-level processing and FASL loading. |
| [`expand.ts`, `Expansion.head`](../../../../../../apps/common-lisp/src/world/expand.ts) | Invoke macro expanders in the active lexical environment. |
| [`resolve.ts`](../../../../../../apps/common-lisp/src/world/resolve.ts) | Check form shape and operand counts and resolve variable references. |
| [`environment.ts`](../../../../../../apps/common-lisp/src/world/environment.ts) | Parse declarations and classify `EVAL-WHEN` situations. |
| [`machine.ts`](../../../../../../apps/common-lisp/src/world/machine.ts) | Preserve dynamic bindings, execute built-ins and route Lisp faults and nonlocal control. |
| [`conditions.ts`](../../../../../../apps/common-lisp/src/world/conditions.ts) | Classify signaled conditions during compilation, search handlers and transfer to a debugger if necessary. |
| [`systems.ts`, `Systems.perform`](../../../../../../apps/common-lisp/src/systems.ts) | Ask the actual ASDF planner to execute a requested operation. |

### Public API and composition

The tests exercise the Lisp interface and use the TypeScript interface for session lifecycle and passive inspection. The following are the relevant signatures. `Word` identifies a Lisp value on CTK's heap. The file provider is a capability granted by the embedding application.

```ts
session.files(provider)
session.evaluate(source, file)       // readonly Word[]
session.compile(source, file)        // CompiledFile
session.load(compiledFile)           // readonly Word[]
session.onCompile(callback)          // disposer
session.describe()                   // machine and backend statistics
```

The direct TypeScript `session.compile` operation returns a file object. Lisp `COMPILE-FILE` accesses a provider, returns Lisp values and publishes an artifact. We use the latter for diagnostic assertions. Testing the former alone would leave the flags unexamined.

```ts
const app = systems(session.readEval(), files)
  .sources('/receipt-wire')
  .artifacts('/cache/', 'ctk-cl-021')
  .observe(event => {
    if (event.outcome === 'done') record(event)
  })
app.load('receipt-wire')
const completed = app.actions().describe()
```

The callback observes each event during the ASDF operation. Inspecting `completed` afterwards does not run a compiler, a macro or an operation. `readEval()` is appropriate here because the pinned ASDF source and fixture are trusted. The [systems chapter](../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/reference/01-how-ctk-runs-asdf-and-validates-a-lisp-build.md) explains source and output ownership, the cache key and dependency invalidation. No new public API is necessary for diagnostic ownership.

## 4. Results before changing the compiler

The first experiment in [`01-conditions.lisp`](../scripts/01-conditions.lisp) uses one macro for both compilation entry points. Each input selects a different action inside the macro. The macro returns a literal when it succeeds. The file version puts the invocation inside a function definition so the compiler must expand it while compiling the function. The observer records the product kind, both flags and a list of events in the surrounding Lisp code.

The [driver](../scripts/01-conditions.mjs) runs each implementation in a private directory. The CTK session calls the Lisp compiler with an exterior warning handler. A narrow JavaScript observation around each submitted expression records whether an exception escaped the Lisp driver. SBCL loads the same Lisp source without system or user initialization. It prints the equivalent Lisp packets. This design observes a bad submission and a subsequent corrected one in the same session. A system that restarts the process after every failure would conceal leaked dynamic state.

### How to read a packet

```lisp
(defmacro probe ()
  (handler-case (error "handled in the macro")
    (error () 17)))

(multiple-value-bind (fn warned failed)
    (compile nil '(lambda () (probe)))
  (list (funcall fn) warned failed))
```

The local clause returns 17 as the expansion. Ordinary execution of the compiled function returns that value. In the original CTK implementation the compiler marked both flags before the local clause had an opportunity to handle the error. The [local CTK observation](../sources/01-script-ctk.txt.gz) and [SBCL observation](../sources/01-driver-sbcl.txt.gz) establish the following results for both entry points. `N` means false and `T` means true, in warnings-first order. The last column specifies the intended CTK policy.

| Macro action | Original CTK | SBCL 2.2.9 | Intended CTK |
|---|---|---|---|
| Return a valid expansion | N N | N N | N N |
| Catch a local `ERROR` | T T | N N | N N |
| Catch failed `PARSE-INTEGER` | T T | N N | N N |
| Muffle a warning inside the macro | T T | N N | N N |
| Issue a style warning, let the caller observe it and return | T N | T N | T N |
| Issue an ordinary warning, let the caller observe it and return | T T | T T | T T |
| Caller muffles the outward style warning | T N | N N | T N |
| Caller muffles the outward ordinary warning | T T | N N | T T |
| Signal a plain `CONDITION` | N N | N N | N N |
| Nested compilation catches its own error | Inner T T, outer N N | Both N N | Both N N |
| Nested warning muffled by exterior caller | Inner T T, outer N N | Both N N | Inner T T, outer N N |
| Generated `(if t)` or invalid special declaration | JavaScript error | Product and T T | Lisp handler can recover |

The difference between the two muffle positions is a choice about when a compiler has detected a warning. CTK's [compiler tests](../../../../../../apps/common-lisp/test/compiler-interface.test.ts) and [file tests](../../../../../../apps/common-lisp/test/compile-file.test.ts) require an outward warning to count even if its caller suppresses display. A handler inside the expansion that transfers control before the compiler sees the warning prevents that count. The following programs show the exact distinction.

```lisp
(defmacro silence-inside ()
  (handler-bind ((warning #'muffle-warning))
    (warn "handled by the expansion"))
  17)
(defmacro warn-outside ()
  (warn "visible to the surrounding compiler")
  17)

;; The new CTK result and SBCL both have NIL NIL after the product.
(compile nil '(lambda () (silence-inside)))

;; CTK retains T T. The measured SBCL returns NIL NIL.
(handler-bind ((warning #'muffle-warning))
  (compile nil '(lambda () (warn-outside))))

;; An ordinary warning is visible and counted in both implementations.
(compile nil '(lambda () (warn-outside)))
```

Two observations matter when reproducing the table. First, `SIGNAL` on a style-warning object does not establish the restart that `WARN` supplies. The [first SBCL script](../sources/01-script-sbcl.txt.gz) stopped at this case with no active muffle restart. The explicit non-interactive load recorded a condition instead. CTK currently counts this plain signal as a style warning. Preserve the existing result and report this driver-sensitive input separately. Second, the [Gate verdict](../sources/01-driver-local.txt) for an **observer** establishes successful measurement. It does not certify that every observed behavior is desirable. The final suite needs explicit assertions.

## 5. Where a diagnostic belongs

[`recovery-macros.ts`](../../../../../../apps/common-lisp/src/world/recovery-macros.ts) implements `HANDLER-BIND` by adding one list of type and function pairs to a dynamically bound chain of handler groups. A handler group belongs to one dynamic extent. `HANDLER-CASE` uses the same protocol and constructs a transfer to a selected clause. When a handler returns normally, the search continues. An exit such as a transfer to `MUFFLE-WARNING` can leave the search before it reaches the caller.

A compilation already has a well-defined entry point in that search. Save the current head of the caller's handler list when entering `Conditions.compiling`. A local expansion can prepend groups. Because new bindings use `CONS`, the old list is still the shared tail of the new one. CTK's [heap](../../../../../../apps/common-lisp/src/world/heap.ts) uses stable word identities. The machine retains the dynamically bound values while the call is active. A reference to the original tail is sufficient. There is no need to duplicate handler lists or alter the class hierarchy.

```text
during macro expansion, newest group first

  H2   handler-case inside the macro
   │       └─ local exit completes the expansion, compiler sees nothing
   ▼
  H1   local handler that declines
   │
   ▼       current cursor equals the saved entry tail
  H0   caller's warning handler
   │       └─ caller may muffle after the compiler has counted
   ▼
  NIL  end of search

if H0 is absent, the saved tail is NIL and must still be visited
```

The decision is local to the current invocation. Only the innermost active compilation owns the diagnostic. A nested compiler call saves its own tail and restores the parent's state on all exits. A handler invocation temporarily removes its group and every more recent group from search, as the existing dispatcher already does. A new signal from an exterior handler can therefore begin outside the compiler. The owner must be tested by reaching the actual saved tail, never by assuming all signals occurred under the same compilation.

```text
compiling(body):
    outer = activeCompilation
    here = { boundary: value(*handlers*), warnings: false, failed: false }
    activeCompilation = here
    try:
        result = body()
        return values(result, here.warnings, here.failed)
    finally:
        activeCompilation = outer

signal(condition):
    apply the existing break-on-signals behavior
    cursor = value(*handlers*)
    loop:
        if cursor is the current compilation's boundary:
            if condition is a WARNING or an ERROR:
                mark warnings
                if condition is not a STYLE-WARNING:
                    mark failure
        if cursor is NIL:
            stop
        take the current handler group and advance the cursor
        run matching handlers with the existing dynamic binding rules
```

Four alternatives make the placement easier to check.

- **Count before the search.** This is the original implementation. The handled parser error in the receipt system shows why it fails.
- **Count after the search.** This misses any warning muffled by an exterior caller. It also counts new conditions that an exterior handler signals outside the compiler.
- **Track handler depth.** Two handler lists can have equal length and different dynamic owners. Comparing the existing tail is simpler and more precise.
- **Install an extra diagnostic handler.** An extra dynamic group could mark the boundary, but the current chain already exposes that point. Using it avoids allocating a group, closure and binding for every invocation.

Use the two existing class checks for `WARNING` and `ERROR`. A general `SERIOUS-CONDITION` can have a different role. In particular, `STORAGE-CONDITION` is a sibling of `ERROR`. Never broaden the test to every serious condition. Compilation flags accumulate until that invocation returns. A later style warning cannot clear an earlier failure.

## 6. Recovering from a generated source error

A malformed macro result asks a separate question. The existing [resolver](../../../../../../apps/common-lisp/src/world/resolve.ts) has a central `fail(form, reason)` that knows both the source span and the reason. It currently throws a plain JavaScript error. Even when Lisp surrounds the compiler with `HANDLER-CASE`, the machine cannot deliver that error to a handler as a Lisp condition. The same issue occurs for the malformed `SPECIAL` target in [`environment.ts`](../../../../../../apps/common-lisp/src/world/environment.ts).

```lisp
(defmacro bad-expression () '(if t))

(handler-case
    (progn (compile nil '(lambda () (bad-expression))) :unexpected-return)
  (program-error () :recovered))
```

In CTK the proposed result is `:RECOVERED`. The source fails the resolver's arity check. Preserve its message, `wrong number of operands`, and the actual file and start offset where available. The invalid declaration reports `expected a variable name` at declaration processing. For the direct `COMPILE` constructor the source location is synthetic, `<compile>:0`. A file compilation supplies its real file name and the originating occurrence. The original observer recorded `broken.lisp:42` for that case.

Use [`faults.ts`, `fault`](../../../../../../apps/common-lisp/src/world/faults.ts) for these detected source defects. The VM already turns a `LispFault` into a live condition through `machine.onFault`. Its ordinary handler search, cleanup and nonlocal transfers then apply. If warning or error handling transfers control out of `compiling`, the caller gets the result of that transfer. A three-value packet belongs to a normal compiler return.

```text
generated invalid form
     │
resolver detects wrong operand count
     │
existing Lisp fault → machine.onFault → Conditions.problem
     │
normal Lisp handler search
     ├─ selected clause → unwind protected frames → caller can retry
     └─ no handler → existing reporting and debugger route
```

Wrapping every host exception in a Lisp condition is simpler to write but it would reclassify implementation failures, including bugs in a compiler service, as user source errors. Keep the conversion at the known source check. The existing file layer remains responsible for path and I/O failures. Leave machine invariants, inactive internal handles, unsupported host configuration and external listener exceptions on their current paths. Reuse the existing fault path and do not construct a second error hierarchy.

[Section 3.2.5](https://www.lispworks.com/documentation/HyperSpec/Body/03_be.htm) allows implementations to choose a compiler recovery strategy. SBCL on these fixtures returned a product with both flags true. Installing a stand-in function only to reproduce that outcome adds another program semantics. The CTK design lets an existing Lisp build driver decide how to proceed. The acceptance test is that a protected driver receives the condition and can submit corrected code in the same live session.

## 7. The receipt system

[`receipt-wire.asd`](../scripts/receipt-wire/receipt-wire.asd) declares four files in a serial ASDF system. The planner asks for compilation and loading of prerequisite components before compiling a dependent component. This is why a macro defined by SCHEMA is available during CODEC's compilation. Merely calling `COMPILE-FILE` on SCHEMA and proceeding immediately to CODEC in the same compilation world would ask a different question about the visibility of definitions.

```text
PACKAGE           declares the package, observer and event list
    ↓
SCHEMA            defines the layout expander and width parser
    ↓
CODEC             expands the layout to encoder and decoder functions
    ↓
REPORT            validates a batch of encoded records
```

[PACKAGE](../scripts/receipt-wire/package.lisp) records an ordered event history. [SCHEMA](../scripts/receipt-wire/schema.lisp) defines the layout transformation. [CODEC](../scripts/receipt-wire/codec.lisp) contains the declaration below. The macro emits `PACKET` and `UNPACK` along with generated top-level forms that record phase transitions.

```lisp
(define-layout (invoice "16") (priority "3") (cents "24"))
```

A record has a one-byte format version followed by unsigned fields. The first field begins at bit 8, the second at bit 24 and the last at bit 27. The widths come from the fixture's three field declarations. Each input must fit within its field. Decoding checks the version byte before returning three values.

```text
bit 50                         27 26   24 23             8 7         0
   +-----------------------------+-------+----------------+-----------+
   |          cents, 24          | pri,3 |  invoice, 16   | version,8 |
   +-----------------------------+-------+----------------+-----------+
```

The generated encoder shifts each field to its starting position and combines the disjoint bit ranges with `LOGIOR`. The decoder uses `LDB` with the same offsets. [REPORT](../scripts/receipt-wire/report.lisp) checks an ordinary record, another small record and the maximum values of the three-bit and twenty-four-bit fields. It round-trips all of them, sums the decoded cents, checks a priority just outside its range and checks a record with the wrong version. The version-one result is

```lisp
((28002366465 137455795969 2251799796909825)
 T 16778447 :RANGE :VERSION)
```

For the first row, the independent arithmetic is `1 + 4660 × 2^8 + 5 × 2^24 + 208 × 2^27 = 28002366465`. Changing the version from 1 to 2 adds exactly one to each packed record. It leaves the decoded data, total and error probes unchanged. A result based only on round-tripping could hide an encoder and decoder that agreed on the same wrong version. Requiring the numeric packet distinguishes that case.

### Why a parser error is an expected local event

A schema producer can request the default cents width by writing `"default"` in place of `"24"`. Its width parser attempts `PARSE-INTEGER` and handles a `PARSE-ERROR` for that one spelling. If the field is another unrecognized spelling, it re-signals the condition. The error clause is part of the normal schema language implementation. Rewriting the parser to avoid the exception would hide the compiler defect and leave other macros exposed.

The ASDF source for this experiment is the CL-017 pinned release. Refer to `uiop/lisp-build.lisp` around `*compile-file-failure-behaviour*` and `check-lisp-compile-results`, then `lisp-action.lisp` where the planner checks the compilation packet. UIOP's default on the CTK port warns on a compiler failure flag. The default on SBCL treats it as an error. Set both to `:ERROR` for the strict trial.

```lisp
(let ((asdf:*compile-file-failure-behaviour* :error))
  (handler-case
      (progn (asdf:load-system "receipt-wire") :loaded)
    (error (condition) (list :error (type-of condition)))))
```

The [default VM log](../sources/02-default-vm.txt.gz) and [native log](../sources/02-default-native.txt.gz) show two spurious warnings while compiling CODEC. The old compiler still produced usable code under that policy. The [strict VM result](../sources/02-strict-vm.txt.gz) and [strict native result](../sources/02-strict-native.txt.gz) instead report `UIOP/LISP-BUILD:COMPILE-FILE-ERROR` at this valid input. [SBCL](../sources/02-strict-sbcl.txt.gz) completed the same case. [The local job ledger](../sources/02-strict-local.txt) records the three observations. This is a concrete build consequence of a false flag. Changing ASDF's failure policy to `:IGNORE` would suppress legitimate compiler failures as well.

## 8. Phase effects are executable evidence

An `EVAL-WHEN` form is classified by its position and the file compiler's processing mode. [`KernelSession.process`](../../../../../../apps/common-lisp/src/world/session.ts) expands the head of the form and preserves top-level processing through `PROGN` and the supported lexical grouping forms. In ordinary file mode the compiler prepares code for loading. In compile-time-too mode it must also evaluate the selected forms during compilation. A compile-only body with no load action is evaluated as code now. In a function body only `:EXECUTE` determines whether the contents execute. The [HyperSpec](https://www.lispworks.com/documentation/HyperSpec/Body/s_eval_w.htm) distinguishes those uses.

The [existing phase table](../../../../../../apps/common-lisp/test/phases.test.ts) tests every combination of the three situation flags. Retain it. The more useful new check is composition. The same file can contain a top-level event, invoke a macro whose expansion contains more top-level events, then install functions which only act when invoked. An ASDF decision to skip compilation or loading changes the expected history.

```text
cold build, observed in CTK and SBCL

compile SCHEMA       :SCHEMA-COMPILE
load SCHEMA          :SCHEMA-LOAD
compile CODEC        :CODEC
expand layout        :EXPAND
process expansion    :GENERATED-COMPILE
load CODEC           :CODEC  :GENERATED-LOAD
compile REPORT       :REPORT-COMPILE
load REPORT          :REPORT-LOAD
invoke SUMMARY       :RUN
```

[`02-schema.mjs`](../scripts/02-schema.mjs) requests the following sequence. Its input and output files reside in a disposable provider. A source edit retains the original timestamp to check the existing content-aware ASDF policy. [`02-reference.lisp`](../scripts/02-reference.lisp) instead builds in an independent SBCL process with `:FORCE T`. The SBCL observations establish the semantic packet and full cold phase order. They do not predict which files CTK should omit from a warm operation.

| Operation | Expected CTK compilations after the correction | Expected visible effects |
|---|---|---|
| Cold load | PACKAGE, SCHEMA, CODEC, REPORT | Entire history, version 1 |
| Unchanged load | None | Only `:RUN` |
| Edit schema version | SCHEMA, CODEC, REPORT | Entire history, version 2 |
| Change cents to `"default"` | CODEC, REPORT | From the first `:CODEC` onward, version 2 |
| Restore `"24"` | CODEC, REPORT | Same suffix and packet as the default width |

On the original strict CTK run the fallback history ended at `(:CODEC :EXPAND :GENERATED-COMPILE)`. No completed CODEC compile action was recorded. Restoring the explicit width returned the source to the previously installed version. The observed history contained only `:RUN`. This recovery says nothing about the rejected program's usability. The corrected build must compile, install and execute the fallback version itself before restoring the explicit form.

## 9. Implementation order and test cases

Begin with the common diagnostic boundary. Keep the compiler's output protocol and clients unchanged. Test the boundary with an empty and a nonempty handler chain. The empty case requires checking the final `NIL` tail. A loop that only examines nonempty handler groups would silently miss ordinary unhandled warnings. Preserve the existing outward muffle behavior, including the case in which the caller handles a warning after a local handler has declined.

1. Add focused direct tests next to [`compiler-interface.test.ts`](../../../../../../apps/common-lisp/test/compiler-interface.test.ts). Check the flags and that the returned function is callable. Exercise ordinary, named and nested compilation, a handled macro error, a locally muffled warning, a declined warning, exterior suppression, style warnings and a signal unrelated to warnings or errors.
2. Add corresponding file tests next to [`compile-file.test.ts`](../../../../../../apps/common-lisp/test/compile-file.test.ts). Exercise macro expansion and evaluation in `EVAL-WHEN (:COMPILE-TOPLEVEL)`. Verify primary output, flags and behavior after loading in a fresh session. Check the outer context after a nested compiler returns normally and after a nonlocal exit.
3. Change diagnostic ownership in `Conditions`. Check both toolkit modes, using the existing stress-collection fixtures to exercise temporary roots and dynamically bound handler chains. Verify that a new compilation begins with clear flags.
4. Switch the demonstrated source checks to the existing Lisp fault path. Use a handler around each compiler entry, run an `UNWIND-PROTECT` cleanup, compile corrected code, load it and call it in the same driver. Keep the existing error text with the source location where supplied. An unrelated host failure must remain visible to the embedding application.
5. Strengthen the ASDF experiment into an assertion-bearing regression test. Verify the exact phase sequence, successful strict fallback load, edit-dependent component lists and arithmetic packet. Cover CTK VM and native with toolkit checks off and on. The native test must establish native activity through an invocation difference around the actual generated functions. Reuse the fixture's real ASDF and explicit providers.
6. Verify fresh-file loading and the restored application. A previously compiled consumer should execute after its compiler session has been closed. Restore the system with its original provider and registry, observe the unchanged operation and edit the producer. Earlier CL-017 tests already exercise restoration of the ASDF service. Here the important difference is that compilation through a restored macro and its local handler must still produce a usable build.

Negative cases need carefully chosen assertions. The invalid generated expression is evidence about CTK's recovery path. Comparing SBCL's exact printed diagnostic, restarting the Lisp session or relying only on a Gate exit code would obscure that evidence. A nonzero API invocation count establishes execution on the requested backend. It is not a performance measurement.

## 10. Reproducing the evidence and reviewing the change

The ticket's [Gate configuration](../gate/62-diagnostics.ts) reuses the pinned system data and the CL-017 staging helper. The Node launcher runs the two check modes in separate processes. The source tree is private to each fixture and no ASDF configuration is installed globally. The following commands use the branch's original base and request only the experimental demands.

```sh
ticket=ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects
npm run -s gate -- link "$ticket/gate/62-diagnostics.ts"
npm run -s gate -- plan test --base 8df03f6
npm run -s gate -- test --base 8df03f6 --no-supersede \
  --suites cl/diagnostic-observe,cl/diagnostic-observe-sbcl,cl/diagnostic-schema-vm,cl/diagnostic-schema-native,cl/diagnostic-schema-sbcl
```

A result belongs to a particular experiment revision. `ttmp/` is an inert directory in [the repository configuration](../../../../../../.gate.d/02-data.ts). [Gate's tree index](../../../../../../tools/gate/cache.ts) removes those paths for fingerprinting. When only the SBCL driver changed, [r9286](../sources/01-reference.txt) shared the three earlier jobs from [r9282](../sources/01-expanded.txt). [The returned log](../sources/01-reference-sbcl.txt.gz) still showed `--script`. It could not establish the result of running the modified driver. The ticket now puts a SHA-256 digest of the exact staged scripts in its suite arguments in addition to declaring the permitted paths. The existing suite definition includes those arguments in its fingerprint. Inspect the command and data when judging a changed experiment.

The original [default-policy experiment](../scripts/02-schema.mjs) is available at commit `2b3b50b`. The strict version follows it in this branch. Compare the actual rows in the retained logs, then inspect the implementation and focused tests. At the milestone, request the configured application checkpoint against the same base and keep separate the Gate verdict, the observed compiler results and the independent SBCL reference.

## 11. Implementation and what the receipts prove

Two separate implementation commits expose the effect of each change. `af9b9ce` moved diagnostic accounting into the existing handler traversal. `9838d8e` changed the resolver and declaration checks to deliver Lisp faults. No new condition stack or backend-specific rule is involved. The [pre-change two-host observers](../sources/02-isolated.txt.gz) measured the original strict failure independently on x86-64 and AArch64. At the first commit, the [observer](../sources/03-observe.txt.gz) already measured clear flags for the handled parser error, while the malformed expansion still escaped to JavaScript. At the second commit the [CTK driver](../sources/04-compare-ctk.txt.gz) and [SBCL driver](../sources/04-compare-sbcl.txt.gz) both completed every packet comparison according to their respective policies.

The [diagnostic driver](../scripts/01-conditions.mjs) now checks each of its 32 ordered records per execution. That is the Cartesian product of two compiler entries and 16 inputs. A record contains the name of the entry and input, the product kind or condition, the returned flags if any and the handler events. The CTK driver no longer catches JavaScript exceptions for individual cases. Such an exception now fails the experiment.

The [focused tests](../sources/04-focused.txt.gz) add three obligations that the packet table alone cannot establish.

- A locally recovered error produces a callable function. A condition raised by an exterior handler after receiving an outward style warning cannot upgrade that compiler's result to a failure.
- A nonlocal exit runs the protected cleanup before reaching the `PROGRAM-ERROR` clause. An enclosing compiler continues to classify its own diagnostics. Corrected files can be compiled and loaded without restarting the driver.
- An exception from a JavaScript `onCompile` subscriber stays visible to the embedding application, even when Lisp places an `ERROR` handler around `COMPILE-FILE`.

### From a successful action to an executable artifact

The [system test](../scripts/02-schema.mjs) records the output pathname of each successful ASDF `COMPILE-OP`. Later compilations of the same component replace that component's output in the observation map. After the final explicit width has been restored, the test saves the session, closes it and opens a fresh session against the same private provider. It loads each recorded artifact in ASDF's observed component order. The following history contains load-time effects and the application call.

```text
(:SCHEMA-LOAD :CODEC :GENERATED-LOAD :REPORT-LOAD :RUN)
```

A second sequence starts by restoring the saved session. The restoration callback reconnects the original provider, registry, artifact revision and backend. The first unchanged operation executes the already installed report. The next edit uses the restored macro to compile the fallback declaration. The third operation changes the producer version to 3 while preserving the fallback. Each submission tests the exact output packet, the whole history and the completed compilation list.

| Operation | Completed compilations | Phase result |
|---|---|---|
| Load emitted files in a fresh session | No compilation request | Only load and call effects |
| Load the unchanged restored system | None | `(:RUN)` |
| Compile `"default"` through the restored macro | CODEC, REPORT | From the first `:CODEC` through `:RUN` |
| Change the producer version to 3 | SCHEMA, CODEC, REPORT | Full history, each encoded value one larger |

The [SBCL driver](../scripts/02-reference.lisp) forces a fresh build at each listed source step. Comparing the resulting packets checks the arithmetic across implementations. The JavaScript test separately computes the expected words using unsigned field positions and `BigInt` shifts. It also enters the two generated functions directly at the largest legal field values. With all payload bits set, the encoded record must be

```text
(2^51 − 2^8) + version
```

Bits 8 through 50 are the sum of 16 invoice bits, 3 priority bits and 24 amount bits. A successful decoder returns three separate Lisp values, each identical to the corresponding input.

### Establishing which backend ran

A nonzero global invocation count is ambiguous if a test enters the application through another compiled Lisp expression. The counter could have increased while evaluating that expression or booting the library. The system test uses [`KernelSession.call`](../../../../../../apps/common-lisp/src/world/session.ts) to enter each named function directly. The session's package and symbol tables already contain the names from the installed files. Looking up a name and observing the counter require no compilation.

```ts
const pkg = session.world.package('RECEIPT-WIRE')
const functionName = pkg.intern('PACKET')
const fields = [65535n, 7n, 16777215n].map(n => session.world.heap.integer(n))
const before = session.describe().native.invocations
const encoded = session.call(functionName, ...fields)
const calls = session.describe().native.invocations - before
```

The assertion is zero native invocations on the VM and a positive difference on the native backend, separately for `PACKET`, `UNPACK` and `SUMMARY`. A difference includes any callees reached during the direct call. The test does not freeze an invocation count, the generated assembly or the number of internal regions. ASDF boot uses the VM before the initial backend selection. During image restoration the host selects the requested backend before reconnecting saved programs.

## 12. Two-host verification

The implementation reached [Gate checkpoint r9476](../sources/06-checkpoint.txt) on submitted tree `373ddf0034220a0a`. The full checkpoint selected 15 demands and expanded them into 372 items. Gate ran every item with no previous or shared results. Both the Common Lisp application and the dependent workbench passed their TypeScript checks. Common Lisp passed 802 tests in each mode on each architecture. The workbench passed 56 tests in each mode on x86-64. Item counts are units of scheduling, while the application counts are test cases.

The following table links every job specific to this ticket. A CTK job runs once with toolkit checks off and once with checks on. The independent SBCL measurements run on x86-64. The focused suite includes tests already exercised by the application suite, so its 65 cases are not additional unique application tests.

| Experiment | x86-64 | AArch64 | Unit observed per mode or reference run |
|---|---|---|---|
| Compiler and condition tests | [j9482](../sources/06-remote-focused-x64.txt.gz) | [j9483](../sources/06-remote-focused-arm64.txt.gz) | 65 passed tests |
| CTK compiler returns and conditions | [j9484](../sources/06-remote-observe-x64.txt.gz) | [j9485](../sources/06-remote-observe-arm64.txt.gz) | 32 checked packets |
| SBCL compiler returns and conditions | [j9486](../sources/06-remote-observe-sbcl-x64.txt.gz) | Not scheduled | 32 checked packets |
| VM receipts | [j9487](../sources/06-remote-schema-vm-x64.txt.gz) | [j9488](../sources/06-remote-schema-vm-arm64.txt.gz) | 9 sets of direct calls and histories |
| Native receipts | [j9489](../sources/06-remote-schema-native-x64.txt.gz) | [j9490](../sources/06-remote-schema-native-arm64.txt.gz) | 9 sets of direct calls and histories |
| SBCL receipts | [j9491](../sources/06-remote-schema-sbcl-x64.txt.gz) | Not scheduled | 5 forced builds, packets and histories |

On both native targets the logged differences around `PACKET`, `UNPACK` and `SUMMARY` were 20, 10 and 199 in every phase in both modes. On both VM targets each corresponding difference was zero. These measurements establish which kind of execution was active. They measure neither latency nor throughput.

The [counting script](../scripts/03-observations.sh) reads the ten archived job logs without executing any application code. It reproduces [the observations](../sources/06-observations.txt), where counts cover the complete job and therefore combine the two CTK modes. To inspect the end of the native build, use the commands below from the ticket directory. Each target should show two occurrences of the restored load with no compilation, two fallback edits and two version 3 edits. The final version is represented by a first encoded value of 28,002,366,467.

```sh
bash scripts/03-observations.sh | cmp - sources/06-observations.txt
for log in sources/06-remote-schema-native-*.txt.gz
do
  gzip -dc "$log" | grep -E 'CTK (restored|next-version)'
done
```

For the full configured check, link the ticket as in section 10 and request `npm run -s gate -- checkpoint --base 8df03f6 --no-supersede` from the original ticket branch. The checked-in experiment is in `243a2c4`. The recorded checkpoint names its submitted content tree separately from the current worktree and reports that the shared Gate scheduler and executor had a different revision from the local tool sources. Keep the source tree, experiment identities and actual job records together when comparing a later run.

### Later

- Native disassembly and linking generated machine instructions to source spans belong to a tooling review. They do not affect the Lisp diagnostic flags.
- New compiler warnings for undefined functions, style and type analysis require a warning policy and measured false-positive rates. This ticket addresses ownership of already signaled conditions.
- A deferred-warning queue for `WITH-COMPILATION-UNIT` needs an actual deferred compiler action. CTK presently has none.
- A broader audit of malformed forms outside the demonstrated resolver and declaration checks needs separate examples and recovery decisions.
