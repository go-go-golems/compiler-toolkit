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

Two oscillators start at phases 0 and 10. On each step the first adds 2 and the second adds 3. After two steps we expect 4 and 16. A program we can generate today produces 4 and 14 when we supply 2 as its ordinary input. The arithmetic is correct. The program specified one shared input. A phase is a running position within an oscillation. The example tracks that position without computing the waveform. Where should a compiler learn that the second instance needs a different value?

This question occurs in audio and drawing. Two voices can advance at different pitches. Two vertices can move by different amounts under one transform. The useful common property is the relationship between an operation, the values that vary between instances and the state that survives a step. Each client still defines what a step means.

This is an architecture study for Compiler Toolkit (CTK) at local revision `17d32f3`. The companion ticket F12-NOISE-OPT in F12-OS owns application changes, measurements and deployment. The two host probes are executable now. Schedules that group complete voices or transform a drawing are proposals. The source readings describe CTK at that revision, including its local sample lowering changes. The accompanying F12 source readings use revision `2a7f558` of the separate F12-OS checkout.

Read sections 1 and 2 at the terminal to trace an existing program. Sections 3 through 5 develop the reasoning needed to change it. Section 6 follows the proposed edits into the actual emitter and caller. Section 7 explains how to distinguish a correct transformation from a useful performance improvement. The first experiment requires only familiarity with JavaScript functions and arrays.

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

WebAssembly (Wasm) is the executable format used in these examples. An intermediate representation (IR) is a program represented as operations with explicit operands. A frontend translates source into those operations. An optimization pass analyzes or changes that representation. Lowering expresses the result in a representation closer to execution. A backend emits code for a machine or virtual machine.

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

A program that applies one instruction to several data elements uses single instruction, multiple data (SIMD) execution. Here the data elements are two double-precision floating-point numbers. The first two sample arguments are byte offsets. The probe places state at 16 and output at 64 to separate its two state pairs from its output. Ordinary inputs are scalar doubles. Knobs, the adjustable settings of a kernel, can already be vector parameters when called from inside Wasm. JavaScript cannot pass a Wasm vector directly in this interface. Hence the probe uses only memory and a scalar argument.

The emitter resolves all old state reads before storing next values. In `apps/circuit/test/sample.test.ts` one update assigns `a = b + x` and `b = oldA`. With old values 1 and 3 and input 2 the new pair of variables must be 5 and 1. Reading an overwritten a would give 5 and 5. This example concerns two variables within a lane. Lanes and variables are separate dimensions.

### Read one compilation all the way to memory

To see the exact values a compiler author works with, run the second probe from the same checkout. It compiles three fragments, prints the intermediate functions, decodes the Wasm bodies and executes the resulting modules. It uses the existing decoder in `apps/wasm/src/binary.ts`. The durable transcript is `sources/trace.txt`.

```sh
p=$(echo ttmp/2026/12/27/CTK-OPT-001--*)
node --conditions=ctk-source "$p/scripts/02-trace.mjs"
```

The first fragment uses the name `step` for its ordinary input. It therefore tests the case where a renamed parameter still has the old binding. The CK function before optimization reads as follows.

```text
fn k_tick() {
  entry:
    %0 = state 0
    %1 = input step
    %2 = add %0, %1
    %3 = true
    out %2, %2
}
```

Each name beginning with `%` denotes the result of exactly one instruction. The `state 0` instruction reads the first history field. The `input` instruction reads the supplied argument. `add` takes two other results as operands. If you draw an arrow from each operand's definition to its use, the two leaves meet at the addition. Two arrows then lead from the addition into the final instruction. Neither consumptive reads nor an implicit second addition are involved.

A function's last instruction in a block is its **terminator**. Here the terminator `out %2, %2` identifies everything that must survive the current calculation. A result from which no required value or effect can be reached is dead. In the trace, `%3` has no users. Removing it reduces the reported result count from four to three. The operation named `out` has no result of its own and does not enter this count. This distinction matters if you compare compiler reports against printed lines.

Read `rootsOf` in `apps/circuit/src/kernel.ts` to learn which terminator argument means what. The kernel's `shape` records possible solver and state fields, then the remaining arguments are the values returned to the client. In this example there is no solver and exactly one history field. The first `%2` is the next phase and the second `%2` is the emitted sample. Returning the prior phase instead would make the second argument `%0` and give a result one step behind the new history. That would still be a perfectly well-formed program. It would implement a different oscillator.

The emitted Mid function is a new function with its own names. In particular, `%2` has changed meaning.

```text
fn sample(%0, %1, %2) {
  entry:
    %3 = v128.load %0, align=8
    %4 = f64x2.splat %2
    %5 = f64x2.add %3, %4
    v128.store %1, %5, align=8
    v128.store %0, %5, align=8
    ret
}
```

The first argument points to history, the second points to the output and the third holds the scalar input. `v128` is a value containing 128 bits. `f64x2.splat` constructs a vector containing two copies of a double. `f64x2.add` adds corresponding lanes, with no operation combining one lane with the other. Both stores write the result. The caller could inspect the output and discard the history, or omit reading the output and advance the history again. The compiler must preserve both stores under the existing interface.

Now inspect the actual Wasm. This target evaluates expressions on an operand stack. A local is a numbered slot within the current call. The first slots hold the arguments, and the emitter may allocate additional locals for intermediate values. `local.get` pushes a copy. `local.tee` copies the top value into a local while also leaving it on the stack. A store consumes an address and the data to write.

The following trace shows the stack after each decoded instruction. The right end is the top. `S` denotes byte address 16, `O` denotes 64, `P` denotes [0, 10], `D` denotes [2, 2] and `N` denotes [2, 12].

```text
local.get 1        O
local.get 0        O S
v128.load          O P
local.get 2        O P 2
f64x2.splat        O P D
f64x2.add          O N
local.tee 3        O N       local 3 now contains N
v128.store         empty     memory at O contains N
local.get 0        S
local.get 3        S N
v128.store         empty     memory at S contains N
```

The result address is pushed first because the first store will need it below the data. The compiler can keep the address there while evaluating the expression. There is exactly one vector addition in the body. Eleven decoded instructions implement the whole operation in this build. The output slot from bytes 64 through 79 and the state slot from bytes 16 through 31 now agree. The second invocation reads the values previously written to the state slot. This provides a simple way to diagnose a stale state bug. Read both slots after the first call, before starting the second one.

Instruction positions in the trace are useful for inspecting this particular build. A changed local assignment or a new instruction changes the offsets. Keep the behavioral checks on the two steps. In a test about lowering, additionally check the semantic instruction of interest, such as whether the input gets broadcast. Freezing all eleven instructions would make unrelated backend improvements fail the test.

### Work backward from an unexpected output

Suppose a caller intended to supply [2, 3] and obtained [4, 14] after two calls. There are three distinct questions to ask.

1. Did the caller supply a vector at all? In this Wasm interface there is one scalar parameter after the addresses. There is nowhere to put the second increment. Editing a multiply or changing the initial phase cannot repair that contract.
2. Did lowering retain the difference? Suppose a future caller passed a vector and the emitter extracted one element and broadcast it. The generated function type would be right but the `splat` would be wrong. Inspect both the type and the operation.
3. Did the caller retain the state in the right order? Start two copies with distinct histories. Swapping histories between steps can give plausible values even when every instruction in the second call is correct. Check both state fields and both output lanes immediately after each step.

