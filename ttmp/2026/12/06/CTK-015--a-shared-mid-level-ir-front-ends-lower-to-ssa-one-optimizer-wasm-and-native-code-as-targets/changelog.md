# Changelog

## 2026-12-06

- Initial workspace created

## 2026-12-06 (design)

- Design document for the mid IR (design-doc/01): types (i32/i64/f32/f64/v128 + `ptr`, no narrow or i1 values), Wasm's
  op names plus ptr/data/frame ops, facts with poison semantics in eval, sandbox checks never removed by facts, goto as
  edges and computed goto as a switch, setjmp as ordinary ops and branches, ABI lowered by the front end, Ramsey's
  structuring with node splitting, backends fed through a `mid → wasm subset` legalization, a pass map, testing,
  budgets, six phases.
- Spikes: scripts/01-wasm-ir-stats.ts (ctk-c's SQLite functions are single loops in the wasm IR; translation 6.3 s now,
  228 s before 05c4489; clang's module 4.2 s), 02-c-to-ll.sh + 03-ll-cfg-stats.ts (3 of 5,281 functions in SQLite,
  Lua and QuickJS are irreducible, each fixed by copying 7–14 blocks), 04-example.c (the running example).
