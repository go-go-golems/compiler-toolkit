---
Title: Qualifying a long running Common Lisp compiler and runtime
Ticket: CTK-CL-018
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/test/ANSI.md
      Note: Historical translation domain
    - Path: repo://tools/gate/records.ts
      Note: Item records and outcomes
    - Path: repo://tools/gate/verdict.ts
      Note: Verdict aggregation
    - Path: repo://ttmp/2026/12/13/CTK-CL-006--compile-common-lisp-strings-and-characters/sources/summary.json
      Note: Pinned ANSI registration counts
    - Path: repo://ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs
      Note: Reviewed identity baseline
    - Path: repo://ttmp/2026/12/15/CTK-CL-012--common-lisp-macro-expansion-and-compilation-phases/sources/vm-fixed-set.tsv
      Note: Latest design-time outcomes
ExternalSources: []
Summary: Auditable Common Lisp release qualification
LastUpdated: 2026-12-15T10:05:54.753688503-05:00
WhatFor: Relate language obligations to platform, endurance, upgrade and workload observations.
WhenToUse: Read before revising the design and starting implementation.
---

# Qualifying a long running Common Lisp compiler and runtime

## What would justify shipping this implementation?

Qualification asks whether a particular revision can perform the work promised to its users on each supported platform. A compiler release needs a statement about the language it accepts, the systems users can load, the results of running those systems and how failures affect a live session. Each statement needs evidence that another engineer can reproduce.

Consider `SETF-AREF.4`. This is the name of a test in the pinned Common Lisp registry. A registry records the tests defined by the upstream suite. A test's presence says nothing about whether this implementation has run it. At CL-011 the compiler for the bytecode virtual machine (VM) rejected the expression with `unsupported place`. At CL-012 the same identity matched a reference result. Neither record establishes native execution, the behavior of displaced arrays or survival of an allocation failure. These are separate claims.

The release procedure will preserve this distinction. A **candidate** is a fixed source tree and its declared dependencies, toolchains and configuration. A **profile** is a supported combination of platform and execution settings. A **requirement** states an observable obligation of the product. Each accepted requirement must point to observations for every profile where it applies. A missing profile is a gap in the decision.

**Supported domain.** Qualify the trusted, synchronous Common Lisp implementation formed by the roadmap through CL-017. Cover the VM, native execution on Linux x86-64 and AArch64, compilation and loading in separate sessions, the declared application and library set, the image and foreign interfaces actually supported at entry, and debugger use in interactive and batch modes. Include the full standard in the requirements inventory even when evidence is missing. Name every restriction in the public support statement. An explicitly limited preview can be evaluated against a narrower product commitment. It cannot claim ANSI conformance by reducing the standard's scope.

This initial design is based on `ca43b40`. Before implementation retrieve the latest completed ticket and retrospective reports, reproduce their evidence from the proposed release tree, and replace all historical counts below with an annotated comparison. Preserve both generations. Confirm supported host images, native dependencies, artifact revisions and application commitments before setting the release criteria.

## Read the current evidence correctly

