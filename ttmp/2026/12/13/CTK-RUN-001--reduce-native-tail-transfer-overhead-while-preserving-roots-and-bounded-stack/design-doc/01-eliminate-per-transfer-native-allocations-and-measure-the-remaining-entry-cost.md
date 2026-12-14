---
Title: Eliminate per-transfer native allocations and measure the remaining entry cost
Ticket: CTK-RUN-001
Status: active
Topics:
    - backend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T22:17:26.944221111-05:00
WhatFor: ""
WhenToUse: ""
---

# Eliminate per-transfer native allocations and measure the remaining entry cost

## Question and evidence

For validated Mid programs using the current x64 and AArch64 native calling convention, can we reduce the cost of direct and indirect proper tail transfers? Preserve ordinary nested calls, typed table selection, imported targets, multiple and vector results, exception roots, traps and restoration across host re-entry. The shared clients include Scheme, sequential Elixir and the Wasm frontend. The initial performance evidence is limited to four Scheme inputs on x64.

| Program | Original µs | Specialized µs | Change | Ordinary-call control µs | Direct tails | Indirect tails |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| fib | 12.24 | 11.64 | −5.0% | 11.49 | 0 | 0 |
| prime-stream | 21.16 | 35.69 | +68.7% | 16.89 | 181 | 119 |
| metacircular | 21.59 | 43.77 | +102.8% | 14.99 | 471 | 80 |
| compile-factorial | 189.46 | 487.06 | +157.1% | 126.59 | 2,627 | 3,452 |

The first measurements ran separately on uu as r5578 and r5651. The host was busier during the second measurement. To reduce that source of uncertainty, r5694 compiled three variants in one job and rotated their order across the three rounds. Each variant received the same batch size for a given program. The ordinary-call control kept self loops and changed the remaining tail transfers into ordinary calls. It produced the same answers on these four finite inputs. It can overflow the stack on deeper inputs and is excluded from the application.

The last two columns come from a separate, untimed run with Mid's `profileMid` block counters. The instrumented program reserved its observed memory high-water mark before placing the counters. This prevented the Scheme allocator from overwriting the observations. Each count is the sum of visits to blocks containing the corresponding instruction, weighted by the number of those instructions in the block.

The native path in `packages/run/src/native/runtime.c` packages each transfer into a request with slots for arguments and results. `prepare_tail` calls `calloc`. The driver in `ctkw_tail_invoke` executes the next entry after the current function returns. It discards finished requests and copies the final result. The backend also emits a wrapper for functions that can make a tail request. These costs are outside the Scheme arena. They explain how reducing the number of Scheme allocations can coincide with more native work.

For `compile-factorial`, the difference between the specialized and ordinary-call variants is about 360 microseconds per program, or roughly 59 nanoseconds per measured transfer. This includes wrapper entry, argument marshalling, request allocation, dispatch and return. The comparison cannot attribute the difference to any one of those operations. The largest individual sample was also slower than the median in two of the three variants. The measurements identify a performance issue on this host and workload. They are insufficient to predict a general speedup from any proposed repair.

The [raw batches](../../CTK-SCHEME-006--specialize-known-scheme-calls-and-eliminate-redundant-closures/sources/scm-paired.jsonl) and [dynamic counts](../../CTK-SCHEME-006--specialize-known-scheme-calls-and-eliminate-redundant-closures/sources/transfers.jsonl) are independently reproducible. Each result in the timed batches matched its original Guile value. The largest workload executes more than six thousand transfers in one invocation. The Fibonacci control makes none. Keep both when measuring changes.

## Existing interface

`packages/backend/src/common/entries.ts` records the functions that may request tail calls. In `packages/backend/src/x64/module.ts`, `tailEntry` saves register and stack operands into a slot vector and enters `ctkw_tail_invoke`. The function body may call `ctkw_tail_direct` or `ctkw_tail_indirect`, populate the returned slots and return through its regular epilogue. See the selection rules in `packages/backend/src/x64/select.ts` and `packages/backend/src/a64/select.ts`.

```text
ordinary caller
  → driver saves the outer active request
    → current function runs, possibly making ordinary nested calls
    → function prepares a pending request and fills its slots
    → function returns to the driver
    → driver retires the current request and activates the pending one
    → target consumes its arguments and may request another transfer
  → driver copies final results and restores the outer active request
```

An active request can still hold observable references while the pending request is being populated. A nested ordinary call can enter a second driver before the first activation returns. `packages/run/src/native/runtime.c` walks live tail slots for exception collection and restores outer state in `ctkw_call` after a trap. Therefore a single shared scratch vector cannot replace request storage.

## Experiment and implementation

First add counters to a measurement build of the existing driver. Record allocations, maximum simultaneously live requests, requested words and slot capacity per nesting depth. Compare the resulting direct and indirect counts to the Mid profile. Measure without counters for elapsed time. Static call sites alone cannot predict storage demand.