The example explains why a test with identical inputs and histories is insufficient. If all fields start at zero and both lanes add the same value, swapping lane order, duplicating the first lane or using a genuinely independent pair produces the same observation.

### What the origin records can tell a debugger

The `twice` fragment in the trace computes `square(x) + square(x)` using two source calls to a small helper. The frontend expands both calls into individual products. The unoptimized function contains two multiplications with the same operand. In optimized CK the relevant part is

```text
%0 = input x
%1 = mul %0, %0
%5 = add %1, %1
out %5
```

The result at input 3 is [18, 18]. The build reports seven result values before optimization and three after it. One product disappears. Other removed values were temporary booleans. Counting four removed results as four expensive floating-point calculations would overstate the saving.

A developer selecting the remaining product in a listing wants to know both source expressions that depend on it. `ORIGINS` holds the expansion locations. The dump contains two distinct calls to `square` on the Mid product. The compiler can thus highlight both sites even though it emits one multiplication. Source identity belongs to the explanation of an operation. Making each source location part of the arithmetic equality key would prevent legitimate sharing.

In contrast, the identity of a state owner belongs to the meaning of a read. Two identical source expressions referring to different voices may read different phases. A new pass may merge the origin lists of equivalent operations. It must first establish that the operations really do refer to the same values under the proposed execution schedule.

## 2. Which independence does the compiler already know?

The circuit implementation can compute multiple settings of a circuit together. It can also evaluate multiple independent frequency points for a frequency-domain calculation. These cases have different rules.

- In **copies**, each circuit has its own state. The same sequence of time steps advances each copy.
- In **points**, a lane represents a distinct evaluation point. A time recurrence such as `phase[i+1] = phase[i] + step[i]` prevents treating successive iterations as independent points.
- In the **embedded sample**, an enclosing loop owns timing, memory and the calls. A lane may already mean left or right channel. Reassigning it to a different voice requires changing the calling loop too.

The `simd32`, `glsl` and `wgsl` stage descriptions in `compile.ts` refer to plane kernels, which evaluate frequency-domain behavior. Their existence does not imply support for rendering a general path or executing a time-dependent stereo synthesizer on a GPU.

Mid also has a loop vectorizer. `packages/mid/src/opt/vectorize.ts` exports `vectorizeFn(fn, log?)`. It recognizes particular counted innermost loops, groups compatible loads, arithmetic and stores, and handles remaining iterations. Its decisions identify the function, loop header, verdict and reason. See `apps/wasm/test/vectorize.test.ts` for accepted and refused shapes.

This is a different problem from grouping six calls to a stateful instrument. By the time they appear as calls over pointers, the relation between a score, a private filter history and the eventual mix may be absent. In particular, the increment of a loop counter proves nothing about whether the calls advance the same random generator.

**Decision.** Keep existing loop recognition in Mid. Discover independent instances at the highest level that still knows the owners of their state. Use explicit vector operations when that level has already formed a group. A single new Mid pattern would be simpler for one regular memory loop. It would require reconstructing information the application already has for these calls.

### Represent a repeated calculation without losing time order

Inside one tick each value has one definition. The conventional name for this representation is **static single assignment** (SSA). The word static is important. An instruction in a loop can execute many times. It has one defining location in the program, and a different dynamic value on each visit. We can therefore refer to the result of the addition without guessing which textual assignment to `phase` is relevant.

The `sample` body above contains no loop, so the caller supplies repetition. To see what a loop optimizer would have to preserve, write the enclosing loop explicitly. This pseudocode uses block arguments as in Mid. Each branch passes values into the parameters of the destination block. A **basic block** is a sequence of instructions entered at the beginning and left through its terminator.

```text
entry(initial, steps, n)
    jump head(0, initial)

head(i, prior)
    if i < n then jump body else jump exit(prior)

body
    delta = load steps[i]
    next = prior + delta
    store sample[i] = next
    jump head(i + 1, next)

exit(final)
    return final
```

The head has two incoming edges. The first arrives from entry with the initial history. The second arrives from the body with the most recent sum. A compiler using a phi instruction would select between these same incoming values according to the edge taken. For example, if the first increments are 2 and 3 from a starting value of 10, the first body invocation stores 12 and the second stores 15. Evaluating the two additions simultaneously from 10 would instead store 12 and 13.

A dependency from one iteration to another is **loop carried**. The next phase crosses the edge back to the head. It has distance one in sample time. For two separate voices A and B with private histories there is a sequence of such dependencies per voice.

```text
A initial -> A0 -> A1 -> A2 -> A final
B initial -> B0 -> B1 -> B2 -> B final
              |     |     |
            pair0 pair1 pair2
```

The columns mark possible pairs of evaluations. They imply no transfer between rows. Every useful grouping in this example advances along both rows without reversing either one. A prefix sum algorithm could theoretically reorganize some recurrences. It would also introduce a different grouping of floating-point additions. The proposed schedule preserves each row's original addition order.

### A value must be available where it is used

Draw an arrow between two blocks when control can transfer from one to the other. The resulting control-flow graph answers a question that a graph of arithmetic operations does not. Which instructions have certainly run when execution reaches a particular use?

A block A **dominates** a block B when every path from entry to B passes through A. Within a block the defining instruction must also precede the use. Consider two controls in a simplified Radio loop. The filter uses the previous coefficient on most samples. Every sixteenth local step, the program computes an updated coefficient.

```text
head(i, old)
   if refresh(i) then jump change else jump keep

change                       keep
   updated = tune(i)            jump use(old)
   jump use(updated)

use(coeff)
   sound = filter(input[i], coeff)
   jump head(i + 1, coeff) when another sample is due
```

The definition of `updated` does not dominate `use`. The path through `keep` never executes it. Even if an earlier iteration computed a valid coefficient, using `updated` in place of `coeff` at the joined block is an invalid SSA rewrite. The parameter `coeff` has a value on both incoming edges. It is the one the filter must consume.

A compiler writer can ask `fn.get(tk.std.dominators)` for the existing analysis and call `dominates(a, b)` on its blocks. Section 9 of `packages/toolkit/docs/guide.md` explains the analysis cache. Use `tk.std.verifySSA` on the transformed program and the target-specific `verifyMid` once typed operations are available. The former can find a use without a dominating definition. Neither checker knows whether the author intended to refresh on step 16 or 17. Compare against the source trace at the transition.

A common proposal is to move `tune` before the loop and compute it once. This is legal only if the inputs and observable behavior justify it. In the example, `i` changes, so it fails immediately. Even a loop-invariant expression may be unsafe to speculate. If the loop has zero iterations, an out-of-bounds load introduced before the loop could trap on an execution that previously touched no memory. `packages/mid/src/opt/licm.ts` separates the proof that an address does not change from the proof that moving the load is allowed.

### Derive a conservative fact rather than declaring it

An analysis that propagates information from definitions to uses is a form of **dataflow analysis**. For a straight-line CK graph, consider the narrow question of how a value varies along a proposed instance dimension. The frontend knows whether each input is shared, each setting is shared and each state field belongs to one instance. A pure addition of shared operands can be computed once. An addition with one per-instance operand generally has to be carried out for each instance.

Use a set of possible sources of variation. For the example, write `I` for variation across instances and `T` for variation over local time. The empty set means neither variation is needed within this invocation. A leaf we do not understand receives both marks. This conservative choice may cost work. It prevents a missed dependency from turning an instance-specific calculation into a broadcast.

