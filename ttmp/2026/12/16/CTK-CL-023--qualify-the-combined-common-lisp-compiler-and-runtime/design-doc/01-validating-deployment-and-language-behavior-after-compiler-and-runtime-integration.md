---
Title: Validating deployment and language behavior after compiler and runtime integration
Ticket: CTK-CL-023
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/machine.ts
      Note: Coordinate activation and recovery
    - Path: repo://apps/common-lisp/src/world/native.ts
      Note: Observe native graph selection and execution
    - Path: repo://apps/common-lisp/src/world/session.ts
      Note: Load and restore a receiving session
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/12-candidate.sh
      Note: Exercise installed applications and the upstream test operation
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/15-matrix.py
      Note: Regenerate and compare ordered results
    - Path: repo://ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/scripts/48-replay.sh
      Note: Select the inherited studies
ExternalSources: []
Summary: Joint qualification of compilation, execution, bounded storage, transport and deployment
LastUpdated: 2026-12-16T04:49:09.711874814-05:00
WhatFor: Establish the evidence for the combined Common Lisp application
WhenToUse: Before changing activation, recovery or compiler behavior and before making release claims
---

# Validating deployment and language behavior after compiler and runtime integration


## 1. Which compiler are we testing?

A compiler release describes an executable combination of components. Six independent branches have changed when code is compiled, which values can move through a file, when a compiler condition becomes visible, what happens near the heap limit, how a class of loops is lowered and which tests the build service will accept as evidence. The components meet inside a single call. A successful test on each branch gives a necessary observation about the branch and leaves the combined behavior to be examined.

The starting point in this worktree is `1e9ec88`. A direct Git comparison of `apps`, `packages`, `tools`, `.gate.d` and both root package manifests found no difference from `d088918`, the CL-018 candidate. The intervening changes were qualification records and investigation programs. Keep this revision fixed when comparing application outcomes. The [CL-018 candidate report](../../../15/CTK-CL-018--common-lisp-release-qualification/reference/92-release-decision-candidate-matrix-and-reproducible-evidence.md) explains which questions can be answered with those records.

The first objective is a reproducible qualification of the combined compiler. The second objective is a test of the architecture. A user should be able to select a compiler backend, change *when* it is installed, choose a pass plan, observe a generated program and apply the ordinary error handling protocol without implementing a second runtime. The test in section 5 exercises those controls together.

### Supported domain

The evidence applies to the private Common Lisp application in this workspace, with the repository's own library, synchronous runtime, program and artifact formats, installed host capabilities and the source applications named in the test catalogue. Include its VM, and the native backend using the existing window interface on x86-64 Linux and AArch64 Linux. Exercise the ordinary compilation checks with the repository's checking option disabled and enabled. Run the ordered language tests under the same profile and deterministic generator state as the reference study. The two dimensions are recorded independently.

Use trusted source files, compiled files and images from the tested implementations. The ordinary decoder still validates the format, bounds, references and other structural invariants before installing data. A well-formed program can execute initialization code. Its deployment requires the same decision to trust its behavior as loading the corresponding source. Keep host capabilities scoped to the supplied file directory or the specific host test. Production credentials, external services and untrusted language evaluation are outside the exercise.

For the bounded-memory tests use a finite Lisp heap that can initialize the world, install the chosen program and hold the specified recovery protocol. The experiment makes an actual ordinary allocation exhaust the available Lisp words. The capacity argument applies to the Lisp arena. Native mappings, host heap pressure and operating-system process limits are measured separately. There is no assumption that every arbitrary handler will fit in the allowance. Use the measured handler, cleanup, restart and repeated-allocation paths, and preserve the existing evidence for the hard limit.

The project can support more language forms than those used by the new optimization. A loop is eligible for a private whole-function attempt only where the verified control flow, packet shapes, direct lexical storage and primitive choices meet CL-022's proof. Ordinary bytecode and generated services remain available for general calls and effects. A decision to use an ineligible loop in an application is an ordinary compilation choice.

### Inputs to the integration

