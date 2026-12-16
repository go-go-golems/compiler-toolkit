---
Title: Complete the environment chapter with runtime tracing, TIME, editor and directory grants
Ticket: CTK-CL-017
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/expand.ts
      Note: Kernel macro registration
    - Path: repo://apps/common-lisp/src/world/inspection.ts
      Note: Dynamic output and selected function names
    - Path: repo://apps/common-lisp/src/world/machine.ts
      Note: Call redirection, native guard and ordinary packet delivery
    - Path: repo://apps/common-lisp/src/world/platform.ts
      Note: Per-session host grants
    - Path: repo://apps/common-lisp/src/world/syntax.ts
      Note: Fresh symbols and function-name normalization
    - Path: repo://ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/39-environment.mjs
      Note: Original RT registrations and packet comparison
    - Path: repo://ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/39a-services.mjs
      Note: Pre-implementation comparison and explicit SBCL editor hook
ExternalSources: []
Summary: Close the 38 remaining environment cases while preserving callable identity and the virtual filesystem boundary.
LastUpdated: 2026-12-15T23:53:02.322657968-05:00
WhatFor: Explain how a macro, a call observer and a session grant each attach to existing Common Lisp services.
WhenToUse: Before working on the timing and tracing macros, editor delegation, home paths or environment census.
---

# Complete the environment chapter with runtime tracing, TIME, editor and directory grants

## What the binding census measures

A Common Lisp symbol has an identity and several independent bindings. A symbol can be external in the COMMON-LISP package while its function and macro cells remain empty. A normal function and a macro need different execution paths. A function receives already evaluated argument values. A macro receives source and a lexical environment, then returns source to be compiled in that environment.

The first CL-017 sweep at `2df006f` found all 978 standard symbol names external. It found no gaps in the upstream lists of 544 functions, 67 accessors and 24 standard generic functions. All 171 selected environment cases returned their archived packets. The function list explicitly comments out ED. TIME, TRACE and UNTRACE are macros. The census therefore says nothing about those four operations. USER-HOMEDIR-PATHNAME was bound but always returned NIL.

The [pre-implementation probe](../scripts/39a-services.mjs) compared CTK and SBCL with an explicitly supplied synthetic home. Its [output](../sources/39a-results.txt) shows CTK returning no macro expander for all three names and no ED binding. SBCL reported all four bindings and a pathname for the virtual root. SBCL's editor was redirected to an in-memory handler. The probe also captured whether tracing retained the original function identity. In this particular SBCL run the function ceased to be EQ to the old definition. The [TRACE specification](https://www.lispworks.com/documentation/HyperSpec/Body/m_tracec.htm) permits changing definitions. CTK can retain identity because it already centralizes call dispatch.

The remaining cases are the following five upstream files. The count is a property of the pinned suite, not a language conformance percentage.

| File under `environment/` | Registrations | Behavioral requirement |
|---|---:|---|
| `describe.lsp` | 7 | Send a description to the requested stream, including a user-defined DESCRIBE-OBJECT method |
| `time.lsp` | 8 | Evaluate the form with lexical bindings and preserve every value while reporting to trace output |
| `trace.lsp` | 15 | Observe named functions, SETF writers and generic functions through definition and method changes |
| `user-homedir-pathname.lsp` | 7 | Return an appropriate directory pathname, including the omitted-host case |
| `ed.lsp` | 1 | Reject an invalid number of arguments before entering an editor |

The complete chapter then has 209 registrations. This guide extends [the original integration guide](01-loading-versioned-compiled-files-and-complete-lisp-systems.md). It does not change the image or compiled-file grammar.

## Supported domain

- TIME accepts one Lisp form. Execution can produce zero, one or several values or leave through a nonlocal transfer. The elapsed and CPU clocks are the existing per-session microsecond providers.
- TRACE and UNTRACE accept ordinary function names. Those are symbols and `(SETF symbol)` names in the global function namespace. Traces name the selected global definitions even when called through FUNCALL or APPLY. FLET and LABELS bindings with the same source spelling are separate definitions.
- ED delegates NIL, a string, a pathname or a function name to a synchronous editor supplied by the session host. The host chooses how to locate source and how to edit it. The Lisp evaluator launches no process.
- The home directory is a physical absolute directory in the session's virtual pathname space. The default local directory is `/`. The host can choose another local directory. Unknown host designators have no directory in this single-host model. The session's existing file service decides which operations are authorized.
- Both the verified bytecode interpreter and the native executor share these semantics. Test the actual native path. Test the original Lisp forms through the independent upstream RT harness as well.

## How execution reaches the feature

