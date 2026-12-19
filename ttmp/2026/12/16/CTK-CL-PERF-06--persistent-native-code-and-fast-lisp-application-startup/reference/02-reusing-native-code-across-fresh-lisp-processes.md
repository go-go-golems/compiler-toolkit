---
Title: Reusing native code across fresh Lisp processes
Ticket: CTK-CL-PERF-06
Status: active
Topics:
    - backend
    - tooling
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: The distinction between portable Lisp images, current bindings and reusable checked native libraries, measured through the first result.
LastUpdated: 2026-12-16T12:44:52.621073803-05:00
WhatFor: Explain the implementation and interpret the measured evidence
WhenToUse: During review or before using these results in another workload
---

# Reusing native code across fresh Lisp processes

A Lisp application can be saved before it has any machine code for the machine on which it will eventually run. This is useful when a builder and a consumer have different workloads. The builder runs initializers, expands macros and establishes a world. The consumer may need only one entry point. Repeating all the target compiler's work every time that consumer starts can be expensive.

CTK-CL-PERF-06 implements reuse of a checked native library in a new process. Its central design decision is **where a previous result may replace computation**. The receiving process must still establish the meaning of the program in its own world. It can reuse the result of translating a particular checked Mid program to a particular native target. The two operations have different dependencies, lifetimes and trust requirements.

## Three objects with different lifetimes

It is helpful to give the three representations precise meanings before looking at a measurement.

- A **portable application image** records the reachable Lisp world, including portable code and the identity of the application entry. It can be transported to a receiving world. External services have to be supplied there.
- A **native product** is a stored sequence of executable bytes associated with a particular input to the target compiler and a deployment identity. It is valid only under that deployment's assumptions.
- A **linked window** is a live capability held by one process. It permits a synchronous call to one of the compiled functions with a bounded array of words. A group of language owners can hold partitions of one linked image.

A host process can read the same image twice and obtain two separate worlds. It can also use one native product to open two independent libraries. An existing window may be executing a function that has since been redefined. The receiver must preserve the old function object's behavior for as long as a Lisp reference keeps it alive. Removing a file from the product directory must not revoke a live call. The ownership rules in [[Projects/2026/12/16/PROJECT REPORT - CTK-CL-PERF-03 - Grouping native code without merging Lisp object lifetimes|CTK-CL-PERF-03]] continue to apply.

```text
portable Lisp image                 trusted product directory
        │                                        │
        ▼                                        │
reconstruct the world                             │
validate code and descriptors                     │
install current definitions                       │
choose groups, lower and optimize Mid             │
        │                                        │
        ▼                                        │
check native window input                         │
derive deployment and content identity ──lookup───┘
        │                               │
      miss                             hit
        │                               │
prepare target                    validate record
verify and assemble               copy the payload
        │                               │
        └───────────────┬───────────────┘
                        ▼
        open private image, verify descriptor
                        │
         publish an admitted miss, if any
                        │
           give the owners their windows
                        │
              explicitly start the app
```

A stored product cannot supply a session's symbol bindings, a callback registered by the host or a remembered native stack. It does not decide which functions are worth compiling. Those choices are made on the path to the lookup.

## A linker as the point of composition

An ordinary native deployment supplies `nativeWindow` to `native`. The window linker takes a Mid program and the ordered frame widths, then returns a handle. The stored variant implements the same operation as `store.link`. This lets a deployment add reuse to an existing application policy without changing each source pass or embedding storage settings in the application image.

```ts
import { native, onInstall, restore } from '@go-go-golems/ctk-common-lisp'
import { windowStore } from '@go-go-golems/ctk-run/window'

function openApplication(bytes: Uint8Array, directory: string,
                         build: string, capacityBytes: number) {
  const store = windowStore(directory, build, capacityBytes)
  const compiler = native(store.link)
  const policy = onInstall(compiler)
    .when(unit => unit.file === 'application.lisp')
    .groupBy(unit => unit.file)

  const before = store.describe()
  const app = restore(bytes, receiver => receiver.use(policy))
  return { app, store, before }
}
```