| Work | Implementation to review | Independent observation | New integration question |
| --- | --- | --- | --- |
| [CL-019 recovery](../../CTK-CL-019--recoverable-common-lisp-heap-pressure/index.md) | `conditions.ts`, `heap.ts`, `machine.ts`, `reader.ts`, `session.ts` | Near-full allocations, debugger, cleanup, restart and hard-limit cases, with demand measured in words | Will a restored world preserve its receiver's bounded recovery state across entry, compilation and collection? |
| [CL-020 data](../../CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/index.md) | `characters.ts`, `printer.ts`, `pretty-layout.ts`, `readtable.ts` and readers of lexical case | 57,064 finite float comparisons on each host and 6,747 earlier language tests in each x64 engine | Can output produced in one process be read as the same data when generated code uses it? |
| [CL-021 diagnostics](../../CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/index.md) | `conditions.ts`, `resolve.ts` and `environment.ts` | A strict ASDF build, macro-local handling and a live handler around invalid input | Does memory recovery or a nested compiler call interfere with the caller's diagnostic boundary? |
| [RET6 activation](../../CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/index.md) | `backend.ts`, `machine.ts` and deployment through `session.ts` | Eager and deferred compilation of one saved ASDF world, including recursive transitions | Does the choice on a new frame change an interrupted caller or its cleanup? |
| [CL-022 control](../../CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/index.md) | `native-loop.ts`, `native-sites.ts`, `native-mid.ts` and the entry transfer | All eleven loop tests passed in both modes on each host, with SBCL and independent sums for the applications | Does a changed binding, promotion or trace transfer control before any tentative state escapes? |
| [RET7 evidence](../../CTK-CL-RET7--review-compiler-evidence-and-declared-gate-inputs/index.md) | Gate's `cache.ts`, `inputs.ts`, `select.ts` and status attribution | The edited driver ran independently on both machines and a note-only edit reused both results | Does the release ledger describe this driver and this combination of compiler inputs? |

Treat the listed branches as sources of work in progress until the exact product tree is recorded. For example, the recovery branch has measured an overhead on direct host calls in a bounded world. Its reservation ownership experiment can change the implementation before the first combined run. Record that revision, its starting measurement and the decision to keep or reject it. The study itself should continue to use the same workload.

## 2. Read the source in execution order

Begin in [the application reference](../../../../../../apps/common-lisp/README.md). Open [the package entry point](../../../../../../apps/common-lisp/src/index.ts) for the author-facing API and then follow the files under `apps/common-lisp/src/world/`. The implementation uses host TypeScript, Lisp data in explicit heap words and generated programs in the existing compiler toolkit. Understanding one program requires keeping the following representations separate.

```text
text and stream settings
        │
        ▼
reader ────────────────► occurrences and Lisp words
                                  │
         live functions and       ▼
         compiler handlers ──► expansion and lexical resolution
                                  │
                                  ▼
                         Core, bindings and spans
                         │                     │
           compiled file │                     ▼
             and literals│             verified bytecode
                         │                     │
            fresh world ◄┘                     ▼
                                 installed pool and closures
                                         │             │
                   active handlers ◄─────┤             └──► backend work
                   allocation roots      │                     │
                                         ▼                     ▼
                                      frame ◄──── transfer plan and Mid
                                         │                     │
                                  VM step or request ◄── native function
                                         │
                                         ▼
                               result packet and output
```

A **word** holds one Lisp value or identity. An occurrence associates a value with where the reader saw it. The reader also depends on the package, readtable, numeric settings and stream mode. A source file that prints a value into a second input file requires agreement on those settings. For example, a conditional layout break can discard an ordinary separator. A space belonging to the token for a character is part of the value being written. CL-020 adds an operation to commit pending spaces at that token boundary. Column accounting and actual emission have to agree.

The **expander** executes macro functions. It can signal conditions, handle them, establish restarts and recursively invoke the compiler. The resolver assigns lexical bindings and produces the internal form consumed by the Core compiler. The Core representation describes lambdas, the ownership of variables and source locations. At this point the language still has distinct concepts such as multiple values and dynamic control. Any simplification that discards them needs explicit evidence about the context of use.

The application's **compiled file** transports the symbolic program and literal descriptions between worlds. `Session.compile` returns a `CompiledFile`. The file's `encode` method writes the transfer representation. `CompiledFile.decode` validates the receiving structure. `Session.load` visits the units in order. A prior visit can establish a package, binding or load-time value required for a later one. The receiver generates code appropriate to its own world.

An **image** saves a live world. The initialized cells, object identities, closures and program pools have already been established. `restore` reconnects them, including the platform interfaces supplied by the receiving caller. Repeating the source file's initializers during image restoration would repeat their effects. A test using a saved counter distinguishes these operations.

