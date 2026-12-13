---
Title: Initializing JavaScript array literals without repeated property definitions
Ticket: CTK-JS-045
Status: complete
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/12/CTK-JS-045--initialize-fresh-packed-array-literals-directly/log/01-diary.md
      Note: Decisions and verification
    - Path: repo://ttmp/2026/12/12/CTK-JS-045--initialize-fresh-packed-array-literals-directly/sources/count.json
      Note: Committed native measurement
ExternalSources: []
Summary: A proof of privacy in the bytecode graph removes 226.7 million instructions in the 200-render SSR workload.
LastUpdated: 2026-12-12T20:32:56.039566054-05:00
WhatFor: Explain array storage, construction order, garbage collection and validation.
WhenToUse: When reviewing packed array initialization or JS runtime helper selection.
---

# Initializing JavaScript array literals without repeated property definitions

A three-element JavaScript literal in React's server renderer accounted for 1,354,800 general property definitions in one run. All of those definitions targeted storage the compiler had already sized and initialized. The compiler could prove where each element belonged before the first one was evaluated.

This article follows the change from the ECMAScript behavior visible to a program, through the compiler's intermediate representations, to the instructions executed in the native host. On 200 renders, the change removed **226,719,200 Callgrind instruction references, 2.69% of the program total**. React constructed the same number of key paths. The result identifies a source of repeated work independently of any reduction in garbage collection.

## 1. A path through the renderer

A server renderer traverses component and element trees and builds the HTML for a request. A path through that tree can contain the parent path, a component's name and a key or child index. In the production bundle measured in CTK-JS-044, `retryNode` constructs exactly this path at line 4273.

```js
key = [task.keyPath, name, keyOrIndex]
```

The array will be passed to `renderElement`. That function can install it on the rendering task. Code elsewhere can observe its identity and can read the parent reference from it. There is enough evidence to specialize the construction, but no local proof that the entire object can be discarded.

The first initializer is especially useful for understanding the implementation. The expression `task.keyPath` might read a field. A getter could also allocate, modify state or throw. The runtime should observe the same number of reads, in the same order. An optimization that evaluates the expression twice can produce incorrect behavior even if every index is constant.

Consider a smaller program.

```js
function path(task, name, index) {
  return [task.parent, name, index]
}
let reads = 0
const root = {}
const task = {
  get parent() {
    if (++reads === 2) throw 'stop'
    return {root}
  }
}
const a = path(task, 'row', 2.5)
console.log(a.length, a[0].root === root, a[1], a[2], reads)
try { path(task, 'other', 7) } catch (e) { console.log(e, reads) }
```

The first line of output is `3 true row 2.5 1`. The second is `stop 2`. The second call never returns its array. These observations will give us a correctness test even when collection occurs between allocation and the first store.

## 2. Where the compiler knows the most

The JavaScript frontend accepts a bytecode listing and reconstructs literal information from the source. An intermediate representation (IR) specifies the operations available at a particular stage. CTK first records JavaScript bytecode operations in Ign. Each result is an SSA value, meaning one specific definition whose uses are tracked. The typed JavaScript graph, TJS, selects representations and calls into the JS runtime. Shared Mid and the native backend implement the chosen operations.

At the bytecode level, `CreateArrayLiteral` provides a description of the fixed part of the array. Computed expressions have no value in this description yet. `StaInArrayLiteral` supplies the values. The same bytecode may also be used after a spread. It cannot by itself prove that space exists for a particular index.

The following is the actual Ign sequence with all but the relevant operands removed. The numbers on the left are bytecode offsets within `retryNode`.

```text
112  %38 = array_literal [computed, computed, computed]
118  %39 = smi 0
121  %43 = get_named %a1, "keyPath"
125  define_own_keyed %38, %39, %43
129  %44 = smi 1
135  define_own_keyed %38, %44, %29
139  %47 = smi 2
145  define_own_keyed %38, %47, %36
```

