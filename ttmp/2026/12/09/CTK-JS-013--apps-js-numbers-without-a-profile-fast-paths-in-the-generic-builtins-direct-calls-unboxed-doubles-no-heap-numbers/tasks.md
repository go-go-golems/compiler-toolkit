# Tasks

## Done

- [x] Design doc with the properties and their cheapest levels (design-doc/01, §4), before code
- [x] Baseline timing on uu (gated, r3052) and bling (detached script)
- [x] Fast paths in the generic builtins (generic.rtq), tested against the host (numbers-builtins.test.ts)
- [x] Static number types without a profile (src/numbers.ts), direct entries and unboxed f64/int32 in whole programs (src/whole.ts)
- [x] corpus/numbers.js, numbers-types.test.ts, numbers-code.test.ts
- [x] Tier-0 selectors: CTK_JS_WHOLE_ENGINES, CTK_JS_WHOLE_PROGRAMS, `npm run corpus -- NAME`, `--whole` dumps
- [x] Tier-1 suite gate/45-numbers.ts, linked, run (r3099 6:08, r3144 4:57), unlinked
- [x] Planted fault at tier 0 and tier 1 (r3128)
- [x] Playbook corrections with a change-log entry
- [x] After timing on uu (r3182) and bling

## Open

- [ ] Narrowed checkpoint (r3147 failed on corpus-wide counts, fixed; r3188)
- [ ] Number types through object properties and array elements (needs shapes or a profile: CTK-JS-012 §S1/§S2)
- [ ] Direct calls to closures that escape (closures.js): needs the inline cache or a profile
- [ ] gcd on x64: a range test and a plain truncation in float64_mod's integer path instead of the saturating one