An **activation** is a call in progress. Each frame has arguments, lexical slots, an operand stack of result packets, a program counter and dynamic control state. An empty packet contains zero returned values. In a single-value context it contributes NIL. The machine can use the bytecode at the current PC or run a selected target until that target publishes a request for a service. The target must publish all values required at that point before a callback, condition or collection can inspect the state.

## 3. How the components compose

Start with a function that sums the offsets of the rows of a raster of width `w` with `n` rows. The first row starts at zero. Each successive row starts `w` cells later. A compiler can often remove a substantial cost by running the arithmetic and control inside one native invocation. It can do this only if an interrupted computation would have the same observable effect when the ordinary implementation starts again.

```lisp
(defun row-offsets (n w)
  (let ((total 0))
    (dotimes (i n total)
      (incf total (* i w)))))
```

For a nonnegative integer count, compute the result independently as `w × n × (n − 1) / 2`. The derivation pairs the first and last indices, the second and penultimate indices and so on. Each pair sums to `n − 1`. Adding the forward and reverse sequences counts every index twice, so the identity also covers odd values of `n`. Use exact integers in the test driver. A floating point calculation would make a poor reference near an arithmetic guard.

### Choosing a path for a definition

The simplest caller in TypeScript owns the session and closes it after use. A value read from one world is always interpreted using that world. In particular, the representation of an integer passed across the host interface is a heap word. Use `heap.integer` so a literal in the host language denotes the intended Lisp integer.

```ts
const session = new Session()
try {
  session.evaluate(definitions, "rows.lisp")
  const world = session.world
  const result = session.call(world.intern("ROW-OFFSETS"),
    world.heap.integer(4n), world.heap.integer(3n))
  // The sum is 0 + 3 + 6 + 9 = 18.
  console.log(result.map(x => printer(world).print(x)))
} finally {
  session.close()
}
```

The receiving session picks a deployment. The backend's methods build the compilation and observation policy. A callback in `specialize` runs when considering an eligible site. A callback in `observe` runs after the generated region publishes its request, before the machine performs the requested effect. The predicate of `onEntry` decides which activation can cause a link. These are three different points in the life of a function.

```ts
const choices: Specialization[] = []
const events: RegionEvent[] = []
const target = native(nativeWindow)
  .plan(mid.standard)
  .specialize(site => {
    choices.push(site)
    return allowLoops || site.kind !== "loop"
  })
  .observe(event => events.push(event))

const receiver = new Session()
receiver.use(onEntry(target).when(activation => activation.id !== 0))
try {
  receiver.load(CompiledFile.decode(bytes))
  const before = receiver.describe().native
  // Read before.linked and choices.length here, then submit the call.
} finally {
  receiver.close()
}
```

Use the application's exports in [src/index.ts](../../../../../../apps/common-lisp/src/index.ts) and the link in `@go-go-golems/ctk-run/window`. `mid` is the pass plan provider from `@go-go-golems/ctk-mid`. `describe()` reports state without making the first call. Where a graph for a single form is available, `target.extend(graph, world).stages().describe()` inspects registered work. Demanding `get('mid')` actually runs dependencies. Do not use an eager graph demand when measuring the effects of deferred entry.

The function at index zero executes the outer form. An installation policy that excludes it can load many forms without linking initializers. A later call may still need a whole compiled unit. The unit's executable and the activation using it have different lifetimes. Read [the deployment implementation](../../../../../../apps/common-lisp/src/world/backend.ts) together with [the machine](../../../../../../apps/common-lisp/src/world/machine.ts). A frame chooses an executable on entry. A recursive call may install one while an older frame is suspended. The old frame must keep its original choice. Rechecking a mutable unit field on every return would allow a partial invocation to change its execution mechanism.

### Evidence for a whole-function attempt

```text
 Core ───────► kernel ───────────────────┐
    │                                    │
    └─► bytecode ─► flow ─────────────► sites ──► transfers
                                           │          │
                                  verify   │          │
                                    └──►  Mid         │
                                           │          │
                                   native link        │
                                           └────┬─────┘
                                          executable
                                                │
                               resume → pack → invoke → publish
```

