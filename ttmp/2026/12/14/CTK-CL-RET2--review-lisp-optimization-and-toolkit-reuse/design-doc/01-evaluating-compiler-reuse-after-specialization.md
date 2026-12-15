---
Title: Evaluating compiler reuse after specialization
Ticket: CTK-CL-RET2
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/machine.ts
      Note: Pool and activation lifetimes
    - Path: repo://apps/common-lisp/test/source.test.ts
      Note: Duplicated i64 protocol
    - Path: repo://packages/mid/src/opt/pipeline.ts
      Note: Pass observations
    - Path: repo://packages/run/src/native/instance.ts
      Note: Existing scalar transport
ExternalSources: []
Summary: Evaluating compiler reuse after specialization
LastUpdated: 2026-12-14T23:20:28.924947969-05:00
WhatFor: Evaluating compiler reuse after specialization
WhenToUse: Read before planning or changing this subsystem.
---

# Evaluating compiler reuse after specialization

## Why review specialization now

The first plan put this review after the full native language compiler. Two concrete facts changed the order. The live VM now has independently tested semantic inputs and an executable fallback. The existing closed Lisp tests in `apps/common-lisp/test/source.test.ts` reach past the public native runner and speak directly to its host process to preserve i64 results. A second caller, a guarded numeric lowering from live Core, needs the same exact transport. We can measure the interface today. This review is a first specialization experiment. The general native compiler, heap interfaces and full calling convention still belong to 016.

A kernel here is one compiled pure arithmetic function. A guard is a runtime test of a fact the compiler used when emitting the function. The question is whether a client can use a second backend for part of a language, with its own eligibility analysis, and still reuse toolkit stage inspection, pass configuration, verification and execution. The practical test is one definition installed in an interactive session, called from other Lisp functions, retained under another name, redefined and eventually released.

```lisp
(defun polynomial (x y)
  (let ((square (* x x))) (+ square (* 2 y))))
(defparameter *old* #'polynomial)
(polynomial 3 5)              ; 19
(polynomial 1/2 1)            ; 9/4, ordinary VM
(defun polynomial (x y) (- x y))
(values (polynomial 3 5) (funcall *old* 3 5)) ; -2 and 19
```

There are two distinct reasons for a call to execute as bytecode. Its function might contain an unsupported operation. An otherwise eligible definition might have received a value outside the compiled numeric domain. In both cases the general machine already knows the correct argument, result and cleanup semantics. Running the general path must not execute the arguments a second time.

## Domain and observable facts

The execution domain is the existing CTK-CL-011 session with a trusted synchronous backend supplied by the host. The specialized domain is a single top-level ordinary DEFUN with required lexical parameters and a pure single-result integer expression. Include integer literals that fit the represented domain, reads of parameters or immutable LET and LET* variables, and arithmetic from the original standard functions for addition, subtraction and multiplication. Strip the implicit named block only when it has no transfers. Include nullary sum and product and unary subtraction where implemented. Other definitions continue as verified bytecode. Ordinary dispatch also covers bignums, ratios, wrong arities, captured state and observable side effects outside the numeric subset.

The shared runner work covers the scalar types used by existing clients and exact signed i64 words. A Lisp runtime word is a signed bigint. The low bit is zero for a fixnum and shifting it right by one recovers the integer. Other bit patterns can denote references, symbols or characters. Arithmetic kernels receive untagged integers. Conversion at entry and result publication stays in the Lisp adapter. The machine runner should know only its declared scalar types. Native qualification uses the repository's Linux x64 and Arm64 hosts. Use the existing WebAssembly backend as a second consumer of the same Mid program.

## Follow one invocation across the boundary

```text
                         graph for one top-level form
reader → resolution → verified Core ───► bytecode ────────┐
                         │                                 │
                         └──► numeric eligibility          │
                                   │                       │
                           bounds + dependencies           │
                                   │                       │
                            Mid → selected plan             │
                                   │                       │
                              target linker                │
                                   │                       │
                       code pool with optional executable ◄┘
                                   │
call with evaluated words ──► check assumptions
                                   ├── yes → scalar call → one result
                                   └── no  → enter ordinary VM frame
```

Read the following files in sequence. The application is under `apps/common-lisp`.

