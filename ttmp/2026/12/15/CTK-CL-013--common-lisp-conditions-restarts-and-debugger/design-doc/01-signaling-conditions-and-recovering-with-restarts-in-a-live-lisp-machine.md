---
Title: Signaling conditions and recovering with restarts in a live Lisp machine
Ticket: CTK-CL-013
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/repl.ts
      Note: Current line input policy
    - Path: repo://apps/common-lisp/src/world/condition-classes.ts
      Note: Slot and condition identity
    - Path: repo://apps/common-lisp/src/world/conditions.ts
      Note: Signal handlers before unwind
    - Path: repo://apps/common-lisp/src/world/debugger.ts
      Note: Live stop and detached descriptions
    - Path: repo://apps/common-lisp/src/world/expand.ts
      Note: Register control macros
    - Path: repo://apps/common-lisp/src/world/machine.ts
      Note: Live callback and transfer boundaries
    - Path: repo://apps/common-lisp/src/world/recovery-macros.ts
      Note: Control forms generated in Lisp
    - Path: repo://apps/common-lisp/src/world/restarts.ts
      Note: Runtime action selection
    - Path: repo://apps/common-lisp/src/world/session.ts
      Note: Host debugger and shared evaluator
    - Path: repo://ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/sources/ansi-summary.txt
      Note: Original and extended comparison results
    - Path: repo://ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/sources/baseline.txt
      Note: Disjoint registration counts
    - Path: repo://ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/sources/cl013-full.txt
      Note: Local full checkpoint
    - Path: repo://ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/sources/probe.txt
      Note: Observed order before implementation
ExternalSources: []
Summary: Signaling conditions and recovering with restarts in a live Lisp machine
LastUpdated: 2026-12-15T10:02:21.277403789-05:00
WhatFor: Signaling conditions and recovering with restarts in a live Lisp machine
WhenToUse: Read before planning or changing this subsystem.
---

# Signaling conditions and recovering with restarts in a live Lisp machine

## The outcome to implement

