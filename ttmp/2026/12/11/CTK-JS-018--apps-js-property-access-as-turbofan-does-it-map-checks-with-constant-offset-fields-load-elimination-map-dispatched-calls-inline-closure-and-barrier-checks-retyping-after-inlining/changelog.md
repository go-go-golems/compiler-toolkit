# Changelog

## 2026-12-11

- Initial workspace created
- Design doc 01 written: map cells and claims (R1), load elimination in tjs (R2), map dispatch (R3), R4 inline helpers, R5 retyping; evidence from access counts, an R1+R2 simulation on today's tjs, V8 under five adversarial programs, and the closures kernel's callgrind count
- Track 1 (R1, R2, R2c, R3): map checks with constant-offset fields against run-time map cells, `maps.ts` load elimination with loop hoisting, map-dispatched method calls; narrowed checkpoint r4109; PR #74 (log/02)
- Track 2 (R4, R5): `closure_is` inline, `WriteBarrier` always-inline, `retype.ts`; narrowed checkpoint r4089; PR #73 (log/03)
- Integrated on main as PR #75 (16787a1) with CTK-044's #71; one conflict resolved: `speculateWhole` runs R1, R2, then R5
- Integration (log/04): full `integrate` verdict r4168; timing before c028429 → after 16787a1 on uu and bling. Laptop instructions per unit (ours-pgo): sched 1,619 → 363, props 865 → 222, nbody 15,120 → 8,600, all below the design's estimates. uu kernels ours-pgo geomean 0.875 (sched 0.19, nbody 0.56, props 0.74), bling 0.844; uu programs ours-pgo 0.780 (richards 0.31, deltablue 0.50, acorn-parse 0.66), ours-pgo-wasm 0.880
- Found in integration: navier-stokes's profiled builds regress (uu 1.37 native, 2.07 Wasm): its array loops allocate again (Wasm collections 1 → 74; nbody's 0 → 858); +22 % instructions in `project` and `addFields`. uu's collatz/fib/strsearch/numstr rises execute the same instructions (placement on Zen 2; not on bling). React: +1 % `.so`, +3 % mid values, compile time unchanged
