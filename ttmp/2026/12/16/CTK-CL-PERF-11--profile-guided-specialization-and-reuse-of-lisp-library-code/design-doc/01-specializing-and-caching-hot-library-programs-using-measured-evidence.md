---
Title: Specializing and caching hot library programs using measured evidence
Ticket: CTK-CL-PERF-11
Status: active
Topics:
    - testing
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/node-feedback.ts
      Note: Image-bound program and function observations
    - Path: repo://apps/common-lisp/src/world/backend.ts
      Note: Entry and install deployment plans
    - Path: repo://apps/common-lisp/src/world/image.ts
      Note: Ordered image verification and restoration
    - Path: repo://apps/common-lisp/src/world/machine.ts
      Note: Registration, activation and lifetime ownership
    - Path: repo://apps/common-lisp/src/world/native.ts
      Note: Verified site selection and grouped lowering
    - Path: repo://apps/common-lisp/src/world/session.ts
      Note: Restoration boundary and host setup
    - Path: repo://apps/common-lisp/test/feedback.test.ts
      Note: Identity and artifact cases
    - Path: repo://packages/run/src/native/window-store.ts
      Note: Existing native product identity and persistence
    - Path: repo://packages/toolkit/src/collection.ts
      Note: Live ordered program and function views
ExternalSources: []
Summary: Train an image-bound profile, select guarded native compilation by measured cost, and verify linked code reuse in fresh processes.
LastUpdated: 2026-12-16T22:14:06-05:00
WhatFor: Design and review Common Lisp profile-guided installation, first entry and persistent window reuse.
WhenToUse: Read before implementing CTK-CL-PERF-11, selecting library workloads or interpreting deployment timing.
---

# Specializing and caching hot library programs using measured evidence

## 1. The decision this ticket must support

Suppose a service restores a Common Lisp image, serves requests and exits. A Lisp function can spend most of its execution inside a library several calls away from the application entry point. Compiling the application's own files can leave those calls in the bytecode interpreter and add transfers between generated code and the machine. A useful deployment needs to identify the programs responsible for work, choose which native transformations to allow, and recover its cost across the number of requests it will actually serve.

This ticket develops that decision for a particular image. A training process records which functions run. A separate diagnostic estimates how much work they do. An author chooses a deployment using those observations. Each serving process restores the same bytes, uses that deployment to compile selected programs, and can reuse previously linked native products. When the evidence favors bytecode, retaining bytecode is a successful result.

The starting point was commit `23216db`. We merged the shared measurement protocol at `dff0225` before implementation. Sections 2 and 3 explain the baseline. Sections 4 and 5 describe the interfaces implemented in `f2be626` and `b9de4d1`. The remaining sections cover the experiment, verification and measured decisions. The price model and selected cohort are examples of deployment choices. They do not impose a default policy on the application.

**Result.** The [measured deployment](../sources/clperf11-library.decision.json) retained bytecode. Among native configurations, filtering guarded calls by observed names and loading previously linked products both improved startup. Section 10 explains why the four-program candidate still lost to bytecode after removing 52.73% of VM dispatches.

### 1.1 Supported domain

- Use Node with a quiescent image produced by the current `Session.image().save()` format and restored by the current host. The persistent window experiment runs on Linux x86-64 and AArch64 under the existing trusted native deployment contract. Standard raw-byte restoration stays independent of Node cryptography.
- A program is one verified Core and bytecode pair attached to one literal pool. Function ids are local to that program. Two closures over different lexical values can enter the same function. Their training counts aggregate. Program selection and grouping apply to restored programs. Source and compiled-file loads remain eligible for their existing deployment rules.
- Training counts ordinary, non-reentrant entry offers with a declining selector. Production callbacks are synchronous host code. The deployment configuration is stable for an installation. A profile can describe observations from a different request mix of the same image. Measure that case explicitly.
- Input artifacts can be malformed. Apply the existing bounded reader and schema checks before interpreting profile records. Profile data carries only observations. The executable store, compiler and its caller remain trusted. No recorded value authorizes unchecked machine code or an unguarded Lisp operation.

### 1.2 Acceptance criteria

1. A second process can read the exact image and the saved observations, select the intended program and lambda even when source locations collide, and explain its selection without running Lisp.
2. A candidate can change the site selector or Mid plan for one program without changing another. A group never combines incompatible backends. Pending entries, live bindings, multiple values, conditions, control transfer, garbage collection and resource release keep their tested semantics.
3. Fresh producers and consumers can demonstrate actual native store hits with matching inputs and misses with changed code contracts. A profile from one image cannot activate a different image by accidentally sharing a file, handle or ordinal.
4. The report includes paired deployment cost, steady-state behavior, host transfers, memory and code footprint, plus individual rotations and an independent output oracle. Correctness gates the change. Speed informs the deployment recommendation.

## 2. What the previous measurements establish

The PERF-07 service worker supplied a useful negative experiment. It chose the application by `file.startsWith('/event-report/')`. The entry arm accepted an application lambda on first use. The group arm selected application programs at restore and grouped them by file. Each worker served 1,000 reports in a rotation. The four rotations changed the order of the VM, entry, group and SBCL workers.

| Measurement per report | Bytecode | Application on entry | Application in groups |
|---|---:|---:|---:|
| VM instructions | 25,098.893 | 23,555.893 | 23,555.893 |
| Native invocations | 0 | 301 | 301 |
| VM instructions removed | 0 | 1,543 | 1,543 |
| Median paired change in report latency | baseline | +1.066 ms | +1.681 ms |
| Linked products per worker | 0 | 8 | 4 |
| Linked bytes per worker | 0 | 118,880 | 86,424 |

For each rotation, subtract the VM worker's median from the competing worker's median. The table reports the median of these paired differences. The change was positive in all eight comparisons. Grouping reduced the number of links and the linked footprint, yet it did not eliminate the per-request regression. Both strategies removed 6.1477% of the VM instruction count. The ratio of removed instructions to native invocations was about 5.13.

These ratios measure execution coverage. They cannot establish how expensive those instructions were. `Machine.drive` increments `executed` on an interpreted step. A native invocation may execute many generated instructions and request one host service, which the machine also performs with `step`. A service has separate accounting. Allocations, heap collection, argument movement and host primitive work can all affect time independently of the dispatch count. Subtracting the elapsed times and dividing by 301 would attribute all of those costs to invocation.

Sources are [the original worker](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/50-ctk.mjs), [the per-worker results for r11054](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/50-workers.tsv), [the recalculation](../scripts/01-app-coverage.py) and [its output](../sources/01-app-coverage.tsv). From the repository root, reproduce the calculation with the following command.

```sh
python3 -B ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/scripts/01-app-coverage.py
```

A separate [fresh-process experiment](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-products.tsv) measured paired median changes in launch to first answer of −471.36 ms for the scalar workload and −104.36 ms for the ASDF workload when comparing a populated window store with plain native compilation. Even with that hit, scalar launch took a paired median 555.08 ms longer than VM launch. This is why the design measures both launch and request cost. The two experiments used different programs and cannot be combined into a single break-even estimate.

## 3. Read the execution path first

### 3.1 From image bytes to a running closure

The image serializes a relocatable Lisp heap and the Core programs belonging to its live literal pools. A literal pool is a Lisp vector that gives a program access to the Lisp objects it references. Saving a pool does not preserve a native function pointer. Restoration reconstructs the verified executable inputs in the new world.