This input is a compatible application image whose selected code comes from `application.lisp`. The host has already provided a dedicated, trusted directory, a deployment build identifier and a byte budget. An image that needs host services must also reinstall them in the configuration callback. Restoration prepares the application. `app.start(...args)` invokes the entry. The caller owns `app.close()` and must close it after the last use.

A caller can also configure the compiler before supplying it to the installation plan. The following example composes the current Mid plan with the private frame budget studied in [[Projects/2026/12/16/PROJECT REPORT - CTK-CL-PERF-04 - Compiling recursive Lisp calls with precise runtime reentry|CTK-CL-PERF-04]]. The same policy could be composed with a different admission predicate.

```ts
const target = native(store.link)
  .stack(65536 / BigInt64Array.BYTES_PER_ELEMENT)

const selected = onInstall(target)
  .when(span => span.file.startsWith('/sample/'))
  .groupBy(span => span.file)

const choices = selected.describe()
const help = target.help()
const products = store.describe()
```

Inspection returns settings and current counters. It does not call a predicate to populate a report, compile a program or scan the product directory. `hits`, `absent` and `invalid` describe lookup outcomes. `published` counts new completed records. `skipped` counts declined admissions. A successful application call with no hit can be the result of a successful recompilation. The counters distinguish these cases.

## What constitutes the same target request?

A filename or a function name cannot identify a reusable library. A macro can change the code generated for a source form whose own text is unchanged. A caller can change its memory layout without changing a name. A different target or runtime convention may require a different binary for the same arithmetic.

The key is calculated in `packages/run/src/native/window-store.ts` by combining a structured contract and the existing Mid serialization. The following expression summarizes the inputs. The implementation uses an ordered JSON encoding for the contract and appends `writeMid(unit.module, unit.ir)` to the hash.

```text
contract = [
    format version,
    deployment build identifier,
    digest of runtime.h and window.c,
    host platform and target,
    verification and vectorization settings,
    program features,
    ordered function widths
]
key = SHA256(encode(contract) followed by serialized Mid)
```

The Mid serialization includes the actual instructions and their operands, the function and export metadata, types, blocks, attributes and control flow. An integer constant embedded in generated code contributes to the request. The width vector associates each function index with the amount of storage it can access. Sorting it would destroy that association. A plan callback that produces precisely the same target input need not change the key solely because a different JavaScript function constructed it.

The host is responsible for the deployment build identifier. The digest of two runtime files distinguishes changes to that portion of the implementation. It cannot describe every compiler binary, external tool, platform configuration or application convention. When those assumptions change, the deployment must use a corresponding build identity. The integrated test explicitly changes this value while holding the source and saved image fixed. Both groups then require fresh products.

There are simpler keys with different consequences. Using the hash of the entire portable image would invalidate the code for every unrelated group on any image edit. Using only the source digest omits compilation dependencies and layout. A lookup before Mid construction could skip more work, but it would have to represent and validate the facts that the receiver currently derives while preparing the program. The late lookup uses the concrete target input, whose structure the compiler already knows how to serialize and check.

## Publication and the executable boundary

The implementation is for owner-controlled Linux deployments with procfs. The directory is an absolute path and must be private to the effective user. The deployment controls its parent directories, mounts and writers. It is kept outside the filesystem presented to a Lisp application. The product contains native instructions. The digest checks content consistency. It provides no authentication of a writer who can also construct new records. The deployment has to establish that trust independently.

A completed record has a hexadecimal name derived from the key, followed by `.window`. Its contents are the 32-byte SHA-256 digest over the expected key and payload followed by the executable payload itself. The additional digest binds the bytes to the expected record. It also permits the receiver to detect a truncated or incorrectly associated file before loading it.

The reader holds an open descriptor for the checked directory throughout the operation. It verifies that the record is a private regular file with a single link and a size within the requested budget. It reads the complete record and validates the digest. It writes the verified bytes to a fresh private loader location. This gives each linked instance a distinct lifetime even if an administrator later removes or replaces the stored product. The native descriptor still has to match the ordered widths at open.

