---
Title: Reusing checked native code across fresh Common Lisp deployments
Ticket: CTK-CL-PERF-06
Status: active
Topics:
    - backend
    - tooling
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://packages/run/src/native/window-image.ts
      Note: Verifier and descriptor checks
    - Path: repo://packages/run/src/native/window-store.ts
      Note: Identity and trusted private storage
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-06--persistent-native-code-and-fast-lisp-application-startup/scripts/02-application.mjs
      Note: Receiving process, ASDF edits and measurements
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-06--persistent-native-code-and-fast-lisp-application-startup/scripts/02-run.py
      Note: Fresh processes and independent checks
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-06--persistent-native-code-and-fast-lisp-application-startup/scripts/03-summary.py
      Note: Rotations and paired reduction
ExternalSources: []
Summary: Measured startup, ownership and dependency behavior of a bounded local compiler product store.
LastUpdated: 2026-12-16T11:44:54.593077728-05:00
WhatFor: Decide whether to preserve target code for a selected native deployment.
WhenToUse: Before configuring local native deployment or interpreting a warm restore.
---

# Reusing checked native code across fresh Common Lisp deployments

A Common Lisp image can restore an application's data, functions and lexical state without rereading its source. Calling its functions through a native backend still requires an executable handle in the receiving process. This chapter examines how much startup cost a trusted local copy of the generated code can remove. It separates the compilation of machine instructions from the construction of a live Lisp execution context.

## An installation with a reusable target

The saved image's authority extends to the Lisp definitions it carries. It has no authority to select a file for the operating system loader. The deployment owner configures an optional local store and decides which source files deserve native execution. The compiler supplies the exact program the native backend would otherwise compile.

```ts
import { native, onInstall, restore } from '@go-go-golems/ctk-common-lisp'
import { windowStore } from '@go-go-golems/ctk-run/window'

const products = windowStore(privateDirectory, deploymentBuildId, byteBudget)
const policy = onInstall(native(products.link))
  .when(unit => unit.file === 'application.lisp')
  .groupBy(unit => unit.file)

const app = restore(portableImage, s => s.use(policy))
try {
  const installed = products.describe()
  const result = app.start(app.world.heap.integer(256n))
} finally {
  app.close()
}
```

The same store can link a Run program directly with `products.link(program, widths)`. The linking operation borrows no data beyond the call. Each returned window has its own handle and an explicit `close` operation. Grouping retains the lifetime policy described in [the compilation unit study](../../CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/reference/01-choosing-and-measuring-the-native-preparation-unit.md). Removing a product through `products.evict()` cannot close an installed library. The caller must still release every owner.

### Where the compiler can omit work

[Image restoration](../../../../../../apps/common-lisp/src/world/image.ts) reconstructs each pool from portable Core. It validates the literal identities, function numbers, captures and indirect-cell obligations. It constructs the verified bytecode for each pool. [Installation](../../../../../../apps/common-lisp/src/world/backend.ts) selects programs, reconstructs current linkage and derives a group of native entry points. The group is lowered and optimized before it reaches Run. The store operates at that boundary.

```text
Application image
   -> restore arena, recreate and verify bytecode
   -> install definitions, rebuild current guards and frame transfers
   -> select groups, lower, optimize Mid
   -> verify incoming Run window and derive key
       hit  -> check record and copy product
       miss -> prepare native target, verify again, assemble
   -> open private copy, validate descriptor
   -> publish a completed miss if admitted
   -> hand out independent leases
   -> explicit start
```

A hit still pays the cost of reconstructing the frontend representation, verifying the input and building the process's Node-API loader on first use. The target compiler and assembler do not run for that group. The input proof remains mandatory even when the same program was previously checked. Each new generation saved after target preparation has also passed the proof on the transformed program and the native descriptor check.

### Establishing identity

The product's identity is a SHA-256 digest over the following inputs in sequence.

