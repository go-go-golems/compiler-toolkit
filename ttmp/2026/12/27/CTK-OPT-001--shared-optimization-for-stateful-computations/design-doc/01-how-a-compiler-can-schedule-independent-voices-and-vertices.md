---
Title: How a compiler can schedule independent voices and vertices
Ticket: CTK-OPT-001
Status: active
Topics:
    - frontend
    - backend
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/circuit/src/levels.ts
      Note: Placement
    - Path: repo://apps/circuit/src/lower.ts
      Note: Sample calling convention
    - Path: repo://packages/mid/src/opt/vectorize.ts
      Note: Existing loop analysis
    - Path: repo://packages/toolkit/docs/optimization-studies.md
      Note: Instrumentation
ExternalSources: []
Summary: An architecture study of state ownership, update rates and legal grouping across two compiler clients.
LastUpdated: 2026-12-27T21:58:57.32526324-05:00
WhatFor: ""
WhenToUse: ""
---

# How a compiler can schedule independent voices and vertices

Two oscillators start at phases 0 and 10. On each step the first adds 2 and the second adds 3. After two steps we expect 4 and 16. A program we can generate today produces 4 and 14 when we supply 2 as its ordinary input. The arithmetic is correct. The program specified one shared input. Where should a compiler learn that the second instance needs a different value?

This question occurs in audio and drawing. Two voices can advance at different pitches. Two vertices can move by different amounts under one transform. The useful common property is the relationship between an operation, the values that vary between instances and the state that survives a step. Each client still defines what a step means.

This is an architecture study for Compiler Toolkit (CTK) at local revision `17d32f3`. The companion ticket F12-NOISE-OPT in F12-OS owns application changes, measurements and deployment. Everything labeled proposed below is a design for future work.

## 1. Reproduce the two results

You need the CTK checkout with installed npm workspace dependencies and a Node version that can load the repository's erasable TypeScript. The recorded run used Node 24.18. From the CTK root use the source condition so packages resolve to this checkout. No F12 or browser is required.

```sh
p=$(echo ttmp/2026/12/27/CTK-OPT-001--*)
node --conditions=ctk-source "$p/scripts/01-lanes.mjs"
```

The circuit application accepts a restricted JavaScript function defining one step. It calls such a function a kernel. A variable declared outside the function in this example describes history. The host allocates that history and initializes it before the first step. A lane is one element of a vector. A 128-bit vector holds two 64-bit floating-point numbers, written `f64x2`.

Here is the smaller of the two programs. Run through the script above, which supplies imports, memory and assertions.

```js
let phase = 0
function tick(x) {
  "use kernel"
  phase += x
  return phase
}
```

The generated sample function reads a pair of phases from memory. Its parameter `x` is a single number. The compiler broadcasts that number into both lanes. The second experiment places two different increments in another state pair that is carried through unchanged. This tests an existing capability while leaving the calling convention unchanged.

```js
let step = 0
let phase = 0
function tick(x) {
  "use kernel"
  step = step
  phase += step
  return phase
}
```

Here `x` is unused. The host initializes `step` to the pair [2, 3]. In the proposed input version remove the outer `step` and its self-assignment, rename the argument to `tick(step)` and declare that argument per instance in the plan. The lexical change alone would still broadcast the argument today.

| Representation | Before | First result | Second result |
| --- | --- | --- | --- |
| Shared x = 2 | 0, 10 | 2, 12 | 4, 14 |
| Separate steps 2 and 3 | 0, 10 | 2, 13 | 4, 16 |

Open `sources/lanes.txt`. The second test's final state is `[2, 3, 4, 16]`. The first pair still holds the steps. This experiment costs one extra persistent pair, 16 bytes for this field. The test establishes that histories can differ even when one instruction updates them. It gives no throughput measurement and does not show that real voices are independent.

### From source to the two numbers

An intermediate representation (IR) is a program represented as operations with explicit operands. A frontend translates source into those operations. An optimization pass analyzes or changes that representation. Lowering expresses the result in a representation closer to execution. A backend emits code for a machine or virtual machine.

CTK supplies several such levels. The toolkit package supplies builders, transformations and inspection. The application in `apps/circuit` defines a circuit IR called CK. The shared lower-level IR called Mid expresses typed arithmetic, memory accesses, calls and control flow. The Wasm backend builds a WebAssembly module.

```text
compiler({js, strictZero: true})
     source -> CK kernel -> optimized CK on a private copy
                                      |
                          lowerSample(kernel)
                           /         |        \
                    Mid listing    origins    Wasm bytes
                                                |
                             host supplies memory and calls
```