| Value | Inputs | Derived variation |
| --- | --- | --- |
| Sample rate | Fixed for this run | Empty |
| Base pitch | Set once per voice | I |
| Modulation | Changes for each voice over time | I, T |
| Frequency | Base pitch and modulation | I, T |
| Previous phase | Prior committed history | I, T |
| Next phase | Previous phase and frequency | I, T |

A join combines possibilities by set union. This is an upper bound on variability. A subtraction of a value from itself may produce a constant for some input domains. Proving that simplification belongs to the arithmetic pass. The variation analysis need not discover it to be sound.

For the simple CK block, visit operands before their users. Across blocks the back edge requires reconsidering earlier decisions. The following proposed analysis handles a finite set of dimensions and explicit dependencies.

```text
for every value v
    varies[v] = facts intrinsic to v
    enqueue v

while work remains
    v = remove a queued value
    merged = intrinsic[v]
    deps = operands plus incoming edge selectors
    add relevant memory versions and address inputs to deps
    if an effect or mutable read is unresolved
        merged = union(merged, {I,T})
        forbid reuse across that effect
    for each dependency u of v in deps
        merged = union(merged, varies[u])
    if merged differs from varies[v]
        varies[v] = merged
        enqueue users of v
```

Block parameters depend on the supplied incoming values. Include the choice of incoming edge when different branches may select different values. For example, two literal gains may each be shared while the choice between them depends on the note. A result of that choice can vary per voice. Model the selecting condition explicitly, or conservatively mark the chosen result as varying. A load also depends on memory that could have changed. Treat an unresolved effect as a barrier to reuse even when every arithmetic input appears constant.

The analysis terminates because each update can only add dimensions and the set is finite. When nothing more can be added the solution is at a fixed point. There is another fixed point in the repository, the repeated sequence of CK rewrite passes. The two computations answer different questions. One computes a stable set of facts for an unchanged program. The other changes the program until its rewrites stop making progress. Rewriting the program can invalidate the first analysis.

### Read the existing loop vectorizer before extending it

A conventional loop vectorizer tries to find independent iterations already present in the lower-level program. For a representative example, consider a counted loop that writes `y[i] = gain * x[i]` with distinct double arrays. The address for element `i` is a base plus eight times the index. Each iteration advances by one complete element. Two consecutive values in each array fit a vector, and the shared gain can be broadcast.

The Mid implementation starts from compatible memory operations and reductions. It groups adjacent work and recursively examines the operands. A packed store depends on a pair of multiplications, which in turn depend on a pair of loads and the repeated gain. It must also check the trip count, address expressions, possible overlap and effects. A remaining element can keep the scalar order. The actual support extends beyond this example, including selected narrow loads and recurrence patterns. The detailed contract is documented at the start of `packages/mid/src/opt/vectorize.ts`.

If `y` starts one element after `x` in the same buffer, the scalar loop can feed each new value into the next iteration. Loading both old values before storing the first new one changes that computation. Adjacent addresses are evidence of a convenient memory layout. They say nothing about this conflicting access. This is one reason to keep the vectorizer's own memory checks even when a source region is described as an array operation.

Look at the decisions attached to the actual invocation before explaining an unvectorized loop. A refused shape is different from an unused pass. A vector body already emitted by the frontend may leave no scalar loop to transform. A successful transformation may still cost more than the scalar computation if most executions take the short tail. Each observation requires a different remedy.

## 3. Identify a shared problem with two clients

### A radio with a time history

In the F12 sibling project, `book/kern/devloop/host/noise/room.c` calculates the body of one character. `layer` iterates over score events, calls `body` and adds the result at a resolved onset. Radio in `voices.h` generates notes with separate phases, modulation and filter state. Once their individual controls and contributions to shared state have been resolved, the six notes of the Sleep movement are candidates for evaluation in local note time even when the onsets differ. Their contribution to a common output must still be added in the original order to preserve floating-point rounding.

Today `compile.mjs` compiles C with Clang, and `link.mjs` inserts generated CTK sample code at selected calls. CTK sees the step. The enclosing note loop still lives in C. F12 must first expose the region that owns the note instances. Merely adding a pass to CTK cannot change code that never reaches it.

### A moving stroke with several vertices

Relative to `book/kern/devloop/` in F12-OS, `host/noise-draw.mjs` parses trusted drawing callbacks. In `js/services/desk/ui/figures.js` the generated Radio scale has eleven fixed tick paths and a moving needle. The pen can change a point according to time and signal level. Two vertices can apply a pure position transform independently if they read only their original coordinates and shared settings and write distinct outputs.

A stroke that reads the previous transformed point has an additional dependency. Two partially transparent fills also depend on paint order. Moving their vertices independently does not authorize reordering the fills. Keep path construction, tessellation, clipping and presentation with the renderer.

| Question | Voice | Vertex |
| --- | --- | --- |
| What indexes instances? | Event identity | Point index within path |
| What can be shared? | Sample rate | Frame time and transform |
| What varies? | Pitch, phase, note length | Original coordinates |
| What survives? | Private filter history | Nothing for a pure transform |
| Where does order matter? | State update and mix | Connectivity and paint |

The common question is whether a set of evaluations can be grouped without changing their observations. Implement the input binding in CTK first. F12 identifies which notes are independent and constructs the enclosing caller. The simplest grouping implementation is a dedicated transformation in that first client. Adopt it for the initial Radio experiment. Extract a shared analysis when the vertex example can use the same legality test. Avoid adding oscillator names or drawing commands to Mid.

### Work one instrument through the split between client and compiler

In a frequency-modulated oscillator the carrier phase determines the basic oscillation. A second oscillation changes the argument of the first. In F12's `book/kern/devloop/host/noise/radio.js`, `ph` is the carrier phase, `pm` is the modulator phase, `w` is an angular increment per sample, `r` multiplies that increment for the modulator, `I` is the modulation depth and `g` scales the result.

```text
phNew = phOld + w
pmNew = pmOld + w * r
signal = tanh(1.7 * sin(phNew + I * sin(pmNew))) * g
```

The next section of that function filters the signal. A filter with history uses earlier input or output information in addition to the current sample. Here the two internal fields `s1` and `s2` carry the relevant history. A triple of coefficients changes how strongly those fields affect the output. The two channels use distinct triples. The current C caller in `dsp.h:radioTick` supplies a lane selector [0, 1]. The kernel chooses the left triple for the first lane and the right triple for the second.

This split reveals an opportunity. For one note, the two phases begin equal across channels. The increments are scalar inputs broadcast across both. There is no channel-dependent operation before the coefficient selection. Assuming those initial values and the same numeric semantics, both channels will produce the same pre-filter signal at every step. An induction proves this. It is true at initialization, and adding equal increments to equal histories preserves equality. Changing a future instrument to detune the channels independently would invalidate the proof at the first affected input.

Suppose a compiler instead groups notes A and B. It could compute a vector of oscillator values [signalA, signalB] once, then consume it twice using two vectors of filter coefficients and separate histories. Here is the proposed logical layout for one pair. Every displayed row occupies a vector of two doubles.

```text
field             lane 0       lane 1
ph                A.ph         B.ph
pm                A.pm         B.pm
left.s1           A.L.s1       B.L.s1
left.s2           A.L.s2       B.L.s2
right.s1          A.R.s1       B.R.s1
right.s2          A.R.s2       B.R.s2
```

