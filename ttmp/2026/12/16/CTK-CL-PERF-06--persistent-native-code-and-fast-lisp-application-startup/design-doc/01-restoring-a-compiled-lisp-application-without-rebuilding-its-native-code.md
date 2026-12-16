---
Title: Restoring a compiled Lisp application without rebuilding its native code
Ticket: CTK-CL-PERF-06
Status: active
Topics:
    - backend
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/systems.ts
      Note: System build dependencies
    - Path: repo://apps/common-lisp/src/world/artifact.ts
      Note: Input bounds
    - Path: repo://apps/common-lisp/src/world/image.ts
      Note: Restoring a world
    - Path: repo://apps/common-lisp/src/world/unit.ts
      Note: Installing definitions
    - Path: repo://packages/run/src/native/window-image.ts
      Note: Executable construction
    - Path: repo://packages/run/src/native/window.c
      Note: Loader and invocation
ExternalSources: []
Summary: Reuse trusted local machine code without confusing portable definitions, process addresses and live bindings.
LastUpdated: 2026-12-16T10:25:10.673082302-05:00
WhatFor: Restoring a compiled Lisp application without rebuilding its native code
WhenToUse: Use once compilation costs and the native interface are specified.
---

# Restoring a compiled Lisp application without rebuilding its native code

**CTK-CL-PERF-06** · Milestone C • deployment · [Performance roadmap](../../CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/design-doc/01-making-common-lisp-programs-fast-to-build-start-and-run.md)

## Why a saved world can still pay for a compiler

A portable compiled file and a saved Lisp application solve different problems. The file contains program templates and literals that can be installed into a world. An image preserves a reachable world with its definitions and optional entry. Neither currently gives a receiving process an open native library. Restoring an image under an eager policy can therefore compile programs that the application will never enter.

The domain is a quiescent saved application or verified file produced by the toolkit, installed locally by a trusted builder on the supported Linux x86-64 or AArch64 target. The receiving process can have different word identities and a different order of host registrations. Permit reuse only under a compatible target, compiler and runtime configuration. The portable artifact remains the language-level source of definitions. Arbitrary executable extensions, distribution between mutually untrusted users and cross-target binary translation are outside this design.

## Walk through restoration before adding storage

```ts
import { Session, restore, native, onEntry } from '@go-go-golems/ctk-common-lisp'
import { nativeWindow } from '@go-go-golems/ctk-run/window'

const source = new Session()
source.evaluate('(defun main () 42)')
const image = source.image().entry('CL-USER', 'MAIN')
const entry = image.describe()
const bytes = image.save()
source.close()

const policy = onEntry(native(nativeWindow)).when(e => e.id !== 0)
const app = restore(bytes, s => s.use(policy))
try {
  const before = app.describe().native
  const answer = app.start()
  const after = app.describe().native
} finally {
  app.close()
}
```

[Image.entry](../../../../../../apps/common-lisp/src/world/image.ts) declares the entry. Restoration does not call MAIN. `Session.start` calls it explicitly, returning a packet. Compare [image tests](../../../../../../apps/common-lisp/test/image.test.ts) for host bindings, action at start and capture relocation. The example exercises the existing entry policy. No persistent store exists behind the call today.

```text
portable file                  saved world
    |                              |
template + literals           checked arena + sections
    |                              |
unit.link                     decodeCore for each pool
    |                              |
    +---------> graph.get('bytecode')
                        |
               validate pool and closure
                        |
                machine.installPool
                 /              \
              VM ready       activation policy
                                   |
                      current native preparation
                    verify -> emit -> assemble -> open
```

