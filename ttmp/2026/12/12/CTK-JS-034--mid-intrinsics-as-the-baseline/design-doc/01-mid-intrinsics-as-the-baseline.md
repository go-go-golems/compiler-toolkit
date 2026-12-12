---
Title: Mid intrinsics as the baseline
Ticket: CTK-JS-034
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/runtime/keys.rtq
      Note: Shared helper
    - Path: repo://apps/js/src/ssr-intrinsic.ts
      Note: Signature and target resolution
    - Path: repo://ttmp/2026/12/12/CTK-JS-034--mid-intrinsics-as-the-baseline/sources/account.txt
      Note: Whole workload results
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T13:35:25.644038963-05:00
WhatFor: ""
WhenToUse: ""
---

# Mid intrinsics as the baseline

## Purpose and domain

A compiler intrinsic is an operation whose meaning the compiler recognizes. In this experiment its encoding is an ordinary direct call to the compiler's own runtime. At the end of JavaScript lowering, an integer attribute on that call identifies `ForInEnumerate`. The module's type and name tables are available. This is enough information to select a guarded implementation before inlining. The baseline asks what we would gain from a richer representation at this point.

The supported input is a whole-program module produced by `compileWhole`. Enable `ssrEnumeration: 'intrinsic'` explicitly. The other experiments use `'tjs'`, `'extended'` and `'separate'`. Omitting the option bypasses the selectors. The runtime may contain ordinary calls too. Only program functions in the set already constructed by `whole.ts` are eligible. A user function with a similar name is never consulted as an authority for the runtime builtin.

## Algorithm

```text
compileWhole
   finish module and collect program names
   resolve generic and guarded indices in fnNames
   require matching one-argument, one-result signatures in funcTypes
   for f in program functions:
       for each direct call in f:
           if target == generic:
               replace only func attribute with guarded
   prune, protect roots, remove dead functions
```

`apps/js/src/rtq/lib.ts` gives runtime functions unique indices. The helper and generic path accept a tagged object and return a tagged array. Replacing the target preserves SSA users, control flow, exceptional exits, the location and the effect. Rebuilding the call could achieve the same execution but requires explicitly transporting each of those properties. The existing `setAttr` method is also used when `packages/mid/src/opt/dead.ts` renumbers references.

## Guard and fallback

```text
call program -> SSREnumerate(x)
                    |-- null prototype ----------------> own enumerable strings
                    |-- terminal parent, no visible keys -> same
                    |-- other --------------------------> ForInEnumerate(x)
```

The runtime helper is shared by all experiments. Only an ordinary supported receiver with no inherited enumerable strings can bypass the visited list. Recheck on each call and reuse `OwnPropertyKeys` with both the string and enumerable bits. Use the generic operation for a primitive, a deeper chain or an enumerable parent. Keep `ForInNext` untouched. The full proof and counterexamples are in 030 study 01. Filtering the terminal parent still costs work. A prototype identity check would be cheaper but fails when the same object acquires an enumerable key.

## Comparison and engineering questions

The smallest competing solution edits the generic runtime in place. It would deprive us of a simultaneous opt-out and make the comparison of four compiler representations impossible. A direct call can represent this particular choice cleanly because the operation is already isolated behind a typed function. Check how many source locations survive and whether the fast helper can be removed when no program references it.

The module signature describes machine types. It does not distinguish a tagged string from an object occupying the same width. The local runtime guard retains that responsibility. Moving React names into shared Mid would duplicate JavaScript-specific meaning outside its owner. A project-local pass can instead reuse the built-in call validator. If a later transformation needs proof across multiple operations, repeat the comparison with a region whose inputs and outputs expose that proof.

## Validation

Run a single focused native differential covering inherited names, hidden shadows, deletion, numeric ordering, getters, null prototypes and primitive inputs. Compare the default and all selectors against Node. Use the same pinned source and profile as 030 for the full workload. Record selected calls, checksums and cost by distinct emitted artifact. Wall time is outside the current measurement protocol.
