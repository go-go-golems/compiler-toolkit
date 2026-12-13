---
Title: Keeping an integer loop index across JavaScript array accesses
Ticket: CTK-JS-046
Status: complete
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/12/CTK-JS-046--keep-integer-indices-through-output-loops/log/01-diary.md
      Note: Decisions and verification
    - Path: repo://ttmp/2026/12/12/CTK-JS-046--keep-integer-indices-through-output-loops/sources/count.json
      Note: Committed native measurement
ExternalSources: []
Summary: How a checked recurrence eliminates repeated element-index conversions without changing overflow behavior.
LastUpdated: 2026-12-12T20:38:00.400082249-05:00
WhatFor: Explain the semantics and measured benefit of TJS loop retyping.
WhenToUse: When investigating numeric representations at control-flow joins.
---

# Keeping an integer loop index across JavaScript array accesses

A JavaScript array index can have an integer value on every iteration while the compiler repeatedly converts it to and from a floating-point representation. In CTK's React server rendering workload, the output loop already checked that each increment produced an integer. The translation then widened that checked value to a double, passed it around the loop, and converted it again before loading the next element.

CTK-JS-046 changed the representation of the loop parameter. The resulting compiler executes **85,678,600 fewer instruction references across 200 renders** than the preceding CTK-JS-045 build. The important evidence is the pair of paths that remain. On the common path the counter and the array access use a signed integer. On the exceptional path the compiler reconstructs the exact JavaScript numeric result.

## 1. What the renderer does

React renders parts of the page into chunks. In the production bundle used here, `flushSubtree` handles completed segments and sends the resulting chunks to a destination. The last call to `push` supplies a return value that the earlier loop discards. Lines 5126–5128 reduce to the following code.

```js
for (; chunkIdx < chunks.length - 1; chunkIdx++)
  destination.push(chunks[chunkIdx])
if (chunkIdx < chunks.length)
  r = destination.push(chunks[chunkIdx])
```

The name `push` does not identify the builtin. The destination used by this benchmark contains a user closure. It tests the chunk against null, appends to the captured string when appropriate and returns true. Earlier work on array push helped other sites. Here, both CTK and V8 already inline the frequently executed callback.

The original CTK-JS-044 native recording counted 2,596,200 trips through this loop body, followed by 200 final callback calls. The function's own code consumed 7.35% of total instruction references. Of 239 instructions on its common path, 64 belonged to index conversion and element access and 20 to the increment and return to the header. A correct implementation still needs to load an element, handle its storage kind, test bounds and preserve JavaScript effects. Those regions define an investigation target, not a prediction of savings.

## 2. Distinguishing a value from its representation

A JavaScript Number can represent nonintegral values, negative zero and integers outside the signed 32-bit range. A machine integer cannot distinguish positive and negative zero. Converting a floating-point value to an integer unconditionally can change a program. For instance, `1 / -0` yields negative infinity, and adding one to 2,147,483,647 yields the positive number 2,147,483,648.

CTK's typed JavaScript representation, TJS, associates each intermediate value with a representation. Three representations occur in this example.

- `float64` holds the double-precision numeric value.
- `int32` holds an exact signed integer in the range −2,147,483,648 through 2,147,483,647.
- `tagged` holds a general JavaScript value suitable for the JS runtime. An integer array index may be supplied directly to a specialized element operation, avoiding a conversion to this more general representation.

An SSA graph gives each value a unique definition. At the entry to a block, each block parameter receives an argument from the control-flow edge by which the block was entered. A loop header can have an entry edge carrying the initial value and a returning edge carrying the next iteration's value. The parameter must have a representation valid for all these arguments.

## 3. The original graph

The original static type analysis in `apps/js/src/numbers.ts` can prove that a signed counter bounded by a signed integer can increment by one. The limit here is `chunks.length - 1`. The TJS graph loads a general length, converts it to a double and subtracts 1.0. A preceding loop can also affect the entry index. An early proof based solely on the syntax of the condition would be insufficient.