`apps/circuit/src/compile.ts` defines the stage graph. Asking for `g.get("opt").kernel` requests the optimized kernel. The probe then calls `lowerSample` from `apps/circuit/src/lower.ts`, which builds a Mid function and returns `wasm`, `midText` and `origins`. This separate call matters when deciding where to place a new optimization. Changing an unrelated default pipeline may leave the generated sample completely unchanged.

The first two sample arguments are byte offsets. The probe places state at 16 and output at 64 to separate its two state pairs from its output. Ordinary inputs are scalar doubles. Knobs, the adjustable settings of a kernel, can already be vector parameters when called from inside Wasm. JavaScript cannot pass a Wasm vector directly in this interface. Hence the probe uses only memory and a scalar argument.

The emitter resolves all old state reads before storing next values. In `apps/circuit/test/sample.test.ts` one update assigns `a = b + x` and `b = oldA`. With old values 1 and 3 and input 2 the new pair of variables must be 5 and 1. Reading an overwritten a would give 5 and 5. This example concerns two variables within a lane. Lanes and variables are separate dimensions.

## 2. Which independence does the compiler already know?

The circuit implementation can compute multiple settings of a circuit together. It can also evaluate multiple independent frequency points for a frequency-domain calculation. These cases have different rules.

- In **copies**, each circuit has its own state. The same sequence of time steps advances each copy.
- In **points**, a lane represents a distinct evaluation point. A time recurrence such as `phase[i+1] = phase[i] + step[i]` prevents treating successive iterations as independent points.
- In the **embedded sample**, an enclosing loop owns timing, memory and the calls. A lane may already mean left or right channel. Reassigning it to a different voice requires changing the calling loop too.

The `simd32`, `glsl` and `wgsl` stage descriptions in `compile.ts` refer to plane kernels, which evaluate frequency-domain behavior. Their existence does not imply support for rendering a general path or executing a time-dependent stereo synthesizer on a GPU.

Mid also has a loop vectorizer. `packages/mid/src/opt/vectorize.ts` exports `vectorizeFn(fn, log?)`. It recognizes particular counted innermost loops, groups compatible loads, arithmetic and stores, and handles remaining iterations. Its decisions identify the function, loop header, verdict and reason. See `apps/wasm/test/vectorize.test.ts` for accepted and refused shapes.

This is a different problem from grouping six calls to a stateful instrument. By the time they appear as calls over pointers, the relation between a score, a private filter history and the eventual mix may be absent. In particular, the increment of a loop counter proves nothing about whether the calls advance the same random generator.

**Decision.** Keep existing loop recognition in Mid. Discover independent instances at the highest level that still knows the owners of their state. Use explicit vector operations when that level has already formed a group. A single new Mid pattern would be simpler for one regular memory loop. It would require reconstructing information the application already has for these calls.

## 3. Identify a shared problem with two clients

### A radio with a time history

In the F12 sibling project, `book/kern/devloop/host/noise/room.c` calculates the body of one character. `layer` iterates over score events, calls `body` and adds the result at a resolved onset. Radio in `voices.h` generates notes with separate phases, modulation and filter state. The six notes of Sleep can be evaluated in local note time even when the onsets differ. Their contribution to a common output must still be added in the original order to preserve floating-point rounding.

Today `compile.mjs` compiles C with Clang, and `link.mjs` inserts generated CTK sample code at selected calls. CTK sees the step. The enclosing note loop still lives in C. F12 must first expose the region that owns the note instances. Merely adding a pass to CTK cannot change code that never reaches it.

### A moving stroke with several vertices

The same repository's `host/noise-draw.mjs` parses trusted drawing callbacks. In `js/services/desk/ui/figures.js` the generated Radio scale has eleven fixed tick paths and a moving needle. The pen can change a point according to time and signal level. Two vertices can apply a pure position transform independently if they read only their original coordinates and shared settings and write distinct outputs.

A stroke that reads the previous transformed point has an additional dependency. Two partially transparent fills also depend on paint order. Moving their vertices independently does not authorize reordering the fills. Keep path construction, tessellation, clipping and presentation with the renderer.

| Question | Voice | Vertex |
| --- | --- | --- |
| What indexes instances? | Event identity | Point index within path |
| What can be shared? | Sample rate | Frame time and transform |
| What varies? | Pitch, phase, note length | Original coordinates |
| What survives? | Private filter history | Nothing for a pure transform |
| Where does order matter? | State update and mix | Connectivity and paint |

The common question is whether a set of evaluations can be grouped without changing their observations. Implement the input binding in CTK first. F12 identifies which notes are independent and constructs the enclosing caller. The simplest grouping implementation is a dedicated transformation in that first client. Adopt it for the initial Radio experiment. Extract a shared analysis when the vertex example can use the same legality test. Avoid adding oscillator names or drawing commands to Mid.

