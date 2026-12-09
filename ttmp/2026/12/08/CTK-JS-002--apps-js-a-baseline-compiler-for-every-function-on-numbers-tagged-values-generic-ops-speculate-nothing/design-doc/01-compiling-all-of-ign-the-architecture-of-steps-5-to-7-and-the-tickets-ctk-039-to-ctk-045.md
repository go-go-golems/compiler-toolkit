---
Title: 'Compiling all of ign: the architecture of steps 5 to 7 and the tickets CTK-JS-001 to CTK-JS-007'
Ticket: CTK-JS-002
Status: active
Topics:
    - compiler
    - javascript
    - typescript
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "How ign is compiled to mid for native code and Wasm: values and heap in linear memory, the generic ops and the speculate-nothing policy, the calling convention, the host interface, the boundary with the interpreter, and the seven tickets that build it."
LastUpdated: 2026-12-08T20:37:04.903934051-05:00
WhatFor: "The shared architecture every ticket from CTK-JS-001 to CTK-JS-007 builds on; each ticket's own design document refines its part."
WhenToUse: "Before designing or building any part of compiled JavaScript in apps/js."
---

# Compiling all of ign: the architecture of steps 5 to 7 and the tickets CTK-JS-001 to CTK-JS-007

> **Renamed (2026-12-08):** these tickets were first numbered CTK-039 to CTK-045. Those numbers collided with another
> workstream's tickets (its CTK-039 is on main, its CTK-040 to CTK-042 on branches), so the user had them renamed: "call
> yours CTK-JS-XXX to differentiate". CTK-039 → CTK-JS-001, CTK-040 → CTK-JS-002, CTK-041 → CTK-JS-003, CTK-042 →
> CTK-JS-004, CTK-043 → CTK-JS-005, CTK-044 → CTK-JS-006, CTK-045 → CTK-JS-007 (scripts/03-rename-to-ctk-js.py). Commit
> messages and the corpus programs' comments keep the old numbers.

## 1. Purpose

CTK-038 compiles one kind of JavaScript function: a function whose values are all int32. Everything else runs on the
ign interpreter, which works on the host's (node's) own values. This document is the plan for compiling **every**
function: ign is lowered to mid, and mid goes to WebAssembly, x86-64 and AArch64 (and RV32) through the existing
backends. It covers steps 5, 6 and 7 of the handoff's roadmap (values and heap, the object model, the baseline
compiler), the collector (step 8), the parts of the library real packages need (step 13 in part), and the first
inline caches (step 9 in part).

It is the shared architecture. Each ticket writes its own design document for its part, before code, and adds to this
one when a decision here changes (design first; a change is written down with its reasons, and the old text is marked
superseded, never silently rewritten).

The user's request, 2026-12-08: "can we compile ign tough?", then "exactly, lower ign into mid and then generate native
code / wasm", then, for the breakdown into CTK-JS-001 to CTK-JS-007: "ok, create the tickets and their design docs, and then
send off agents to build them".

## 2. Where this starts

| What exists (CTK-038) | Where |
|---|---|
| node 22.23.5's bytecode imported from `--print-bytecode` listings; 154 of 203 bytecodes translated to ign | apps/js/src/{capture,listing,program,translate}.ts |
| the ign interpreter, over host values: the reference every compiled result is checked against | apps/js/src/runtime.ts |
| tjs: a typed IR between ign and mid; speculation (int32 only), checks, check elimination, lowering to mid | apps/js/src/{speculate,tjs,checks,lower}.ts |
| tagged values: an i64 with 32-bit Smis (low bit 0: Smi, value in the high half; low bit 1: a pointer to a heap object, whose first field is its map) | apps/js/src/rtq/heap.ts (`TAGGING = I64_TAGGING`) |
| a heap in linear memory with fixed objects (maps, the four oddballs) and bump allocation; HeapNumbers | apps/js/src/rtq/heap.ts, lib.ts |
| rtq, the runtime language, with its compiler; the Number builtins (arithmetic, comparisons, conversions), checked against the host on mid's interpreter, Wasm and native code | apps/js/src/rtq/, apps/js/runtime/*.rtq |
| mid: cold blocks (rtq's `deferred`), overflow predicates, exceptions (`exn.*`, Wasm EH; native on x86-64), frames and stack slots, `gcroots` (apps/c's collector) | packages/mid |

