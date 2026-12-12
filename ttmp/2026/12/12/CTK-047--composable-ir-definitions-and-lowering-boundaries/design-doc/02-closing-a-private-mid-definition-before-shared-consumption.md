---
Title: Closing a private Mid definition before shared consumption
Ticket: CTK-047
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://packages/mid/src/serial.ts
      Note: Implementation under review
ExternalSources: []
Summary: "Private definitions now have a checked handoff to standard serialization and legalization. Enumeration projection stays bound to its own module."
LastUpdated: 2026-12-12T15:58:46.260183642-05:00
WhatFor: "Implementation decisions, worked examples and validation for CTK-047."
WhenToUse: "Before extending this compiler transformation or interpreting its measurements."
---

# Closing a private Mid definition before shared consumption

Can a frontend add an instruction without asking every backend, serializer and optimizer to learn it? Compiler Toolkit supports that arrangement when the frontend also takes responsibility for removing the instruction. CTK-047 implements the missing check at two consumers, and changes the JavaScript enumeration experiment so that a projector is bound to the module it was built for.

The work is in compiler commit `bd5f61c` on `ctk-js-023/map-checks`. It follows the private definition experiment in CTK-JS-032 and the responsibility audit in CTK-046. The supported extension is **additive**. It keeps the meaning of each existing operation and adds project operations with their own contracts. Substituting a different meaning for an existing instruction is outside this design.

## 1. What is being extended?

An IR definition is an object describing the operations, operand conventions, attributes and evaluators available to a compiler. A module is an individual program constructed with such a definition. A function in that module uses some subset of those operations. The difference between available and used operations determines whether an ordinary backend can consume the program.

`packages/mid/src/ir.ts` exports the ordinary definition `Mid` and the constructor `createMid()`. Calling the constructor makes independent operation objects. The toolkit records the defining IR on the module. `Lowering.run` in `packages/toolkit/src/lower.ts` checks that its input uses the definition with which the lowering was configured. This protects the assumptions made by the lowering's cases. Equivalent TypeScript types do not prove the identity of two objects.

There are two questions at the handoff.

1. Does the lowering have the right input definition? CTK-JS-032 already bound the native selectors to `ir.ir` in `packages/backend/src/compile.ts`.
2. Is each instruction in the program one that the consumer understands? The new check answers this for standard Mid consumers.

```mermaid
flowchart TD
  D["createMid plus ssr.enumerate"] --> M["One private module"]
  M --> P["Select guarded enumeration"]
  P --> T["Temporary call with explicit effects and roots"]
  T --> C["Project to ordinary call"]
  C --> V{"Any private instruction still present?"}
  V -->|yes| X["Identify the function and instruction"]
  V -->|no| S["Serialize with standard names"]
  V -->|no| L["Legalize and select with the module definition"]
```

The extra name remains registered after successful projection. Removing entries from a shared definition would make existing values harder to reason about. Rebuilding every function under a fresh definition would also require carrying locations, root annotations and relations between values through the copy. Inspecting the instructions still present avoids both changes.

## 2. Two consumers with the same requirement

The text format in `packages/mid/src/serial.ts` records the module description, metadata, blocks, value numbers, kinds, attributes and operands. `writeMid` previously wrote a private kind like any other string. `readMid` constructs its module from `Mid.module()`. A JSON document can carry the string `local.twice` but it does not carry the evaluator or the lowering rule that defines that string. A writer that produces such a document has accepted a program outside the reader's language.

Target legalization in `packages/mid/src/legalize.ts` performs a different operation. It expands pointers, stack frames and other supported Mid instructions into forms a target accepts. A private instruction has no implied expansion. A later machine selection failure is a poor diagnostic for an omitted projection. Legalization is the last common point in this path that still has the original function and its operation names.

Both consumers now call `requireStandardMid(fn)` from `packages/mid/src/verify.ts`. Ordinary functions return at the identity check. For a private definition the verifier examines the current function's instructions, including operations that still exist even if their values have no users. An unused call can have an effect. Accepting only newly referenced results would miss it.

```text
if the function uses Mid itself
    return
for every instruction remaining in the function
    if its name is absent from Mid.ops
        report the function and the unlowered private name
```

This is a vocabulary check. SSA verification checks definitions, uses and control flow. The regular Mid verifier checks types and other constraints. A local verifier checks the stronger interpretation of an operation. Each proves something different. The new check makes no attempt to compare arbitrary evaluator code for equivalence.

## 3. The real JavaScript consumer