```text
Session.image().save()
    │ live pools in saved order, Core, objects, names, classes
    ▼
CTK-IMAGE/3 bytes
    │ readImage checks framing and input budgets
    ▼
Resume ── configure(session) ── restoreImage
                                 │ decodeArena relocates object references
                                 │ programs verifies each pool and closure
                                 ▼
                 Map<local pool word, FormGraph>
                                 │ Machine.installPools registers all programs
             ┌───────────────────┼────────────────────┐
             ▼                   ▼                    ▼
         bytecode           InstallPlan           EntryPlan
                             group now             pending
                                 │                    │ accepted call
                                 └─────────┬──────────┘
                                           ▼
                                    linked executable
                                           │ resume
                                           ▼
                               Machine.drive → service step
```

Read [session.ts](../../../../../../apps/common-lisp/src/world/session.ts) at `restore`, `Resume` and the `Session` constructor, then [image.ts](../../../../../../apps/common-lisp/src/world/image.ts) at `saveImage`, `programs` and `restoreImage`. `readImage` decodes the envelope before host configuration. The configure callback can install file providers, resume the systems integration and choose a backend. `programs` reconstructs each Core graph, requests verified bytecode and checks literal identity and closure shape. It inserts each program in saved order. The registration loop makes all programs visible before a backend can look up a forward reference.

A restored pool's heap word belongs to its current session. It can disappear as a result of collection. The file and span of lambda zero describe the enclosing form. The body span of the called lambda can differ. Macro expansion, repeated forms and independent source evaluations can share coordinates. None of these coordinates alone can uniquely identify a program across processes.

### 3.2 Scheduling and ownership

[backend.ts](../../../../../../apps/common-lisp/src/world/backend.ts) defines two useful scheduling policies. `onInstall(backend).when(select).groupBy(key)` selects whole programs. An image can supply several programs to `GroupBackend.compileGroup` in one operation. Source initializers retain their sequential effects. `onEntry(backend).when(select)` snapshots an entry predicate per program at registration. A rejected call continues through bytecode and keeps the offer pending. An accepted call compiles the whole program once, even if the offer concerned just one lambda.

In [machine.ts](../../../../../../apps/common-lisp/src/world/machine.ts), read `register`, `installPools`, `activate`, `link`, `release` and `drive` in that order. The machine owns the pending offer, every frame and each adopted executable. During activation it removes the offer before calling user code. A nested call cannot recursively activate the same pending offer. A suspended bytecode caller retains its own execution choice. Returning a generated target for a subsequent call must preserve that caller's state.

### 3.3 What a specialization can actually change

[Native.extend](../../../../../../apps/common-lisp/src/world/native.ts) builds a toolkit stage graph. Nodes compute on demand. A single program requests `mid`. A group requests each member's verified inputs, lowers them together and links one image. Each member gets its own local function indices, transfer data and releasable handle.

```text
core ──────► kernel ─────┐
                         ├──► sites ───► transfers ───► host frame exchange
bytecode ──► flow ───────┘       │
                                 ▼
                      verified sites and stack plans
                                 │
                   ┌─────────────┴─────────────┐
                   ▼                           ▼
               mid for one            cl.group-mid for many
                   └─────────────┬─────────────┘
                                 ▼
                           linkWindows
```

[Native.specialize](../../../../../../apps/common-lisp/src/world/native-abi.ts) receives a proof candidate of kind `call`, `kernel`, `loop` or `stack`. For a call it has the local lambda id, bytecode PC, operator, name word and arity. It may decline a supported specialization. It cannot create a proof for an unsupported operation. [native-sites.ts](../../../../../../apps/common-lisp/src/world/native-sites.ts) determines eligibility and verifies the resulting maps. [native-transfer.ts](../../../../../../apps/common-lisp/src/world/native-transfer.ts) plans frame exchange from those choices. A recorded operator in training is evidence of frequency. Current guards and linkage still decide whether the operation may execute in generated code.

### 3.4 Where product reuse begins

[window-store.ts](../../../../../../packages/run/src/native/window-store.ts) implements `windowStore(directory, build, capacity).link`. The store identifies the target, platform, runtime header and C source, deployment build, verification and vectorization settings, Mid features, window widths and serialized Mid. The deployment build must cover the actual compiler, ABI and toolchain. The caller supplies an absolute, private directory and byte budget. A hit checks the stored payload and opens an independent copy.

The store sits after graph construction, site selection, verification and Mid lowering. Reusing a window can avoid rebuilding native code. It cannot remove the preceding costs. A second cache keyed just by image and source range would conflate selection with code generation and bypass the existing contract. This ticket uses the store as it stands.

## 4. Authoring a deployment

The only new authoring component is an image-bound observation set. Deployment remains a composition of the existing plan, backend, specialization and linker. The examples assume an image with a no-argument entry point. A real application also restores its filesystem and system providers in the configure callback as shown in the PERF-07 worker.

### 4.1 Train without a native compiler in the execution path

```ts
import { feedback } from '@go-go-golems/ctk-common-lisp/node-feedback';
import { native, onEntry, onInstall } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow, windowStore } from '@go-go-golems/ctk-run/window';

const image = feedback(imageBytes);
const train = onEntry(native(nativeWindow)).when(entry => {
  if (entry.program !== undefined) image.record(entry);
  return false;
});
const session = image.restore(s => s.use(train));
try {
  session.start();
} finally {
  session.close();
}
const samples = image.save();
```

The constructor copies the supplied bytes once and computes SHA-256 over that copy. The same private bytes are used for every restoration. A later mutation of the caller's `Buffer` cannot silently change what will be restored. `record` counts a single entry, attributed to its program and lambda. The selector always declines, so the example never invokes the native linker. A first-call-only recording policy would lose all subsequent calls to that program. A separate instrumentation hook on every VM instruction would burden programs that never use feedback.

`image.save()` writes observations. `session.image().save()` writes a Lisp image. Store the two artifacts separately. End the training session before measuring either deployment. For repeated training calls use a flag in the selector to exclude the primer and initialization from the interval. Compare only records describing the same interval.

### 4.2 Inspect and replay in a fresh process

```ts
const seen = feedback(imageBytes, samples);
const candidates = seen.programs().filter(p => p.calls > 0);
const store = windowStore(privateDirectory, deploymentBuild, byteBudget);
const selected = onInstall(native(store.link))
  .when(unit => unit.program !== undefined && candidates.has(unit.program))
  .groupBy(unit => unit.file)
  .doc(({ params }) => ({
    summary: params.grouped ? 'Group observed programs by file.' :
                              'Compile observed programs separately.'
  }));

const overview = seen.describe();
const rows = candidates.describe();
const help = selected.help();
const policy = selected.describe();
const deployment = seen.restore(s => s.use(selected));
try {
  deployment.start();
} finally {
  deployment.close();
}
const reuse = store.describe();
```

This is the simplest observed-only baseline. The inclusion test means a program was seen at least once. It has no empirically chosen cutoff. Compiling everything observed can be expensive. The next experiment will narrow the set with independent cost evidence. The deployment keeps the program handles needed by its callback. A handle need not retain the image bytes, a session, Lisp values or reader state.

`programs()` returns a toolkit [Collection](../../../../../../packages/toolkit/src/collection.ts). `get(key)` returns a live handle. `filter(predicate)` computes membership immediately and retains the selected handles. `describe()` returns ordinary inspection data. Inspecting the profile, selected programs, plan or store does not invoke deployment callbacks. `help()` evaluates only the documentation callback. A worker can print the same decisions without starting a Lisp session.

### 4.3 Select different strategies for different programs

Let `measured` be a collection of programs admitted by the calibration in section 6. Let `supportedCalls` be a read-only lookup produced by that study. It answers whether a guarded direct call was observed for a particular program, lambda id and operator. It contains no heap words. The following policy compares a single changed specialization family against a common baseline.