```text
source form
    |
    v
MacroRuntime + Syntax -----> ordinary source, including quoted function names
    |                                           |
    v                                           v
lexical expansion and verified bytecode    CTK internal trace control
    |                                           |
    +-------> VM instruction -------------------+-----+
    |                                           |     |
    +-------> native region --> service request  |     |
                                   |            |     |
                                   v            v     |
                              Machine.invoke <--- names in a Lisp cell
                                   |
                  +----------------+----------------+
                  |                                 |
           immediate result                   suspended frame
                  |                                 |
                  |                            DONE packet
                  +----------------+----------------+
                                   |
                          report original values
                                   |
                         dynamic *TRACE-OUTPUT*
```

A `Word` is the runtime representation of a Lisp value. A `Packet` is the complete array of values returned by one expression. Its length matters. An empty packet and a packet containing NIL mean different things to MULTIPLE-VALUE-LIST. A frame holds parameters, the operand stack, lexical state and pending transfers. A host function can return a packet immediately or redirect execution to another function and argument list. FUNCALL and APPLY use the latter path.

`Machine.invoke` in `apps/common-lisp/src/world/machine.ts` handles ordinary Lisp calls, host procedures, redirected calls and calls made by the host through `Machine.call`. Native code returns to this service for calls that cannot be executed directly. The primitive identity check in `Machine.original` also protects the optimized native path. The native serializer in `src/world/native-frame.ts` makes this fact available to generated code.

### TIME uses ordinary lexical expansion

