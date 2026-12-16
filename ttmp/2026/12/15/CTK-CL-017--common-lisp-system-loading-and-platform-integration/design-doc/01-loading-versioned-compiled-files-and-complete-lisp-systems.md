---
Title: Loading versioned compiled files and complete Lisp systems
Ticket: CTK-CL-017
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/machine.ts
      Note: Crossing and nested call ownership
    - Path: repo://apps/common-lisp/src/world/session.ts
      Note: Current phase handling and submissions
    - Path: repo://apps/common-lisp/src/world/unit.ts
      Note: File-local slots and literal graph reconstruction
    - Path: repo://apps/common-lisp/test/phases.test.ts
      Note: Compilation effects and fresh loads
    - Path: repo://apps/common-lisp/test/unit.test.ts
      Note: Identity and stress fixtures
    - Path: repo://packages/mid/src/serial.ts
      Note: Existing versioned IR serializer
ExternalSources: []
Summary: Portable compiled files and stateful system loading
LastUpdated: 2026-12-15T10:05:43.542897629-05:00
WhatFor: Plan relocation, ASDF execution, synchronous callbacks and image recovery.
WhenToUse: Read before changing the file format, system loader, foreign call boundary or saved runtime.
---

# Loading versioned compiled files and complete Lisp systems

Read this guide in two passes. The first sections reconstruct the problem at the start of the ticket and the design choices made from those observations. For the implemented boundary, begin with [the final evidence](#implementation-and-evidence), then use the [ASDF chapter](../reference/01-how-ctk-runs-asdf-and-validates-a-lisp-build.md) and the ownership tables to follow the relevant files.

## Why loading a system is different from loading a file

A source file can define a macro that a second file uses when it is compiled. The first file must therefore do more than appear earlier on disk. The compiling Lisp session must already have loaded the macro definition before it processes the second file. A different session running the finished application needs the resulting definitions in the prescribed order. This chapter describes how to retain those relationships across processes, including after an edit.

A **compiled file** contains code plus instructions for reconstructing its literal data. A **system** is a named collection of components, such as files, with rules for preparing, compiling, loading and testing them. An **image** records live state at a chosen instant. Loading a file executes initialization. Restoring an image should resume with the saved definitions and data, without repeating their initializers.

The worked example lives in [scripts/sample](../scripts/sample/sample.asd). It exercises the package and load-time machinery in CL-014B and CL-014D. Read each heading in the listing as a different source file.

```lisp
;; sample.asd
(asdf:defsystem "sample"
  :serial t
  :components ((:file "package") (:file "ops") (:file "reader")))

;; package.lisp
(defpackage #:sample (:use #:cl) (:export #:next))

;; ops.lisp
(in-package #:sample)
(defmacro advance (place) `(incf ,place 1))

