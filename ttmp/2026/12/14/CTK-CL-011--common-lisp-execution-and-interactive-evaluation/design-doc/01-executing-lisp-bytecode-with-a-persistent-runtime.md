---
Title: Executing Lisp bytecode with a persistent runtime
Ticket: CTK-CL-011
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/analyze.ts
      Note: Binding and demand invariants
    - Path: repo://apps/common-lisp/src/world/core.ts
      Note: Semantic inputs
    - Path: repo://apps/common-lisp/src/world/heap.ts
      Note: Closure fields and roots
    - Path: repo://ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/01-session.lisp
      Note: Reference workload
ExternalSources: []
Summary: Executing Lisp bytecode with a persistent runtime
LastUpdated: 2026-12-14T23:20:26.18514107-05:00
WhatFor: Executing Lisp bytecode with a persistent runtime
WhenToUse: Read before planning or changing this subsystem.
---

# Executing Lisp bytecode with a persistent runtime

## The execution problem

A function value can remain reachable after the call that created it has returned. A lexical block also has a name visible to nested functions, but the ability to return from it expires as soon as execution leaves the block. The virtual machine must implement both rules. The distinction is observable even in a synchronous process with one caller.

Start with [the reference program](../scripts/01-session.lisp). Running it in SBCL 2.2.9.debian produced [these observations](../sources/session.txt). The first call returned 11. After collection and replacement of MAKE-COUNTER, the saved closure and the new factory produced 16 and 5. The next expression returned two values, 2 and 9, and cleanup recorded the dynamically bound 2 before restoration of 1. The final cleanup replaced an earlier transfer and the result was 2.

```lisp
(defparameter *observed* nil)
(defparameter *x* 1)
(catch 'out
  (let ((*x* 2))
    (unwind-protect (throw 'out (values *x* 9))
      (setq *observed* *x*))))
```

Work through this example by hand. The catch registers an exit with a tag. LET installs a dynamic binding. UNWIND-PROTECT registers a cleanup. THROW selects the exit and retains both results. The cleanup runs while the inner binding is visible. Exiting LET restores the previous binding. The catch receives the ordered results. Compiling THROW to a host return would skip both operations.

## Supported programs

Use one Session per World, synchronous trusted source and live words in that world. The input is the verified Core of CTK-CL-010. Include lexical and dynamic variables, definitions, ordinary positional, optional, rest, keyword and auxiliary parameters, recursive functions, closures, single and multiple values, conditionals, assignment, lexical blocks, tags, catch, throw and cleanup. The entry lambda takes no arguments. Multiple source forms are processed in order.

Bootstrap procedures cover calls through function designators, lists and pairs, basic vectors and predicates, exact integer and rational arithmetic, comparisons and symbols. The implementation records the precise primitive inventory in its source and tests. Other objects supported by the reader can be quoted and returned. Reading a numeric type does not imply that every arithmetic operation accepts it. REPL input is a sequence of complete submissions, with source names and offsets retained for diagnostics. The engine is for trusted local use.

The compiler already expands a small set of syntax such as INCF on a variable. General macro expansion belongs to 012. No reader evaluation, ANSI condition hierarchy, user restarts, general SETF expanders, full standard library, native linking or file format is assumed. An unresolved call is detected at runtime and identifies the missing function. The VM handles abrupt host errors during execution by running active cleanups. This is not the language's condition system.

## How the layers fit

```text
reader.read() ────── occurrence + source ranges, currently rooted
    │
    ├─ formCompiler(world, occurrence)
    │      syntax → resolved → core → bytecode
    │                           │
    │                structural verification
    │
    ├─ instantiate → literal vector + entry closure
    │
    └─ run → frame stack → results held by session
                    │
            live bindings in World
```

The public entry module is `apps/common-lisp/src/index.ts`. Files below are relative to `apps/common-lisp/src/world`.

