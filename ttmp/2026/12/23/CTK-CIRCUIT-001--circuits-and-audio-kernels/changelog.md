# Changelog

## 2026-12-23

- Added `apps/circuit` with its gate suite, a row in each guide and the planner's fixtures.
- Broke the code in 29 places and recorded what notices. Six went unnoticed at first; each has a test now, and `sin` got the term it was short of.
- Compared 5,000 random circuits with the reference simulator, and the shaders with 64-bit WebAssembly on software adapters.
- Fixed five places where a kernel left JavaScript or two circuits shared a key, all found by the automated review, and refused second names for arrays.
- Replaced SPICE's rule for a diode's steps by a shorter one, in the compiler and in the reference.
- Broke the final code in 37 places. All are noticed.
- Verified the five PR 136 findings, corrected remaining global array, remainder and implicit AC source cases in 2025732, and passed focused gate r12109 on both architectures.

## 2026-12-24

- Added transistors, JFETs, triodes and pentodes: `devices.ts`, two guesses per part, their numbers as knobs, and `slopesOf` and `startOf` for hosts.
- Added ideal transformers.
- Nine new example circuits, random stages, and a test that compares small signals in time with the plane kernel.
- Merged main. The planner's fixtures did not change beyond the merge.
- Compared every example and random circuits over frequency too, around the point where they rest, and sent all twenty-four through the shaders.
- Made minus signs cancel in the pass that moves them, tried pivots with slopes over eleven decades, and took 1 nS from the plates of tubes.
- Compared 2,000 random circuits and 2,000 random stages with the reference on the final code, over time and for a small signal. None differs.
- Broke the code in 65 places. All are noticed. Those in `front.ts` and `net.ts` were broken again after merging pull request 136 and logic (7bb2556).
- `plane: false` and `plane: undefined` ask for a kernel over time. A program with one transistor in the README.
- `startOf` without voltages starts a saturating op amp halfway between its rails, as the kernel does. The automated review of pull request 140 found that it gave `undefined`.
- A netlist that lacks an end, a number, a node or a known kind is refused, by the name of the part.
