---
Title: Making a performance decision for the shared toolkit and Common Lisp
Ticket: CTK-CL-PERF-07
Status: active
Topics:
    - testing
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/systems.ts
      Note: Application deployment
    - Path: repo://apps/scheme/src/lower.ts
      Note: Second compiler client
    - Path: repo://packages/toolkit/docs/api-design.md
      Note: API review criteria
    - Path: repo://tools/gate/docs/user-guide.md
      Note: Execution policy
    - Path: repo://ttmp/2026/12/16/CTK-CL-023--qualify-the-combined-common-lisp-compiler-and-runtime/scripts/02-compare.py
      Note: Registry qualification
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/r10231-comparison.txt
      Note: Checked historical control
ExternalSources: []
Summary: Integrate the two development tracks, reassess shared abstractions and select supported deployment policies.
LastUpdated: 2026-12-16T10:25:12.360295891-05:00
WhatFor: Making a performance decision for the shared toolkit and Common Lisp
WhenToUse: Use before changing defaults or making a performance claim.
---

# Making a performance decision for the shared toolkit and Common Lisp

**CTK-CL-PERF-07** · Milestone D · [Performance roadmap](../../CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/design-doc/01-making-common-lisp-programs-fast-to-build-start-and-run.md)

## What this review must decide

A candidate can improve a tight arithmetic loop, slow down system bootstrap and increase the amount of native code retained by a single closure. The purpose of this milestone is to decide which policies to support for which workloads, and how much of the implementation belongs in the compiler toolkit. Publish the measurements and decisions together. A reader should be able to reproduce a negative result as easily as a positive one.

The review covers the integrated Common Lisp implementation, its existing source and image deployments and any new policies actually implemented by [PERF-02](../../CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/design-doc/01-keeping-arithmetic-calls-in-native-code-across-live-definitions.md) through [PERF-06](../../CTK-CL-PERF-06--persistent-native-code-and-fast-lisp-application-startup/design-doc/01-restoring-a-compiled-lisp-application-without-rebuilding-its-native-code.md). Use the baseline from [PERF-01](../../CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/design-doc/01-measuring-compiler-cost-execution-and-memory-on-matched-common-lisp-workloads.md). Include x86-64 and AArch64 correctness on the supported Linux hosts. Controlled timing and SBCL evidence come from uu. Do not project x86-64 performance onto bling. Scope any new claim to the exact tested artifacts, inputs and configurations.

## Establish a candidate before running expensive jobs

```text
baseline revision + immutable fixtures       candidate revision
                |                                   |
          archived records                dependency and ABI review
                |                                   |
                +------ matched correctness --------+
                                   |
                         disposition by name
                                   |
               matched timings and memory diagnostics
                                   |
                deployment decisions + toolkit review
                                   |
                        qualification record
```

Create a manifest in this ticket's `sources/`. Give each input a path, digest, owner and expected use. Include the starting and final trees, policies, target, tools, Gate configuration, exact corpus, test names, expected output, instrumentation mode, run order and application launch sequence. Mark a working snapshot explicitly. A commit alone does not identify uncommitted ticket inputs. Preserve previous receipts when a candidate changes.

Use [the prior deployment fixture](../../../../../../ttmp/2026/12/16/CTK-CL-023--qualify-the-combined-common-lisp-compiler-and-runtime/scripts/01-deployment.mjs), [arithmetic source](../../../../../../ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/03-workload.lisp), [application system worker](../../../../../../ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/71-system-bench.ts) and the held-out application selected in PERF-01. Record what was used to choose policies and what remained unseen. Once the held-out trace is used to tune a selector it becomes training data. Replace it with a separate trace or narrow the claim.

## Review the architecture before accepting default behavior

Read [the toolkit API checklist](../../../../../../packages/toolkit/docs/api-design.md), [the optimization study method](../../../../../../packages/toolkit/docs/optimization-studies.md) and the changed public guides. For every shared change name a second real caller and show the behavior the two callers genuinely need. A second hypothetical language is insufficient evidence for a new framework.