Count the rows by inspecting the current declaration `Pair history[4]` in F12's `voices.h:radio`. For a single note A the four current pairs are [A.ph,A.ph], [A.pm,A.pm], [A.L.s1,A.R.s1] and [A.L.s2,A.R.s2]. The phase values are stored twice even though they remain equal. Each pair of channel-specific filter fields already occupies one vector. Six distinct mathematical quantities per note therefore occupy eight scalar storage positions. The proposed six rows above cover **both** notes together.

Each old stereo instance uses four history vectors. Two instances therefore occupy eight vectors, or 128 bytes. The proposed joint state uses six vectors, or 96 bytes. This is a calculation about four named fields, not a measurement of total memory usage. A program that repacks the original eight vectors into a second temporary region actually increases peak memory while both layouts are live. To realize the reduction, initialize the grouped layout directly and retain it for the duration of the pair.

There is an important intermediate experiment. Keep one note per call and compute its oscillator once as a scalar, then broadcast the finished signal into the stereo filter. This avoids both the input repacking and the extra channel-specific filter calls. Whether two different notes are cheaper together depends on how the target implements the scalar math and how much work the two notes actually share. The comparison with a scalar oscillator feeding a stereo filter isolates the value of organizing work by voice. Comparing only with the original duplicated phase arithmetic would confound two changes.

In the proposed voice variant, avoid executing the full existing `tick` twice, once for each channel, with one common phase address. The first call would advance the phases and the second would advance them again. Split the representation into a phase-producing expression with a single commit and two consumers of its result. If that split is not available, a mechanically simpler first lowering can retain separate phase histories for the left and right component. That preserves the redundant computation and should be labeled as such. It cannot demonstrate the saving from oscillator sharing.

One way to make that single commit explicit is to lower the following expression graph. The right side of every assignment reads the previous state or a value already defined in this iteration. The two calls named filter consume the same definition of drive. They have no access to a mutable oscillator.

```text
load old[0..5] from six disjoint 16-byte slots
ph1, pm1, drive = excite(old[0], old[1], settings)
L, ls1, ls2 = filter(drive, old[2], old[3], left)
R, rs1, rs2 = filter(drive, old[4], old[5], right)
emit the two channel pairs to separate output storage
commit [ph1, pm1, ls1, ls2, rs1, rs2] once
```

Here a comma-separated result means several SSA definitions in the enclosing block. It requires no new Mid instruction for a tuple. Both consumers take the same Mid value reference for drive. At local index 0 with two zero phases and increments [2,3], both filters see the signal derived from phases [2,3]. Seeing phases [4,6] in the second filter identifies an extra update. Make the two channels use different coefficients to expose a swapped output. Then end B first and compare both final histories before advancing A alone. A detuned variant whose left and right increments differ must decline the shared phase plan.

Include a layout description with the proposed bindings. For this example the lane identities are [A,B], time is local, field order is the six rows above, and the two output vectors are ordered left then right. The client supplies initial state and owns the expansion back to individual note buffers. The generator should compare the caller's layout description with the kernel's before linking. A swapped axis at the same vector width cannot be detected from the Wasm types alone. For an initial test, leave the deployed declaration intact until the wrapper, caller and linker checks are ready together.

### A drawing example that rejects an overgeneralization

A pure transform of two points might take x coordinates [1, 4] and y coordinates [2, 3]. Let the scale be 2 and let a frame-wide translation add 10 to x and subtract 1 from y. The expected result is [12, 18] for x and [3, 5] for y. These example values deliberately make both coordinates and both instances different. They can detect a transposition of the two axes. They also make the output independent of whether the compiler uses columns of coordinates or interleaved point records internally.

An existing path recorder may supply interleaved coordinates [1, 2, 4, 3]. Loading that array as two vectors gives the pairs [1, 2] and [4, 3]. The lanes now describe coordinates of one point instead of two x coordinates. This layout can still be useful if scale and translation are per coordinate. There is no reason to transpose unless the candidate computation and its consumers make the alternate layout preferable. Charge for both arrangements at the point where they meet the actual path renderer.

Now change the rule so that each point follows the previous transformed point by a fixed fraction of the difference. For the x coordinates let the previous transformed value start at zero and use one half of each difference. The first result is 0.5. The second is 0.5 + (4 - 0.5) / 2, or 2.25. If the second lane reads the original first point, it computes 1 + (4 - 1) / 2, or 2.5. The intended algorithm has a carried dependency. Two independent paths could still be processed side by side. A point dimension that is illegal for one path does not exclude a path dimension elsewhere.

These transformations are illustrative tests for a future client. The production drawing path builds geometry in JavaScript. The architecture should share the ability to ask which identities, dependencies and writes are independent. It need not prescribe whether the answer will eventually be used by a Wasm emitter or a graphics shader.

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

### Prove what a memory access can invalidate

Two expressions **alias** when their accesses can reach the same storage. For scheduling, the key question is whether one of the accesses can change a value observed by the other. Two reads of an immutable table can overlap freely. Two stores to overlapping ranges, or a store followed by a load of the same range, usually require order.

Suppose a program uses a common allocation and addresses below are byte offsets from its start. Write a range as [begin, end), where the end is the first byte beyond the access. This convention makes the length equal to end minus begin and avoids counting a boundary twice.

| Value | Range | Role during one step |
| --- | --- | --- |
| Phase | [16, 32) | Read old values and write next values |
| Modulator | [32, 48) | Read old values and write next values |
| Output | [64, 80) | Write result |

Touching endpoints cause no overlap. Moving the output to byte 24 gives [24, 40), which overlaps the second double of Phase and the first double of Modulator. Reading both old histories before the first write remains necessary and is no longer sufficient. The later state writes could also overwrite the result. The allocator must respect simultaneous liveness at the call boundary.

For two distinct instances A and B, summarize the reads and writes of a step as sets of byte ranges with an allocation identity. Set intersection below means any overlapping ranges in the same allocation.

```text
conflict(A, B) =
    intersects(A.writes, B.reads) or
    intersects(B.writes, A.reads) or
    intersects(A.writes, B.writes)
```

This simple rule is conservative. It rejects even two writes that happen to store equal values. It handles the memory part of the first client, where the constructor can allocate private history and temporary output for each note. It does not account for implicit effects. Summaries must also name random streams, ordered emissions and calls that can observe other data. Treat an uncharacterized call as ordered. An omitted write is a correctness problem. An unnecessarily broad write merely leaves work in the original sequence.

`packages/mid/src/opt/alias.ts` already reasons from the allocation an address is based on. It handles static objects, stack slots, parameters and less precise cases. It can compare constant offsets from a common base. An application event number cannot be substituted for a pointer base. For a Wasm linear memory, two arguments are usually just integer offsets into the same memory. Fresh event numbers inside a score grant no additional pointer guarantees to a caller outside that score.

Use the construction proof where layouts are known. For a dynamic outer buffer, check that each offset and length fits the actual allocation and that computing the end cannot wrap. A valid scalar last element does not authorize reading a full vector from that address. In ordinary Mid loop vectorization the compiler can generate a guard on the extent and preserve a scalar path. The embedded sample has a direct vector interface. The caller providing memory must already have reserved both elements of each vector it passes. Keep these two responsibilities separate when debugging a last-element fault.

### Derive and expire analysis results