Implement [TIME](https://www.lispworks.com/documentation/HyperSpec/Body/m_time.htm) in the existing macro system. Read `MacroRuntime.macro` in `src/world/expand.ts`, the `Syntax` constructors in `src/world/syntax.ts` and the resource macros in `src/world/stream-macros.ts`. The generated symbols must be fresh for every expansion.

The result should be equivalent to the following pseudocode. The two local names stand for uninterned symbols, so user variables with those spellings cannot capture them.

```lisp
(let ((elapsed-start (get-internal-real-time))
      (cpu-start (get-internal-run-time)))
  (unwind-protect
       original-form
    (format *trace-output* "~&Elapsed ~D us, CPU ~D us.~%"
            (- (get-internal-real-time) elapsed-start)
            (- (get-internal-run-time) cpu-start))))
```

A host timer that calls EVAL would be shorter to write. EVAL cannot see the lexical environment of a compiled TIME form. Expanding through LET and UNWIND-PROTECT lets the ordinary resolver bind lexical variables and local functions. The existing cleanup machinery preserves the original values and executes on a transfer. The callback providers run at evaluation time. Macro expansion and passive documentation must leave their counters unchanged.

For a deterministic test, install two providers that return known start and finish readings. A test with start readings 10 and 4 and finish readings 19 and 7 must report differences of 9 and 3. These are controlled values exercising two different subtractions, not a performance threshold. The only real benchmark measurements remain Gate timing jobs on uu.

### TRACE selects definitions by identity

Provide two macros through `MacroRuntime.macro`. They produce ordinary CTK internal calls whose name arguments are quoted. This keeps selection at execution time, including when a compiled file installs a DEFUN immediately before a TRACE. Reuse `functionName(world, value)` from `syntax.ts` to convert a compound writer name to the same key used by FDEFINITION.

Store the selected keys in an ordinary Lisp cell in the CTK package. The empty selection is NIL. A no-argument TRACE constructs a fresh list for the caller and reconstructs SETF names from the accessor metadata. A no-argument UNTRACE clears the selection. Repeated TRACE calls deduplicate keys, and untracing an absent key has no destructive effect.

```text
select(function):
    if reporting or selection is empty
        return no observer
    for name in selected keys
        if function cell of name still denotes function
            return a reporter for the printable name
    return no observer

invoke(function, args):
    resolve the function designator
    if selected
        report the arguments
        retain a return reporter for this call
    if a host procedure redirects
        repeat with the new function and arguments
    if the result is immediate
        report the complete result, then return it
    otherwise
        attach the return reporters to the interpreter frame

on DONE:
    report the completed packet in reverse call order
    deliver that same packet using the existing control rules
```

The simplest alternative is to wrap FDEFINITION with a closure. This interferes with operations that inspect the generic function or add a method through the original function object. The call service already has the callee and the arguments. Observe that service without changing function cells. Looking up the current binding during selection also lets a redefinition take effect under an existing trace.

The service must handle several details that a single call-site print misses.

1. A redirect can itself be traced. If APPLY redirects to a traced function, both selected calls must receive the same packet in the reverse order of entry. No extra JavaScript recursion is required.
2. Before a reporter writes a packet, keep its words live. A stream can be a Gray instance that executes Lisp and collects the heap. Use the existing root facility around the reporter. A return reporter may keep a rendered name as host text. It must not retain unrooted Lisp objects.
3. Output goes to the dynamically bound `*TRACE-OUTPUT*`. Reuse the existing debugger printer and `Streams.write`. Guard reporting so a traced stream writer cannot recursively trace itself. Restore the guard on every exit.
4. Nonlocal control transfers have no normal return packet. Remove the abandoned frame through the usual unwinder. Never invent a NIL result for the missing return.
5. For a selected primitive, fail the existing native identity guard. The native code then requests the ordinary call service. When the selection is empty, the usual primitive fast path remains available. This is stricter than the standard's allowance for open-coded functions and is testable for the existing guarded arithmetic operations.

An independent host map of traced functions would need its own garbage-collection roots and image codec. The ordinary symbol value cell already participates in both. The observer itself belongs to the running machine and is rebuilt in every new session. The image records names and function bindings only.

### ED and home paths are explicit platform services

A host grants an editor and optionally sets the local home directory. Use the existing `Session.platform()` object. Its documentation and `describe()` methods should expose the home directory and whether an editor is present without running the editor.

```ts
const s = new Session()
s.platform().home('/workspace/user/')
const selected: string[] = []
s.platform().editor(target => selected.push(printer(s.world).print(target)))
const capabilities = s.platform().describe()
s.evaluate('(ed "forms.lisp")')
s.evaluate("(ed '(setf score))")
s.platform().editor(undefined)
s.close()
```

The editor receives a borrowed Lisp word for the duration of the call. NIL enters or resumes the supplied editor. String and pathname inputs select files. Symbols and SETF names select definitions. This follows the [ED interface](https://www.lispworks.com/documentation/HyperSpec/Body/f_ed.htm). In tests, install an in-memory editor that updates a resident buffer and retains only host strings. Run the callback through the session's active call accounting. The default service reports the absence of an editor. It never discovers a terminal program.

Move the [USER-HOMEDIR-PATHNAME](https://www.lispworks.com/documentation/HyperSpec/Body/f_user_h.htm) registration out of `src/world/path-operations.ts`, which currently always returns NIL. Register it once in `src/world/platform.ts`. Reuse `parse` and `pathname` from `src/world/pathnames.ts`. A directory result has no name, type or version. For an omitted host, return the local virtual home. Use the same local home for `:UNSPECIFIC`. An explicit unknown host can return NIL.

Reading a process variable would tie the interpreter to the machine running it. Its path may have no meaning in the guest filesystem. The session already separates virtual file names from the explicit file provider. A pathname grant by itself cannot authorize a read or write. A saved image must not inherit a live editor callback or a previous machine's directory configuration. The restore setup hook can explicitly grant them again.

## Implementation and verification sequence

1. Run the host and binding probe with the existing Gate provider. The recorded probe used `HOME=/` for the subprocess and [SBCL's editor customization hook](https://sbcl.org/manual/index.html) with exactly one in-memory handler. A call delivered the requested definition name. No user files or environment values were consulted.
2. Install the explicit home and editor services. Test them with a collecting heap, invalid arity, an in-memory editor, removal of the grant, and an image saved and restored with and without fresh grants.
3. Register TIME, TRACE and UNTRACE in the same session initialization path as the other kernel macros. Use the call service for trace entry and completion. Retain no extra host pointers in the image.
4. Run direct tests with both execution engines and both toolkit checks modes. Include recursive traced functions, writer names, generic-function identity, dynamic output, an unrelated local function of the same name, a primitive under the native optimizer, zero and multiple values, a nested call through APPLY, a nonlocal transfer, explicit collection and resumed image state.
5. Extend `scripts/39-environment.mjs` in upstream registry order. Load each reviewed file with the existing fixture preparation. Run the registered expressions against RT and compare every approved packet with a fresh reference execution. Preserve any reference discrepancy as a separate archive-only observation. The two known third-argument APROPOS cases must remain visible. Verify that each new registration has exactly one observed result.
6. Run the independent tests on both worker architectures. The pinned SBCL registry comparison runs on x64. Record the Gate request IDs, errors and resulting measurements in the environment diary.

## Later

- A terminal editor user interface belongs to the embedding application. This ticket supplies the operation and a real in-memory test host.
- Multiple remote home directories require a host mapping model. The current guest filesystem has one local root.
- Conditional trace expressions and interactive stepping require a separate interface and are outside the standard trace forms studied here.