The following diagram preserves the essential data dependencies from the captured graph. A checked conversion also carries the state required to resume ordinary JavaScript execution if the result is outside the representation.

```text
entry         zero64 = int32_to_float64(0)
                      │
              forwarded entry value
                      ▼
b250(i64)     more = float64_lt(i64, length64 - 1.0)
              if false, leave the loop
                      │
b262          key = float64_to_tagged(i64)
              chunk = keyed_load(chunks, key)
              ... inlined callback ...
                      │
called        next64 = float64_add(i64, 1.0)
              state = bailout_state(..., next64)
              next32 = checked_float64_to_int32(next64, state)
              jump b250(int32_to_float64(next32))
```

Here the suffix 64 indicates a floating-point value. Notice the check at the end. Every execution that successfully returns along that edge already has a valid integer. It is sufficient to prove the same fact independently for the initial argument. The representation of the upper bound can remain unchanged.

The V8 evidence in CTK-JS-044's `sources/flushSubtree.json` gives a useful comparison. TurboFan compilations 14 and 15 both inlined `push`. Compile 14 enters an already running loop, while 15 is an ordinary entry. The final recorded TurboFan graph at the indexed access has a bounds check and an element load. Feedback for the increment is signed-small, and the graph has `Int32Add`. Layout checks and a closure check remain. The goal in CTK is to preserve facts across its own block boundaries.

## 4. Establishing the induction invariant

An induction variable is a value updated by a recurrence such as `next = current + step`. The new `integerIndices` pass runs inside `retype` after inlining, object virtualization and access simplification. At this point every candidate guard and its resume state are explicit. The pass can inspect the actual inputs left after those transformations.

The implementation starts from a checked conversion of floating-point addition or subtraction. The first operand must be a floating-point block parameter. The step must be an exact signed constant, excluding negative zero. The parameter must also feed a tagged index used by a keyed load or store. The rule then checks all incoming arguments.

```text
find checked conversion of (parameter ± constant)
require a keyed use of the tagged parameter
for each explicit edge to the parameter's block:
    follow single-input forwarding parameters
    require a widening of an int32 source
require the checked conversion itself among those sources

change the parameter and incoming arguments to int32
pass the parameter directly to the keyed operation
provide a double view for other users
replace the checked conversion with checked integer arithmetic
```

There are two separate proofs. For the base case, a widening of an integer is exact. Following a parameter that has exactly one incoming value preserves the proof. For the inductive case, a successful checked update is an exact integer. Every successful trip therefore supplies a valid input to the next trip. An overflow takes the pre-existing exit from speculation.

Two outgoing arms of the same branch can target one block with different arguments. Counting predecessor blocks alone could miss a fractional value on the second arm. The implementation enumerates the edges and their argument positions. A visited set bounds the walk through forwarding parameters. An unproved incoming value prevents the rewrite. An entry block, cold block or implicit resume entry can have values whose origin is outside the ordinary edge list. The analysis excludes these cases and leaves the widened on-stack replacement version alone.

## 5. Preserving the recovery result

Suppose the counter is 2,147,483,647 and the step is one. JavaScript computes 2,147,483,648 exactly. A signed 32-bit addition overflows. Since both operands are signed 32-bit integers, even their largest possible sum or difference is exactly representable in a double. A checked integer operation can therefore decide whether the result fits. If it does not fit, the existing resume path can recompute the double from the operands.

The compiler keeps the original double expression available to the bailout state. The existing `sinkStates` transformation moves a pure expression into the resume block when the normal path no longer uses it. This avoids computing the double sum twice or preserving a wrapped result.

```text
on an ordinary trip                         on overflow
    i32 → keyed_load                          receive original i32
    ... callback ...                          widen it to double
    checked_int32_add(i32, 1) ────────────→    compute exact sum as double
             │                                continue generic execution
             ▼
    pass int32 to the header
```