A **live** value is one that a future operation can still read before it is replaced. When the compiler knows the execution order, it can walk backward from all externally observed outputs and state commits. At a definition the old demand for the defined value is satisfied. At a use the contributing operands become needed. At a branch, include demand from each possible successor. In a representation with block arguments, propagate each demanded destination parameter back to its corresponding edge argument.

Consider four operations in order. Values are arrays here, so their storage cost can dominate the computation.

```text
1. produce X
2. read X to produce Y
3. read X and Y to produce Z
4. hand Z to the caller
```

Immediately before operation 3 both X and Y are live. Reusing X for Y at operation 2 corrupts the later read of X. If each operation is an opaque function, Z also needs distinct space during operation 3. If the compiler proves that operation 3 reads only matching elements and supports overwriting a consumed element, Z can reuse X as it goes. A last-use result alone does not prove that in-place access pattern. A neighboring-sample filter could legally use an earlier element after a store to that element.

Start with an allocation per live array. Derive an interval from the first write to the last read along the actual schedule. Reuse a free slot when its size and alignment fit. For the initial linear schedule, a simple ordered walk suffices. Branches and overlapping worker tasks require more care. If the caller owns a result until a message has been copied, the last instruction in the producer's function is too early to release it. On the other hand, if two arms of a conditional are mutually exclusive, a single interval over the whole function can be conservative. Use that simple interval until a measured memory problem justifies path-sensitive allocation.

The toolkit already caches analysis results. `tk.analysis` defines an analysis, and `fn.get(analysis)` requests it for a function. See `packages/toolkit/docs/guide.md` sections 9 and 11 for an example that defines backward liveness with `tk.std.dataflow`. A change to an operand affects its users but may leave all block edges identical. Use function revision tracking for value facts. The more selective control-flow revision is sufficient for dominance and loop structure. Reusing that narrower cache for liveness would incorrectly retain old demands.

Scheduling adds information external to the code. The same function can run with a shared step on one invocation and an instance-specific step on the next. Caching a final binding decision by function revision alone would silently reuse the first answer. Cache only properties implied by the function inside the function analysis. Combine them with the current invocation's bindings, numeric policy, allowed target shapes and clocks when choosing a schedule. This keeps the analysis reusable without teaching the toolkit how to hash an entire Noise scene.

A worker or editor that stores a decision for later display needs the identity of the analyzed program and plan. Store serialized field names, source spans, reasons and selected bindings. Do not retain live IR object references as a long-lived report. A subsequent rewrite may remove the referenced object or reuse its printed name in another function. Recording the source site beside the operation identity lets a reviewer understand which part of the old program the record explains.

## 5. Choose a legal schedule

The proposed scheduling domain is trusted compiler definitions for an explicit group of finite, solver-free time steps or pure point transforms. Each candidate has known operation order, typed inputs, declared state ownership and a specified output order. The application retains its existing ordered execution for regions without evidence of independence. Arbitrary JavaScript dependency discovery would require a much larger analysis and supplies no benefit for these examples.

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

### Price the useful arithmetic in an unequal pair

For a pairing experiment, lengths must refer to the iterations the candidate loop actually executes. A score's duration parameter may be transformed by the instrument. A final mixed output can include effects that last well beyond the last oscillator update. Obtain the two local bounds immediately before entering the instrument loop. The measured lengths should also account for any increase in sample rate used to synthesize the instrument.

Take a small example chosen to exhibit both a common prefix and an unmatched suffix. A has five local steps, B has three. In the serial computation the order of private calculations is A0 through A4 followed by B0 through B2. In the alternative schedule each vector operation advances corresponding local indices. A simple schedule is

```text
work      A                  B
pair 0    A0 from A.initial  B0 from B.initial
pair 1    A1 from A0         B1 from B0
pair 2    A2 from A1         B2 from B1
single    A3 from A2         finished
single    A4 from A3         finished
commit    add A at onset A, then add B at onset B
```

There are eight useful instance steps. Six of them participate in a pair. The fraction 6/8 measures coverage by the paired loop. If instead the implementation issued five vector iterations and discarded the extra work, it would have ten lane positions and use eight of them. That fraction, 8/10, measures occupancy of a different schedule. Mixing these denominators can make a weaker implementation appear stronger. Record the counts alongside every reported percentage.

For a first estimate let `a` and `b` be the two lengths, `m` their minimum and `d` their absolute difference. Measure the following on the target of interest.

- `C1` is the average cost per step in an existing single-instance schedule, including the channel arrangement it already uses.
- `C2` is the cost of a paired step with both channels accounted for. If the transformed voice needs two filter executions per step, both enter this term.
- `P` is the additional setup, layout conversion, extraction of final state and any extra memory traffic associated with the pair.
- `Ct` is the cost per unmatched step, which can exceed `C1` if the suffix uses a less suitable representation.

Holding the common final mix fixed, compare

```text
ordered = (a + b) * C1
paired  = P + m * C2 + d * Ct
saving  = m * (2 * C1 - C2) - P - d * (Ct - C1)
```

The expression follows from `a + b = 2*m + d`. It immediately gives a negative case. If a paired step costs at least twice as much as the existing single step and the tail and setup bring no saving, increasing the common prefix cannot make the proposal profitable. A long note does not repair an expensive inner loop. When the denominator `2*C1 - C2` is positive, the break-even prefix length follows by dividing the remaining overhead by that per-step saving.

The formula is a hypothesis to test, not a dispatch policy derived from the five-step example. The costs may change with the amount of working storage that remains in cache, the current branch or the selected instrument. First collect results per instrument and pair of lengths. Fit a simple rule only if it predicts gains on held-out compositions. Keep a manual selection during investigation so that an unprofitable candidate can still be examined.

When A and B have separate costs and A is longer, use the paired-prefix difference `m*(C1A + C1B - C2AB)`, then subtract setup and `d*(CtA - C1A)`. Measure each scalar prefix with the same active branches as the pair. Measure setup around allocation, packing and extraction outside the loop. Measure the continuing suffix separately from the prefix. This prevents charging a longer, more expensive last syllable to the whole pair. These measurements have yet to be made. The F12-NOISE-OPT note trace at `c2fe067` records 34,752 and 38,592 internal steps for the last Radio Sleep pair, so that example has m = 34,752 and d = 3,840. Those are operation counts only.

For more than two notes, start with adjacent compatible pairs in score order. Sorting by similar lengths can increase the common prefix, but also changes preparation order and may require extra temporary storage while earlier voices wait for their turn to mix. Consider sorting only after the client materializes the per-note controls in their original order and proves that computing private results in another order has no observable effect.

### Fusion and packing interact

Suppose a producer fills an intermediate array with a waveform, and a filter reads one element at a time to update its private history. If no other operation reads the array, a fused loop can compute the waveform and apply the filter immediately. The two loops must agree on the logical index. A producer running at twice the output sample rate and a consumer using every other sample with a wider filter window require an explicit resampling dependency. Simply fusing by the same integer index changes which input samples contribute to each output.

Even a pointwise example has a numerical condition. If the original waveform was stored in a float32 array but arithmetic is performed in double precision, the store rounded each value. A fused double expression that feeds the filter directly omits that rounding. Model the conversion as part of the operation. Remove storage if useful, while preserving the conversion. A later precision experiment can then change that operation deliberately and compare the consequences.

Consider a voice with two filter consumers, left and right. Fusing the producer into both filters independently may duplicate every sine evaluation. Computing the producer once and sending the result to two consumers in one loop avoids the buffer and the duplicate arithmetic. It can also increase the number of values that remain live at once. When target registers run out, the machine stores intermediates in memory and loads them later. Inspect the generated result before concluding that removing a source-level buffer removed all traffic.

