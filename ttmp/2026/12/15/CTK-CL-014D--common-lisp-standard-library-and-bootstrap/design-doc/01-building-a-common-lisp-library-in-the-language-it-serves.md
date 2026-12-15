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
      Note: Compiler and ordinary macros
    - Path: repo://apps/common-lisp/src/world/names.ts
      Note: Inventory of external names
    - Path: repo://apps/common-lisp/src/world/places.ts
      Note: Ordered generalized assignment
    - Path: repo://apps/common-lisp/src/world/session.ts
      Note: Compilation and load processing
    - Path: repo://apps/common-lisp/src/world/unit.ts
      Note: Relocatable Core and literal identities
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

### Recheck before implementation

Inspect the CL-013 restart surface, CL-014B iterator and type services, CL-014C printer bootstrap, CL-012 unit literal variants and RET3 control decisions. Determine which operations have already migrated to Lisp. Confirm the supported source packaging mechanism and the required feature identity of precompiled units.

### Later

- CL-015 supplies full generic functions, class evolution and method combination for classes registered here.
- CL-017 supplies persisted file encoding and system-level dependency resolution.
- RET4 reviews whether any phase or inspection facility has a second genuine application in the toolkit.
