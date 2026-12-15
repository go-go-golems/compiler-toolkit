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
WhenToUse: Read before revising the design and starting implementation.
---

# Loading versioned compiled files and complete Lisp systems

## Why loading a system is different from loading a file

A source file can define a macro that a second file uses when it is compiled. The first file must therefore do more than appear earlier on disk. The compiling Lisp session must already have loaded the macro definition before it processes the second file. A different session running the finished application needs the resulting definitions in the prescribed order. This chapter describes how to retain those relationships across processes, including after an edit.

A **compiled file** contains code plus instructions for reconstructing its literal data. A **system** is a named collection of components, such as files, with rules for preparing, compiling, loading and testing them. An **image** records live state at a chosen instant. Loading a file executes initialization. Restoring an image should resume with the saved definitions and data, without repeating their initializers.

Here is the worked example. These are proposed fixtures for an implementation that already provides the package and load-time facilities planned in CL-014B through CL-014D.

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

This is a design reservation. At implementation entry refresh the CL-012 file model, CL-013 conditions, CL-014 package, stream, structure and initialization rules, CL-015 instance migration, and CL-016 native ownership after RET5. Reproduce the example under the installed reference Lisp and the current VM. If a prerequisite is missing, add the required operation in its owning subsystem before relying on it. Retain the blocking example in `scripts/` and amend this document before changing the loader.

## Follow a file through today's compiler

At `ca43b40`, `apps/common-lisp/src/world/session.ts` exposes three operations. `evaluate` executes source in a live World. `compile` takes source and a logical filename and returns an in-memory `CompiledFile`. `load` takes one of those files and returns the final result packet. A session owns a World with packages, symbols, changeable definition cells and a collecting heap. The file holds no reference to that heap.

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
        link fields -> relocate -> verify Core
        fromCore -> Machine.run -> installed definitions
```

Core uses process-independent numbers for binding and control IDs. Its Lisp literals, symbol names and global targets are world-local words. `unit.ts` currently replaces bigint leaves with literal slot numbers represented as bigints. A slot is the file-local identity of a literal. Slots are shared across all templates in a file. For a cyclic pair the builder reserves the slot before following its fields. During loading it allocates the pair before filling its references. `CompiledFile.instantiate` registers loaded words as roots, resolves names at point of use, calls `verifyCore` and visits units in order.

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

The runtime list is allocated per instantiation. Only the computation that produces it belongs in the file. Reuse CL-014D's proposed per-site load slots and structure metadata once verified. [LOAD-TIME-VALUE](https://www.lispworks.com/documentation/HyperSpec/Body/s_ld_tim.htm) requires the file compiler to process the initializer and arrange its evaluation in the load environment. Generate the action using the proper null lexical environment. The saved value must be reachable through every closure that uses it after instantiation returns. A read-only indication permits additional choices. Do not coalesce the two distinct mutable sites of a test that compares their identities.

For classes or structures with a [MAKE-LOAD-FORM](https://www.lispworks.com/documentation/HyperSpec/Body/f_mk_ld_.htm) method, compile its creation form and optional initialization form. Represent creation dependencies separately from references used only during initialization. Two instances can refer to each other during initialization once both exist. A cycle that requires constructing each instance first has no creation order. Diagnose it at action planning, identifying the involved slots. Never serialize the contents of a live JavaScript callback. Current `UnitBuilder.capture` explicitly rejects records, cells, closures and weak objects. Add type-specific reconstruction only for supported literal objects.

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

Start with SAMPLE, then pin real upstream workloads and their dependency closures through Gate fetch jobs. Record revisions, archive digests, licenses, ASDF/UIOP versions, features and test entry points. [Alexandria](https://alexandria.common-lisp.dev/) exercises utility definitions in a reusable system. The [CL-PPCRE definition](https://raw.githubusercontent.com/edicl/cl-ppcre/master/cl-ppcre.asd) includes conditional components and a separate test system depending on Flexi Streams. Pin the exact revision at implementation entry. Build the library, exercise matching and capture groups, then run its upstream tests with the real dependencies. Missing support for a test dependency is a visible gap even if loading the library works.

## Host interfaces and resource ownership

Keep file encoding in the portable application. Place filesystem access, native installation and image publication behind an explicit platform supplied by the embedding host. The following is proposed TypeScript. The host supplies concrete artifact, source and library providers. The normal Session API continues to process the verified units.

```ts
const app = systems(session, platform)
await app.load('sample')

const selected = systems(session, platform)
  .sources(registry)
  .artifacts(store)
  .observe(event => journal.record(event))
  .doc(({ params }) => ({ summary: params.registryName }))