[Native.extend](../../../../../../apps/common-lisp/src/world/native.ts) adds these named graph stages. `flow` records which instruction successors are reachable, how many result packets are on the stack and which lexical bindings are active. `sites` maps active values to frame positions and chooses applicable transformations. `transfers` specifies which values the caller and callee exchange at each resumption. The Mid path verifies the maps and emits instructions. This arrangement keeps the Lisp proof local to the application. The existing Mid builder handles control flow, integer computation and optimization. It need not know how a Lisp handler or packet works.

[planLoop](../../../../../../apps/common-lisp/src/world/native-loop.ts) follows the verified graph. At each join it needs one consistent width for each incoming result packet and an unambiguous storage location for each direct variable. It accepts local jumps with a known destination and the required binding and packet state. An escaped variable, an effectful operation or an unknown call invalidates the proposed private execution. The ordinary path can implement those operations.

[emitLoop](../../../../../../apps/common-lisp/src/world/native-loop.ts) creates local scalar values inside the generated code. It guards the arguments, operator identities, arithmetic results and work limit. The attempt has a bounded number of backward jumps. Its current upper bound of `#x110000` covers a full character-code traversal in the CL-PPCRE workload. If an attempt cannot finish, the generic implementation can resume at the original entry because the tentative lexical writes are private. The first externally visible result of a successful attempt is the final packet. This design avoids a second procedure for reconstructing a partially optimized frame at every interior program counter. It also leaves performance on the table for expensive failures near the end.

## 4. Signals, ownership and recovery

### Where a compiler diagnostic becomes visible

A macro computing the width from a text field might call `parse-integer` and handle a parse failure by reading a supplied default. Its handler can leave the computation normally with a valid integer. The compiler should treat this as a successful expansion. Conversely, when a compiler condition reaches its caller, that caller needs accurate diagnostic accounting for the compilation.

Read the signal traversal in [conditions.ts](../../../../../../apps/common-lisp/src/world/conditions.ts), the compiler interface in [session.ts](../../../../../../apps/common-lisp/src/world/session.ts), and the independent [schema application](../../CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/scripts/02-schema.mjs). The boundary is the handler tail shared with the compiler's caller. Only reaching that tail makes the signal visible across the compilation boundary. The empty list is a legitimate tail. A local handler that transfers out earlier prevents that visit. Counting every signal at construction would turn an implementation detail of the macro into a failed build. Suppressing every signal during expansion would conceal actual compiler diagnostics. Retain both a locally recovered form and an escaping diagnostic in the qualification.

### Where recovery gets its memory

The finite-heap profile reserves room inside the configured limit. In CL-019 the measured delivery paths require a protected allowance of 44 Lisp words. Ordinary allocation fits below `maxWords − recoveryWords`. An allocation that would go past that boundary first gives collection a chance to free dead objects. The machine can deliver an already prepared storage condition to the active handlers. The physical word bound still applies during delivery.

```text
 outer drive begins
         │
         ▼                    ordinary allocation still too large
       armed ─────────────────────────────────────────────────────► delivering
         ▲                                                             │
         │                         selected exit reaches its owner     │
         │                                                             ▼
         └──────── live + two allowances fits after collection ◄──── eligible
```

During delivery, an attempted allocation may itself be part of handling the first failure. The machine identifies the transfer selected by that delivery. It marks the reservation eligible only when that transfer reaches the owner. Re-arming after collection requires room for both the continuation and the next delivery. The outer drive releases active state in its cleanup path. A nested drive can still have an outer transfer pending.

Follow `reserve` and the allocation check in [heap.ts](../../../../../../apps/common-lisp/src/world/heap.ts) and transfer delivery in [machine.ts](../../../../../../apps/common-lisp/src/world/machine.ts). A prepared object needs a root while host code can collect. The result packet and the prepared condition have different release points during shutdown. A session can clear the packet and invalidate submissions before host disposal while the condition is still needed through disposal. The CL-019 shutdown probe records the lifetime of the actual condition when the disposer collects and throws. Include that observation even if a more compact registration strategy is selected.

An unbounded session is the ordinary control. Setting a bound only on the receiver of an image checks that allocator policy is local to the deployment. A forced signal such as `(error 'storage-condition)` would only test Lisp handler delivery. The integrated test must request memory from the real allocator.

## 5. A single cross-feature experiment

