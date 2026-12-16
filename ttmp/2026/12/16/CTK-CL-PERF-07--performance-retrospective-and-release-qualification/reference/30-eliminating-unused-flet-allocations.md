---
Title: Eliminating unused FLET allocations
Ticket: CTK-CL-PERF-07
Status: active
Topics:
    - testing
    - tooling
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/bytecode.ts
      Note: Packet lowering and verification
    - Path: repo://apps/common-lisp/src/world/machine.ts
      Note: Runtime closure, root and debugger semantics
    - Path: repo://apps/common-lisp/src/world/method-syntax.ts
      Note: Two nonrecursive helper closures per method
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/30-elide.mjs
      Note: Experimental rewrite
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/31-study.mjs
      Note: Allocation and execution evidence
ExternalSources: []
Summary: A verified post-expansion experiment with closure creation, live method replacement and debug observability.
LastUpdated: 2026-12-16T11:55:21.779969978-05:00
WhatFor: Decide whether unused lexical functions should generate closures.
WhenToUse: During review of the packed heap workload and future Lisp lowering passes.
---

# Eliminating unused FLET allocations

## The question and the unit of evidence

The packed heap changes the cost of representing an object. The compiler can sometimes avoid the object altogether. In [CL-016's visitor](../../../15/CTK-CL-016--general-common-lisp-native-compilation/scripts/40-program.lisp), each iteration walks a binary tree with three conses and four integers. Every node invokes the around method and then one primary method. [methodBody](../../../../../../apps/common-lisp/src/world/method-syntax.ts) introduces two nonrecursive function bindings per method. Both close over the current invocation token. Only the around method refers to `call-next-method`. Neither primary method uses either local.

```text
256 iterations × 7 nodes × 2 methods × 2 closures = 7,168 proposed baseline
256 iterations × 7 nodes × 1 required local       = 1,792 proposed remainder
                                         difference 5,376
```

This is an allocation prediction. A reduction in closure creation need not change retained object counts, elapsed time or library size. The visitor also allocates source conses, invocation state and control data. Test those outcomes independently. Use revision `c4d4e2a` and the ordinary packed collector. The Lisp VM and native application backend execute the same prepared input. No Gate interpreter or emulator engines are required.

## Input domain and program point

Only compiler-emitted, verified bytecode obtained from trusted compiled Lisp source through the current file codec is in scope. Consider nonrecursive lexical function definitions lowered to a contiguous `scope, closure…, bind(ids)` prefix. Every binding must have kind `function`. Each closure is an allocation with no evaluation of the function body. Keep recursive `labels`, lexical variable initializers and all unfamiliar forms unchanged. The existing [resolver](../../../../../../apps/common-lisp/src/world/resolve.ts) expands macros, assigns distinct numeric identities to shadowed bindings, and resolves function calls and function references before this analysis. The [Core analyzer](../../../../../../apps/common-lisp/src/world/analyze.ts) computes captures and validates scope. [Bytecode lowering](../../../../../../apps/common-lisp/src/world/bytecode.ts) emits the packet stack operations.

The simplest alternative is testing the printed method body for the two names. A macro expansion may introduce a use, a nested binding may shadow a name, and `#'call-next-method` may escape. Changing method expansion could also change which bindings are visible to macro expansion. Work below lexical resolution instead. A complete Core rewrite would require compacting the binding and lambda tables, recalculating captures and independently addressing debug identities. This experiment isolates runtime allocation by retaining Core and code tables. It makes no claim of dead-code removal or image-size reduction.

```text
source -> session.compile -> encode -> CompiledFile.decode
  -> instantiate, reconstruct checked bytecode
       control   -> inspect and return the same program
       candidate -> omit proved dead creates and matching bind positions
                 -> remap explicit PC and tagbody targets
                 -> verifyBytecode, install same graph's new bytecode value
  -> session.load -> Machine.run
       VM     -> dispatch operations
       native -> derive flow, sites and transfers anew, compile, resume VM services
```

Use a single disposable file instance to observe `instantiate`'s graph callback before it reaches the machine. The control takes the same installation path. Production classes, source files and package exports stay unchanged. This checkout precedes some later integration work. Recheck a candidate against the integrated compiler before adoption.

## Proof obligations

For each verified program, collect every numeric binding read, assignment, reservation and child capture. The local ID is the unit of identity. Shadowed names must not affect it. Analyze all functions, including default arguments, cleanup code and nested lambdas. A use in an otherwise unreachable function conservatively keeps the binding.

```text
for each exact nonrecursive prefix:
    if any explicit destination enters the middle of the prefix, skip it
    for each closure and corresponding function binding:
        retain if read, assigned, indirect, captured or reserved
        otherwise mark closure and this binding position for removal
    emit a shorter bind, or omit it if no binding remains
    preserve scope and leave
construct an old-to-new instruction boundary map
remap instruction.pc and tagbody.targets
verify all bytecode before publishing
```

A removed local cannot contribute a Lisp value through the supported operations. Each removed closure pushes one packet and its binding consumes exactly that packet. Retaining scope and leaving function numbering unchanged preserve the neighboring control shape. The proof does not authorize deleting a call, evaluating an initializer fewer times, bypassing lexical guards or rewriting the portable artifact. Captures of dead child bodies may still force cells or root old values through unchanged capture tables.

## Controls and decision criteria

1. Compare both modes on CL-016's warmed 256-iteration visitor. Validate the independent sum `sum(i+16)`, allocation counts by kind, closure words including headers, per-call native service counts, program count and link bytes. Verify actual native invocation. Keep separate setup, warm, measured and post-collection observations. Collect after the batch and count surviving handles without registering them as roots. Verify the heap and final native release.
2. Include a fully unused ordinary `flet`, a partially used group, macros introducing references, a nested escape with shared mutable state, an ordinary initializer with effects, a recursive definition, lexical shadowing, explicit branches and nonlocal control. Hold a returned callable through collection, redefine its producer, then invoke the old and new functions separately. Exercise both method helpers when introduced by macro expansion and check changed method behavior.
3. Force a collection during live lexical calls. At a debugger stop inspect the reachable locals. [Machine.framesAtStop](../../../../../../apps/common-lisp/src/world/machine.ts) shows function slots. Removing a never-read function is observable there. Native service observations and instruction positions also change. Record this limitation before deciding whether to generalize.
4. Keep the experiment unclocked. Instrumented heap allocation, explicit collection and debugger inspection would contaminate a latency trial. A later timing decision needs separate uninstrumented, paired workers. Generated instruction counts and code lengths are descriptive evidence. Gate correctness depends on values and valid execution.

A positive result warrants consideration of a Lisp-local optimization at verified lowering. The reusable idea is a proof of no binding consumers after resolution. The packet stack, debugger slots and lexical invocation protocol belong to this application. A toolkit pass requires another concrete consumer with compatible semantics.

## Later

- Rebuilding Core or deleting code entries requires a checked remapping of every lexical and function identity.
- Debugger materialization and event visibility need an explicit policy before any default changes.
- A latency trial belongs in a separate uninstrumented run after choosing a supported implementation.