```ts
const normal = native(store.link);
const variants = new Map<string, typeof normal>();

for (const program of measured) {
  const functions = program.functions();
  const calls = supportedCalls.get(program.key);
  if (!calls) continue;
  const specialized = native(store.link).specialize(site => {
    if (site.kind !== 'call') return true;
    return functions.has(String(site.id)) &&
      calls.get(site.id)?.has(site.operator) === true;
  });
  variants.set(program.key, specialized);
}

const chosen = onInstall(unit => variants.get(unit.program!) ?? normal)
  .when(unit => unit.program !== undefined && measured.has(unit.program))
  .groupBy(unit => unit.file);

const deferred = onEntry(entry => variants.get(entry.program!) ?? normal)
  .when(entry => entry.program !== undefined &&
    measured.has(entry.program) &&
    measured.get(entry.program).functions().has(String(entry.id)));
```

A separate backend per specialized program distinguishes local lambda ids. Programs sharing the same immutable configuration can reuse one backend instance and group together. The baseline for a program-specific selector must use the same grouping partition, otherwise a change in linking can be mistaken for an improvement in call specialization. The author can use `native(store.link).plan(plan)` for a measured Mid alternative. There is no new Mid-specific scheduling layer.

A diagnostic row aggregates by operator within one lambda. It cannot distinguish two calls to the same operator at different PCs. The example therefore admits both eligible call sites. An author who has PC-level data can use the existing `site.pc`. Using an aggregate operator count to infer one exact PC would give false precision.

### 4.4 Public signatures and callback timing

```ts
// Node entry point. Both inputs use the existing artifact budgets.
feedback(bytes: Uint8Array, samples?: Uint8Array,
         limits?: ArtifactLimits): Feedback

// Feedback is a Documented owner. Signatures omit private state.
record(entry: ProgramEntry): this
programs(): Collection<string, ObservedProgram>
restore(configure?: (session: Session) => void, world?: World): Session
save(): Uint8Array
describe(): { image: string, calls: number, programs: number }

// Each program provides key, ordinal, calls and functions().
// Function handles provide id, calls, file, start, end and describe().
functions(): Collection<string, ObservedFunction>

// Existing backend.ts declarations extended at the point of selection.
interface ProgramSource extends Readonly<Span> {
  readonly program?: string
}
interface ProgramEntry extends ProgramSource {
  readonly id: number
  readonly calls: number
}
onInstall(target: GroupBackend | ((u: ProgramSource) => GroupBackend)): InstallPlan
onEntry(target: Backend | ((e: ProgramEntry) => Backend)): EntryPlan
```

| Operation | When it runs | State it owns or reads |
|---|---|---|
| `feedback` | At construction, before any Lisp code | Owns a byte copy, identity and counters. Decodes supplied samples once. |
| `restore(configure)` | Per new session | Validates the image envelope, configures the session, then installs verified programs. |
| `onInstall.when` | For each candidate during installation | Reads the root span and optional program key. |
| Installation target and `groupBy` | Once per accepted restored program | Resolves a backend before assigning its group label. Sequential source compilation skips grouping. |
| `onEntry.when` | At a call while that pool is pending | Receives the called lambda span, id and one-based pool offer count. |
| Entry target | Once when its offer is accepted | Chooses the backend for that program. No second selector runs on later calls after linking. |
| `Native.specialize` | While deriving eligible sites and stack plans | Reads a current proof candidate. It can run more than once for a function. |
| `describe` and `help` | At explicit inspection | Read configuration and counters. Only help evaluates documentation code. |

The plan captures its scheduling callbacks for the current installation. Entry plans retain their snapshots in each pending unit. Callback closures can contain live application state. Freeze the training interval before constructing a serving policy if reproducible membership is required. Snapshotting mutable backend implementations would change current behavior. The owning author instead configures each backend before use.

## 5. Implementation guide

### 5.1 Keep evidence and authority separate

```text
training process                         serving process

copy of image bytes ══ SHA-256 ═════════ same verified copy and digest
        │                                        │
ordered image programs                   ordered image programs
        │                                        │
entry observations ── CTK-CL-FEEDBACK/1 ──► qualified membership
                                                 │
                                      scheduling and specialization
                                                 │
                                     verified sites and lowered Mid
                                                 │
native store ◄────── independent window identity ──┘
```

Three different keys answer three different questions.

| Question | Identity | Lifetime |
|---|---|---|
| Which observed program is this? | SHA-256 of the exact serialized image plus zero-based saved pool ordinal | Across processes using those bytes |
| Which closure and definition may run? | Current Lisp objects, function cells, linkage and guards | Within the current world |
| Can generated code be reused? | Existing window key including serialized Mid, target, ABI, widths and build | Across compatible deployments |

A changed image deliberately loses profile correspondence, even when a source file is unchanged. A changed backend may reuse the same observations because they describe the original program. The store decides independently whether the lowered program still matches a product. Two policies that generate identical Mid and window layouts may correctly share one product.

### 5.2 Bind an opt-in identity at the existing restoration boundary

1. Add `apps/common-lisp/src/node-feedback.ts` and a `./node-feedback` export in [the application package](../../../../../../apps/common-lisp/package.json). Use [system-facts.digest](../../../../../../apps/common-lisp/src/system-facts.ts) on `new Uint8Array(bytes)`. A Node `Buffer.slice()` may alias its source. Check the image byte budget before allocating the copy. Keep both the copy and computed identity private. Use [Documented](../../../../../../packages/toolkit/src/docs.ts) for author-facing help.
2. Extract the existing resume operation in `world/session.ts` into an application-internal helper that also accepts an optional computed identity. Raw `restore` calls the same helper without an identity. Only the Node component passes one. Preserve the sequence of `readImage`, configure and `restoreImage`. Export no public constructor that accepts an asserted digest separately from the image.
3. Carry the identity through `Resume` and `restoreImage` to `Machine.installPools`. Assign ordinal zero to the first verified pool. Increment before filtering each subsequent candidate. Image element number and program number must stay equal even if the previous element was rejected. Use one helper for qualified keys shared by the two scheduling branches. Avoid a second process-global program registry.
4. For entry-based policies pass the optional key to `EntryPlan.pending` when registering the pool. For installation-based policies supply it in `ProgramSource` during the ordered pass. Source evaluation and compiled-file installation have no image key. A later redefinition in the same file therefore cannot accidentally pick an earlier image profile.

Qualifying membership by digest as well as ordinal protects a reused selector even if its author pairs it with a different prepared image. Looking up an ordinal alone would leave this accidental cross-image match possible. Hashing all raw image restores would add cost and a Node dependency to users who never request profiles. Keeping the opt-in operation at the application boundary avoids both problems.

### 5.3 Represent a small, bounded record

Use [artifact.ts](../../../../../../apps/common-lisp/src/world/artifact.ts) for `frame` and `unframe` and [wire.ts](../../../../../../apps/common-lisp/src/world/wire.ts) for `row`, `entries`, `id` and `text`. The following is the logical shape of the record. The wire helpers encode fields in the declared order.

```text
CTK-CL-FEEDBACK/1
  image digest
  entries keyed by program ordinal
    entries keyed by local lambda id
      body file, start, end, calls
```

Derive total calls and program counts from function counts. Do not store both and then reconcile contradictory totals. A training offer contributes one even when the pool's `entry.calls` field is already large. Key handles by the digest-qualified string and by the decimal representation of the local id within the program collection. Use toolkit collections over maps owned by the component. Only handles and passive data leave the owner.

The reader applies `ArtifactLimits` before constructing the decoded tree. Check schema, duplicate keys, integral indices, positive safe counts, safe aggregate sums and valid spans. At profile load compare the embedded digest to the digest of the private image. A mismatch is detected there with `feedback belongs to a different image`. Recorded coordinates are explanatory. Match against current verified candidates, never index a live pool, symbol table or instruction vector using an untrusted counter. A recorded lambda absent from current candidates cannot create a specialization.