In the measured TJS graph the addition in `called'` is a checked integer addition. A `float64_add` still appears at the same source offset in `resume22.s4`. Looking only for the presence of a floating-point opcode would miss the change in where it executes. The comparison in the header also remains a double comparison. A conversion for that use is valid even though the loop parameter itself is an integer.

## 6. Validation and measurement

The focused test constructs a small TJS graph in `apps/js/test/induction.test.ts`. It includes the forwarded initial value seen in the actual function, a keyed load, the checked update and a resume block. The graph verifier checks SSA after rewriting. The keyed load is inspected structurally because that TJS operation has no interpreter evaluator. The arithmetic path is executed directly, including an overflow that must retain the original integer in the state. Additional incoming edges carry 0.5 or negative zero. Both examples retain the wide representation.

An existing retyping case also passed with internal toolkit checks enabled. The independent integration test compiled the real renderer and compared native output against Node. The measured operands below come from the site records in the two tickets' `sources/count.json` files.

| Bytecode offset | Before | After |
|---|---|---|
| 257, compare | Two doubles | Two doubles |
| 269, key for array load | Tagged value from a double | Signed integer |
| 280, common increment | Double addition then checked conversion | Checked integer addition |
| 283, returning argument | Double | Signed integer |
| 280, recovery | Original state supplies exact result | Resume block reconstructs the double sum |

The measurement reused CTK-JS-044's bundle and training profile. The profile contains two renders of 50 rows with seed 54321. Evaluation performs 200 renders of 200 rows with seed 12345. Both binaries select the same five optional passes, and the output matches Node 22.23.5 at `51078 891038458`. Callgrind counted the native executable and its host.

| Revision | Instruction references | Incremental reduction |
|---|---:|---:|
| CTK-JS-044 baseline | 8,443,798,867 | — |
| CTK-JS-045, `daf85f2` | 8,217,079,667 | 226,719,200 |
| CTK-JS-046, `3f0f06c` | 8,131,401,067 | 85,678,600 |

The incremental reduction is **1.04%**. Dividing the whole-program difference by 2,596,200 trips gives about 33 instructions per trip. This normalization is useful for assessing the scale of the result. It is not an isolated measurement of the number of instructions removed at each trip. The common output path also retains 2,596,200 calls to `FunctionContext`. That agrees with the scope of the change.

## 7. Reviewing and reproducing the pass

The worktree is `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/js-023-v8-compare`, branch `ctk-js-045/ssr-construction`. The implementation is in commit `3f0f06c`. Commit `6c780cc` adjusts the test's TypeScript view of the dynamically extended IR and records the measurement.

- `apps/js/src/numbers.ts` defines `isInt32Constant` and the original dominating-bound analysis.
- `apps/js/src/whole.ts` invokes `retypeAll` in `speculateWhole`. Its keyed-access lowering already accepts an integer index.
- `apps/js/src/retype.ts` contains `integerIndices`, the local rewrite rules, state tracking and `sinkStates`.
- `apps/js/src/tjs.ts` defines the representation map, checked arithmetic and bailout operations. The native backend and shared Mid require no new opcode.
- `ttmp/2026/12/12/CTK-JS-046--keep-integer-indices-through-output-loops` contains the design, test history and the exact captured operand lists.

With the matching inputs in the CTK-JS-044 workspace, these commands run the focused test with toolkit checks and regenerate the isolated count.

```bash
A=ttmp/2026/12/12/CTK-JS-045--initialize-fresh-packed-array-literals-directly
B=ttmp/2026/12/12/CTK-JS-046--keep-integer-indices-through-output-loops
batch env TK_CHECKS=1 node --conditions=ctk-source --test apps/js/test/induction.test.ts
batch bash "$A/scripts/01-count.sh" 3f0f06c "$B"
```

A possible extension is to analyze loop entries with multiple independently provable incoming values through a join. The current pass accepts only the cases for which it can trace a precise source at each edge. Any broader change should first establish which additional hot loops it would cover and how it would preserve their recovery states.