## 4. Describe the knowledge that justifies a change

A region is a set of operations scheduled together. Give it explicit inputs, outputs and the iteration dimensions over which it runs. A fact is a statement that the compiler is entitled to rely on. A timing estimate can influence which legal plan to choose. It cannot establish legality.

The table is a proposed analysis result. Keep it attached to the current program revision. Store operation semantics with the defining language and derived information in analyses. A mutable collection of flags copied indefinitely between forms of a program becomes stale after inlining or fusion.

| Information | Source | Why a pass needs it |
| --- | --- | --- |
| Shape, element type, conversions | Typed operations | Choose lanes and retain rounding |
| Clock and update phase | Client contract, then inference | Decide where a value is available |
| Reads, writes and effects | Operation definitions and call summaries | Preserve random draws and observable order |
| Owner and extent | Instance construction and allocation | Prove disjoint histories and writes |
| Required order | Producer edges and old-state reads | Keep feedback and mixing ordered |
| Numeric contract | Source semantics and target operations | Decide whether reassociation is legal |
| Origins | Frontend source spans and expansion sites | Explain a fused or shared operation |
| Estimated work | Profile for this target and input | Compare otherwise legal choices |

For example, Radio updates coefficients at local steps divisible by 16. A second instance may start later in the common output. The phrase “every 16 steps” omits where counting begins. Keep the clock identity, period and phase. An update on step 0 precedes the first sample. Test steps 15 and 16. Glass has an existing period of 32 for a different calculation. Neither constant is a general compiler policy.

CK already infers placement in `levels.ts`. Its `plan` distinguishes knob, point, solver try and after-solver work. The maximum input level is meaningful within that model. Two independent clocks such as a picture refresh and an audio block have no such total order. Keep them distinct. A transfer such as reading a completed envelope at picture time needs an explicit producer, index and observation rule. Never take the maximum of two unrelated rates.

### How a fact survives lowering

```text
application: note A and note B own distinct arrays
    scheduling: group them, keep one history per lane
    layout: assign disjoint byte ranges for this lifetime
    Mid: issue typed vector loads and stores
    backend: select supported instructions
```

The first statement alone cannot justify a Mid pointer claim. Two allocations may later share an arena. Verify the ranges and their overlapping lifetimes after allocation. `packages/mid/src/facts.ts` defines existing pointer and arithmetic promises, including `noalias` and `nontrap`. Emit them only when their documented conditions are proven. Otherwise omit them. Dropping an optional fact can lose an optimization. Inventing one can change behavior.

Recompute use counts and lifetimes after fusion. Recompute address facts after storage reuse. Carry all contributing source sites when expressions merge. `apps/circuit/src/passes.ts` and the origins returned by `lowerSample` are the starting points for this last requirement.

## 5. Choose a legal schedule

The initial domain is trusted compiler definitions for an explicit group of finite, solver-free time steps or pure point transforms. Each candidate has known operation order, typed inputs, declared state ownership and a specified output order. The application retains its existing ordered execution for regions without evidence of independence. Arbitrary JavaScript dependency discovery would require a much larger analysis and supplies no benefit for these examples.

```text
for each candidate region
    enumerate independent dimensions proposed by the client
    for each dimension
        inspect every read, write, call and recurrence
        require distinct writes and compatible ordered effects
        require matching operation and numerical semantics
        check target support and live memory
        if proven, price packing, tails, work and transfer
    choose among legal plans, including original execution
    record chosen dimension and reasons for skipped choices
```

Walk through the two-number example. Both histories are private. Increments differ. A shared scalar binding loses that distinction. Use separate input values and advance histories in order. For the real Radio, the current two lane positions already hold stereo state. A voice group needs left and right vectors, each with its own history. For voices A and B the left vector is [A.left, B.left] and the right vector is [A.right, B.right]. This applies to each stereo history field. A shared oscillator within one voice still advances once per time step. The width of the register has not changed.

A counterexample is two voices consuming an interleaved sequence of random numbers. Moving all draws for voice A ahead of voice B can change both sounds. The client can first materialize choices in the original order if the draws are independent of later computed samples. Without that proof, keep the affected region ordered. An inspector should say which shared generator prevents grouping.

A second counterexample is an unequal duration. Process the common prefix in a group and finish the longer instance separately. Executing both lanes and discarding one output may still advance the finished lane's state or access storage past its end. If B finishes first, continue with A's oscillator and both of A's channel histories at the end of the common prefix. B's last state must remain unchanged. Require valid accesses even in a discarded lane.

## 6. Integrate with CTK's existing pass machinery