The frame checksum detects accidental corruption. It provides no provenance. Trusted deployments should use their existing artifact provenance controls for saved profiles. Loading a forged but structurally valid observation could direct extra compilation. The profile must never contain a binary path, executable content, a supplied proof or a serialized callback.

### 5.4 Resolve a backend while preserving scheduling

Change [backend.ts](../../../../../../apps/common-lisp/src/world/backend.ts) in place. Retain `when` as the only admission predicate and `groupBy` as the user grouping function. Normalize a fixed target or a target callback for accepted candidates. Use ordinary maps keyed first by the actual backend object and then by the grouping label. Maintain a list in order of first acceptance. A single map keyed only by file would allow the first backend to compile somebody else's programs. Serializing a backend's `describe()` would omit callbacks, linker identity and observer behavior.

```text
capture select, target, groupBy for this installation
for each verified program in image order
    source = root span with optional qualified key
    if select exists and declines source
        continue
    backend = resolve target with source
    label = groupBy(source) if grouped, otherwise this pool
    group = group for the pair (backend, label)
    if this is the first member, append group to ordered groups
    append this owner to group

for each group in first-acceptance order
    targets = group.backend.compileGroup(graphs in owner order, world, linkage)
    check existing one-executable-per-member contract
    let Machine.installPools adopt the handles immediately
```

In `Machine.activate` preserve the pending-state transition. Build an event only when a callback needs it. When a predicate exists, pass the very same event to the accepted target resolver. Resolve against a graph seeded with the already verified Core and bytecode. The existing linker decides whether an accepted backend produces an executable. Keep the normal source path, grouped ownership and close accounting intact.

The [public entry point](../../../../../../apps/common-lisp/src/index.ts) exports the new source type alongside `ProgramEntry`. Document the public changes in [the application README](../../../../../../apps/common-lisp/README.md). Existing `Collection`, `Documented`, `FormGraph`, `EntryPlan`, `InstallPlan`, `Native` and `windowStore` cover the required operations. There is no second language requiring a generic profile scheduler at this point.

## 6. Choose candidates with the PERF-08 census

### 6.1 What changed after the first profile

Gate request `r11137` on uu provides a concrete counterexample to ranking by frequency alone. Its x86-64 VM worker completed two diagnostic reports after a primer. The verified image contained 1,629 programs. Only 43 functions appeared in the measured block. The VM recorded 50,388 dispatches, 1,270 observed Lisp frame entries and 5,989 host calls. A frame entry and a host primitive call are different events.

| Program ordinal | Lambda | File in CL-PPCRE | Start | Entries | Dispatches | Dispatches per entry |
|---:|---:|---|---:|---:|---:|---:|
| 1561 | 8 | `repetition-closures.lisp` | 32487 | 84 | 11,256 | 134 |
| 1553 | 13 | `repetition-closures.lisp` | 7582 | 48 | 7,680 | 160 |
| 1467 | 3 | `convert.lisp` | 3986 | 354 | 2,832 | 8 |
| 1467 | 2 | `convert.lisp` | 3986 | 84 | 588 | 7 |

The two repetition functions account for 37.58% of dispatches and only 10.39% of entries. The third row alone accounts for 27.87% of entries and 5.62% of dispatches. The final rows even have the same starting offset within the same program. A name or starting offset cannot distinguish them. Program 1467 as a whole has 504 entries and 6,366 dispatches. Since compilation works at program granularity, compare those totals when deciding whether to admit program 1467.

Selecting the repetition file in a separate path check produced two links. Dispatches dropped to 31,452 and 2,832 native invocations appeared. The ratio is 6.69 eliminated VM instructions per invocation. This is evidence of a substantial remaining transfer cost to investigate. The diagnostic supplies no elapsed-time evidence for a speedup.

The first row recorded direct calls to `>=` 360 times, `+` 276 times, `FUNCALL` 276 times, `1+` 192 times, `SCHAR` 192 times and `*` 84 times. [inlineOperator](../../../../../../apps/common-lisp/src/world/native-arithmetic.ts) at the starting revision recognizes the arithmetic and comparison cases. `SCHAR` and indirect calls need their own appropriate compiler support. Check the verified sites on the actual integrated branch before attempting to enable either. Changing a policy cannot implement a missing primitive.

The full digest and all observed rows are in [the qualified candidate table](../sources/02-library-candidates.tsv). [The reader](../scripts/02-library-candidates.py) uses PERF-08's checked reader and validates dispatch and entry totals. Run it with the path of the PERF-08 ticket as its argument when using separate worktrees. Its inputs are the companion ticket's `sources/01-census-x64.txt` and `scripts/02-read.py`. No constant program ordinal from this table belongs in production code. A new application image requires new matching observations.

### Timing update before implementation

The independent, uninstrumented PERF-08 study `r11142` found that compiling the repetition file regressed every paired block. Across four rotations, the median additional cost for 1,000 reports was 842.89 ms against bytecode and 1,005.03 ms in addition to application-only compilation. The library-only arm removed 9,468 VM dispatches per report while introducing 1,416 invocations, 1,848 requested services and 6,096 words exchanged. Each arm recorded 11 collections per block. The underlying table is `CTK-CL-PERF-08/sources/clperf08-files.pairs.tsv`.

The consequence is a change in deployment policy. Treat this file as a known negative control. Give the program with the largest dispatch count and the one with the largest entry count separate experiments. Also measure a cohort chosen by the fraction of direct calls eligible for guarded arithmetic or comparison, with entries and exits still charged to the program. Include a decision table listing rejected members and the observations that disqualified them. An empty profitable set is possible. No production default selects this library by name.

### 6.2 Join evidence without linking the application to a research script

PERF-08's `scripts/01-ledger.mjs` observes machine operations in a diagnostic worker. The worker records its image digest next to `blocks`. For the `REPORT` block, `after.profile.rows` contains program ordinal, local id, root and body spans, optional name, entries, VM dispatches, native services, operation counts, direct names and host invocations. It obtains ordinals from the ordered argument to `installPools`. Programs installed outside that image have no ordinal. The training record in section 4 needs only the public entry selector. Keep the heavier diagnostic in ticket scripts.

```text
produce one image and keep its exact bytes
run the declining entry plan over the chosen training interval
run a separate VM census over the same input and interval
require matching image digests and compatible worker metadata
for each diagnostic row with a program ordinal
    find the qualified observed program and local function
    compare file and span, then reconcile entry counts for that interval
    accumulate VM dispatches by program and direct names by function
report any unmatched rows before constructing a policy
order programs by entry count and separately by total dispatch count
measure each lead candidate in isolation against the same bytecode control
compare the two repetition programs together with their isolated effects
freeze the selected membership and specialization decisions
evaluate with fresh uninstrumented workers and a held-out input
```

The equality check on entries is meaningful for this workload's ordinary VM calls observed over the same interval. The diagnostic counts first-seen frames. A frame already executing at the start of an arbitrary sampling interval could be counted differently. Raw entry counters, frame observations, bytecode operations and host calls need distinct columns. If two runs produce different image bytes, either train both consumers from the same producer or repeat the census. Never transfer an ordinal by guessing from the file name.

### 6.3 Measure the marginal work before broadening the selection

Start with the maximum-entry program and the maximum-dispatch program, then the other observed repetition program. These choices follow directly from the competing rankings and the prior two-program experiment. Each isolated variant changes one admission decision. Combining the two repetition programs then probes whether their effects compose. PERF-08 provides a separate file-wide control. Its elapsed times belong to its own pairing.