`smi` denotes a small integer constant. Each definition receives the same array, `%38`. These are three distinct operations even though V8 assigned them the same feedback slot. The optimizer uses definition identity. A feedback slot summarizes runtime experience and may describe multiple operations.

CTK-JS-044's joined V8 trace for this program recorded TurboFan optimization 4. The last TurboFan graph retained allocation nodes at 112 and a checked bounds operation followed by an element store at each of 125, 135 and 145. This was evidence that specializing initialization could be valuable independently of eliminating the allocation. Our implementation uses the information already present in Ign.

## 3. The backing store and the three writes

A JavaScript array contains a length and a reference to a separate backing store. A packed array has a value at every index below the length. A holey array can have absent indices. The two cases matter because an absent property permits inherited lookup. An explicit `undefined` is present.

```js
const a = [undefined]
const b = [,]
console.log(0 in a, 0 in b)  // true false
```

CTK can store small integers, doubles or general tagged values. A tagged slot can hold a JavaScript value such as a string, an object reference or a small integer. The existing literal lowering selects packed tagged storage when all entries are computed. A later initializer of a different type therefore needs no storage transition.

For `[task.keyPath, name, keyOrIndex]`, capacity and length both equal three. `JSAllocateArrayLiteral` calls `AllocateJSArray`. That allocator initializes every packed tagged slot below the length to `undefined`. The garbage collector must be able to examine the array before any initializer returns.

```text
                     slot 0        slot 1        slot 2
Allocator            undefined     undefined     undefined
Old literal loop     undefined     undefined     undefined
Old definitions      parent        name          keyOrIndex

Allocator            undefined     undefined     undefined
New literal stores   parent        name          keyOrIndex
```

In the original translation, the compiler's recursive literal helper substituted `undefined` for a computed expression. It sent each placeholder to `JSStoreLiteralElement`. The subsequent bytecodes were independent general own-property definitions. `JSDefineOwnKeyed` decoded a tagged key and dispatched to `DefineDataElement`, where the runtime supported wrapped strings, dictionaries, absent elements, capacity changes and other possibilities. None of those decisions depended on new information in this prefix.

## 4. Proving a private initialization prefix

The new `packedInitializers` helper examines each basic block in the input graph. A basic block is a straight sequence of operations with one control-flow exit. A restricted local proof avoids having to reconcile partially constructed objects arriving from different predecessors.

The input domain consists of nonempty all-computed array literals whose ordered definitions appear in one block. Constant index definitions and named reads on other values can intervene. The proof finishes as soon as it has covered every index.

```text
for each all-computed literal A of length n:
    writes = []
    examine following operations in order within this block
        allow a small-integer constant
        allow a named load whose receiver is distinct from A
        otherwise require an own definition on exactly A
        require key == constant(length(writes))
        require value != A and no function-name effect
        remember the definition
        stop when length(writes) == n
    if complete:
        mark A as initialized by its definitions
        associate each definition with its integer index
```

This proof depends on the absence of an escape, an operation that makes the fresh value observable to another part of the program. There is no earlier opportunity to publish this newly allocated object. No operation accepted between allocation and completion receives the object except as the destination of a checked definition. A getter can run arbitrary code without acquiring the array from this prefix.

The two recorded facts are consumed by the existing lowering. The allocation still goes through the ordinary element-kind choice. The literal helper returns the allocated array immediately for a recognized prefix. At the original definition point, TJS calls `JSStoreLiteralElement` with the array, a machine integer index and the tagged value. Later appends remain independent operations.

A stricter rule allowing only consecutive definitions matched none of the candidate arrays in the nine archived function histories. Allowing the unrelated named read admitted the one hot literal. The rule needs no information about React's names or the number three.

## 5. Collection, exceptions and generic execution

A moving collector can relocate a reachable object. Between allocation and the store at 125, the getter may trigger a collection. Saving a raw pointer into the backing array before the getter would leave an address that could refer to evacuated memory. The existing runtime helper takes the tagged object and obtains its current backing store when called. CTK's normal root handling updates the live object across collection.

