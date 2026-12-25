# Changelog

## 2026-12-24

- Initial workspace created
- Native `tak` explained: the code is the same, its address is not
- Prototype of P7 and P4, its defects found by random programs, and 15 scripts
- A defect of `main` found: many returns in a row overrun the heap, and the answer can be wrong
- Three mistakes of the reference system found, and a comparison that left out programs in silence
- Design guide
- The design is accepted. Step 1: a clause that ends behind a call tests the heap, too
- The three mistakes of the textbook are corrected there (eca2379)
- Step 2: full memory is `resource_error(memory)`; the trail is as large as the heap, and the option `trailBytes` is gone
- Steps 3 to 6: the table of live words, marking, moving, limits (9d8db80, 6cc1cb3, 4a5192a)
- Steps 8 to 11: `catch/3`, `findall/3`, errors of arithmetic, `rem` (99cd768)
- What the seven programs pay, and why `nrev` pays most on WebAssembly: a limit of V8 for inlining (ca1311e)
- A defect of the design found in review: errors for full memory piled up in the side area (4ded1b6)
- An error that is caught inside of a `findall/3` keeps its answers (8e57483). Speed measured on uu (r12444)
- P7 and P4 are finished

## 2026-12-24

Merged into main with the pull requests of CTK-LOGIC-002 (#141, #144, #146)
