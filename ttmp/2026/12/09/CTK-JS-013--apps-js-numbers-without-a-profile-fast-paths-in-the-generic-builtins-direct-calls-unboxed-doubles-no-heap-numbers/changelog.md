# Changelog

## 2026-12-09

- Initial workspace created

- Design doc 01 (properties P1–P10, the static number types, direct entries, unboxed values and the collector rules)
- Fast paths for Smi and HeapNumber in the generic builtins; an integer prefix in Float64Mod
- src/numbers.ts: number types without a profile; src/whole.ts: direct entries `f#direct`, unboxed f64/int32, boxing at escapes
- corpus/numbers.js and three test files; whole.test.ts selectors; the ticket's tier-1 suite
- Playbook corrections (tools/gate/docs/playbook-feature-tests.md, change log 2026-12-09)
- Timing before and after, uu and bling (sources/)
