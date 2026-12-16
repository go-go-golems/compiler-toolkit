---
Title: RET8 review of arithmetic helper boundaries, costs and qualification
Ticket: CTK-CL-PERF-02
Status: active
Topics:
    - frontend
    - backend
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/machine.ts
      Note: Runtime guard and registration order
    - Path: repo://apps/common-lisp/src/world/native-loop.ts
      Note: Loop proof
    - Path: repo://apps/common-lisp/test/native-helpers.test.ts
      Note: Semantic and activation cases
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/scripts/05-private.mjs
      Note: Direct call experiment
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/sources/08-memory.tsv
      Note: Fixed-work control
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/sources/clperf02-helpers.tsv
      Note: Six-position timing control
ExternalSources: []
Summary: Measure the effect of removing helper transitions and test whether shared typed leaves merit a loader extension.
LastUpdated: 2026-12-16T11:17:06.91779069-05:00
WhatFor: Record the binding protocol, alternative implementation and performance decision.
WhenToUse: Before changing the caller proof, native frame or executable ownership.
---

# RET8 review of arithmetic helper boundaries, costs and qualification

## A function boundary that changes the program's cost

Take the Lisp expression `(+ (* x x) (* y y))`. For a loop over `i` from 0 to `n-1`, substitute `i` for `x` and `n-i` for `y`. Adding the resulting values gives `n(2n² + 1)/3`. The sum is 19 for n = 3 and 11,184,896 for n = 256. The [workload](../../CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/03-workload.lisp) computes the same sum once with the expression in the body, once through AFFINE-NORM.

A user can redefine AFFINE-NORM, retain an earlier function object or trace an alias. An optimizer must respect those operations. The [historical comparison](../../CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/r10529.tsv) shows how much that call cost. At n = 256 the inline loop completed in one generated invocation. The named case entered generated code 2,054 times. A kernel that successfully computed the arithmetic 256 times still left 2,830 requests for the machine to process.

## The implementation

The two new back-end operations are `Linkage.resolve(name)`, which borrows a verified current definition, and `Linkage.matches(name, current, expected?)`, which decides whether generated code can replace an invocation. [The machine](../../../../../../apps/common-lisp/src/world/machine.ts) owns the function cells and installed units. The generated code consumes a word and permission flag for each required name.

```text
verified Core for the helper
            |
            +-- kernel(world, core) -> slot arithmetic, interval, operators
                                    \
caller bytecode -> planLoop ---------> call sites and expected target
                                                  |
                      recheck widths, operators, guard lanes
                                                  |
                                   lower guarded arithmetic
                                                  |
live name and current closure ------> pack on each invocation
                                                  |
                                private computation in SSA
                                 /                         \
                       successful packet      resume at PC zero on miss
```

The calculation in [kernel.ts](../../../../../../apps/common-lisp/src/world/kernel.ts) associates one slot with each argument, then adds one slot per arithmetic operation. Bound propagation checks all intermediate values against the signed 63-bit fixnum range. Multiplying large inputs that later cancel still requires a guard. For the norm, `2b² <= 2^62-1` gives the symmetric bound 1,518,500,249. Tests cover both signs at the bound and one integer outside it. A late miss in a second iteration checks that local updates are discarded along with the failed computation.

The function-cell guard and the arithmetic guard have different purposes. A helper initially accepts two numbers. A replacement can accept the same arguments but record their order in a list and return 7. Replaying the original arithmetic would lose the writes, so the guard compares the actual closure word. A replacement of multiplication alone can also change the answer. The call proof adds that hidden operator to the set of dependencies read at entry. The mapper does not expose the formula to the selection callback. Instead the selector receives the number of distinct helper names within a loop. Reconstructing the loop against the private proof at lowering checks the target identities, operator cells and packet widths.

The control deployment uses the existing specialization callback.

```ts
const control = native(nativeWindow)
  .specialize(site => site.kind !== 'loop' || site.helpers === 0)
const candidate = native(nativeWindow)
```

Reachability is explicit. The native caller retains a proof and numeric identity, never the target closure as a Lisp root. A current matching definition already has an owner. If the binding changes and the old closure dies, the guard compares identities before following any old handle. [Tests](../../../../../../apps/common-lisp/test/native-helpers.test.ts) execute a retained old function, release it, collect and prove that an already compiled caller sees the new definition. Image loading binds new identities in the receiving world. Registering every pool before eager linking resolves a forward call without running its initializer again. A source load still installs each form in order.

