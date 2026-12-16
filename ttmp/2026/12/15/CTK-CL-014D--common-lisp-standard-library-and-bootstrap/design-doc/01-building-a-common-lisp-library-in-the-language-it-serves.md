---
Title: Building a Common Lisp library in the language it serves
Ticket: CTK-CL-014D
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/callbacks.ts
      Note: Predicates, mapping and function cells
    - Path: repo://apps/common-lisp/src/world/expand.ts
      Note: |-
        Compiler and ordinary macros
        Syntax and macro hooks
    - Path: repo://apps/common-lisp/src/world/library.ts
      Note: Ordered compilation and checked definition roles
    - Path: repo://apps/common-lisp/src/world/list-sets.ts
      Note: Existing owners for set and alist operations
    - Path: repo://apps/common-lisp/src/world/loop-plan.ts
      Note: Iteration plan before ordinary lowering
    - Path: repo://apps/common-lisp/src/world/names.ts
      Note: Inventory of external names
    - Path: repo://apps/common-lisp/src/world/places.ts
      Note: Ordered generalized assignment
    - Path: repo://apps/common-lisp/src/world/session.ts
      Note: |-
        Compilation and load processing
        Separate compile and load environments
    - Path: repo://apps/common-lisp/src/world/structures.ts
      Note: Nominal layout identity
    - Path: repo://apps/common-lisp/src/world/unit.ts
      Note: |-
        Relocatable Core and literal identities
        Capture and link portable literal references
    - Path: repo://ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/scripts/02-module.mjs
      Note: Independent package and macro experiment
    - Path: repo://ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/sources/01-before.tsv
      Note: Baseline roles
    - Path: repo://ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/sources/40-coverage.tsv
      Note: Reviewed union after the library
    - Path: repo://ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/sources/cl-library-graph.csv
      Note: Controlled startup comparison
ExternalSources: []
Summary: Build and qualify an ordered Lisp library with control macros, LOOP, trees, structures and load-time values.
LastUpdated: 2026-12-15T10:04:47.85802769-05:00
WhatFor: Prepare a reviewed design for the Common Lisp implementation roadmap.
WhenToUse: Before starting implementation, recheck the proposed interfaces against the preceding tickets.
---

# Building a Common Lisp library in the language it serves

The standard library supplies the language operations available when a programmer starts a session. Bootstrap is the ordered computation that makes those definitions available. A function can call another function whose definition will be loaded later. A macro used in a function body must already be usable when the compiler expands that body. That difference determines how much of the library can be written in Lisp.

Consider the following acceptance example for the completed library.

```lisp
(defun scan (xs)
  (loop for x in xs
        for i from 0
        when (oddp x) collect (cons i x) into hits
        sum x into total
        finally (return (values hits total))))

(scan '(3 4 5))
;; => ((0 . 3) (2 . 5)) and 12
```

LOOP is a macro. It receives syntax, including the symbol XS, before SCAN has any runtime arguments. The macro must translate that syntax to executable control flow. During each call to SCAN, the generated program walks the caller's list, binds the current element and index, updates two accumulators and ultimately returns two values. No execution of the loop body is needed to compile SCAN.

## Domain and evidence

This initial guide uses `ca43b40` as its source baseline. The goal is the standard control, iteration, cons, set, tree, association-list, structure and supporting library layer over the live compiler. Include simple and extended LOOP, declarations, destructuring, generalized places, multiple values, dynamic conditions and all standard iteration sources supplied by CL-014A/B. Include DEFSTRUCT, installation of generated accessors and constructors, and the outstanding LOAD-TIME-VALUE support needed by compiled libraries. Cover proper, dotted, shared and circular lists where each operation admits them.

Build and execute trusted library sources synchronously using the same syntax and machine as user code. CL-013 owns handlers, restarts, debugger policies and PROGV. CL-014 through CL-014C own arithmetic, sequence storage, packages, types, tables and streams. This ticket must close gaps in those interfaces when the library needs them. Record the responsible owner for each residual standard symbol, including those assigned to CL-015 and CL-017.

The revision's `apps/common-lisp/src/world/names.ts` contains 978 distinct external names obtained from SBCL. World exports all of them while constructing the COMMON-LISP package. Therefore finding LOOP with FIND-SYMBOL demonstrates package visibility alone. The [CL-012 observation ledger](../../CTK-CL-012--common-lisp-macro-expansion-and-compilation-phases/sources/oracle-summary.txt) records 800 matches on 800 reviewed forms. It does not establish that all standard library definitions exist.

The first implementation artifact should classify public definitions. Build the ledger in the ticket from the standard names, current bindings and an audited list of operator roles. A name may have more than one row. For example, LIST can be both a type and a callable constructor. Treat declarations, lambda-list keywords and special operators as their own roles. For each function or macro check the **installed** cell, then execute a reviewed case. Link each row to its definition source, evidence and any residual test family. Include setters identified by function names of the form `(setf accessor)`.

## How startup works today

Read these files relative to `apps/common-lisp/src/world/`. Words are Lisp values represented by bigints. A symbol has distinct storage cells for a variable, a function and expansion metadata. The machine resolves a global call through the current cell, so redefining a function can affect a previously compiled caller.

| File and API | What the library needs |
|---|---|
| `world.ts`, `World.cl`, `LispSymbol.function` and `macro` | Install definitions on the correct package identity. The same spelling interned in another package is a different symbol. |
| `machine.ts`, `Machine.install` and `call` | Install operations requiring direct VM or resource access. Invoke Lisp predicates under the active dynamic bindings and unwind records. |
| `primitives.ts`, `callbacks.ts`, `place-primitives.ts` | Existing list primitives, the six MAPCAR family operations, ADJOIN, property lists and mutable places. Reuse these or move a definition once. |
| `expand.ts`, `MacroRuntime` and `Expansion` | Enter a Lisp expander with the complete call and its lexical environment. Preserve the ordinary macro expansion trace. |
| `pattern.ts` and `places.ts` | Reuse the binding plan and five-value place protocol for new macros. |
| `resolve.ts`, `analyze.ts` and `bytecode.ts` | Resolve generated variables and exits into Core, the application's typed semantic representation. Verify Core before emitting machine instructions. |
| `session.ts`, `Session.compile/load` and `unit.ts` | Compile forms in order. A CompiledFile stores Core and relocatable literal descriptions for a fresh world. |

The compiler already supports LET, LET*, BLOCK, RETURN-FROM, TAGBODY, GO and multiple-value control. A BLOCK names a destination and accepts a complete sequence of result values. A TAGBODY contains statements and labels. GO transfers to a visible label without returning a result to the calling expression. These operations suffice to implement most iteration macros.

