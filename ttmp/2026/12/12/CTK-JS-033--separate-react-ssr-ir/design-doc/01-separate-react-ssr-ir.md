---
Title: Separate React SSR IR
Ticket: CTK-JS-033
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/runtime/keys.rtq
      Note: Guarded helper and fallback
    - Path: repo://apps/js/src/ssr-ir.ts
      Note: Local rule and projection
    - Path: repo://packages/toolkit/src/std/passes.ts
      Note: SSA verification
    - Path: repo://ttmp/2026/12/12/CTK-JS-033--separate-react-ssr-ir/scripts/01-region.mjs
      Note: Location and use-def probe
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T13:35:19.078132725-05:00
WhatFor: ""
WhenToUse: ""
---

# Separate React SSR IR

## Which facts does a local IR need?

React server-side rendering repeatedly obtains the names of properties on configuration and props objects. In a JavaScript `for…in` loop the enumeration result is a list of strings. A later operation checks whether a name still exists and the body may then load its value. This study extracts only the producer of the list. The other operations have observable timing, particularly when a property is deleted inside the loop.

The supported domain is a valid whole-program TJS module after speculation, with unary tagged `runtime_call` instructions naming `ForInEnumerate`. TJS is the typed JavaScript intermediate representation. A tagged value can hold a heap reference or an immediate value. The parent compiler selects the experiment explicitly with `compileWhole(module, { profile, ssrEnumeration: "separate" })`. All matching program sites, including cold versions, are eligible. Site selection makes no claim about an object's structure. The helper examines it at execution time. The common native benchmark is the six-render input and profile in the CTK-JS-023 pinned directory.

## A one-operation region

A region here is a fragment of the TJS function with known external inputs and outputs. Each matching call has one input, the receiver, and one result, the list. JavaScript execution order gives a further constraint. The call may allocate and must occur exactly once at that position.

```text
TJS before              separate SSR function              TJS after
x --------------------> parameter receiver --------------> x
k = ForInEnumerate(x)   a = chain_keys(receiver)            k = SSREnumerate(x)
                              | rewrite
                        b = guarded_own_keys(receiver)
users of k              return b                           same users of k
```

The arrows express correspondence across separate graphs. A parameter is local to its function. Its identity maps to the original TJS operand by position. The original call maps to the local return. No local value may be used as an operand inside TJS. A local origin can refer to the source operation because origins are metadata, outside the graph's data dependencies.

The source operation `chain_keys` means an ordered snapshot of enumerable string names with prototype shadowing. The optimized operation `guarded_own_keys` means an ordered snapshot of own enumerable strings when the current prototype chain is proven to contribute no names, with full chain enumeration otherwise. Each has one input and a call effect. The shared helper performs the runtime test. A pure `own_keys` instruction would be unsound both because inherited names can matter and because enumeration allocates and observes mutable state.

## Implement the decision

Define both operations using `tk.ir` and the existing `tk.frag.cfg` control-flow fragment. Build a single-entry function per site and apply a named `tk.rules` rewrite with a standard pass. An SSA verifier checks definition order, uses and block structure. The local projection must also check that there is exactly one effectful operation on the original parameter and that the sole return directly exposes its result. SSA stands for static single assignment. It ensures each value has one definition, but it allows two different calls, each with its own result. Inserting only the last one would silently drop an effect.

```text
for each unary ForInEnumerate call in TJS:
    build region(receiver) returning chain_keys(receiver)
    rewrite chain_keys(r) to guarded_own_keys(r)
    verify SSA and the exact region boundary
    project the selected operation by changing the original builtin attribute
    count the selected site
```

Keep `selectSsrEnumeration(tjs: ModuleOf<TjsIR>): number` in `apps/js/src/ssr-ir.ts`. Its result counts changed static calls. Mutate the existing TJS instruction through `setAttr`. It retains the same result identity, input, position, location, origin and users. Normal TJS lowering emits a direct call before pruning and garbage collector root protection. A temporary SSR graph need not be serialized, interpreted or sent to a backend.

## Proof obligation at runtime