| Concern | Existing owner | Review question |
|---|---|---|
| Binding, tracing, multiple values, dynamic control | [Common Lisp machine](../../../../../../apps/common-lisp/src/world/machine.ts) | Can a shared target execute without understanding Lisp names? |
| Flow facts, proofs and frame maps | [Native stages](../../../../../../apps/common-lisp/src/world/native.ts) and verifier | Are assumptions checked before lowering and after reentry? |
| Optional transforms | [Mid pipeline](../../../../../../packages/mid/src/opt/pipeline.ts) | Can a caller select, explain and replay an occurrence? |
| Stages, observation, plan grammar | [Toolkit](../../../../../../packages/toolkit/src/index.ts) | Does a non-Mid pass use the same primitives? |
| Checked executable and lease | [Run](../../../../../../packages/run/src/native/window-image.ts) | Are extent, export and lifetime contracts independent of Lisp policy? |
| Artifacts, bindings and ASDF invalidation | [Image](../../../../../../apps/common-lisp/src/world/image.ts) and [Systems](../../../../../../apps/common-lisp/src/systems.ts) | Are identities relocated and phase effects preserved? |

Use [Scheme's stage graph](../../../../../../apps/scheme/src/index.ts) and [its Mid builder](../../../../../../apps/scheme/src/lower.ts) as a second client for generic stage and plan observation. The direct and checked paths give a useful test of whether an inspection request evaluates stages. Scheme has its own memory representation. It is not evidence that a Lisp activation window generalizes. For Run, compare an ordinary ephemeral window with an installed native application. Keep language-specific policy in Common Lisp if the proposed shared service has no independent consumer.

### Require three caller examples for an API change

The following existing operations serve as a control. Add examples for any new public surface beside them.

```ts
import { Session, native, onEntry } from '@go-go-golems/ctk-common-lisp'
import { nativeWindow } from '@go-go-golems/ctk-run/window'
import { mid } from '@go-go-golems/ctk-mid'

const simple = new Session().use(native(nativeWindow))
simple.close()

const plan = mid.standard.derive('review')
  .doc(({ params }) => ({ summary: 'Inline limit ' + params.maxCallee }))
const backend = native(nativeWindow).plan(plan)
  .specialize(site => site.kind !== 'loop')
const deployment = onEntry(backend).when(entry => entry.id !== 0)

const description = plan.steps().describe()
const help = deployment.help()
```

A builder edit changes future choices. Passive description must not select a site, install a pool or open an executable. Calling contextual help may evaluate its documentation lambda. Record when selection, observation and service callbacks actually occur. Avoid adding a new named convenience method when a stage or step view already exposes the needed control. Compare with [entry tests](../../../../../../apps/common-lisp/test/entry.test.ts) and [numeric tests](../../../../../../apps/common-lisp/test/numeric.test.ts).

## Prove that the same programs still run

### A disposition is a result attached to a named case

The [historical comparison](../../../../../../ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/r10231-comparison.txt) checks r10231 against r8844 on VM and native deployments for both architectures. Each profile registered 21,830 names, omitted two, passed 21,818 and failed ten. [The CL-018 decision](../../../../../../ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/92-release-decision-candidate-matrix-and-reproducible-evidence.md) explains the four LOOP final-index disagreements, six numeric FORMAT cases and the two omitted pathname cases. The old counts are evidence for comparison, not a target to manufacture. A fixed discrepancy is valuable when its cause and new expected answer are reviewed.

```text
for each deployment and architecture:
    verify archive, random state, registration and case identities
    index both registries by unique name
    inspect missing and newly present names explicitly
    for each common name:
        compare disposition and diagnostic payload
        report changes with the reproducer and first differing value
    compare path coverage and explain counter differences separately
require independent review of every unexplained semantic change
```

Start with [the existing comparator](../../../../../../ttmp/2026/12/16/CTK-CL-023--qualify-the-combined-common-lisp-compiler-and-runtime/scripts/02-compare.py). It pins the historical baseline. Extend the input selection for the PERF-01 control if needed. Never relabel a different archive as the recorded baseline. Retain raw failures even when a comparison is accepted. Equal pass counts can hide a newly failing test and an unrelated fix.

### Exercise contracts the corpus does not cover

- **Live calls.** Test helper replacement, old closures, changed arithmetic operators, tracing, forced range misses, backedge exhaustion, visible stores and late promotion. Check dynamic effects and packets as well as numeric results.
- **Compilation.** Load source and compiled files, edit a provider, restore the saved application and invoke ASDF again. Check compile-time effects, initializer order, passive inspection and reentry during a compilation decision.
- **Frames and memory.** Force a materialization during nested calls. Keep a pending cleanup or multiple-value packet alive across a collection. Compare retained and released populations, weak edges, callbacks, storage recovery and code lease release.
- **Deployment.** Execute independent fresh-process launches, compatible and incompatible products, an incomplete publication and eviction with a live old session. Verify explicit application start and the currently selected receiving policy.
- **Applications.** Retain direct and preloaded CL-PPCRE runs, source and restored system workers, stream behavior and a real request after an edit. Check answers with the fixed input corpus.

Keep the r10293 character case dispute separate from the six archived numeric FORMAT discrepancies. Confirm that the corrected driver asserts the exact intended case behavior, records the reference difference and runs its later field checks. The previous full PR request was prevented by the Gate server mismatch. It supplies no full verdict for this milestone.

### Run and document the right Gate work

Read [the user guide](../../../../../../tools/gate/docs/user-guide.md), [feature playbook](../../../../../../tools/gate/docs/playbook-feature-tests.md) and [event definitions](../../../../../../.gate.d/90-events.ts). A branch worker requests `test` during development and `checkpoint` at a milestone with the actual branch start. Check the planned reach first. Register new fixtures in the owning ticket. Promote required configuration and unlink local overrides before final review.

```sh
npm run gate -- plan checkpoint --base <branch-start>
npm run gate -- checkpoint --base <branch-start>
npm run gate -- wait <request-id>
```

The coordinator requests the final `pr` verdict when shared compiler code is reached. A confined application change follows the documented narrowed checkpoint policy on both hosts. State the exact included suites and reasons. Preserve every not-run item as missing evidence. The Lisp VM comparison is an application deployment. It does not require adding Gate's optional interpreter or RV32 emulator engines. A changed toolkit source also carries its documented public types, distribution and QuickJS obligations.

## Decide by workload

Choose the simplest deployment that preserves the supported behavior and explains the measured costs. Compare alternatives with matching order, total work and tool versions. Do not take the fastest value from unrelated jobs.

| Use | Primary interval | Costs that can overturn the choice |
|---|---|---|
| Interactive development | Edit to next correct answer | Repeated cold compilation, stalls, old code held live |
| One-shot command | Process start to completed output | Installation and bootstrap, resident peak |
| Installed application | Restore through first useful action | Publication, disk usage, missed reuse, edit invalidation |
| Sustained service | Same requests completed per elapsed time | Tail stalls, collection, correctness under reentry, code growth |

For each row compare VM, existing native, the simplest selector and the final candidate. Isolate the contribution of each major change with a paired omission where feasible. Repeat an entire rotation if direction depends on order. Report raw pairs, medians and spread. Describe application latency distributions only when individual requests were recorded. A batch average cannot establish a tail percentile. Include generated invocations, link bytes, storage and retained objects alongside wall and CPU time. Explain residual variance. Speed and size remain reported evidence.

Adopt a default when the paired results support the intended workload, its effects are correct and its additional maintenance and resource costs are justified. Keep a specialized option when the gain depends on an explicit workload property. Remove an experiment that adds an unneeded second path. When the comparison is inconclusive, retain the current policy and name the measurement that could change the decision.

## Publish the decision

Provide reproducible commands, manifest, Gate receipts, per-name changes, workload table, unresolved issues and a concise user-facing explanation of the supported defaults. Update the application README, public package guides and any changed design decisions. Link each recommendation to a tested revision and state what evidence remains missing. Return to [the parent roadmap](../../CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/design-doc/01-making-common-lisp-programs-fast-to-build-start-and-run.md) with accepted, rejected and deferred decisions, including whether further shared work is warranted.

## Later

- Cross-machine speed ratios need independent controlled timing infrastructure for each host.
- Future language conformance work should use its own case-by-case disposition review.

## 2026-12-16 revision for the ordered registry

The unit of comparison is a completed upstream RT execution in one world, in registration order. Run the existing [CL-018 whole-registry suites](../../../15/CTK-CL-018--common-lisp-release-qualification/gate/52-observe.ts) on uu and bling for the application VM and `native(nativeWindow)`. This establishes four independent observations. A separate, optional request uses the same two native profiles and `native(nativeWindow).stack(8192)`. Its 8,192 i64 words provide 65,536 bytes of private frame storage, one WebAssembly page. This fixes a reproducible experimental input. The executable also needs metadata and ordinary exchange lanes. The budget is neither a measured optimum nor the application's default.

### Preserve the evaluator and identify the path

The [existing runner](../../../15/CTK-CL-018--common-lisp-release-qualification/scripts/03-run.mjs) already owns RT registration, the LOAD context, each call to `DO-TEST`, the live pending predicate, chapter reconciliation and the two hashes. Make that loop callable with a backend and per-case reporting function. Its CLI still selects the existing deployment by default. A second copy could silently change execution order or fail to preserve state between chapters. A region observer disables the experimental stack, so sample `session.describe().native` immediately before and after a case instead. Include the stack measurements in the packed transcript, alongside each result. Keep the upstream result row unchanged.

The comparison accepts complete packed Gate log tails from a single request per configuration. Verify the request, suite, host and successful job, then run [the original ledger and matrix](../../../15/CTK-CL-018--common-lisp-release-qualification/scripts/15-matrix.py) and [the CL-023 comparison](../../CTK-CL-023--qualify-the-combined-common-lisp-compiler-and-runtime/scripts/02-compare.py). Check the fixed inputs independently for both archived controls. Preserve the CTK-only name and the two named omissions in every projection. Refuse to qualify a partial log, chapter smoke run, missing profile, or changed order. Keep each request's raw logs separate. A successful Gate observation only shows that the evaluator completed. Review changes in status and full failure text by name, even when aggregate counts agree.

```text
r8844  ────┐
r10231 ────┼── verify each packed transcript ── join by profile and name
candidate ─┘                                 │
optional native stack ── same guards ─────────┤
                                              ├── disposition, original failure payload
                                              └── calls, stack coverage and resource reports
```

For the optional stack request distinguish `stackRuns` from `stackCalls`. A segment can publish a service before admitting any nested call. `stackPublished` counts frames returned to the machine, `stackFull` counts capacity exits, and `stackPeak` is the process maximum so far. A difference in that maximum does not give the current test's peak. Retain case names even if all counters are zero. A deployment enabled on the command line is insufficient evidence of exercised code. Include an independent named recursive function to validate the counter when a chapter does not take this path.

### Feasibility and acceptance

The four original observations took 177 minutes 26 seconds together in r8844 and about 136.5 minutes in r10231. These are historical wall intervals for concurrent work. Two more native workers mean 43,656 additional evaluations if all expected names remain eligible. Gate scheduling times are planning estimates. The stack path has no full-registry timing yet. Start with the 75 active cases of `system-construction`, the smallest complete chapter in r8844, on both architectures. Compare actual case outcomes with the archived slice and run negative controls for identity, omissions, changed failure text and incomplete stack records. The small check cannot establish preservation of global state across all chapters.

Run the full four-profile comparison on the integrated candidate. Keep the optional observation separate and review its scope from the recorded case counters before deciding whether it merits a qualification claim. The VM and native workers both finish registration before selecting a backend. This tests execution of code compiled by those workers and leaves the existing bootstrap scope intact. Report differences in coverage, time, memory and machine counters independently of language results.

## Candidate review and implementation commitments

The first integrated candidate is `e544e74`. It contains the helper, grouped installation, bounded stack, packed heap, optional scanner and private native store work. This revision is immutable. Take a detached worktree per deployment and record exact identities. Use the [qualification procedure](../reference/01-running-and-reconciling-the-common-lisp-qualification-registries.md) for both ordinary deployments and the separate one-page native stack. The compiler controls, evidence and source include the earlier PERF-01 controls. An incremental rerun of just the smoke chapter would be cheaper, but it exercised no stack pushes in the actual registry and cannot settle coverage. Six complete profiles are feasible within the current measurement window.

Keep the shared toolkit review distinct from the language disposition join. Check the unchanged normal deployment, explicit opt-ins and combinations. A counter of zero for an optional path is evidence about this input only. Include deterministic programs with known nonzero path counts. Evaluate the earlier three workload protocols using the same file contents and paired alternatives. Validate actual published values, redefinition, cleanup, last-owner release and cold versus restored execution. The opt-in experiments require separate recommendations because one can trade preparation for runtime, while another trades retained memory for fewer openings. The final report must distinguish measured cases and limits from future work.

## Composition checks after the individual measurements

The individual controls do not establish that the optimizations remain compatible. In particular, published stack words must survive reuse of a mapped product, a collection by a different scanner, and a later suspension that enters the same function again. The integrated jobs use the production entry points without changing the frozen compiler. They record counts for an actual visit to each path. A process which silently uses the VM for every call cannot supply this evidence.

### A second client for the Run changes

Use the existing ordered pattern compiler in `apps/match`. Its two-Boolean classification example is exhaustive, with three actions and two decision strategies. This finite domain has four inputs. It can be enumerated completely. The experiment accepts unguarded Boolean decision graphs with constant integer actions. Projecting constructors or invoking action closures would need a separate layout and calling convention. Those belong to future pattern compiler work.

```text
match.cases → matrix → coverage
                   └→ leftmost decision ───────┐
                   └→ discriminating decision ─┼→ Mid module
                                               └→ Run windows
                                                     ├→ handle A, local 0
                                                     └→ handle B, local 0
```

Use `match.compiler` and retain the normal host evaluation of each resulting `Program` as the oracle. Lower each graph once into one function using `mid.program`. At a switch, test the bit for the selected subject and branch to the existing successors. At an accepting node, store the designated constant. The optional specialization stays in a script. There is no case for teaching the production matcher an ABI limited to this fixture.

A window contains a byte offset, the four input words and a result word. The four word offsets are 0, 8, 16 and 24. Masking the variable base with 24 bounds it to those choices. The input starts one word into the window. Use both strategies in one library and distinct action results per owner. Call every possible input, evict the persisted product while mappings remain open, release one handle and keep using the other. This independently exercises bounded addressing, owner-local indices and the separation of product and executable lifetime. A fixed-address arithmetic example would not exercise the changed verifier. Compiling an entire separate language would add unrelated work.

### A restored Common Lisp application

Use PERF-06's pinned ASDF fixture and application service registration. Add the helper loop from CL-022, the recursive multi-value calculation from PERF-04, and a debugger stop with a nonlocal restart. Source, saved image and native product are different inputs. The image producer uses the VM. The consumers start in independent processes and supply their own world through `restore(bytes, configure, undefined, world)`. This existing parameter accepts either `new World(new Heap())` or a world with the optional `NativeHeap`.

```text
produce one image with ASDF components and the call tests
open it with grouped installation and a private word budget
    record actual product publications or hits
    check initializers, ordinary answers and generated pushes
    enter the debugger, reenter compiled code, collect, restart
    save one old callable and replace the live definition
    collect, check both old and new calls, release the old callable
    close the receiver, check every library was released
repeat with the other scanner, then change the deployment build
```

Reuse the one-page PERF-04 budget to make any change in coverage visible. Test the same scanner in a later receiver and the other scanner against the same native product. Merely constructing `NativeHeap` would not establish a collection. Require a measured increase in collection count and verify the heap after the debugger has reentered the application. Reopening with a changed deployment identity must prepare a new product. The simpler single-session test would leave out image isolation and the executable lookup entirely. Conversely, a full repeated ANSI registry run for every cross product of optional policies would consume hours while offering very little control over whether the exact transitions occurred.

The test programs use the platform's private temporary directories and an explicit build identity only for the duration of one Gate job. The deployment interface remains Linux-specific and requires a trusted owner-controlled directory. Existing product tests independently cover invalid and interrupted writes.

## Later

- A general match backend needs typed field representation and a calling convention for effects. The second-client study needs only its finite Boolean fragment.
- A profile-guided default requires a representative frequency distribution of calls and edits. These controlled workloads can establish costs and behavior independently.

### Results for the two clients

[The match check](../sources/20-match.log) passed in `r10887` on both hosts, twice per host. The leftmost program used six nodes and the host oracle took eight Boolean tests over all four inputs. Discriminating choice used five nodes and six tests. The native outputs agreed in all positions and with distinct action values for the two owners. Eviction removed a 13,824-byte product on [x86-64](../sources/20-match-x64.txt) and a 67,528-byte product on [AArch64](../sources/20-match-arm64.txt), including the digest. The surviving partitions remained callable after eviction and the sibling close. These are structural counts and correctness results. The program does not record elapsed time.

[The receiver check](../sources/21-combined.log) passed in `r10890`. Each checks setting on [uu](../sources/21-combined-x64.txt) and [bling](../sources/21-combined-arm64.txt) ran a fresh producer and four consumers. The nineteen selected units formed two groups. Both the ordinary warm world and a new world using the C scanner got two product hits. A changed build published two fresh entries. The consumers each reported 503 generated pushes and 27 published frames. The five-frame debugger check ran once, preserved the old argument list across a nested evaluation and collection, and ran the cleanup exactly once. The old helper returned five, while the edited loop returned 21 for three iterations. Closing each session brought live native bytes to zero.

Reproduce with [the suite definitions](../gate/78-composition.ts), [the match lowering](../scripts/20-match.mjs), [the fresh-process driver](../scripts/21-combined.py) and [the combined application](../scripts/21-combined.mjs).

```sh
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/gate/78-composition.ts
npm run -s gate -- test --base e544e74 --also run/match-windows,cl/combined-receivers --suites run/match-windows,cl/combined-receivers --no-supersede
npm run -s gate -- unlink 78-composition.local.ts
```

## Comparing complete compiler revisions in a single request

The first integrated application run (`r10885`) reconstructed the correct report but charged 2.72–2.82 seconds through the first answer on the VM and 3.60–3.68 with the selected application functions. The corresponding earlier run (`r10619`) used a different host interval. The strong improvement for a named helper and the compact heap measurements do not establish that a complete application became faster. A direct before-and-after subtraction would attribute scheduling, clock and cache effects to the code.

Compare three installations of the production workspace closure. Use the previous merge `ab414dc`, the same code with only the compact `world/heap.ts` substituted, and the complete candidate `e544e74`. The middle case is an experimental ablation. It tests the effect of the storage replacement on the older execution path. It does not identify every interaction between storage and subsequent compiler changes. A full factorial with the original heap under the new scanner would require an invalid combination of internal interfaces. The scanner is an opt-in decision covered independently above.

Use the same `apps/common-lisp/scripts/stage.ts` and offline install flow as CL-018. The producer of the Gate snapshot extracts the small set of changed source paths from Git and records the digests of both projected inputs. The server has no dependency on Git history. The local overlay is temporary and is only needed to stage the older source tree. An installed manifest digest identifies each consumer. Make the independent stage and installation checks before launching production workers. No shipping package gains a control implementation.

```text
for each permutation of the three releases:
    for each release in order:
        copy pinned ASDF, Alexandria, CL-PPCRE and event-report
        bootstrap the system, measure cold and repeated builds, save
    use the first producer's complete cache and image for this order
    for each of VM and selected application on entry:
        for each release in order:
            make a private copy of the common system
            restore the application in a fresh process
            verify first, repeat, captures, same-date edit, re-entry and close
pair baseline and candidate within each order before taking medians
```

There are six permutations. Each release occupies each position twice and supplies the common image twice. Each pair occurs in both relative orders equally often. This supplies eighteen cold builds and thirty-six fresh consumers. Alternating which deployment runs first avoids tying the later program measurements to a single policy. In the untimed Gate check use one permutation to prove staging and the actual source and receiving paths. The timed reader rejects missing positions, differing source inputs, unanswered calls and a consumer whose image differs from that order's producer. Verify the same token capture offsets, changed component names, output values and final release counts as PERF-01. Report first response, cold build, post-edit response, full process and peak RSS. A width of one program family cannot support a universal claim about all Lisp programs.

## Distinguishing allocation, tracing and the cost of a suspended call

The earlier stack run measured a sum with a pair operation at its leaf. A single result cannot say how much time the collector took. The raw `r10991` records include `gc_cpu_us` from the CL-016 worker, which times `Heap.compact` in the generated workload. Across four calibrated stack batches with `allocate-batch(16)`, 14,336 calls allocated 344,064 bytes of Lisp arena data and triggered seven collections. The collector used 44,160 of 1,655,737 CPU microseconds. Two batches recorded no Lisp collections at all. These counters exclude V8's collector and do not measure the cost of crossing into JavaScript separately.

### A matched leaf experiment

Use a family of recursive sums with the same outer computation. Each bottom expression evaluates to zero. At depth `n` all variants must return `n × (n + 1) / 2`. The supported inputs are exactly the four source functions in `scripts/24-boundary.lisp` at nonnegative depths 0, 1, 16 and 64. The first two expose a single frame and one waiting caller. Depth 16 is the earlier application of interest. The fourfold increase to 64 checks whether a conclusion depends on that particular depth, with sufficient capacity for the whole call chain in the existing PERF-04 segment.

| Bottom expression | Services expected with native stack | Lisp pair allocations per result |
|---|---:|---:|
| `0` | 0 | 0 |
| `(car '(0))` | 1 | 0 |
| `(car (nth 0 '((0))))` | 2 | 0 |
| `(car (cons 0 nil))` | 2 | 1 |

The literal list is built at load time. The second two-service expression reads the first item of that list. Both two-service cases call a two-argument primitive, then a one-argument primitive on the resulting pair. `NTH` and `CONS` have different local implementations. Their difference estimates the end-to-end change for this replacement, which includes the cost of checking the list. It cannot identify an exact allocator instruction cost. The simpler comparison between returning zero and allocating a pair would change both the runtime transitions and the allocation.

```text
evaluate f(n)
    generated code records every caller waiting to add its n
    at the leaf
        return zero directly or request a service
        if a service is needed
            publish all live frames and continuation positions
            run the service in the existing language machine
    add the waiting integers, check the sum and count transfers
```

Read [the packed stack decoder](../../../../../../apps/common-lisp/src/world/native-stack.ts), [the machine's adopt method](../../../../../../apps/common-lisp/src/world/machine.ts), [pair and list primitives](../../../../../../apps/common-lisp/src/world/primitives.ts) and [the heap](../../../../../../apps/common-lisp/src/world/heap.ts) in that order. Each suspended caller will resume after its call. The innermost function still has the primitive operands. Tracing must be able to reach every live word before allocating a new object. Publishing frames preserves pending work without repeating earlier side effects.

Reuse the CL-022 protocol for all four PERF-04 engine rotations. Its paired process driver checks results, chooses a batch to control timer error, and issues a collection before the measured batch. Record both fresh and steady observations. Check allocation, publication, runtime requests, invocation counts and exhaustion for each CTK sample. SBCL may eliminate the pair entirely. It is an independent answer and performance reference. The collector estimate is limited to this measured program and excludes JavaScript memory management. Keep this experiment in the ticket until there is independent semantic evidence for a change to generated code.

## Final evidence and updated implementation choices

The first integrated candidate remains `e544e74`. The executable studies were added independently. Use the [input manifest](../sources/15-inputs.tsv) for each revision and the [report](../reference/41-where-a-compiled-common-lisp-program-spends-its-time.md) for the detailed interpretation. The host pair agreed on correctness. Timing applies to isolated x64 runs on uu.

### Release result

- [The ordinary language join](../sources/17-comparison.txt) compares by case name and failure text across six ordinary profiles. Each kept 21,818 passes, ten known failures and two explicit omissions. The [stack census](../sources/19-dispatch.txt) explains why 21,828 native cases with no stack chain cannot establish coverage of that path.
- [The integrated checkpoint](../sources/12-integrated.status.txt) passed 2,690 items. [All six upstream CL-PPCRE jobs](../sources/14-combined.status.txt) checked 1,624 Perl fixtures and 80 simple cases each on source, native and preloaded deployments, with five upstream skips.
- [The 12 measurements](../sources/13-timings.tsv) include two full release comparisons. The integrated producer saved a median 5.38 and 3.86 seconds in the two campaigns and about 30 MiB of peak RSS. The VM restore showed increases in peak memory and usually in time through the first answer. A matched request experiment still favored the VM over automatic native installation for event reporting.
- [The residency controls](../reference/40-resident-memory-ownership-and-control-experiments.md) isolate a substantial contribution from V8 page reuse on x64. The [local function experiment](../reference/30-eliminating-unused-flet-allocations.md) shows why erasing closures solely by lexical use count changes debug state.
- The shared Run ownership checks now include [a pattern compiler](../scripts/20-match.mjs) and [a combined restored application](../scripts/21-combined.mjs). Reuse, eviction while referenced, revision invalidation and independent results all contribute to the contract.

### Instructions for a subsequent release

Use the preceding decision as the baseline. Preserve explicit deployment choices. Attach a new file or function selector to a measured image, report its accepted transitions and compare unchanged clients in fresh processes. [PERF-08](../../CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/index.md) starts that work. [PERF-12](../../CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/index.md) adds a second application. Reuse [the registry reader](../scripts/02-compare.py) and [the service client](../scripts/50-drive.py). Keep new request output in the new ticket so that the earlier receipts remain auditable.