Use the current builders and keep the first experiment inside `apps/circuit`. Extend `lowerSample`'s emission at the point where `input` is splatted. Reuse the existing vector knob path for settings stable throughout an instance. For genuinely changing per-lane inputs, supply vector values from the enclosing Wasm function. The simplest prototype stores step values in state as our probe does. It introduces unnecessary persistent state and obscures input lifetimes, so keep it as a test.

Extend the existing callable description and the F12 linker together. Both need to agree on argument order, scalar versus vector shape, history layout, output addresses and the meaning of each lane. A JavaScript caller can stage values in linear memory for a Wasm wrapper. Do not expose a vector-valued JavaScript call. Check the actual Wasm import types before splicing a body.

### Three callers to design against

The following sketches are **proposed** methods on a circuit-specific planning component. They describe one possible use of the toolkit's grammar and plan facilities. They are not exports from the current checkout.

```js
const trial = schedule(kernel)
  .copies("voice", v => v.input("step").perInstance())
  .doc({summary: "Advance independent oscillator histories."})

const experiment = trial.fork()
  .use(privateHistory)
  .use(packCopies)
  .doc(x => ({summary: "Candidate axis " + x.axis}))

const help = experiment.describe()
const rows = experiment.inspect(savedDecisions)
```

The construction callback declares a binding once when building the plan. It cannot certify the absence of effects. The analysis runs on the current kernel when compilation is requested. The fork owns its settings. An inspector reads declarations or serialized observations and never runs a compiler pass. Contextual help receives the current selection. With no choice, show static help and list available axes from the declaration. A worker receives plain records and artifact identifiers, never closures. Check a repeated pass by its occurrence as well as its name.

### Reuse existing optimizations

- Start in CK for arithmetic. `passes.ts` already folds constants, simplifies identities, shares equivalent operations and removes unused values. Choose `strictZero` when zero sign matters. Replacing `x * 0` with positive zero is not generally valid.
- Place operations using `levels.ts` where its rules apply. Perform cross-instance analysis before lowering erases ownership. Fuse adjacent loops only if they preserve traversal, intervening effects and rounding points. Keep a separate pass when a peak must be known before scaling.
- Inspect `packages/mid/src/opt/pipeline.ts`. Its standard plan already includes global value numbering (reuse of equal expressions) and loop-invariant code motion (moving stable work before a loop). Its baseline omits optional transformations. `vectorizeFn` is a separate facility. Verify the actual route before claiming any pass ran.
- Retain the existing Mid SIMD representation and Wasm emitter. A new vector math operation needs a specified range, precision, lowering and target availability. The exact baseline may still call scalar math. Approximation requires an explicit client decision.

## 7. Measure and qualify the proposal

Start with `packages/toolkit/docs/optimization-studies.md`. Its `tk.instruments.time()` groups completed compiler operations and `tk.instrument` scopes observation. It reports compiler work. Time generated code separately. A pass may run, report a change, increase compilation time and produce no improvement in the resulting program.

Record module, plan slot, function, candidate axis, reason, chosen layout and source sites. Distinguish a disabled occurrence from an unchanged run or a request served from a cached stage. Rebuild from equal inputs in both variant orders. Compare first-use and repeated execution, active lanes, packing and transfer cost, memory extent and numerical output. Use the repository's timing service for speed comparisons. This guide reports a functional host probe only.

### Implementation order for a future change

1. Keep the probe as a minimal witness. Add cases in `apps/circuit/test/sample.test.ts` for unequal step values, shared input, old-state ordering and origin retention. First demonstrate the incorrect broadcast when the intended input varies.
2. Add the narrow per-instance binding in the circuit application. Show the matching caller at the generated Wasm boundary. Verify the update twice and check unpaired and unequal lengths.
3. Exercise a second client on two fixed-coordinate transforms and a path with an ordered dependency. Extract only the shared grouping checks. Keep target preparation mandatory even when an optional optimization is disabled.
4. Feed the actual F12 Radio region and a rejected shared-generator case through the inspector. Confirm that a plan edit invalidates prior decisions. Test independent variants, passive help, a negative type example and the unchanged behavior of an unrequested branch.
5. Update the public guide if a toolkit API changes. Run affected type checks and named tests following `AGENTS.md`. Use the project gate for the affected targets and record performance separately from correctness. Compare results and effects rather than requiring identical generated bytes.

Start a review by asking which input differed, where the information disappeared and who owns the state. If the reader can predict why the second result was 14 and identify the broadcast in `lowerSample`, they can begin the first change without learning every backend.

## Later

- A universal multi-clock scheduler waits for clients with concrete synchronization requirements.
- Wider native vectors and graphics backends need separate target and transfer measurements.
- Worker placement and scene invalidation stay in F12 because CTK does not own their lifetimes.