- `src/world/resolve.ts` assigns lexical identities, separates function names from variable uses and inserts an implicit block around named functions.
- `src/world/analyze.ts` checks visibility and records captures and mutation. `src/world/bytecode.ts` supplies `bytecodeCompiler(world, occurrence)` and a verified instruction stream. Extend that graph for an alternate consumer. Parsing the same text again could choose a different package or run a reader macro twice.
- `src/world/session.ts` owns top-level evaluation. `src/world/machine.ts` already indexes compiled metadata by a literal-vector handle. The machine knows which closures denote original primitives. It also owns the places where an executable can be attached, invoked and retired.
- `packages/mid/src/program.ts` provides `mid.program()`, `declare`, `define`, `exportFunction` and `finish`. `packages/mid/src/opt/pipeline.ts` provides `mid.baseline` and `mid.standard` with derived plans and observers. `verifyMid` checks the resulting IR.
- `packages/run/src/native/instance.ts` builds and manages persistent native module instances. `packages/run/test/tail.test.ts` demonstrates the runner lifecycle. `apps/elixir/src/native.ts` uses i32 results and `apps/js/src/tier.ts` uses numeric scalar signatures. Keep the existing number domains precise in the types.
- `apps/common-lisp/test/source.test.ts` is the first client to migrate. Its closed ABI uses tagged inputs and multiple i64 outputs. It must continue to decode those words through the original module decoder.

## Derive the input guard from the program

The language uses arbitrary precision integers. A native i64 multiply can wrap. Testing only the result tag would accept a wrapped result whose bit pattern still represents an integer. The simple safe alternative is to execute the full expression with arbitrary precision first, but that would repeat the computation on every call. Instead compute bounds once when lowering.

Associate each parameter with the interval [−B, B]. A literal has a singleton interval. Sum adds endpoints. Subtracting an interval [c,d] from [a,b] yields [a−d,b−c]. The product extrema occur among the four endpoint products. LET maps each binding to its derived interval. Use bigint arithmetic for these calculations and require every intermediate result to remain in the signed 63-bit fixnum domain, including partial products of a variadic expression. Restrict the returned result to the fixnum domain [−2⁶², 2⁶²−1]. A uniform bound is conservative when different arguments have different ranges. It gives the runtime one simple guard per argument. A later comparison can determine whether independent bounds justify more code.

```text
bound(expression):
    search B between zero and the positive fixnum maximum
    at each step evaluate interval rules for every intermediate
    if all fit, search the larger half
    if any overflow, search the smaller half
    keep the largest proved B or decline the kernel

try_call(code, actual):
    require matching code identity and arity
    require every referenced standard function to have its original definition
    require every argument to be a fixnum inside its proved range
    if a requirement fails return absence to the VM
    invoke the selected target once with untagged integers
    return the re-encoded result as a single word in a packet
```

Increasing B widens every input interval. The interval operators are monotone under interval inclusion, so failure at one B rules out larger B for this analysis. For `(* x x)` the estimated range includes negative results although the expression is nonnegative. This imprecision can cause extra bytecode calls. It cannot admit a larger product than the bound allows. Test the last admissible magnitude, the next integer, both signs and a cancellation such as `(- x x)`. The latter measures the price of forgetting correlations.

Represent the arithmetic expression with binding identities or references to previously computed nodes. Avoid textual substitution of repeated LET uses, which can grow exponentially. Include a definition with common subexpressions. Examine whether the standard Mid optimizer discovers redundancy and whether the unoptimized representation already shared a node.

## Linking and ownership

Use the existing graph and callable boundary. The following TypeScript sketch specifies the intended separation of policy and mechanism. Check the finished public names in the application README.

```ts
const plan = mid.standard.derive('measure').observe(event => observations.push(event))
const session = new Session().use(numeric(link).plan(plan))
try {
  session.evaluate('(defun square (n) (* n n))')
  const packet = session.evaluate('(square 7)')
  const counters = session.describe()
} finally {
  session.close()
}
```

Use `Backend.compile(graph, world, original)` to select an executable for each unit. The predicate `original(symbol)` asks whether a standard function still denotes the original host closure. The executable accepts a lambda ID and already evaluated words in `invoke(id, args)`. It can return an array of Lisp words or decline with undefined. The numeric linker receives a Mid program and the number of parameters. It accepts untagged bigint arguments and returns a bigint scalar.

A backend selects a declared graph stage and returns an optional executable. The numeric backend supplies the eligibility test, dependency check, scalar conversions and choice of Mid plan. The caller's linker consumes a verified Mid program and returns an invocation callback and an optional close operation. Keep Node process management out of the browser-facing application entry. A callback that links WebAssembly and one that uses `nativeInstance` should differ only at this boundary. A failed guard returns absence before any specialized effect. A real target error must not silently re-execute the call in the VM.