The writer uses one exclusive staging file, `.window.pending`, while accounting for the logical sizes of completed records and admitting a new one. A complete publication renames the staged file into place. If another writer owns the stage or the product would exceed capacity, the process can still use its freshly linked code. An interrupted writer can leave a pending file. Existing completed products remain readable. Clearing the interrupted stage is an administrative operation performed once the owner has stopped writers.

`store.evict()` uses the same exclusion mechanism and applies to the dedicated directory across build identities. It can report the number of logical bytes removed. An open library remains in the hands of its window owners. Disk budget and live executable bytes therefore require separate accounting.

## An edit that recompiles the consumer but reuses its product

The application used to test invalidation consists of a package, a macro provider, an ordinary helper, a consumer and a file independent of both providers. ASDF declares the dependencies explicitly. In simplified form the definitions are as follows.

```lisp
(defmacro advance (x) `(+ ,x 1))
(defun adjust (x) (+ x 1))
(incf *loaded*)
(defun answer () (adjust (advance 40)))
(defun independent () 7)
```

The builder saves the application and retains the original function object for `ANSWER`. It then requests an unchanged build and edits each provider in turn. Each edit restores the previous file timestamp after changing the contents. The test therefore requires a change detector that considers the contents.

The consumers receive independent images of each generation and select the helper, consumer and independent definition for native installation. Their common product directory holds successful publications from previous runs.

| Generation | Files compiled by ASDF | Native product misses on first launch | Current answer | Held original answer in builder | Load count |
|---|---|---|---:|---:|---:|
| Initial | package, macro, helper, consumer, independent | helper, consumer, independent | 42 | — | 1 |
| Unchanged build | none | same saved image, all hits | 42 | 42 | 1 |
| Expansion now adds 2 | macro, consumer | consumer | 43 | 42 | 2 |
| Helper now adds 3 | helper, consumer | helper | 45 | 44 | 3 |

The initial macro expansion contains an addition of one to 40. The helper adds one more, so `ANSWER` returns 42. After editing the macro, new expansions add two. The recompiled consumer now returns 43. The retained consumer still contains the original expansion and returns 42.

The second edit changes `ADJUST` to add three. Its new implementation has a different target program. ASDF also recompiles the consumer under its dependency rules. This recompilation produces the same consuming code at the link boundary because the helper remains a live call. The result through the current name is 45. The original held consumer uses its old expansion and the new helper, so it returns 44. In both architectures the consumer's native product was reusable for this edit.

The example exposes three kinds of dependence which are easy to conflate.

1. The ASDF operation selects source files to rebuild according to the system graph.
2. The compiler fixes the expansion of a macro when compiling a particular consumer.
3. The runtime resolves an ordinary call according to the current function binding, subject to the guards of any chosen specialization.

If substitution embeds a helper operation into generated code, the current binding still has to satisfy the guard. In the separate scalar application the controller replaces the helper after installation and checks both the previously selected object and the new computation. The old callable returns five for arguments one and two. The edited loop at three iterations returns 21. A product hit alone cannot authorize the old arithmetic.

A second correctness test changes the order in which two host services are registered. The receiver's intended service supplies 50 in place of the producer's 40. An unrelated service would supply −1. Two entry calls in the new process return 52 and 54. This verifies the binding to the receiver's service and the shared state of the restored closures in the same application.

## Defining a launch measurement

The controller starts each consumer as a separate process. One producer creates a portable image for the workload. Another process populates the directory used for warm launches. The four measured policies rotate through all four order positions.

- **VM** reconstructs the saved programs and runs the entry using bytecode.
- **Ordinary native** compiles the selected groups on every launch.
- **Publishing** uses the same selected groups and starts with its own empty product directory.
- **Warm** starts a new process and finds products in a previously populated directory.

All four read the same saved input in a rotation. The worker checks the image digest, execution results, number of linked groups and actual lookup outcomes. A warm launch makes no claim that the operating system's filesystem cache is cold. The process is fresh and the product is present. Those are the two controlled properties.

The principal interval starts in the parent immediately before process creation and ends when the parent receives the first answer line. This includes startup, module loading, file reads, restoration and the first call. A narrower restoration interval begins after reading the portable image. A second call measures an already initialized application. A single second response alone cannot establish sustained throughput. Peak resident memory is the process high-water mark and can include checks that execute after the first answer.

### Two workloads on the same timing host

In the scalar workload a single native group contains the selected arithmetic functions. In the ASDF workload the receiver reconstructs a larger number of definitions but selects just three small target groups. The table shows the first rotation set in `r10778`. The product sizes include the digest. A populated directory represents existing storage, so its displayed bytes do not imply the receiver wrote them again.

| Workload and installation | Restore ms | Launch through first answer ms | Peak resident MiB | Product bytes |
|---|---:|---:|---:|---:|
| Scalar VM | 201.5 | 902.3 | 143.4 | 0 |
| Scalar ordinary | 1,283.2 | 1,958.6 | 200.1 | 0 |
| Scalar publishing | 1,281.6 | 1,961.2 | 201.3 | 56,136 |
| Scalar warm | 701.1 | 1,388.3 | 188.3 | 56,136 |
| ASDF VM | 1,007.5 | 1,649.0 | 292.3 | 0 |
| ASDF ordinary | 1,227.8 | 1,871.6 | 294.7 | 0 |
| ASDF publishing | 1,226.0 | 1,872.9 | 295.2 | 41,424 |
| ASDF warm | 1,182.3 | 1,838.0 | 292.0 | 41,424 |

Comparisons are paired by rotation. For the scalar entry the saving against ordinary native installation was 570.3 ms at the median. The ASDF saving was much smaller, 37.8 ms, with one loss in the four pairs. A repeat provided a check on the direction of the smaller effect.

The second request, `r10796`, followed the change which also checks a final directory symlink when the supplied path has trailing separators. Both experiments used plain private directory names. Each run built its own source image and the host load differed. The two sets of observations therefore remain separate.

| Application | VM launch ms | Ordinary native ms | Publishing ms | Warm ms | Paired warm saving ms |
|---|---:|---:|---:|---:|---:|
| Scalar | 829.6 | 1,656.9 | 1,693.4 | 1,264.1 | 395.8 [360.5, 401.4] |
| ASDF | 1,613.3 | 1,831.7 | 1,842.1 | 1,755.5 | 78.5 [50.9, 88.7] |

The paired warm savings in the last column are medians followed by the observed range. Both applications benefited in all four pairs of the second run relative to ordinary native installation. A separate comparison against the VM favored the VM in all pairs. The median differences against warm native installation were 439.0 ms for the scalar workload and 146.4 ms for the ASDF workload.

The second scalar call in this repeat took 18.70 ms in the VM and 0.090 ms in the warm native deployment. This is a reason to measure repeated calls when choosing a policy for a service. The ASDF entry performs little arithmetic and its native second call was still slower. The same product interface can be available in both cases while the application makes different choices.

## Locating the time a hit cannot save

A separate profile worker records the number of stage visits and the time spent in those stages. Each cell below shows visits followed by milliseconds of exclusive time. These profiles come from the first experiment. They are diagnostic runs, excluded from the launch medians.

| Stage | Scalar ordinary | Scalar warm | ASDF ordinary | ASDF warm |
|---|---:|---:|---:|---:|
| bytecode | 40 / 4.5 | 40 / 4.7 | 1,045 / 117.5 | 1,045 / 125.8 |
| cl.verify-bytecode | 40 / 22.2 | 40 / 23.6 | 1,045 / 136.7 | 1,045 / 155.9 |
| allocate+emit | 1 / 303.1 | 0 | 3 / 20.7 | 0 |
| window.assemble | 1 / 24.8 | 0 | 3 / 37.8 | 0 |
| window.key | 0 | 1 / 20.5 | 0 | 3 / 2.1 |
| window.lookup | 0 | 1 / 0.64 | 0 | 3 / 0.70 |
| window.loader | 1 / 81.0 | 1 / 92.7 | 1 / 78.7 | 1 / 79.5 |
| window.open | 1 / 0.11 | 1 / 0.11 | 3 / 0.30 | 3 / 0.32 |

For the scalar application a hit removes the target allocation and emission stage as well as assembly. The receiver still reconstructs and checks forty bytecode programs. It constructs the selected Mid program, derives the key and builds the Node loader on its first use. The time to copy the completed stored product is small in this profile.

For the ASDF application there are 1,045 bytecode construction and verification visits on both paths. The savings available by omitting target work are now much smaller relative to the cost of reconstructing all those programs. This explains why counting hits without measuring the stages skipped gives an incomplete account of launch cost. A product for a very small group can hit on every run and save little useful time.

The profiling worker checks that a miss performs the expected target and assembly work and that a hit omits both. It also checks that each group is opened. An implementation which simply declined all preparation would be distinguishable from genuine reuse even if it produced the correct first answer on the VM.

## When should the deployment publish?

There are two economically different ways to populate the store. A useful launch can publish the code it needed anyway. Alternatively, a deployment can schedule a dedicated process solely to prepare products for later consumers. The first case charges the incremental publication work to the decision. The second charges the whole separate process.

```text
gain = median over pairs of (ordinary launch − warm launch)
if gain is positive:
    extra = max(0, median over pairs of (publishing − ordinary))
    launches including a useful first publisher = 1 + ceiling(extra / gain)
    later launches after a dedicated publisher = ceiling(publisher process time / gain)
