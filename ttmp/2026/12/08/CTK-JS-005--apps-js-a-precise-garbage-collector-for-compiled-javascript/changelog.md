# Changelog

## 2026-12-08

- Initial workspace created

## 2026-12-08

Design document 01 (a precise copying collector) and the design diary written

## 2026-12-08

Phase A: the precise mode of mid's keepGcRoots, with a mock moving collector in its tests (64d4c59)

## 2026-12-08

Phase B: GC_ROOT marks in the rtq and tjs lowerings; apps/js runs the root pass on modules with a root stack (864b57f)

## 2026-12-08

Phases C-E: the copying collector in runtime/gc.rtq, generated sizes and visitors, the heap verifier, zapping, the card
table and write barrier, growth, --gc-interval/--verify-heap; tests gc.test.ts and gc-programs.test.ts (ca939ff).
Design doc §5.9 records what was built. Merged CTK-JS-003 (f251476).