1. A fixed format revision and deployment build ID. The deployment owner is responsible for changing the ID when compiler, toolchain, application ABI, layout or runtime conventions change.
2. A digest of the actual Run loader and runtime descriptor header, the host platform and native target.
3. The target's fixed verification and vectorization choices, feature record and ordered word counts.
4. The complete [Mid serialization](../../../../../../packages/mid/src/serial.ts) of the checked module and IR. This includes the module's exports, function metadata, typed block arguments, values, instruction attributes, operands and control edges.

The first three items form one JSON array. The fourth is the existing Mid text. A widened frame or a different embedded integer changes the request. A changed compiler strategy that produces the same checked target input may reuse a product. The policy never hashes a JavaScript callback. The receiving world constructs its own facts. In particular, the proof of an eligible arithmetic call is checked against the current binding, including changes made after installation.

This choice permits repeated products across unrelated source edits. It costs one serialization and hash of a real target input. Looking up a whole application by its image digest would be simpler if every edit invalidated every target. The provider change below shows why that assumption is too broad.

### Establishing trust

[The product implementation](../../../../../../packages/run/src/native/window-store.ts) accepts a dedicated absolute directory on Linux with procfs. The current effective user owns it and no other user or group may access it. The deployment controls its ancestors, mounts, compiler and writers. Keep that directory outside the Lisp filesystem. Someone who can publish arbitrary native instructions into the directory already has authority over this process. A digest cannot establish the origin of those instructions.

The key is encoded as a hexadecimal filename with a `.window` suffix. The complete record contains a 32-byte digest over the expected key and executable payload, then that payload. Digest verification rejects truncated records, changed contents and intact records moved under different keys. The reader opens a private, regular file without following symbolic links, checks its owner and link count, checks its size against the configured byte budget and reads exactly that many bytes. It writes a verified payload into a fresh private loader directory. The operating system can retain an unlinked library as long as an old handle exists. Every open therefore has a unique library name.

A single `.window.pending` file is created exclusively. Its owner checks the sum of logical product sizes and admits only a completed record that fits. Closing it and renaming it onto the final name publishes the product atomically. If another publisher is active or capacity would be exceeded, the new process still runs the code it has just built. A killed publisher can leave a pending file. It can be removed when the deployment owner has stopped all writers. Readers use completed records only. Eviction uses the same exclusive name, returning the number of logical bytes removed or `undefined` if busy. The budget covers committed record lengths. It does not bound the source compiler's temporary storage, mapped process pages or filesystem allocation units.

## What happens to a live definition after an edit?

The [pinned ASDF application](../scripts/02-sample/sample.asd) has five files. One establishes a package and a counter. The second defines an expansion. The third defines a runtime helper. A consumer uses both and increments the counter when loaded. The last defines an independent operation.