The outer definition's identity is tied to its compiled pool. Replacing a global function changes the word observed by future named calls. A saved closure still reaches its original pool and may keep using that executable. Separately, replacing an arithmetic primitive invalidates the arithmetic assumption in every affected pool. Check actual primitive identity, including replacement before compilation. No global flush should be needed after an unrelated variable assignment. Model a host callback as trusted and synchronous. Keep arguments rooted by the caller until the result is published.

A persistent native instance holds OS resources. Release it when its program becomes unreachable and the metadata table is swept. Provide a deterministic session close for clients that finish before collection, also releasing its result root registration. Test explicit close after redefinition with and without a surviving closure. A host Map alone cannot tell whether Lisp still reaches a compiled unit. Reuse `heap.alive` after a collection.

## The shared scalar interface

The host protocol already passes hexadecimal words. The existing wrapper decodes all non-f64 results through a signed 32-bit number. That erases high bits for Lisp. Extend the one existing `NativeInstance.invoke` conversion path. Encode i64 arguments as unsigned 64-bit patterns at the transport boundary, decode results as signed bigint and preserve the i32 and f64 representations used by existing clients. A dedicated Lisp process protocol would duplicate module loading, trap handling, conversion and disposal. A method specific to returning large integers would force callers to split mixed result packets.

Check a mixed return sequence and signed boundary values with bits beyond 53. Derive type information from the signature so a known scalar result type is usable by callers. A broad signature that admits both numbers and bigints needs corresponding narrowing at the consumer. Inspect declared parameter and result counts before trusting host output. Keep a single implementation of process lifetime management. Test the old closed compiler and the new kernel through the same interface.

## Experiments and decisions

1. Establish a bytecode reference for each workload. Record outputs after redefinition and after changing the referenced standard function through its cell. Exercise an unsupported body with a visible side effect to check single execution.
2. Observe the same lowered program with `mid.baseline` and a derived `mid.standard`. Record changed pass names and static operation counts. Repeat on simple and redundant bodies. A no-op result is a valid measurement. Do not recommend skipping a pass without evidence of its cost and a validation workload.
3. Run x64 and Arm64 native cases and the WebAssembly version against bytecode. Cover exact i64 round trips with mixed signatures and the previous closed examples. Verify the fallback with out-of-range or noninteger inputs including bignums, nonintegral ratios and one integer outside a proved range. Record eligible and declined calls separately from module builds.
4. Record metadata retention after forced collection and explicit session disposal. Close linked modules in a finally block in every experiment. Exercise projection to one value and consumption of a packet from an ordinary caller.
5. Request focused Gate tests and cross-host checkpoints. Include `test/packages/run`, application tests, the toolkit checks and dependent type checks. Keep all timing claims separate from correctness. Update the roadmap with one decision per mechanism and publish a project report.

## Later

- Revisit the design after CL-016 implements arbitrary native calls, allocation, safepoints and exits across machine frames.
- Derive argument-specific profiles only after representative workloads expose avoidable guard failures.
- Portable compilation units, dynamic linking and cross-process persistence remain under CL-017.

## Additional differential protocol after integration

The hand-written examples establish the control contract. A more difficult question is whether every signed combination of two arithmetic levels still agrees across compilation plans. Use the following finite grammar. The three operators are the complete set of binary arithmetic operators supported by the pilot. Both nesting positions matter because subtraction is order-sensitive. Repeated and explicitly shared products isolate the effect of common subexpression elimination. Cancellation measures the loss of precision from treating input occurrences independently. A mixed-sign affine product requires all four endpoint combinations.

```text
op    := + | - | *
body  := (op (op x y) x) | (op x (op x y))
extra := (+ (* x y) (* x y)) | (let ((u (* x y))) (+ u u))
       | (- x x) | (* (+ x 7) (- y 11) -2)
```

For each function form a set of coordinate values containing zero, both unit signs, both signs of the proved bound and of the next larger magnitude, the fixnum endpoints and their immediate neighbors outside the fixnum domain, and one half. The first three values exercise identity, sign, and annihilation. The remaining values cross the exact transitions in selection, representation and arithmetic. Use the full Cartesian product, deduplicating equal coordinates. Record whether each call was routed as predicted. Run SBCL once with the generated forms, and compare the bytecode result, both Mid plans on WebAssembly and both plans on the native host with the independent printed rational result. Keep collected data per definition. Include module byte size and changed pass slots for the WebAssembly path. Treat the sample as a boundary experiment, not a prediction of call frequencies in user code.


### Plan choice and fresh inputs

