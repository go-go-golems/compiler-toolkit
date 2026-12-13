---
Title: Extended Mid with optional operations
Ticket: CTK-JS-032
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/rtq/lib.ts
      Note: Injection of a prepared module
    - Path: repo://apps/js/src/ssr-mid.ts
      Note: Local operation and two-step rewrite
    - Path: repo://packages/mid/src/ir.ts
      Note: Isolated Mid definition factory
    - Path: repo://ttmp/2026/12/12/CTK-JS-032--extended-mid-with-optional-operations/scripts/01-replace.mjs
      Note: Origin and root probe
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T13:35:13.854235354-05:00
WhatFor: ""
WhenToUse: ""
---

# Extended Mid with optional operations

## The question

Can a project add an instruction to the machine-oriented Mid representation, use typed builders and a local verifier to select a faster implementation, and finish with ordinary Mid for all shared optimization and code generation? The experiment varies the representation of one operation while keeping the runtime algorithm fixed across CTK-JS-031 through 034. The CTK-JS-030 guide explains the runtime proof.

A JavaScript renderer often loops over property names before writing HTML. Consider a receiver with own enumerable keys `id` and `title` and the ordinary terminal prototype with no enumerable strings. The list should be `["id", "title"]`. If a script adds an enumerable inherited `lang`, the next enumeration must produce that name too. A guarded runtime helper chooses between the two cases at execution time. Our compiler operation states where this guarded enumeration is appropriate. It does not assert any particular prototype at compile time.

## Supported inputs

The input is a finished JavaScript runtime module for this application's tagged representation, before builtin pruning and root placement. It has the runtime functions `ForInEnumerate` and `SSREnumerate` with one tagged parameter and one tagged result. Eligible calls are ordinary direct calls to the first function in the given set of program function names, including cold copies. Calls in the runtime are excluded. An implementation that rewrites its own fallback would call itself recursively.

The experimental operation has one receiver operand, a call effect, a tagged result and an evaluator that dispatches through the guarded helper's index in this module. It may allocate or inspect mutable heap state. It cannot be moved across a mutation or removed merely because the result is unused. A name list carries no proof that any key still exists when the body runs. The original next-key operation and value reads continue to apply.

## Separate the shared facility from the application

`packages/mid/src/ir.ts` constructs the complete Mid instruction set using toolkit fragments and individual operations, then equips each evaluator with the appropriate poison handling. Poison is a distinguished value caused by a violated compiler assumption. A call consuming poison reports undefined behavior. Factor construction into `createMid()` and keep the normal exported instance initialized from that factory. Two consumers can use the factory independently, an SSR experiment and the focused test installing an unrelated local operation. A future parser operation could follow the same procedure without changes to Mid.

`apps/js/src/rtq/lib.ts` accepts a prepared module as the optional third argument to `RuntimeModule`. A default parameter preserves the ordinary creation path. `apps/js/src/ssr-mid.ts` owns the extra operation, its evaluator, selection, validation and lowering. This keeps application-specific decisions out of the runtime builder and shared verifier.

```text
                          createMid()
                                |
                    +-----------+-----------+
                    |                       |
              exported Mid             fresh definition
                    |                       |
               normal build          add ssr.enumerate
                                            |
                                  build program + runtime
                                            |
                                  select program calls
                                            |
                                   validate and lower
                                            |
                                  ordinary Mid operations
                                            |
                              prune, keep roots, optimize
```

## Transformation contract

```text
targets = enumerationTargets(module)
for each program function:
    for each direct call to targets.generic:
        replace in place with ssr.enumerate(receiver)
        carry the guarded target, source and tagged result mark
    for each ssr.enumerate:
        check receiver type, result type, target and call effect
        replace with a direct call to targets.guarded
        preserve the same source and root mark
```

Two distinct traversals allow the local verifier to see the extended graph. A single direct retargeting is the cheaper baseline, implemented in CTK-JS-034. The additional step is justified only if an intermediate contract or a subsequent optimization consumes the operation. The experiment explicitly tests the cost of that separation.

The toolkit's `replaceWith(builder => ...)` records the replaced operation in the origin chain and places the new value before it. Source locations should be supplied to the builder. `GC_ROOT` is a side table without automatic replacement following. Its presence is copied explicitly. The distinction matters when a reference is still live at an allocating call. The root placement pass in `apps/js/src/rtq/gc.ts` must see normal calls and intact root information.

## Decisions and limits

- Adding the operation directly to exported Mid would mutate the shared builder prototype for future compilations. A new definition is local to the selected module.
- Copying a module retains its language definition. A copy cannot supply isolated operation names.
- An optional global registry would couple all applications to the lifetime of the installed operations. A factory suffices for independently constructed language definitions.
- Loading an extended document would require a reader that knows its instruction set. Lower before serializing to the existing `ctk-mid/1` format.
- A toolkit-wide change to side-table inheritance would affect transformations that substitute one value for another with different semantics. Explicit copying is appropriate for this proven same-result rewrite.