| File | Existing contract or new responsibility |
|---|---|
| `reader.ts` and `printer.ts` | Read one form with `reader(w, text, file).read()`. Its owner releases it on the next read or close. Format returned values with `printer(w).print(word)`. |
| `world.ts` and `heap.ts` | Independent function and variable cells, stable handles, provider roots, mutable cells, numeric encodings and collection |
| `core.ts`, `resolve.ts`, `analyze.ts` | `compileForm` resolves one occurrence. `verifyCore` checks lexical visibility, demands, unique ownership and sorted transitive captures. |
| `bytecode.ts` | Compile the analyzed program to one instruction array per lambda, a shared constant table and binding descriptors. Validate reachable stack depths. |
| `machine.ts` | Execute a call stack, materialize closures, bind parameters, dispatch calls and perform control transfers. |
| `primitives.ts` | Install named bootstrap procedures using the same callable values as other functions. |
| `session.ts` and the REPL | Own the world and results, process forms individually, publish diagnostics and per-run counters. |

A recursive evaluator over Expr would take the least code. It would make Lisp recursion depend on the host stack, and suspended cleanup and argument evaluation would require implicit roots in JavaScript locals. Compiling the existing closed Mid representation from `../lower.ts` would instead freeze a per-invocation result layout and require native linking before this workload can run. Use a small instruction stream with explicit frames. Compact here means that syntax becomes indexed code and pooled literals. Binary packing belongs with serialization if measurements justify it.

## Lowering and verification

Each lambda has a program counter, the index of the next instruction. Each operand stack entry is a packet, an ordered array of Lisp words. Zero values are represented by an empty packet. A demand for one takes its first member or NIL. A discarded expression still executes, then drops its packet. Keeping packets initially simplifies observation of result counts. A primary-value register and separate overflow area are worth comparing if allocation data identify packets as a cost.

```text
expression                    stack before       stack after
literal k                      S                  S [literal[k]]
read local i                   S                  S [value]
branch if NIL                  S [condition]      S
values 2                       S [a] [b]          S [a,b]
call 2                         S [fn] [a] [b]     S packet
multiple-value-call 2          S [fn] [] [a,b]    S packet
bind ids from one packet       S [a,b]            S
project one                    S []               S [NIL]
drop                           S packet           S
```

Compile the test of IF with demand one. Patch the false branch to the first alternative instruction and patch the taken branch's final jump to the join. For a call evaluate the operator and the arguments in order, then call with the demanded packets. MULTIPLE-VALUE-PROG1 leaves its saved packet below discarded forms. Emit a source span with each operation. Avoid re-evaluating defaults, skipped arms or DEFVAR initializers.

Use a worklist of instruction positions and operand depths. Verify the target of each jump, index ranges and required operand count. Ordinary merges must agree on depth. A transfer has no normal successor. BLOCK and CATCH supply synthetic successors for a packet delivered from outside their body. TAGBODY supplies a successor per destination with its original depth. A cleanup is entered at the protected expression's base depth. Before resuming a normal path the saved packet must be restored. Reject an inconsistent join at verification with its instruction offset. This verifier checks compiler output for this execution domain. It is not a decoder for untrusted artifacts.

```text
lower(let):
    enter scope
    if recursive:
        reserve locations for every local function
    for each initializer in source order:
        compile to one value
        if sequential: install immediately
    if parallel: install from saved values after all initializers
    if recursive: fill the reserved locations
    compile body with the requested demand
    leave scope, preserving any result
```

Each binding ID in `CoreProgram.bindings` is unique in one compilation. A fresh call owns its own slots. A captured and assigned lexical binding needs one mutable heap cell shared across all captures. A read-only capture can store a word directly. Recursive functions need preallocated locations even in the absence of SETQ. A direct local that cannot escape lives in a frame. Keep function bindings in cells even for nonrecursive FLET initially, then compare removing unnecessary cells during RET1. Use the sorted capture list even if only a grandchild refers to that variable. The observed sparse case in 010 needs one capture from three enclosing locations. Dense use needs all three.

## Calls and parameter binding

An ordinary function call loads the current function cell. Calling an earlier closure directly executes its saved code. Encode a closure as a fixnum lambda ID, a handle to the compilation's vector of literal words, and its ordered captures. Use a separate range of IDs for host procedures. Register a primitive as a function definition and dispatch through the same call operation. FUNCALL and APPLY transfer the final argument vector to the selected callable. They need no recursive host evaluator.

