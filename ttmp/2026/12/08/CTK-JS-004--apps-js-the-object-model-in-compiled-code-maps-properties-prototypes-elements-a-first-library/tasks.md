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

## TODO

- [ ] Math (helper branch ctk-js-004/math): merge, construct.js's Math
- [ ] Corpus counts in generic.test.ts and tjs.test.ts for the three new programs; apps/js's expected test count; ladder/js's compiled minimums
- [ ] Gate: test --base 71681a1, then checkpoint --base 71681a1
- [ ] Coverage after (scripts/01-whole-coverage.ts) in the diary
