---
Title: 'The library in compiled code: Symbol, iteration, Map and Set, JSON, the string methods with regular expressions'
Ticket: CTK-JS-011
Status: active
Topics:
    - compiler
    - javascript
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: apps/js/runtime/base.rtq
      Note: The heap classes this ticket adds (Symbol, OrderedHashTable, JSMap, JSSet, their iterators, JSRegExpStringIterator)
    - Path: apps/js/src/builtins.ts
      Note: The built-in table, with symbol-keyed properties
    - Path: ttmp/2026/12/08/CTK-JS-006--apps-js-the-library-and-regular-expressions-for-compiled-javascript/design-doc/01-regular-expressions-json-map-and-set-symbol-and-iteration-for-compiled-javascript.md
      Note: The design whose library part (§5.2-§5.7) this one builds and refines
ExternalSources: []
Summary: "CTK-JS-011's design: symbols as values and property keys (the well-known ones in the image), the iteration protocol through Symbol.iterator, Map and Set as V8's ordered hash tables with forwarding on rehash and identity hashes, JSON's serializer and parser with V8's messages, the URI functions, and the string methods that take a regular expression through RegExp.prototype's Symbol.* methods; what each needs from the collector and the inspector, and what is left out."
LastUpdated: 2026-12-09T17:00:00-05:00
WhatFor: "The design of CTK-JS-011, written after its measurement and before its code."
WhenToUse: "Before building or reviewing symbols, iterators, Map and Set, JSON or the regular-expression string methods in compiled JavaScript."
---

# The library in compiled code: Symbol, iteration, Map and Set, JSON, the string methods with regular expressions

## 1. Purpose

