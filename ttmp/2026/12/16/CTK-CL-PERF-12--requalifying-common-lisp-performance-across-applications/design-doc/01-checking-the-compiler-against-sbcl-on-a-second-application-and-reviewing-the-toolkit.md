---
Title: Checking the compiler against SBCL on a second application and reviewing the toolkit
Ticket: CTK-CL-PERF-12
Status: active
Topics:
    - testing
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/machine.ts
      Note: Execution, roots and controls
    - Path: repo://apps/common-lisp/src/world/native-stack.ts
      Note: Earlier stack planning and publication
    - Path: repo://packages/toolkit/docs/api-design.md
      Note: Public component principles
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/02-compare.py
      Note: Historical registry joins
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/21-combined.mjs
      Note: Application and deployment interactions
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/00-input.py
      Note: Pin module names and relative import declarations
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/00-modules.json
      Note: Independent workload input
ExternalSources: []
Summary: Requalify the new paths on a separate workload and review the toolkit before changing any defaults.
LastUpdated: 2026-12-16T15:14:23.76774175-05:00
WhatFor: Requalifying Common Lisp performance across applications
WhenToUse: Use when the individual implementations are ready for combined review.
---

# Checking the compiler against SBCL on a second application and reviewing the toolkit

**CTK-CL-PERF-12** · Milestone H · [Roadmap](../../CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/index.md) · [First integrated study](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/index.md)

## 1. The decision this release must support

A compiler can win on the program that motivated a change while adding overhead to every other program. The event reporting service was useful for discovering the importance of ordinary reads and closure calls. It is now calibration data. This review keeps that workload and adds a separate application whose inputs were frozen before any of the new optimizations were integrated.

The question has three parts.

1. Does changing where an operation runs preserve the entire observable behavior, including when a user redefines a function or inspects a paused computation?
2. Does the new path actually execute and reduce the cost paid by an application user after preparation, linking, execution and retirement are charged?
3. Would another compiler benefit from a shared component under the same representation and ownership rules?

A recommendation must identify a deployment and a workload. A compiler user deciding whether to ship an image has different costs from an interactive developer who repeatedly changes one definition. A library-wide default would affect both.

### Supported input and execution domain

This review covers the existing Common Lisp subset supported by the integrated toolkit. It uses checked, single-process worlds with synchronous execution, the pinned dependency set of CL-017 where needed and trusted, locally generated deployment products. It compares a fixed earlier revision and a fixed integrated revision. The semantic hosts are uu on x64 and bling on arm64. Timed comparisons run on the isolated Gate timing resource of uu. The reference is the installed SBCL with its recorded compiler and launch settings. Record a missing host capability as a limitation of that experiment.

The independent application uses a finite directed graph with dense vertex numbers. For this study the graph is an immutable projection of a fixed source checkout. Every query names a vertex in that graph. The project is intentionally about build impact under a **syntactic dependency relation**. It includes type imports and re-exports. It does not claim to determine whether an incremental builder would have to emit a changed binary. Existing bounded reads, package installation rules and validation at image and product boundaries continue to apply.

### Reading sequence for a new engineer

1. Run through the [measurement guide](../../CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/design-doc/01-finding-time-and-work-in-compiled-lisp-services-before-choosing-an-optimization.md). Distinguish a VM dispatch, a native invocation, a service and a resolved call.
2. Follow an individual instruction through [native.ts](../../../../../../apps/common-lisp/src/world/native.ts) and [machine.ts](../../../../../../apps/common-lisp/src/world/machine.ts). Read the linked code before changing any counters.
3. Use sections 3 and 4 of this guide to understand the independent input and answer. Verify that both compilers perform the work being attributed to them.
4. Read the coverage and deployment sections before interpreting any timing table. A requested optimization and a reached optimization are different observations.

## 2. What we are integrating

The verified program is a collection of functions with literal references, instruction sequences and lexical bindings. The language machine provides data representation, live function bindings, control transfer, condition handling and observable debugger frames. The backend can replace parts of execution after verifying the translated program. It uses Mid for its generated computation and Run to link and invoke the executable.

```text
source ──> expanded Core ──> verified program ──> restored pool
                              |                      |
                              |                      +──> VM
                              v
            effects, operators, eligibility, profile
                              |
                         checked layout
                              |
                    generated computation
                              |
          reusable executable with independent ownership
                              |
           value packet / service request / continuation
                              |
              language state, roots and observations
```

**PERF-09** tests guarded primitive operations. A guard is a predicate checked before using an implementation that depends on a specific definition, type or range. Verify that all heap-derived facts expire when the language machine can change their meaning. A test must reach a positive case, a changed binding and an operand that takes the ordinary condition path.