The simplest change that preserves the current backend ABI is to reuse retired requests inside the outermost host call. Scope reusable storage to that call and its nested drivers. Keep ownership independent of the native C frames that may be left by a nonlocal trap. Maintain an explicit capacity in addition to the live slot count. Take a retired buffer of sufficient size or allocate a replacement sized from `slot_count`. A request must remain exclusively owned from preparation through activation. Return it to the reusable set only after copying any needed results and unlinking it from the live root chain. Limit retained storage by simultaneous demand, replacing insufficient spare buffers as the required signature grows. Do not accumulate one buffer for each observed signature.

An initial implementation can use one spare per driver depth because at most one pending successor is prepared for the current function. Keep the current request distinct until retirement. Measure repeated ordinary entries as well as long chains. A spare scoped only to a single driver activation may miss almost all reuse when a workload consists of many short chains. Clean up all owned storage on normal and trapped exits and preserve any outer call's state. Trace live slots only. A larger buffer must never cause stale words beyond `nslots` to remain roots. Preserve the zero initialization relied upon for unused slot portions until an independent proof permits its removal.

The alternative of emitting an ordinary call for every transfer failed the language requirement even though the finite control ran quickly. Direct machine jumps could also avoid much of the wrapper cost. They require proof that the caller's frame, outgoing stack arguments, saved registers, result convention and instance state are compatible. Evaluate that change separately if request reuse still leaves substantial overhead. There is no need for a second Scheme calling convention.

## Validation

Start with `packages/run/test/tail.test.ts` and `apps/scheme/test/engines.test.ts`. Add alternating small and large signatures to observe stale data, ordinary calls inside a tail chain, both direct and indirect transfers, vector results, a trap followed by another invocation, and collection while a reference survives in a live slot. Verify imported targets and a returning outer caller. Retain the existing deep recursion and native Elixir tests. Compare semantic results on both native architectures. Run the gate planner for the shared runtime change and retain all reached application and real-world suites. Repeat the CTK-SCHEME-006 benchmark through `tools/bench/uu.sh`. Report the number of native allocations separately from the Scheme arena cursor and the timing distribution.

## Later

- Native jump selection needs an ABI-specific proof and measured residual cost.
- Changing the Scheme heap or adding a collector addresses another allocation domain.
- Other binary targets require their own measurements before changing their calling conventions.

## Implementation decision after measuring the pool

The current input domain is validated Mid for CTK's native x64 and AArch64 calling conventions, including the current Scheme heap. The [first paired experiment](../sources/tail-pool.jsonl) on uu reduced the Chapter 5 workload's allocator calls from 6,079 to 18. Time per invocation fell from 562.47 to 483.37 microseconds. The ordinary-call control took 204.78 microseconds on the same workload. This result justified the extra work on the calling convention.

### Deciding whether an entire tail chain can jump

A locally known target alone is insufficient for a direct jump. An ordinary entry can drive subsequent runtime requests. Jumping into a wrapper that starts another driver on every circuit of a cycle could grow the stack. The planner therefore makes one decision for the complete module. Streaming lacks all bodies when it emits its first function, so it uses the reusable request driver.

For the jump path each tail must end its block with the Mid placeholder return, transfer to a local definition or a checked local table target, and have at most one result. Multiple results use a hidden output pointer that this path does not forward. Indirect transfers and the private stack-area expansion require closed tables. Reject the optimization for table imports or exports, explicit table operations or function references in code, exported references through global initializers and element initializers other than null or a local function. Retain index bounds, null and canonical type checks in the ordinary call and jump paths.

For each tail signature count the stack bytes after target-specific general and SIMD argument registers are exhausted. A spilled vector needs two words. Let A be the maximum across these target signatures. A chain can write at most A bytes in its original caller's outgoing argument area. Each ordinary direct call to a tail source whose natural stack size is smaller than A reserves at least A in its frame. Each ordinary indirect call also reserves this area. If a narrow entry can be reached from a public export or start function, the whole module keeps the driver. The compiler cannot enlarge a caller outside the current module. Register-only transfers use A = 0.

On entry arguments are captured into SSA values before a replacement writes stack arguments. Store stack operands above the current frame in the caller's area. Precolor the other operands using the existing ABI. Release the current frame and restore the callee-saved registers, preserving both the return address and module memory base. Then branch directly or through the checked table target. The outgoing caller and original continuation remain in place across an arbitrary number of transfers.

The simpler ABI condition of requiring every individual edge to fit its immediate predecessor's natural incoming area would reject private narrow-to-wide transfers. The whole-module maximum supports those common Scheme transitions. Reserving more words for unrelated chains in the same module is a potential cost. A per-component analysis is a later refinement if that cost appears in measurements.

### Evidence

The [four-way paired run](../sources/tail-jump.jsonl) rebuilt all variants from the GC-enabled Scheme compiler. All transfer-heavy workloads eliminated request allocation and ran faster than the finite ordinary-call control. The no-transfer case had overlapping ranges. The [planner tests](https://github.com/go-go-golems/compiler-toolkit/blob/main/packages/backend/test/tail-plan.test.ts) exercise the public-entry and exported-table exclusions separately on both register layouts. The [driver tests](https://github.com/go-go-golems/compiler-toolkit/blob/main/packages/run/test/tail.test.ts) check semantic results, including stack arguments, imported vectors, nested calls, reentry and traps.