;; reader.lisp
(in-package #:sample)
(defun next ()
  (advance (car (load-time-value (list 40) nil))))
```

The first two calls to `sample:next` in a freshly loaded system should return 41 and 42. Each call accesses the same privately allocated list. Loading the same compiled files into a fresh process should begin again at 41. Saving the application after the second call and restoring it should make the next call return 43. If ADVANCE changes its increment to two, recompiling only `ops.lisp` would leave the old increment embedded in the compiled NEXT. Recompile `reader.lisp` too. In a new session the updated system should now return 42 and 44.

**Supported domain.** Build and load trusted, pinned Lisp systems on the qualified Linux x86-64 and AArch64 hosts, using the virtual machine (VM) and any native backend accepted by CL-016 and RET5. Support file compilation and loading through the Common Lisp APIs, a versioned artifact containing the compiler’s resolved language representation (Core), dependency-aware incremental builds, quiescent images for a matching runtime, and declared synchronous foreign calls with callbacks on the calling thread. A quiescent image has no outstanding calls, cleanup records or active external operations. Make every source root, output location, external library and startup policy explicit. Structural checks are necessary even for trusted build outputs because caches can be incomplete or corrupt. Executing arbitrary artifacts or system definitions from untrusted sources is outside the execution domain.

## Baseline before CL-017

The implementation checkout starts at `7a2a98a`. Its compiler contains the functional changes of the native review. The earlier checkpoints continue independently. You can reproduce the following results with the probes in `6343645`, which modified only this ticket. The observation in each row matters more than the command's exit status.

| Experiment | Observation | Consequence for the design |
|---|---|---|
| SBCL 2.2.9.debian, included ASDF 3.3.1, separate source and output directories | A clean build returns 41, 42. Editing ADVANCE and rebuilding cleanly returns 42, 44. | The two builds have distinct reference answers. |
| Compile and install the three files in order in one CTK compiler session | The units have 11, 18 and 15 literal slots. The consumer has three templates, one with a destination. | The existing builder already captures the load-time computation. |
| Close the compiler, then load its units into a separate session | VM and native agree with both reference answers. An independent VM gets 41 again. The native calls were genuine, with 15 invocations in each variant. | No live compiler heap needs to cross a process boundary. |
| Change only the provider, install the old consumer | The old consumer still returns 41, 42. | The cache must account for compile-time effects. |
| Ask CTK whether COMPILE-FILE and LOAD are callable and whether UIOP and ASDF exist | Four NIL values. The ASD reader reports `unknown package ASDF`. | Reading the system definition is already downstream of a missing bootstrap. |
| Load the concatenated upstream ASDF source | All 40 parts were assembled. Evaluation stops at source offset 49,448 in `uiop/common-lisp.lisp`. | The upstream implementation feature test needs a real CTK port. |

The [reference log](../sources/00-sample.log) contains actual compiler and VM values. The [archive probe](../sources/01-pins.log) records the successful loads of three package definitions. The [bootstrap probe](../sources/02-boot.log) records a detected blocker, not a passing ASDF build. It reports a feature list of `(:COMMON-LISP :CTK)`. The exposure of a host feature means the client may rely on that feature. Do not claim to be SBCL to select its code.

### How to divide the implementation

There are four work areas with independent ownership. They meet at already existing Session and Machine operations. A new intern should begin with the first one, then read about the others in order.

1. **Compiled units and file operations.** Produce versioned bytes and use them from Lisp and the host. The owner of `world/unit.ts` defines what those bytes mean. The owner of `world/session.ts` makes nested file operations share the dynamic environment. The loader must work with the already available in-memory and rooted Linux providers.
2. **Platform and foreign functions.** Supply the missing ordinary environment functions and a synchronous, explicitly installed C binding. Give every live external handle an owner and expose the lifetime to the image writer. The program should be able to stop a query by transferring to an outer CATCH.
3. **System execution.** Bootstrap the pinned UIOP and ASDF in CTK. Implement CTK branches in the portability layer where needed. Use the actual ASDF dependency and action methods. Build the application and upstream systems. Keep their tests as executable clients of this work.
4. **Restoration and end-to-end qualification.** Save the quiescent Lisp state, restore code and metadata into a new process, validate behavior across load modes, test the edited histories, and measure the costs. A full image can be developed independently with today's in-memory units. Only the integrated histories establish that it restores a built system.

Do not copy a modified compiler from another worktree by hand. Integrate the provider changes as commits. A short, local Gate exercise can cover an independent part before the combined run. If an upstream system exposes a compiler defect, first keep the triggering source and add a minimal, independently checked regression in the owning subsystem.

## Follow a file through today's compiler

At `7a2a98a`, `apps/common-lisp/src/world/session.ts` exposes three operations. `evaluate` executes source in a live World. `compile` takes source and a logical filename and returns an in-memory `CompiledFile`. `load` takes one of those files and returns the final result packet. A session owns a World with packages, symbols, changeable definition cells and a collecting heap. The file holds no reference to that heap.

```ts
const build = new Session()
const run = new Session()
try {
  const file = build.compile('(defun twice (x) (+ x x))', 'twice.lisp')
  const summary = file.describe()
  run.load(file)
  const answer = run.evaluate('(twice 21)')
} finally {
  build.close()
  run.close()
}
```

The answer is a borrowed array of tagged words. Decode or retain the result before the next submission. `file.describe()` only reports counts and the filename. It neither runs Lisp nor reads storage.

```text
build Session
    for each source form in order
        read -> expand -> process phases -> verify Core
        append template and literal slots with UnitBuilder.add
    finish -> CompiledFile
                      |
destination Session   v
    CompiledFile.instantiate
    for each template in order
        resolve names and allocate shells
        relocate Core -> fill fields -> check structure shape
        fromCore + saved bytecode -> Machine.run -> installed definitions
```

Core uses process-independent numbers for binding and control IDs. Its Lisp literals, symbol names and global targets are world-local words. `unit.ts` currently replaces bigint leaves with literal slot numbers represented as bigints. A slot is the file-local identity of a literal. Slots are shared across all templates in a file. For a cyclic pair the builder reserves the slot before following its fields. During loading it allocates the pair before filling its references. `CompiledFile.instantiate` registers loaded words as roots, resolves names at point of use, and visits units in order. Today `link` supplies the relocated, already lowered bytecode with `fromCore(core).set('bytecode', bytecode)`. This bypasses a second lowering. The source compiler calls `verifyCore` from `compileBytecode` in `world/bytecode.ts`. A reader of external data must establish its own evidence before those data can run.

Current tests in `apps/common-lisp/test/unit.test.ts` preserve cycles, repeated identities and independent loads under forced collection. Read `test/phases.test.ts` beside `world/session.ts` for phase decisions. Re-reading the original source during load could execute a user macro again. Copying raw heap addresses would confuse the two sessions. Retain the existing single instantiation path and add an external representation around its checked data.

## Define the external representation

A FASL is an implementation's compiled file accepted by LOAD. Common Lisp specifies behavior, not a portable interchange format for different implementations. The [file compilation rules](https://www.lispworks.com/documentation/HyperSpec/Body/03_bca.htm) and [literal-object rules](https://www.lispworks.com/documentation/HyperSpec/Body/03_bd.htm) determine what must survive reconstruction. The portable boundary here is between installations of this implementation with compatible schemas.

Use a versioned, deterministic UTF-8 data encoding for the first Core artifact. Encode records as tagged JSON arrays with exact field positions and arity, avoiding object-key ambiguity. Read `packages/mid/src/serial.ts` for an existing example of encoding large integers and block identities. Mid's format cannot express Lisp package resolution or object construction. Plain JSON serialization of live JS objects rejects bigints, loses negative zero and has no native object identity. Add a typed visitor over Core shared by capture, wire validation and relocation. Its exhaustive switch must distinguish Word fields from ordinary numeric IDs even when a future pass adds raw bigint metadata.

| Proposed section | Contents and checks |
|---|---|
| Header | Format identifier, schema and semantic runtime revision, required features, logical source identity, content digest and declared section lengths. Reject unsupported required features before constructing live objects. |
| Dependencies | Resolved systems, package expectations, compile-time inputs, compiler settings, reader features and pinned tool revisions. Keep the portable Core key separate from machine-specific cache keys. |
| Literals | Indexed object records. Encode arbitrary integers exactly, floats by format and bit pattern, symbols by home and exact name, uninterned identities by slot, SETF names through their accessor and compound data through graph edges. |
| Templates | Ordered verified Core bodies with typed slot references, lexical IDs, function signatures and source spans. Retain expansion origins for debugging. |
| Initializers | Ordered creation and initialization actions, reads of load-time slots and links to consuming templates. Each action states what it needs and what value it supplies. |

Here is a conceptual fragment. The integer in a slot reference is an index. The string in an integer literal represents the exact mathematical integer.

```text
literal 0 = symbol("SAMPLE", "NEXT")
literal 1 = integer("40")
action  0 = evaluate initializer Core for (list literal[1])
            store primary result in loadSlot[0]
unit    0 = define literal[0] with body using loadSlot[0]
```

The runtime list is allocated per instantiation. Only the computation that produces it belongs in the file. Reuse `UnitBuilder.add`, `ordered` and `CompiledFile.instantiate`. The first two already emit a destination and order initializer templates. The last one publishes the primary value, substituting NIL for a zero-value result. [LOAD-TIME-VALUE](https://www.lispworks.com/documentation/HyperSpec/Body/s_ld_tim.htm) requires the file compiler to process the initializer and arrange its evaluation in the load environment. Generate the action using the proper null lexical environment. The saved value must be reachable through every closure that uses it after instantiation returns. A read-only indication permits additional choices. Do not coalesce the two distinct mutable sites of a test that compares their identities.

For classes or structures with a [MAKE-LOAD-FORM](https://www.lispworks.com/documentation/HyperSpec/Body/f_mk_ld_.htm) method, compile its creation form and optional initialization form. Represent creation dependencies separately from references used only during initialization. Two instances can refer to each other during initialization once both exist. A cycle that requires constructing each instance first has no creation order. Diagnose it at action planning, identifying the involved slots. Never serialize the contents of a live JavaScript callback. At entry, `UnitBuilder.capture` already handles named structure records and their layout contracts. `world/load-forms.ts` handles user-defined construction through the existing generic protocol. Cells, live closures and weak references belong to the image problem. Do not add their process handles to the compiled-file format.

### Read and write at an actual trust boundary

Check byte limits from the configured artifact store before parsing. Bound decoded records, nesting, string and integer sizes, graph references, aggregate allocation and work budgets against the loader's available resources. Validate record tags and arities, unique section identities, section ranges, indices, symbol encodings and initializer dependencies before execution. Decode into typed records. Recompute the digest against the expected manifest, then validate Core shapes before and after relocation. A checksum detects corruption. Trust in the manifest must come from the controlled build input or authenticated distribution channel.

Publish a complete artifact through a temporary file in the configured output directory, close it, then rename it into the cache under the content key. Resolve paths within configured roots and check symlink traversal. Protect simultaneous writers with per-key publication or a single owning writer. A partial read must never be treated as a cache hit. When an incompatible artifact has trusted source available, the build planner may recompile it. The artifact loader itself should report the incompatible revision and path. Do not add translation shims for previous internal schemas.

```text
load(file, destination):
    data = decodeAndValidate(file, configuredLimits)
    with rooted literal graph and load slots:
        for action in data.orderedActions:
            resolve names needed by this action in destination
            allocate newly required literal shells
            fill fields and validate symbol homes
            relocated = relocate(action.template)
            verifyCore(relocated)
            packet = execute(fromCore(relocated))
            if action supplies a load slot:
                store primary value and link future references
        publish the completion record for this load
```

A package can be defined by an earlier action. Eagerly resolving every name before the first action would reject such a file. Keep structural validation separate from package lookup in execution order. A user initializer can perform external effects. A failed execution cannot generally be rolled back. Use a separate staging session for replaceable applications and publish it only after validation. A live interactive load reports its failing action and completed effects through the CL-013 condition mechanism.

The Lisp-level [COMPILE-FILE](https://www.lispworks.com/documentation/HyperSpec/Body/f_cmp_fi.htm) interface must provide the output pathname and warning and failure indicators. [LOAD](https://www.lispworks.com/documentation/HyperSpec/Body/f_load.htm) has its own success result, dynamic path bindings, readtable and package behavior. Do not expose the host's borrowed result packet as its return value. Implement these operations through the stream and pathname facilities from CL-014C. When Lisp invokes the loader inside a running evaluation, use an internal phase operation on the current machine. The public Session rejects reentrant submissions.

### Use a single authority for compiled code

In a running compiler, `FormStages` has two properties. Core specifies the language program, including the lexical identity of a variable. Bytecode specifies an execution with explicit packet, stack and control instructions. Either can be structurally valid while meaning something different. For example, a valid bytecode edit might change a literal index. Verifying both parts separately would miss the inconsistency. Save only Core and its referenced literal graph to disk. Derive the bytecode from it. A simple dump of both current in-memory properties would save some lowering time, at the cost of maintaining two schemas and an equivalence condition.

There is a subtle ordering constraint. The bytecode emitter can introduce a literal for NIL in TAGBODY. During file construction a bigint can be a slot number, including `1n`. In a live World the number `1n` itself represents NIL. Never lower slot-numbered Core and then interpret every numeric leaf as a slot reference. Instead, first map slots to live words, then request the bytecode stage. A destination with an incompatible environment must not be allowed to bypass name and type checks. Keep the fast in-memory path only when the compiler itself just produced the verified stages. Measure the path under `prepareLibrary` before changing it.

```text
file bytes                 opaque system manifest
   |                               |
check revision, lengths, digest <--+
   |
validate literal and Core records for every unit
   |
   +--> load slot references through the existing unit loader
          |
          +--> fromCore(relocated)
                 |
                 +--> compileBytecode -> verifyBytecode
                           |
               +-----------+--------------+
               |                          |
           Machine.run             Native.extend
             (VM)          flow -> sites -> transfers -> Mid
                                          |
                                      nativeWindow
```

For example, in `(setq x x)` the left and right x may both be lexical references represented by integer binding indices. A global assignment has a symbolic target, represented in memory by a Word. Give these two cases different wire tags. The reader of a lambda must also know which fields are binding indices and which are symbols. Look at `apps/common-lisp/src/world/core.ts` for optional and keyword arguments, including supplied-p bindings. A plain recursive search for numbers cannot make the distinction.

**Proposed host operations** keep the value in `CompiledFile`. The optional input policy is supplied by a bounded store or at decode time. Neither the format nor the loader should expose a raw modifiable copy of a live graph.

```ts
const source = build.compile(text, 'ops.lisp')
const bytes = source.encode()
const file = CompiledFile.decode(bytes)
run.load(file)

const observed = native(nativeWindow)
  .observe(exit => record(exit.file, exit.pc))
  .doc({ summary: 'Trace service boundaries while loading.' })
const consumer = new Session().files(root).use(observed)
consumer.load(file)

const info = file.describe()
const help = file.help()
```

The final two lines must never run user code or open files. Byte validation and structural verification happen as part of decoding. The host can require a digest in its own trusted manifest. Any policy for ignoring an old build belongs to the system planner. It cannot make a general LOAD silently compile some other file.

**Read these components in order.**

- `world/core.ts` defines the binding, lambda, expression and span grammars. `world/analyze.ts` checks their relationships. Extend the existing checker when it does not express a cross-reference invariant. Syntax at a byte boundary needs a separate shape check before entering that checker.
- `world/unit.ts` already orders custom creation and initialization forms using `tk.std.scc`. Check the destination dependency ordering from the decoded data. If a product requires itself before creation, report the involved slot at decode. Cycles made of fields linked after allocation remain legal.
- `world/bytecode.ts` owns the transition from Core and the instruction verifier. `world/native.ts` may attach executable code at load time only. Neither machine-specific opcodes nor the policy chosen for this run identify a source artifact.
- `world/session.ts` processes EVAL-WHEN and macro side effects. Keep the nested implementation beneath `submit`. A caller in Lisp may be several machine frames down when it requests a second file.
- `world/files.ts` and `world/path-operations.ts` resolve pathname designators. `world/stream-file.ts` defines ByteFile. `src/node-files.ts` walks components from an opened directory using Linux descriptors, refusing symbolic links and multi-link files. `world/file-system.ts` supplies the same operations over the memory implementation. Reuse this capability boundary for temporary files and publication.

### Lisp-visible operations and the nested load

Expand `KernelSession.fileScope` to install the pathname and truename appropriate to the active operation. Keep separate bindings for compiling and loading. A compiler handling `(eval-when (:compile-toplevel) (load ...))` can therefore see both. The reader must not consume the next form before the previous one has had the opportunity to change packages or reader macros. A file may also establish a dynamic handler around LOAD. Never start a second Session for that call.

```text
public host entry -> submit once
Lisp primitive ----> nested operation within the current Machine
                        |
                        + retain enclosing packet and dynamic state
                        + resolve source or compiled input using Paths
                        + establish file bindings and local result storage
                        + process source forms or instantiate a decoded unit
                        + close owned streams and restore enclosing handles
                        + return the Lisp operation's own values
```

[COMPILE-FILE-PATHNAME](https://www.lispworks.com/documentation/HyperSpec/Body/f_cmp__1.htm) and COMPILE-FILE must choose the same output, including when the caller gives a partial output pathname. Use an implementation-specific suffix so a directory can also contain files built by another Lisp. Exercise :OUTPUT-FILE, :PRINT, :VERBOSE and :EXTERNAL-FORMAT, diagnostic indicators and source path binding. Use the existing compiler condition machinery for warning and failure observations. Treat a source pathname, open character input and a compiled binary input according to the file or stream semantics of LOAD. Honor :IF-DOES-NOT-EXIST NIL. A stream supplied by the caller retains its owner. Match the external formats supported by the existing stream layer. A byte digest must always describe bytes before text decoding.

The simple filesystem alternative is to overwrite a path in place. That permits a second reader to see a prefix. Prefer a complete temporary file followed by the provider's rename in the same directory. Use per-writer unique temporary names, exclusive creation and cleanup on abort. The host owns directory authority and resource limits. Bound temporary storage as well as the input. A single writer is sufficient for the controlled integration workload, but a failed write must never publish a partial artifact.

**Regression matrix** uses the existing `test/unit.test.ts`, `test/phases.test.ts` and their successors. Test through the package entry point and through actual Lisp functions.

| Input | Observation |
|---|---|
| Signed integers outside the JS safe range, an exact ratio, negative zero, package aliases, displaced arrays and a self-referencing pair | Exact values, sharing, home and cycle identity after two independent loads. |
| A load-time site in a closure, a site returning no values and a pair of MAKE-LOAD-FORM instances | Initialization occurs per load. Each destination receives precisely its primary result. |
| A program with TAGBODY, variables assigned across lambdas, optional and keyword arguments | Relocated operands refer to their original bindings and NIL remains NIL. |
| An intentionally truncated artifact, bad digest, wrong revision, out-of-range reference or malformed control expression | The byte or structural decoder rejects it before any user initializer runs. |
| A nested file that changes a package, changes its readtable binding and transfers to a surrounding CATCH | Outer state remains available and Lisp cleanup runs in the established order. |
| Files built on one host and consumed in a new process on the other | A result comparison checks the portable boundary. Independent same-host round trips alone do not establish it. |

## Let ASDF plan the system

[ASDF](https://asdf.common-lisp.dev/asdf.html) defines systems, operations, dependencies and executable plans. UIOP supplies portable support code for paths, packages and operating-system interaction. A system definition is executable Lisp. Implementing a parser for a list of `:file` declarations would fail when a definition adds methods or conditional dependencies. Bootstrap pinned UIOP and ASDF source against the implementation. Document and test any necessary platform definitions in the implementation layer. Use ASDF's own action graph and operation methods rather than a second scheduler that interprets a subset of its grammar.

An action is an operation applied to a component. For SAMPLE the dependency from READER to OPS requires OPS to be loaded in the compiling session. Preparation includes the dependencies needed by the parent component. The following diagram omits ASDF's bookkeeping actions.

```text
package: compile -> load
                     |
ops:              prepare -> compile -> load
                                          |
reader:                                prepare -> compile -> load
                                                                |
sample:                                                    load complete
```

An artifact can be current on disk while the corresponding definition is absent in a new session. Record freshness separately from world-local action completion. Give ASDF the correct translated output paths and input metadata. Bind the source registry to the explicit pinned source roots. Use the [UIOP manual](https://asdf.common-lisp.dev/uiop.html) to inventory each exercised operation, including process invocation. Grant no ambient subprocess or network access as an implicit part of discovery.

```text
for action in ASDF plan:
    compileInputs = ordered declared files, producer artifacts,
                    implementation features and compile settings
    if compilation is required:
        key = digest(canonical(compileInputs))
        use validated cached result if its inputs match
        otherwise compile and publish, recording actual dependencies
    if load is required and its effects are absent in this world:
        load artifact and record its identity in this world
```

Macros can query arbitrary build state. Track declared inputs and any observed reads provided by the host. An undeclared dependency that cannot be reproduced must disqualify the action from cache reuse. Prefer conservative invalidation through the ordered dependency graph. Compare this with a candidate recording macro-provider digests and used exports. Retain selective invalidation only if clean builds and incremental builds agree after edits to macro bodies, exported names, reader features, constants and compiler policy. A filesystem timestamp alone cannot establish any of these facts.

After SAMPLE, exercise the pinned libraries in the table below. Preserve archive digests, licenses, ASDF/UIOP versions, features and test entry points in the report. [Alexandria](https://alexandria.common-lisp.dev/) exercises utility definitions in a reusable system. The [CL-PPCRE definition](https://raw.githubusercontent.com/edicl/cl-ppcre/master/cl-ppcre.asd) includes conditional components and a separate test system depending on Flexi Streams. Build the library, exercise matching and capture groups, then run its upstream tests with the real dependencies. Missing support for a test dependency is a visible gap even if loading the library works.

### Exact system inputs and the first port

[The ASDF distribution](https://asdf.common-lisp.dev/) contains its portability layer. `scripts/01-systems.json` lists the original archive size and SHA-256 digest from each Debian source manifest. `scripts/01-fetch.mjs` runs through `gate/61-pinned.ts`. The fetch verifies before extraction, uses a private temporary directory and publishes the complete dependent set by rename. A new pin changes the cache directory. Do not edit the shared inputs. Stage the required trees and any implementation port in a separate build root. Record the digest of the port with the system policy.

| Source | Revision | License as recorded by the input | Reason to include |
|---|---|---|---|
| [ASDF and UIOP](https://deb.debian.org/debian/pool/main/c/cl-asdf/) | 3.3.7.3 | MIT/X Consortium in header.lisp | Actual portability code and system planner. |
| [Alexandria](https://deb.debian.org/debian/pool/main/c/cl-alexandria/) | 8514d8e | Public domain / zero-clause MIT | Two source modules with non-serial dependencies. The test operation calls its suite in compiled and uncompiled modes. |
| [RT](https://deb.debian.org/debian/pool/main/c/cl-rt/) | a6a7503 | MIT terms in rt.lisp, LGPL notice on rt.asd | The Alexandria tests use RT on implementations without SB-RT. |
| [CL-PPCRE](https://deb.debian.org/debian/pool/main/c/cl-ppcre/) | a2ea581, system version 2.1.2 | BSD | Serial build with feature-dependent files, lexer and compiler closures. Its TEST-OP delegates to CL-PPCRE/TEST. |
| [Flexi Streams](https://deb.debian.org/debian/pool/main/f/flexi-streams/) | 4951d57 | BSD-2-Clause | Upstream CL-PPCRE tests use the actual encoding and stream implementations. |
| [Trivial Gray Streams](https://deb.debian.org/debian/pool/main/t/trivial-gray-streams/) | a7ead68 | MIT | The lower layer needs implementation-owned stream classes and dispatch. |

Read `scripts/02-boot.mjs`. The make script for this revision specifies one header, the fifteen driver files and twenty-four system files ending with the footer. Concatenating them in exactly that order is the upstream bootstrap recipe. Reusing the recipe avoids treating an ASDF system description as input to a compiler before ASDF itself exists. Run the trusted source with read-time evaluation explicitly enabled and retain the host's previous policy afterward.

1. Add a versioned CTK branch to the implementation check in `uiop/common-lisp.lisp`. Keep edits as a small, reproducible source patch or a checked transformation against this digest. Require a unique match at each edit. Include Linux, Unix and encoding features only for capabilities the selected platform actually provides. Add the implementation and architecture identifiers that the output translation code uses.
2. Work through `uiop/os.lisp` and `uiop/filesystem.lisp`. Use the declared source directory, output directory and an explicit settings map. The map can be empty. Source discovery must not read the user's environment, home configuration or network. Route any required functions to the CTK pathname operations. Keep optional process launch unavailable unless the embedding program intentionally supplies it.
3. Run the remaining driver, `upgrade.lisp` and `session.lisp`. Then follow the component model into `action.lisp`, `lisp-action.lisp` and `plan.lisp`. The last stages implement discovery, DEFSYSTEM, operation dispatch, registry and output translation. Add language regressions for new failures. A source change that skips an ordinary upstream method would invalidate the comparison.
4. Start the source registry with explicit roots and ignore inherited configuration. Stage SAMPLE and load by system name. Ask ASDF for the action order. Instrument operations with an observer or ASDF methods that preserve CALL-NEXT-METHOD, including all returned values. Run an ASD with its own PERFORM method and conditional dependency to check that executable definitions really run.
5. For Gray Streams, provide the CTK-specific fundamental classes and generics on top of the existing CLOS machinery. Connect built-in stream operations at the point where they otherwise require an internal stream. A Lisp-defined character or byte stream must accept normal READ, WRITE and CLOSE operations, including sequence operations. Test an independent user-defined stream before using Flexi Streams.

A simpler design would run SBCL's ASDF to produce a static list of filenames. The reference run is useful to compare the order, but the SBCL and CTK feature sets already select different test systems in Alexandria. Methods in an ASD can also observe a package created at a previous step. A static external list cannot implement this contract. The CTK evidence must give the actual implementation version, action sequence, test outcomes and skipped or failed cases. A successful SBCL build is reference evidence only.

### Which changes invalidate a consumer

Use ASDF's own dependency graph. The build service supplies identity and storage. This table separates operations that are often confused when a cold run is compared with a warm one.

| History | Compilation | Installation |
|---|---|---|
| Empty cache and World | Compile every required source in the ASDF plan. | Load the actions requested by the plan in order. |
| New World, complete cache | Reuse verified artifacts with matching dependencies. | Execute their load-time effects in the new World. |
| Same World, no changes | Retain prior completions when ASDF permits. | A repeated operation must not reset the counter. |
| Only OPS changed, identical timestamp | Recompile OPS and invalidate the expansion in READER. | Establish the current macro before processing READER. |
| Artifact removed or incomplete | Invalidate the affected build output. | Never execute an unverified partial object. |
| Image restored | Reuse the saved state after compatibility checks. | Continue the already initialized list from 42. |

Start with all transitive producer keys or the ordered prefix of completed prerequisites. Include the digest of the ASD, source bytes, configuration, source registry, reader and expansion policy, required compiler/runtime revision, and the effects the component depends on. Model compile-time side effects explicitly. A cached artifact that lacks required compile-only side effects cannot be substituted for the act of compilation in a new World without replayable evidence. Use a cache miss in that case. Store dependency evidence with the corresponding object and check both. The host is responsible for a trustworthy mapping from key to expected digest.

Try a narrower alternative for a system with independent branches. Record which expansion providers were used, edit one provider and compare clean and incremental outputs, including actions, error observations and definition identities. If the simpler strategy performs extra work, report the count. If the narrower strategy miscompiles a program, retain the reproducer and the conservative default. A macro may call a function through FUNCALL, inspect the package graph or use a reader-installed function during compilation. The syntactic names in a source form are insufficient to establish that all dependencies were observed.

For external code, start with familiar calls such as `(alexandria:iota 4 :start 3)`. In CL-PPCRE, exercise `SCAN` returning start, end and capture indices, `SCAN-TO-STRINGS` with unmatched groups and a compiled scanner reused on new text. Include a regexp that fails to match. Compare result packets with the reference. Then ask ASDF to run TEST-OP on each library. Preserve the upstream count and the invocation that produced it. The registered assertions, including skipped or expected-failure cases, belong in the record. An ordinary load or a count of files compiled is never a test count.

## Host interfaces and resource ownership

File encoding belongs to the portable application. The host supplies filesystem access, native installation and a place to publish images. `systems` accepts a live Session, its file provider and an optional explicit path to the pinned ASDF checkout. In this example the provider exposes `/cl-asdf/` and `/sample/` in the virtual root. `readEval()` authorizes the read-time computations in the trusted sources.

```ts
import { Session } from '@go-go-golems/ctk-common-lisp'
import { systems } from '@go-go-golems/ctk-common-lisp/systems'

const session = new Session().readEval()
const app = systems(session, files).sources('/sample')
app.load('sample')
const first = session.evaluate('(sample:next)')  // 41
const actions = app.actions().describe()
session.close()
```

`app.sources` and `app.artifacts` configure the loader before boot. An empty revision limits reuse to one installation. For a reusable cache, supply the revision of the trusted build and all choices the compiler cannot discover, such as host macros or externally provided code. A separate installation for an actual library can be composed as follows.

```ts
const active = new Session().readEval()
const selected = systems(active, files)
  .sources('/cl-ppcre', '/trivial-gray-streams', '/flexi-streams')
  .artifacts('/cache/', buildRevision)
  .observe(event => journal.record(event))
  .doc(({ params }) => ({ summary: 'Sources in ' + params.sources.join(', ') }))

const before = selected.actions().describe()
selected.perform('test-op', 'cl-ppcre')
const after = selected.actions().describe()
active.close()
```

Use the checked implementation feature additions in `scripts/12-gray-port.mjs` on an isolated copy of Trivial Gray Streams. Asking for `load('cl-ppcre/test')` installs test definitions. `perform('test-op', 'cl-ppcre')` asks ASDF to run the tests. The first operation can change `*FEATURES*` and invalidate the next action. Record that state transition in comparisons. An otherwise identical operation in an unchanged world will then demonstrate reuse.

All these operations are synchronous. A host may acquire source archives before entering the VM. Lisp calls to COMPILE-FILE, LOAD and ASDF methods run on the current machine. `actions().describe()` reports recorded actions without reading a system definition. Observers receive detached action identities, causes of invalidation, paths and outcomes at the actual event. `src/systems.ts` defines `SystemAction` and `Systems`. The ASDF methods at the bottom of that file supply the ordered input paths to `SystemFacts` in `src/system-facts.ts`. The latter hashes bytes and compares the cache record without learning input paths from that record.

For a saved system restore the same file grants and call `resume` inside the configuration callback to reconnect the implementation services. A new call to `boot` in place of `resume` would read the distribution again. `scripts/24-resume.mjs` demonstrates reuse after renaming the original ASDF source directory.

### Complete the environment observations from CL-015

`DOCUMENTATION.FUNCTION.T.9` in the ANSI investigation exercised names the current implementation does not bind. There are 26 missing functions. An entry in `world/names.ts` only establishes symbol identity. A callable must perform the requested work. Use the same inventory after integration, with an independent behavioral test for every family.

| Group | Operations | Owner and behavior |
|---|---|---|
| Files | COMPILE-FILE, COMPILE-FILE-PATHNAME, LOAD | The phase and file operations above. |
| Modules | PROVIDE, REQUIRE | Share the dynamic *MODULES* binding. Requiring an already present name returns immediately. Explicit paths pass through the same Lisp LOAD. Give the host an intentional module lookup rule. See [module operations](https://www.lispworks.com/documentation/HyperSpec/Body/f_provid.htm). |
| Clock and civil time | DECODE-UNIVERSAL-TIME, ENCODE-UNIVERSAL-TIME, GET-DECODED-TIME, GET-INTERNAL-REAL-TIME, GET-INTERNAL-RUN-TIME, SLEEP | Use the epoch already used by GET-UNIVERSAL-TIME. Return all nine decoded values. Distinguish elapsed time and process CPU. Express both internal clocks in INTERNAL-TIME-UNITS-PER-SECOND. Supply deterministic clock and delay functions for tests. |
| Search | APROPOS, APROPOS-LIST | Case-insensitive substring search by symbol name using accessible symbols. Deduplicate by identity and print the selected bindings to the established output. |
| Inspection | DISASSEMBLE, ROOM, INSPECT, DRIBBLE | Show actual code, heap statistics, object structure and terminal transcript activity. Use the existing output and stream interfaces. |
| Host identification | LISP-IMPLEMENTATION-TYPE, LISP-IMPLEMENTATION-VERSION, LONG-SITE-NAME, MACHINE-INSTANCE, MACHINE-TYPE, MACHINE-VERSION, SHORT-SITE-NAME, SOFTWARE-TYPE, SOFTWARE-VERSION | Report the CTK implementation and explicitly configured host data. Allow unknown optional information to remain NIL. Never discover a site by reading credentials or process variables. |

For [time encoding](https://www.lispworks.com/documentation/HyperSpec/Body/f_encode.htm) and [decoding](https://www.lispworks.com/documentation/HyperSpec/Body/f_dec_un.htm), use integer calendar arithmetic for Common Lisp years. A JS Date alone would introduce a finite year limit and its special treatment of small years. A deterministic UTC host policy is suitable for the build appliance. Honor explicit rational time zones and the Common Lisp sign convention. Check zero universal time, leap and century years, off-midnight zone conversion, short years, and values outside a JS Date's range. Test real and CPU counters by their units and monotonicity. Avoid an elapsed-time limit as a correctness assertion.

[DISASSEMBLE](https://www.lispworks.com/documentation/HyperSpec/Body/f_disass.htm) can show verified instruction indices, source spans and operands for a compiled function. Machine already associates closures with code and documents the difference between host functions and program functions in `functionInfo`. Display a host primitive's identity if it has no Lisp body. [INSPECT](https://www.lispworks.com/documentation/HyperSpec/Body/f_inspec.htm) needs a bounded presentation of cyclic objects. [DRIBBLE](https://www.lispworks.com/documentation/HyperSpec/Body/f_dribbl.htm) must record both directions of interactive activity and release its file on termination or session close. Recording only strings passed to the Session's output callback would omit input, rebindings and some output devices.

Plain Session construction should retain a useful working default. Reuse `Documented` for configurable host services with a narrow fluent surface. Configuration methods describe a capability, callbacks execute when the operation actually occurs and passive descriptions must not read the clock or force a pending IO operation. Keep Node-only process and C interfaces in a host entry point, as for `@go-go-golems/ctk-common-lisp/node-files`. The compiler toolkit still has no runtime dependency on a Lisp host.

### Foreign functions and callbacks

A foreign function uses a calling convention outside Lisp. Start with reviewed, explicit C signatures for fixed-width scalars, pointers to bounded byte buffers, opaque resource handles and synchronous callbacks. Generate C bindings from these declarations in a host-only component. Build against the pinned library and Node headers on both target hosts. Reuse [Node-API](https://nodejs.org/api/n-api.html) for calling back into JavaScript from synchronous native code. Keep this separate from Mid's scalar native runner, and from CL-016's `nativeWindow`. The latter is an in-process synchronous compiler target with a borrowed numeric array. It has no callback, resource or string ownership contract. Sharing that calling convention would violate the lifetime of its scratch array.

Use a real in-memory SQLite database as the first client. Its [row callback contract](https://www.sqlite.org/c3ref/exec.html) supplies borrowed columns valid during a callback, and a nonzero return stops iteration. This provides a concrete way to exercise both normal processing and a Lisp exit. Translate SQL NULL separately from an empty string. Expose a Lisp wrapper that opens, queries and releases the [in-memory database](https://www.sqlite.org/inmemorydb.html) with UNWIND-PROTECT.

1. Retain the Lisp closure in the World, root callback inputs and establish a per-call record in the active Machine. Store an opaque identifier on the foreign side. Copy Lisp strings into owned buffers before giving C a pointer.
2. On each row copy foreign data before returning, call the retained closure with `Machine.call` and permit collection or recursive Lisp calls. The record holds any pending result, condition or transfer in the root set.
3. A transfer leaving the callback must stop the C operation through its documented cancellation mechanism. Return to the outer native binding, release temporary buffers and callback ownership, then deliver the pending transfer through the Lisp unwinder. Today `Machine.unwind` raises a `Crossing` when it reaches the nested call boundary. Catch it inside the callback wrapper, root its packet explicitly, and propagate it in the outer host primitive only after `sqlite3_exec` has returned. No host exception may escape across C frames. Running an outer cleanup while the C library still uses the resource could free it prematurely.
4. Close handles deterministically and release host references. Test collection during a row, early exit, failures and a subsequent valid query. Verify the handle is never serialized or reused after close.

#### From an API declaration to an owned callback

A concrete C binding has a type signature, parameter lifetime and error convention. Prefer a small declaration grammar with typed arguments and a callback result. A generated wrapper performs integer and range checks against the C declaration, converts a buffer to an address and length for exactly one call, and maps an opaque handle to the binding that owns it. Use the already pinned `sqlite-3.54.1` source from Gate's C workloads. `apps/workbench/build/projects.ts` locates its amalgamation. The host should build and load the binding from reviewed declarations only. Lisp receives functions and handles, never a compiler command, arbitrary library path or numeric pointer.

```text
Lisp CALL -> Machine primitive -> C binding -> sqlite3_exec
       |                                     |
       |                       borrowed row buffers and SQL NULL
       |                                     |
       |                heap scope <- copy columns and labels
       |                                     |
       |                         Machine.call(row closure)
       |                                     |
       |                    save pending transfer, cancel walk
       |                                     |
       +-- unwind after C return <-- release temporaries and roots
```

The figure shows the cancellation branch. An ordinary callback returns a continue/stop decision. Key the pending state by call, so that a query inside a callback cannot overwrite the outer callback. The cheapest alternative is to accumulate a result array in C and invoke Lisp only after the statement completes. That changes early stopping, nested queries and the ordering of effects. It also removes the lifetime transition this experiment must test.

An approved embedding can register this family of bindings with a session, call ordinary Lisp code and close them with the same owner. Expose counts of open handles, calls and retained callbacks as observations. Installation is explicit. A restore must receive a matching set of registered definitions. Do not allow a saved numeric identifier to regain authority over a new database. For tests use an independent C operation on a signed scalar and bytes, an SQLite read with Unicode, SQL NULL and empty strings, nested row calls, nonlocal exit and allocation stress. Check handle retirement, transfer values, cleanup count and subsequent use of the session in both backend modes. Include a database error and close during active use. A callback must not free a connection that still has a C frame.

### Restore an image without replaying effects

A compiled system plus a manifest of startup actions is simpler than a saved heap. It cannot restore the mutated list containing 42 after two increments. Implement a snapshot of a quiescent World by walking its reachable graph with image-local object IDs. Include definition cells, packages, initialized load slots, shared mutable storage, closure environments, code pool descriptors and entry identity. Preserve weak semantics by establishing strong reachability before reconstructing weak edges. Reuse the literal graph machinery for compatible records. Store verified code templates rather than native addresses. Rebuild machine metadata and map host primitives by stable registered names. This requires retaining reconstructible templates for reachable closures, which the current machine's pool metadata does not promise.

Require explicit save and restore hooks for resources such as streams and foreign bindings. An active SQLite connection cannot be restored from its numeric handle. Require it to close before saving and reopen through an authorized startup action if the application requests it. Refuse unregistered external resources at save time. Compare with the [SBCL image and foreign object documentation](https://www.sbcl.org/manual/) for platform concerns. Revalidate versions and package state, rebuild code, connect allowed resources and enter the saved top-level function only after verification. Test the third NEXT result from the opening example and prove the initializers did not execute a second time.

#### What a live image actually owns

A definition cell is a changeable association between a symbol and a value, function, macro or another definition. A closure can retain an earlier function after the global cell has been changed. Serializing only the current named definitions would lose such a closure. A class instance can have the same property with respect to its layout. The layout active when the instance was created may differ from the class's latest layout. Save the graph of objects at quiescence, including the identities shared by more than one of these roots.

| Owner | Authoritative saved state | Rebuilt on restore |
|---|---|---|
| `world/heap.ts` | Live object kind, raw numeric fields and typed references, mutable and weak cells. | Arena offsets, fresh handles, collector metadata and free capacity. |
| `world/world.ts` | Exact package names and aliases, interned and uninterned symbols, imports, shadows, exports, use relationships and cell contents. | Package indices, root registrations, constant protection and local identity versions. |
| `world/machine.ts` | Reachable Lisp procedures, code descriptors, literal pools, closure captures and function documentation. | Map from fresh pool identities to code, primitive callables by registration and optional executable code. |
| `world/class-layouts.ts`, `world/nominal-types.ts`, `world/structures.ts` | Class identities, inheritance and structure constraints, effective layouts, retained versions and pending changes. | Traced layout links and lookup indices. |
| `world/generics.ts` and `world/method-combinations.ts` | Generic signatures, methods, specializers, qualifiers, combinations and bodies. | Dispatch tables and cache entries derived from the restored definitions. |
| `world/readtables.ts`, `world/streams.ts`, host bindings | Lisp reader hooks, logical stream state, externally registered resource names and explicit startup instructions. | New host capabilities, standard IO endpoints and permitted resource providers. |

The existing garbage collector already distinguishes raw fields and traced references in `layouts`. For example, the first field of a closure denotes code, while the remaining fields can retain a pool and captured cells. Integer limbs are arbitrary data even if their low bits resemble handles. `Heap.attach` adds metadata edges from owners, and `Heap.roots` establishes independent liveness. Reuse these distinctions. Do not retain an extra World indefinitely to explain its identity mapping.

A program pool currently retains bytecode, with optional machine code, and has a heap attachment for the names embedded in instructions. It does not retain a reusable global file. For a matching runtime the simplest complete image can store the verified program in its own versioned representation, including all name edges. Alternatively keep validated Core per live pool and re-lower after reading it. Use the latter if reusing the typed file visitor avoids maintaining a second instruction grammar. Measure the extra retention and restore cost. In either case bind the correct pool and captures directly. Calling `Machine.run` on every restored pool would execute its top level again. Extract the pool installation work from `run` so callers can create a callable unit without invoking it. Reclaim generated code through the same mechanism used for ordinary session code.

Host primitives require special treatment. `Machine.procedure` and `Machine.binder` currently encode negative host indices. These are local implementation details. Bind a primitive to a known built-in name or an explicit registration, and bind a closure built by a shared binder to that binder plus its actual captured word. Rebuild the bootstrap host callbacks in the destination. Check the identities and representation revision before trusting a previously saved procedure. Reject a user-installed opaque callback without a declared restoration policy. JSON serialization of arbitrary internal properties would drop functions and confuse Map entries with plain data. Use records owned by each component and explicitly list what is saved.

```text
save(session):
    check idle machine, inactive file actions and registered resources
    finish strong collection and clear dead weak targets
    assign image IDs to symbols, packages, live handles and code pools
    encode roots, metadata owners and typed edges in terms of image IDs
    record runtime identity, host requirements and entry point
    publish complete bytes

restore(bytes, authorizedHost):
    validate header, sections, bounds, tables, edge types and requirements
    create a new session with the required host registrations
    reserve package, symbol and object identities before following edges
    connect fields and metadata through a temporary rooted index
    verify and install code without running its top-level initializers
    reconstruct lookup and reachability indices, then release temporary roots
    verify the World and return the session to the host
```

There are two common mistakes to avoid. First, a host reference retained for the duration of the export is not automatically a saved application root. A temporary debugger object can otherwise keep data alive in the restored program. Second, a weak edge cannot decide which objects enter the image. Establish strong liveness and then restore a weak link only when its target has a corresponding live identity. A stress test needs both a cleared weak link and another whose target is also strongly reachable. A simple heap of lists alone misses both failures.

`Session.image()` creates a reusable image builder. Inspection reports the chosen entry without evaluating it. The caller below assumes that SAMPLE has already advanced twice. The host reconnects the ASDF service using the same virtual registry, output path and build revision. `scripts/48-query.mjs` adds the SQLite bindings to that configuration.

```ts
const saved = session.image()
  .entry('SAMPLE', 'NEXT')
  .doc({ summary: 'Preserve the counter after its second application.' })
const plan = saved.describe()
const bytes = saved.save()
session.close()

const fresh = restore(bytes, s => {
  systems(s.readEval(), files).sources('/sample').artifacts('/cache/', buildRevision).resume()
})
try {
  const result = fresh.start()  // 43
  const name = fresh.world.package('SAMPLE').find('NEXT')!
  const second = fresh.call(name)  // 44
} finally {
  fresh.close()
}
```

`start` resolves a name against the restored package graph. `call` accepts a live designator from that same World. Passing a symbol observes redefinition. Passing a retained closure invokes that implementation. The session protects the most recent return packet. Call `world.retain(word)` and later `release()` to keep a value across multiple submissions. Such external roots protect the live process during export but do not make their contents part of the saved application.

The simplest independent control is a new load of the same file. It returns 41. A second control increments an external count during initialization and records each callback. Restoration must leave that count unchanged. Run the producer and consumer in separate processes, retain an old function alongside a replacement, mutate a captured cell visible from two closures, and verify that a type or method redefinition takes effect after restoration. Use cyclic data, arrays sharing storage and a macro defined in the saved state. Exercise native-to-VM and VM-to-native restoration. Copying an address across processes, re-reading a source or silently falling back to the original environment would make these tests misleading.

### Costs to report and the decision each informs

The RET5 transfer study is a useful warning. Avoiding copies decreased CPU work but left the measured native route slower than bytecode on the selected applications. Do not turn on automatic native compilation for the system loader based on the availability of the target. Select a backend explicitly. Report separate phases with a checksum and action counts alongside each sample.

- **Producer.** Count source bytes, forms and generated units, literal records, compile events, artifact bytes and compile elapsed and CPU time. Keep one-time compiler initialization visible. Include any compile-only computations.
- **Consumer.** Count decode and structural checks, relocations and initializers, load duration, allocated words, collections, peak resident bytes and native linking costs. Distinguish loading an artifact from reusing an already installed function.
- **Edited system.** Record which inputs changed, what the previous key was, the actual actions repeated, cache hits and the final observations. Compare to a clean build at the same edited revision. Report the conservative invalidation experiment alongside any narrower candidate.
- **Saved image.** Measure export bytes, time and object count, import through readiness for the first call, and that call separately. Show the post-restore result and independent proof that initialization was not replayed.
- **Foreign call.** Include row count, payload lengths, nested callbacks, successful and aborted transactions, peak retained handles and root release. Keep timing separate from forced collection runs.

On uu, alternate the order of the modes so each occupies each position once. The number of positions determines a complete balanced cycle. Calibrate repeated steady-state batches to isolate timer resolution, leaving cold process samples distinct. Keep the individual rows and report spread, CPU assignment and sibling traffic. Compare SBCL using the same source, configuration, expected application behavior and comparable phases. Label the SBCL FASL and process-image measurements by their own implementation version. No time ratio can substitute for the behavior checks.

### Compare four loading policies on the same component graph

`scripts/46-runs.py` drives a private filesystem per implementation and rotation. Pass the pinned source root and `vm`, `native`, `selected` or `sbcl` for an untimed correctness job through Gate. The measurement entry point is `scripts/46-timing.sh`, invoked only on a reserved CPU through `tools/bench/uu.sh`. The correctness probe for SBCL saved a core after printing 42, resumed in a new process, read another line and returned 43. The probe also established that `wait4` returns per-child memory counters here. A child owns one Lisp process. Each role starts from a distinct state.

| Role | Initial condition | Observations |
| --- | --- | --- |
| Cold | Empty cache, original source, new process | Ready, boot ASDF, compile and load all three components, return 41 and 42, save, exit. |
| Restored | Cold image, original products and stamps | Restore through ready, return 43, load unchanged with no component actions, return 44, calibrate and measure calls. |
| Warm | Fresh process, existing products, original source | Boot, load three artifacts, return 41. A second load performs no component actions and the next call returns 42. Change the macro and check that only ops and reader recompile and reload. The replacement counter starts with 42, then 44. |

Keep each product's original stamp until after the restored role has completed. Changing stamps in an otherwise unchanged image run caused three real SBCL load actions. For the warm role the three epochs of source, products and edit are spaced at file-date resolution. Separate experiments in `24-resume.mjs` preserve timestamps even on edits to exercise CTK's additional content validation.

`46-protocol.lisp` installs the same ASDF method qualifiers for the two implementations. Before methods push the process clock and after methods record elapsed CPU time, operation and component name. This measures inclusive action cost, including any protocol overhead. The controller checks the exact names for each operation separately. Use the difference between the complete LOAD request and these actions to investigate planning and bookkeeping. The residual includes I/O, protocol traffic and any observer work. It is not a direct ASDF planner timer.

The simplest comparison uses just the default VM and SBCL. That misses two material choices the application controls. A full native session selects the existing backend before the first ASDF request. A selective session configures that same backend for only `/sample/` sources and the driver, based on the relocated Core spans. Its remaining forms use the VM. Both require positive native entry deltas on the measured calls. Neither mode adds a second bytecode interpreter. At cold startup the Session installs its bootstrap before the application selects a backend. On image resume all reachable pools can use the configured backend. Account for that asymmetry when explaining restore costs.

```ts
const target = native(nativeWindow)
session.use({
  compile(graph, world, isOriginal) {
    const file = graph.get('core').lambdas[0].body.span.file
    if (file.startsWith('/sample/') || file === '46-protocol.lisp')
      return target.compile(graph, world, isOriginal)
  }
})
const next = session.world.package('SAMPLE').find('NEXT')!
const values = session.call(next)
const counters = session.describe().native
```

Startup includes process creation, module import and runtime initialization. First-call wall time includes a controller round trip. Process CPU excludes the controller. ASDF boot includes loading instrumentation. Export includes writing the file and exiting. The dedicated steady loop accumulates a sum in Lisp. The controller independently predicts `n × initial + increment × n × (n + 1) / 2`. Starting with one iteration, double until the batch takes at least 100 ms, making a 1 ms disturbance at most one percent of that observation. Reuse the count in a separate sample with its own checksum. Report the range and median over one rotation per position. The four policies occupy each position exactly once. This design cannot establish a tail latency percentile.

### What the four policies cost

The [balanced run](../sources/cl17-timing.txt) used tree `78b8100d6307ab90` at `16b9b75` plus the working changes. In [the host record](../sources/cl17-systems.state.txt) CPU 15 on uu was at 3,790 MHz at each endpoint. Its seven siblings recorded between 0.4% and 1.5% activity. Other work ran on the remaining cores. The workload occupied the reserved slot for 2,022 seconds. It ran CTK on Node v24.18.0 and SBCL 2.1.11.debian with ASDF 3.3.7.3. This is one application on one host.

The [summary reader](../scripts/47-summary.py) checks all 920 [records](../sources/cl17-systems.jsonl) from 48 processes. That count comes from three process roles for each of four implementations in each of four rotated orders. It verifies exact component sequences, versions, positive native execution, the counter after each restart and edit, and the sum of all increments during each batch. Read [every median and range](../sources/47-summary.txt) before comparing small differences. The four rotations test order effects. They provide little information about rare delays.

| Median observation | VM | Eager native | Selected native | SBCL |
|---|---:|---:|---:|---:|
| Process through first cold answer, s | 29.040 | 149.992 | 28.904 | 1.586 |
| ASDF and driver bootstrap, s | 27.423 | 147.430 | 26.961 | 1.487 |
| First system build and load, ms | 671.53 | 1,425.62 | 1,030.92 | 87.53 |
| Component compilation CPU, ms | 96.21 | 246.23 | 165.21 | 5.13 |
| Component loading CPU, ms | 56.07 | 208.85 | 160.93 | 0.72 |
| Load existing products in a fresh process after boot, ms | 566.87 | 1,390.67 | 843.65 | 84.91 |
| Same-process request with no actions, ms | 427.10 | 665.07 | 367.48 | 2.06 |
| Rebuild after editing the provider, ms | 409.89 | 1,025.72 | 685.23 | 5.41 |
| Save request through process exit, ms | 692.58 | 843.89 | 753.57 | 1,568.78 |
| Restore through first answer, ms | 2,201.82 | 67,420.28 | 3,215.71 | 5.92 |
| Steady restored invocation, ns | 39,310 | 52,428 | 58,321 | 7.645 |
| Peak RSS during restore process, KiB | 310,622 | 1,444,350 | 326,518 | 31,488 |
| Compiled application files, bytes | 4,901 | 4,901 | 4,901 | 2,527 |
| Median image size, bytes | 4,544,091 | 4,544,103 | 4,544,076.5 | 43,173,488 |

Each process total sums its observed phases before taking the median. Each component CPU counter measures an inclusive interval between two ASDF methods. The rest of a system request includes discovery, planning, validation and other work. Saving includes shutdown. The fractional image size is the midpoint of two observed sizes. The files themselves have integer lengths. The CTK cache, including state records, occupied 8,027 bytes for the measured tree. The comparison uses the product and state format of that tree.

A cold load compiles and loads `package`, `ops` and `reader` in order. The unchanged warm load runs just the three load actions. Repeating it requires no component actions but still visits the system manager. After the macro edit only `ops` and `reader` recompile. The state initialized by the program returns 41 and then 42. A restored process returns 43 and 44. The edited program increments by two from a newly loaded 40, returning 42 and 44. This order distinguishes correct resumption from executing initialization a second time.

For the small counter task the restored VM executed about 68 bytecode instructions per increment. Both native policies made approximately 11 machine entries per increment. Restoring eagerly linked 1,054 program pools and left 16,426,576 executable bytes live. Selecting only application code and the driver linked 11 pools and kept 160,880 bytes live, out of the same 1,054 installed programs. The smaller resident code set improved time to the first answer substantially. The steady-state call comparison was unfavorable to both native policies. Use bytecode for this program. The figures support directing code-generation effort toward proven hot operations and measuring both build and execution. They provide no evidence that enabling native compilation for arbitrary functions will accelerate an ASDF system.

The steady comparison times the Lisp loop, including its indirect `FUNCALL`, counter update and checksum addition. The worker amortizes the single request and reply over a separately calibrated batch. CTK used 2,048 to 4,096 invocations in its restored batches and SBCL used 16,777,216. The mechanism described above preserves an independent sum even though the number of preceding calibration calls varies.

### Reopen a system with a foreign dependency

The integration exercise uses the trusted in-process SQLite binding. An ASDF component defines a function that opens a private database, passes a Lisp closure to a query, collects rows and closes the database on every exit. Save only after all handles and callbacks have been released. The function can then be invoked through the stored entry with a newly registered module. Its ordinary Lisp cells survive export. The connection and the query cursor have process lifetimes. A simpler test could call SQLite outside ASDF and restore SAMPLE independently. It would miss mistakes in the package and callback registrations established while a system is loaded.

```text
install fresh module → boot ASDF → load dependencies → invoke report
                                                       ↓
                                              assert zero handles
                                                       ↓
restore registries ← install fresh module ← read saved program
       ↓
verify no callback on resume → invoke report → compare rows and generation
       ↓
change provider → rebuild dependents → call saved name against new binding
```

### Transfer ownership at the native loader

Running ASDF twice under the same eager backend exercises a different resource boundary from the direct C bindings. In r8285 on bling, CL-PPCRE's feature change triggered a second compilation. V8 reported 4,062.9 MB live at its last collection. `scripts/49-window.mjs` isolates one linked function returning 42. Under Node's explicit collection flag an unretained control disappeared across a task boundary. With a callable window, both the input and private compiler IR stayed reachable. Closing the native handle and retaining the wrapper made no difference.

In `packages/run/src/native/window-image.ts` the compiler, target assembly and loader stages use closures. The returned functions can retain the enclosing scope for the entire lifetime of the native window. The simplest response would increase the process heap limit. It leaves a path from each additional installed function to its compiler data. Instead construct the published methods in a separate top-level function whose arguments consist of the private native handle and byte count. The C methods require the original receiver. Detaching those two functions directly would break the checked object identity. Closing one handle must still leave another reference to the same code callable. Measure reachability, live bytes and the actual two-load application. Treat a weak reference observation as evidence on the tested runtime, not as a language guarantee about collection schedules.

### Compare the original system-construction programs

CL-015 recorded no executed system-construction cases. This ticket exercises the complete pinned chapter. The archived inventory names 26 compile-file entries, 27 load entries, seven compilation-unit entries, four feature assertions and 13 module entries. Two top-level loader variable observations occur in the registry but not the standard upstream driver. Keep that disposition even when the idle CTK session evaluates both. Never promote a registered name to a comparison on its own.

`scripts/50-construction.mjs` will reuse the CL-011 registry reader and CL-015 fixture and comparison functions. Load five reviewed files from the verified archive in their own driver order, after the upstream package, RT and required auxiliary definitions. Archive verification uses the full SHA-256 recorded in the registry reader. The controller supplies an isolated filesystem with a private copy of the sandbox. CLTEST logical names resolve there. Two fixture sources refer to the compile and load path variables with read-time evaluation. Enable that capability only inside this trusted session. For SBCL, the existing register script evaluates approved original pending bodies in the extracted sandbox. Distinguish the package and readtable chosen inside a test, the active dynamic bindings of the loader, and the values visible to a subsequent top-level call.

The simplest comparison would generate short equivalents of each case against the TypeScript loader. It omits APPLY through a function designator, dynamic keyword defaults, nested file scopes, warning handlers, abnormal transfers and the original expected value packet. Evaluate the actual RT expression once, compare via its upstream equality function and record the printable packet for independent comparison. After the VM run, repeat through the native backend and require real entries while exercising the named programs. Report the two omitted cases as archive-only. If the host oracle disagrees, preserve its diagnostic and the archive expectation separately.

In the first complete x64 run, all 77 cases matched the archive in both modes of both backends. The first capture at `5716658` recorded 2,381 native invocations per checks mode. SBCL reported the expected packet on 74 of the 75 pending programs. The discrepancy was `COMPILE-FILE.2`. That source issues a style warning while compiling. Its helper checks the second value and found it false under the tested SBCL. [COMPILE-FILE in the HyperSpec](https://www.lispworks.com/documentation/HyperSpec/Body/f_cmp_fi.htm) distinguishes warnings from failure. A detected style warning contributes to the warning flag and does not make compilation fail on its own. `Conditions.compiling` and `Conditions.signal` maintain those two observations across dynamic condition handling in CTK. Keep the extra SBCL observation separate from the expected values.

The file tests had one outstanding program, `FILE-WRITE-DATE.4`. It needs the LOOP implementation and the helper definitions for wildcard tests. The current [capture](../sources/50-results.txt) includes the whole group of ten date programs to ensure the helper context remains faithful. Each run matched 87 archived packets with 3,272 native entries in the native runs. Nine date names had already run at CL-014C. Adding all ten to the previous total would be a counting error.

The [ledger](../scripts/51-ledger.py) checks the packets against the previous chapter assignments and compares the exact set of test names with earlier observations. It includes all 209 environment cases from [the platform capture](../sources/39c-results.txt), of which 57 had already run. Thus 15,040 previously observed names plus 296 observations minus 66 repeats give [15,270 of 21,829](../sources/51-coverage.tsv). The historical union records an observation at least once. It cannot establish a result for every architecture, backend or later source tree.

### Regression analysis for retained native code

A native CL-PPCRE test job exhausted V8's heap on each host. The host object that published a machine-code mapping also retained both the input Mid program and the loader's private working copy. Changing the Lisp collector would leave both references intact. The small [control experiment](../scripts/49-window.mjs) keeps the executable reachable, drops its input, requests collection between turns and reads a weak reference to each program. A call returning 42 proves that testing collection did not dispose the executable. Keeping the closed handle live checks a second lifetime.

`packages/run/src/native/window-image.ts` now constructs the published object in a separate function with only the native receiver and byte count. Its methods retain those arguments. Both references to IR were cleared in the [x64](../sources/49-window-x64.txt) and [AArch64](../sources/49-window-arm64.txt) observations. Weak references are diagnostic observations. The decisive result is [r8365](../sources/cl17-reload.txt) at the ordinary heap limit. It performed all three loads without inserting host collections between them. CL-PPCRE changes its Lisp features, so the second load rebuilt the same 43 sources. The third rebuilt none. A real match with both capture groups succeeded on each load.

| Measurement | [x64](../sources/49-reload-x64.txt) | [AArch64](../sources/49-reload-arm64.txt) |
|---|---:|---:|
| Process peak RSS, KiB | 1,742,920 | 1,911,120 |
| V8 used heap after the last call, MiB | 1,239.78 | 1,089.33 |
| V8 used heap after explicit Lisp and host collection, MiB | 235.21 | 233.32 |
| Remaining program pools | 1,709 | 1,709 |
| Live executable bytes after collection | 15,924,792 | 45,629,080 |

Peak resident memory includes allocations outside V8. Live executable bytes refer to materialized native programs and depend on target and collection history. Neither figure measures garbage reclaimed by V8. The application still has a substantial resident set. CL-018 must follow equivalent live sets across further edits and check the individual owners.

### Trust boundaries on the integrated tree

The supported caller controls the Lisp source, host module definitions, toolchain, archive selection, filesystem root and cache writers. Applications execute general Lisp. An installed native module can execute C in the host process. Start by deciding which code the operator is willing to execute. None of the following checks grants permission to execute an uploaded program.

A maintainer reviewing a bug should locate the first component that sees the relevant representation. Consider four examples.

1. **Damaged compiled file.** The [artifact decoder](../../../../../../apps/common-lisp/src/world/artifact.ts) checks the format, declared length and checksum, accounts for nesting and items and uses strict text decoding. This validates the container. [decodeUnit](../../../../../../apps/common-lisp/src/world/unit-wire.ts) expects `CTK-FASL/1` with runtime revision `ctk-cl-core/2`. It accounts for integer and literal work, validates every field reference and array displacement, and checks the order of load-time destinations. A checksum-only implementation would accept a malformed graph whose checksum was recomputed. [Portable file tests](../../../../../../apps/common-lisp/test/portable.test.ts) exercise exactly that distinction.
2. **Output changed during planning.** [SystemFacts](../../../../../../apps/common-lisp/src/system-facts.ts) binds the output digest to the source inputs and the compiler policy. [The file loader](../../../../../../apps/common-lisp/src/world/file-loader.ts) reads the selected open file. A check on a filename alone could inspect one object and load its replacement. Publishing a file by rename keeps an ordinary reader from seeing a prefix. A record and the file it describes remain separate publications. A mismatch invalidates the reuse decision. Keep different writer policies in different roots and sources stable throughout one plan.
3. **Attempt to reopen live I/O.** [The Linux provider](../../../../../../apps/common-lisp/src/node-files.ts) starts from an open absolute directory, resolves individual components using the current directory descriptor and refuses traversal through symbolic links. The provider requires procfs, regular files and host control of mount layout, hard links and root ancestors. The simpler path concatenation approach loses the directory identity between validation and opening. [Provider tests](../../../../../../apps/common-lisp/test/files-provider.test.ts) also exercise the in-memory implementation. An image can retain logical state of eligible streams but cannot transfer an open file descriptor. Close or release external resources first.
4. **Different machine or Lisp library.** [restoreImage](../../../../../../apps/common-lisp/src/world/image.ts) consumes `CTK-IMAGE/2`, verifies the embedded library digests, reattaches host identities and reconstructs environment and code roots. The receiver can compile its own native code. Reusing a host pointer from the producer would assign an invalid address in a fresh process. [Image tests](../../../../../../apps/common-lisp/test/image.test.ts) check quiescence, mismatched requirements, mutable aliasing, stale layouts and restoration without rerunning top-level code.

The wire versions follow the representation that changed. The addition of octet storage required a different runtime revision within the existing file envelope. Image layout also changed. Rebuild from source when the runtime changes. A library digest change can invalidate an image even when the envelope text stays the same. Keep the producing revision with every archived specimen.

### Independent application checks

[The Flexi-Streams audit](../sources/13-coverage-log.txt) covers 51 inputs and 459 ordered input and codec combinations. Each combination contributes eight comparisons for a total of 3,672 checks. The worker jobs ran separate upstream groups, including the five Unicode groups. The audit joins source identities and checks disjointness. It does not establish that the complete library test operation ran without a process boundary. The borrowed stream LOAD probe exercises a later version of the binary input path. The separate [octet design](02-specialized-octet-vectors-for-bivalent-gray-stream-i-o.md) explains the type upgrade and stream dispatch.

The [CL-PPCRE record](../sources/28-ppcre-counts.txt) separates two file groups from a character sweep. SBCL enumerated 1,629 Perl-style test forms. The upstream driver skips five by index. There are 1,624 applicable forms plus 80 simple forms. In r8351, both hosts executed those 1,704 inputs in the VM and the native profile, with each value of the toolkit checking option. That yields 13,632 file-case executions. Counting all eight runs as independent source coverage would overstate the number of different tests by a factor of eight. Read the [ASDF analysis](../reference/01-how-ctk-runs-asdf-and-validates-a-lisp-build.md) for the separate full test-operation and character evidence.

For SQLite the [recorded rotation](../sources/39i-results.md) covers 228 packets in nine fresh processes. The [protocol](../sources/39i-method.md) accounts for the C build, binding, source load, first requests and steady batches separately. On uu, median elapsed time for opening a database, visiting the short result and closing was 225.39 µs in the VM, 324.24 µs in the native configuration and 30.85 µs in SBCL. The transaction, including a commit, an intentionally interrupted batch and a rollback, took 41.97, 65.53 and 6.03 ms respectively. Each complete transaction involved 258 callbacks. The machine entered compiled regions about 8,237 times per transaction. A callback count is a property of this API workload. A generated region entry count is a property of the compiler and runtime. The ratio gives a reason to profile those boundaries. The end-to-end timings do not identify a single cause of their cost.

[The independent lifetime probe](../scripts/39j-release.mjs) checks collection of the host resources themselves. An intentionally omitted detach left five reachable objects while activity counters already read zero. Exiting the call and reaching the last strong reference are separate events. The checked-in implementation restores the detach. The test records the negative control and a repeat with the real cleanup path.

## Implementation and evidence

The completed work covers a controlled deployment of trusted Lisp systems with the pinned ASDF and libraries above. CL-017's compiled Core revision is `ctk-cl-core/2`. The later [release candidate](../../CTK-CL-018--common-lisp-release-qualification/index.md) has its own runtime revision and installation study. Always reproduce a recorded transfer with its indicated source revision. The receiving runtime checks the declared format and identities before attaching its own host and compiler services.

### Reproduce the file and system boundary

1. Follow [the implementation diary](../log/01-implementation-diary.md) and the [portable unit diary](../log/03-portable-units-and-nested-file-loading-diary.md). Locate the exposed `CompiledFile` in `src/world/unit.ts`. Review the wire and image decoders independently. Reload the same source and compare its initialization effects to an image restoration.
2. Read [the ASDF chapter](../reference/01-how-ctk-runs-asdf-and-validates-a-lisp-build.md). Use `gate/64-asdf.ts` for its execution examples. `cl/asdf-sample` and `cl/asdf-resume` check the file plan around an edit and across restoration. `cl/asdf-edges` distinguishes transitive compile-time effects from references found during direct macro expansion.
3. Use [the upstream driver](../scripts/23-libraries.mjs) and identify `TEST-OP`, its delegated test component and its final success report. Verify file-case counts against the separate SBCL evidence. The [action comparison](../sources/25-test-op-counts.txt) includes the failed historical executions as well as completed direct operations.
4. Review [the host lifetime diary](../log/05-environment-and-synchronous-native-calls-diary.md). Follow an actual callback through a Lisp transfer, return to C and forced cleanup. The successful database query, the negative lifetime control and the fresh image restoration check different aspects of the contract.

### What completed

| Request | Observations | Interpretation |
| --- | --- | --- |
| [r8590](../sources/28-vm-integrated.txt.gz) | VM, x64 and arm64, both checking modes | Direct upstream CL-PPCRE test operation completes after 43 compiles and 43 loads per run |
| [r8359](../sources/28-native-fixed.txt.gz) | Native, x64 and arm64, both modes, both jobs fresh, 312 minutes and 20 seconds until the verdict | Same complete operation including real Gray streams, both file groups and optimized character tests |
| [r8365](../sources/cl17-reload.txt) | The original native application loads three times on both machines at the ordinary host limit | First load and feature-driven second build each compile 43 files. Third load compiles none. Each resulting scanner runs |
| [r8535](../sources/cl17-checkpoint.txt) | 2,719 items run, no previous proofs | Common Lisp ran 767 tests per mode per machine and the shared Run package ran 25 per mode |
| [r9302](../sources/cl17-historical3.txt) | 155 inherited comparisons, all run from scratch | Replaces the earlier r8755 result, which included 23 proofs associated with different declared test inputs |

Count unique input cases independently of checks and deployment. A full CL-PPCRE file pass checks 1,624 Perl forms after the five upstream skips, plus 80 simple forms. The separate character sweep covers 33,361,920 predicate comparisons per completed operation. The complete eight direct executions show repeatability across the selected profiles. The matrix multiplies execution count, leaving the number of different source cases unchanged.

A direct native run on x64 recorded increases of 1,128,655,594 and 1,131,008,376 in the invocation counter. The corresponding arm64 observations are 1,128,187,339 and 1,131,792,505. Each interval covers building, exercising the imported library and the driver's probes. An invocation is an entry to generated work, which can be a fragment of one Lisp call. The totals establish that these are native runs. Small differences between the totals are not a language discrepancy.

### Original eager history and the qualification boundary

The old native memory failure happened when an explicit load of the whole test system preceded a full test operation. The two successful studies isolate each factor. This ticket establishes both the direct full operation and repeated eager loads with a scanner at the original process limit. The historical eager load followed by the entire operation in a single native process remains a separate check. The [combined qualification](../../../16/CTK-CL-023--qualify-the-combined-common-lisp-compiler-and-runtime/index.md) repeats that history explicitly. Keep its result associated with the actual compiler tested there.

A deployment that needs the shortest time to the first answer should begin with the VM on this sample. Changing policies is a host decision. The eager setup cost, volume of installed code and number of transfers justify a direct trial of delayed installation and larger computational regions. The subsequent activation and loop tickets make those decisions independently observable.

## Later

- CL-018 owns the published compatibility matrix and upgrade decision across supported releases.
- Cross-thread callbacks require an explicit scheduling, ownership and cancellation model.
- Image migration across incompatible runtime layouts requires a demonstrated client before designing an upgrade format.
- Executing untrusted systems requires isolation outside the Lisp runtime.