- [unit.ts](../../../../../../apps/common-lisp/src/world/unit.ts) already keeps an in-process verified bytecode copy when appropriate. `snapshot` and `link` separate captured data from world relocation. Serialized artifacts must be read through the checked wire formats.
- [artifact.ts](../../../../../../apps/common-lisp/src/world/artifact.ts) checks framing with `maxBytes`, `maxDepth` and `maxItems`. [image.ts](../../../../../../apps/common-lisp/src/world/image.ts) checks pool shape, literal identity, function index, capture count and indirect cells. Reusing a target library does not establish these facts.
- [Run's withWindowImage](../../../../../../packages/run/src/native/window-image.ts) clones and verifies Mid, calls `compileMid`, rechecks target preparation, assembles a temporary shared library, builds the process loader when necessary and opens a handle. The opener only lives during its callback. `loaded` retains a small receiver. [window.c](../../../../../../packages/run/src/native/window.c) owns the actual invocation boundary.

## Decide what should persist

Start with a control that selects application pools using [PERF-03](../../CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/design-doc/01-choosing-when-and-how-much-common-lisp-code-to-compile.md) and uses no cache. The older [RET6 study](../../../../../../ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/design-doc/01-choosing-a-native-compilation-unit-and-measuring-repeated-compiler-work.md) measured 2.364 seconds through first application answer and two final links with a selected on-entry policy, versus 72.055 seconds and 1,053 final links with eager restoration. A large cache of every unused form may lose to simple selection. Establish the new measurement first.

Test reuse in increasing order of scope.

1. **Portable definitions alone.** Measure decoding, relocation, bytecode reconstruction, binding, compiler invocation, loader setup and the first application action independently. Show the overhead when nothing is selected.
2. **Trusted native product for selected units.** Preserve verified target bytes and metadata. Use this to remove repeated target compilation and assembly across fresh processes. Measure link and rebind cost explicitly.
3. **Earlier lookup.** If verified graph construction and Mid lowering still dominate, persist the verified installation description bound to the exact source and compiler identity. Test whether it safely avoids creating the same plan again.
4. **Portable bytecode persistence, only with evidence.** If bytecode reconstruction itself dominates, design a versioned relocatable bytecode section with ordinary verification. Retain Core for the current compiler and evidence path. Avoid maintaining two independently authoritative programs. Require an unambiguous checked association with Core or retain derivation from Core alone.

A content-addressed store around the existing `NativeLink(program, words)` can avoid assembly but receives an already lowered program. Report exactly which steps it avoids. A claim of compiler-free startup requires a demonstrated early hit before lowering and a count of actual compiler invocations.

## Identity, relocation and live definitions

Separate three forms of identity.

| Identity | Include | Do not reuse as |
|---|---|---|
| Definition | Canonical checked Core, literal graph including sharing, inputs affecting expansion and compile-time dependencies | A process-local handle |
| Native product | Definition or normalized IR digest, plan, target features, backend and toolchain build, exports, layout and ABI versions | Permission to execute |
| Installation | Receiving world, relocated slots, live binding guards, executable lease, scratch memory | Portable cache data |

The simplest first key is the full checked artifact digest plus an ordered pool index and all target settings. It invalidates unrelated units after an edit. Use it first to prove safety and cost. Split into per-unit digests only after the provider-edit workload shows unnecessary recompilation. Preserve uninterned symbols, sharing and evaluation order. A printed S-expression is insufficient as a canonical identity.

Audit the generated constants and transfer maps. If a function contains a world-specific word in machine instructions, either make it a checked input through the existing frame layout or decline reuse of that product. Store relocations as typed references to portable slots with checked indices and expected kinds. Resolve them against the receiving world before publication. Never copy a process address or assume two worlds allocated identical symbol words.

Use the [live-call proof from PERF-02](../../CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/design-doc/01-keeping-arithmetic-calls-in-native-code-across-live-definitions.md) for specialized helper dependencies. A stale target must take the ordinary call or be recompiled. The product also identifies the [frame layout](../../CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/design-doc/01-calling-lisp-functions-and-resuming-the-runtime-from-native-frames.md), [heap layout](../../CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/design-doc/01-allocating-and-tracing-lisp-objects-across-the-native-runtime-and-its-host.md), word representation, service conventions and any compiled-in specialization choices. A dynamic callback can make the plan uncacheable. Use an explicit stable resolved decision record or skip persistence. Never hash the text of a captured JavaScript function as its meaning.

## Proposed build and load boundary

Keep policy in the application. In Run, factor the current target preparation and checked opening into separate internal operations. Preserve `nativeWindow` as the ordinary caller of that construction. The second consumer is an installed application opening a previously produced target. Share loader ownership and cleanup between the two.

```text
at trusted installation:
    decode and verify portable inputs
    select the desired units and resolve the deployment plan
    derive identity using the checks and layouts in force
    build the missing unit through normal target verification
    publish manifest and product together in a private store

at application start:
    validate portable data, rebuild bindings and identify selected unit
    look up a compatible product from the configured trusted owner
    if absent or incompatible:
        use the selected ordinary compilation or VM policy
    else:
        validate manifest, bytes, exports and relocation bounds
        bind world-local data and recheck proof dependencies
        acquire a handle and per-installation exchange storage
        attach the executable to the checked pool
    invoke the application only on explicit start
```

A digest checks content equality. It cannot establish that an executable came from a trusted compiler. The builder and consuming deployment own the store. Portable file data cannot name arbitrary libraries or choose an executable directory. Require controlled publication, ownership and permissions, a protected binding between expected manifest and bytes, bounded sizes and an immutable product between verification and open. If this trust boundary is unavailable, use the portable path. An ordinary untrusted input may be processed by the existing language loader under its existing policy. It never supplies native bytes to the in-process loader.

Write into a fresh private staging location, complete and validate the product, then publish as one atomic unit. Concurrent publishers of the same identity can reuse the completed product. A reader never consumes an incomplete generation. Handle an edit while an older library is still open. Run deliberately avoids reusing a dynamic loader name for different contents. Keep distinct generations and references, never overwrite an in-use library. Eviction removes future availability. Existing leases remain valid through release. Keep disk accounting separate from mapped code and per-session scratch.

## Implementation tests and decision

- Start with [artifact tests](../../../../../../apps/common-lisp/test/artifact.test.ts), [unit tests](../../../../../../apps/common-lisp/test/unit.test.ts), [the image suite](../../../../../../apps/common-lisp/test/image.test.ts) and [Run tests](../../../../../../packages/run/test/window.test.ts). Verify a fresh process with different host registration order, closure sharing, indirect captured cells and a delayed entry. A simple save and start in one process cannot demonstrate a persistent hit.
- Modify one field at a time in a test manifest, including plan, target features, compiler build, layout, word widths, export order, length and digest. Exercise truncation and unpublished staging. Observe rejection before opening any incompatible product. Retain size and depth limits on all serialized inputs.
- Use [Systems](../../../../../../apps/common-lisp/src/systems.ts) and [ASDF](../../../../../../apps/common-lisp/src/asdf.ts) to edit a provider's macro and a runtime helper independently. Assert correct rebuilds of consumers, unchanged independent modules and old closure behavior. Check compile-time and load-time side effects only at their required phase.
- Compare cold empty store, populated fresh process, repeated start, edit, incomplete generation, eviction and restore under a different policy. Record publication cost, bytes on disk, hit and miss reasons, compiler stages skipped, load time, first answer, resident mappings and close. Distinguish fresh process from cold filesystem pages.
- Use [PERF-01](../../CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/design-doc/01-measuring-compiler-cost-execution-and-memory-on-matched-common-lisp-workloads.md) for paired runs. Include installation time when computing how many real launches repay publication. A deployment that never reaches that count should prefer the simpler policy. Hand [PERF-07](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/design-doc/01-making-a-performance-decision-for-the-shared-toolkit-and-common-lisp.md) the compatible target matrix and evidence for each claimed saving.

## Later

- A shared remote binary service needs a separate distribution and provenance design.
- Self-contained executables without a Node host require a separate runtime delivery project.

## Implementation revision after PERF-03 and PERF-04

### Supported deployments and alternatives

Target the [grouped installation boundary](../../CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/reference/01-choosing-and-measuring-the-native-preparation-unit.md) introduced by `67469cc`. The prior measurements put eight arithmetic definitions in one 56,104 byte Linux x86-64 library or one 69,616 byte AArch64 library. The per-process loader still took about 91 ms in one instrumented x86-64 restore. Backend allocation and emission took 215 ms and assembly about 22 ms. These are instrumented observations in one workload, not predictions about deployment performance. Run the comparison with the same checked input and stock optimizer and without PERF-04 stack specialization. Retain the masked word-prefix verifier from `1d883cc`.

The feature accepts Run's trusted compiler-owned window subset with standard serializable Mid, one known deployment build ID, a positive byte budget and one dedicated private directory made by the deployment owner. The owner also controls its ancestors, mounts, publisher and compiler toolchain. Linux and procfs are required. Inputs to the ordinary Lisp artifact readers still go through all their checks. The store path, policy, build ID and executable bytes are never taken from an artifact. This design does not authenticate an untrusted writer or defend one user against another process controlled by that same user.

The simplest deployment is still a selected VM or lazy backend. In PERF-03 the VM won the complete edit trace in nine pairs. The question here is narrower. For an application that wants the chosen native operations immediately, how much repeated work can it avoid in a new process? Keep native deployment opt-in. Compare the ordinary selected link, the first publication, a receiving process with a product, and the VM. Include the installation cost and the time through the first answer. Distinguish process launch from restore alone.

### A reusable link with private state

```ts
import { windowStore } from '@go-go-golems/ctk-run/window'
import { onInstall, native, restore } from '@go-go-golems/ctk-common-lisp'

const store = windowStore(privateDirectory, deploymentRevision, byteBudget)
const target = native(store.link)
const policy = onInstall(target)
  .when(unit => unit.file === 'application.lisp')
  .groupBy(unit => unit.file)
const app = restore(bytes, session => session.use(policy))
try {
  const prepared = store.describe()
  const answer = app.start(app.world.heap.integer(256n))
  const capacityReturned = store.evict()
  // Eviction affects later links. This session still owns its installed code.
} finally {
  app.close()
}
```

The minimal use is `store.link(program, widths)`, with the same ownership obligation as `nativeWindow(program, widths)`. Composition uses `onInstall`, `onEntry` and `linkWindows` unchanged. The object inherits toolkit documentation. Its `describe()` snapshots aggregate counters without running the compiler, touching disk or opening handles. A caller can inspect the returned image byte count and session release accounting separately. Eviction is explicit. An automatic replacement policy would need a workload model and coordination on the read path.

```text
restored Lisp program
    -> check Core, literals, closures and bytecode
    -> fresh linkage, kernel facts, frame layout and transfer maps
    -> lower and optimize the selected group
    -> linkWindows, with the ordered prefix widths
        -> clone Mid and verify the input on every request
        -> compute host + build + ABI + widths + program digest
        -> private store
             hit   -> validate record, copy the verified payload
             miss  -> compileMid, verify after target preparation, assemble
                    -> publish a complete record if the budget permits
        -> unique private library, existing Node loader and descriptor checks
        -> disjoint leases, release last owner
```

Run owns the new policy because it owns construction and verification of the library. The CL installer and Run's direct window callers use it independently. Keep libctkwasm and the arbitrary guest execution path unchanged. Loading an arbitrary binary through a new public callback would bypass the loader's compiler trust assumptions. All input checks and the ordinary loader stay in the same internal function. A hit removes target compilation, post-transform proof on a newly compiled target and assembly. The product comes from a build which already ran that proof. The incoming Mid is always rechecked. The first link continues to build the small Node loader for its process.

### What the key proves

Use `writeMid(module, ir)` from [Mid's existing serializer](../../../../../../packages/mid/src/serial.ts). It represents the module, functions, block arguments, attributes, edges, integer constants, metadata and exports. Add the feature record, ordered widths, target and fixed backend decisions from [window-image.ts](../../../../../../packages/run/src/native/window-image.ts). Include a format revision, caller's immutable build ID covering compiler revision, toolchain, word representation and application ABI, and digest the actual Run `runtime.h` and `window.c` sources including the descriptor version. The caller must change the build ID if any compilation or runtime contract changes. Hashing source text of a callback is insufficient. Use the resolved Mid that the callback produced. An equivalent plan yielding the same checked program and widths may share its product.

This choice supersedes the proposed whole-application key. The native link already receives the exact executable input. The [PERF-02 guards](../../../../../../apps/common-lisp/src/world/native.ts) and transfer descriptions are built by the receiving world before this link. An immediate value affecting an instruction changes the program digest. Other live data belongs in the new frame. The store cannot restore a function cell, call target, JavaScript closure or a word backed by an old heap. The application remains responsible for every live call check. A new lowering can skip the cache simply by using `nativeWindow` until that contract holds.

### Publication, integrity and resource bounds

Use an owner-only Linux directory. Open the directory with `O_DIRECTORY | O_NOFOLLOW`, check owner and mode on its descriptor and operate on fixed file names relative to that descriptor via procfs. This follows the filesystem primitives already used in [node-files.ts](../../../../../../apps/common-lisp/src/node-files.ts). Its virtual Lisp filesystem API does not expose descriptor owner and permission checks for a trusted executable. Run cannot depend on an application for its own loader.

```text
key = SHA256(compatibility record + exact serialized Mid)
path = key in lower-case hexadecimal plus a fixed product extension
record = SHA256(key + payload) followed by the shared library bytes

on read:
    open regular, private, unaliased file with no symlink traversal
    bound the whole file by configured budget before allocating
    read exactly that many bytes and validate digest against expected key
    copy payload into the loader's private directory, with a fresh name
on publish:
    claim the one staging name exclusively
    calculate capacity used by published records under that claim
    admit only if the complete new record fits
    write record, close it and rename over its final name
    otherwise use the freshly built image without publication
```

The 32-byte integrity field is SHA-256's output width. Length comes from the regular file. Hashing the expected key together with every payload byte detects truncation and accidental movement to a different key. Only the deployment owner can supply trusted contents. The protected private copy is what `dlopen` sees. It cannot be changed by later publication, eviction or closure release. Processing the bounded copy costs one additional pass over the library. A direct path to a previously checked cache file would separate validation from use.

A single pending file serializes publishers and eviction. A concurrent reader can use an already completed generation. A publisher encountering the pending name can use the ordinary compiled result. A killed publisher can leave the pending file, which the owner may remove between deployments when no builder is running. Never interpret a partial product as an executable. Count capacity in logical published file bytes, separately from staging, temporary compiler files and mapped libraries.

### Evidence required for rollout

- Exercise width, target feature, function order, code and deployment changes separately. Check the existing rejection of unsafe incoming windows on hits and misses. Include altered bytes, substituted records, truncated files, private permissions, aliases, insufficient space, a held publisher slot and eviction with live handles.
- Restore in fresh processes with differently ordered host registration and sharing of a captured variable. Retain an old callable through an edit, invoke the new definition and check final release. Use the actual pinned ASDF planner on a provider with a macro and a runtime helper, plus an unrelated module. Record compile actions and answers as well as hits. A hit cannot replace compile-time dependency checks.
- In separate profiler workers, count bytecode reconstruction and verification, lowering, target compilation, assembly, opening and loader setup. Rotate ordinary workers through each launch position and verify answers independently. Report measured startup, memory, disk, publication cost and amortization, including a negative result if the compiled product gains little. Use `tools/bench/uu.sh` only for timing. Keep commands, inputs and receipts in this ticket.

### Later

- Earlier lookup needs stable authority over analysis results and relocation. Revisit only if Mid construction dominates on a hit.
- Persisting bytecode needs evidence that rebuilding it dominates and a single checked relationship to Core.
- Caching the loader itself would add Node header, runtime and compiler dependencies. Measure its remaining share first.

## Implementation result

The [deployment report and paired measurements](../reference/01-reusing-checked-native-code-across-fresh-common-lisp-deployments.md) describe the implemented boundary. Run opens and checks the generated descriptor **before** publishing the product. On an existing product it checks and copies the record before opening the fresh path. In the final timing rotation an existing product saved 395.8 ms through first scalar answer and 78.5 ms through first ASDF answer, relative to preparing the identical selected groups on every launch. The VM reached the first answer sooner than both. Keep persistence opt-in, preserve the existing bytecode derivation, and measure application-specific payback before prebuilding anything.