```lisp
(defmacro advance (x) `(+ ,x 1))
(defun adjust (x) (+ x 1))
(incf *loaded*)
(defun answer () (adjust (advance 40)))
(defun independent () 7)
```

The build process saves the initial application, retains the original `answer` function across two edits, and invokes the ASDF planner again with unchanged timestamps after each text change. It saves both subsequent generations. Separate receiving processes launch each image with three selected native files and a common product directory. The worker reconnects the saved system with `Systems.resume()`. It checks that restoring and starting the application caused no ASDF action, and observes the saved load count.

| Generation | Files compiled by ASDF | Native product misses on first launch | Current answer | Held original answer in builder | Load count |
|---|---|---|---:|---:|---:|
| Initial | package, macro, helper, consumer, independent | helper, consumer, independent | 42 | — | 1 |
| Unchanged build | none | same saved image, all hits | 42 | 42 | 1 |
| Expansion now adds 2 | macro, consumer | consumer | 43 | 42 | 2 |
| Helper now adds 3 | helper, consumer | helper | 45 | 44 | 3 |

The original consumer still adds one during macro expansion and now calls the new helper, so it computes 44. The new consumer computes 45. The helper edit caused a consumer recompile under the system dependency rules, yet the resulting consumer program was identical at the Run boundary. Both hosts observed a hit there. Repeating each launch gave three hits, with the expected live results. This distinction is central to the design. The native product cannot replace macro dependencies or the system planner.

The other correctness trials cover an additional registration-order change and a shared captured cell. The publisher's service supplied 40 and the receiver's service supplied 50. Two calls in the receiving process produced 52 and 54. An unrelated registered function would have supplied −1 if an old host number had been used. The scalar workload also redefined its helper after native installation. An old callable remained available through collection while the named consumer observed the replacement. See [x86-64](../sources/03-x64.txt), [AArch64](../sources/03-arm64.txt) and [the correctness verdict](../sources/03-deploy.txt).

## Measurement protocol

[The controller](../scripts/02-run.py) launches [one worker process](../scripts/02-application.mjs) per observation. Every policy uses the same verified image per workload within a run. The controller checks the image digest and expected answers. Separate processes create the original image and initially populate the shared product directory. The empty-store policy uses a new private directory each time. The policies rotate through every order position. The VM remains a practical alternative for short applications.

- **Restore** begins after reading the image. It includes verification, reconstruction, policy installation, target preparation when required and opening.
- **Launch through answer** begins before creating the receiving process. It ends when the controller reads the first answer line, including Node startup, imports, reading, restoration and the first Lisp call.
- **Peak resident memory** is the receiving process's reported high-water mark. It includes later verification work in that process. Live library bytes report file lengths at installation. These are distinct quantities.
- **Second call** executes in an already opened session. A single response can illustrate the difference between deployment and execution. It does not estimate steady throughput.
- **Profile workers** use toolkit instrumentation for stage counts and exclusive time. Each profile asserts that every linked group is opened and that the target and assembly stages run exactly once per miss. These workers are excluded from the latency medians.

A warm result means a new process finds a populated local store. Filesystem caches may already contain either the source or product. No experiment evicts kernel pages. Both deployment styles need ordinary system tooling for the Node loader.

## Interpreting a first pass on uu

The [first rotation](../sources/04-time.txt) measured revision `3db8eab+` with Node v24.18.0 on x86-64. The measured interval lasted 104 seconds on CPU 11. [Other processors](../sources/perf06-products.state.txt) in its group were active 2.7–5.2% of that interval. We retained [all 49 worker records](../sources/perf06-products.jsonl), including builders, separate publishers, structural tests, profiler workers and provider edits. The [reduction](../sources/perf06-products.tsv) reads all four paired latency observations per workload.

The table reports medians. The ordinary native policy links everything selected on restore. A publishing launch starts from an empty store. A warm launch opens a product generated by another process.

| Workload and installation | Restore ms | Launch through first answer ms | Peak resident MiB | Added product bytes |
|---|---:|---:|---:|---:|
| Scalar VM | 201.5 | 902.3 | 143.4 | 0 |
| Scalar ordinary | 1,283.2 | 1,958.6 | 200.1 | 0 |
| Scalar publishing | 1,281.6 | 1,961.2 | 201.3 | 56,136 |
| Scalar warm | 701.1 | 1,388.3 | 188.3 | 56,136 |
| ASDF VM | 1,007.5 | 1,649.0 | 292.3 | 0 |
| ASDF ordinary | 1,227.8 | 1,871.6 | 294.7 | 0 |
| ASDF publishing | 1,226.0 | 1,872.9 | 295.2 | 41,424 |
| ASDF warm | 1,182.3 | 1,838.0 | 292.0 | 41,424 |

The scalar application has one native group and a 347,145 byte portable image. The ASDF system has three small linked groups and a 4,517,239 byte portable image. After its first changed provider the ASDF product directory occupied 55,232 bytes. After its second change it occupied 69,040 bytes. The store had retained two superseded products. Only three libraries totaling 41,328 bytes were installed in the latest process. All active handles were released when it closed.

Subtracting a trial's ordinary launch from the warm launch in the same rotation gives a paired difference. Computing the median of these differences keeps the trials matched. It can yield a different value than subtracting the medians in the table. Scalar launch saved 570.3 ms at the paired median, ranging from 525.9 to 941.4 ms saved. Peak resident memory dropped by 11.6 MiB at the paired median. The ASDF launch saved 37.8 ms at the paired median. Three trials saved time and one cost 17.3 ms more. Both applications reached the first answer sooner under the VM in every pair. The scalar delay compared with the VM was 458.5 ms for warm deployment at the paired median. The corresponding delay on the ASDF system was 190.4 ms.

The scalar second response took about 0.087 ms with the populated store, 0.086 ms with ordinary native preparation and 21.85 ms with the VM. The ASDF entry performed a small amount of arithmetic, and the VM completed its second response in 0.13 ms against 0.31 ms with a populated store. This entry on its own offers little reason to install native code. Treat these observations as responses under this launch protocol. The [throughput study](../../CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/reference/01-choosing-and-measuring-the-native-preparation-unit.md) uses repeated batches.

### What work remains on a hit?

A single instrumented launch for each policy provides the following stage counts and exclusive milliseconds. Wrapper stages exclude their instrumented children. In particular `window.target` alone cannot describe the full cost of backend work.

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

The grouped scalar compiler eliminates expensive target work. Its warm process still spends time reconstructing the eight selected programs and optimizing Mid. The ASDF application reconstructs and verifies more than a thousand programs, then selects only three small groups for target preparation. The second workload has a much smaller opportunity at this boundary. Saving bytecode as a second authoritative portable program is difficult to justify from this result. A receiving process would still have to verify it and check that it implements the saved Core. The existing verified derivation remains the supported path.

### When can an application recover the publication cost?

Two deployment procedures incur different costs. If the first useful launch publishes its code, its extra cost is the difference between an empty store and the ordinary native launch. If a separate process publishes before service begins, charge its entire measured process time to deployment. Define `gain` as ordinary launch time less warm launch time and use medians of paired differences.

```text
if gain > 0:
    additional = max(0, publishing_launch - ordinary_launch)
    launches_including_first_publisher = 1 + ceil(additional / gain)
    launches_after_separate_publisher = ceil(publisher_process_time / gain)