The application will read and validate a raster configuration, handle a missing numeric default during macro expansion, calculate row offsets, and recover when a request for scratch storage cannot be satisfied. The result must remain correct after saving and restoring the application. Keep observable data in Lisp and the independent answer in the driver. Use the public embedding interface. A standalone study in this ticket can exercise the complete product of deployments and transport modes without making every workspace test perform that many library initializations.

### Work through one execution by hand

Let the width be the string `"default"` and let the default supplied by the caller be 123. The macro must install 123 in the generated definition despite its internally handled parse error. Print a record containing the character Space and that integer using readable pretty printing. Choose a margin just below the flat width so a break is necessary. Read the record with evaluation disabled and check the type and value of both fields. If a break consumes the literal space, the control flow must never reach the arithmetic result assertion with a silently substituted value.

For four rows the expected offsets are 0, 123, 246 and 369. Their sum is 738. Record the result, both successful recoveries and an invocation serial as separate returned values. This last observation is important. The primary value alone cannot distinguish a replaced packet or a database of defaults reinitialized on every load. A serial saved after the first invocation must progress to the second on restore. Zero and one row give an empty sum and a single zero respectively. Increasing the width enough to make an intermediate sum exceed the signed immediate range tests recovery to the exact-integer implementation. Compute the boundary from the representation and choose a row count whose individual products fit and final addition exceeds it.

```text
source → build file → encode → decode into fresh receiver → load
   │                                              │
   └────── evaluate directly as a control         ├── run once
                                                  ├── save entry and state
                                                  ▼
                                         bounded image receiver
                                             │          │
                              first call and recovery   │
                                             │          │
                                  change definition     │
                                             ▼          ▼
                                    new named entry    old function
```

### Construction and observations

1. Compile the application once with its macro available at the time it is expanded. Build an independent source-evaluation control. Apply the same file bytes to fresh receivers. Keep the returned values and observations distinct for the two paths. CL-021 separately exercises the compile-file flags and delayed diagnostics of the Lisp-facing file interface.
2. Determine a bounded profile using the capacity of a successful ordinary execution or restoration, with room for the prepared condition. Preserve the observed capacity and resulting limit in the record. With a finite heap, ask `make-array` for that many elements. A vector needs payload and header space and the initialized image occupies live words. It cannot fit. The test thus works across heap growth changes without guessing a capacity from the development machine. Use a small successful allocation as a separate control.
3. Use two handler scopes within one invocation. Both selected exits must reach their handlers. One handler would miss a broken re-arm and separate submissions would reset the outer drive. Assert cleanup and continuation effects occur exactly once, including around a computation that has to leave a guarded path.
4. Capture snapshots of the native counters at the individual calls. Isolate `row-offsets` as a direct call too. Require the matching observed completion for the eligible small input and evidence of the ordinary path for the overflow. This guards against a test that disables the optimization inadvertently. Compare the full data packet for every deployment. A different number of internal instructions is permissible.
5. Store a function value in Lisp, redefine its name, then compare an invocation by name with an invocation through the saved object. In the image path `Session.start` looks up the current entry. A stale executable associated only with a symbol would make those calls indistinguishable.
6. Verify the heap and release every session, including the compiler and control sessions. Record architecture, checks mode, deployment, phase, counters and the independent result. Keep the CL-019 full pressure profile separate so this experiment can focus on ordering and combined execution.

```text
file = compiler.compile(program).encode()
for deployment in [VM, ordinary native, selected native, deferred native]:
    receiver = newSessionWithMeasuredCapacity()
    configure(receiver, deployment)
    receiver.load(decode(file))
    checkCalls(receiver, serial = 1)
    image = receiver.image().entry(package, entry).save()
    close(receiver)
    resumed = restore(image, configureFor(deployment), limits, freshBoundedWorld())
    checkCalls(resumed, serial = 2)
    checkNamedAndCapturedCalls(resumed)
    close(resumed)
```

Here ordinary native disables only the candidate loop optimization so other site choices, compiler and linker remain constant. Selected native enables it under the same eager policy. Deferred native uses the same selection but excludes outer form zero when deciding which first entries can install an executable. The VM is a language implementation control. It shares the frontend and library, so the explicit algebraic reference and the independent SBCL inputs in the companion studies remain necessary.

## 6. Qualification of the product tree

### Merge and identity

