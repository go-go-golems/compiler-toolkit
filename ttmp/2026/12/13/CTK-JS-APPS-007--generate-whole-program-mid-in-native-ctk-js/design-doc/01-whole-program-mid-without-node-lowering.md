---
Title: Whole-program Mid without Node lowering
Ticket: CTK-JS-APPS-007
Status: active
Topics:
    - testing
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/runtime/buffers.rtq
      Note: View operations
    - Path: repo://apps/js/src/numtables.ts
      Note: Invariant tables
    - Path: repo://apps/js/src/whole.ts
      Note: Whole-program compiler
    - Path: repo://packages/mid/src/serial.ts
      Note: Mid interchange
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T06:41:57.392411926-05:00
WhatFor: ""
WhenToUse: ""
---

# Whole-program Mid without Node lowering

## Scope and acceptance

The input is the closed, synchronous APPS-006 program `function twice(x) { return x+x; } console.log(twice(21))`. The compiler itself is a fixed ES2019 bundle, trained on this input. The goal is to emit a complete standard Mid module from a native process. The host may package sources and constant resources, select compiler bodies, build that executable and run the backend on its output. No host call can generate the program's Mid functions, image, frame metadata or GC roots on behalf of the executable.

```text
Node builds the compiler from current sources
    |
    v
native compiler
    compileSource -> translate -> compileWhole -> writeMid
                                    |                |
                      runtime parser + checker       |
                      image + JS + runtime code      |
                      GC root placement              v
                                                ctk-mid/1
                                                     |
host readMid -> compileToSo -> WASI host -> stdout compared to Node
```

Check both the entry script and twice for successful compilation. Use the existing readMid and backend to test the emitted module by execution. The smaller integer-only path from APPS-006 loses the top-level caller and its dynamic console lookup. A host-built runtime module would omit a central part of the work.

## Decisions

1. **Use exact integers for compiler words.** The first missing operation in APPS-006 is constructing the literal ranges in `apps/js/src/rtq/check.ts`. The image stores tagged words and IEEE-754 bits. A double cannot represent every 64-bit pattern, including the hole NaN. Support BigInt construction for the compiler's integral numbers and decimal and hexadecimal strings, signed and unsigned narrowing, negation, comparison, conversion to Number and decimal serialization. A sign with an unsigned 64-bit magnitude covers the signed and unsigned words used here. Test the limits and keep the arithmetic surface to what the compiler actually exercises.
2. **Package input-independent data.** Ryu and Eisel-Lemire powers in `numtables.ts` use calculations wider than a word. Run the same generators when packaging and embed their output bytes. This avoids a general multiword arithmetic implementation. The native program must still place these bytes in its own image and resolve every reference. Scratch buffers remain fresh. Keep the ordered rtq texts from APPS-006.
3. **Extend the existing buffer operations.** Reuse the checks, byte storage and conversion macros in `runtime/buffers.rtq`. Add the observed byte, halfword, double and BigInt accesses. Use unaligned, endian-aware transfers. Independent temporary buffers would break aliasing. Test through the existing Node comparison harness under GC stress.
4. **Train the fixed bundle.** Reuse the body selector from `translate`. Probe the Inspector coverage API already used by `apps/js/src/driver.cjs` to avoid interpreting a full compile just to collect function IDs. A minimal experiment found V8 offsets point to a method name while CTK uses its parameter list. Match source ranges and include synthetic class bodies. Record what was omitted. Reject any selected lowering refusal. A call to an omitted body cannot fall back to Node.
5. **Measure the right process.** Separate builder peak RSS from native generation. Capture the compiler's stdout to a file in the ticket workspace, check exit status, load the module and compare its execution with the same program on Node. Keep only small receipts in Git. Stop at the verified whole-program boundary.

## Later

- Compile arbitrary programs without training after defining a policy for unobserved bodies.
- Extend general BigInt arithmetic and literal syntax beyond the compiler's word operations.
- Move the full backend inside the generated compiler after whole-program Mid is validated.
- Measure native self-compilation and TypeScript after these larger bundles have independent coverage and memory budgets.
