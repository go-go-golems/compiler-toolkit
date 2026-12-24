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