A sensible first ordering is to expand the bounded region, simplify its arithmetic, identify shared producers, form compatible groups, then fuse only within the chosen schedule and allocate arrays after that. Compare with fusion before grouping when both are legal. One order may expose repeated work. The other may hide evidence that two loops have identical bounds. The implementation should expose both choices as edits to the same sequence of passes, with each occurrence visible in a report.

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

### Implement the first binding without widening the public toolkit API

Begin with the existing `Kernel` in `apps/circuit/src/kernel.ts`. Its `shape.inputs` gives ordered names. Copy those names into the binding record before CK rewrites. A constant may remove every use of the first argument. It must leave the second argument in its original slot. Test this with an unused scalar followed by a vector. A placement plan in `levels.ts` describes when to compute values. It does not identify which inputs are repeated across instances. A new local decision about where each argument comes from can therefore live beside the sample lowering, without adding fields to every CK operation.

The following is proposed TypeScript for the first binding experiment. The plan builder from the preceding example would eventually construct the `perInstance` set. Initially a focused test can pass the set directly. This version supports the embedded two-double sample only. It gives every ordinary input a choice between the existing shared number and a pair of independent numbers.

```ts
type InputMode = "shared" | "perInstance"

type InputSlot = Readonly<{
  key: string
  index: number
  mode: InputMode
  type: "f64" | "v128"
}>

function bindInputs(
  names: readonly string[],
  perInstance: ReadonlySet<string>
): InputSlot[] {
  return names.map((key, index): InputSlot => {
    const distinct = perInstance.has(key)
    return {
      key, index,
      mode: distinct ? "perInstance" : "shared",
      type: distinct ? "v128" : "f64"
    }
  })
}
```

`index` counts ordinary inputs only. The state and output pointers precede them in the Wasm function. The `m.define` callback already receives those two arguments by name followed by a rest array `args`. Its `args[0]` is the first ordinary input. Adding two when indexing this array would read an unrelated argument. Add two only when indexing a full Wasm parameter list.

Use the same ordered binding to declare the function type and to lower a read. Recomputing the order by walking the optimized graph is unsafe. An optimizer can eliminate a dead use, or a fold can visit a later parameter first. The caller still follows the declared order. For the first change, retain even unused parameters in the signature and test that removing a use does not shift a subsequent argument.

```ts
// Proposed fragments inside lowerSample.
// slots comes from bindInputs(shape.inputs, perInstance).
const byName = new Map(slots.map(s => [s.key, s] as const))
const h = m.declare("sample", [
  "i32", "i32",
  ...slots.map(s => s.type),
  ...shape.knobs.map(() => "v128" as const)
], [])

// In the existing emitLevels leaf callback, for kind "input":
const slot = byName.get(v.attrs.key)!
const arg = args[slot.index]
return slot.mode === "shared"
  ? b["v128.splat"](arg, {shape: "f64x2"})
  : arg
```

These fragments assume the existing validated `shape` and use the builder already provided in the function. Derive the binding from that shape at compile time. Keep the logical meaning of the lane in the surrounding schedule because the binary type `v128` alone cannot distinguish [left, right] from [voice A, voice B]. Include the ordinary input names, positions and types in the lowering result consumed by the linker and the inspector. Use one representation for that description and the emitter's decisions.

A stage retaining these choices must own a snapshot of them. A caller might mutate the original set after creating two experiments. Convert the set into the ordered records at construction or make a private copy before saving a deferred callback. A `ReadonlySet` annotation restricts one caller at type-checking time. It does not prevent a different owner from mutating the same underlying object.

There is a simpler extension for a parameter that never changes over a block. Declare a knob and pass a vector as its setting. That route already supports two values. It becomes misleading when the input is a changing stream whose value must arrive at each step. A future optimizer could treat a knob expression as invariant and move it outside the loop. Use a knob for a true setting and ordinary per-instance inputs for changing values. Give the distinction a test where the second step uses a different pair of increments.

### Connect the Wasm caller and prove that it supplies both lanes

Changing `lowerSample` alone creates a module whose sample function accepts a vector. A direct JavaScript invocation cannot provide that argument. The test must contain a Wasm caller. Use the existing `mid.program` function builder to define a wrapper in the test module that accepts addresses. Load the input vector inside Wasm and call the generated function. To do that without generating a second version of the sample implementation, extract the definition of the sample function into an internal builder taking the existing module and resolved binding. Have production `lowerSample` and the test module call that builder. Keep the wrapper out of the production sample artifact because F12's linker expects a single body.

This is the proposed test calling sequence. The notation names the arguments rather than committing to a new public builder API.

```text
sample(state: i32, output: i32, step: v128)
    phase = v128.load(state)
    next = f64x2.add(phase, step)
    v128.store(output, next)
    v128.store(state, next)

testStep(state: i32, output: i32, inputs: i32)
    step = v128.load(inputs)
    call sample(state, output, step)

JavaScript writes phase [0, 10] to byte address 16
JavaScript writes step  [2,  3] to byte address 32
testStep(16, 64, 32) gives [2, 13]
JavaScript writes step  [5, -1] to byte address 32
testStep(16, 64, 32) gives [7, 12]
```

The second call tests that the new input is read and the previous state retained. A program accidentally retaining the first increment would return [4, 16]. A program resetting history to its initial values would return [5, 9]. This is stronger evidence than merely finding a vector add, which exists in all three programs.

Use the existing construction sequence in `lower.ts` after the definitions. Finish the module, run SSA and Mid verification, run the selected Mid plan, verify the final program and call the Wasm backend. The observed `lowerSample` calls `mid.standard.run(program.ir, {})`. The separate block-oriented `lower` accepts `LowerOptions`, including `optimizeMid`. Passing a setting to that other path cannot turn off this sample's Mid plan. To compare the baseline against the standard schedule, make that choice explicit at this actual invocation and keep the verification and mandatory emission steps in both runs.

The production client has one more interface. Read `book/kern/devloop/host/noise/link.mjs` in F12-OS. Its `sample` validates the kernel input names and result counts, lowers it, decodes its Wasm body and checks that the body can be embedded. Its `lower` walks the live calls from the selected renderer. At a sample call, `inline` consumes the operands from the caller's stack in reverse order, remaps local indices and inserts instructions into the caller. The F12 implementation also maps knob slots and materializes defaults.

A change from `f64` to `v128` does not change parameter count. The existing name and count checks alone cannot certify the new interface. For each ordinary input compare the decoded callee parameter type at its position with the caller's corresponding import type. Check the two pointer types, the result convention and the mapping from knob keys to actual vector operands or declared defaults. Have the generator retain the ordered binding record alongside the module. For each slot include the name, position, type, lane meaning in order, history layout and update point. At the start of inlining, compare the caller’s planned operands and history addresses with that record before assigning locals or splicing instructions. A decoded vector type alone cannot distinguish a stereo frame from a voice pair. Test both a swapped pair of unequal increments and a stereo operand passed where two voices are expected. A useful proposed diagnostic at this link boundary is `tick input w requires a voice pair, caller supplies a shared number`. It names both the argument and where the mismatch was observed.

### File-by-file change sequence