For the cohort selected by the two eligibility criteria in section 9.1, compare the default proven sites with a run declining just the observed `>=` family and a run admitting only observed call operators in the candidate lambdas. The former tests the most frequent eligible operator in this cohort. The latter tests whether enabling unobserved specializations changes build cost or repeated execution on training input. Compare equal partitions and identical linkers. Only a policy retained after calibration receives the separate frozen-policy evaluation on changed input. If PERF-09 or PERF-10 changes eligible sites or continuation handling, repeat the relevant comparisons on the integrated revision. Keep the previous counts labeled by commit and image.

Use `Native.observe` or [toolkit stage instrumentation](../../../../../../packages/toolkit/src/stages.ts) only for separate diagnostics. A native observer changes stack eligibility in `Native.extend`. It cannot provide representative service timing. The uninstrumented deployment still exposes `Session.describe()` and `store.describe()` snapshots at block boundaries. Relate elapsed time to changes in invocation count, requested services, words exchanged, guard misses, allocations and collections. Reject a proposed performance explanation when those counts disagree with it.

## 7. Test behavior at the ownership boundaries

Start with deterministic tests in the application package. The [feedback tests](../../../../../../apps/common-lisp/test/feedback.test.ts) cover observations, mismatches and cross-session replay. Existing machine tests construct independent reference sessions. Compare Lisp results and observable effects in each world. Raw words from two worlds do not identify equal heap objects.

| Case | Procedure and invariant |
|---|---|
| Identity | Save distinct definitions under the same file and position. Filter out an earlier pool. Train one lambda and restore in a different process. The observed key and local id select just that program. Mutating the original input buffer after profile construction cannot change the restore. |
| Wrong input | Produce a second valid image with matching source names and different semantics. Loading the first samples for the second image diagnoses the mismatch. Reusing a qualified predicate across the two images admits no accidental ordinal match. |
| Record boundary | Exercise a truncated frame, wrong format, checksum change, malformed or duplicate entries, counters exceeding safe totals and caller-supplied byte, nesting and item budgets. Use the existing artifact codec for validly framed malformed records. |
| Passive inspection | Count calls to selector, target resolver, grouping function, documentation callback, native site callback and linker. Query `describe`, `help` and collection membership first. Check exact phase and event identity after restoration and use. |
| Activation | In [entry.test.ts](../../../../../../apps/common-lisp/test/entry.test.ts) extend a recursive, reentrant case. Decline an early offer and accept a later one. The original suspended caller resumes correctly, a pending target is never bypassed, and an accepted target compiles once. |
| Ownership | In [install.test.ts](../../../../../../apps/common-lisp/test/install.test.ts) use the order A, B, A with the same file label and two backend instances. Assert separate groups, stable member order, live byte accounting and release after the last reachable owner. |
| Site safety | Use [native-sites.test.ts](../../../../../../apps/common-lisp/test/native-sites.test.ts) for invalid proof replacements, [native-helpers.test.ts](../../../../../../apps/common-lisp/test/native-helpers.test.ts) for changed function bindings and [native-stack.test.ts](../../../../../../apps/common-lisp/test/native-stack.test.ts) for a failed arithmetic guard. Compare values, side effects and condition handling with bytecode. |
| Real execution | Compare the event service's complete printed answer with its independent SBCL result for matching and rejected lines. The application tests separately cover multiple values, captured state, old closures after redefinition, a forced collection and non-local control transfer through cleanup. |

For persistent reuse use a dedicated private directory per case. Process A writes the image and samples. Process B restores it, confirms absence then publication of a selected product and exits. Process C restores those exact bytes and samples, obtains a hit, executes the entry and closes. A new deployment build id exercises invalidation. Alter a verified site choice that changes a lowered operation and confirm the resulting contract separately. A different policy name alone does not imply a miss. Reuse the existing store tests for invalid payloads, evictions and publication races.

## 8. Run the study on Gate

### 8.1 Set up the experiment

Keep probes, drivers, result readers and the numbered private Gate extension in this ticket. Use the prior [service suite](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/gate/82-service.ts) to inherit the pinned library feed and [its driver](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/50-drive.py) for worker protocol, output checks and order control. Use its `PING` command as an I/O control and `REPORT` for actual execution. The initial proof should explicitly show Node subpath resolution, a functioning restore and a real second-process store hit before scheduling long timing runs.

Use [the event parser](../../../../../../apps/common-lisp/examples/event-report/parser.lisp) and [summarizer](../../../../../../apps/common-lisp/examples/event-report/summary.lisp). Train on the existing event file. For held-out correctness and timing, supply a second input exercising a changed ratio of rejected records, new service names, statuses on both sides of the server-error boundary, and durations around the application threshold of 400 ms. Preserve the compiled image by changing input data supplied to the same entry. Verify that the program actually reads the changed input and that the reference answer changes. If the producer embeds the old text, adjust the common producer before training and repeat the census on that new image.

Run the following commands in a named tmux session from the repository root. The `04-tailnet` wrapper routes Gate to the existing scheduler. The shell assignments here do not change host configuration. Choose new output labels when retaining the original measurements.

```sh
ticket=ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code
route=ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet
"$route/gate" link "$ticket/gate"
"$route/gate" plan test --base dff0225
"$route/gate" test --base dff0225 --no-supersede
"$route/gate" checkpoint --base dff0225 --no-supersede
PATH="$(pwd)/$route:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" \
  OUT="$(pwd)/$ticket/sources" tools/bench/uu.sh clperf11-library
PATH="$(pwd)/$route:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" \
  OUT="$(pwd)/$ticket/sources" tools/bench/uu.sh clperf11-preparation setup
"$route/gate" unlink
python3 -B "$ticket/scripts/06-read.py" "$ticket/sources/clperf11-library.jsonl"
python3 -B "$ticket/scripts/09-economics.py" "$ticket/sources/clperf11-library.jsonl" \
  > "$ticket/sources/clperf11-library.summary.tsv"
python3 -B "$ticket/scripts/08-cost.py" read "$ticket/sources/clperf11-preparation.jsonl"
```

Gate handles the correctness requests on uu and bling. Inspect the plan for reached native suites and the private cross-process proof. The independent SBCL producer runs wherever its reference tools are available. A timing request runs on uu's reserved core. Save the request ids, tree revision, generated inputs, original rows, worker order and timing host state alongside the analysis. Do not interpret queue delay as compiler time.

### 8.2 Compare policies without hiding startup

Separate the experiments so that each answers a single question.

| Study | Controls and changes | Primary outcome |
|---|---|---|
| Adoption cost | Raw VM restore, digest-bound VM restore, decode samples with no admissions | Preparation, restoration, total process time and peak RSS for using the API |
| Attribution | VM, application alone, entry leader, work leader, second repetition program, repetition pair | Output, time, dispatch reduction, transfers, guards, allocation and collections |
| Site choice | Same members and groups with default, targeted omission and observed-only call specialization | Paired request time, guard misses, host services, lowering and product size |
| Reuse | Same selected policy with plain linking, empty store, populated store and changed build | Launch to first answer, subsequent answer, CPU, peak RSS, logical bytes, hits, misses and publication |
| Generalization | Frozen decision on the training mix and the changed input | Correctness, paired block time, tail behavior and evidence of changed coverage |

Rotate workers through each position to balance order. For comparability begin with the previous service protocol's 1,000 reports per measured block. This gives only ten observations in the slowest one percent of a worker. Publish the observed tails and collection marks, and avoid a precise population-tail claim from so few events. Measure repeated blocks in independent processes, report each rotation, the paired median and range, and repeat a close or inconsistent result before recommending deployment. A holdout never determines the original selection.

Track image generation, profile preparation, restore, first answer, subsequent answers and process exit separately. Store costs belong to the process that pays them. In a cold worker include compilation even when deferred until first entry. In a prewarmed deployment record the process that populated the store. Record training cost separately and state how many deployments share it.