const known = selected.actions().describe()
await selected.load('cl-ppcre/test')
await selected.perform('test-op', 'cl-ppcre')
```

Loading a test system installs its definitions. Requesting the ASDF test operation runs the configured tests. The distinction matters when computing successful test counts.

The existing session is synchronous. In this proposal the outer host may await acquisition of pinned files before entering the VM. A Lisp call to COMPILE-FILE, LOAD or an ASDF action must complete synchronously on the current machine. `actions().describe()` reports recorded actions only. It cannot read an ASD file or execute Lisp to discover new actions during inspection. Observers receive detached action identities, causes of invalidation, paths and outcomes at the actual event.

### Foreign functions and callbacks

A foreign function uses a calling convention outside Lisp. Start with reviewed, explicit C signatures for fixed-width scalars, pointers to bounded byte buffers, opaque resource handles and synchronous callbacks. Generate C bindings from these declarations in a host-only component. Build against the pinned library and Node headers on both target hosts. Reuse [Node-API](https://nodejs.org/api/n-api.html) for calling back into JavaScript from synchronous native code. Keep this separate from Mid's scalar native runner, which currently executes in another process. Sending it a JavaScript callback pointer would have no meaning.

Use a real in-memory SQLite database as the first client. Its [row callback contract](https://www.sqlite.org/c3ref/exec.html) supplies borrowed columns valid during a callback, and a nonzero return stops iteration. This provides a concrete way to exercise both normal processing and a Lisp exit. Translate SQL NULL separately from an empty string. Expose a Lisp wrapper that opens, queries and releases the [in-memory database](https://www.sqlite.org/inmemorydb.html) with UNWIND-PROTECT.

1. Retain the Lisp closure in the World, root callback inputs and establish a per-call record in the active Machine. Store an opaque identifier on the foreign side. Copy Lisp strings into owned buffers before giving C a pointer.
2. On each row copy foreign data before returning, call the retained closure with `Machine.call` and permit collection or recursive Lisp calls. The record holds any pending result, condition or transfer in the root set.
3. A transfer leaving the callback must stop the C operation through its documented cancellation mechanism. Return to the outer native binding, release temporary buffers and callback ownership, then deliver the pending transfer through the Lisp unwinder. Today `Machine.unwind` raises a `Crossing` when it reaches the nested call boundary. Catch it inside the callback wrapper, root its packet explicitly, and propagate it in the outer host primitive only after `sqlite3_exec` has returned. No host exception may escape across C frames. Running an outer cleanup while the C library still uses the resource could free it prematurely.
4. Close handles deterministically and release host references. Test collection during a row, early exit, failures and a subsequent valid query. Verify the handle is never serialized or reused after close.

### Restore an image without replaying effects

A compiled system plus a manifest of startup actions is simpler than a saved heap. It cannot restore the mutated list containing 42 after two increments. Implement a snapshot of a quiescent World by walking its reachable graph with image-local object IDs. Include definition cells, packages, initialized load slots, shared mutable storage, closure environments, code pool descriptors and entry identity. Preserve weak semantics by establishing strong reachability before reconstructing weak edges. Reuse the literal graph machinery for compatible records. Store verified code templates rather than native addresses. Rebuild machine metadata and map host primitives by stable registered names. This requires retaining reconstructible templates for reachable closures, which the current machine's pool metadata does not promise.

Require explicit save and restore hooks for resources such as streams and foreign bindings. An active SQLite connection cannot be restored from its numeric handle. Require it to close before saving and reopen through an authorized startup action if the application requests it. Refuse unregistered external resources at save time. Compare with the [SBCL image and foreign object documentation](https://www.sbcl.org/manual/) for platform concerns. Revalidate versions and package state, rebuild code, connect allowed resources and enter the saved top-level function only after verification. Test the third NEXT result from the opening example and prove the initializers did not execute a second time.

## Implementation and evidence

- First build the Core wire visitor and data validator in the application beside `world/unit.ts`. Use the existing file tests plus cyclic graphs, deferred package creation, changed symbol homes, negative zero and large integers. Force collection after every reconstruction step. Exercise malformed lengths and references at the byte boundary before running any user actions.
- Implement real pathname and stream entry points, then boot pinned UIOP and ASDF and record actions from clean, warm and edited builds. Add foreign integration and image restoration only when ordinary file and system histories are reproducible. Compare the VM and available native backend with the same fixtures.
- Read the Gate user guide and feature playbook. Place workload sources under `scripts/`, per-host observations under `sources/` and local suites under `gate/`. Start with `npm run -s gate -- plan test --base <branch-base>` and request the planned test event. Link only the required numbered scripts and unlink them after use. Register pinned archives with `g.fetch`. Verify all reached suites at a two-host checkpoint.
- Extend the timing workload configuration before using `tools/bench/uu.sh LABEL …` on uu. Separate a fresh process with no artifacts, a fresh process with artifacts, a repeated operation in the same session, an edited provider and a restored image. Record startup, compile and load durations, artifact and image bytes, rebuilt actions, peak resident memory and correctness outputs. Use identical inputs and report the variability across runs. A faster warm path must still observe edits and required initialization.

## Later

- CL-018 owns the published compatibility matrix and upgrade decision across supported releases.
- Cross-thread callbacks require an explicit scheduling, ownership and cancellation model.
- Image migration across incompatible runtime layouts requires a demonstrated client before designing an upgrade format.
- Executing untrusted systems requires isolation outside the Lisp runtime.