**PERF-10** tests execution across separately compiled units and the cost of suspension. A suspended caller retains its live words, continuation and any control obligations. Check publication before any effect that can inspect this state. A nonlocal exit or debugger stop can require materializing the callers. The ordinary return path must preserve zero, one and several returned values.

**PERF-11** tests a selection based on a previous observation of the installed program. A profile suggests where to compile. It cannot prove that a later call still reaches the recorded callee. Bind observations to the correct image, maintain ordinary guards, and distinguish cached native products from live execution state. Opening, evicting or replacing a product must not invalidate code still owned by another live session.

These mechanisms interact. An apparently successful profile may select the wrong program if an image is rebuilt. A valid cache hit can skip a compiler callback the test incorrectly expects at every restore. A service needed to resolve a condition can invalidate an earlier projection of a string. The qualification unit is a complete invocation in a named deployment.

## 3. A second application with an independent answer

### 3.1 What is frozen

The [manifest generator](../scripts/00-input.py) reads the historical source tree at `e544e74901ab2017a9bd5227f1cbe05d695703b6`, before the feedback-directed changes. Its [output](../sources/00-modules.json) contains **149** TypeScript files, **1,021** matching declarations and **985** distinct directed edges. The file's SHA-256 digest is `3d9bc51395d507aeb0cc66df11da02a5bf0d97c41b5e5a9ba96d29e72aaa847f`. The probe used the pinned tree's one-line local imports and re-exports, validated every matched path and collapsed repeated declarations of the same relation. The extraction rule is specific to these files.

This input uses the compiler's own data. A build engineer can ask which modules could be affected by editing one module and which form a mutually dependent component. Recompute the dependency analysis in Lisp. The data is fixed without embedding the answer in generated code.

A source module `u` with a local import of `v` contributes `u → v`. If `v` changes, the possible consumers of its declarations lie on paths ending at `v`. Therefore an impact search moves against the dependency edges. A module is always affected by its own edit.

```text
example dependency graph                 reverse traversal from B
A ──> B <──> C                            B ──> A
      ^                                   B ──> C ──> B
      |                                   B ──> D
      D           E                       E is unaffected
```

In this example, B and C belong to one strongly connected component because each reaches the other. The impact of B contains A, B, C and D. Editing A affects A alone. The isolate E must remain present in the answer even though it has no outgoing or incoming connection. A graph built only from the observed edges would accidentally omit it.

### 3.2 The Lisp computation

Build forward and reverse adjacency lists once during setup. A module has a stable integer id between zero and the number of files minus one. Store lists or vectors using the existing Lisp representation. Use explicit worklists and mark a vertex when enqueuing it. An iterative traversal bounds the work buffer by the number of vertices because no vertex can be added twice in one search.

```text
reach(graph, start)
    mark all vertices unseen
    enqueue start and mark start seen
    until work is empty
        u = remove one pending vertex
        for v in graph[u]
            unless seen[v]
                mark v and enqueue v
    return seen

impact(v)
    reverse = reach(consumers, v)
    forward = reach(imports, v)
    affected = all indices set in reverse
    component = all indices set in both forward and reverse
    return affected and component in increasing module order
```

A combined sweep answers one query for every source. Two searches per source cost `O(V × (V + E))` time and linear scratch space when reused. The straightforward implementation is appropriate for the measured graph. Computing the SCC condensation once could reduce repeated work on a larger graph. It would change the algorithm under test. Keep the algorithm and source identical across engines.

Design a request whose answer includes identities, not just an affected count. Two unrelated mistakes can preserve a count. In correctness mode emit the complete affected and component sets and compare them for every vertex. In the timed path charge a fixed observable reduction over all selected results. Compare the reduction to the independent oracle on every request. The reduction is a compact service response. It cannot replace the exhaustive comparisons.

### 3.3 Deriving the reference independently

Use an independent relation closure in the Python harness. Start with one row per vertex, set the diagonal, set every declared outgoing edge and add paths through successive intermediate vertices. This dynamic program and the Lisp worklist have different update rules. For a vertex `v` take all row indices whose closure contains `v`. The subset also present in row `v` is its component. Compare complete sorted results. Validate the four cases illustrated above as separate focused controls, including a shared dependency, a cycle, a leaf and an isolate.

```text
for k in module order
    for each row i containing k
        row[i] = row[i] union row[k]
```

After processing `k`, each row describes all paths whose intermediate vertices have been admitted. The base relation allows zero edges and single edges. A path using the next intermediate vertex splits into two admitted paths, justifying the union. This proof also shows why reachability is reflexive. Removing the diagonal would lose an isolated edited module.

An SBCL run provides an independent Lisp implementation, while the Python closure provides the mathematical answer. Relying on only one of them could let a mistake in the shared Lisp source or its formatting pass undetected.