| File or symbol | First change and immediate check |
| --- | --- |
| `apps/circuit/test/sample.test.ts` | Add the two-step wrapper case. Contrast the existing broadcast and per-instance calls. |
| `apps/circuit/src/lower.ts` | Factor the function definition and implement the ordered bindings. Inspect the declaration and all input reads. |
| `apps/circuit/src/kernel.ts` | Keep the current ordered shape. Put the binding type here only if another circuit module consumes it. |
| `apps/circuit/src/compile.ts` | Add a stage only when the inspector requests a reusable binding decision. Leave unrequested code generation lazy. |
| F12 `host/noise/dsp.h` and `voices.h` | Supply the chosen vector arguments and preserve the actual history layout. Check one complete pair and its tail. |
| F12 `host/noise/link.mjs` and `compile.mjs` | Carry the same declaration through decoding, local remapping and final validation. Compare complete packets. |
| `packages/mid/src/opt/vectorize.ts` | No initial edit. Capture a refusal or missed opportunity in an actual Mid loop before extending it. |

The cross-repository steps describe future coordination. The host studies here do not change any of these files. The initial experiment requires no global setting, package release, new instruction opcode or new runtime dependency.

### Reuse existing optimizations

- Start in CK for arithmetic. `passes.ts` already folds constants, simplifies identities, shares equivalent operations and removes unused values. Use `strictZero` to restrict sign rewrites. It does not guarantee that CK sine preserves the sign of zero, as the experiment below shows. Replacing `x * 0` with positive zero is not generally valid.
- Place operations using `levels.ts` where its rules apply. Perform cross-instance analysis before lowering erases ownership. Fuse adjacent loops only if they preserve traversal, intervening effects and rounding points. Keep a separate pass when a peak must be known before scaling.
- Inspect `packages/mid/src/opt/pipeline.ts`. Its standard plan already includes global value numbering (reuse of equal expressions) and loop-invariant code motion (moving stable work before a loop). Its baseline omits optional transformations. `vectorizeFn` is a separate facility. Verify the actual route before claiming any pass ran.
- Retain the existing Mid SIMD representation and Wasm emitter. Extending vector math beyond the existing circuit algebra needs a specified range, precision, lowering and target availability. The exact baseline may still call scalar math. Approximation requires an explicit client decision.

### Decide which arithmetic an optimization promises to preserve

A call written `Math.sin(x)` appears in the third fragment of the trace. It is easy to read that spelling and assume it ultimately calls the host's function. The decoded module has no imports. In this route the circuit frontend emits a CK `sin` operation, and `apps/circuit/src/lower.ts` dispatches to the vector arithmetic implementation in `apps/circuit/src/algebra.ts`. The CK evaluator in `ir.ts` uses the same algebra with numbers. By contrast, the F12 Clang module can still import the host's scalar sine for calls outside the CTK sample. Count the imports at the boundary you are studying.

Here is the strategy used by `algebra.ts:sin`. The first task is argument reduction. For an angle x in radians, choose the nearest integer k to x divided by pi. Subtract k multiples of pi to bring the remaining angle r close to zero. The implementation splits pi into two pieces to reduce the loss in subtracting nearby quantities. It then evaluates a polynomial in the square of r. Starting with the highest coefficient, each step multiplies the partial result by the squared angle and adds the next coefficient. This is Horner's method.

```text
k = nearest(x * inversePi)
r = (x - k * piHigh) - k * piLow
z = r * r
p = lastCoefficient
for c in remaining coefficients from high degree to low
    p = p * z + c
odd = k - 2 * floor(k / 2)
answer = (r * p) * (1 - 2 * odd)
```

The final factor reflects the identity that adding pi reverses the sign of sine. The expression for `odd` also works for negative integers. The same sequence of operations can run in each vector lane. In `sources/trace.txt`, `%6` in the sine Mid body rounds to the nearest integer, `%12` holds the reduced argument and `%13` holds its square. The complete decoded sample body contains 72 instructions in this build, including input preparation and the store. That count is not the cost in processor cycles.

A numerical comparison gives a more important result. The probe supplied positive and negative zero to check sign handling, one sixth of pi as an interior angle, half pi at the reduction boundary and two integer multiples of pi near zero crossings. The following values came from Node 24.18 and the generated two-lane Wasm code with `strictZero: true`.

| Input | CK sample | Host Math.sin |
| --- | ---: | ---: |
| Negative zero | +0 | -0 |
| Positive zero | +0 | +0 |
| pi / 6 | 0.49999999999999994 | 0.49999999999999994 |
| pi / 2 | 0.9999999999999999 | 1 |
| pi | 1.1102230246251565e-16 | 1.2246467991473532e-16 |
| 2 pi | -2.220446049250313e-16 | -2.4492935982947064e-16 |

The signed-zero row matters for the compiler contract. In `passes.ts` the strict setting excludes two sign rewrites that can reverse a zero at cancellation. It does not replace the arithmetic defining CK sine with JavaScript's built-in sine. For negative zero, subtracting a negative zero product during argument reduction can produce positive zero. The difference can be observed with `Object.is` even though ordinary numeric equality considers the values equal.

Two conclusions follow. First, use the chosen language definition when testing an optimization of an existing CK computation. If the CK program already uses the polynomial, changing only how its independent instances are grouped should preserve that computation. Second, replacing a C call to the host sine with the CK polynomial changes the operation being evaluated. It needs its own numerical decision. A vectorization claim cannot quietly include that replacement.

An error investigation for a proposed replacement should record the actual argument ranges and values seen in the target instrument, including long phases. Test sign changes, values on either side of reduction boundaries and the largest observed magnitudes. Near zero, dividing an absolute error by a nearly zero reference can make a tiny difference look unbounded. Report the absolute difference there, record any zero-sign change separately and inspect the propagated error in state. Repeat the same input through the actual filter and compare onsets, tail length, channels and envelopes. These few angles establish a counterexample to exact interchangeability. They give no general error bound and no evidence of audibility.

Keep the original order of floating-point operations, including conversions and separate multiply and add results. Contracting a multiply followed by addition into a fused operation can eliminate an intermediate rounding. For the F12 build `compile.mjs` supplies `-ffp-contract=off` to Clang. Inspect the generated sequence too. Check both signs of zero, reduction boundaries and representable values on either side of float32 rounding points in isolated arithmetic tests. A frontend's numeric contract controls which rearrangements it can permit. A measured speed advantage does not strengthen such a contract.

For a strict migration, keep the current math definition at each observation point. If an approximate lowering is requested in the future, its numerical domain and permitted error must be chosen before seeing candidate results. The current study supplies no tolerance that would justify making such a change automatically.

### Keep the pass boundaries observable

The first pass a developer adds is often the easiest one to count and the hardest one to attribute. Consider a newly exposed expression `gain * (x * 1)` with gain fixed at one. Specialization first replaces the known control with a constant. Identity rules then eliminate the two multiplications. If there are no other uses of the old constants, dead-code elimination removes those values. Crediting all removed nodes to the specializer would hide the dependency on simplification.

Report the program that each step receives and the change it makes. For the arithmetic example, compare specialization alone, simplification alone and the two together against the same baseline. The first comparison establishes that a known operand was exposed. The second removes only the identity visible before specialization. The composed run tests whether both identities disappear. When one step is disabled, leave later steps present and report any reason they could no longer match.