CTK-JS-006 built the regular-expression engine; its design (§5.2–§5.7 there) also covers the library around it, which
this ticket builds: the string methods that take a regular expression, JSON, Map and Set, Symbol and the iteration
protocol, the URI functions. The ladder decides the order (the diary's step 2): after CTK-JS-004, ms, fast-deep-equal
and picomatch run compiled; semver and acorn stop at the regular-expression string methods, cookie at `JSON`, React at
`Symbol.for`, then `Map` and `Set`. This document takes CTK-JS-006's design as given where it holds, and records what
the code base after CTK-JS-004 makes different, and every choice CTK-JS-006 left open.

The user, 2026-12-09: "start CTK-JS-011". The rules of the earlier designs hold: V8's representations where they decide
observable behaviour or the inline caches of CTK-JS-007, minus what exists only for speed; the specification's
algorithms, observably; node 22.23.5 as the oracle, its error messages exactly; no timing.

## 2. Where this starts

- Property keys are internalized strings everywhere: `GetProperty(receiver, key: String)`, `LookupOwn`, descriptors,
  NameDictionaries, `ToName(x): String`, `OwnPropertyKeys` (strings only), the image's `Property.key: string`.
- `JSReceiver.properties` is the empty fixed array, a PropertyArray (a FixedArray of the out-of-object fields) or a
  NameDictionary (whose header slot 4 is reserved for an identity hash and never written). No object has an identity
  hash.
- Iteration (CTK-JS-004 §13.12) has no symbols: `GetIterator` switches on the type (arrays, arguments, strings, the two
  iterator kinds); `AppendIterated` reads arrays by index.
- RegExp objects match (`exec`, `test`, `lastIndex`, flags); `String.prototype.split` aborts for a RegExp separator;
  `match`, `matchAll`, `replace`, `replaceAll`, `search` do not exist.
- The inspector (`inspect.rtq`) leaves hooks for Map, Set and symbols and prints none of them.

## 3. Principles

1. **Symbols are names.** A symbol is a `Name` like a string: the same descriptors, dictionaries, transitions and
   lookups hold it, compared by identity. Code that needs text from a key (messages, a function's `name`) asks for it
   explicitly.
2. **The protocol is the path; a fast case is a guarded copy of it.** `GetIterator` looks up `Symbol.iterator`;
   `String.prototype.replace` calls the argument's `Symbol.replace`; `RegExp.prototype[Symbol.replace]` calls `exec`
   through RegExpExec. Where a fast case is kept (an array spread read by index), it is taken only when the program
   cannot have changed what the protocol would do.
3. **Nothing in a table is an address.** Map and Set hash a receiver by an identity hash stored in the receiver: the
   collector moves objects (CTK-JS-005).
4. **New heap classes are rtq classes**, so the collector's visitors, sizes and the verifier's walk are generated
   (CTK-JS-005 §5.9); a store into an existing object is rtq's (with the barrier) or `StoreTaggedField`.

## 4. Interfaces

### 4.1 Symbols

```
class Symbol extends Name {     // Name: map @0, hashField @8
  flags: int32;                 // @12  bit 0 private (never a key JavaScript sees), bit 1 well-known, bit 2 registered (Symbol.for)
  description: Object;          // @16  a String, or undefined
}                               // 24 bytes; a root map (one map for every symbol)
```

- **Hash.** A symbol's `hashField` is set when it is made and never changes: V8's integer hash (`ComputeUnseededHash`,
  the Smi case of objects.rtq's `KeyHash`) of a counter, in the bits a string's hash uses (bit 0 computed, the
  array-index bit 1 clear, the hash in bits 2–31). The counter is a slot of the runtime's state object
  (`RuntimeState`); the image's symbols take the first values, so a run is deterministic. `KeyHash` reads a name's
  hash field, so dictionaries and descriptor lookups need no case for symbols.
- **The well-known symbols** are image objects, `Symbol<Name>` (`SymbolIterator`, …; rtq's extern macros), made by the
  image builder with the descriptions `Symbol.iterator` and so on: `asyncIterator`, `hasInstance`,
  `isConcatSpreadable`, `iterator`, `match`, `matchAll`, `replace`, `search`, `species`, `split`, `toPrimitive`,
  `toStringTag`, `unscopables`.
- **The registry** of `Symbol.for` is a dictionary-mode object with a null prototype in the image
  (`SymbolRegistry`): its keys the internalized strings, its values the symbols. Growing it replaces its `properties`
  through rtq's store (the barrier marks the image card). `Symbol.keyFor(s)` is `s.description` when `s` is registered,
  `undefined` otherwise, a TypeError (`… is not a symbol`) for a non-symbol.
- **As values.** `typeof` gives `"symbol"` (TypeofKind code 7; tjs's literal table gains it). ToString throws `TypeError:
  Cannot convert a Symbol value to a string`, ToNumber `… to a number`; `String(s)` and `Symbol.prototype.toString`
  give `Symbol(description)`; ToBoolean is true; ToObject makes a `JSPrimitiveWrapper` with the image map
  `SymbolWrapperMap` (prototype `Symbol.prototype`); a property read on a symbol starts at `Symbol.prototype`.
  Equality is identity. `new Symbol()` throws `TypeError: Symbol is not a constructor`.
- **As keys.** Every key parameter and field typed `String` in the object model (objects.rtq, maps.rtq, keys.rtq,
  objectlib.rtq, js.rtq, the named fallbacks of elements.rtq) becomes `Name`. `ToName(x): Name` gives a symbol itself
  (a symbol wrapper's through ToPrimitive), else the internalized string. `IndexOfKey` and `KeyedIndex` give -1 for a
  symbol. Messages name a key by `KeyText(key)`: a string itself, a symbol `Symbol(description)`. A function defined
  under a symbol key is named `[description]` (SetFunctionName).
- **Key order.** `OwnPropertyKeys(o, filter)` takes bits: 1 enumerable only, 2 strings (with the indices), 4 symbols.
  Symbols follow strings, each in insertion order; a private symbol is never listed. `Object.keys`, `values`,
  `entries`, for-in, JSON and the inspector's string keys ask for strings; `Object.assign`, object spread
  (CopyDataProperties), `getOwnPropertyDescriptors`, the inspector's key list for both; `getOwnPropertyNames` strings;
  `getOwnPropertySymbols` symbols.
- **Hooks filled in** (CTK-JS-004 §11 left them): ToPrimitive calls `@@toPrimitive` when an object has one (else
  OrdinaryToPrimitive; a non-primitive result is `TypeError: Cannot convert object to primitive value`); `instanceof`
  calls `@@hasInstance` when the right side has one, and `Function.prototype[@@hasInstance]` is OrdinaryHasInstance;
  `Object.prototype.toString` reads `@@toStringTag`; `Array.prototype.concat` reads `@@isConcatSpreadable`.
- **The built-in table** names a symbol-keyed property by the key `@@<name>` (`@@iterator`); the image builder resolves
  it to the well-known symbol in a dictionary, a descriptor array, and a function's name (`[Symbol.iterator]`).
- **The inspector** prints a symbol as `Symbol(description)`, a symbol key as `[Symbol(description)]: value`, after the
  string keys, as node does.

### 4.2 Iteration

`GetIterator(x)`: `m = GetProperty(x, @@iterator)` (on a primitive through its prototype); not callable → `TypeError:
x is not iterable` in CTK-JS-004's form (V8's messages name the source text, which compiled code does not have:
CTK-JS-003's open question 8); `r = Call(m, x)`; `r` not an object → `TypeError: Result of the Symbol.iterator method is
not an object`. The bytecode calls `next` and, on an early exit, `return` itself (V8 generates both), so for-of and
destructuring need nothing else.

The built-in iterables gain their `@@iterator`, as node has them: `Array.prototype[@@iterator]` is the same function as
`values`; `String.prototype[@@iterator]`; `%IteratorPrototype%[@@iterator]` returns `this`; `Map.prototype[@@iterator]`
is `entries`; `Set.prototype[@@iterator]` and `keys` are `values`; an arguments object has an own, non-enumerable
`@@iterator` (Array.prototype.values), a second in-object field of `ArgumentsMap`. The iterator prototypes gain
`@@toStringTag` (`Array Iterator`, `String Iterator`, `Map Iterator`, `Set Iterator`, `RegExp String Iterator`).

`AppendIterated(list, x)` (spread, `Array.from`, the Map and Set constructors' sources) keeps its by-index case for an
array only when the protocol would do the same: `x` is a JSArray with no own `@@iterator`, its map's prototype is the
image's `Array.prototype`, and `Array.prototype[@@iterator]` and `%ArrayIteratorPrototype%.next` are still the image's
functions. Otherwise it runs the protocol: `next` read once, called until `done`. `IteratorClose` (`return` called, its
own errors dropped when an error is already being thrown) serves the builtins that stop early with an exception: the
Map and Set constructors, when `set`/`add` or a pair's shape throws.

`Array.from(items, mapFn, thisArg)` is added: an iterable through the protocol, else an array-like.

### 4.3 Map and Set

```
class OrderedHashTable extends FixedArray {}    // runtime/collections.rtq; a root map
//  objects[0] live entries (Smi)              objects[1] deleted entries (Smi); in an obsolete table, the number of
//                                                        removed holes, or -1 when it was cleared
//  objects[2] buckets B (Smi, a power of 2)   objects[3] the next table (undefined unless obsolete)
//  objects[4 … 4+B-1] each bucket's first entry (Smi), or -1
//  then 2B entries of S slots: (key, value, chain) for a Map (S = 3), (key, chain) for a Set (S = 2), in insertion
//  order; a deleted entry's key is the_hole. An obsolete table lists its removed holes' entry indices after the buckets.
class JSMap extends JSObject { table: Object; }                 // an OrderedHashTable
class JSSet extends JSObject { table: Object; }
class JSMapIterator extends JSObject { table: Object; index: Smi; kind: Smi; }   // kind 0 keys, 1 values, 2 entries
class JSSetIterator extends JSObject { table: Object; index: Smi; kind: Smi; }   // kind 1 values, 2 entries
```

V8's OrderedHashMap and OrderedHashSet (CTK-JS-006 §5.4): chaining within buckets, entries appended in insertion order,
deletion leaving a hole, a full table rehashed into a new one (twice the buckets when more than half the entries are
live, else as many; a new table has 2 buckets and 4 entries). The old table stays as a **forwarding record**: slot 3
points to the new table and the removed holes' indices are written after its buckets; `clear` makes a new empty table
and marks the old one cleared (-1). An iterator, or a running `forEach`, holds (table, index); before each step it
follows slot 3 to the live table, moving its index down by the number of removed holes below it (to 0 after a clear).
This keeps the specification's rule that entries added during iteration are visited and deleted ones are not.

**Hashing** (`CollectionHash(key)`, after SameValueZero's `-0` to `+0`): a Smi by `KeyHash`'s integer hash; a
HeapNumber by the integer hash of its two 32-bit halves xor-ed (all NaNs one hash; a HeapNumber never holds a value a
Smi could); a string by its hash field (one-byte and two-byte equal strings hash alike); a symbol by its hash field; an
oddball by its kind; a receiver by its **identity hash**. Keys compare by SameValueZero.

**The identity hash** of a receiver is V8's encoding, made on first use from the runtime's counter (as a symbol's
hash) and never changed:

- dictionary mode: the NameDictionary's header slot 4 (a Smi; 0 is none);
- fast mode: slot 0 of the PropertyArray, whose out-of-object fields therefore start at slot 1; an object whose
  `properties` is the empty fixed array gets a PropertyArray of one slot, the hash.

`NormalizeProperties` carries the hash from the PropertyArray to the dictionary. LoadField, StoreField, the growth in
AddDataProperty and VerifyObject index the PropertyArray from 1. (V8 keeps the hash in the PropertyArray's length
word; a slot is the same idea without a second integer field in a FixedArray.)

**Builtins.** `Map(iterable)` (pairs through the protocol, `set` read once and called observably),
`Map.prototype.get`, `set`, `has`, `delete`, `clear`, `forEach`, `size` (a getter), `keys`, `values`, `entries`,
`@@iterator`, `@@toStringTag`; `Set` likewise with `add`; `%MapIteratorPrototype%.next`, `%SetIteratorPrototype%.next`.
A wrong receiver throws V8's `Method Map.prototype.get called on incompatible receiver <x>`.

**The inspector** (node's `formatMap`, `formatSet`): `Map(n) { k => v, … }`, `Set(n) { v, … }`, `Map(0) {}`, with
node's line breaking, depth (`[Map]`, `[Set]` past it) and circular references; extra own properties after the entries.
Iterators print as node prints an object of their class with no preview (§6).

**The collector.** A table is a FixedArray of tagged values (Smis, keys, values, the_hole, undefined), visited as one;
JSMap, JSSet and the iterators are JSObject subclasses with tagged fields. An operation that allocates (a rehash, an
iterator result, a pair for `entries`) re-reads the table from its holder afterwards, and so does `forEach` after each
call into JavaScript (the callback may replace the table).

### 4.4 JSON

`JSON` is an image object (prototype `Object.prototype`, `@@toStringTag` "JSON") with `parse` and `stringify`.

**`JSON.stringify(value, replacer, space)`** is the specification's SerializeJSONProperty, -Object and -Array:

- `toJSON` (read on objects; on primitives only if their prototype has one, which the lookup finds), the replacer
  function called with the holder as `this`, then the Number, String and Boolean wrappers unwrapped;
- a replacer array gives the property list (strings, numbers as strings, their wrappers; duplicates dropped);
- the gap: a number clamped to 0–10 spaces, or a string's first 10 code units;
- strings quoted by QuoteJSONString, well-formed (lone surrogates as `\udXXX`; `\b \f \n \r \t`, other controls as
  `\u00XX`, `"` and `\\` escaped);
- numbers by NumberToString, non-finite as `null`; `undefined`, functions and symbols left out of objects, `null` in
  arrays, `undefined` at the top;
- keys: `OwnPropertyKeys(o, enumerable strings)`, then `Get` of each (a getter runs);
- **cycles**: a stack (a JSArray) of the objects being serialized with the key that reached each; a repeat throws V8's
  message as its `CircularStructureMessageBuilder` makes it: `Converting circular structure to JSON`, `    --> starting
  at object with constructor 'X'`, a line `    |     property 'k' -> object with constructor 'Y'` (or `index n`) per
  step, the middle elided as `    |     ...` past V8's limit (the first and last steps kept), and `    --- property 'k'
  closes the circle`; the constructor's name read as V8 reads it (`constructor.name` when the constructor is a
  function, else `Object`).

**`JSON.parse(text, reviver)`**: a recursive-descent parser over the flattened text (V8's JsonParser), building objects
through CreateDataProperty (fast mode, transitions shared with literals; `__proto__` an ordinary key), arrays as packed
arrays, numbers through CTK-JS-003's StringToNumber of the token, strings with their escapes; then, with a reviver,
InternalizeJSONProperty bottom-up (keys in OwnPropertyKeys order; `undefined` deletes). Errors are V8's texts:
`Unexpected end of JSON input`; `Unexpected token 'c', "<context>" is not valid JSON` with V8's context (the whole text
when it is at most 20 units, else up to 10 units either side of the position with `...`); `Unexpected non-whitespace
character after JSON`; `Expected property name or '}'`; `Expected ':' after property name`; `Expected ',' or '}' after
property value`; `Expected ',' or ']' after array element`; `Expected double-quoted property name`; `Unterminated
string`; `Bad control character in string literal`; `Bad escaped character`; `No number after minus sign`; `Exponent
part is missing a number`; `Unterminated fractional number`; `Unexpected number` — each but the first two followed by
` in JSON at position n (line l column c)`. A table of bad texts compares each with node (§5).

**Collector.** Both run JavaScript (getters, `toJSON`, the replacer, the reviver) and allocate between reads of the
text: the parser keeps the flattened text as a value, reads characters by index, and keeps its position as an int32.

### 4.5 The URI functions

`encodeURIComponent`, `encodeURI`, `decodeURIComponent`, `decodeURI` (ECMA-262 §19.2.6): UTF-8 encoding of code points
with each function's unreserved set, `%XX` in upper case; decoding with UTF-8 validation (overlong forms, surrogates,
truncated sequences: `URIError: URI malformed`), reserved characters kept escaped by `decodeURI`. `URIError` joins the
error constructors; a lone surrogate in an encode is the same URIError.

### 4.6 The string methods with regular expressions

As CTK-JS-006 §5.2, step by step from ECMA-262 §22.1.3 and §22.2.6:

| Builtin | What it does |
|---|---|
| `String.prototype.match(r)`, `matchAll`, `replace`, `replaceAll`, `search`, `split` | `r` neither undefined nor null: its `@@match` (… `@@split`) method when it has one, called with the string; else the string algorithm (`replace` with a string pattern: the first occurrence; `replaceAll`: every one; `split`: CTK-JS-004's; `match`, `matchAll`, `search`: a new RegExp of `r`, then its method). `replaceAll` and `matchAll` throw `TypeError: String.prototype.replaceAll called with a non-global RegExp argument` (… `matchAll`) for a regexp (IsRegExp) without `g` in its `flags` |
| `RegExp.prototype[@@match]` | without `g`: RegExpExec; with `g`: `lastIndex = 0`, each match's string collected, an empty match advancing `lastIndex` by one (AdvanceStringIndex: no `u`) |
| `RegExp.prototype[@@replace]` | the results (all with `g`), then for each: its captures, the replacement (a function called with the match, the captures, the position and the string; or GetSubstitution: `$$`, `$&`, `` $` ``, `$'`, `$n`, `$nn`; `$<` literal, there being no named groups), concatenated in order of position |
| `RegExp.prototype[@@search]` | `lastIndex` saved, set to 0, RegExpExec, restored (SameValue); the match's `index` or -1 |
| `RegExp.prototype[@@split]` | SpeciesConstructor(rx, %RegExp%), a new regexp with the flags plus `y`, the specification's loop of sticky matches at each position, captures spliced in, the limit |
| `RegExp.prototype[@@matchAll]` | a new regexp (SpeciesConstructor) with `lastIndex` copied, then a `JSRegExpStringIterator` |
| `%RegExpStringIteratorPrototype%.next` | RegExpExec; with `g`, an empty match advances `lastIndex`; done after a failure (or after the one match without `g`) |
| `RegExp[@@species]` | a getter returning `this` |

```
class JSRegExpStringIterator extends JSObject { regexp: Object; string: String; flags: Smi; }   // bit 0 global, bit 1 done
```

What the specification makes observable stays so: `exec` read and called through RegExpExec, `lastIndex` through Get
and Set, `flags` and `constructor` read. GetSubstitution is shared by the string and the regexp forms of `replace`.

### 4.7 tjs and the whole-program lowering

No new ign op. `typeof x === 'symbol'` fuses to TypeofKind code 7 (TYPEOF_CODES); the `to_name` op's builtin returns a
Name. The new builtins enter the function table through the image's built-in objects.

## 5. Tests

- **Corpus programs** (captured under node 22.23.5; each runs whole on mid, Wasm and native in whole.test.ts, and in the
  stress suite with a collection at every allocation and the heap verified):
  - `symbols.js`: values, descriptions, the registry, symbol keys and key order, `getOwnPropertySymbols`, `typeof`, the
    conversion errors, `@@toPrimitive`, `@@hasInstance`, `@@toStringTag`, the inspector's forms;
  - `iterators.js`: for-of over arrays, strings with surrogate pairs, arguments, Maps, Sets and a user iterable, early
    exit calling `return`, spread and destructuring of iterables, `Array.from`, a replaced `Array.prototype[@@iterator]`;
  - `collections.js`: Map and Set with every kind of key (±0, NaN, strings of both widths, symbols, fast and
    dictionary-mode objects, functions, arrays), insertion, deletion, re-insertion, `clear`, `forEach` and iterators
    while mutating (across a rehash and a clear), the inspector's forms;
  - `json.js`: `stringify` with replacers, gaps, `toJSON`, wrappers, nesting, cycles (the messages), lone surrogates;
    `parse` of nested texts, a reviver, and a table of bad texts whose messages are printed;
  - `regexpstrings.js`: `match`, `matchAll`, `replace` (every `$` form, functions), `replaceAll`, `search`, `split`
    with limits and captures, sticky and global `lastIndex`, a regexp with its own `exec`;
  - `uri.js`: the four URI functions on ASCII, two-byte and astral text, and malformed input.
- The older programs that waited for this library (strings, exceptions, boilerplates, literals, construct) join
  whole.test.ts's list; conversions needs BigInt (§6) and stays reported.
- **The ladder**: cookie, semver, acorn and React compiled on mid, Wasm and native with node's output; ladder/js's
  compiled minimums raised to what passes.
- apps/js's tests in both modes; rtq-level tests only for what a corpus program cannot reach.

## 6. Left out, deliberately

| What | Why |
|---|---|
| `WeakMap`, `WeakSet`, `WeakRef`, `FinalizationRegistry` | no ladder package calls them (the census); weak tables need the collector to clear entries (CTK-JS-005's open question 5) |
| generators, async iteration (`Symbol.asyncIterator` exists; nothing uses it) | no package's run code has `function*` or `for await` (CTK-JS-006 §5.6) |
| `BigInt` | conversions.js's `BigInt(5)` only; no ladder package (CTK-JS-006 §5.7's minimal BigInt stays open) |
| `Symbol.species` for Array methods, `Symbol.unscopables` | species matters for subclasses of Array, which no package makes; unscopables for `with`, absent from strict code. `RegExp[@@species]` is built (split, matchAll) |
| `Reflect`, `Proxy` | in no probe's census of run code |
| named capture groups, the `u`, `v` and `d` flags | the engine refuses them with a named SyntaxError (CTK-JS-006 §5.1.5) |
| the inspector's preview of iterators (`[Map Entries] { … }`) | needs a read that does not advance the iterator |
| V8's fast paths for unmodified regexps | speed only (principle 2) |
| `String.prototype.normalize`, `localeCompare`, `Intl` | in no package's run code (census) |

## 7. Alternatives considered

| Decision | Alternative | Why not |
|---|---|---|
| Symbols as a `Name` subclass, keys typed `Name` | a second key type beside strings with its own lookup | descriptor arrays, dictionaries and transitions already key by an identity-compared name with a hash field; a symbol has both, so one path serves both (V8's design) |
| The identity hash in the PropertyArray's slot 0 or the dictionary's slot 4 | normalizing an object to dictionary mode at its first hash | unobservable, but every object used as a Map key would become a dictionary, which CTK-JS-007's inline caches then miss |
| — | a header field on every JSReceiver | 8 more bytes on every object for a hash few objects need |
| — | a side table keyed by address | the collector moves objects; the table would need rehashing at every collection |
| Forwarding records on rehash | tables that never compact while an iterator is live | needs to know which iterators are live; forwarding is V8's and needs nothing from the collector |
| Well-known symbols as image objects | roots | thirteen more roots in every program's fixed region; image objects cost nothing until a program names them |
| The registry as a dictionary-mode object | a NameDictionary in the runtime state | the object's dictionary operations exist and grow the table themselves |
| The array fast case of spread, guarded | always the protocol | a spread of n elements would allocate n iterator results: under the collector's stress mode, n collections |
| A recursive-descent JSON parser in rtq | parsing with the regexp engine, or in JavaScript | V8's design; the messages need the parser's positions |

## 8. Changes made while building

(Each entry names the section it changes, what is built instead, and why; superseded text above is left as written.)

1. **§4.1, own keys.** `OwnPropertyKeys(o, filter)` takes a bit set: 1 enumerable only, 2 strings, 4 symbols
   (KeysEnumerableOnly, KeysStrings, KeysSymbols in keys.rtq); for-in and `Object.keys` ask for strings, `Object.assign`
   and spread for both, `getOwnPropertySymbols` for symbols. Private symbols are never listed.
2. **§4.2, the message of a value that is not iterable.** Spread, destructuring and for-of name the value as
   ToStringForMessage shows it (`#<Object> is not iterable`); V8 names the expression's source text (`notFn is not
   iterable`), which compiled code does not have. The corpus prints only the message's end there. The Map and Set
   constructors use V8's built-in form, `number 5 is not iterable (cannot read property Symbol(Symbol.iterator))`,
   which needs no source text and is matched.
3. **§4.3, the iterator classes.** One class, `JSCollectionIterator { table; index; kind }`, for both: its map
   (MapIteratorMap or SetIteratorMap, image maps whose prototypes are the two iterator prototypes) tells which, and
   each `next` checks the map. Two classes of one layout would only double the visitors.
4. **§4.3 and §6, the iterators' preview is built.** The inspector prints `[Map Entries] { [ k, v ], … }`, `[Map
   Iterator] { … }`, `[Set Iterator] { … }` as node does: it steps a copy of the iterator (same table, index and kind),
   so the read does not advance it. The row of §6 no longer applies.
5. **§4.3 and the inspector, Symbol.toStringTag.** With symbols, an object's tag is real: getPrefix takes it (`Object
   [JSON] {}`, `Object [Array Iterator] {}`, `K [KT] {}`, `[Object: null prototype] [N] {}`), and so do the function
   and boxed-primitive bases (`[Symbol: Symbol(q)]`), as node's formatRaw reads it (a string, not an own enumerable
   property).
6. **§4.3, subclasses.** `new Map` and `new Set` ignore `new.target`: a subclass's instance gets the plain Map or Set
   map, as the Error constructors already do. No ladder package subclasses them; it joins §6.
7. **§4.3, the heap verifier.** VerifyMap and VerifyDictionary accept symbol keys; VerifyObject checks that a
   PropertyArray's slot 0 (the identity hash) is a Smi and counts fields from slot 1.
8. **§4.4, the circular message's names.** The constructor name follows V8's JSReceiver::GetConstructorName as far as
   the messages show it: a string `@@toStringTag` along the chain first, then (from the prototype on) a `constructor`
   function's name other than "" and "Object", else the class's name (`Object`, `Array`, `Function`); data properties
   only, no getter runs.
9. **§4.4, left out of JSON.** node 22's third argument of a reviver (`{ source }`, the JSON.parse source text access
   proposal) and `JSON.rawJSON` / `JSON.isRawJSON`: no package uses them. A reviver gets two arguments.
10. **§4.6, the RegExp string iterator.** Its `flags` has a third bit, 4 unicode (AdvanceStringIndex by code point
    after an empty match), besides 1 global and 2 done.
11. **§5, where the whole programs run.** CTK-JS-011's corpus programs and the five that waited for the library run in
    `test/whole-library.test.ts`, a file of its own (the list is `LIBRARY` in test/corpus.ts), not in whole.test.ts's
    list: two files run in parallel and neither grows into a long pole (tools/gate/docs/playbook-feature-tests.md §2.5).
    `CTK_JS_ENGINES` narrows its engines for tiers 0 and 1.
12. **§5 and item 11, the test files.** Superseded: once the gate ran workspace tests per file (CTK-JS-010), the long
    files were split instead. The eleven programs joined `WHOLE` (test/whole-helpers.ts), whose programs run one engine
    per file in cost-balanced shares (whole-mid-1 … 6, whole-wasm-1 … 16, whole-native-1 … 7; Wasm alone under
    TK_CHECKS), and whole-library*.ts and `LIBRARY` are gone. The interpreter's corpus loops (interp-ign-k,
    interp-wasm-k), the generic tests and the coverage count are split the same way, and stress/js-gc runs per file
    (test/stress/gc-wasm-k, gc-native-k, gc-mixed-*). The selectors are CTK_JS_WHOLE_ENGINES, CTK_JS_WHOLE_PROGRAMS,
    CTK_JS_GC_ENGINES and CTK_JS_GC_PROGRAMS. The diary's steps 10–12 have the per-file times.
