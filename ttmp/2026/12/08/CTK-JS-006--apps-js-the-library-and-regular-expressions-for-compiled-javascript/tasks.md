# Tasks

## Phase D, round 1: the engine (design-doc/01 §5.1, §7.1–7.3)

- [x] Case canonicalization table from node 22.23.5 (scripts/02-case-table.cjs → apps/js/runtime/regexp-case.rtq)
- [x] The census patterns with the ladder's subjects (scripts/01-regexp-subjects.cjs → apps/js/test/fixtures/regexp-census.json)
- [x] RegExpData, RegExpCompiler (root maps), RegExpParseFlags, the scan, the parser and compiler (Annex B), classes as sorted merged range lists
- [x] The matcher: backtracking with a non-allocating stack, retry on overflow, captures, counted loops, empty check, lookahead, backreferences, i/m/s/y
- [x] V8's error messages; the refusals of §5.1.5
- [x] Differential tests against node on Wasm, native and mid (apps/js/test/regexp.test.ts)
- [x] Planted faults recorded (scripts/03-planted-faults.ts)
- [x] Merge main after PR #46; one case table (runtime/case.rtq) for toUpperCase/toLowerCase and Canonicalize; the refusal a macro again
- [ ] apps/js tests in both modes; gate test and checkpoint (--base 71681a1)

## Later phases (need CTK-JS-004's objects)

- [ ] A. Symbol; B. iteration; C. Map and Set
- [ ] D, rest: JSRegExp with RegExpBuiltinExec (lastIndex), exec's result array, test, the Symbol.* protocol methods, the string methods
- [ ] E. JSON and URI functions; F. BigInt (minimal), the inspector's cases; G. the ladder compiled