### 8.3 Decide whether a policy pays for itself

For a workload with a stable repeated block, let `F` be elapsed launch through the first answer and `R` be elapsed time per subsequent report, computed from the block total divided by verified reports. Use the same definition for VM and candidate. If a service serves `n` reports, the simple estimate is

```text
T(n) = F + (n - 1) × R
extra(n) = (F_candidate - F_vm) + (n - 1) × (R_candidate - R_vm)
```

If the candidate starts slower and each later report is faster, the first nonpositive estimated difference occurs at `1 + ceil((F_candidate - F_vm) / (R_vm - R_candidate))`. If it also runs slower, no amount of repeated work amortizes the launch penalty under this model. A faster startup with slower later work calls for reporting the opposite crossover. Compute differences within rotations. Never divide a launch time by a median request latency and label the result an observed break-even point.

The model assumes stable later cost. Compare early and late blocks and collection rates. If warm-up or heap growth changes throughput, use cumulative measured elapsed time by request index and report the observed crossing or its absence instead. For multiple deployments include preparation plus the sum of each deployment's actual launch and service costs. A faster first answer alone cannot establish that operational total.

## 9. Implemented experiment and evidence

The implementation lives in [node-feedback.ts](../../../../../../apps/common-lisp/src/node-feedback.ts). A function or program handle reports live counters, but external JavaScript cannot overwrite its fields. The owner updates private state. A detached description can be retained after closing the session. The profile record never takes a strong reference to a closure, pool or graph. The tests in [feedback.test.ts](../../../../../../apps/common-lisp/test/feedback.test.ts) exercise these distinctions. The new `dynamic` description field on both deployment plans identifies callback-based backend resolution without running the resolver.

### 9.1 Reproduce calibration

The suite [78-library.ts](../gate/78-library.ts) supplies pinned dependencies and selects the [study driver](../scripts/05-study.py) for timing. The [service worker](../scripts/05-worker.mjs) shares the exact reader, response loop and request checks with the earlier performance work. It receives its deployment before the service opens the image. Every worker has its own copy of the filesystem. The only intentionally shared mutable directory in the reuse experiment is the owner-only product store.

1. Build one image. Hash its bytes before and after each worker. Record the input hashes and checkout revision. Check the training answer and the [changed events](../scripts/05-heldout.txt) with SBCL.
2. Run three processes outside the timing sample. The census counts dispatches through PERF-08. The training worker uses `feedback.record` only between the STATS boundaries. The proof worker requests `native(link).extend(graph, world, linkage).get('verified')` for each observed program and returns no executable. This obtains the proven site map without emitting or linking native code.
3. The [calibration script](../scripts/05-policy.py) joins by verified image digest, ordinal and local lambda id. It checks each source span and entry total. For each function intersect the observed direct names with the operators accepted by the compiler at its verified call sites. Aggregate those observed counts by program. This name-level quantity estimates opportunities. It cannot identify a particular PC or predict guard success.
4. Let `E` be the sum of these eligible call counts, `D` the sum of direct calls and `N` the observed library program count. Compare each program's eligible count `e` and direct count `d` with the current corpus. Include it when `e × N > E` and `e × D > d × E`. The first criterion excludes rarely executed code with a high fraction. The second excludes large programs dominated by other operations. These are measured screening rules. The study records one inclusion or rejection reason per program.
5. Size the private store using actual linked bytes plus the existing SHA-256 envelope per product. Start independent publisher and consumer processes. Re-run on different input with the same immutable image. Keep the build fixed and change one guard family, then test a separate build revision. Check hits and absences and that no executable remains live after close.

[The initial x86-64 proof](../sources/05-proof-x64.txt) found 1,268 calls in 31 observed programs. The [two-host check](../sources/05-service.txt) used fresh images, with different digests and 1,254 and 1,268 calls respectively. The exact same-image join succeeded separately on both. The [reference output](../sources/05-reference.txt) confirms the changed answer includes a new service and two rejected lines. The repeated measurement of the file-only baseline in PERF-08 `r11144` also remained slower in each rotation. Its paired median penalty was 1,650.81 ms per block, illustrating why elapsed-time comparisons must be made within one request.

| Independent check in `r11201` | uu, x86-64 | bling, AArch64 |
|---|---:|---:|
| Observed library programs | 23 | 23 |
| Direct calls with a verified name match | 2,264 of 5,394 | 2,300 of 5,504 |
| Selected programs | 1531, 1540, 1553, 1561 | 1531, 1540, 1553, 1561 |
| Removed VM steps per training report | 13,230 | 13,230 |
| Removed VM steps per changed report, grouped | 10,974 | 10,974 |
| Products and total linked bytes | 2 and 215,696 | 2 and 206,384 |
| Hits with a new input | 2 | 2 |
| Misses after changing deployment build | 2 | 2 |
| Misses after disabling the leading proven operator | 2 | 2 |

These checks verify a correspondence and execution paths. In particular, the operation chosen for omission, `>=`, changed both products even though the VM instruction totals for the three guard variants were identical. Only a separate uninstrumented worker can say whether the difference matters to elapsed time.

### 9.2 Controlled comparisons

The timing protocol uses one complete cyclic rotation per position in each study. A five-arm study therefore has 25 independent processes and a four-arm study has 16. The study driver schedules 66 measured workers. This balances position within each study without treating individual requests in one process as independent workers.

| Study | Policies in a rotation | Input |
|---|---|---|
| Leaders | VM, most entries, most dispatches, next most dispatches, both dispatch leaders | Training |
| Guards | VM, selected cohort with default proof choices, omit the most frequent eligible operator, admit only observed operators per function | Training |
| Deployment | VM, grouped plain native, grouped empty store, grouped populated store, frozen decision | Changed events |

The first two studies install programs separately before serving. This keeps linking partitions identical across guard variants. The last study groups the same eligible cohort by file for the three product arms. The frozen candidate uses its original schedule. A frozen bytecode choice still reads the saved observations and installs an empty selection. Comparing it with raw VM isolates adoption overhead. The product checks also exercise `onEntry` separately. They make no timed claim for that path.

The frozen decision considers only the training input. A candidate must improve both the elapsed report block and the sum of launch-to-ready and report block in every paired rotation. This conservative rule rejects a policy when the observed sign depends on order. It is a deployment choice, not a statistical significance test. Rank surviving policies by median proportional total-time change. If none survive, select bytecode. The launch measurement starts immediately before process creation and ends after the worker computes its first answer and reports READY. The sum excludes the warmup protocol and PING block, so interpret it as an estimate for one startup plus 1,000 additional reports.

Use [06-read.py](../scripts/06-read.py) with the returned JSONL path. It recomputes the calibration and decision, verifies worker order, input hashes, answer digests, linked ownership and product accounting, then writes per-program reasons, per-worker counters, paired differences and the frozen choice.

### 9.3 Why two fresh images can have different work counts

The first repeated studies produced slightly different numbers of Lisp entries and dispatches on identical event files. The [session constructor](../../../../../../apps/common-lisp/src/world/session.ts) implements `CTK:RANDOM-SEED` with host randomness. [The Lisp random-state library](../../../../../../apps/common-lisp/lib/random.lisp) stores its generator state in a 64-bit counter. The original census also attributed direct `RANDOM` calls to Alexandria's `numbers.lisp`. This suggested a controlled experiment.

The [sensitivity driver](../scripts/07-random.py) built one image per host. Every [worker](../scripts/07-random.mjs) restored the same bytes for its host, changed the dynamic value of `CL:*RANDOM-STATE*` before the primer and executed the same checked protocol. The counter choices were the unsigned lower and upper endpoints, the adjacent value to zero and a return to zero in a fresh process. These were untimed probes. Each column below covers two measured-for-work reports after warmup.