## 4. Run a whole application

### 4.1 Program and installation

Keep the application source in the ticket's `scripts/` directory and the historical graph in `sources/`. Generate the same data declarations for both engines. Use separate Lisp definitions for loading adjacency, searching, combining the answers and exporting the report. Give functions ordinary names and source paths so an observation can distinguish them. Include anonymous closures where they are natural in the implementation. Do not introduce a callback solely to make one compiler option look useful.

The existing portable path is a good starting point. The following sketch shows how to create and run one installed world. The named helper `forms` denotes the list of application forms and source names read by the harness.

```js
const producer = new Session()
let image
try {
  for (const [source, filename] of forms)
    producer.evaluate(source, filename)
  image = producer.image().entry('CL-USER', 'BUILD-REPORT').save()
} finally {
  producer.close()
}

const s = restore(image)
try {
  const result = printer(s.world).print(s.start()[0])
  checkAgainstIndependentAnswer(result)
} finally {
  s.close()
}
```

The producer owns the world being saved. A saved object contains the information needed to restore that world, not permission to keep using its native mappings. A consumer creates new bindings. The image entry identifies a Lisp name resolved at invocation. When measuring repeated requests keep the image constant and restore it anew for each worker.

[Session and restore](../../../../../../apps/common-lisp/src/world/session.ts) show the exact order of configuration, image validation and condition preparation. Read [image construction](../../../../../../apps/common-lisp/src/world/image.ts) for the distinction between persistent and immediate roots. The qualification harness must also exercise the installed artifact outside the monorepo through the [staging procedure](../../../../../../apps/common-lisp/docs/install.md).

### 4.2 Vary the deployment while keeping the workload fixed

Start with the existing controls. Implement new callers against the APIs actually delivered in the preceding tickets. The following existing types illustrate the point at which a policy acts.

```ts
const application = (unit: { file: string }) =>
  unit.file.startsWith('/build-impact/')

const byUse = onEntry(native(nativeWindow))
  .when(e => e.id !== 0 && application(e))

const byFile = onInstall(native(nativeWindow))
  .when(application)
  .groupBy(e => e.file)
  .doc(({ params }) => ({
    summary: params.grouped ? 'One unit per selected file' : 'Separate units'
  }))

const declared = byFile.describe()
const help = byFile.help()
const imageSession = restore(image, s => s.use(byFile))
```

`byUse` delays activation until a caller chooses an eligible function. `byFile` groups units selected while installing a world. The selection and grouping lambdas run when their corresponding decisions are needed. Inspection must leave installation counts unchanged. Installers should have descriptive documents that can be read by tooling. Demonstrate the simplest caller, an extension and inspection for every new public component. Closing the consumer remains necessary even if the application never compiles a single unit.

The first controls do not require feedback. A learned deployment can train only on the allowed calibration path. Preserve exactly which inputs trained a selector. A digest for one world cannot be applied to another. A deployment intended for a new world can use a predeclared rule, collect its own explicitly charged training prefix, or use its ordinary fallback. A new calibration run on the independent corpus cannot be used as evidence of an unseen-input result. Record it separately.

### 4.3 Hold an independent test back

Freeze the input graph and general workload algorithm before evaluating integrated changes. Use application-independent unit tests and the event service for development. Generate complete graph correctness answers independently. If the new application exposes a semantic bug, fix it and repeat the affected work. If the data suggests a performance change, preserve the first result, document the change and identify any subsequent improvement as tuning on the formerly independent workload.

## 5. Test interactions that isolated studies can miss

Use the acceptance tests of the underlying features, then add combined cases where lifetimes overlap. A deployment whose counters show no admissions can verify the default behavior, but cannot qualify a new execution path.

| Scenario | Required observation | Why it discriminates |
|---|---|---|
| Change a primitive cell after compilation | The new function runs once and its effect remains visible | Compiled code may keep the name without checking the current value. |
| Change the underlying string or vector in a real service | A later read sees the current element | A precomputed receiver projection may have expired. |
| Change a function definition with an old closure still reachable | The old closure uses its original captures. A new call resolves the new function. | A name alone cannot establish identity across installations. |
| Active native child allocates at a collection boundary | Caller, input, captures and suspended values remain live, including repeated aliases | Deferred frames must supply precise roots to collection. |
| Return zero or multiple values through a linked peer | Consumer sees the complete packet in the expected context | A scalar-only transfer may accidentally pass a simple arithmetic test. |
| Enter a handler or debugger in the child and invoke a restart | Visible lexical variables, cleanups and the final value agree | A change in frame representation is observable here. |
| Cold product, later hit and live eviction | The hit is verified, the old mapping survives active references, final release removes all live bytes | Compilation policy and mapping lifetime are different ownership questions. |
| Apply a saved observation to a different image | The code is selected only for matching program identities | Source position can be identical for different literal vectors. |

