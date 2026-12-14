# Changelog

## 2026-12-13

- Initial workspace created

- Added [Splitting whole compilation around TJS contracts](design-doc/01-splitting-whole-compilation-around-tjs-contracts.md) and linked the [roadmap](../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md). Replace whole.ts with explicit JS planning, specialization, lowering and linking phases.

## 2026-12-13

js/flow passed 24 cases and js/link passed 21 in each mode. On both hosts r5385 passed the ladder, 17 benchmark and 11 program comparisons per listed execution path, and 126 stress cases per host.