What the package probes of 2026-12-08 found: ms, fast-deep-equal, cookie, semver, picomatch, acorn and React 19's
`renderToString`, each bundled by esbuild into one file, all fail on the interpreter before printing anything, on three
causes: literal boilerplates (node prints `<ObjectBoilerplateDescription[n]>`, not the contents), handler tables
(try/catch/finally, which esbuild's own `__require` uses), and non-integral numbers (node prints six digits).

## 3. The architecture

```
 program.js ──node 22──▶ listing ──▶ bytecode ──▶ ign ──speculate──▶ tjs ──lower──▶ mid ──▶ Wasm / x86-64 / AArch64
                                                   │                  │                      │
                                                   ▼                  │                      calls
                                      ign interpreter (host values):  │          rtq builtins (runtime/*.rtq), our heap
                                      the reference for output        └── generic ops ───────┘
```

### 3.1 Values and heap (step 5)

- **Every JavaScript value in compiled code is a tagged word** (CTK-038's `I64_TAGGING`). Smis are immediate; every
  other value is a pointer into **our heap**, in linear memory: HeapNumbers, oddballs, strings, objects, functions,
  contexts, arrays.
- **The heap is ours on every target.** On Wasm it is memory 0; natively it is the module's memory, laid out by the
  same `LAYOUT` (fixed objects first, then allocation). Compiled code never holds a host value. This is what makes
  native code possible: no JavaScript engine is present in a native process.
- **Allocation** is a bump pointer until CTK-JS-005 adds the collector. Until then a program that runs out of its arena
  fails with a clear message, not a wrong result.
- **Fixed objects and constants** (maps, oddballs, the empty string, later the root maps and the global object) are
  generated into the module's data, as rtq's phase 5 planned ("generated heap constants").

### 3.2 Generic ops and the speculate-nothing policy (step 7)

The tjs document (§4, §11) already decided the shape: the baseline compiler is tjs with the policy "speculate
nothing". Each ign op becomes a **generic op** on `tagged` values (`generic_binary {op}`, `generic_compare {op}`,
`generic_unary`, `generic_call`, `load_named`, `store_named`, `load_keyed`, …), constants and control flow. The
lowering turns a generic op into a call of an rtq builtin (`GenericAdd`, `GenericLessThan`, `LoadNamed`, …), whose
fast paths (Smi + Smi) are inlined or cold-split by mid. A function is then always compilable, whatever its types.

The int32 policy of CTK-038 stays: a function that speculates int32 throughout still compiles as now. Mixing the two
in one function (speculated where feedback says so, generic elsewhere) is step 9's policy and needs representation
selection (tjs §5.2); it is not part of these tickets except where CTK-JS-007 starts inline caches.

### 3.3 Calling convention

Compiled JavaScript functions call each other directly when the callee is known (CTK-038's immutable-context-slot
resolution) and **through one uniform signature** otherwise: a JavaScript function value is a heap object with a
code index (an index into a function table: Wasm's table, natively an array of code pointers) and a context. The
uniform signature passes the callee, the receiver, `new.target`, the argument count and the arguments (in a
caller-allocated area of mid's frame, so that a callee can read any number of them and build `arguments` and rest
parameters). Missing arguments read as `undefined`. CTK-JS-002 fixes the exact signature in its design document, with the
alternatives (fixed arity plus an overflow area; arguments in registers up to a count).

### 3.4 The boundary with the interpreter and with the host

- **The interpreter stays the reference.** It runs on host values; compiled code runs on our heap. A program is
  checked by running it both ways and comparing its output with node's.
- **Mixed execution** (an interpreted function calling a compiled one and back) converts values at the boundary. In
  CTK-JS-002 only numbers, booleans, `undefined` and `null` cross, so a function is compiled when its values are of those
  kinds; from CTK-JS-003 on, the target is whole programs compiled, the program's top level included, with no boundary.
- **The host interface** is a small set of imports, the same on Wasm (node provides them) and natively (the C runtime
  provides them): write bytes to the output (`console.log` formats in rtq and writes), abort with a message, and
  later the clock. Nothing else of the host is reachable from compiled code; library functions are ours (rtq).

  > **Changed by CTK-JS-002 (design-doc/02 §4.6, 2026-12-08):** "abort with a message" is not an import in CTK-JS-002.
  > apps/wasm's native host links imports only against the spec test module, so compiled code stores a reason code
  > in an exported global `abort` and traps; each engine reads the global after the trap and the host names the
  > reason. Output (CTK-JS-003) needs real imports, and the abort can become one then.

### 3.5 Exceptions

A `throw` in compiled code uses mid's exception ops (Wasm exception handling; the native backends' implementation,
which apps/wasm's tests already exercise). Handler tables of ign (CTK-JS-001 translates them for the interpreter) become
mid try regions. CTK-JS-003 designs the details: what a JavaScript exception value is in mid, and how `finally` is
lowered.

### 3.6 Collector

Precise: mid's `gcroots` names the tagged values live across a call; the collector (rtq) scans roots, the fixed objects
and the heap by maps. CTK-JS-005 chooses the algorithm (copying or mark-compact) and how roots are found on each target.

### 3.7 The library and regular expressions

The parts of the standard library packages use are ours: written in rtq (or, where a design document argues it,
written in JavaScript and compiled by this pipeline, self-hosted). Regular expressions need an engine of our own
(CTK-JS-006), since native code has no host RegExp; every probed package except fast-deep-equal uses one.

## 4. Gates and measures

- **Correct output, not identical code** (AGENTS.md): every ticket gates on apps/js's tests in both modes and on its
  programs' output against node, on every engine it touches (mid's interpreter, Wasm on node, x86-64; AArch64 in the
  gate on bling).
- **The package ladder** (CTK-JS-001 builds it): pinned npm packages, downloaded by one script with sha256s into a cache
  outside the repository, bundled by esbuild, each with a driver whose output node gives. A gate suite runs it: first
  "runs on the interpreter", then one column per compiled engine as tickets add them.
- **Progress is coverage**: how many corpus programs and ladder packages run, and the share of functions and of calls
  that are compiled. **No timing** for this work until significantly bigger packages run (the user, 2026-12-08: "we
  don't care about timing for any of this work, only once significantly bigger packages start working").

## 5. The tickets

| Ticket | Builds | Done when | Depends on |
|---|---|---|---|
| CTK-JS-001 | the ladder harness and its gate suite; node 22.23.5 on the gate hosts; the front end's gaps: literal boilerplates and non-integral numbers recovered from the source, `CreateArrayLiteral`, handler tables (try/catch/finally) in the interpreter, then classes and `super`, mapped `arguments`, catch contexts, as the ladder needs them | the ladder through acorn (ideally React `renderToString`) runs on the interpreter with node's output | — |
| CTK-JS-002 | the tagged representation in tjs, the generic ops, the speculate-nothing policy, their lowering to rtq builtins; the calling convention; mixed execution for numbers | every function of every numbers-only corpus program compiles, natively and to Wasm | — |
| CTK-JS-003 | heap strings and their builtins, number↔string; closures, contexts and function values; the host output; exceptions in compiled code; whole programs compiled | the corpus programs with strings and closures compile completely | CTK-JS-002 |
| CTK-JS-004 | maps and transitions, properties, prototypes, elements and arrays, the global object; generic property access; a first library | the whole corpus compiles; fast-deep-equal runs compiled, natively | CTK-JS-003 |
| CTK-JS-005 | the precise collector | every compiled program gives node's output with a collection forced at every allocation | CTK-JS-004 |
| CTK-JS-006 | a regular-expression engine; RegExp, the string methods that use it, JSON, Map and Set, Symbol | ms, cookie, semver, picomatch and acorn run compiled | CTK-JS-004 |
| CTK-JS-007 | what React's `renderToString` still needs; the first inline caches | React `renderToString` runs compiled, natively, with node's output | CTK-JS-005, CTK-JS-006 |

CTK-JS-001 runs beside CTK-JS-002 from the start (it is the reference the compiled tiers are checked against), and CTK-JS-005
beside CTK-JS-006.

## 6. Open questions for the ticket designs

- The uniform call signature (CTK-JS-002), and how `arguments`, rest parameters and `new` use it.
- Whether library functions are rtq or self-hosted JavaScript (CTK-JS-004, CTK-JS-006).
- String representation: one-byte and two-byte sequential strings, and when ropes (cons strings) and slices pay
  (CTK-JS-003).
- Number-to-string: the shortest round-trip digits of a double are an algorithm of their own (Ryu or Grisu); in rtq
  (CTK-JS-003).
- How compiled code finds the global object and the built-in prototypes (CTK-JS-004).
- The collector's root finding on Wasm, where the stack is not scannable (a shadow stack of roots, as apps/c does) and
  natively (CTK-JS-005).

## Addition (CTK-JS-003, 2026-12-08): shared decisions as built

- **Globals** (`GLOBAL` in apps/js/src/rtq/lib.ts): 0 top, 1 limit, 2 pending_exception (i64, `the_hole` when none), 3
  gc_interval (CTK-JS-005), 4 root_sp and 5 root_limit (the root stack), 6 abort (moved from 2).
- **The uniform call** is built: `(closure, receiver, newTarget, argc: i32, argv: i32) → tagged`, the arguments as
  tagged words on the root stack at argv; `CallFunction` calls any value through the function table (table 0) with
  `call_indirect`; built-ins have the same signature. In whole programs every JavaScript function has only this entry
  (`<name>#call`), and every call goes through it (CTK-JS-003 design-doc/01 §13, change 3).
- **Whole programs** use the speculate-nothing policy everywhere (CTK-JS-003 design-doc/01 §12 change 3, decided in §13
  change 9); CTK-JS-002's mixed mode (`lowerProgram`, the boundary, the tier) is unchanged, and its modules (no image)
  lower string constants, image objects and `call_indirect` to an abort.
- **Exceptions**: a builtin or function that throws returns the `exception` root with the value in
  `pending_exception` (CTK-JS-003 design-doc/01 §5.7).