The [existing native stack tests](../../../../../../apps/common-lisp/test/native-stack.test.ts), [heap tests](../../../../../../apps/common-lisp/test/heap.test.ts), [entry tests](../../../../../../apps/common-lisp/test/entry.test.ts) and the [combined program experiment](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/21-combined.mjs) establish the existing contracts. Extend real tests and reuse their assertions. A separate implementation of the interpreter would introduce a second source of bugs without strengthening the application comparison.

### 5.1 Language-level evidence

The earlier complete inventory registered 21,830 names. Each of its ordinary profiles executed 21,828, returned 21,818 successes and ten failures, and omitted two pathname cases. Use the scripts and immutable historical inputs from [PERF-07](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/02-compare.py), CL-023 and CL-018. Join by exact case name and compare the raw diagnostic text for a failing case. Check user-visible conditions, values and side effects. Preserve an improvement as carefully as a regression. Never invent extra cases to keep a count stable.

The first release's optional stack exercise is particularly important. A census of 2,894 cases generated 32,925 functions and selected only nine plans. Five planned functions were never entered. The remaining four accounted for four entries and 28 continuations. No chain was returned. A positive recursive control did enter the path. See [the detailed comparison](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/19-dispatch.txt). This is why selectors, entries, actual invocations, admissions, services and complete fallback behavior require separate counters in the new release.

Use ordinary and instrumented runs according to the path affected. A measurement with no exercised cases is a scope limit. Forcing every existing deployment to enable an unqualified optimization would change what the baseline means. A dedicated opt-in run can cover the additional semantics while preserving ordinary results.

### 5.2 Applications and lifecycle