A program can encounter a problem that its caller knows how to resolve. The routine detecting the problem knows which continuations are valid. A caller can inspect the problem and select an operation offered by the routine. Three Lisp objects participate. A **condition** describes the situation, a **handler** is a function the system calls when a matching condition is signaled, and a **restart** is an available action. Any of these can occur independently. For example, SIGNAL can return normally when all handlers decline. The [condition system introduction](https://www.lispworks.com/documentation/HyperSpec/Body/09_a.htm) explains this vocabulary.

Run the following program under the ticket's Gate probe before changing the machine. See [the complete source](../scripts/02-probe.lisp) for the assertion and the condition report method.

```lisp
(define-condition input-required (error)
  ((index :initarg :index :reader requested-index)))
(defparameter *where* :outside)
(defparameter *events* nil)

(defun trial ()
  (handler-bind
      ((input-required
         (lambda (c)
           (push (list :handle *where* (requested-index c)) *events*)
           (invoke-restart 'supply 12))))
    (restart-case
        (let ((*where* :signaling))
          (unwind-protect (error 'input-required :index 3)
            (push (list :cleanup *where*) *events*)))
      (supply (x)
        :report "Supply the missing value"
        (push (list :resume *where* x) *events*)
        (values x (1+ x))))))
```

The [initial Gate run](../sources/cl013-before.txt) used the SBCL installed on the local x64 host. The reference returned two values, 12 and 13. The trace in [probe.txt](../sources/probe.txt) contains these events in chronological order.

| Event | Dynamic value of *WHERE* | Payload |
|---|---|---|
| Handler invocation | :SIGNALING | Index 3 from the condition |
| Protected cleanup | :SIGNALING | No payload |
| Restart clause | :OUTSIDE | Replacement 12 from the handler |

A dynamic binding exists while the control flow that established it is active. Both the handler and the cleanup must be able to read the binding from the LET in TRIAL. The restart clause executes after that binding has been removed. A conventional host exception caught outside TRIAL would have destroyed the evidence the handler needs. The runtime must invoke the handler while the signaling frame and all its control destinations still exist.

## Scope and measurement

This ticket supports synchronous execution within one trusted Lisp session, including macro functions and programs loaded from the in-memory files of CTK-CL-012. A handler, debugger action or restart callback may execute Lisp synchronously. The supported implementations of standard conditions include the serious, error, warning, arithmetic, type, program, control, cell, reader, file, stream and package families. Provide DEFINE-CONDITION for named parents, instance and class slots, initargs, defaults, readers, writers, accessors and reports. Use ordinary Lisp functions for computed values. General CLOS dispatch is a later layer on those semantics.

The operations to build cover HANDLER-BIND, HANDLER-CASE, IGNORE-ERRORS, RESTART-BIND, RESTART-CASE, WITH-CONDITION-RESTARTS, WITH-SIMPLE-RESTART, finding, enumerating and invoking restarts, the five standard convenience functions and the SIGNAL, ERROR, CERROR, WARN and BREAK paths. Add ASSERT and CHECK-TYPE with usable recovery. Inspect conditions via type and standard accessors. Implement the dynamic binding operator PROGV because arbitrary lists of dynamic names can include the hooks used by recovery code. The host debugger must expose a stack, live restart actions, reports and an evaluation facility. A batch client must be able to run without a terminal.

An interactive evaluation at a stop uses the live dynamic bindings and a fresh lexical scope. The user can inspect the saved lexical slots in each frame. Debugger expression evaluation in a reconstructed lexical environment is a separate task because assigning through a captured mutable cell requires resolving a binding identity in the selected frame. One source-aware synchronous debugger is sufficient for both the CLI and embedders.

[The inventory script](../scripts/01-baseline.py) joins the original registration metadata to the 800 reviewed execution identities. Run it from the repository root with Python. It reads two tab-separated ledgers and evaluates no Lisp source. Its [baseline](../sources/baseline.txt) separates test origin from behavior.

| Set | Entries | Located originals | Previously executed by the fixed replay |
|---|---:|---:|---:|
| Conditions chapter | 673 | 300 | 0 |
| Mentions the SIGNALS-ERROR helper | 2,801 | 2,296 | 0 |
| Both | 24 | 24 | 0 |

The VM on the starting tree reported missing definitions for HANDLER-CASE, FIND-RESTART, MAKE-CONDITION and SIGNAL. The successful probe establishes the reference behavior and input mechanism. It does not mark those operations as implemented.

There are 3,450 distinct identities in that union. Some require library features still absent in this branch. A wrong number of arguments to an existing operation is a useful PROGRAM-ERROR case. A call to an absent operation can instead signal UNDEFINED-FUNCTION. Treating both as a generic failure would count a missing implementation as success. Preserve the helper's condition, datum and name checks. Review the actual form and the harness before adding any source ID. Record the remaining differences separately. Keep the fixed 800-case replay as a regression requirement.

## Understand the runtime before editing

All paths in this section are under `apps/common-lisp/src/world/` unless qualified. The compiler translates reader occurrences into Core, a tree of expressions with resolved binding IDs and a source range on every executable expression. The bytecode emitter lowers Core to instructions and verifies stack and control depths. The machine's operand stack consists of packets. A packet is the complete sequence of returned Lisp values, including the empty sequence. A one-value consumer selects the first element and defaults to NIL. Handlers and restarts must preserve the consumer's requested result context.

| Read | Existing API | Extension |
|---|---|---|
| `heap.ts` | `Heap.allocate('record', fields)`, `scope`, `roots` | Condition and restart identity. Every record field participates in tracing. |
| `world.ts` | `World.cl`, `symbol`, `Cell` | Names and root ownership. Extend the world with type membership. |
| `expand.ts`, `syntax.ts` | `MacroRuntime`, `Expansion` and `Syntax` | Register control macros using the existing expander protocol. Build real Lisp forms with preserved symbol identity. |
| `resolve.ts`, `core.ts`, `analyze.ts` | Resolution, capture, `verifyCore` | Give PROGV its evaluation and binding region. Keep ordinary lexical scopes visible to the analyzer. |
| `bytecode.ts` | `compileBytecode` and `verifyBytecode` | Model consumption of PROGV's two primary values and the scope around the body. |
| `machine.ts` | `Machine.call`, `drive`, `unwind`, `target`, `restore` | Run handler closures, present recoverable situations before unwinding, expose frame descriptions and restore temporary dynamic bindings. |
| `primitives.ts`, `keywords.ts`, `callbacks.ts` | Primitive registration and dynamic value lookup | Attach the appropriate condition at the point where a Lisp requirement is checked. |
| `session.ts`, `repl.ts` and `../repl.ts` | `Session.evaluate`, `Session.load`, `Repl.submit` and the CLI | Install the service once, select an interactive policy explicitly, support batch execution and keep a session usable after a stop. |

At `b7dd4f7` a host procedure can already call a Lisp function and accept a packet. If the function leaves a block in an earlier VM frame, the driver reaches its nested boundary and propagates the transfer out of the host procedure. The caller's dispatcher then finishes the unwind. Reuse this contract for condition handling. The alternative of teaching a new exception dispatcher to restore all Lisp scopes duplicates the existing block, catch, tagbody and cleanup logic.

```text
    compiled expression or primitive detects a condition
                            |
                 live signal operation
                            |
         find handler groups from inner to outer
             /                              \
       handler returns                 handler invokes restart
         search on                         |
             |                       restart function
    no handler takes control          /             \
             |                 ordinary return    lexical transfer
   SIGNAL returns NIL or                               |
   ERROR enters debugger                    unwind-protect cleanup
                                                       |
                                              execute clause outside
```

## Representation and type membership

A Lisp word is a signed bigint in the host representation. A live record has a stable handle. The collector moves its fields and retains the handle. Represent a condition as a record with a nominal type name and its slot state. Represent a restart as a record with a RESTART type name, action name, function and optional report, interactive and test functions. Symbols serve as names throughout. Two restarts named RETRY in different scopes are distinct objects. The available actions are the dynamically bound objects, so a stale handle alone cannot invoke an action.

A private JavaScript object per condition with an integer index would be simpler for host introspection. It would also require an extra table with a separate reclamation protocol and a second copy of the heap's tracing rules. Keep instance slots as traced Lisp words. Only type definitions need world- or session-lifetime metadata. Register any stored Lisp closures, class variables and default initarg functions as roots. Release their root registrations with the owning service. A registration that outlives a redefinition must stop tracing the displaced definitions.

Place the nominal type relation and basic predicates in `types.ts`. Conditions need ancestry and intersections with existing type specifications. CHECK-TYPE and the later array and class work need the same membership operation. A direct ancestry walk with visited names suffices at this stage. Use the type name and parent relations of the Lisp world, not JavaScript constructor names. The richer subtype algebra of CL-014B should extend this implementation. A user condition inherits the slots of its parents. Keep inherited definitions deterministic and evaluate missing defaults on each construction. The [DEFINE-CONDITION reference](https://www.lispworks.com/documentation/HyperSpec/Body/m_defi_5.htm) specifies available slot and reporting options.

A type error contains both the offending datum and a Lisp type specifier. A cell error identifies the symbol or function name. A division-by-zero condition retains its operation and operands. These fields must come from the failing check. Parsing the rendered error message to guess them would silently lose object identity. Use an internal carrier for these Lisp-specific faults when a low-level helper cannot reach the machine directly. At the boundary of instruction execution, translate such a fault into signaling before dispatching the existing unwind. Host invariant violations, stale handles and bytecode verification failures remain implementation errors. A missing lexical transfer destination requires special care. `Machine.target` currently abandons intervening destinations during search. First establish that a destination exists. A failed search must leave the nearest recovery block available to handle CONTROL-ERROR.

## Dynamic handler groups

Use ordinary dynamic bindings to store groups as rooted Lisp lists. A private proclaimed special variable can hold a stack of groups. Each group stores the pairs established by one HANDLER-BIND. The expansion computes all the handler functions before installing that group. Each expression is evaluated once. The body executes under a LET that dynamically binds the private stack. This also keeps deep nesting on the existing explicit frame stack. A host wrapper calling a thunk for every handler scope would consume host recursion even without a signal.

PROGV provides a direct experiment with this storage. If `*n*` has global value 9, evaluating `(progv '(*n*) '() (boundp '*n*))` returns NIL. On exit the global value must be visible again. Evaluate the name list and value list as ordinary expressions before pushing the new bindings. Bind successive symbols to successive values and mark an unmatched symbol unbound, even when it has a global value. Extra values have no recipients. `Machine.restore` already restores the prior dynamic depth on every exit. See the [PROGV definition](https://www.lispworks.com/documentation/HyperSpec/Body/s_progv.htm).

The [HANDLER-BIND rules](https://www.lispworks.com/documentation/HyperSpec/Body/m_handle.htm) require a handler to run with its own group and the inner groups hidden. More than one handler in a group can match the same condition. Returning normally declines it. The remaining handlers in that group still participate in the original search. This differs from recursively signaling a second condition inside a handler.

```text
signal(condition):
    groups = active groups, newest first
    for each group with its remaining outer groups:
        for each (type, function) in declaration order:
            if typep(condition, type):
                bind active groups to the outer groups
                call function(condition) in the live VM
                restore the previous group view
    return NIL
```

During that temporary binding, a nonlocal exit can escape the host call. Restore the previous dynamic depth in a finally clause. All condition and function words needed across a callback must remain reachable. Arguments passed to `Machine.call` are rooted through return. The caller has to publish an escaping result before the next allocation.

HANDLER-CASE has a different contract. Its selected clause runs after leaving the protected forms. Lower it to two lexical blocks. The handler closes over the condition and returns a thunk to an inner block. On normal return, a RETURN-FROM to the outer block preserves the protected packet. An optional `:no-error` lambda consumes that packet outside the installed handler group. On transfer, the inner block yields the selected thunk and the surrounding code calls it. This scheme uses existing closures and control records. IGNORE-ERRORS is a case that returns NIL and the condition. Its normal path can return any number of values.

## Restart identity, association and invocation

RESTART-BIND installs ordinary functions. They can return to INVOKE-RESTART. RESTART-CASE uses restart functions which transfer control to a clause outside the installed group. Reuse the nested block approach from HANDLER-CASE. The callback gathers the invocation arguments and returns a thunk that applies the clause function after cleanup. An ordinary lambda list on the clause continues to use the existing VM argument convention, including keyword validation, optional defaults and rest lists.

```text
(block finished
  (funcall
    (block selected
      (return-from finished
        (restart-bind
           ((supply (lambda (&rest arguments)
                      (return-from selected
                        (lambda () (apply clause-function arguments))))))
          protected-expression)))))
```

This example omits the optional report, test, interactive and association paths. The real expansion uses fresh symbols. The scope of the inner block includes the callback. Lexical capture analysis therefore retains the block key for exactly as long as needed. The body of the selected clause executes after that scope ends. The implementation must not call the clause inside the restart function before the cleanup runs.

Restart visibility depends on three independent properties. The action must be dynamically active. Its test function, if supplied, must accept the requested condition or NIL. A query with a particular condition also filters actions by their associations. A restart with no explicit association is eligible. A restart associated with several conditions participates if one of them is the requested object. A NIL query permits all associations. Search in dynamic order, preserving left-to-right order within an establishment. A query by name returns the first eligible action. A query by restart object checks that specific identity. These rules come from [COMPUTE-RESTARTS](https://www.lispworks.com/documentation/HyperSpec/Body/f_comp_1.htm) and [WITH-CONDITION-RESTARTS](https://www.lispworks.com/documentation/HyperSpec/Body/m_w_cnd_.htm).

An important case in [RESTART-CASE](https://www.lispworks.com/documentation/HyperSpec/Body/m_rst_ca.htm) occurs when the protected expression is a direct SIGNAL, ERROR, WARN or CERROR call, including one reached through ordinary macro expansion. Evaluate the arguments once, construct the condition once, associate it with just the new restart group and call the signaling operation with that object. Pass through the original CERROR report arguments. Avoid changing the association of an unrelated signal issued inside a more deeply nested form. An explicit WITH-CONDITION-RESTARTS records a dynamic association and the prior view reappears on exit.

WARN supplies MUFFLE-WARNING. CERROR supplies CONTINUE. CHECK-TYPE supplies STORE-VALUE and tests the replacement. ASSERT retries its test through CONTINUE. Lower each user-supplied place with the existing five-value place protocol. Save any required temporary forms in order and keep the selected store variables live until the writer runs. Use a restart test whose side effect increments a counter to check how often it is consulted. The [standard convenience functions](https://www.lispworks.com/documentation/HyperSpec/Body/f_abortc.htm) differ on the absence of a restart. CONTINUE, STORE-VALUE and USE-VALUE can return NIL. ABORT and MUFFLE-WARNING signal CONTROL-ERROR when their named action cannot be located.

## Debugger and report output

The embedding boundary should follow the existing toolkit design. A session configures a synchronous callback. The callback receives a temporary object with methods and read-only collections, using `Collection` from `packages/toolkit/src/collection.ts` and the documentation conventions in `packages/toolkit/docs/api-design.md`. The following is the proposed application API. Verify the final spelling in the application README and its tests.

```ts
const session = new Session()
  .debug(stop => {
    console.log(stop.describe());
    console.log(stop.frames().describe());
    const choices = stop.restarts();
    for (const action of choices) console.log(action.describe());
    for (const action of choices.filter(r => r.name === 'SUPPLY')) {
      const [value] = stop.evaluate('(+ 10 2)');
      action.invoke(value);
    }
  });
```

A passive description contains source spans, function names, instruction positions, visible binding names and printable values. Its construction must not invoke Lisp report or interactive functions. Give each restart an ID separate from the name so that two actions with the same name are selectable. Run a report function only through an explicit operation on that action. Invoke a restart's interactive argument function when requested and use its returned list as the invocation arguments. Dynamic handles expire on leaving the callback. A detached description can be retained. Synchronous nested evaluation uses the same machine and existing roots while public session submissions remain non-reentrant.

```text
                      INVOKE-DEBUGGER
                             |
       call *DEBUGGER-HOOK* with hook temporarily disabled
                             |
                    hook returns normally
                             |
                 configured session callback
                  /                       \
      frame and restart lists         no client / leave stop
                  |                        |
       invoke a live action         host diagnostic and
                  |                 ordinary VM cleanup
        existing VM dispatch
```

The [debugger hook](https://www.lispworks.com/documentation/HyperSpec/Body/v_debugg.htm) receives the condition and the previous hook. BREAK suppresses the hook and enters the debugger with a continuation available. A noninteractive caller has no input policy by default. Preserve the filename, source offset and original diagnostic in the error it receives. Lisp code can still recover before the host policy is needed. Errors through a host operation must never be signaled a second time when their carrier crosses the previous driver boundary.

The existing command-line REPL uses asynchronous line delivery. A handler has to decide while the synchronous stack is still live. The minimal probe in `scripts/02-probe.mjs` confirmed that Node can read two consecutive UTF-8 lines synchronously from a descriptor while retaining byte boundaries. Use one terminal reader for commands and debugger input so the outer line reader cannot consume a restart choice in advance. Idle batch evaluation must not enter a prompt. Show how to list frames, see the local values, evaluate a form in dynamic scope, invoke a restart with supplied arguments, use its interactive function or abandon the submission. Test the terminal path through a scripted client and a tmux session using Gate. A full asynchronous suspension protocol would have to reify suspended host callbacks as well as VM frames. A synchronous stop meets these requirements without that change.

Report functions take a Lisp stream. Introduce a string output stream now, with operations to create it, emit characters or text and obtain its accumulated contents. Support simple FORMAT controls used in conditions, newline and escape directives, and aesthetic and readable object output. Redirect unhandled warnings to a configurable sink. Reuse the printer for readable objects and preserve its cycle handling. CL-014C extends this same stream service. A separate host-only message formatter would be unable to run `:report` functions written in Lisp.

## Implementation order and tests

1. Establish type membership, made conditions and their readers. Compare a literal report, a function report and inherited slots. Evaluate defaults with side effects and use two separate worlds with identical class names.
2. Install dynamic groups and test declining handlers and reentrant signaling before implementing the debugger. Cover nested handlers in one group and in separate groups, multiple values, nonlocal lexical exits and cleanups replacing an earlier transfer. Add PROGV allocation and restoration, including names with absent values.
3. Implement restart identity, tests, reports, interactive argument functions, explicit and implicit associations and the distinction between a returning restart and an escaping clause. Use a fresh compiler session and a target session to confirm that definitions and generated closure captures relocate.
4. Translate selected Lisp faults at the detection site. Compare the missing THROW target, unbound cells, wrong arity, bad keywords, wrong argument types and zero divisors with the reference. Leave deliberate implementation integrity failures outside Lisp recovery. Exercise both success and failure under collection before allocation.
5. Run the source-aware stop and batch policies. A saved active restart must be unusable in a later submission. An automatically chosen restart must preserve the same order of handler, cleanup and resumption as a selection made from the debugger. Compare the number of heap objects after repeated recovery and explicit collection.
6. Extend the existing registration replay with explicitly reviewed source identities. Check the name of each passing test and its entire value packet. Preserve the original baseline and distinguish the full registry, the selected bodies and generated stress cases. Run the local checks with toolkit checks off and on, recheck the host status, request the combined native checkpoint and write the project report.

Use the following commands from the repository root. The first command recounts metadata. The remaining commands submit execution to Gate. The listed command uses the implemented tree. The earlier negative probe used base `8345863` to reach the workspace before any new application code existed.

```sh
python3 ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/scripts/01-baseline.py
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/gate/86-conditions.ts
npm run -s gate -- test --here --base c94d12a --suites cl/recovery
npm run -s gate -- unlink 86-conditions.local.ts
npm run -s gate -- test --base c94d12a
npm run -s gate -- checkpoint --base c94d12a
```

A meaningful experiment compares recovery implemented with explicit lexical transfers against the behavior of a handler that declines and an ordinary returning restart. Measure the order and count of callbacks, cleanup and result packets. Compare retention after repeated normal and recovering calls with the same live definitions. These are semantic and storage observations. Speed claims require the separate timing service.

## Later

- CL-014B extends type membership to the full library and its type constructors.
- CL-014C extends output streams, FORMAT controls and input protocols beyond recovery needs.
- CL-015 merges condition slots, inheritance and reporting into the general class and method system.
- CL-016 supplies native frame metadata for the same debugger and dynamic binding protocol.
- Reconstruction of an editable lexical scope for a selected frame needs stable binding identities for optimized code.
- Multi-threaded sessions require separate dynamic stacks and a suspension protocol for each execution context.

## The implemented system and its evidence

The first version of this guide preceded the implementation. In `3166060` the entry points above are operational. Start with the [application README](../../../../../../apps/common-lisp/README.md) for a runnable embedding example. A restart ID such as `'0'` identifies one action at a particular stop. `stop.report()` asks for a condition description. `action.report()` requests the action text. `Session.output(write)` receives text and an output or error channel. `Session.prompt(read)` reads a line on demand for an interactive correction. Pass no callback to detach an observer or policy.

| Responsibility | Source and test |
|---|---|
| Type relations, effective condition slots, initargs, class and instance slots | `world/types.ts`, `world/condition-classes.ts`, `test/condition-classes.test.ts` |
| Generation of lexical exits, retry loops, association with a direct signaling form | `world/recovery-macros.ts`, `test/recovery-macros.test.ts` |
| Dispatch, dynamic filtering, host continuations and unwinding | `world/conditions.ts`, `world/restarts.ts`, `world/machine.ts` |
| String output streams, custom reports, inspection and terminal input | `world/output.ts`, `world/debugger.ts`, `src/repl.ts`, `test/recovery.test.ts` |

A selected RESTART-CASE clause is represented by a zero-argument closure returned to an outer block. The receiving code invokes that closure only after the transfer has crossed the establishing scope. The implementation of WARN and CERROR uses a host continuation in `Machine.withEscape` because the destination is a suspended host call. It shares VM unwind records and the callback crossing mechanism. A protected cleanup can supersede either transfer. This avoids allocating a permanent host function for every warning.

Use `:stack`, `:locals 0` and `:eval *x*` at a stop. Select a restart with `:invoke 0 (+ 4 8)` or `:interactive 0`. To abandon this submission, enter `:abort`. The [terminal transcript and counters](../sources/terminal-and-retention.txt) include a pseudo-terminal, a redirected batch input and a scripted interactive run. The repeated nonlocal recovery workload produced 788 callbacks and 394 cleanups per round, keeping 394 live objects, one code pool and 809 used words after each collection. A new workload in RET3 must also count host-side names created while compiling, because these counters do not measure the symbol table.

The [differential review](../reference/01-reviewed-ansi-condition-cases-and-differential-evidence.md) describes 866 additional original test bodies, six independent controls, one corrected WARN discrepancy and the 800 previous matches. The two reviewed sets have no ID overlap. They do not cover all 21,829 registrations. `SIGNALS-ERROR` uses a reviewed helper specialized to the selected forms. General CLOS and FORMAT remain later tickets.

The [local checkpoint](../sources/cl013-full.txt) passed 70 items including 311 Common Lisp and 56 Workbench tests per mode. Both typechecks passed. [The final comparison](../sources/cl013-qualification.txt) passed all three additional suites. The remote request could not resolve `uu.local`. AArch64 is tracked in the parent work list. To reproduce the full local checkpoint on a machine without its three pinned Workbench dependencies, first run the [provisioner](../scripts/04-workbench-data.mjs). Set `CTK_THIRD_PARTY` to that directory for the checkpoint so the local scheduler advertises its contents.