```

In the first scalar rotation the paired median publication increment was 2.8 ms and ranged from −328.5 to +68.1 ms. Its estimate is too noisy to interpret as an exact price. Even the largest positive publication increment was smaller than every observed launch saving. The model recovers the extra cost on the second useful launch. A separate 2,099.7 ms publisher requires four subsequent launches at the median benefit. Both scenarios share the original image build.

Under ASDF the first paired median publication increment was negative, with observations on both sides of zero. It does not establish that writing to the store is free. Dividing the separate 1,986.5 ms publisher by the paired median gain yields 53 launches. One warm trial lost time, so the estimate is sensitive to the selected sample. A second rotation tests whether even the direction is stable.

## Repeat on the final store

The [second timing request](../sources/06-time.txt) used `51bc85f+`. This revision checks a directory name with trailing separators against the final-component symlink rule. Both experiments used unadorned private directory names. [CPU 11's group](../sources/perf06-repeat.state.txt) had only 0.0–0.3% activity on other processors during the 93 seconds of measurement. Its load differed from the first run. Each run built a fresh portable image, so its digest differs between runs. The ASDF image here occupied 4,517,260 bytes. All variants in each paired rotation used the same image. Keep the [49 records](../sources/perf06-repeat.jsonl) and [second reduction](../sources/perf06-repeat.tsv) distinct from the first.

| Application | VM launch ms | Ordinary native ms | Publishing ms | Warm ms | Paired warm saving ms |
|---|---:|---:|---:|---:|---:|
| Scalar | 829.6 | 1,656.9 | 1,693.4 | 1,264.1 | 395.8 [360.5, 401.4] |
| ASDF | 1,613.3 | 1,831.7 | 1,842.1 | 1,755.5 | 78.5 [50.9, 88.7] |

Each saving is the paired median followed by the smallest and largest observation. The populated store reduced latency against ordinary native installation in all four pairs of both workloads. Scalar restoration alone saved 397.3 ms at the paired median. The ASDF system saved 81.3 ms. Scalar peak memory decreased by 16.0 MiB at the paired median. The ASDF peak difference spanned both directions. No consistent memory gain can be attributed to the store for this application.

The paired median publication costs on the second run were 49.1 ms for scalar and 15.6 ms for ASDF. A useful first publisher recovers its increment by the second launch in both estimates. The separate publisher took 1,726.8 ms for scalar and 1,934.0 ms for ASDF. This makes five later launches for scalar and 25 for ASDF at the measured median gains. The two ASDF estimates, 53 and 25, illustrate the uncertainty in extrapolating a small launch saving. These are cost calculations on the sampled applications. They do not establish a universal admission threshold.

The VM was faster to the first response in all pairs, by median margins of 439.0 ms and 146.4 ms against warm native installation. The scalar application's second operation took 18.70 ms on the VM and 0.090 ms under warm native installation. The deployment decision therefore depends on how much useful work follows launch. On ASDF the selected entry still took longer under native installation. Omit that selection for this particular short job. For an independently justified native workload, publishing the product during useful installation is preferable to scheduling a separate warm-up solely on the basis of these measurements.

## Decision and remaining questions

Keep the ordinary link and the default VM policy unchanged. Use the store for a trusted, repeated native deployment with demonstrated target preparation cost and long enough retention to reuse products. The application can choose its policy per source group without adding a storage concept to a pass, frame or function cell. Failed or unavailable publication due to the configured budget leaves a normal compiled image available to that caller.

For the next review, measure the remaining input reconstruction and Mid planning before moving lookup earlier. An earlier hit needs an explicit record of the assumptions that the receiving world would otherwise check. The current store is deliberately unable to inject bytecode, restore an old closure, or replace the ASDF planner. A versioned bytecode section, a separately distributed Node loader and remote product sharing each require a distinct decision about trust and validation.

## Reproducing the experiment

Use a clean dedicated deployment build, the repository's routed Gate and the [ticket's configuration](../gate/51-products.ts). The example shows the final revision's worktree. The two named timing results came from separate commits. The directory name in these commands is a checkout path.

```sh
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-06--persistent-native-code-and-fast-lisp-application-startup/gate
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base c7b7d82 --suites cl/product-launch,test/packages/run,typecheck/packages/run
PATH="/tmp/ctk-perf06-products/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-perf06-products/ttmp/2026/12/16/CTK-CL-PERF-06--persistent-native-code-and-fast-lisp-application-startup/sources tools/bench/uu.sh perf06-repeat
npm run -s gate -- unlink 51-products.local.ts && npm run -s gate -- unlink 50-probe.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base c7b7d82 --suites test/packages/run,typecheck/packages/run
python3 ttmp/2026/12/16/CTK-CL-PERF-06--persistent-native-code-and-fast-lisp-application-startup/scripts/03-summary.py ttmp/2026/12/16/CTK-CL-PERF-06--persistent-native-code-and-fast-lisp-application-startup/sources/perf06-repeat.jsonl > ttmp/2026/12/16/CTK-CL-PERF-06--persistent-native-code-and-fast-lisp-application-startup/sources/perf06-repeat.tsv
```

Gate fetches the pinned source distribution. The [ASDF graph](../scripts/02-sample/sample.asd) and [source fixture](../../CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/03-workload.lisp) belong to the repository. The controller creates private temporary directories for each study. It removes the product stores and portable images after the run. No executable product is part of this ticket. The [reducer](../scripts/03-summary.py) also accepts the preserved JSONL directly. The two different build identities require separate invocations.

The [final deployment test](../sources/05-hardening.txt) passed 23 selected items on both architectures, with all 33 Run cases in each mode on each architecture. The [narrowed checkpoint](../sources/07-checkpoint.txt) repeated the 21 Run items after removing the ticket links. The coordinator owns the broader integration verdict.
