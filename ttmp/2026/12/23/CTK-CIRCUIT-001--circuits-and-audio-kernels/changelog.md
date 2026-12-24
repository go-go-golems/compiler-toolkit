# Changelog

## 2026-12-23

- Added `apps/circuit` with its gate suite, a row in each guide and the planner's fixtures.
- Broke the code in 29 places and recorded what notices. Six went unnoticed at first; each has a test now, and `sin` got the term it was short of.
- Compared 5,000 random circuits with the reference simulator, and the shaders with 64-bit WebAssembly on software adapters.
- Fixed five places where a kernel left JavaScript or two circuits shared a key, all found by the automated review, and refused second names for arrays.
- Replaced SPICE's rule for a diode's steps by a shorter one, in the compiler and in the reference.
- Broke the final code in 37 places. All are noticed.

## 2026-12-23

Verified the five PR 136 findings, corrected remaining global array, remainder and implicit AC source cases in 2025732, and passed focused gate r12109 on both architectures.