Begin with the CL-018 worktree. Merge the six histories with their implementation records. The loop branch has inherited parts of both retrospectives. Use Git ancestry to check which commits are already present before resolving overlaps. Review each shared path from both parents. In particular, confirm that one frame keeps its executable for the activation, one outer drive owns recovery, one signal traversal observes the caller boundary and one shutdown releases the right objects. Retain the minimum implementation satisfying all four. Merge neighboring README sections by their purpose.

Record the Git commit, the product path object IDs and the Gate tree for each measurement. Both the package source and the selected test programs are inputs. A ticket's markdown can change the uploaded tree even when the program words are identical. Conversely a change to a test under `ttmp` can be decisive. [RET7](../../CTK-CL-RET7--review-compiler-evidence-and-declared-gate-inputs/index.md) showed a case where the earlier client undercounted those changes. Keep the corrected fingerprinting client and include every script, fixture and imported worker in the declared inputs. Run the archive projection against the raw Gate receipts after retrieval. A Gate verdict from an earlier snapshot cannot by itself answer questions about a changed program.

### Ordered language comparison

The upstream RT registry contains names, forms and expected Lisp observations. The candidate harness installs them in source order. Order matters because earlier forms can define packages and mutate shared state. The controls in CL-018 establish the correspondence to the SBCL run. The active registry sizes differ for specific reasons.

| Set | Entries | Meaning |
| --- | ---: | --- |
| CTK registrations | 21,830 | Includes a reader-conditional disassembly test absent in SBCL |
| Joined names | 21,829 | Includes 82 joins by character identity within the pinned registry |
| Active CTK observations per profile | 21,828 | Excludes two load-path cases in this profile |
| Active SBCL comparison | 21,823 | The controls use their own eligibility rules, including four open-file cases |

Do not subtract the two totals to infer how many answers differ. For each target verify the packed transcript, enforce the registration and name digest, recover exactly one terminal status per expected active test, then join the observations by registry identity. Use [03-ledger.py](../../../15/CTK-CL-018--common-lisp-release-qualification/scripts/03-ledger.py) and [15-matrix.py](../../../15/CTK-CL-018--common-lisp-release-qualification/scripts/15-matrix.py). Parameterize the request and destination of the existing procedure where needed. Keep the original immutable SBCL reference separate from the candidate's outputs. The simplest alternative, comparing two totals, would silently accept equal numbers of newly passing and newly failing cases.

```text
for profile in VM/x64, VM/arm64, native/x64, native/arm64:
    received = verifyReceipt(request, profile, registryIdentity)
    assert names(received) == eligibleNames(profile)
    for name in registryOrder:
        old, now = original[profile][name], received[name]
        if old.status differs from now.status:
            report transition with chapter and raw observations
        if both are disagreements:
            compare the observed fields and preserve both reports
join all profiles to the fixed SBCL control by identity
```

The first CL-018 receipts had a recurring set of ten discrepancies, with 21,818 passing cases per complete run. Four concern final index values in LOOP. Five concern formatted width and decimal rendering. Those nine returned the same observations as the SBCL comparison. One randomized print-and-read test, `FORMAT.E.26`, includes two rational approximations on opposite sides of a midpoint. Preserve the actual discrepancy even when the standards investigation explains it. A completed registry does not establish that all language behavior is conforming.

### Application and distribution evidence

| Question | Existing implementation to run | Evidence to preserve |
| --- | --- | --- |
| Can an installed compiler rebuild and execute a real system? | [CL-018 application selections](../../../15/CTK-CL-018--common-lisp-release-qualification/scripts/12-candidate.sh) and [CL-017 libraries](../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/23-libraries.mjs) | Component action order, completed compiles and loads, upstream test completion, checks and target |
| Can data cross processes and host boundaries? | CL-018 install, artifact, platform, SQLite and image jobs, CL-017 streams | Fresh directories, artifact reads and entry results, calls, close and restart |
| Are the diagnostic and reader fixes still effective? | CL-020 read/write campaign and CL-021 schema, diagnostics and reference jobs | Decoded values, live file flags, warm action sets and byte-independent comparisons |
| Does bounded recovery survive collecting and exceptional exits? | CL-019 demand, reserve and shutdown studies, CL-018 churn and faults | Live words, stop packet, verified releases, successful continuations |
| Do deployed optimizations affect results? | RET6 entry policy, CL-022 private control flow, CL-023 interaction | Selected sites, guard outcomes, packet checks and ordinary controls |
| Did inherited work regress? | [RET5 replay](../../../15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/scripts/48-replay.sh) and repository checkpoint | Gate item verdicts and active test counts for both architectures |