Similarly, speculative code can resume in a general version of the function. Recording a plan against original Ign definitions lets either translation recover the same integer index. The getter stays at the same point with its own control and exception handling. The transformation introduces no new speculative branch and requires no new bailout state.

The implementation deliberately leaves mixed and holey literals on the existing path. A compiler could handle some of these by tracking exactly which slots contain real constants. The additional analysis is unnecessary for the measured literal. A generic keyed assignment such as `a[i] = x` has different semantics, including possible inherited setters. The proof of an own literal definition cannot authorize that assignment.

## 6. Validating the effect on generated code

The focused test in `apps/js/test/literal-init.test.ts` compiles a function whose first initializer reads a getter. It checks the specialized helper count, exercises a sparse counterexample, compares the native program's output with Node and requests heap verification with collection at every allocation. The original compiler at `24da35e` failed the helper-count assertion. The new lowering passed. A purely behavioral test would also have passed the original, slower implementation.

The integration measurement uses the captured V8 bytecode, bundle and profile from CTK-JS-044. The profile was trained on two renders of 50 rows. The evaluated program renders 200 rows 200 times. The selected compiler passes are iteration, dispatch, output, scan and strings. Node 22.23.5 and the native result both print `51078 891038458`, the final HTML length and hash. Callgrind counts instruction references (Ir) during execution of the host and generated code.

| Observation | Before | After |
|---|---:|---:|
| Path allocations | 451,600 | 451,600 |
| Placeholder helper calls at 112 | 1,354,800 | 0 |
| General definitions at 125, 135, 145 | 1,354,800 | 0 |
| Literal stores at 125, 135, 145 | 0 | 1,354,800 |
| Helper work for placeholders and final values | 253,347,600 Ir | 33,870,000 Ir |
| Whole-program work | 8,443,798,867 Ir | 8,217,079,667 Ir |

Each replacement helper cost 25 instructions on average. The old general helper cost 162 including descendants. Both implementations have one group of 25-instruction stores per slot, with different values. Removing the remaining 162 per slot predicts 219,477,600 fewer instructions inside helpers. The measured whole-program reduction is 7,241,600 greater. Changes to caller instructions and other generated code are included in that remainder. The evidence does not assign it to a particular optimization.

The result establishes a reduction in executed instructions. It does not establish a 2.69% time improvement. The allocation count in this region is unchanged, and the experiment makes no claim about peak heap size.

## 7. Source and reproduction notes

The implementation is compiler-toolkit commit `daf85f2` on `ctk-js-045/ssr-construction`. In the local checkout at `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/js-023-v8-compare` the following files connect the source-level proof to execution.

- `apps/js/src/source.ts` and `translate.ts` describe computed entries and translate literal definitions.
- `apps/js/src/whole.ts` contains `packedInitializers`, `wholeFunction` and its recursive `literal` helper.
- `apps/js/runtime/elements.rtq` contains `AllocateJSArray` and `DefineDataElement`. `apps/js/runtime/js.rtq` provides the two store APIs. `gc.rtq` describes the moving heap.
- `ttmp/2026/12/12/CTK-JS-044--profile-the-remaining-react-ssr-gap-against-node/sources` contains the baseline graph, `retryNode.json`, and the original cost model, `literal-replay.json`.
- `ttmp/2026/12/12/CTK-JS-045--initialize-fresh-packed-array-literals-directly/sources/count.json` records the new executable's instruction total, operation list and executed calls.

From the worktree root, with the checked input files described by CTK-JS-044 available, the following commands reproduce the focused test and count. The measurement script takes a committed snapshot of the frontend to isolate it from any subsequent optimization.

```bash
A=ttmp/2026/12/12/CTK-JS-045--initialize-fresh-packed-array-literals-directly
batch bash "$A/scripts/03-focused.sh" daf85f2 apps/js/test/literal-init.test.ts
batch bash "$A/scripts/01-count.sh" daf85f2 "$A"
```

The reusable principle is to make the decision at the stage where the initializer, its constant key and the fresh receiver are still direct operands. After lowering, rediscovering that information would require reasoning about general-purpose runtime calls.