The first [grid](../sources/grid.txt) showed changes to three definitions. Two had nested cleanup changes, one changed in initial value numbering. Test whether the two leaf passes alone explain the result. Compare this candidate with the standard sequence, the empty baseline and a version adding the final simplification. For validation include expressions outside the selection set. Subtracting duplicate products can expose an identity only after value numbering. An expression multiplied by zero tests dead code removal. A sum of incremented and decremented products tests whether reversing the product operands matters. Run the same coordinate rule. Compare executions of pass occurrences and output sizes separately from semantic equivalence. Do not install the resulting plan globally.

## Implemented API and worked experiment

Commits `9079ac1`, `2afd7bc`, `04a0d9f` and `7d00043` implement the kernel, scalar host, migrated closed tests and session interface. A caller can supply a plan by editing the live step handles in a derived plan. The default remains `mid.standard`. This is the experimental three-pass configuration.

```ts
const keep = new Set(['cleanup/simplify', 'function/initial-gvn', 'function/final-simplify']);
const plan = mid.standard.derive('straight-line');
for (const step of plan.steps()) if (!keep.has(step.id)) step.disable();
const s = new Session().use(numeric(link).plan(plan));
```

Each lowerer receives fresh IR. The second target uses the same application boundary with a different linker. For WebAssembly, instantiate `wasmBinary(program)` with `instantiateWeb` and invoke the exported function with untagged bigint arguments. For the native target, construct `nativeInstance(program)`, with an i64 parameter type for each input and one i64 result. Use the first element of the returned packet. Forward closing to `instance.close()`. The complete native example is in the [application README](../../../../../../apps/common-lisp/README.md). The same entry point is now used by the closed compiler's test, where `funcTypes` supplies the mixed-width information from the module rather than from the arithmetic convention.

The [selection experiment](../sources/grid.txt) evaluated 22 definitions on 144 ordered coordinate pairs each. The [expanded experiment](../sources/ablation.txt) covers those definitions and three held-out forms, 3,600 inputs per configuration. SBCL supplied the integer or rational result. The VM and four configurations on each of WebAssembly and x64 native agreed with every result. All eight linked configurations executed 625 specialized calls and declined 2,975. The sample contains five admissible coordinates and seven deliberately inadmissible coordinates per argument. The guard comparison uses the reported bound to predict dispatch. The separate boundary tests in `test/kernel.test.ts` verify particular bounds independently.

| Plan | Executed slots on 22 | Wasm bytes on 22 | Executed slots on 3 | Wasm bytes on 3 |
|---|---:|---:|---:|---:|
| Baseline | 0 | 1,306 | 0 | 192 |
| Standard | 220 | 1,302 | 30 | 173 |
| Simplify and initial GVN | 44 | 1,302 | 6 | 181 |
| Add final simplify | 66 | 1,302 | 9 | 173 |

A slot is one scheduled occurrence of a pass. Count only observer records with status `executed`. A changed outer inline occurrence may reflect simplified inner code. These counts include the parent and its visited children. The byte counts sum complete modules, one per definition. Neither count is a timing result. The new plans reuse the current schedule and still visit its disabled entries.

The selection set could not distinguish the two shortened plans. On the held-out expression `(- (* x y) (* x y))` initial global value numbering makes both operands refer to one value. The final simplifier recognizes the resulting self-subtraction. The two-pass module took 61 bytes versus 53 with that last pass. There are no loops, internal calls or heap references in this family. Keep the general standard schedule as the default. Test candidate schedules on unseen code and the intended engines, then use Gate timing before making a production choice.

### Reproduction

From the repository root with the workspace installed, SBCL and the native toolchain available, link this ticket's Gate scripts and submit the experiment locally. `81-minima.ts` records the count floors used for the cross-host checkpoint. Unlink only this ticket's scripts afterward.

```sh
npm run -s gate -- link ttmp/2026/12/14/CTK-CL-RET2--review-lisp-optimization-and-toolkit-reuse/gate
npm run -s gate -- test --here --base 6c90fb0 --no-supersede --suites cl/grid,cl/repl
npm run -s gate -- unlink 80-repl.local.ts
npm run -s gate -- unlink 81-minima.local.ts
npm run -s gate -- unlink 82-grid.local.ts
python3 ttmp/2026/12/14/CTK-CL-RET2--review-lisp-optimization-and-toolkit-reuse/scripts/03-summary.py
```

The final command summarizes the archived rows. For a fresh comparison, retain the `ROW`, `SUMMARY` and `SBCL rows` lines from the new cl/grid job in a separate file. Compare them with [the summary](../sources/ablation-summary.txt). The first 22 bodies are marked `training: true` in the final driver. Observe semantic equivalence and report size differences. Do not gate on identical emitted bytes.