Suppose `x` contains `id` and inherits enumerable `lang`. Returning only `id` would be wrong. A terminal parent with enumerable strings forces the generic helper, which also tracks hidden shadows. If the parent has only hidden names and its prototype is null, then no inherited string can be returned. The generic traversal would retain exactly the receiver's own enumerable strings in their original order. For a null prototype the same proof holds immediately. The shared runtime implements these choices each time, with no cached assumptions. A guard miss follows the ordinary enumeration path. The next-key check and the property value load remain in place.

## Alternatives and limits

The least expensive implementation changes the builtin directly. CTK-JS-034 measures a related approach at the Mid call boundary. A local representation adds work to the compiler for one instruction. Its benefit here is that a unary rule and a check over a complete region can be expressed without reasoning about JavaScript branches, machine signatures, unrelated calls or Mid instruction sets. This experiment does not need a full renderer language. A second related operation would be a better test of how much local reasoning pays for extraction. CTK-JS-031 tests a dedicated instruction inside TJS. CTK-JS-032 tests coexistence with ordinary machine operations.

## Validation and references

- Compare selected calls with unchanged TJS locations, including a nonmatching call and a repeated pass. Require zero new matches on the second application.
- The shared harness compares the Node output, selected paths, native key order and six-render cost. A smaller program must exercise inherited names, deletion and property-value reads.
- Start in `apps/js/src/translate.ts:276–287`, `apps/js/src/whole.ts` at `for_in_keys`, `apps/js/src/tjs.ts:281` and `apps/js/runtime/keys.rtq` at `ForInEnumerate`. Consult `packages/toolkit/docs/guide.md` sections 2, 5, 6 and 7 for operation declarations, mutations, passes and rules.
- Inspect `packages/toolkit/src/ir.ts:569` for checked attribute mutation and `apps/js/src/stages.ts:20–25` for location attribution. A preserved site and an exported intermediate graph are separate questions.

## Later

- Test a region with a second real consumer before designing a generic region API.
- Investigate optional stage export only if intermediate rewrite decisions need to appear in trace-repl.

## Implementation findings

The implementation uses `tk.frag.cfg`, `tk.rules` and `tk.std.verifySSA` in the JavaScript project. No custom operation crosses into Mid. The region probe runs with `TK_CHECKS=1 node --conditions=ctk-source "$T/scripts/01-region.mjs"` and preserves `sample@17`, the call's result user and the original operand. A second selector application finds zero candidates. In a control probe a function containing two calls and a return of the second result passed the standard SSA verifier. The extra effect makes it impossible to project that function into a single call. The two-instruction requirement in `ssr-ir.ts` corresponds exactly to one enumeration and one return.

### Implications for the toolkit

The application needs little from Mid here. The two operations can have the same effect, a single operand and a return without mentioning module function indexes, legalized instructions, pointer types or machine-level signatures. A verifier for this region is local and independent of unrelated Mid changes. The guarded runtime implementation still benefits from Mid's ordinary lowering and memory management. This experiment supplies no evidence for removing existing shared Mid facilities. It supplies evidence that a new project-specific operation can avoid them until lowering.

Two limitations are relevant to another project. First, the typed fragment API at `packages/toolkit/src/ir.ts:145` requires naming dynamically registered operations in a type argument to expose those operations by name. TJS currently registers `runtime_call` inside an unannotated `define` callback. In the actual type check TS2367 rejected the comparison against `runtime_call` because it is absent from the static operation names. The selector therefore uses the existing TJS convention `f.values() as AnyValue[]` and matches by kind, builtin and arity. A narrow typed fragment declaration at the TJS boundary would make the expected attributes discoverable. Secondly, the temporary graph has an incoming origin but the in-place projected call has no reverse link to this discarded graph. A simple project-local decision record keyed by site could expose the rewrite when needed. Share that mechanism only when a second application has the same observability need.

For one operation, the direct call change is simpler. The separate IR starts to earn its cost if the project has a useful cross-operation invariant and the candidate region can be closed over its observable effects. For example, a future region might pair key discovery with a guarded load from the same receiver if the actual property access still rechecks mutation-sensitive information. The present implementation makes no such change.