The [upstream ANSI tests](https://github.com/sbcl/ansi-test) are a source of executable examples. Registration identifies named tests and their expected values. The local harness supplies any helper definitions needed to execute an expression. A differential run executes a chosen input under another implementation, such as SBCL, and compares the observations. A semantic obligation can require many such cases, and a single case can exercise many obligations.

| Historical source under `ttmp/2026/12/` | What it actually records |
|---|---|
| `13/CTK-CL-006*/sources/summary.json` and `inventory.tsv` | 21,829 names at `b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b`. Registration states include 21,823 pending, four disabled and two omitted by the upstream driver. |
| `14/CTK-CL-011*/sources/vm-fixed-set.tsv` | A reviewed selection of 800 original expressions. The first run matched 766. |
| `15/CTK-CL-012*/sources/vm-fixed-set.tsv` and `oracle-summary.txt` | The same 800 names matched. The summary groups contain 408 verified, 27 verified with helper, 357 additional and eight additional with helper. |
| `15/CTK-CL-012*/sources/cl012-first-oracle.txt` | Local x64 Gate tree `556504ede2f1f5dd`. Its one successful wrapper process ran the reviewed differential set. |

I compared the two saved ledgers by name while preparing this guide. All 766 prior matches remained matches. Ten cases previously blocked by a missing function and 24 compiler refusals became matches. The additional 21,029 registry names are outside that comparison. The subtraction is a coverage boundary, not a failure count. `apps/common-lisp/test/ANSI.md` also describes 24 translated calling-convention fixtures. They test the independent representation of the same behavior and must never increase the original-source count.

The historical selection demonstrates a risk in simple count checks. Suppose one new identity begins to work but `SETF-AREF.4` fails again. The count could remain unchanged. Compare identity sets and retain the specific reason as well as totals. The current `CTK-CL-011*/scripts/04-differential.mjs` checks approved membership and now requires every selected expression to match. The permanent release runner needs to generalize that check to more cohorts and configurations.

## Establish the language obligations

Use the [HyperSpec's conformance section](https://www.lispworks.com/documentation/HyperSpec/Body/01_ea.htm) as a navigation aid for a clause-by-clause review. The [required language features](https://www.lispworks.com/documentation/HyperSpec/Body/01_eaa.htm) include deprecated features. The implementation must describe [implementation-defined choices](https://www.lispworks.com/documentation/HyperSpec/Body/01_eab.htm) and separately identify [extensions](https://www.lispworks.com/documentation/HyperSpec/Body/01_eac.htm). Agreement with one SBCL version cannot settle the behavior of every implementation.

Build a checked requirements catalog in the application using stable clause identifiers. Include reader syntax, special operators, functions, macros, dynamic variables, types, conditions, generic functions, file phases and interaction rules. The symbol inventory in `apps/common-lisp/src/world/names.ts` helps locate omissions. Exporting a symbol proves name availability only. Add requirements that have no unique symbol, such as lexical shadowing or a cleanup superseding a pending transfer.

For each entry record the applicable profiles, normative reference, allowed observations, implementation choice where relevant, supporting cases and remaining defect links. Track the distinctions in the [glossary](https://www.lispworks.com/documentation/HyperSpec/Body/26_glo_i.htm).

- For a specified result compare the ordered values, effects and relevant identities or conditions. A mismatch needs investigation even if the current reference implementation agrees with the candidate.
- For an implementation-defined choice compare behavior with this release's documentation. Probe the reference's different documented choice independently.
- For deliberately unspecified behavior check the permitted properties only. Exclude undefined programs from conformance claims with a reason and keep any robustness test separately.
- For extensions such as image restoration compare the explicit product contract. Do not count extension tests as language clauses.

For SETF of an array element, relate the generalized place requirement to the [subform evaluation rules](https://www.lispworks.com/documentation/HyperSpec/Body/05_aaa.htm) and the array access requirement. Add an authored companion that makes duplicate evaluation observable.

```lisp
(let ((v (vector 3 5)) (n -1))
  (values (incf (aref v (incf n)) 7) n (aref v 0)))
```

The VM groups a computation’s returned values into an ordered packet. A successful execution returns the packet `[10, 0, 10]`. Record this under a new local test identity. Never substitute it for the upstream source. Also test an index with a wrong type and an index outside the array's dimensions, checking the conditions the standard and documented safety policy require.

## Build the qualification runner

A test description identifies what must run. An observation identifies what did run. Keep the expected manifest independent of the process that produces results. Otherwise a failing process that stops halfway could appear to have passed its own shortened list.

```text
pinned registry + reviewed sources     language catalog + platform policy
                 |                                  |
                 +-------- expected manifest -------+
                                   |
                Gate schedules each profile and shard
                                   |
            VM / native / file / system / endurance runs
                                   |
               observations + raw logs + tool identities
                                   |
                 join by requirement, case and profile
                                   |
           uncovered obligations, regressions, decision
```

A shard is a separately scheduled subset of cases. Preserve dependencies between cases when they intentionally share a package or change the language environment. A fresh Session per isolated expression is appropriate for the current reviewed selection. It would hide cross-form behavior in an application or an ordered upstream suite. Run both the complete reviewed upstream harness and focused isolated replays. Reuse the original test definitions, helper bodies, package declarations and reader settings. Keep registration and test execution separate so a source form need not be evaluated merely to count it.

Inspect these files before implementing the runner.

1. `ttmp/2026/12/13/CTK-CL-004*/scripts/02-register.lisp` registers pinned forms with SBCL. The CTK-CL-006 inventory records origins including generated and unlocated definitions. Recover names through the original upstream generator where applicable. Retain unresolved origins in the denominator.
2. `ttmp/2026/12/13/CTK-COVERAGE-001*/gate/74-inventory.ts` defines the archive pin and Gate fetch job. Verify the archive digest and source revision before registration. Pin the host reference version and its startup options.
3. `ttmp/2026/12/14/CTK-CL-011*/scripts/04-differential.mjs` selects reviewed inputs and encodes observations. Its current packet encoder rejects circular pairs. Replace that limitation with a graph representation when the selected tests require it.
4. `tools/gate/records.ts` defines `ctk-records/2` and `ItemRecord`. Gate consumes completed item lines and computes counts in `tools/gate/verdict.ts`. Reuse the reporter contract and add a separate durable observation stream for Lisp-specific detail. Gate's outcome vocabulary already includes `not-run`, `skip`, `timeout` and `error`.
5. `.gate.d/10-suites-packages.ts` and `.gate.d/90-events.ts` govern suite registration and selection. Move durable qualification runners into the application and permanent configuration once proven. The release must not depend on a private worktree link.

### Store observations that can distinguish outcomes

The proposed internal record below supplements a Gate item. The runner should expose a typed data schema for saved evidence. Its author-facing planner can use the existing toolkit collections and stage inspection.

```ts
type Observation = {
  candidate: Digest
  profile: ProfileId
  caseId: CaseId
  sourceDigest: Digest
  requirements: RequirementId[]
  mode: ExecutionMode
  harness: HarnessIdentity
  outcome: GateOutcome
  evidence: ArtifactRef[]
  actual: ObservedBehavior
  nativeEntries: FunctionIdentity[]
}
```

The case ID includes registry revision, chapter and name or the namespace of a local fixture. Record the helper revision independently. A changed upstream expression with the same name needs an explicit review. Stable comparison within one revision uses the source digest as well. A reference observation records its own executable and host identity. A native profile must prove the named functions were compiled and entered. Bytecode fallback is a valid product behavior where declared, but a VM-only execution cannot qualify a native compilation requirement.

Encode an observation as an ordered result packet plus a graph of objects and ordered effects. Zero values differ from one NIL. Store characters by scalar value, numbers by exact representation where required and floats with their declared format. Define numeric tolerances from the operation's target precision or the reference's documented error bound. Publish the reasoning for each approximate comparison. Preserve aliases and cycles with per-observation node IDs. Normalize implementation-specific handles without erasing identity comparisons the test is meant to exercise.

Record conditions by class, pertinent slots, dynamic handler order, restart selection and the final values or termination. An unrelated host exception cannot satisfy SIGNALS-ERROR. Check type-error datum and expected type where required. File tests must distinguish compile-time effects, load-time effects and execution. Compare application-level outputs as well as intermediate checksums. Store the smallest reproducible input and first divergent observation for each disagreement.

```text
for expected in manifest:
    observed = finalizedResults.lookup(expected.identity)
    if no completed observation:
        report missing execution with job identity
    else:
        check source, harness, candidate and profile
        compare according to requirement and expected behavior
        record regression if a previously proven identity is lost

for requirement in catalog:
    join all applicable profiles, tests and documentation
    record proof or the particular missing obligation

publish disjoint per-case outcomes and separate requirement coverage
```

The following example shows how a reviewer should project the historical record onto a proposed matrix. It is not a new candidate verdict.

| Case | Profile | Evidence at CL-012 | Remaining proof |
|---|---|---|---|
| SETF-AREF.4 | x64 VM in a fresh Session | Matched in the reviewed x64 replay | Rerun the candidate and check the source digest |
| SETF-AREF.4 | AArch64 native | No proof from that replay | Run the same identity with native entry and result evidence |
| Local index-effect fixture | Both hosts, VM and native | Proposed above | Verify the ordered packet independently on every profile |

A case may support several clauses. Count its outcome once within a cohort and profile. A clause can have multiple required cases. Do not sum clause counts to obtain a total number of executed programs. Preserve failed attempts alongside reruns and distinguish infrastructure incidents from corrected compiler defects. Carry forward exclusions with owner, justification and a condition for reconsidering them.

## Qualify sustained execution

A compiler that runs a program once may still retain every previous version of its code. Exercise a persistent session with a controlled sequence of retained and released objects. `world/machine.ts` owns compiled metadata keyed by pool handles. `world/heap.ts` owns the traced heap. `Session.describe()` exposes machine and heap summaries. A process can leak native mappings or descriptors even if the Lisp heap looks stable.

| Workload | Intervention | Required observation |
|---|---|---|
| Interactive redefinition | Hold a closure, replace its function, collect, release the old closure and collect again | Both definitions behave correctly during overlap. The retired pool and native resource become reclaimable afterward. |
| Conditions and debugger | Signal inside nested handlers and protected code, inspect lexical state, invoke a restart and later abort a separate request | The selected restart sees live bindings. Cleanup runs once. The next request succeeds. |
| Resource pressure | Exercise configured heap limits, allocation during cleanup, interrupted file reads and a foreign callback that exits early | Observe the documented condition or termination and verify the documented recovery path. Preserve resource counts and the first failure. |
| Systems and upgrades | Build pinned real systems, edit a macro provider, reload a client and restore a saved image | Compare cold, warm, edited and restored histories with the project's expected outputs. |
| Native boundary | Force collection at every supported suspension site and invalidate a guard after a visible store | Match the VM history with no repeated mutation. Prove native entry and resume. |

Define the endurance interval from a stated service objective or a measured deployment history. Use the longest supported session and its observed definition churn, maximum live set and callback nesting to derive exposure. If no history exists, gather baseline traces under Gate and publish exactly how long and how much work was exercised. Do not extrapolate a short run into a long-term reliability promise.

At known quiescent points force a full collection, prune dead programs and record live object and pool ownership, open files, mappings, subprocesses, resident bytes and cumulative operations. Alternate fixed-live-set periods with explicit growth and release. Compare the repeated periods after initialization. Check exact invariants such as zero outstanding references to a released resource. Investigate retained memory by owner and separate allocator reservation from reachable data. Preserve the raw time series and a replayable event seed. A memory slope by itself cannot identify the leaking component.

## Build, install, upgrade and recover

Create two clean builds of the same candidate with pinned dependency archives, documented tools and deliberately different checkout roots. Record source, build instructions, generated-file provenance and resulting artifact digests. Determine which distributions promise [bit-for-bit reproducibility](https://reproducible-builds.org/docs/definition/). Compare their bytes for that specific same-build claim and investigate nondeterminism. Compiler correctness across revisions, languages or targets depends on observable behavior. Never require identical machine instructions from different optimizing plans.

Test an installed distribution outside the source checkout with its documented launcher and dependencies. Use the previous supported release and the candidate as producers and consumers. Run the matrix separately for portable compiled files, machine-specific caches and saved images. An intentionally incompatible schema should produce the documented incompatibility diagnostic, followed by a rebuild from trusted source when supported. If there is no prior release, generate a versioned fixture and describe it as a simulated migration. Document rollback using the previous application artifact and its own compatible state. Do not promise backwards compatibility that CL-017 never implemented.

Require a reviewed trust model for every entry point. Load trusted system definitions only, identify allowed foreign libraries and separate executable code from externally supplied data. Use disposable execution environments with explicit resource and file access policies for reviewed tests that need destructive operations. Keep the registry and original dispositions visible for tests that cannot safely run under the available isolation. Do not turn unreviewed source into an automatically executed workload.

## Gate procedure and release decision

1. Freeze a candidate and an expected manifest. Start with `npm run -s gate -- plan test --base <branch-base>`. Read Gate's user guide chapters 1 and 8 and its feature-test playbook. Keep temporary suites, inspection scripts and run artifacts under this ticket's `gate/`, `scripts/` and `sources/`. Promote the permanent suites and remove temporary links before a release verdict.
2. Submit the test event, then a reached-suites checkpoint on both hosts. Verify checks-off and checks-on, type checking, relevant language and backend suites, registry identities, fresh installations and application checksums. Keep an x64-only SBCL oracle distinct from both hosts' candidate execution. Do not silently infer AArch64 results from x64.
3. Have the coordinator obtain the repository's final verdict on the exact candidate. A shared compiler change needs the full PR event. Apply the documented narrowed checkpoint rule only for changes outside shared compiler code. Record request IDs, configuration digest, input tree, tool versions, required items, retries and unresolved or missing outcomes.
4. Register workloads with the timing family and submit `tools/bench/uu.sh LABEL …` for isolated measurements on uu. Separate startup, compilation, linking, steady calls, collection pauses and restoration. Retain distributions, system state and equivalent results. Report speed and size separately from correctness and explain regressions.
5. Publish a support matrix with one row per profile and links to the detailed records. Include a separate language choices and extensions document, a known-issues list, install and rollback instructions, an endurance report and an explicit decision for each intended claim.

A required failure, an unexecuted required profile, an unreviewed discrepancy or an unverified recovery guarantee prevents acceptance of the corresponding claim. An unsupported optional extension may be excluded only with a visible scope change and matching documentation. Missing required language behavior blocks an ANSI claim regardless of how many other cases pass. The release report must name the responsible reviewer and preserve enough evidence to reproduce each decision. Qualification itself does not authorize publication.

## Later

- New operating systems or architecture combinations require their own toolchain, application and recovery evidence.
- Concurrent evaluation needs an independent synchronization and reliability qualification once implemented.
- Hosted execution of arbitrary third-party code requires an isolation project outside this trusted runtime.