## Build one ordered library

Propose Lisp files in `apps/common-lisp/lib/` and an internal `src/world/library.ts` manifest. Each entry carries a stable module name, a source filename, earlier modules required during expansion and definitions it provides. Maintain source order within each file. Reject missing expansion dependencies and cycles when constructing the manifest. Do not model every function call as a compilation dependency. Ordinary mutually recursive global functions need to exist before first execution.

```text
World + Machine + MacroRuntime
       |
   primitive operations and condition support
       |
   basic binding/control forms and cons helpers
       |
   list, tree, set and structure definitions
       |
   iteration helpers and LOOP expander
       |
   remaining library definitions
       |
   verify installed definitions, enter user package
```

An all-TypeScript library would avoid bootstrapping Lisp macros, but each new binding form would have to reproduce the expander's scope and callback behavior. Prefer Lisp for transformations and algorithms. Retain a host operation when it needs private machine state, storage or host capabilities. Existing operations such as ADJOIN must have one effective owner after migration. If a bootstrap definition is replaced by a Lisp implementation, remove the superseded body and correct the manifest dependency that required it.

Propose a small build step to generate a TypeScript source table from the ordered Lisp files. Store exact source text, logical filenames and a content identity. Check that regeneration produces the committed table when the app is tested. Include the Lisp files and generator in the Gate input declaration. Embedding source avoids opening the filesystem whenever a new Session is constructed. The files remain the human-maintained inputs. Generated host data is a packaging detail.

```text
prepare library with an internal session containing only primitives:
    establish package and readtable for library compilation
    for module in dependency order:
        compile module using normal top-level processing
            process EVAL-WHEN and required definitions as forms arrive
        retain its relocatable CompiledFile
    publish the complete ordered list only after success

start ordinary session:
    construct independent world, machine and macro runtime
    install condition, type, sequence and stream services
    instantiate each prepared file in this world in order
    restore the user package and the public initial dynamic state
    check required definitions before accepting user input
```

For example, the LOOP expander might call CTK::PARSE-LOOP while compiling SCAN. Put PARSE-LOOP in an earlier file under an EVAL-WHEN that includes :COMPILE-TOPLEVEL and :LOAD-TOPLEVEL. The first situation installs it in the compilation world, and the second supplies it to a fresh user world that will compile more loops. In the library's trusted definition context, explicitly target the existing CL:LOOP symbol. Keep helper names in CTK. Establish the defining packages before reading or relocating files containing those references, and restore the caller's package afterward.

The internal compiler must not recursively request the library it is preparing. Split construction of the existing Session services from the public startup step. Keep that separation private. Use the same Session processing methods in both phases. Preparation should work without an external file provider. Do not install a complete application into the compiler session to supply one needed helper. Place that helper before use and provide it in the correct EVAL-WHEN situations. Verify that an expander can call a previously defined helper even when a fresh consumer sees only the compiled files.

Provide normal callers one default library and extend through ordinary user modules. An optional passive description can expose module names, content identities and ownership without executing initialization again.

```ts
const session = new Session()
session.evaluate("(loop for i below 4 sum i)")
const user = session.compile("(defun count-odd (xs) (loop for x in xs count (oddp x)))")
session.load(user)
session.describe()  // proposed library metadata, no compilation or execution
```

Use the existing CompiledFile format for in-process reuse. It is documented in `unit.ts` as independent of the source heap. Process-local sharing is valid only for artifacts compiled against the same primitive ABI, language feature set, reader configuration and source table. Never share live Lisp cells, closures, function identities or mutable literal instances across worlds.

### A missing load-time operation