| Starting counter | 0 | 1 | 2⁶⁴ − 1 | Repeat 0 |
|---|---:|---:|---:|---:|
| Lisp entries | 1,273 | 1,272 | 1,266 | 1,273 |
| Host calls | 6,042 | 6,004 | 5,956 | 6,042 |
| Direct `RANDOM` calls | 6 | 6 | 5 | 6 |
| VM steps in Alexandria `numbers.lisp` | 2,458 | 2,344 | 1,955 | 2,458 |
| VM steps in `lib/random.lisp` | 1,441 | 1,302 | 1,224 | 1,441 |
| VM steps in every other file combined | 46,900 | 46,900 | 46,900 | 46,900 |
| Total VM steps | 50,799 | 50,546 | 50,079 | 50,799 |

[Gate request r11243](../sources/07-random.txt) produced those counts independently on both architectures. Resetting the counter to zero reproduced the entire recorded profile within each host. Both leading programs remained the same. This isolates an input to the variation in work. It does not establish the cause of any elapsed-time difference between earlier runs. Keep paired comparisons on one producer's exact bytes and record the digest. To compare different host versions, explicitly control the application random state or describe the difference as a confounder.

### 9.4 Isolate the preparation cost

The long study measures deployments. It does not separately price recording and proof extraction in the training process. [08-cost.py](../scripts/08-cost.py) therefore runs a short independent crossover on the same service interface. After linking the ticket configuration, use the same timing command as section 8 with `tools/bench/uu.sh clperf11-preparation setup`. Read the resulting file with `python3 -B scripts/08-cost.py read sources/clperf11-preparation.jsonl` from the ticket directory.

| Arm | Work added to the raw restore | Comparison |
|---|---|---|
| `raw` | None | Startup and protocol control |
| `digest` | Copy and identify image bytes | Against raw |
| `read` | Copy, identify and read the previously recorded observations | Against digest |
| `train` | Copy, identify, count calls and save the training record | Against digest |
| `proof` | Read the record and request verified sites on the first observed entry of each program | Against read |

Each arm rotates through all five positions, so there are 25 measured processes plus the initial untimed producer and trainer. The service first computes an answer, accepts one warmup PING and one warmup REPORT, then performs two checked PINGs and two reports. Training records only the two reports bracketed by the statistics boundaries. Each process validates its output and closes its session. The driver measures wall time around the whole worker, including protocol and diagnostic file writes. It captures the worker's peak resident memory separately.

Inside the worker, `prepare_ms` starts after reading the image from disk. It covers profile construction and any profile file read. `restore_ms` measures the checked session restoration, including systems setup. The proof path can move work into the first REPORT. Its total process times therefore answer a different question from its restore times. This control quantifies a short calibration transaction. It does not estimate profiling overhead per steady-state production request.

## 10. Measurements and deployment decisions

### 10.1 Cost of constructing, recording and replaying feedback

[Request r11267](../sources/clperf11-preparation.log) ran on [uu CPU 15](../sources/clperf11-preparation.state.txt). It used an 8,526,781-byte image and a 2,426-byte feedback record covering 1,264 calls to functions in 31 programs. Each reported difference is the median of five paired differences, candidate minus control. Read the [full 25 workers](../sources/clperf11-preparation.workers.tsv) and [comparison table](../sources/clperf11-preparation.pairs.tsv) to recover the individual phases and their ranges. The [original records](../sources/clperf11-preparation.jsonl) include the image digest and answers.

| Candidate against its control | Preparation, ms | Whole process, ms | Range across process pairs, ms | Peak RSS, MiB |
|---|---:|---:|---:|---:|
| Identify image against raw | +11.51 | +70.73 | −172.26 to +155.30 | +8.23 |
| Read record against identify | +4.18 | −94.19 | −157.29 to −18.90 | −1.04 |
| Read record against raw | +15.70 | −30.33 | −215.82 to −1.99 | +9.96 |
| Train against identify | +0.24 | +32.13 | −28.39 to +255.41 | +1.53 |
| Extract proofs against read | +0.56 | +507.42 | +301.37 to +810.18 | +4.59 |

The most direct adoption measurement is the inner preparation interval. Constructing and reading a profile added 14.94 to 16.08 ms to this interval in the five comparisons against raw. The rest of the service startup is much larger. For example, raw restore had a median of 1,636.03 ms. Reading a record made the measured preparation phase longer in every pair, but the whole process finished earlier in all five pairs. The restore phase alone shifted by a paired median of −42.14 ms. There is no identified mechanism that speeds up the Lisp program when the unused record is read. Do not credit a serving improvement to decoding the record.

Training occurs inside the request loop and saves a record at exit. Its preparation difference consequently omits the cost of observing calls. Even the whole-process comparison varied in sign. This run cannot establish a stable charge per recorded call. In contrast, obtaining the compiler’s verified sites cost at least 301 ms in every process comparison. This independently supports a design that computes the admission policy before opening a production worker, then sends only the resulting decisions and matching image to that worker.

### 10.2 What the service actually ran

[Request r11226](../sources/clperf11-library.log) completed on [uu CPU 7](../sources/clperf11-library.state.txt) with tree `99372714896226d3`. All 66 independently launched workers answered correctly. The [raw data](../sources/clperf11-library.jsonl) includes the common calibration, the deployment decision and 66 worker rows. The calibration used 2,425 bytes of feedback from 1,265 calls in 31 programs. Its image digest starts with `71518f5a`. The separately timed preparation study in section 10.1 used a different producer and image. Each comparison below stays inside the service study, on the exact same image.

The [program table](../sources/clperf11-library.programs.tsv) shows which programs met the criteria in section 9.1. Eight were application programs and 23 were library programs. Of the latter, 19 fell below the observed mean of 2,295 eligible calls across 23 programs. All four remaining candidates also exceeded the weighted fraction of 2,295 eligible calls in 5,484 direct calls. In this particular census the fraction criterion made no further exclusions. A simpler count screen would have selected the same four.

| Ordinal and CL-PPCRE file | Calls | VM steps | Eligible direct calls | Use |
|---|---:|---:|---:|---|
| 1467 `convert.lisp` | 504 | 6,366 | 0 | Most entries |
| 1561 `repetition-closures.lisp` | 84 | 11,256 | 912 | Most dispatches |
| 1553 `repetition-closures.lisp` | 48 | 7,680 | 492 | Second by dispatches |
| 1540 `closures.lisp` | 132 | 3,852 | 276 | Additional eligible program |
| 1531 `closures.lisp` | 24 | 3,672 | 192 | Additional eligible program |

These are program totals over the same two diagnostic reports. The program with the most calls contains several lambdas. Ranking an individual function can yield a different answer. Ordinal 1467 is also a useful control. It is popular, yet the verified call names and executed direct operator names had no overlap for its observed functions. It still has ordinary bytecode operations that the native backend can lower.

### 10.3 Selection and the cost of entering native code

The [per-process data](../sources/clperf11-library.workers.tsv) and [paired differences](../sources/clperf11-library.pairs.tsv) distinguish the startup clock from the service clock. Each full block contains 1,000 checked REPORTs, giving ten values above the empirical 99th percentile in a worker. The individual requests are repeated observations within a process. Each comparison below uses four or five pairs of independent processes, according to the design in section 9.2. A VM worker serves as the control for several candidates in a rotation. The 32 comparisons share controls and are not independent replications.