Separate the upstream system operation from the short deployment request. A long native test can spend hours traversing character codes. Its last emitted line may remain unchanged while a worker is still running. Record completion using the actual end markers, elapsed run and Gate verdict. If a test times out, first find the last complete action and compare with a known successful run. Never turn an interrupted run into a pass according to the fraction observed.

## 7. Measuring cost

A qualification includes compiler time and the resulting program's behavior. The compiler can save work at call time by spending more time earlier, or defer work to bring startup forward. Record both. Measurements go through `tools/bench/uu.sh` on the timing service. Collect workload evidence with ordinary Gate first. The service places the timing process on a designated CPU. Its sidecar records the activity of the other CPUs sharing that cache group. Preserve that file and the raw JSON lines.

[CL-022's paired driver](../../CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/03-paired.py) compares the VM, ordinary native execution, native with private loops, entry-time linking, an alternate Mid plan and SBCL. Every execution worker uses the same input program and expected results. Each of the six implementations occupies each position in execution order. This requires six orders. Independent compiler and profile processes avoid attributing the cost of instrumentation to ordinary execution. Use their recorded counts and checksums. The worker comes from the CL-016 measurement infrastructure. Reusing it preserves the stage boundaries and reduces the risk of changing the measurement during integration.

The quieter isolated loop replay `r9883` at `8599848` produced the following median steady observations in microseconds per call. Each includes the call boundary in the corresponding worker. The CTK worker calls from the embedding application. The SBCL worker uses Lisp directly.

| Input | VM | Ordinary native | Native with loops | SBCL |
| --- | ---: | ---: | ---: | ---: |
| Inline arithmetic, 256 | 3,204.53 | 2,842.84 | 5.024 | 2.106 |
| Arithmetic with a helper, 256 | 3,670.70 | 3,834.10 | 3,959.44 | 2.648 |
| Nested summation, 256 | 218,058 | 331,622 | 117.111 | 114.462 |

The helper call makes the private loop proof inapplicable. It is a control for overgeneralization. Report these numbers alongside the first-call cost, module compile, load, generated size, memory charges and runtime counts where available. When asking whether to compile a program in advance, compute the costs *within the same order* before summarizing the distribution.

```text
extra = load_with_optimization − ordinary_load
saving = ordinary_time_per_call − optimized_time_per_call
if saving > 0:
    calls_to_recover_load = ceil(max(0, extra) / saving)
otherwise:
    record that this order did not save call time
```

Charge the entire incremental module load to that client in this calculation. This is a hypothetical repeated-use calculation. It leaves out one-off effects that the first-call observation measures. In `r9883` the median extra load was about 209 milliseconds. For the small inline workload the six paired projections ranged from 29 to 85 calls at length 256. For the helper workload only two orders showed a positive saving. Quoting a payback figure solely for those two would be misleading.

The CL-018 and RET6 system profiles provide another comparison. There the question is the total time to a useful result after a fresh start, a cache hit or an image restoration. Report library preparation, build actions, activation and first application invocation separately. A successful arithmetic experiment does not guarantee a faster ASDF application. Avoid prescribing a universal policy by code size or invocation count until the application evidence supports one.

## 8. Implementation order and review protocol

Work from the monorepo root with the workspace dependencies installed. Use the repository Gate configuration through `npm run -s gate --`. The live client in this workspace is [the roadmap wrapper](../../../14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate). The wrapper addresses the same scheduler on the private network. A new checkout can use the normal CLI on the configured network.

```sh
base=1e9ec88
qualification=ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification
review=ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse
npm run -s gate -- plan checkpoint --base "$base"

# Run the inherited ticket studies in a checkout with no other local links.
bash "$review/scripts/48-replay.sh" "$base"

# Ordered language study in its own checkout.
(
  set -e
  npm run -s gate -- link "$qualification/gate/52-observe.ts"
  trap 'npm run -s gate -- unlink 52-observe.local.ts' EXIT
  both=cl/rt-vm,cl/rt-native
  npm run -s gate -- test --base "$base" --no-supersede \
    --also "$both" --suites "$both"
)
```

1. Read the independent records and freeze the source comparison. Deliver this guide before application changes. Commit the plan and the initial diary entry.
2. Merge and inspect the actual product paths. Capture a source manifest. Run a short integrated probe first. Do not let a nonessential receipt projection delay the long ordered registry and upstream system operations once that probe passes.
3. Start the independent long requests in clean worktrees at the identical product revision. Each checkout owns its local links. Gate can reuse identical inputs and schedule hosts independently. Name the request, the actual job and the host separately in the evidence.
4. Record and replay the cross-feature observations on both machines. Exercise the deployment and historical requests and the repository checkpoint. If code changes, recalculate the affected input set and rerun any request that no longer identifies the candidate.
5. Retrieve completed receipts and preserve them unchanged or in lossless compressed form. The projection must be reproducible from those receipts alone and identify the request, program, machine and profile. Summarize the protected baseline as well as any new finding. Correct a demonstrably faulty oracle at its source and keep the original record.
6. Compare the measurement with the earlier studies. Document the supported boundary, reproducible commands and remaining gaps in the application documentation and the release report. Publish the review and keep the script paths, commits and relevant negative results in the diary.

### Decisions and alternatives

| Decision | Simpler alternative | Reason for the choice |
| --- | --- | --- |
| Combine the product once and run it | Accept each individual green branch | A branch cannot exercise a cleanup or handler implemented only on another branch |
| Use an existing installer, session and graph | Write a second Lisp-specific deployment runner | The public components already contain the required configuration and inspection points |
| Check results, identities and lifetime | Compare generated files byte for byte | Internal scheduling, register allocation and host addresses may change without affecting Lisp semantics |
| Preserve immutable source records and regenerate summaries | Copy a table from a previous report | A summary cannot authenticate a different run or expose duplicate or missing names |
| Use a single integrated workload plus focused studies | Try the Cartesian product of every language form and deployment | The interactions concern specific activation, ownership, transport and diagnostic boundaries. The inherited suites provide the broad cases |
| Extend the current receipt reader if needed | Add another parser for this ticket | Both the original and combined releases use the same proof and data format |

## 9. Decision criteria and later work

A successful qualification requires correct answer packets and cleanup for the cross-feature study, traceable completion of the planned suites on their supported workers, and a named explanation for each discrepancy in the registry and application comparisons. A missing receipt is a missing result. A timing result is evidence for a deployment choice and does not replace the correctness evidence. Retain the compiler's actual feature limits in the release statement. Document host, source and execution policies so another engineer can reproduce the claim.

### Later

- General interprocedural optimization of loops with helper calls needs a binding and effect proof across calls.
- Proving that any arbitrary handler can complete at the physical heap limit requires a different resource contract.
- Additional host operating systems need native, filesystem and foreign interface qualification on their own runners.
- A full standards claim needs separate resolution of unsupported features, disabled cases and randomized discrepancies.
- Publishing binaries and updating an installed scheduler are separate deployment decisions.

## 10. Additional regression selected at integration

CL-017 has now completed direct `TEST-OP` in both engines, on both architectures, in both check modes. Its [comparison of the action histories](../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/25-test-op-counts.txt) exposes a second execution history. The original eager native application first calls `app.load('cl-ppcre/test')` and then runs `app.perform('test-op', 'cl-ppcre')`. The initial load changes the Lisp features. The normal invalidation rules consequently rebuild the components. Before the executable lifetime fix in `1116b1c` both native workers exhausted the host heap. The independent reload experiment succeeded after the fix. A full upstream pass with that additional load still needs a positive observation.

Repeat the original sequence on this combined compiler with the ordinary process memory settings. Reuse the existing [library worker](../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/23-libraries.mjs), the pinned archive, the port, the same upstream result checks and the existing two-mode registration. One explicit preload option selects the earlier history. Keep the separate direct operation as the application control. Record the actual compile and load actions, all test groups, the completed ASDF operations and native activity on both hosts. The elapsed time of the direct native job in `r8359` was 312 minutes for the two checks modes. The current full-job limit covers that time and a second build. There is no need for a different library, worker, cache policy or memory limit.

Repeating only the shorter reload test would leave the original failure path through the full test operation unexamined. Changing the compiler to bypass feature-dependent invalidation would make the experiment inconclusive. The comparison must keep the observed action order and execute the real tests.