```

For the second rotation set, the additional publication costs were 49.1 ms for scalar and 15.6 ms for ASDF. In this calculation the second launch covers that increment for both workloads. A dedicated publisher instead took 1,726.8 ms for scalar and 1,934.0 ms for ASDF. The corresponding estimates are five and 25 later launches. In the first rotation the same calculation for ASDF gave 53 launches. These are sensitivity estimates for the measured inputs. They assume that the same code is reused on subsequent launches and that capacity, edits and toolchain upgrades do not invalidate it.

A deployment should first decide whether its expected execution after launch warrants native installation. If the answer is yes, it can examine how much work is spent in the target stages, how often an unchanged target input returns, and whether the directory can be kept private for a sufficiently long period. A command that will run once can choose the VM and avoid the native preparation cost altogether. An application that has a useful first native launch can publish during that launch. There is little support in this experiment for a separate universal warming step.

## Independent checks and reproduction

The Run tests cover changes in build identity, target features, ordered widths, exports and code, along with altered records, incomplete publication, directory ownership, budget limits and eviction with a live handle. The hardened deployment test `r10784` passed 23 selected items, including 33 Run tests per toolkit setting on each architecture. Checkpoint `r10798` repeated the 21 Run items without the ticket's local links.

The integration work also tested a second compiler. CTK-CL-PERF-07 lowered two decision graphs from the ordered matcher into one Mid module. Each graph received its own local window. A second open used a stored product. Eviction removed the completed file, yet the surviving owners of both openings could still evaluate all four inputs after a sibling closed. The result places the store and window lifetime in the Run package. There is no need for a Lisp object model in the shared linker.

The following source files locate the major decisions.

- `apps/common-lisp/src/world/session.ts` and `image.ts` reconstruct a receiver and make starting the named entry a separate operation.
- `apps/common-lisp/src/world/backend.ts` and `native.ts` decide admission, group the selected definitions and lower them to checked code.
- `packages/run/src/window.ts` owns the local ranges and final release of a shared executable.
- `packages/run/src/native/window-image.ts` implements the input check, target preparation and fresh open. `window-store.ts` owns the content identity, lookup, admission and eviction.
- `packages/mid/src/serial.ts` supplies the serialization and `packages/run/test/window.test.ts` contains the independent runtime checks.

Read the stored measurements from the repository root. Each invocation checks the complete set of orders, observable results and profiling counts for a single revision.

```sh
ticket=ttmp/2026/12/16/CTK-CL-PERF-06--persistent-native-code-and-fast-lisp-application-startup
python3 -B "$ticket/scripts/03-summary.py" "$ticket/sources/perf06-products.jsonl"
python3 -B "$ticket/scripts/03-summary.py" "$ticket/sources/perf06-repeat.jsonl"
```

The controller is `scripts/02-run.py` and its fresh process is `scripts/02-application.mjs`. The ASDF source is in `scripts/02-sample/`. The published records contain the exact observations and the input identities. The temporary executable directories were removed after the study. Repeating the experiment constructs a new image and new local products under the same explicit ownership rules.