| Candidate | VM steps removed | Native invocations per report | Steps saved per invocation | Launch change, ms | Block change, ms | Launch plus block change, ms |
|---|---:|---:|---:|---:|---:|---:|
| Most entries | 12.69% | 555 | 5.74 | +746 | +2,038 | +2,745 |
| Most dispatches | 22.43% | 762 | 7.39 | +928 | +1,108 | +2,004 |
| Second by dispatches | 15.31% | 654 | 5.87 | +1,527 | +1,734 | +3,333 |
| Both dispatch leaders | 37.74% | 1,416 | 6.69 | +2,106 | +1,101 | +3,170 |
| Four eligible programs, `dense` | 52.73% | 2,016 | 6.56 | +1,832 | +1,306 | +3,138 |
| Four programs, omit `>=` | 52.73% | 2,355 | 5.62 | +1,720 | +2,351 | +4,040 |
| Four programs, observed call names only | 52.73% | 2,016 | 6.56 | +1,197 | +1,383 | +2,641 |

Each time column is a separate median of within-rotation differences from bytecode. Add the clocks inside a pair before finding the median. Adding the launch and block medians can give a different answer. For the first four rows the control block median was 10,155 ms. For the remaining three it was 9,807 ms. Compare candidates within the same study, using its common control.

The four-program policy is the clearest example of why removed dispatches do not predict elapsed time. Each report saved 13,230 VM steps, executed 10,644 native steps and presented 2,586 service points. The two new counts sum to 13,230. Of the services, 2,016 involved an actual native invocation. The transfer counters recorded 9,006 words in both directions combined. The [machine loop](../../../../../../apps/common-lisp/src/world/machine.ts) distinguishes a service point from an invocation at `request.invoked`. It also records work that stayed inside generated code at `request.steps`. Counting a native instruction as a free operation would erase most of this work from the accounting.

This policy raised median paired block CPU by 1,315 ms and elapsed block time by 1,306 ms. Its median request latency penalty was 1.35 ms. Across these matched blocks the Lisp heap showed the same 208,398 allocations and 11 collections on both paths. The median paired peak RSS increase was 33.5 MiB. Lisp heap counters cannot account for memory consumed by host objects, compilation or executable memory. The results point to reducing transitions and associated work per report. They do not establish a universal cost per transition or rule out changes in host garbage collection.

All 32 training comparisons lost on both clocks used by the [decision rule](../scripts/05-policy.py). The [frozen decision](../sources/clperf11-library.decision.json) therefore selected bytecode. There was no need for a tie breaker. The decision file records the raw differences and reason for every rejected policy.

### 10.4 When a specialization is useful

Holding program membership and group boundaries fixed allows a more specific comparison than native versus VM. The `dense` policy enabled every compiler-approved candidate. Restricting call names to the observed ones retained 936 fast operations per report and zero guard misses on the training input. Compared with `dense`, this version had the following changes.

- It linked 201,864 bytes instead of 234,632, saving 32,768 bytes in every process.
- It lowered launch-to-ready by 569 ms and peak RSS by 18.13 MiB at the paired median. All four comparisons improved on each metric.
- The block difference was +19 ms, ranging from −357 to +261 ms. Two pairs were faster. The total cost was lower in all four pairs, by a median of 653 ms.

Omitting `>=` alone had the opposite effect on repeated execution. The fast count fell from 936 to 597. The service and invocation counts each rose by 339 per report while guard misses stayed at zero. Launch improved by 166 ms at the paired median. The report block became slower in every pair by 979 to 1,137 ms. These are two distinct benefits of feedback. Removing unused guards reduced preparation cost on this input. Preserving a frequently executed guard avoided repeated transfers to the runtime. Neither change alone made this deployment competitive with bytecode.

### 10.5 Reuse on changed input

The held-out event file changes the service names, rejected records and the expected result. The three native deployment variants loaded the same two groups of four programs and executed the same code choices. The store's capacity was 215,760 bytes, consisting of 215,696 linked bytes and two SHA-256 envelopes. Each empty worker published two products. Each populated worker hit both products in a different process from the publisher.

| Candidate and control | Launch change, ms | Block change, ms | Launch plus block change, ms | Faster total pairs |
|---|---:|---:|---:|---:|
| Grouped against VM | +2,047 | +1,262 | +4,513 | 0 of 5 |
| Empty store against VM | +2,766 | +1,578 | +5,000 | 0 of 5 |
| Populated store against VM | +1,163 | +2,910 | +4,103 | 0 of 5 |
| Populated against empty store | −1,539 | +869 | −806 | 5 of 5 |
| Populated against plain grouped | −1,064 | +943 | −319 | 4 of 5 |
| Frozen VM choice against raw VM | −121 | −14 | −149 | 3 of 5 |

The populated store saved startup time in every comparison with both native controls. Against an empty store, it also saved a median of 22.69 MiB of peak RSS and 976 ms of process CPU. The benefit survives 1,000 reports in these five pairs. The report block itself ran slower in all five populated-versus-empty comparisons. Each executes the same two products. The sample does not explain the difference in repeated service time. It would be incorrect to price a cache lookup on each report, because the lookup occurs during installation.

Against bytecode, even the populated store incurred 1,671 invocations and 2,143 service points per report. Its 99th percentile was worse in all five pairs by a median of 27.21 ms. Its peak RSS rose by 9.93 MiB. The same 184,764 Lisp allocations and ten collections occurred per block. The held-out service had substantial variation. For example, the frozen VM choice and raw VM used identical execution paths after startup, but their block differences spanned −752 to +1,264 ms. Treat small differences between those controls as unresolved.

### 10.6 Is there an observed break-even point?

The [economic analysis](../scripts/09-economics.py) produces [one row per paired series](../sources/clperf11-library.economics.tsv) and a [short summary](../sources/clperf11-library.summary.tsv). A fixed marginal cost gives a forecast. It cannot establish an actual crossing in a worker whose latency changes over time. The script also uses the measured request latencies to bound the cumulative cost at every prefix of the block.

The protocol clocks each send and receive. The block clock additionally includes the driver's comparison, digest update and loop overhead. For a worker, let `R` be the full block time minus the sum of recorded request latencies. Every prefix includes some nonnegative amount of this overhead no larger than `R`. This gives the following bounds for the candidate's elapsed cost minus the control's.

```text
delta = candidate.launch - control.launch
for each paired response:
    delta += candidate.latency - control.latency
    lower = delta - control.R
    upper = delta + candidate.R
    if upper < 0: candidate definitely faster at this prefix
    if lower >= 0: candidate cannot be faster at this prefix
at the final response use both exact block clocks
```

The launch already includes the primer answer. The first prefix therefore corresponds to answer 1 and the final one to answer 1,001. Warmup and PING remain excluded throughout. All 47 native-versus-VM pairs had zero prefixes where the native worker could have been faster, even under the favorable bound. Three held-out native blocks individually beat their control on block time. None recovered launch cost in the measured interval. The median request differences for the first and last half of the populated-store blocks were +1.50 ms and +2.47 ms respectively. Extending one favorable rotation's average far beyond the measured interval would be particularly risky.

**Deployment recommendation.** Retain bytecode for this service on this revision. Keep the observed-only guard policy as a candidate for reducing compilation cost, and repeat the same controlled comparisons after changing native service or call handling. The prerequisite evidence for enabling native code is lower measured whole-service cost on the intended workload. The measurements cover one library workload, one held-out input and one timing architecture. Correctness and reuse were checked on both architectures.

## 11. Later

- Cross-image matching needs a stable structural identity across expansion and binding changes. Exact images cover the present producer and avoid heuristic matches.
- Online recompilation would require a replacement and invalidation protocol for already active units. The current experiment freezes each deployment before serving.
- Persisting verified intermediate graphs could reduce pre-link costs. Measure those stages first because the existing store already serves executable reuse.
- A shared profile abstraction across languages needs a second consumer with matching requirements. The existing collection, stage and deployment interfaces suffice here.