A deferred selector is an effect. A failed helper guard enters the machine, which can offer compilation, publish an event or attach debugger state. A candidate whose helper remains pending must retry the real call on each invocation. An observer installed on the caller can see a successful optimized region. An observer installed on the helper requires that helper's executable to run. This preserves the documented boundary between a build-time selector and a runtime operation.

## Compare the two possible lowerings

The [controlled experiment](../scripts/05-private.mjs) compiles the same source and private loop twice. Substitution emits the integer formula at each site. A private leaf receives two raw i64 arguments and returns a single raw i64. Both variants check the same identity, dependency and range guards in the caller. Both use the same Mid plan with `module/inline` disabled. Otherwise general optimization could erase the difference under study.

A private typed function cannot run in the trusted in-process window. The experiment uses the ordinary isolated `nativeInstance` host with an explicit memory transfer adapter for both variants. A warm call through that process has a different transport cost from the in-process implementation. The comparison therefore uses static target code and semantic controls. The matched timing experiment below uses the real production in-process path.

Each sample uses one site, the first possible sharing case of two sites, or twice that many. The j-th site adds the norm of `i+j` and `n-i`. Independent enumeration checks n in {0, 1, 3, 256}. Replacing the arithmetic helper with a function returning 7 and forcing collection then tests a real guard miss. [Gate r10616](../sources/05-private.txt) passed the full comparison on both targets.

| Target | Sites | Substituted instructions | Direct instructions | Substituted caller slots | Direct caller slots |
|---|---:|---:|---:|---:|---:|
| x86-64 | 1 | 694 | 710 | 4 | 8 |
| x86-64 | 2 | 977 | 1,019 | 9 | 16 |
| x86-64 | 4 | 1,520 | 1,623 | 9 | 26 |
| AArch64 | 1 | 688 | 717 | 0 | 4 |
| AArch64 | 2 | 951 | 967 | 0 | 10 |
| AArch64 | 4 | 1,471 | 1,539 | 0 | 18 |

The [x64](../sources/05-x64.txt) and [arm64](../sources/05-arm64.txt) logs record emitted call destinations and per-function allocator results. Instruction counts are static assembly lines beginning with an instruction mnemonic, including identical export and transfer wrappers. Slots are the backend's coalesced spill slots for the caller. This count does not measure dynamic instructions or object file bytes. Every direct case retained the expected private calls and required more caller spill slots. For this body, saving duplicate arithmetic did not reduce generated code.

## RET8 ownership decision

Keep the in-process window call-free. Its existing memory and control checks remain sufficient for substituted arithmetic. The alternative would expand the trusted target verifier, signature rules and stack obligations without demonstrating a size benefit.

| Decision | Owner | Rationale |
|---|---|---|
| Whether a symbol still names a bypassable function | Machine | Tracing, operator identity, deferred activation and executable effects are language state. |
| Mathematical eligibility and bounds | Common Lisp kernel analysis | The fixnum range and overflow semantics are part of the language representation. |
| Private loop and input lanes | Native Lisp lowering | A branch to entry is valid only before visible effects and matches the Lisp activation protocol. |
| Typed private calls for comparison | Existing Mid and isolated Run host | Both already support typed direct calls. A second loader is unnecessary. |
| Dynamic service calls | PERF-04 | Their continuation and root maps cannot be replaced by replaying a pure arithmetic computation. |

A larger function with a different register footprint could change the direct-call result. Reopen that design only with a concrete source, repeated sites and measurements under the same guards. If the helper allocates, invokes an unknown operator or has another visible effect, the proof is unavailable today. Continue through the ordinary call path. This restriction is why the measurement includes a visible-store control.

## The matched six-position rotation

[Timing r10573](../sources/03-timing.txt) ran the production path at `de5728f`, tree `bbfcd9c650cec199`. The [worker records](../sources/clperf02-helpers.jsonl) contain 928 events from 52 fresh processes. [Host state](../sources/clperf02-helpers.state.txt) records 476 seconds of execution on uu CPU 7 with clocks of 3,795 and 3,793 MHz at the two endpoints. Other timed jobs used different cache groups. The tools were Node 24.18.0 and SBCL 2.1.11.debian. The task source digest is `d7913057f5955fc19fe5f3cfcab08e20b8d3e4208e0c68427d8c5764333c48e3`.

The experiment compared six configurations. Each occupied each worker position once. The VM builder produced one portable artifact shared by each CTK program worker within an order. A separate SBCL compiler built its own file from the same source. CTK's portable build took 27.40 ms at the median. SBCL's build took 6.71 ms. Native preparation in CTK occurs during installation or first use. Include it separately. The four instrumented profile processes identify stage costs and never enter the paired timing calculations.