## Review plan

Check that extending one definition leaves both exported Mid and a second fresh definition unchanged. Include inherited evaluator behavior in the focused factory test. Inspect the program output from the common Node comparison and ensure the selector count is positive. Check a selected call's origin, root mark and the absence of residual extension values. Compare equivalent code at the same boundary before interpreting any measured performance difference.

### Later

- Investigate automatic local verification when several independent operations need the same contract.
- Evaluate a project-specific IR reader only if an extended graph needs to cross process boundaries.
- Consider a richer operation spanning enumeration and property access if one consumer can use the additional facts before lowering.

## Framework findings after implementation

The code places one new factory in Mid. It builds a complete definition from the same fragments and chained operations as the existing exported instance. The SSR operation lives in the JavaScript application. A runtime builder can now accept an existing module without importing that application pass. This is evidence for keeping policy local. It is not evidence that all Mid operations should be split into their own packages.

### A concrete validation advantage

The instruction builder checks arity and the integer target attribute. A local pass then checks that the argument and result are the configured tagged type, the effect is a call and the target still identifies the selected helper. This check is easy to locate and independent of call-site matching. A general direct call may have arbitrary arity and result count. This same verification would need to be scoped to a specific target in a direct-call pass. Conversely, CTK-JS-034 only needs to change an index once the two function signatures match. For a single policy decision the second traversal buys relatively little.

### Evidence of unnecessary coupling

1. The Mid definition has 240 named operations in the CTK-JS-030 probe. Most deal with WebAssembly and machine-level semantics. Each call to the factory installs all of them because the current mixed graph can contain any of them. This argues for considering smaller local representations when a transformation inspects only a restricted region. Definition size alone says nothing about CPU time.
2. The shared RuntimeModule stores `ModuleOf<MidIR>`. The local module has one additional operation in its type. The implementation confines type assertions to lending the module to this builder and recovering its local type after checking the operation exists. A narrower toolkit interface describing only required builder capabilities could eliminate such assertions. A generic RuntimeModule parameter throughout its helpers would be disproportionate for this experiment.
3. `GC_ROOT` is a semantic property of a tagged value. A replacement can deliberately preserve it, while an arbitrary representation change cannot. The probe below shows why an application-local rewrite needs to make that decision. Avoid globally copying every annotation.
4. The Mid poison wrapping loop and per-kind verifier handle the shared operations. A later extension supplies its own strict evaluator and local operand check. A project-local operation helper could collect those declarations when a second operation repeats the work. No registry was needed.

### Reproduce the boundary probe

From the repository root, set T to this ticket and run `node --conditions=ctk-source "$T/scripts/01-replace.mjs"`.

```text
root follows false origin follows true remaining 0
origin ssr.enumerate site f@12 root true target 1
```

The first line is the raw toolkit replacement. The second is the program call after both application rewrites. In the synthetic module the generic and guarded helpers have indices 0 and 1. The mock evaluator returns the input plus the selected index, so the output 6 from input 5 distinguishes the two targets. This checks the compiler boundary. The native experiment separately exercises the runtime object model.

## The instruction selection failure

The first complete native build exposed a constraint that the one-call probe missed. Both selectors constructed a toolkit lowering from the exported `Mid` object. The application had removed every `ssr.enumerate` instruction, yet its graph still belonged to the private definition. In `packages/toolkit/src/lower.ts:50`, the input module's IR must be the exact object supplied to `tk.lower`.

This minimal diagnostic reproduces the original mismatch without compiling React.

```js
import { tk } from "@go-go-golems/compiler-toolkit"
import { Mid, createMid } from "@go-go-golems/ctk-mid"
tk.lower(Mid, tk.ir("probe"), "select-x64").run(createMid().module())
```

The diagnostic was `select-x64.run(…) takes a mid module, got a Module`. Both definitions have the same printable name. Checking operation names alone would weaken the isolation that motivated this experiment.

The fix changes the native compiler's setup. `packages/backend/src/compile.ts` passes `ir.ir` to the x64 and a64 selection factories. Each registers its existing cases against the supplied definition. No selector handles an SSR operation. A surviving foreign operation would still need a lowering case. A focused test compiles an integer return from a fresh definition on both targets and verifies the graphs. The full workload ran on x86-64 only.

One alternative is to rebuild every function into the exported definition. That would duplicate graph allocation and require a policy for transferring value metadata. Another is to bypass the toolkit identity check. That would permit unrelated definitions at the lowering boundary. Passing the exact input definition keeps the check and adds no new copying step.

This result qualifies the initial goal of unchanged backends. The ordinary instruction rules were sufficient. The code that constructed their lowering needed to accept a module-local definition. A better diagnostic could print whether two definitions with the same name differ by identity.