The toolkit's staged computation also helps with interactive edits. A dependency such as `source -> kernel -> opt` can be shared by a listing and a code emitter. An edit to the binding plan need only invalidate stages that use it. Reusing the generated binary across binding edits is unsafe because the calling convention may have changed even though the arithmetic did not. An inspector requesting help should not cause the binary to be generated. Test both by counting actual stage requests with and without the edit.

The unit of caching matters. A compiled kernel can remain reusable when a character changes pitch and pitch is a runtime argument. A finished audio packet containing the original pitch cannot. The application owns that result cache and its invalidation rules. CTK owns the compiler plan and its generated results. A common field name such as `frequency` does not imply a common lifetime.

## 7. Measure and qualify the proposal

Start with `packages/toolkit/docs/optimization-studies.md`. Its `tk.instruments.time()` groups completed compiler operations and `tk.instrument` scopes observation. It reports compiler work. Time generated code separately. A pass may run, report a change, increase compilation time and produce no improvement in the resulting program.

Record module, plan slot, function, candidate axis, reason, chosen layout and source sites. Distinguish a disabled occurrence from an unchanged run or a request served from a cached stage. Rebuild from equal inputs in both variant orders. Compare first-use and repeated execution, active lanes, packing and transfer cost, memory extent and numerical output. Use the repository's timing service for speed comparisons. This guide reports a functional host probe only.

### Design a comparison that can distinguish the causes

First ask which decision the result will settle. For the increment example the question is whether two input values can be represented without changing the rest of the calling convention. The answer comes from the state and output of the second call. There is no need for a performance test of a JavaScript harness that makes one Wasm call for each addition. The real client embeds the step inside a compiled loop, so measuring the harness would mostly characterize a different interface.

For a throughput question, choose a complete hot loop and hold its externally visible work fixed. Use the same prepared note parameters, onset positions, lengths, channel configuration, numerical policy and target. Save the preparation recipe as well as the resolved parameters. If a variant changes the sequence of random draws, compare preparation first. Two equal-length notes can still have different modulation histories and therefore exercise different operations.

Use the following comparisons. They are proposed experiments, not additional results of the host probes.

| Question | Control | Candidate | What must agree |
| --- | --- | --- | --- |
| Does per-instance transport work? | Two separate scalar evaluations | One pair with distinct inputs | State and result per step |
| Is duplicate oscillator work costly? | Original stereo history | Shared oscillator within one voice | Both channel sequences |
| Does voice packing help? | Best validated single voice layout | Two grouped voices | Complete ordered mix and final history |
| Does a fusion remove useful traffic? | Materialized intermediate | Same calculations with store rounding preserved | Consumers and observable conversions |
| Does a different math definition matter? | Current implementation of that call | Candidate math in the same schedule | Explicit numerical comparison before any timing conclusion |

A baseline must be regenerated under the same flags as the candidate except for the named change. A C compiler may independently vectorize part of what the researcher calls a scalar build. Inspect the selected loop and describe any remaining vector instructions. The natural baseline for a shipping decision can be the currently deployed version even when it already uses SIMD. The baseline for a causal claim about a particular vector transformation must isolate that transformation.

Separate the following intervals in the harness. Stage timings belong to the compiler. Module construction and first invocation belong to startup. A repeated invocation with changed controls and an already instantiated module measures warm calculation. Reusing the previous output measures cache lookup. The host can compare arithmetic plausibility, while actual application latency includes queueing, copies and synchronization with a browser or sound service. Never subtract timestamps from two unrelated clocks without establishing their relation.

A proposed measurement record can be plain data. Each observation identifies enough context to replay it. A workload ID should resolve to the complete captured fixture, not just a movement name.

```ts
type Observation = Readonly<{
  revision: string
  workload: string
  plan: string
  target: string
  phase: "compile" | "startup" | "compute" | "transfer"
  pair: number
  order: "AB" | "BA"
  variant: "A" | "B"
  elapsedMs: number
  usefulSteps: number
  pairedSteps: number
  peakBytes: number
  outputMatches: boolean
}>
```

Define `pairedSteps` here as the number of instance steps covered by pairs. In the five-and-three example it is six, not three. `peakBytes` must specify which memory is sampled in the experiment description. Wasm's current page extent, peak arena allocation and host process memory answer different questions. Record additional counters in separate named columns if the comparison requires more than one.

### Interpret paired observations

In each pair run both variants on the same fixture. Alternate their order and record it. When a first pass warms a table, either prepare both sides identically before measurement or deliberately measure separate cold starts. Leaving the same instance warm for only the second member of each pair creates a bias that changing the execution order may reveal but does not explain.

For illustration only, suppose paired elapsed times in milliseconds are (12, 10), (13, 12), (20, 21) and (12, 10). The improvement defined as control minus candidate is 2, 1, -1 and 2. Sorting gives -1, 1, 2, 2 and the median is 1.5 ms. The negative observation remains part of the result. It may correspond to a branch that leaves one lane idle, or to unrelated scheduling. The four synthetic values cannot decide which. Inspect the order, fixture and traces rather than deleting the observation.

Report paired differences and their spread for each workload. If all positive observations occur when the candidate runs second, investigate warm state before reporting a benefit. If occasional pauses matter more than average cost, display those slow observations and the number of missed application deadlines as well. The median alone gives little information about rare stalls. A short run cannot support a precise claim about a rare event.

Choose the experimental effort from the decision and measured variability. Use a preliminary run to identify startup behavior and the observed spread, then freeze the protocol for the comparison. Keep paired observations together when estimating uncertainty. Repeated calls within one already-warm process share cache state and are not independent cold-start samples. If the observed uncertainty is large relative to the decision at hand, report the question as unresolved. Repeating the measurement until a desired sign appears would undermine the interpretation.

On this repository, timing work is submitted through the timing service documented in `tools/uu/README.md` and `tools/bench/uu.sh`. Read the project gate guide before scheduling a real compiler change. The application guide separately specifies the F12 action and device decision floor. A new universal time cutoff for all CTK targets would be misleading because a deployment target and a compiler author can value completely different quantities.

### Locate a regression at the first boundary where it appears

Begin with the smallest input that still contains the discrepancy. Preserve unequal lanes and nonzero previous state when reducing it. Record the exact revision, target, selected passes and fixture. A minimized input that makes both histories equal may make the fault disappear without identifying it.

1. Check the authored computation and resolved controls. If the prepared values already differ, inspect the client's event ordering, source of variation and shared state before reading any generated instructions.
2. Compare the raw and optimized CK roots, including the next-state list. A missing state update can leave the first output correct. Check the second invocation and the old histories used by all consumers.
3. Check the placement and binding decisions. If a time-varying input was placed at setup or a per-instance argument was made shared, inspect the earliest transfer rule that lost the dependency. Recompute the analysis after the preceding edit.
4. Inspect the Mid declaration and memory offsets. Use the first trace as a model for mapping state, inputs and output addresses. A correct operand type can still address an incorrect field. Check both channel vectors after the short lane ends.
5. Decode the emitted Wasm and inspect the enclosing call. Compare local remapping and knob defaults with the standalone sample. If the standalone result is correct and the linked one differs, focus on the call site, storage lifetime and caller's local order.
6. Compare the complete application after mixing and export. If all private buffers agree, inspect addition order, conversion points and observable tails. Changing a later decision about silence can affect the length of the entire result even when the first differing sample is small.

For each correction, add the smallest test that failed at the responsible level and retain one end-to-end fixture that exercises the original consequence. A check that only inspects a generated string can confirm which lowering was used. It cannot replace executing the result.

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