The [independent validator](../scripts/04-summary.py) checks workload answers by direct enumeration in addition to the worker's closed-form calculation. It checks the complete input digest and order matrix. The unmodified algorithmic control exercises an arithmetic kernel per iteration. The substituted mode must complete one entire outer invocation. A deferred first positive call must miss once, install both caller and callee and then invoke the ordinary helper for every iteration. The next invocation tests the new eligibility. The original CL-022 registry still requires its historical behavior, including the earlier kernel-count assumption.

| Configuration | Load ms | First NUMERIC µs | Repeated NUMERIC µs | Repeated INLINE µs | Peak MiB |
|---|---:|---:|---:|---:|---:|
| VM | 13.78 | 4,984 | 3,718.81 | 3,274.64 | 147.44 |
| Local loops, no helper substitution | 978.11 | 17,638 | 3,727.15 | 4.93 | 222.43 |
| Substitution | 1,027.01 | 539 | 5.76 | 5.51 | 282.95 |
| Substitution on entry | 13.83 | 207,882 | 5.70 | 5.69 | 240.19 |
| Substitution with baseline Mid plan | 1,116.39 | 512 | 5.53 | 5.81 | 271.06 |
| SBCL | 0.29 | 24 | 2.65 | 2.11 | 43.68 |

Values are medians from [the complete table](../sources/clperf02-helpers.tsv). Both computations here use n = 256. The first workload after load is always INLINE at n = 1. The first NUMERIC column is that case's first invocation after other work. CTK invokes the machine and extracts its integer in a host loop. SBCL repeats inside Lisp. The paired time ratio relative to SBCL ranged from 1.81 to 2.37 with median 2.15. This ratio describes the specific call protocols and sizes.

In the optimized worker each repeated NUMERIC call caused one function entry, one generated invocation and one service region. The corresponding counts in the local-only worker were 257, 2,054 and 2,830. Data transfers fell from 4,615 input and 2,822 output words to seven and two. The corresponding within-order speedups were 690, 660, 607, 617, 825 and 958 times. Those numbers compare optimized versus unoptimized paths within the same new tree. Comparing the historical r10529 timing to the new candidate would conflate environmental and code differences. The visible store and late promotion controls showed no uniform improvement. Their candidate/control ratios spanned 0.83–1.22 and 0.97–1.06 respectively.

Both eager modes reported nine loaded libraries totaling 132,080 bytes. File sizes give no direct measure of the instruction sequence. Native installation took 30.73–147.75 ms longer with the helper path. For this use case the extra delay must be amortized.

```text
for each order:
    additional = 1000 * (candidate.load_ms - control.load_ms)
    saving = control.steady_us - candidate.steady_us
    if saving > 0:
        calls_to_recover_load = ceil(max(0, additional) / saving)
```

For the named loop, the six load-only crossover counts were 12, 30, 37, 9, 9 and 24 against local optimization. Against VM they ranged from 258 to 325 with a median of 277. These are conditional estimates. They exclude first-use differences, interactions with other calls and initialization of the process. An end-to-end trace remains required for a deployment policy.

## Why a larger measured peak needs a control

All six calibrated runs showed larger process peaks for helper substitution, by 43–78 MiB across matched orders. The input work per timed process also differed. The median command round trip was 0.325 ms for the local control and 7.84 ms in the helper worker. The calibration protocol uses the larger of 1 ms and the observed ping, multiplied by 100, then doubles batch size to span at least that interval. Consequently even identical INLINE-256 loops ran in median batches of 32,768 and 262,144. The helper loop itself ran 32 and 262,144 times per recorded batch. A process peak includes calibration, repeated requests, allocation behavior and code preparation.

The [unclocked memory control](../scripts/07-memory.py) uses one identical portable artifact for the two configurations and reverses their execution order. The first stage exercises the same nine cases at the observed median control batch counts. The second uses the helper's larger counts while holding the named batch to 32 calls on both sides. This avoids a ten-minute-scale ordinary helper run while keeping the paired workload exactly equal. The last stage executes equal arithmetic for 262,144 calls through each deployment's private path. It uses INLINE in the control and NUMERIC in the candidate, so only the preceding stages have identical source call sites.

[Gate r10654](../sources/07-memory.txt) ran the control in unclocked mode. [Both x64 orders](../sources/07-x64.txt) and [both AArch64 orders](../sources/07-arm64.txt) completed all checks. Each row below is one matched pair of independent process peaks in MiB. A peak is cumulative through the named stage.