JavaScript enumeration must account for inheritance, property order and shadowing. The early experiment introduced `ssr.enumerate(receiver, target)` as a temporary operation representing a guarded enumeration. The result is a tagged value. The computation can allocate, so its effect is a call. An operation added after `createMid()` has completed is outside the factory's loop that applies poison handling. The declaration explicitly uses `strict`. Poison represents a value whose observation would violate an earlier assumption.

The old API returned an ordinary-looking module and accepted a caller-supplied module again later. Recovering the local builder required a second assertion. The updated `createEnumerationModule` in `apps/js/src/ssr-mid.ts` creates the extended module once and returns its ordinary build view plus a projection closure. The runtime builder receives the view. The closure captures the original typed extended module. There is a single remaining assertion where a builder restricted to the ordinary subset receives the wider definition.

```ts
const extended = createEnumerationModule()
const runtime = new RuntimeModule(tagging, memory, extended.ir)
// Build runtime functions and the program in this module.
extended.project(programNames)
```

The signature check in `apps/js/src/ssr-intrinsic.ts` resolves the two helper names in this module. The projector restricts rewriting to program functions and eligible calls, leaves exception-aware calls alone and checks type, arity, target and effect. Temporary instructions must be gone before the shared call graph and collector passes. The module is checked even for functions outside the selection set.

There are two forms of provenance to preserve. The new value should keep the bytecode location for attribution. It should also retain the replacement relationship so the compiler can trace the new call through the private operation to the original call. The toolkit records the latter when a builder is supplied to `replaceWith`. The application transfers `GC_ROOT` explicitly on both replacements. This annotation tells the precise collector pass that a tagged reference may need to survive a collecting call. A correct numeric type alone does not convey it.

## 4. Evidence, including a rejected program

The new Mid test in `packages/mid/test/create-mid.test.ts` constructs `answer()` in a private module. It applies `local.twice` to 21. The writer and legalizer both reject the residual operation with the diagnostic `answer: lower private operation local.twice before consuming standard Mid`. The test replaces it with `i32.add(x, x)`, legalizes the module, writes and reads the result and executes the recovered function. It returns 42. The ordinary definition never acquired the local name.

The application test `apps/js/test/private-mid.test.ts` uses a real enumeration call with location `keys@7`. It checks the selected helper index, the result type and effect, the live root annotation, and the two replacement origins. The selector regression in `packages/backend/test/local-mid.test.ts` separately exercises x64 and AArch64 assembly generation using a private definition with only standard operations. This is selection coverage, not execution on both machines.

| Checked behavior | Observation |
|---|---|
| Mid isolation and projection, ordinary serialization and both selector targets | Five focused tests passed |
| Real enumeration replacement with a tagged root and source origin | One focused test passed |
| TypeScript for Mid and the JavaScript application | Both workspace checks passed |

From the worktree root the checked test driver sets `TK_CHECKS=1` and keeps temporary files in the ticket.

```sh
J=ttmp/2026/12/12/CTK-JS-040--exception-aware-specialization-in-tjs
batch bash "$J/scripts/02-test.sh" packages/mid/test/create-mid.test.ts packages/mid/test/serial.test.ts packages/backend/test/local-mid.test.ts
batch bash "$J/scripts/02-test.sh" apps/js/test/private-mid.test.ts
batch node_modules/.bin/tsc -p packages/mid/tsconfig.json
batch node_modules/.bin/tsc -p apps/js/tsconfig.json
```

## 5. When to choose a private definition

The earlier six-render comparison in CTK-JS-030 selected 34 calls with each representation. The direct call cost 432,446,273 instructions, the separate local graph 432,446,283 and the private definition 432,448,682. The 2,409-instruction difference between private and direct is small compared with the total. Those historical measurements motivate an engineering choice. They do not measure the new verifier.

A known helper substitution needs a verified signature and equivalent effects. A direct call is the cheapest implementation. When the proof relates several JavaScript operations, a small graph such as `apps/js/src/ssr-indexed.ts` can describe the relation without transferring ownership of an entire module. Choose a private definition when the temporary operation must actually participate in Mid def-use chains. This ticket makes consumption explicit for that last case. It adds no requirement for other applications to adopt it.

The combined React SSR benchmark uses the separate graph. The private projection is deliberately isolated from that run. No execution speedup is attributed to the verifier.

## Later

- Check the RV32-specific split path when a private-definition producer actually targets it. Its legal IR is constructed separately in `packages/backend/src/rv32/legal/ir.ts`.
- A format for persisting project operations would need a real cross-process consumer and a versioned definition contract. The current reader continues to consume standard Mid.
- If a second project needs the same wider builder view, examine the toolkit's type variance at that boundary before generalizing the closure.