Repeat the source and preload CL-PPCRE fixtures, Alexandria, event-report, real source edits, saved-image restoration, memory pressure and native teardown. Test both architectures. Pin system files with [CL-017's manifest](../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/01-systems.json). Use the selected path's expected matching, capture and report answers. The independent graph study supplements this matrix. It cannot replace the upstream systems.

## 6. A fair performance comparison

Charge cold preparation separately from the first answer and repeated execution. Measure elapsed time at the client. Request process CPU, peak memory, allocations, live and released executable bytes, image size, product bytes where supported, timing conditions and input digests. Preserve admissions and deoptimizations alongside the observed elapsed time. Distinguish a build or compilation cost from execution in the resulting program.

| Phase | Start and stop | Necessary control |
|---|---|---|
| Cold source | Fresh process to the completed construction of a checked program | Same source manifest and comparable requested result. Record load and compile actions separately when the engine exposes them. |
| Restore and first | Fresh worker to first independently checked reply | Distinguish portable image, cold native product and validated hit. |
| Steady | Complete, checked request block after primer | Same commands and order. Keep communication control separate. |
| Training and replacement | Start of profile collection through publication and consumption | Include the cost of observing code and any abandoned compilation. |
| Retained state | After requests, after collection, after releasing owners, at process close | Compare live closures, mappings and actual process residence separately. |

Use the [service worker](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/50-ctk.mjs) and its [client](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/50-drive.py) for the original program. The independent graph service has no filesystem operation per search. Retain its real input and output contract. Probe its cost before selecting an iteration count. A complete pass over the vertices is one meaningful unit. Use a measured batch size that resolves timer granularity and protocol overhead at the fastest engine. Do not print a tail percentile for a sample without enough observations to estimate it.

```text
for each independent campaign
    build checked implementations
    for each balanced worker order
        restore or launch in a new process
        check initial reply and an ordinary repeated answer
        collect the same sequence of checked requests
        capture all observable phase counters
        close and verify ownership
    pair each comparison within that campaign and order
    retain the median, spread, direction and every contradictory pair
```

If a deployment costs an extra `B` seconds to prepare and saves `d` seconds per identical request, the first integer number of requests recovering the extra cost is `ceil(B / d)` when both are positive. A nonpositive saving gives no finite repayment under that model. Calculate with matched observations. Report total service cost at the observed request count as well. A deployment that improves one regular expression might have no gain on the second workload.

## 7. Reviewing the toolkit

Use [the project API principles](../../../../../../packages/toolkit/docs/api-design.md) for every shared operation. Each capability needs an actual owner. Common Lisp owns dynamic function cells, trace semantics, live binding lifetime, Lisp conditions and decisions about which lexical environments may be observed. A generic executable store owns artifact validation and mapping lifetime under its existing trust boundary. The stage graph owns dependency evaluation. The optimizer owns the order and applicability of its steps.

Test the second client of any shared change. PERF-07 used a [pattern compiler with two decision strategies](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/20-match.mjs) to test actual executable sharing. Its functions use independent result encodings and permit exhaustive checks on all input combinations. Such a test can qualify the common link interface. It cannot qualify Lisp suspension through a live debugger. If no independent compiler needs a new concept, implement it where its semantics are defined.

### Delivery sequence

- Record the input and revision manifest. Keep an updated list of feature branches and the committed integration tree, including any resolution of differing layout assumptions.
- Adapt the qualification harness to the actual APIs and update this guide before running the combined experiments.
- Read the Gate [user guide](../../../../../../tools/gate/docs/user-guide.md) and [test playbook](../../../../../../tools/gate/docs/playbook-feature-tests.md). Keep ticket-only probes in a numbered local configuration. Use Gate test during development, checkpoint at a milestone, and `tools/bench/uu.sh` for timed workers.
- Account for every receipt by scope. An earlier component check, an integrated checkpoint and a full PR verdict are different pieces of evidence. Keep both completed and outstanding results visible until the latter are resolved.
- Publish the decision for each mechanism, update application guidance and the roadmap, and produce a separate retrospective with the measured results and the next highest-priority costs.

### Later

- A second timing host needs the same scheduling and CPU accounting protocol before publishing cross-architecture speed ratios.
- Demand-driven graph maintenance is a separate algorithmic optimization for the application, outside this compiler experiment.
- Revisit a different production collector through CTK-CL-GC-01 if pause data justifies the additional representation and barrier work.
- Generalize the profile contract to another compiler only after that client demonstrates the same identity and invalidation requirements.

## 8. First probe and protocol revision

The first [image probe](../scripts/01-probe.mjs) (`r11169`) established that the complete source, a vector containing adjacency lists and a callable accepting an integer round trip through image restore. Each architecture linked one function under entry compilation and made 158 invocations. SBCL 2.1.11.debian is available on uu. The same probe reported no SBCL on bling.

[The mathematical oracle](../scripts/02-answer.py) produced [every affected set and every component](../sources/02-answers.json). The real graph has 66 components, 79 modules in its largest component and 12,280 total memberships in the affected sets. [The Lisp worklist](../scripts/02-impact.lisp) and both service wrappers passed all full identities in `r11177`, including the five-node control. The identical module-level full output has SHA-256 `f11334fdeabf3396b0da024ad5e14bee8966511615ebb2d6a97c32d1e5fea383`.

The [pilot](../sources/clperf12-pilot.jsonl) in `r11186` charged one exchange per vertex. For 149 commands SBCL took 2.477 ms on REPORT and 1.608 ms on PING. This control is approximately 65 percent of the elapsed block. In contrast, one VM worker took 2,110 ms and one application-entry worker took 5,296 ms. The native path had 2,376,500 invocations and 2,852,659 services during this sweep. No interpretation of these isolated pilot values should assume the same cost of the channel on all runtimes.

For the release comparison, put the whole sweep in Lisp and reply once. Keep the complete per-index comparison in correctness mode. Reducing 149 exchanges to one gives a measurable unit of application work on the fastest system without subtracting PING time. Check the remaining fraction against the observed sweep and keep it visible. Charge preparation and the first invocation separately. Compare a fresh worker in each applicable position, including the prior production tree. This adjustment preserves the traversal, data and oracle and changes only how many answers cross the pipe at once.

## 9. Candidate, measured protocol and installed comparison

The production integration is `e4389bd3d0ff966c28036df71f8a319fbb949745`. Its complete immutable [projection](../sources/05-projection.tsv) records two commits, an overlay checksum and 19 changed installation inputs. The earlier deployment is `e544e74901ab2017a9bd5227f1cbe05d695703b6`. No subsequent ticket guide change participates in these package inputs. The two full language requests, application operations, pressure tests and checkpoint were submitted from detached copies of that production commit.

### What changed after the pilot

The original per-index trial is available at `0ae6424`. [The revised entry](../scripts/02-impact.lisp) accepts a module id or NIL for a complete sweep. Its count-weighted observable sum is 22,037,295,098. Every call recomputes the graph traversal. The complete result digests for all individual queries stayed equal. [Both controls](../sources/03-jobs.tsv) replay with [their reader](../scripts/03-audit.py). `r11255` measured 720 µs for the SBCL sweep and 12.84 µs for the cached reply, reducing the measured channel fraction to 1.78%. That measurement used an intermediate revision with operations and feedback. It is used for choosing the request size only.

### Build each release in isolation

Use [the preparation script](../scripts/05-prepare.py) to resolve the historical files locally. It uses the existing PERF-07 release difference computation. In a disposable checkout, running it with `--materialize` writes the older contents under `scripts/05-delta.json`. Retain the checksum and original file hashes as inputs in the permanent ticket. The qualified process receives the data through Gate. It has no need for Git, network access or an installed compiler outside the staged release.

[The installer](../scripts/05-stage.py) verifies the overlay digest, uses PERF-07 staging to validate each candidate file before substitution, runs the distribution builder in isolation and verifies its SHA256SUMS. The two distributions install with offline npm. Each Node worker lives in its corresponding distribution and resolves its imports there. A historical package has no new feedback entry point. No implementation of feedback is added to that package.

### Balanced launch and execution

[The comparison driver](../scripts/06-impact.py) uses six arms. They are the two ordinary VMs, the two first-entry deployments, the integrated first-entry deployment with the same 64 KiB stack budget as PERF-10, and SBCL. The stack setting is an experiment, and the reader must count actual executions. An absent stack plan on this application is itself useful information. The staged toolkit executes on both architectures. The separate SBCL check and the controlled timings run on uu.

One measured worker performs a first complete sweep after opening its private image, independently checked FULL and scalar answers for each module, and a second measured sweep with its control. All numbers through the first answer include startup. One sweep is the unit of repeated useful work because the two pilots established the difference in communication cost. The experiment does not estimate p99 from a handful of sweeps. Each policy occupies every position and has each other policy as predecessor once over the six orders. Reversing build order in a second campaign provides independent builds. Reusing a single image within a campaign means repeated workers are independent runtime processes, not independent builds.

```text
for each campaign
    reconstruct two isolated packages and verify their manifests
    compile the identical graph source in each deployment
    for each balanced order
        start a new worker for each policy
        verify cold sweep and record elapsed time at the client
        compare every affected id and every component id
        measure sweep and cached reply, verify every value and counter
        check that ownership ends with zero executable bytes
    compare within each order, retain spread and contradictory directions
```

The corresponding [ticket-local Gate configuration](../gate/89-packages.ts) uses the existing CL-018 installer inputs. Use an otherwise unlinked checkout for this study. Keep the generated overlay out of ordinary package and source-control inputs.

## 10. Testing the combined service

[The event driver](../scripts/07-event.py) and [worker](../scripts/07-service.mjs) compare the original release with the production combination of PERF-09, PERF-10 and PERF-11. The original program is installed in its own isolated directory. It does not import the feedback API. A dynamic import in the new service is reached only for image-specific training and replay. The shared [service harness](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/50-ctk.mjs) retains the same line protocol, collection markers, response checking and close accounting.

### Deployment protocol

The measured predicate selects actual non-top-level entries from the application, both repetition functions and the conversion reader used by PERF-10. Application file membership and the three measured source spans are fixed before timing. The ordinary first-entry controls in both releases use this same predicate.

A new worker with [feedback](../../../../../../apps/common-lisp/src/node-feedback.ts) records the calls during the two measured calibration replies with compilation declined. Its serialized profile contains the image digest. Grouped deployment filters the observed programs for a matching function and passes their program keys to `onInstall`. A single backend instance owns the checked calls and the one-page continuation budget. Grouping by file therefore leaves different files in independently linked images. The [PERF-11 random-state control](../../CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/scripts/07-random.mjs) identified the source of variation in the service. Each toolkit worker in this comparison installs a fresh counter of zero before the primer. The SBCL comparison checks the exact printed answers on both application inputs. Its own random-state representation is independent.

```text
compile source and save images in both installations
    |
new image + two calibration replies -> saved observations
    |
    +-- measure the size of actually selected code
    +-- publish programs to a private product directory
    +-- open with changed application data and check all hits
    +-- compare the six independent policies on original replies
    +-- change build identity and require every former product to miss
```

All new filtered calls are selected from previously observed functions. A filter is permission to compile. The runtime rechecks all assumptions at use. The sizing control determines capacity from actual native bytes plus one SHA-256 field per stored product. Independent workers must release all executable mappings and preserve the content of the image. The qualification requires positive fast-call, stack-entry, peer, service and resume changes during a grouped REPORT interval. An admission count alone fails to establish that a caller returned through the protocol.

### Time accounting and alternatives

The six policies are original VM, integrated VM, original first-entry, integrated first-entry, integrated feedback with checked stack and warm native products, and SBCL. Each appears in every worker position in one complete order set. The old and integrated first-entry cases are alike except for the installed release. The integrated feedback deployment intentionally combines several operations. Its comparison with ordinary entry is a deployment comparison. It cannot attribute the result to one mechanism. Use the single-factor PERF-09, PERF-10 and PERF-11 studies to investigate causes. The simpler approach of adding savings from those studies ignores shared costs and different deployments.

The client charges through the first validated service readiness boundary and records 1,000 verified REPORT and PING replies per measured worker. The training, sizing, cold publication, changed-data verification and build invalidation workers use the short correctness protocol. Their process durations are separately recorded in the timing request. Charge the relevant preparation costs explicitly when considering a new installation. The full deployment policy is an experiment. The earlier matched trials preclude claiming a benefit from profile eligibility alone.

[The Gate configuration](../gate/86-services.ts) uses CL-017's verified sources, CL-018's staging inputs and the same pinned system definitions as the original trial. Use it instead of the graph configuration for this timing request. Data on the test workers and on the dedicated timing CPU are different evidence.

## 11. Verifying the combined execution contract

A successful test of the application service proves the reported answers and the exercised paths on that input. It does not force a collection at a precise instruction or stop the debugger inside a native call. The [combined fixture](../scripts/08-composed.mjs) introduces those observations on purpose. The [driver](../scripts/08-check.py) runs a new process for each phase. The [Gate suite](../gate/84-composed.ts) repeats the entire process family with toolkit checks off and on for each architecture.

### Follow the ownership graph

```text
a Lisp image with three source files and a separate data initializer
  │
  ├── training VM → record 11 programs → reject the record on an edited image
  │
  └── verify identity → choose 11 of 12 offered programs by key
                           │
                           ├── size three groups without a store
                           ├── publish three native products
                           ├── load all three in a fresh worker
                           ├── load all three, evict files, execute using live mappings
                           └── change build id and republish after explicit eviction
```

The first consumer runs the same semantic checks on bytecode as subsequent consumers run with native code. Collection triggered before the child allocates uses the ordinary scanner for the first three native consumers and the native scanner in the last two. A malformed assumption about heap internals would be costly here. The test subclass keeps its hook in true JavaScript private fields. The runtime's TypeScript `private count` is an ordinary property at execution time.

There are two distinct checks of product admission. The algebra of capacity for a store containing exactly the requested products is

```text
capacity = sum of payload sizes + number of products × 32 SHA-256 bytes
```

An already full store in [the event experiment](../scripts/07-event.py) must miss every product after a build revision. It refuses to publish the replacements while the prior records still consume the entire capacity. Verify zero hits, five misses, five skipped publications and unchanged file hashes. [The store implementation](../../../../../../packages/run/src/native/window-store.ts) makes eviction explicit. In the composed fixture the store removes the files **after** opening working executable mappings. Every operation must remain correct and close must account for every release. A later process has free space and can publish the new build. This separates invalidation, storage admission and executable lifetime.

### Force an actual suspended root

Construct a fresh Lisp pair `token`. The host retains it during the test. A parent allocates a new pair containing the token and calls an independently compiled child which also allocates. The retained token has no reference back to the first new pair. That first pair is reachable only from the waiting parent's private storage.

```text
retain-pair(token)
    saved = CONS(token, NIL)
    child = reverse-pair(token)
        immediately before CONS(NIL, token), collect
        during root enumeration change *VISIBLE* from T to NIL
    return three values (saved, child, *VISIBLE*)
```

After returning, check both pairs’ fields by identity, the exact number of watched allocations and the fresh dynamic value. Retaining the token cannot protect a pair that refers to it. A correct result together with a positive scan counter demonstrates that the private stack supplied the missing edge. The test also checks the debugger's reconstructed frames during a failed `CAR`, collects during reentry, supplies a value through a nonlocal restart and requires exactly one cleanup.

Exercise direct and dynamic calls with empty, single and over-width returns. Change a vector element to a string containing a supplementary Unicode character and collect. Replace the `SVREF` procedure with Lisp that increments a visible counter. Require the new result exactly once and verify the original again after restoring the binding. Recompile a factory at the same filename. Its earlier closure must still read its saved value even while new closures return a different one. Finally, execute an untrained function at that same file without installing any extra unit.

### Observe the path

[Gate r11416](../sources/08-private.log) passed the fresh-process matrix on [x64](../sources/08-private-x64.txt) and [arm64](../sources/08-private-arm64.txt). In each compiled process the workload recorded 12 private runs, eight peer entries, seven host services, ten resumptions, one private root scan, one completed fault, 18 fast operations and two guard misses. Both configured scanners produced the same observations. The three-product capacities were 51,256 bytes and 205,520 bytes respectively. Different product sizes are expected. The checks concern answers, observation, measured admission and ownership.

The first two attempts exposed an instrumentation mistake. The JavaScript subclass used `count` and therefore changed the heap's object count. Both [the first failure](../sources/08-combined-x64.txt) and [the attempted filter](../sources/08-identity-x64.txt) are preserved. The latter made it clear that filtering by argument identity was insufficient without private storage for the test counter. The corrected method is `CollectInChild.watch`.

## 12. The first comparison of installed releases

The four timing requests are bound to the worker records in [09-jobs.tsv](../sources/09-jobs.tsv). The [graph reader](../scripts/06-read.py) and [service reader](../scripts/07-read.py) check the schedule, manifests, reply hashes, code ownership and actual execution. [09-release.py](../scripts/09-release.py) replays the tables against Gate, constructs [per-policy levels](../sources/09-levels.tsv) and computes [matched contrasts](../sources/09-contrasts.tsv). In each trial the second direction reverses producer order. The two directions ran on different isolated CPUs on uu. The statistic for a policy below is the median over twelve workers. Each difference quoted in prose is computed within an order before taking a median. Raw process ranges matter because this comparison spans different placement and machine loads.

### Cold compilation

Building a complete event image in the earlier deployment took 38.12 and 37.87 seconds. The integrated deployment took 37.05 and 38.54 seconds. Those process times include bootstrap, a cold ASDF load, the features probe, a warm load, saving and close. The saved images were about 8.53 MB. The integrated builds reached 608.6 and 605.6 MiB peak RSS. There are only two builds per release. There is no reliable improvement in these build times. Check [the forward builds](../sources/clperf12-package-events-builds.tsv) and [the reverse builds](../sources/clperf12-package-events-reverse-builds.tsv) before attributing these costs to any single compiler stage.

The graph has an independent producer in each deployment including a separate SBCL `COMPILE-FILE` process. Compare the graph [first direction](../sources/clperf12-package-graph-builds.tsv) and [reversal](../sources/clperf12-package-graph-reverse-builds.tsv). The toolkit saves an image and can link on demand at execution time. SBCL saves a compiled Lisp file. The timings of producing and launching those artifacts must accompany any comparison of their size.

### Complete graph search

| Deployment | Launch to first sweep ms | Subsequent sweep ms | Peak RSS MiB |
|---|---:|---:|---:|
| Earlier VM | 3,760.66 | 2,499.78 | 152.91 |
| Integrated VM | 3,692.51 | 2,507.03 | 153.17 |
| Earlier first-entry native | 9,487.60 | 7,786.38 | 197.88 |
| Integrated first-entry native | 8,885.99 | 6,982.28 | 199.13 |
| Integrated first-entry with private stack | 8,894.43 | 7,255.90 | 200.97 |
| SBCL | 12.67 | 0.721 | 29.25 |

First-entry native improved against its predecessor in all twelve pairs. The paired median saving was 776.63 ms and the median ratio was 0.896. A sweep required 597 Lisp entries. Physical calls into generated code fell from 2,377,550 to 2,140,194. Integrated native execution still took 2.79 times the integrated VM interval at the paired median. The private stack executed 150 runs and zero peer continuations and improved six of twelve comparisons against integrated first-entry. No toolkit worker allocated a Lisp object during a timed sweep. No measured sweep recorded a Lisp collection. These counts exclude allocations by Node.

### Event processing

| Deployment | Ready ms | Repeated report ms | Peak RSS MiB |
|---|---:|---:|---:|
| Earlier VM | 2,406.78 | 12.994 | 390.96 |
| Integrated VM | 2,475.33 | 13.004 | 400.94 |
| Earlier first-entry native | 5,206.55 | 16.948 | 422.13 |
| Integrated first-entry native | 5,334.73 | 15.960 | 440.88 |
| Integrated feedback with grouped product hits | 4,054.15 | 17.149 | 442.43 |
| SBCL | 2,961.69 | 0.0570 | 158.43 |

Each measured event worker reran the complete application 1,000 times and returned 1,000 cached replies separately. Readiness includes the initial report. SBCL loads its own reference ASDF system. Its launch path differs from restoring the toolkit image. The median worker ratio of cached-reply to actual block duration was 18.37% for SBCL and 0.231% for the integrated VM. These are end-to-end comparisons and cannot establish raw CPU speed ratios for the Lisp bodies alone.

The integrated first-entry revision beat the earlier one in eleven of twelve report intervals. It saved a median 0.761 ms per report. Against integrated bytecode it lost every comparison by 1.529–3.627 ms per report. Grouped product hits improved launch compared with first entry, but lost ten of twelve repeated intervals. The combined ready-plus-report cost of the hit policy lost all twelve comparisons with the VM. In particular, reusing five products did not eliminate the 2,069 generated invocations per report.

These results justify keeping the VM as the general deployment. They also motivated two separate studies. The first changes the repeated copying of Lisp arguments in the machine. Read the [production decision and test plan](02-preserving-argument-evaluation-while-reducing-the-cost-of-lisp-calls.md). The second measures a manually expressed native region on the same graph to estimate how much work can run between host calls. A manually constructed Mid program cannot establish that a Lisp compiler can derive the same representation automatically.