| Host | First program | After load, control and candidate | Fixed work | Larger equal work |
|---|---|---:|---:|---:|
| x64 | control | 192.80, 188.25 | 356.55, 206.00 | 396.36, 224.50 |
| x64 | candidate | 192.00, 188.47 | 355.25, 207.72 | 393.50, 225.97 |
| arm64 | control | 184.49, 195.82 | 202.62, 206.45 | 251.37, 257.85 |
| arm64 | candidate | 186.73, 193.58 | 197.98, 195.46 | 285.02, 265.77 |

The [accounting table](../sources/08-memory.tsv) reports current resident memory, high-water marks, V8 storage, backing arrays and Lisp storage independently. In each matched pair the live code byte count and arena capacity agreed at every stage. A difference of at most one Lisp object was already visible before loading. Used Lisp bytes differed by at most 24 after collection. At the first fixed point x64's V8 capacity was 60.0 and 58.75 MiB lower in the helper variants. These figures alone do not account for the full resident difference. The diagnostic worker collects Lisp data. It does not force a JavaScript GC or normalize allocator policy.

The calibrated +60.52 MiB difference between medians on uu therefore does not establish a general memory penalty. Conversely, the fixed-work x64 decline does not establish a general benefit. Run count, operation mix and host affect the peak. No current evidence assigns the unexplained process difference to a particular allocator or to long-lived Lisp data. For a deployment comparison, predeclare the ordered request sequence and use separate timing and diagnostic processes.

## Reproduction

From the repository root, install the ticket configuration in this worktree, inspect the plan and submit the affected event. The timing definition and the original CL-022 timing definition both replace `bench/timed`. Use only the PERF-02 definition in this comparison. Replace the example label with a fresh name for each submission. The test event runs all four feature suites, and the checkpoint additionally runs the affected workbench tests.

```sh
ticket=ttmp/2026/12/16/CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions
npm run -s gate -- link "$ticket/gate"
npm run -s gate -- plan test --base 9b64a50
npm run -s gate -- test --base 9b64a50
npm run -s gate -- checkpoint --base 9b64a50 --also cl/helpers,cl/helper-paired,cl/helper-private,cl/helper-memory
OUT="$ticket/sources" tools/bench/uu.sh clperf02-helpers-repeat1
npm run -s gate -- unlink
```

When away from the local network use [the transport wrapper](../../../14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/01-usage.md), including the wrapper directory on the timing client's command search path. Preserve fresh records separately from the archived files. The first command below inspects the fresh timing file. The next two reconstruct the historical tables from archived timing and unclocked diagnostic logs.

```sh
python3 "$ticket/scripts/04-summary.py" "$ticket/sources/clperf02-helpers-repeat1.jsonl"
python3 "$ticket/scripts/04-summary.py"
python3 "$ticket/scripts/08-memory-summary.py"
```

For the isolation experiment compare the `CODE` and `ANSWERS` rows from [the x64 log](../sources/05-x64.txt) and [the arm64 log](../sources/05-arm64.txt). The direct-call recipe uses the same private-loop emitter as substitution. No assembly equality is required across revisions.

## Qualification boundaries

- [r10562](../sources/01-helpers.txt) tested the first focused cases on both architectures and type-checked the workspace. [r10569](../sources/02-pair.txt) exercised the actual compiler and program workers, including SBCL on uu.
- [r10624](../sources/06-feature.txt) passed 375 items, including 878 workspace tests per checks mode per architecture, 27 targeted tests per mode on each architecture, the direct-call experiment, the matched worker and the reached type checks. The targeted tests overlap the workspace. They are not additional coverage counts.
- The timing was collected at `de5728f`. The subsequent `8403d71` extracted the internal emitter callback to compare typed calls. The production callback defaults to the same `emitKernel`. The remaining implementation evidence in `0d063e4` adds tests and unclocked diagnostics. Measure the combined branch before making a combined-release performance claim.
- The server reported Gate revision `b24aba9e4bbc` while the branch contained `6be1c63176d2`. These ticket requests are not an integrated PR verdict.
- [Checkpoint r10663](../sources/09-checkpoint.txt) passed 393 of 393 items on tree `244002aacdafbbec` in 7 minutes 24 seconds. Gate ran 391 and credited two existing proofs. Both hosts reported 878 Common Lisp tests in each mode. uu also reported 56 workbench tests in each mode. The verdict includes the two type checks and all four ticket suites.
