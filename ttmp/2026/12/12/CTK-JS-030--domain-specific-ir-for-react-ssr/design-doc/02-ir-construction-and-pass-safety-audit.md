---
Title: IR construction and pass safety audit
Ticket: CTK-JS-030
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://packages/mid/src/serial.ts
      Note: Standard module reader
    - Path: repo://packages/toolkit/src/ir.ts
      Note: Mutable operation definitions
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T13:28:46.911724054-05:00
WhatFor: ""
WhenToUse: ""
---

# IR construction and pass safety audit

## What the construction probe established

The question was whether a compiler instance could extend its local instruction set while another compiler continued to see ordinary Mid. Run `node --conditions=ctk-source "$T/scripts/02-probe.mjs"`. Its output is in `sources/probe.txt`. The result of `a.op(...)` was identical to `a`. Another definition had no user operations. Mid had 240 operation names and no `ssr.test`. Extending an absent operation yielded `probe has no op 'unknown' (ops: ssr.test)`.

In `packages/toolkit/src/ir.ts:225–276` each definition gets a builder prototype. Defining an operation adds an entry to a map and a method on that prototype. The return type uses `WithOp` to describe a builder with a new method. The object returned at runtime is the existing definition. A separate TypeScript binding therefore cannot isolate a modified shared Mid. Cloning a module duplicates functions and values of the same language. It does not fork the language.

There are three relevant forms of reuse.

1. `.use(fragment)` installs a coherent group of operations or members. Mid installs block edges, types, numeric operations, memory, tables, SIMD and pointers at `packages/mid/src/ir.ts:554–556`. More definitions follow in the same expression. Reusing just the fragments would omit the rest.
2. `.extend(name, fields)` attaches facts or formatting to existing operations. TJS applies it to `arg` at `apps/js/src/tjs.ts:465`. It cannot introduce an independently typed enumeration instruction.
3. `tk.attr` holds supplementary information. `ARG_TYPE` and `COLD` in `packages/mid/src/ir.ts:65–75` illustrate different lifetimes. A hint is appropriate when losing it merely prevents an optimization. A required semantic distinction belongs in the operation or a checked call target.

For 032, moving the existing definition expression into a construction function is the smallest way to obtain a second complete typed instruction set. Keep the ordinary exported instance. Check that the new builder retains its extra method without casting the entire compiler to an untyped builder. The control experiment in 034 uses no new definition.

## Pass safety depends on the question a pass asks

Suppose a pass encounters this sequence. The new operation allocates, reads prototype metadata and can invoke the generic runtime.

```text
a = load(address)
k = enumerate(receiver)
b = load(address)
```

Global value numbering (GVN) replaces a computation by an available equivalent result. `packages/mid/src/opt/gvn.ts:104–114` starts new memory and global generations for a call effect. A novel effect string would miss those tests. Loop-invariant code motion (LICM) asks which operations can move outside a loop. `opt/licm.ts:77–86` includes calls among potential writes. A specific effect classification matters even when the value is unused.

| Consumer | Information used | Safe boundary for this experiment |
|---|---|---|
| SSA verifier | Definitions, use order, edges, dominance | Check graphs during the transformation |
| Mid verifier | Tables of signatures, explicit cases for call, branch and return | Supply the extension check, verify normal Mid after lowering |
| GVN and LICM | Purity, effect and alias information | Preserve call effects, avoid scheduling across new ops |
| Inliner | Direct call and callee identity | Expose a direct call before the ordinary pipeline |
| Root management | Calls that may allocate and live tagged values | Lower before keepRoots |
| Dead function removal | Reachability of callees | Lower before pruning or the new helper can disappear |
| Backends | Legal machine operations | Require zero surviving extension operations |

The verifier in `packages/mid/src/verify.ts:90–153` has explicit checks for known kinds. An unrecognized operation cannot rely on these to validate its own operands. Likewise `legalizeMidWith` in `packages/mid/src/legalize.ts:206–231` has a defined collection of transformations. It does not infer how to implement a foreign operation from its effect. The simplest schedule places the two ends of the experiment close together. Expand the interval only for a pass with a specific reason to inspect the richer operation.

## Execution, persistence and debugging

Mid operations can implement `eval` using `MidRuntime`. A runtime call with a receiver needs an actual runtime and object graph to produce a meaningful result. TJS already uses `notEvaluable` for its whole-program `runtime_call`. Verify the final native behavior; a host array simulation would be an additional implementation with different property semantics.

`packages/mid/src/serial.ts:93,132–157` writes operation kinds and reads into `Mid.module()`. The file format `ctk-mid/1` does not carry operation definitions. A new operation serialized before lowering would require the reader to know that definition. Serialize only ordinary Mid. This also lets a reviewer compare inputs to the same backend without requiring a new interchange format.

Source attribution follows a separate chain. A function key identifies an imported function. The bytecode offset identifies the original instruction. `apps/js/src/stages.ts:128–171` uses locations and origins to assign sites. A fresh operation with neither can execute correctly and still disappear from the join. Keep the replacement at the same location, retain its origin where available, and inspect emitted calls before inlining. The existing native track can attribute direct calls. Inlined instructions need a different measurement and cannot be counted as zero work.

## Why no general dialect registry yet

There are two distinct extension requirements here. The HTML renderer might eventually combine output operations. A parser could specialize repeated string scans. Both might need reusable string operations. Neither demonstrates that enumeration requires independently versioned operation sets, dynamic loading or a new serialization schema. The factory experiment isolates the cost of creating another definition. The separate IR experiment isolates the cost of crossing a graph boundary. A registry would change both variables at once.

## Later

- Add typed cross-dialect verification if a second domain actually needs mixed operations to survive optimization.
- Extend serialization if an intermediate extended module must cross a process boundary.
- Measure precise memory effects if call barriers demonstrably prevent profitable transformations.
