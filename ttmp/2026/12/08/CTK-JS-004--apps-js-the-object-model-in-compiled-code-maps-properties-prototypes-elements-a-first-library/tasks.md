# Tasks

## Done

- [x] A. Maps and fast properties: descriptor arrays, in-object and out-of-object fields, transitions, normalization, delete (runtime/maps.rtq, objects.rtq)
- [x] B. Accessors and functions: AccessorPair, AccessorInfo (function length/name/prototype, array length, string wrapper length), the function prototype, Construct of compiled functions, instanceof, apply, bind
- [x] C. Elements and arrays: packed/holey/dictionary, growth from index + 1, length, rest parameters, unmapped arguments (elements.rtq, keys.rtq)
- [x] D. Keys, for-in, literals (nested, holes, computed), CloneObject, CopyDataProperties, object rest
- [x] E. The library: Object.*, Array, Array.prototype (design 5.8), String.prototype.split, RegExp objects without matching, Date time values; the inspector (inspect.rtq)
- [x] Iteration over arrays and strings (get_iterator, array_from, spread calls and new) so that every corpus program compiles whole
- [x] Corpus programs inspect.js (7.6), order.js (7.3), maps.js (7.4), captured under node 22.23.5
- [x] VerifyObject (7.1) and test/objects-builtins.test.ts
- [x] fast-deep-equal compiled whole on mid, Wasm and native
- [x] Merge origin/main (PR #46, 71681a1)

- [x] Math (helper branch ctk-js-004/math, merged 0a288b6)
- [x] Corpus counts (273/70/98, tjs 70); apps/js 340 tests; ladder/js compiled minimums, one item per column, known failures
- [x] Gate: test r2628; checkpoint r2681 PASS (--base 71681a1)
- [x] Coverage after: 38 programs whole, 273 functions, 0 refused

- [x] Merge the collector (PR #49, with main's #47 and #48): 9371132
- [x] RegExp objects on CTK-JS-006's engine (regexp-object.rtq), exec and test; corpus regexps.js
- [x] The collector over the object model: the barrier in StoreTaggedField, VerifyMap/VerifyObject in rule 4, objects valid at every allocation; stress/js-gc 88 tests
- [x] PR #50's review: inherited elements, length against non-configurable elements, read-only length; corpus indexed.js
- [x] Test time: measured; the lowered runtime's cache is not simple (diary step 10), left
- [x] Gate: narrowed checkpoint --base origin/main r2965 PASS (r2930 failed on bench-js's runner, fixed)

## Open (later tickets)

- [ ] Strings, literals, construct, conversions, exceptions, boilerplates print node's output (CTK-JS-006: JSON, Symbol, Set, regexp matching)
- [ ] The other six ladder rungs' compiled columns (CTK-JS-006)