[LOAD-TIME-VALUE](https://www.lispworks.com/documentation/HyperSpec/Body/s_ld_tim.htm) evaluates an initializer in a null lexical environment and contributes its primary value to compiled code. For `(defun cache () (load-time-value (list :ready)))` successive calls to CACHE in the same loaded definition must observe the same list. Separate loads must initialize their own mutable lists. Treat the read-only flag as permission to share immutable data. Initially keep each source site distinct.

Introduce a unit-level initializer table. During resolution, assign each occurrence a site, compile its initializer under the designated empty lexical scope and replace the expression with a reference to the site's value. The standard leaves the relative order with other top-level forms to the implementation. Choose to keep the list of initializers at its consumer's position in file order so earlier top-level effects are visible. Give nested sites a dependency order. During instantiation, run each initializer through the existing machine, retain the primary value or NIL in a traced slot, then resolve the consumer's literal references to those words. Keep values live through any intermediate allocations before the consumer's literal pool owns them. The Lisp COMPILE function evaluates the initializer during compilation. For immediate EVAL through this compiler, use the same once-per-compilation choice, with no access to the surrounding lexical bindings. The host Session.compile API models file compilation and therefore delays execution until load.

A captured host Word cannot encode this operation in a file. Coordinate the slot-reference variant, initializer Core and read-only metadata with CL-017's artifact format. Include the new references in verification and reject an unresolved site before execution. Test fresh worlds, two loads in the same world and collection between initialization and first call.

## Control macros as ordinary expansions

Start with [DO and DO*](https://www.lispworks.com/documentation/HyperSpec/Body/m_do_do.htm). DO initializes its variables in parallel and evaluates every supplied step against the old bindings before writing new values. DO* performs those operations sequentially. A missing step leaves the binding unchanged. DO tests for termination before the first body execution. Use fresh symbols for every generated label and temporary.

```lisp
(do ((a 1 b) (b 2 a) (n 1 (1- n)))
    ((zerop n) (values a b)))
;; DO returns 2 and 1. Changing only DO to DO* returns 2 and 2.
```

```text
build_do(variables, done, results, declarations, body, sequential):
    choose LET* and SETQ when sequential, otherwise LET and PSETQ
    emit an implicit BLOCK named NIL
    bind the initial values and preserve declarations
    emit TAGBODY containing
        fresh top label
        if done, RETURN-FROM NIL with PROGN of results
        body statements and user labels
        assignments for variables with step expressions
        GO to top
```

[PROG and PROG*](https://www.lispworks.com/documentation/HyperSpec/Body/m_prog_.htm) reuse the bindings and implicit block but allow fallthrough to NIL. [DOLIST](https://www.lispworks.com/documentation/HyperSpec/Body/m_dolist.htm) binds the variable to NIL for the result expression. [DOTIMES](https://www.lispworks.com/documentation/HyperSpec/Body/m_dotime.htm) evaluates its count once and exposes the final counter when it evaluates the result. Check a negative count. Preserve zero values and multiple values in results. Test GO across inner LETs and a RETURN crossing UNWIND-PROTECT.

For [CASE, ECASE and CCASE](https://www.lispworks.com/documentation/HyperSpec/Body/m_case_.htm) evaluate the key once per selection. In the correctable form, expand the place once using GET-SETF-EXPANSION. Bind its temporary forms in order. Test the reader result and, on failure, offer the CL-013 STORE-VALUE restart. The restart calls the writer with the supplied replacement and retries selection. A place such as `(aref vector (incf index))` must not increment INDEX a second time. Do the corresponding work for TYPECASE variants using CL-014B's TYPEP. Audit ASSERT and CHECK-TYPE against the same restart protocol.

## Compiling extended LOOP

The [LOOP grammar](https://www.lispworks.com/documentation/HyperSpec/Body/m_loop.htm) includes keyword positions that are local to LOOP. Recognize those words by their symbol names at grammar positions. Preserve all user variable, function, tag and type identities. The simple form repeatedly executes compound forms. The extended form has declarations, iteration sources, tests, accumulators, conditionals and final actions. A source rewriter that scans for keywords everywhere will misinterpret forms embedded in a DO clause.

Use a compact clause representation local to the Lisp expander. The parser records source order and validates clause nesting. The next pass allocates fresh state for each iteration source and each compatible accumulation target. Lower to existing source forms. The resolver then performs all normal binding, capture and control checks. The clause representation is useful for diagnostic tests and can be discarded after expansion.

```text
scan example
    drivers        In(x, xs), Arithmetic(i, from=0)
    body           When(oddp x, Collect((cons i x), hits))
                   Sum(x, total)
    final          Return(Values(hits, total))

iteration          x      i      hits                    total
first              3      0      ((0 . 3))               3
second             4      1      ((0 . 3))               7
third              5      2      ((0 . 3) (2 . 5))      12
end                no next element, run final forms
```

In SCAN, the first successful collection installs one cell as both the head and last cell of HITS. The second collection links a cell after that last cell and advances the private reference. The public value of HITS stays in source order throughout the loop. Exhaustion enters FINALLY. There the explicit RETURN sends both values to the loop's implicit NIL block.

Preserve [expansion order](https://www.lispworks.com/documentation/HyperSpec/Body/06_aad.htm). Initializers and bounds run once where specified and in source order. WITH groups joined by AND bind in parallel. FOR groups joined by AND must compute their simultaneous steps from the preceding state. Separate groups follow their specified order. Keep termination checks attached to the driver or body clause that owns them. Moving all tests to the top can skip an earlier side effect.

- Support arithmetic bounds in either direction, IN, ON, ACROSS, assignment with THEN, and iteration over package symbols and hash-table entries. Reuse CL-014A's sequence access and CL-014B's iterator protocols. FOR destructuring has LOOP-specific rules including ignored positions. Reusing DESTRUCTURING-BIND without checking those rules would change matching.
- Compile IF, WHEN, UNLESS, ELSE, AND, END and IT with explicit nesting. IT receives the test's actual value. Tests such as WHILE, UNTIL and REPEAT differ from result-producing ALWAYS, NEVER and THEREIS.
- Group COLLECT, APPEND and NCONC with compatible destinations. Use a private last-cell reference for ordered accumulation. Copy list contributions where APPEND requires non-destructive behavior. SUM, COUNT, MAXIMIZE and MINIMIZE require their own default and empty-input rules. A named INTO value is available to following clauses.
- Implement [LOOP-FINISH](https://www.lispworks.com/documentation/HyperSpec/Body/m_loop_f.htm) as a local macro reaching the finalization label. Natural exhaustion and LOOP-FINISH run FINALLY. A direct RETURN-FROM exits its block immediately. Use the requested block name for NAMED.

## Lists, sets, trees and structures

Use a forward traversal for each linear search. Nested membership searches for two sets may require a traversal of the second list for each entry of the first. MEMBER returns the original matching tail. ASSOC returns the original pair and skips NIL entries. [ADJOIN](https://www.lispworks.com/documentation/HyperSpec/Body/f_adjoin.htm) applies its key function to the item as well as the list elements. MEMBER applies it to the elements. Preserve the distinction when reusing comparison helpers. Predicate calls consume only the primary value. Capture temporary results across calls and let active Lisp transfers propagate normally.

Implement set families, including [UNION and NUNION](https://www.lispworks.com/documentation/HyperSpec/Body/f_unionc.htm), with explicit traversal first. A hash index cannot replace an arbitrary Lisp equality predicate. Check set contents under the chosen predicate and mutation permissions without imposing a particular order. Use [LDIFF and TAILP](https://www.lispworks.com/documentation/HyperSpec/Body/f_ldiffc.htm) to test shared and dotted tails. For recursive tree substitution, consider [SUBST](https://www.lispworks.com/documentation/HyperSpec/Body/f_substc.htm) and [SUBLIS](https://www.lispworks.com/documentation/HyperSpec/Body/f_sublis.htm) at the root and each subtree, including dotted terminal atoms. A deep tree should use an explicit work list or the VM's frame stack. Do not flatten a cons tree into an array of elements.

[DEFSTRUCT](https://www.lispworks.com/documentation/HyperSpec/Body/m_defstr.htm) needs a structure descriptor with ordered slot definitions, inclusion, default expressions and generated names. Implement ordinary and positional constructors, predicates, copier, custom prefixes, read-only slots, :INCLUDE, printing options and typed list/vector representations with :NAMED and :INITIAL-OFFSET. An ordinary structure has a nominal structure class registered in the type service. The typed sequence representations use their actual sequence class. A reader and SETF writer share one slot index. Preserve evaluation of defaults in constructor scope, avoid a writer for a read-only slot and reuse array representation choices. Coordinate #S reading and readable output with CL-014C. Encode supported structure literals by their package-qualified descriptor name, slot-layout signature and relocatable fields in `unit.ts`. At load time resolve the descriptor in the target world, verify the layout and reserve literal slots before filling references. This preserves sharing without serializing the source world's class Word. CL-015 must adopt the ordinary class identity when adding generic dispatch.

## Implementation and measurement

1. Recompute the symbol-role ledger. Locate missing compile-time helpers and runtime primitives. Add a bootstrap test that records which provider supplied each required definition in two independent worlds.
2. Add manifest generation and cold construction. Compile the first dependency pair, where one file defines a macro and the next uses it. Change a helper in one session, reload a user module and verify the other world is unaffected.
3. Add load-time slots and verification. Exercise the CACHE example under forced collection. Extend `apps/common-lisp/test/unit.test.ts` and `phases.test.ts`. Check earlier file effects, nested initialization and identity after reloading.
4. Add elementary control, sequence-independent list helpers, set/tree functions and structures, then the full LOOP translator. Compare accepted programs with SBCL through Gate. Verify every result, original-tail identity, call order where defined, condition class and cleanup effects. Keep destructive and ordinary operations as distinct test families.
5. Extend the reviewed upstream selection following `apps/common-lisp/test/ANSI.md`. Record the pinned identifier, explicit inputs, helpers, unsupported cases and mismatches. Run the app in both toolkit modes and the reached checkpoint on both architectures.

Measure source compilation per fresh session against instantiation of the prepared CompiledFile list using the same library and caller corpus. The first choice has the least infrastructure. Prepared units should earn their storage by reducing repeated work. Use the Gate timing protocol for startup, first useful call, peak heap usage and retained library size. Report cold and repeated runs separately and include the cost of compiling the first shared copy. Keep one production startup path after comparing them. No startup improvement is established by the symbol count.

### Review checklist from the initial design

Inspect the CL-013 restart surface, CL-014B iterator and type services, CL-014C printer bootstrap, CL-012 unit literal variants and RET3 control decisions. Determine which operations have already migrated to Lisp. Confirm the supported source packaging mechanism and the required feature identity of precompiled units.

## Design review on the integrated streams tree

The implementation starts from `6ee5053`. The earlier strategy explains the language. This section fixes the actual interfaces and owners after CL-014A through CL-014C. The current application has a live bytecode compiler, a few guarded specializations and an independent compiler for a closed subset. Work in `apps/common-lisp/src/world/` unless a path says otherwise. A user creates a live `Session`. A `World` on its own remains useful for passive reading, lookup and compilation of bootstrap syntax.

The supported input is trusted, well-formed Common Lisp source in the live compiler's value and storage domains. Include simple and extended LOOP, all seven FOR families, macro expansion in lexical environments, ordinary and sequence-backed structures, the list/association/tree operations below, and the CL-012 file and immediate compilation paths. The type service, numeric representation, dynamic condition handling, stream providers and source syntax are those of the preceding tickets. A file here means a relocatable object held in memory. Only the build step reads the library's source directory. The default Session must still start with no file provider and no authority for `#.`. For a deliberately malformed input cited by a test, report the problem at the operation that encounters it and include the offending clause or name.

### Measurements before changing the implementation

The baseline [package-role program](../scripts/01-roles.mjs) reads [an SBCL observation](../scripts/01-roles.lisp), checks its set of external names against `names.ts`, and visits the corresponding symbols in a fresh Session. It checks the value, function, macro and writer cells separately. The role table also records type names, classes identified by the reference, declaration names, lambda-list keywords and context-dependent names. Those rows identify vocabulary. They do not assert that every object or predicate is present. [The table](../sources/01-before.tsv) is reproducible using the Gate suite `cl/library-roles`. On tree `66d94945d07d8fe0` it established these observations.

| Reference role | Observed in the starting session | Missing or unbound | How to interpret it |
|---|---:|---:|---|
| Function | 554 | 82 | A function cell contains a callable value. A test must check the arguments and results. |
| Macro | 60 | 31 | Some operators already compile despite lacking a macro cell. Other names denote locally available operations. |
| Special operator | 25 | 0 | Recognition by SPECIAL-OPERATOR-P alone says nothing about resolution. |
| Variable | 34 | 20 | A REPL variable need not have a value in a newly created evaluator. |
| Constant | 56 | 6 | Several absent constants describe concrete machine limits. |
| SETF function | 62 | 3 | The reference host can implement a place with a private writer even if the standard does not require a writer function. |

Three observations guide the changes.

1. `(values (fboundp 'and) (not (null (macro-function 'and))) (and 1 2))` produced NIL, NIL and 2. The resolver has its own lowering for AND. The expander must provide a real transformation visible to MACROEXPAND-1 and the expansion hook. The same audit applies to OR, COND, LAMBDA, PROG1, PROG2, MULTIPLE-VALUE-BIND, DEFUN, DEFVAR and DEFPARAMETER. Preserve the direct representation in Core when it carries meaningful information, such as a named function or simultaneous packet binding. A private compiler operator is appropriate for such a primitive. Prefer expanding simple control constructs to existing standard forms. Remove the superseded lowering once the expander owns the rule. A fake macro entry returning the original expression would break recursive expansion.
2. `(special-operator-p 'load-time-value)` returned T while the corresponding expression had no resolver case. The SBCL [probe](../sources/01-before.txt) compiled a function whose one initializer increments a count, returns a list and supplies a second value. The count was one before calling the function, repeated calls returned the identical list and the packet contained just that list. An installed name is insufficient evidence for phase behavior.
3. A function named TREE-EQUAL is already available. Its default comparison does not establish the keyword contract. Check the callback direction, the effect of a supplied predicate on identical leaves, handling of a dotted tail and nonlocal transfer. Similar review is required for names that the new library depends on even when these are marked bound.

There are implementation-dependent rows. In particular, LOOP-FINISH, PPRINT-POP and PPRINT-EXIT-IF-LIST-EXHAUSTED have lexical uses. CALL-NEXT-METHOD and NEXT-METHOD-P are method-local functions. Evaluate each in its intended environment. A global placeholder would give a misleading inventory. Record the owning ticket or module and at least one executed witness per delivered role. Keep name visibility, a role binding, a successful example and independent upstream comparisons as separate columns. Count an untested role as untested.

### Reuse map

| Work | Read this code first | Change |
|---|---|---|
| Arithmetic, lists and strings | `primitives.ts`, `callbacks.ts`, `selection.ts`, `list-sets.ts`, `sequences.ts`, `strings.ts` | Keep existing list primitives, mapping operations and selection machinery. Add missing functions and the three string trims. |
| Binding and control | `expand.ts`, `syntax.ts`, `environment.ts`, `resolve.ts` | Keep PROG, DOLIST and DOTIMES. Provide the missing public transformations and reuse binding analysis. |
| Correctable cases | `type-operators.ts`, `places.ts`, `recovery-macros.ts` | Share the place and STORE-VALUE protocol with CTYPECASE. Add ECASE and CCASE. Preserve CASE and TYPECASE behavior. |
| LOOP drivers | `hash-tables.ts`, `package-macros.ts`, `arrays.ts` | Emit the existing iterator and active sequence operations. |
| Structures | `condition-classes.ts`, `types.ts`, `world.ts` | Reuse the type hierarchy, lifetime rules and source definition phases. Keep class identity usable by CL-015. |
| Structure input and output | `read.ts`, `reader.ts`, `printer.ts`, `output.ts` | Finish the existing `#S` dispatch. Preserve suppression, recursive labels, shared identity and the selected stream. |
| File and evaluation modes | `session.ts`, `unit.ts`, `bytecode.ts`, `machine.ts` | Extend linking at the unit boundary. Every evaluation still goes through the same bytecode and machine. |

### An actual bootstrap dependency

The first version of [the two-module probe](../scripts/02-module.mjs) made CTK the current package. It failed at `helpers.lisp:20: unbound function DEFUN`. CTK is an implementation package with its own symbol namespace. In that package the unqualified name DEFUN was a different symbol. Moving to the package below fixed the failure. Preserve the distinction between the name of a private helper and the name of a standard public operation.

```lisp
(defpackage #:ctk.library (:use #:cl))
(in-package #:ctk.library)
(defun adjust (x) (1+ x))
(defmacro next (x) (list 'adjust x))

;; In a separate client file, compiled after the first was loaded.
(in-package #:common-lisp-user)
(defun scan (x) (ctk.library::next x))
```

The helper file produced four units and 25 literals. The client produced two units and six literals. After closing the compiler and collecting its heap, loading both artifacts allocated 22 objects in each test session. A collection retained seven additional objects using 17 words. With forced collection the observation included 23 collections rather than one. In both worlds SCAN called on 5 returned 6. Redefining the helper to subtract one changed the answer to 4. These are allocation and identity measurements for the probe, **not an estimate of the complete library's cost**. See [the captured result](../sources/02-module.txt).

Use `CTK.LIBRARY` for private Lisp definitions, with a single package definition loaded before the other modules. Use CL symbols for the standard functions. A separate package avoids interning private parameters in the public CL package or in the caller's CL-USER namespace. The package definition is part of the ordered artifact, so its name exists before the loader resolves a literal referring to it. Restore the caller's package and readtable after each file.

### Packaging and initialization

Keep the editable sources in `apps/common-lisp/lib/`. The host program that generates the source table belongs in `apps/common-lisp/scripts/` because it is part of the application build. The ticket owns experiments, upstream audit scripts and timings. The packaging probe exercised Node's SHA-256 function and a JSON round trip on both files. Store the exact text, logical path, digest and declared dependencies in one deterministic module. Test regeneration against the source files. Include these files in the affected Gate input list.

The application already has a loader. Keep one ordered list of modules and validate earlier dependencies and declared names. It is sufficient to reject a dependency on a name not encountered yet when walking this authored order. A general scheduling engine would add no value to a library with a fixed order. The module declarations should distinguish an expansion dependency from a global call resolved later. Put an actual use of a macro or helper in a later source. Do not add an empty file to satisfy the graph.

```mermaid
flowchart TD
    A["Reviewed Lisp files"] --> B["Source text and metadata"]
    B --> C["Compiler session with host primitives"]
    C --> D["Compile one module"]
    D --> E["Load in compiler namespace"]
    E --> D
    D --> F["Ordered CompiledFile list"]
    F --> G["Link in world A"]
    F --> H["Link in world B"]
    G --> I["Definitions and mutable data A"]
    H --> J["Definitions and mutable data B"]
```

An internal session layer installs the current machine, reader, macros, streams and conditions. The public Session adds library installation. This is sufficient to break the recursive startup dependency. Keep the base layer internal. Building the prepared files once per loaded application module is safe if only their portable literal and code descriptions escape. A source change creates a new generated module. A later persisted cache will require an ABI and feature identity as well.

Start with eager loading of the prepared files. This is the simplest design with ordinary file semantics and real visible cells. Measure the number of allocations in the initial compiler and in the target. Prior qualification creates thousands of fresh Sessions and the stress mode collects before each allocation. If eager linking has a material measured cost, separate the binding of a pure function definition from materialization of its code. `Cell` already distinguishes an unforced host thunk from a word in its tracing rules. A deferred definition must preserve the semantics of an immediate redefinition or FMAKUNBOUND, and may not rerun package setup or top-level effects. Do not leave two production modes or offer a user option to work around an expensive library.

```text
prepare(modules)
    create the internal compiler with its initial package and standard syntax
    for each module in order
        check expansion dependencies
        unit = compiler.compile(exact source, logical file)
        compiler.load(unit)
        check declared macro and function cells
        append unit and detached metadata
    close compiler
    return descriptions and units

start(target)
    install the runtime services in the target
    obtain the prepared artifacts for this application
    link them with the target's ordinary file loader
    expose a passive description of the installed modules
```

`Session.describe()` should allow inspection without expanding another form. Tests for pruning that previously assumed an initially empty collection of compiled programs must measure the change from the current session's collected baseline. The original assertions about the extra program retained by a closure and its release still apply.

### A single representation of load-time evaluation

Source expansion already assigns an occurrence to each expression. Resolution under `ExpansionContext` may use a callback to compile the initializer for a LOAD-TIME-VALUE expression. The callback receives the initializer occurrence and the literal read-only flag. It creates a new `Environment` and recursively invokes the same compiler, with the same capability for nested sites. A fresh lexical scope means a local variable, function, tag or symbol macro of the consumer is unavailable to the initializer. Global definitions and the dynamic environment still matter. The flag permits coalescing read-only results. Keep distinct sites even for equal expressions.

Use the literal relocation algorithm in `unit.ts`. Every word in Core becomes a slot index when a file is written. Introduce one slot kind for a value produced by an earlier initializer. An opaque fresh symbol can stand for that slot only while constructing the consuming Core graph. Reserve its identity in the builder so the capture pass never writes that symbol into the literal table as ordinary data. Index explicitly by identity, never by printed name. An initializer is a verified unit whose primary result fills the designated slot. The slot map already keeps earlier values rooted while later literals are allocated.

```text
resolve site(form, readOnly)
    initializer = resolve form under a new lexical environment
    if the caller is compiling a file
        reserve a private result slot
        append initializer and its destination before the consumer
        return a literal referring to the result slot
    otherwise
        run initializer with the normal machine
        retain its primary value or NIL and return it as a literal

instantiate(file)
    for each unit in order
        resolve each literal reference in this target world
        fill queued edges for compound literals
        supply the relocated copies of the verified stages
        packet = visit the program with the machine
        if there is a destination
            save the primary value or NIL in that result slot
```

For a form required at both compile and load time, produce the initializer **once as code**. At compile time supply the current world's evaluation to the live execution. At load time run the saved initializer in the destination world. The current value is never substituted into the portable artifact. A collector stress test should place a fresh allocation between the initialization and the consumer's first execution. A mutable object returned from an initializer can itself be a closure. This case distinguishes a true load-time operation from serialization of a literal.

The simplest alternative would be a hidden LET inside the function body. It would rerun the form on every call and could capture the surrounding variables. A table of host words shared between sessions would instead reuse values from the wrong world. Both violate the result identity rules. The unit method requires no new instruction in the bytecode VM or native adapter. [The LOAD-TIME-VALUE specification](https://www.lispworks.com/documentation/HyperSpec/Body/s_ld_tim.htm) distinguishes file compilation, function compilation and evaluation.

Add the actual Common Lisp [COMPILE](https://www.lispworks.com/documentation/HyperSpec/Body/f_cmp.htm) binding. Compile a lambda expression with the existing closure compiler in a null lexical environment, reuse an already compiled function when given one, and update the correct function or macro cell when a name is supplied. Support ordinary names and SETF names. Preserve the literal identities of expressions passed to this operation. Return the requested function or name and the two diagnostic flags. Test named replacement, compiler macros, multiple results, warning observation and the order of initializer effects. A file compiled with the JavaScript method `Session.compile` intentionally behaves differently from the Lisp operation COMPILE.

### LOOP as a small compiler

Use one grammar, one plan and a single lowering to the ordinary Lisp compiler. The graph can be constructed in the scope of an expansion and discarded after use. The plan may refer to the original words because it is valid only while that scope owns the input. A `FormatPlan` has a host string as input. A LOOP plan instead retains symbols with package identity. Sharing the graph infrastructure with the FORMAT compiler is correct. Sharing their token representation or storing the LOOP graph in a process-wide cache would lose that identity.

```text
source arguments
  → clauses with half-open argument indices and nested selectable clauses
  → binding groups, drivers, accumulators, tests, final and early exits
  → expansion using LET, BLOCK, TAGBODY, SETQ, GO and local macros
  → existing scope resolution, capture analysis and bytecode verification
```

The parser uses a symbol's name at keyword positions regardless of its package. It keeps every user variable, operator, type, tag and expression intact. The plan phase has the information needed to diagnose duplicate variables, incompatible accumulator families and incompatible implicit result clauses. It can be inspected directly without evaluating a single user form. A combined parser and emitter would be simpler for one FOR clause. It cannot decide whether a later INTO uses the same destination or whether a later result clause conflicts until it has seen the entire program.

| Driver | Initialization | Test, selection and advance |
|---|---|---|
| Arithmetic | Evaluate explicit initial value, bound and positive step in source order | Choose increasing or decreasing order and inclusive or exclusive comparison from the clauses. |
| IN | Evaluate list and optional step function once | Stop at ENDP, select the car and apply the step function to the current tail. |
| ON | Evaluate the same driver state | Stop at an atom, bind the current tail and then advance. |
| Assignment | Bind all LOOP variables before evaluating the initial assignment forms | A supplied THEN expression supplies later steps. In its absence repeat the initial expression. |
| ACROSS | Obtain the vector and its active length | Select by AREF and increment the private index. Test a fill pointer shorter than the capacity. |
| Hash table | Obtain the table once and use WITH-HASH-TABLE-ITERATOR | Consume the valid flag, key and value. Bind the requested role and any USING pattern. |
| Package | Resolve the package or use the current one | Use WITH-PACKAGE-ITERATOR with the accessibility requested by SYMBOL, PRESENT-SYMBOL or EXTERNAL-SYMBOL. |

Use separate plans for parallel AND groups and sequential groups. Compute all assignments of a parallel group against the old bindings before publishing them. A destructuring pattern can include ignored positions and a dotted tail. A type specification can describe each binding. The assignment form sees all the loop variables, including those declared later. See [the expansion order](https://www.lispworks.com/documentation/HyperSpec/Body/06_aad.htm) and [the grammar](https://www.lispworks.com/documentation/HyperSpec/Body/m_loop.htm).

Conditional clauses test their operand once. Bind IT to the actual value when the grammar permits it, and associate ELSE with its closest eligible conditional unless END has closed that conditional. COLLECT, APPEND and NCONC can share a destination, but only APPEND has to copy the contribution before joining it. The addition family combines COUNT and SUM. Choose the appropriate initial value for the declared numeric type. For minimum and maximum avoid a zero sentinel that would change the result when every input is strictly positive or strictly negative. [Accumulation](https://www.lispworks.com/documentation/HyperSpec/Body/06_ac.htm), [termination](https://www.lispworks.com/documentation/HyperSpec/Body/06_ad.htm) and [conditional execution](https://www.lispworks.com/documentation/HyperSpec/Body/06_af.htm) define these interactions.

Tests must distinguish the first failed driver from a clause that executes earlier in the body. A successful THEREIS, failed ALWAYS or failed NEVER produces an early result. An explicit RETURN bypasses the final actions. Exhaustion, WHILE, UNTIL and the local LOOP-FINISH transfer to finalization. Test both named and anonymous loops, nested LOOP-FINISH and a FINALLY returning zero or several values. For a performance experiment compute the same sum and list with explicit DO and compiled LOOP. Record expansion sizes, instruction counts, calls, storage and a full result comparison. A smaller expansion is valuable only when it preserves the program's effects.

### Completing the ordinary library

The existing `list-sets.ts` already owns all variants of MEMBER, ASSOC and RASSOC, ADJOIN, SUBSETP and the ordinary and destructive set operations. The callbacks module supplies six mapping operations. Keep these definitions and their existing tests. New sources should extend this surface where it has gaps.

- Implement LAST, BUTLAST, NBUTLAST, TAILP, LDIFF, REVAPPEND, NRECONC, COPY-ALIST and PAIRLIS in Lisp. Cover a count of zero, a count larger than the spine, dotted tails where allowed and preservation of shared tails. For PAIRLIS check the association set and the inherited tail. Do not depend on an unspecified ordering.
- Implement SUBST, SUBST-IF, SUBST-IF-NOT, NSUBST, NSUBST-IF, NSUBST-IF-NOT, SUBLIS and NSUBLIS. Use one traversal with the predicate and update policy supplied as arguments where it clarifies the behavior. A match at the root suppresses descent into that subtree. Calls to user functions can allocate and transfer control. Test a skewed tree sufficiently deep to expose host recursion by relating the input to a recorded stack failure or to the host's available stack.
- Complete TREE-EQUAL's custom tests, checking that identical leaf words still reach a supplied callback. Cover STRING-TRIM, STRING-LEFT-TRIM and STRING-RIGHT-TRIM with a sequence of characters, the empty bag and a supplementary character. Reuse the existing string designator and sequence helpers.
- ECASE and CCASE share dispatch and recovery with the type variants. The expected type for a key selection can use MEMBER. Keep the actual key order and quote data correctly. A clause containing `(nil)` is different from an empty key list. A CCASE replacement must cause exactly one writer call and no re-evaluation of the place temporaries.

Taking the shortest route of implementing every definition as a host callback would bypass the bootstrap experiment. Keep operations in Lisp when they need ordinary language facilities. The case expansions and representation-specific checks can use `Syntax` and the existing place and type services. Do not move unrelated mature primitives into Lisp to meet a line count.

### DEFSTRUCT across three phases

An ordinary structure has a nominal class, a representation and a family of generated functions. A typed structure using `:TYPE LIST` or a vector element type instead has a sequence representation. Distinguish the definition object, the layout it specifies and the instances that carry values. A new implementation of generic dispatch in CL-015 must be able to adopt the nominal class without replacing every structure instance.

```lisp
(defstruct point (x 0 :type integer) (y 0 :type integer))
(defstruct (sample (:include point (x 1))
                   (:constructor sample-at (x y &optional label)))
  label)
(let ((p (sample-at 3 4 "input")))
  (incf (point-x p))
  (values (point-p p) (sample-p p) (point-x p) (sample-label p)))
```

POINT owns the offsets of X and Y. SAMPLE adds LABEL after the inherited prefix. The inherited reader and writer use the same offset for either class. The result should be T, T, 4 and `"input"`. The new constructor takes a by-order-of-arguments lambda list. No implicit assumption about keyword initialization is needed for that call.

| Phase | What must be available |
|---|---|
| Expansion | Validate options, compute external names in the defining package, and generate the declaration and function forms with the proper lexical environment. |
| File compilation | Make layout and type information available for later forms. Keep private construction information for a following literal. An ordinary top-level DEFSTRUCT does not install all its generated public functions for immediate execution in the compiler. |
| Load or evaluation | Publish the descriptor, register type ancestry, create the ordinary functions including setters, and associate print behavior with the target world. |

Use a world-owned registry for descriptors. Store any Lisp references it retains through the existing tracing mechanisms. A record can hold the nominal name, identity and field words. A sequence-backed instance uses the existing list or array storage. Include the inherited prefix, extra offset, optional name marker and local slots in the order prescribed for its kind. The predicate must check the required length and all relevant markers. A typed structure does not become a new nominal class.

Constructors capture defaults in the defining environment. Invoke each default only when needed. An explicit NIL can override a default. A by-order-of-arguments constructor can use optional, keyword and auxiliary bindings, with a supplied initform taking precedence over the slot default. An auxiliary variable introduced without an initform also affects default selection. Slots declared read-only must not acquire writers. Check an inherited slot override for a compatible representation and permitted access. Keep an inherited accessor valid for the parent class. A copier is shallow and must preserve the actual instance's layout.

For `#S` the reader already handles suppression. Extend the actual construction path, using the standard keyword constructor with slot data converted to keyword arguments. BOA-only definitions cannot supply that constructor. Do not enable read-time EVAL to construct a literal. A pending label may refer to the instance being filled. Traverse the data fields when resolving labels and leave metadata intact. The printer can write the default readable syntax when the definition admits it. A custom printer receives the current stream and the depth argument if its protocol requires one. Preserve identity and circularity through ordinary and pretty output. The equal and hash operations need consistent traversal of the slots of two nominal instances of the same class when EQUALP applies.

```mermaid
flowchart LR
    D["Structure declaration"] --> M["Compiler layout metadata"]
    M --> S["Read a following #S literal"]
    D --> U["Definition units"]
    S --> F["Name, signature and field references"]
    U --> T["Target class and constructors"]
    F --> C["Resolve and compare layout"]
    T --> C
    C --> H["Reserve shell in target heap"]
    H --> E["Fill field references, including cycles"]
```

A compiled literal saves a package-relative name, a signature of the inherited and local field layout, and literal references for the data slots. When linking, look up the current class, check the signature and allocate an unfilled shell. Queue the data slot references in the existing pending list of `CompiledFile.instantiate`. Replaying the constructor instead would rerun default effects and make it difficult to preserve a reference back to the same instance. Use the pending-list offset to exclude the metadata prefix. Test a self-reference, shared values spanning multiple units, unequal layout on the target, and an initializer whose counter would expose repeated execution.

References for this sequence are [DEFSTRUCT and its compile-time effects](https://www.lispworks.com/documentation/HyperSpec/Body/m_defstr.htm), [BOA lambda lists](https://www.lispworks.com/documentation/HyperSpec/Body/03_df.htm), [the structure reader](https://www.lispworks.com/documentation/HyperSpec/Body/02_dhm.htm), [printing](https://www.lispworks.com/documentation/HyperSpec/Body/22_acl.htm) and [EQUALP](https://www.lispworks.com/documentation/HyperSpec/Body/f_equalp.htm).

### Qualification and ownership

The baseline through CL-014C contains **8,812 distinct paired observations of 21,829 registered names**. Its [review](../../CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/reference/01-reviewing-input-and-output-conformance-and-reader-measurements.md) lists 546 original I/O tests set aside for LOOP and three associated with structures. These are candidates, not promised successes. The earlier inventory also identifies 1,882 cons registrations and 1,394 structure registrations. Within the latter only 115 were previously identified as literal bodies in four files. A generated test can become executable evidence only after its generator, environment, arguments and expected result have been reviewed. Keep separate rows for registered identity, source provenance, tested helper environment, expected packet, observed packet, independent reference and earlier history.

Keep the following responsibilities separate.

- `scripts/01-roles.*` and `02-module.mjs` are the preimplementation probes. Keep both observations and repeat the binding inventory after library installation.
- The package and loader, compilation phases and definition visibility have focused tests under `apps/common-lisp/test/`. The existing CL-012 file tests provide fixtures for package restoration, macro visibility and linking. Run stress collection for independent target worlds and for failures during initializer evaluation.
- Dedicated suites can check the LOOP stages, matching sets for unordered iteration, structures, the ordinary library and reference semantics. Use ticket configurations numbered 51 through 54 and 61. Link one owned file per run. Share only the existing inventory fetch for archive cases. Recheck the earlier union with the CL-014C replay after adding the new suites.
- Use `test --base 6ee5053` during development and `checkpoint --base 6ee5053` for the combined tree. Run through Gate on x86-64 and AArch64. Submit elapsed-time studies through `tools/bench/uu.sh` on uu. Check the same useful result in the startup and iteration experiments before interpreting speed.

The simplest test would count the number of newly installed cells. It would miss the distinction between visible macros and direct resolver syntax, fail to detect cross-world capture, and permit a constant lookup to substitute for a program. Use the cardinals for planning, the behavior tests for the implementation and the reviewed identity union to account for conformance progress.

### Later

- CL-015 owns the generic function, class and method names, method-local facilities and full class redefinition. RET4 checks layout sharing with other languages.
- CL-017 owns persistent compiled files, system loading, file-related dynamic variables and implementation, time and host-environment queries.
- CL-018 owns the remaining qualification matrix, unverified generated families, interactive development tools, unsupported stateful operations and any implementation limits still lacking a measured or representational justification.

## Implementation record and handoff

This section describes the integrated implementation at `995fe07`. It supersedes the proposed interfaces above for the file and loader. Read the first worked example in `apps/common-lisp/README.md`, then follow the calls below to see which values belong to which lifetime.

### File, session and graph interfaces

- `new Session(world)` with an optional destination world installs the ordinary built-ins and links the standard library. `Session.describe().library` returns a fresh summary of the modules, including file, prerequisites, function and macro lists, SHA-256, unit count, literal count and initializer count. `KernelSession` is the internal compiler for preparing those files. Calling `new Session()` inside preparation would recursively ask for the library.
- `prepareLibrary(compiler, modules)` in `library.ts` compiles and loads the authored sequence. It checks the earlier dependencies and the promised roles in the preparation world. `lib/manifest.json` and the three Lisp files are the editable source. Their generated representation makes synchronous loading independent of the current working directory. The declaration check observes a bound cell. Semantic tests must additionally verify that the intended function is there.
- `UnitBuilder.add(graph, initializer?)` in `unit.ts` takes the verified Core and bytecode **from the live graph** before mapping a word to its slot. Each integer encoded as a bigint in these two stages is a Lisp word. The ordinary numbers used for instruction offsets and binding indices are left alone. Audit this assumption when adding an immediate field. At a LOAD-TIME-VALUE site, pass the private key and the read-only flag. Keep each occurrence distinct.
- `CompiledFile.instantiate(world, visit)` supplies a fresh `FormGraph` per linked unit. The visitor may return void for ordinary units. For an initializer it supplies the value packet, possibly empty. `Session.load(file)` does this with the existing machine and returns the packet of the last executed unit. When an earlier unit defines a package, later named slots can use it.
- `link` uses `fromCore(core).set('bytecode', bytecode)`. Consuming just the bytecode saves work. A consumer which replaces Core must invalidate the supplied bytecode before recomputing it. Neither the visitor nor an instance in a second world receives mutable arrays belonging to the template. This is a trusted compiler artifact within this process. CL-017 owns validation of persistent input.
- `Session.readEval(true)` is a capability for trusted source. The ordinary structure reader does not require this capability. The CLOS work must preserve the difference between reading the data of a record and running caller-supplied code at read time.

```mermaid
flowchart LR
    G["Live form graph"] --> C["Core"]
    G --> B["Verified bytecode"]
    C --> U["One file slot table"]
    B --> U
    U --> I["Load initializer and root primary value"]
    I --> R["Relocate copied stages"]
    R --> F["Fresh form graph in target"]
    F --> M["Execute or inspect"]
```

The simpler Core-only file was a working control. Its median warm startup on uu was 21.876 ms. A template with both verified stages relocates more data but avoids the repeated lowering. In the final [controlled comparison](../sources/cl-library-graph.csv) the median warm session took 9.402 ms to construct, versus 32.568 ms compiling from source for every session. Including the first useful result gave 17.064 and 34.527 ms respectively. The four warm observations per variant varied substantially. The source and linked sessions retained the same 1,964 arena words after collection. The linked path allocated 849 objects during startup versus 2,745. The figures omit host memory retained for the prepared templates. The first ordinary session in that process took 125.090 ms to construct, including preparation. For a single-use process the amortization does not apply.

### Code and evidence map

| Question | Start here | Observation |
| --- | --- | --- |
| How are ordered updates compiled? | `loop.ts`, `loop-plan.ts`, `loop-lower.ts` and [the paired iteration run](../sources/10-backedge.txt) | A DO swap returns 2 and 1. DO* returns 2 and 2. |
| How is an explicit NIL replacement distinguished from a miss? | `lib/trees.lisp` and `test/` list cases | The match result carries the decision separately from the replacement. |
| Why does a nominal record need a separate class identity? | `structures.ts`, `structure-macros.ts`, `unit.ts` and `test/structures.test.ts` | The same spelling can identify a different layout. Resolution in the target precedes filling the field references. |
| Which standard names are now visible? | [Before](../sources/01-before.tsv) and [after](../sources/01-after.tsv) | Of the reference roles there are 580 of 636 functions, 76 of 91 macros, 61 of 62 constants and 25 of 25 special operators. A name may have more than one role. |
| Which cases count? | [Rows](../sources/40-results.tsv), [generated structures](../sources/21-results.tsv) and [the union](../sources/40-coverage.tsv) | Count the union of paired registered identities. Do not add the name inventory to that union. |

`scripts/41-select.mjs` constructs the reviewed selection. `scripts/40-language.mjs` selects a fixture owner per chapter. `scripts/40-ansi-standard.mjs` runs the eleven-chapter campaign. `scripts/42-evidence.py` takes the full logs of `cl/ansi-standard` and `cl/library-roles` and checks the joins. Run `bash ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/scripts/05-replay.sh` at the repository root for the historical and new suites. It manages only its listed Gate links.

Of 6,227 reviewed original cases, 6,165 contribute paired comparisons. Those include 2,164 earlier identities and 4,001 additions. Of the 62 excluded rows, 54 match the archive without the required paired observation. Four LOOP and three FORMAT results agree with the observed SBCL values but differ from the recorded expectation. PRINT-STRUCTURE.1 fails an assertion on both systems when an unescaped name is read back in another package. The reviewed generated structure campaign contributes 1,186 additional identities. The resulting union is **8,812 + 4,001 + 1,186 = 13,999 of 21,829**, leaving 7,830. A registration alone, a present name or an unpaired archive match is insufficient.

[Checkpoint r7240](../sources/d14-checkpoint.txt) passed 283 items, including 562 Common Lisp tests per mode per architecture. [Replay r7247](../sources/d14-all-wait.txt) passed 53 items. This includes the selected suites on their declared hosts, with SBCL comparisons on x86-64. The [initial client](../sources/d14-all2.txt) disconnected. Retrieving the same request by ID preserved the original tree and verdict.

The next owner should start with the 805 object registrations, the current condition and structure class identities, and the distinction between a live function cell and an anonymous function already captured in another object. An already selected effective method must keep its code and method objects alive while a later call observes a redefinition.