Follow the [ordinary lambda list rules](https://www.lispworks.com/documentation/HyperSpec/Body/03_da.htm). At entry verify the positional requirements and identify the keyword tail after positional optionals. Consume optional parameters even when their actual values are keywords. REST receives that same remaining tail as a new list. Match keyword pairs left to right. Repeated supplied keys use the leftmost value. Respect both the lambda list marker and the caller's :ALLOW-OTHER-KEYS. Bind supplied-p variables to Lisp T or NIL. Evaluate defaults, then AUX expressions in order with earlier parameters already available. A supplied NIL differs from a missing argument.

```lisp
((lambda (x &optional (y (1+ x) present)
            &rest tail &key (z (+ x y)) &aux (sum (+ y z)))
   (values present tail sum))
 2 4 :z 8 :z 9)
;; T, (:Z 8 :Z 9), 12
```

Read the 010 resolver before implementing these steps. It already produces binding IDs for dynamic installations. Reads and assignments of those names use the symbol word, so a nested function observes the active dynamic value. Search dynamic bindings from newest to oldest before using the world's value cell. When leaving a scope, truncate the binding stack to the mark recorded on entry. The resolved implicit block of a named function starts after parameter initialization.

## Control flow across calls

Each active frame has an operand stack and control records in dynamic order. A record includes the operand depth and binding mark at entry. A lexical exit gets a fresh identity per activation. A closure may capture that identity. For uncaptured exits a frame-local record suffices. Looking up an exit solely by its compiler ID would allow an old closure to return from a different invocation. A catch instead selects the innermost active target with an EQL tag. GO selects the named activation and jumps to a compiled label, leaving that TAGBODY active.

```text
outer call   catch OUT          stack mark 0
             dynamic X = 2
             protect → cleanup
inner call   throw OUT [2,9]
                  │
                  └──► cleanup with pending [2,9]
                       restore bindings on exit
                       deliver [2,9] at catch continuation
```

```text
transfer(destination, packet):
    find the active target before running cleanup
    walk frames and control records from the innermost out
        restore that record's operand and binding depths
        if destination found:
            deliver packet or enter label
            resume dispatch
        if crossing protected region:
            save the pending operation as an active record
            start cleanup and return to dispatch
        if crossing a pending operation:
            discard the superseded operation
    report an unhandled transfer at its source

end_cleanup:
    resume the saved normal result or continue unwinding
```

Mark intervening exit destinations as abandoned when starting a transfer. Retain their binding marks until the unwind reaches them. The chosen destination and outer ones remain active during cleanup. Incoming packets bypass the expression producing an ordinary result. At the continuation, apply the same one, all or discard demand to both the normal and the transferred packet. Implement normal completion through the same cleanup body. A cleanup can call other functions, allocate objects, establish its own local transfers or replace the pending transfer altogether. An inner catch handled entirely inside cleanup must leave the original pending transfer intact. See the [control transfer rules](https://www.lispworks.com/documentation/HyperSpec/Body/05_b.htm) and [UNWIND-PROTECT](https://www.lispworks.com/documentation/HyperSpec/Body/s_unwind.htm).

## Collection and ownership

The collector cannot inspect arbitrary TypeScript locals. Register a provider during execution. Enumerate active arguments, local and captured slots, operands, code vectors, dynamic bindings, exit identities, catch keys and pending packets. Keep arguments live until a primitive has published its result. During list construction use `heap.scope` or keep the partial list in a traced slot. During parallel binding do not remove source packets before an allocating step has copied them. Register the most recent top-level result until the next submission. Long-lived clients call `world.retain` and later release it.

A host Map holds bytecode metadata keyed by each compilation's literal vector handle. The closure traces the vector, which traces all literals. A vector remains allocated even when empty, so its handle distinguishes programs. Host bigint references alone do not extend heap lifetime. After a collection changes `heap.describe().collections`, use `heap.alive(handle)` to discard stale metadata at a safe session boundary. A permanent registry would make a loop compiling unrelated forms consume memory indefinitely. Retaining an entire compilation's literals for one surviving lambda is a deliberate first tradeoff. Measure it before splitting literal pools.

## Application API and implementation sequence

```ts
const session = new Session(new World(new Heap({ stress: true, verify: true })))
const results = session.evaluate('(values 1 2)', 'example.lisp')
const output = printer(session.world)
const lines = results.map(word => output.print(word))
const counts = session.describe()
```

1. Extend the existing single-form graph with an inspectable bytecode stage. Test branch patching, stack verification and unreachable continuations. Keep runtime installation outside the graph.
2. Implement frame execution, argument binding and primitive installation. Exercise recursion beyond the host call stack. Check that two closures can mutate the same location while two invocations have independent storage.
3. Exercise nested dynamic transfers, including an expired target, a GO into an outer tagbody and cleanup replacing THROW. Force collection during all these paths. Inject an invalid instruction target and an inconsistent packet depth into a copied artifact.
4. Run [the SBCL observations](../sources/session.txt) as expected values in `apps/common-lisp/test`. Add comparisons for argument defaults, lists and multiple values. Use `npm run -s gate -- test --here --base 6c90fb0 --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp`. Run the integrated checkpoint through Gate on both native hosts.
5. Report executed instructions, maximum call depth, heap movement and reachable programs after repeated collection. Compare the representation with an alternative under RET1. These counts are workload observations. Timing claims require a separate timing request.

## Later

- CL-012 supplies macro expansion, file-phase processing and generalized places.
- CL-013 adds condition objects, handlers, restarts and interactive frame inspection.
- CL-014 extends the arithmetic and sequence protocols to the rest of the library.
- CL-016 owns native code, guards and the interoperation of native and bytecode calls.

## Evidence-driven amendment after the first replay

The initial execution of the 435 cases verified by the earlier closed compiler produced 275 matches, 141 absent functions, 15 unsupported places, two keyword argument errors and two incorrect result sequences. The last two occurred when the delta expression for [INCF or DECF](https://www.lispworks.com/documentation/HyperSpec/Body/m_incf_.htm) modified the same place. The ordering in `src/resolve.ts` already evaluates the delta before reading the variable. Preserve that order in `src/world/resolve.ts` with an anonymous lexical binding in Core. For a variable place, PUSH evaluates the new item before reading the variable. POP saves the prior list, installs its tail and returns its head.

```text
(let ((n 0)) (incf n (setq n 1)))
    bind delta = (setq n 1)
    set n = (+ (read n) (read delta))
    result 2
```

The current goal now includes replay of the previously supported text domain. Reuse comparison and selector definitions from the closed frontend where applicable. Provide string designators, index ranges, character comparisons, casing, construction and character mutation. Lower `(setf (char s i) c)` and SCHAR through an internal CTK procedure, with the three expressions evaluated once from left to right. Keep place recognition separate from arithmetic. Carry more general place expansion into the macro ticket. Reproduce with the recorded oracle script and use separate counts for new inputs.

For interactive input `Repl.submit(line, write)` retains the unfinished suffix. The reader indicates when it ran out of source inside a form. Complete forms execute once, including a definition before the unfinished suffix on the same line. Interactive history stores the last three input expressions, primary values and lists of results in the standard variables. Bare `Session.evaluate` does not retain that history.

## Integrated results

Run `npm run -s repl -w apps/common-lisp < apps/common-lisp/examples/counter.lisp`. The public Session accepts either a source string or an occurrence owned by an open reader. `bytecodeCompiler(world, occurrence).get('bytecode')` exposes the compiled functions. The [workspace manual](../../../../../../apps/common-lisp/README.md) includes a complete graph example. The CLI uses Node readline. The synchronous Repl class itself has no dependency on a terminal.

The [800-case replay](../sources/vm-guard.json) matched 408 earlier ordinary cases and 27 earlier helper-assisted cases. It added 324 ordinary matches and seven helper-assisted matches. The remaining 24 compilation gaps and ten missing function cases have their own rows in the [per-name ledger](../sources/vm-fixed-set.tsv). Of 766 matches, 711 needed no prelude, 21 used original helper definitions and 34 used specialized test helpers. These are selected inputs from a much larger inventory. The replay explicitly guards all matching identities.

[Checkpoint r6834](../sources/cl011-checkpoint.txt) on tree `295af1b5f4be4c91` passed 213 tests in both modes on each of uu and bling, 87 toolkit tests in both modes on uu and both type checks. The scope was the application and toolkit. The subsequent runtime retrospective rechecks the same behavioral evidence after changing how local functions are stored.
