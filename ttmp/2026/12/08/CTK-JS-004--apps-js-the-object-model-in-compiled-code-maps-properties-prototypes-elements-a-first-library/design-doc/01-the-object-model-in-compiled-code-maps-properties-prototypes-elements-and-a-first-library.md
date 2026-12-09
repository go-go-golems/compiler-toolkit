---
Title: 'The object model in compiled code: maps, properties, prototypes, elements and a first library'
Ticket: CTK-JS-004
Status: active
Topics:
    - compiler
    - javascript
    - typescript
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: apps/js/src/ir.ts
      Note: The ign object ops this ticket compiles (new_object, new_array, get/set named and keyed, define_own, delete, has, instance_of, for_in_*, construct, rest_args, arguments_object, clone_object)
    - Path: apps/js/src/runtime.ts
      Note: HostRuntime.set/construct and the strict/sloppy rules compiled code reproduces
    - Path: apps/js/src/rtq/heap.ts
      Note: The tagging and the object header that CTK-JS-003 extends and this ticket extends again
ExternalSources: []
Summary: "CTK-JS-004's design: fast-mode objects (maps with descriptor arrays, in-object and out-of-object fields, transitions), dictionary mode kept from CTK-JS-003, prototypes and lookup, native accessors and accessor pairs, elements (packed, holey, dictionary) and arrays, construction and the function prototype, literals lowered to stores, for-in and key order, the console inspector, and a first library written in rtq."
LastUpdated: 2026-12-08T22:30:00-05:00
WhatFor: "The design of CTK-JS-004, written before its code; it refines CTK-JS-002 design-doc/01 §3.1 and CTK-JS-003's design-doc/01 §5.5."
WhenToUse: "Before building or reviewing objects, arrays, prototypes or the library in compiled JavaScript."
---

# The object model in compiled code: maps, properties, prototypes, elements and a first library

## 1. Purpose and the user's request

After CTK-JS-003, compiled code has strings, functions, contexts, exceptions, output, and objects whose properties live
in a hash table. This ticket gives compiled code the rest of JavaScript's object model in the shape V8 uses (the
milestone 1 guide's step 6): objects whose layout is described by a **map** shared among objects built the same way,
properties stored at fixed offsets, **transitions** from map to map as properties are added, **prototypes**,
**elements** (the integer-indexed part of an object) and arrays, and the first part of the library that real programs
call: `Object`, `Array.prototype`, `Math`, `Function.prototype.apply` and `bind`.

The user's request, 2026-12-08: "can we compile ign tough?", "exactly, lower ign into mid and then generate native
code / wasm", "how would you break this into tickets?", then "ok, create the tickets and their design docs, and then
send off agents to build them (and have them keep diaries and all)", and "we don't care about timing for any of this
work, only once significantly bigger packages start working". So the fast representation is built because it is the
representation CTK-JS-007's inline caches and later the optimizing tier need, not for speed now; where a V8 mechanism
exists only for speed (field representations, slack tracking, descriptor sharing, enum caches), it is named and left
out.

This document refines the shared architecture (CTK-JS-002 design-doc/01, "Compiling all of ign") §3.1 and §3.7, and
builds on CTK-JS-003's design (its design-doc/01), whose §5.5 introduced dictionary-mode objects. It agrees with both
except where §12 proposes a change.

## 2. Where this starts

From CTK-JS-003: the heap of rtq classes and the startup image (CTK-JS-003 §5.1), names, strings with an array-index bit in
their hash field (§5.2.3), `JSReceiver.properties` (@8) and `JSObject.elements` (@16), the NameDictionary, the
`GetProperty`/`SetProperty`/`DefineOwnProperty`/`DeleteProperty`/`HasProperty` builtins with one case per receiver
kind, `new_object` in dictionary mode, functions (`SharedFunctionInfo`, `JSFunction`), the global object in dictionary
mode, the built-in table of the image builder, exceptions (the `exception` sentinel, `ThrowTypeError`), `console.log`
for primitives, and whole programs. From CTK-JS-001: ign's ops for literals (whatever form CTK-JS-001 gives the boilerplate
contents it recovers from the source), and for `arguments` and classes where it translates them.

## 3. Problem and evidence

### 3.1 The corpus

Nine corpus programs need this ticket and nothing later (CTK-JS-003's §3.1 classified all 25): closures, text, bits,
machine, arrays, objects, shapes, forin, strict. What they exercise, by reading them:

| Program | Object-model features |
|---|---|
| arrays | growth by `push` and by assignment past the end, arrays of arrays, a hole (`holes[3] = 'd'`, `holes[1]`, `1 in holes`), `cut.length = 4`, `join` |
| shapes | the same properties added in different orders, a constructor with `this.x =`, a method on `Vec.prototype`, `delete`, a property added later, for-in over own and inherited keys, `Vec.prototype.dot.call(…)` |
| forin | `Object.create(base)`, keys deleted and added during for-in, for-in over `null`, `undefined` and a string |
| strict | `arguments` (unmapped), rest parameters, `delete` in strict code, printing `{ b: 2 }` |
| objects, closures, text, bits, machine | arrays built by `push` and indexed, objects built by assignment, `join`, `charAt`, string indexing |

### 3.2 fast-deep-equal and the bundles

The ticket's index names fast-deep-equal compiled natively. Its source (node_modules/fast-deep-equal/index.js, 1177
bytes) and its probe driver need: `Array.isArray`, `a.constructor` (read through the prototype), `Object.keys`,
`Object.prototype.hasOwnProperty.call`, `a.valueOf !== Object.prototype.valueOf`, `a.toString`, and for its two
special cases `new Date(0)` with `valueOf` and a regular-expression literal with `source` and `flags` — but no
matching. The library census (CTK-JS-007's `sources/census/deep-equal.json`) agrees: `Array.isArray` 7, `Object.keys` 6,
`Date.prototype.valueOf` 2, `new Date` 2. Its `RegExp.prototype.toString` 2 is an artifact of the census: it replaces
the global `RegExp` by a counting proxy, so the library's `a.constructor === RegExp` is false under the census and
fast-deep-equal falls through to comparing `toString()`s; run normally, it reads `source` and `flags`.

Every esbuild bundle starts with `var __getOwnPropNames = Object.getOwnPropertyNames;` and an object literal whose one
method is named by a string key (`"path/to/module.js"(exports, module) { … }`), so `Object.getOwnPropertyNames`, method
definitions under string keys and `define_own_keyed {set_name}` are needed by every ladder package.

The census of the other probes, for the parts of the library this ticket builds (counts are calls during the probe):
acorn `Object.keys` 22, `Object.hasOwn` 20, `Object.create` 4, `Object.defineProperties` 1, `Array.isArray` 43,
`Array.prototype.filter` 44, `map` 28, `join` 28, `push` 21, `indexOf` 6, `pop` 5; React `push` 22, `splice` 5,
`Array.isArray` 3, `Object.assign` 2, `Object.freeze` 2, `Object.defineProperty` 2, `hasOwnProperty` 16, `Math.clz32`
16; semver `join` 249, `map` 14, `filter` 2, `sort` 1. acorn defines accessor properties: `prototypeAccessors.inFunction.get =
function () {…}` then `Object.defineProperties(Parser.prototype, prototypeAccessors)` (acorn.js line 619 onward), so
getters on prototypes are needed by CTK-JS-006's done-when, and belong to this ticket's object model.

### 3.3 node's inspector

`console.log` of an object or array is node's `util.inspect`. Under node 22.23.5:

```
console.log([0, 7, 14, …16 numbers])   →   [\n   0,  7, 14,  5, 12,  3,\n  10,  1,  8, 15,  6, 13,\n   4, 11,  2,  9\n]
console.log([1,,3], {a:{b:{c:{d:1}}}}, Object.create(null))   →   [ 1, <1 empty item>, 3 ] { a: { b: { c: [Object] } } } [Object: null prototype] {}
console.log(new Vec(1), {get g(){return 1}}, {"a-b":1, 7:2}, [function f(){}], ["it's"])
                                       →   Vec { x: 1 } { g: [Getter] } { '7': 2, 'a-b': 1 } [ [Function: f] ] [ "it's" ]
const o = {}; o.self = o; console.log(o)   →   <ref *1> { self: [Circular *1] }
```

An array of more than six short numbers is printed in aligned columns (node's `groupArrayElements`), and a line longer
than 80 columns breaks into one entry per line. The corpus prints objects and arrays (strict.js `{ b: 2 }`, and
CTK-JS-006's literals.js and conversions.js), so the inspector is part of the object model's output.

## 4. Principles

1. **V8's object model, minus what exists only for speed.** Maps, descriptor arrays, transitions, in-object and
   out-of-object fields, dictionary mode, elements kinds and the hole are V8's, because CTK-JS-007's inline caches and
   the later optimizing tier are designed against them. Field representations (Smi/Double/HeapObject), unboxed double
   fields, slack tracking, descriptor-array sharing, the enum cache, the descriptor lookup cache and Smi/double
   elements kinds are left out; each can be added later without changing the object header.
2. **Every property operation has one generic path**, written in rtq from the specification's abstract operations
   (OrdinaryGet, OrdinarySet, OrdinaryDefineOwnProperty, OrdinaryDelete, OrdinaryHasProperty, OrdinaryOwnPropertyKeys),
   with the fast and dictionary representations as cases inside it. Compiled code calls the generic path; CTK-JS-007's
   inline caches add fast paths in front of it.
3. **The library is rtq** (§6.1 gives the decision and the alternative).
4. **One description of layouts.** As in CTK-JS-003: rtq classes generate offsets, sizes, maps, accessors and the
   collector's visitors.
5. **The interpreter and node are the references**: every program's output against node; the object builtins against
   the host on generated inputs.

## 5. Interfaces

Offsets are in bytes, for CTK-038's i64 tagging (a tagged field is 8 bytes). `Object` is any tagged value.

### 5.1 Maps

```
class Map extends HeapObject {
  instanceType: int32;               // @8
  instanceSize: int32;               // @12  bytes, including in-object properties; 0 for variable-sized classes
  bitField: int32;                   // @16  0 callable, 1 constructor, 2 dictionary map, 3 extensible, 4 prototype map,
                                     //      5 deprecated (a map replaced by delete or freeze; never reached by new objects)
  bitField2: int32;                  // @20  bits 0–3 elements kind (§5.5); bits 8–15 in-object property count
  prototype: JSReceiver | Null;      // @24
  ownDescriptors: int32;             // @32  number of descriptors that belong to this map
  unusedFields: int32;               // @36  free in-object slots, or free slots at the end of the property array
  descriptors: DescriptorArray;      // @40  empty_descriptor_array for dictionary maps
  transitions: Map | TransitionArray | Undefined;   // @48
  backPointer: Map | Undefined;      // @56  the map this one was reached from by one transition
  prototypeInfo: PrototypeInfo | Undefined;         // @64  for maps of objects used as prototypes (§5.4)
}                                    // 72 bytes
```

The first five fields are CTK-JS-003's map (its padding at @20 becomes `bitField2`). A *root map* has no back pointer: the
initial map of a constructor, the map of `{}`, the root maps of object literals by in-object count, the array maps per
elements kind, and the maps of built-in objects. A map whose `bitField` has "dictionary map" describes an object whose
properties are a NameDictionary (CTK-JS-003); its descriptors are empty and it has no transitions.

### 5.2 Properties in fast mode

**Descriptor arrays.** A `DescriptorArray` lists a map's own properties in the order they were added:

```
class DescriptorArray extends FixedArray {}
// objects[0]: number of descriptors (Smi); then for each descriptor i: objects[1 + 3i] key (a Name),
// objects[2 + 3i] details (Smi), objects[3 + 3i] value (for a constant descriptor) or the_hole (for a field)
```

Details, a Smi: bits 0–2 the attributes (1 read-only, 2 not enumerable, 4 not configurable, CTK-JS-003's encoding), bit 3
the kind (0 data, 1 accessor), bit 4 the location (0 *field*: the value is stored in the object; 1 *descriptor*: the
value is the descriptor's own, used for accessors), bits 8–23 the field index. Each map has its own descriptor array
(V8 shares one among the maps of a transition chain; left out, principle 1). Lookup is a linear scan of the first
`ownDescriptors` entries, comparing keys by pointer (names are internalized or symbols).

**Fields.** A JSObject has `inObjectProperties` slots after its 24-byte header (`map`, `properties`, `elements`); field
index f < in-object count is at offset 24 + 8f. Field indices past it are in the *property array*:

```
class PropertyArray extends FixedArrayBase { hash: int32; objects[length]: Object; }   // length @8, hash @12, slots @16
```

The property array grows by 3 slots at a time (V8's `kFieldsAdded`). Every field holds a tagged value (no unboxed
doubles: a double stored in a field is a HeapNumber, and a store of a new double stores a new HeapNumber, so a
HeapNumber is never mutated).

**The `properties` field** of a JSReceiver therefore holds one of: `empty_fixed_array` (no out-of-object fields, no
identity hash), a Smi (no out-of-object fields; the Smi is the identity hash), a PropertyArray (whose `hash` field holds
the identity hash), or a NameDictionary (dictionary mode; its slot 4 holds the identity hash). This is V8's encoding;
CTK-JS-006's `Map` and `Set` read the identity hash through it, never an address, because CTK-JS-005's collector moves
objects.

**Transitions.** Adding a property to an object in fast mode looks for a transition from its map by the key and the
attributes: `transitions` is `undefined` (none), a Map (one *simple* transition, whose key and attributes are the target
map's last descriptor), or a TransitionArray (a FixedArray of (key, attributes Smi, target map) triples, searched
linearly). When there is none, `CopyAddDescriptor` makes a new map: a copy of the descriptors plus the new one, the
field index the next free one, `unusedFields` adjusted, `backPointer` the old map, and records the transition. Objects
built by the same sequence of additions therefore share maps, which is what `%HaveSameMap` tests in node (the roadmap's
check for step 6; open question 1).

**Normalization.** An object goes to dictionary mode when: a property other than the last added is deleted (deleting
the last one moves the object back to its map's back pointer, as V8 does); it would get more than 128 out-of-object
fields; its prototype is set with `Object.setPrototypeOf` on an object with own properties; or `Object.create(null)`
made it. `NormalizeProperties` copies every field into a new NameDictionary in descriptor order (so that the
enumeration indices keep insertion order) and gives the object a fresh dictionary map with the same prototype and
elements kind.

**Accessors.** A property of kind accessor holds, as its descriptor value, either an `AccessorPair` (a getter and a
setter, each a callable or `undefined`, as `get x() {}` and `Object.defineProperty` make) or an `AccessorInfo`, a
*native accessor*: a Smi id dispatched by one rtq builtin, used where V8 uses one:

```
class AccessorPair extends HeapObject { getter: Object; setter: Object; }      // @8, @16
class AccessorInfo extends HeapObject { id: Smi; }                             // @8
```

| Native accessor | On | Replaces |
|---|---|---|
| `FunctionName`, `FunctionLength` | every function map | CTK-JS-003's hard-wired case in `GetProperty` |
| `FunctionPrototype` | maps of functions that are constructors | the lazily created `prototype` (§5.4) |
| `ArrayLength` | array maps | the `length` field (§5.5), with its truncating setter |
| `StringWrapperLength` | the String wrapper map | — |

### 5.3 Objects, constructors and literals

```
class JSObject extends JSReceiver { elements: FixedArrayBase; }        // CTK-JS-003's; in-object slots follow @24
class JSFunction extends JSObject {
  shared: SharedFunctionInfo;   // @24
  context: Context;             // @32
  code: int32;                  // @40
  prototypeOrInitialMap: Object;// @48  the_hole, the `prototype` object, or the initial map (whose prototype is it)
}                               // 56 bytes (CTK-JS-003's 48 plus one field)
class JSPrimitiveWrapper extends JSObject { value: Object; }           // @24: new String("a"), Object(1), sloppy receivers
class JSArgumentsObject extends JSObject {}                            // `length` is its first in-object field
class JSBoundFunction extends JSObject { target: JSReceiver; boundThis: Object; boundArguments: FixedArray; }
class JSDate extends JSObject { value: Object; }                       // the time value (a Number)
class JSRegExp extends JSObject { data: Object; source: String; flags: Smi; }   // lastIndex is its first in-object field
```

`SharedFunctionInfo` gains `expectedProperties: Smi` (the number of distinct `this.x =` stores in the function's ign,
counted at compile time; V8 estimates the same thing in its parser) and `kind` bits in `flags` (normal, arrow,
method, class constructor: whether the function is a constructor).

**Plain objects.** `new_object` allocates with the `{}` map: four in-object slots, prototype `Object.prototype` (the
`Object` function's initial map), as V8. `{ __proto__: null }` gets a dictionary map with a `null` prototype.

**Literals.** An object or array literal is lowered to the operations the specification defines it by: allocate,
then define each property in order (CreateDataPropertyOrThrow), with nested literals built first. So `{ a: 1, b: 'two',
c: n }` becomes `AllocateObjectWithInObject(3)` and three `define_own`s; the transitions found on the first execution
are reused afterwards. tjs construction expands ign's literal op (CTK-JS-001's representation of the recovered
boilerplate) into these ops; the object gets a root map with max(4, number of properties) in-object slots (root maps
cached by count, up to 32). V8 instead copies a prebuilt *boilerplate* object (§6.3).

**Construction.** `construct(ctor, newTarget, args…)`:

1. If `ctor` is not a constructor (`bitField` bit 1): `TypeError: x is not a constructor`.
2. A built-in constructor (`Object`, `Array`, `Error`, `Date`, `RegExp`, and CTK-JS-006's) is called through the table
   with `newTarget`, and allocates for itself.
3. A compiled function: get `newTarget`'s initial map (`GetDerivedMap`: if `prototypeOrInitialMap` holds a map, that
   map; otherwise read `prototype`, make a root map whose prototype it is (an object) or `Object.prototype` (not an
   object), with `expectedProperties` in-object slots, and store it), allocate the receiver with it, call `ctor` with
   the receiver and `newTarget`, and return the result if it is an object, else the receiver — the rule
   `HostRuntime.construct` gets from `Reflect.construct`, and the reason an int32 function must not answer `new`
   (construct.js).

**The prototype of a function** is created on first read of `prototype` (the native accessor `FunctionPrototype`): a
plain object with a non-enumerable `constructor` pointing back, stored in `prototypeOrInitialMap`. Writing `F.prototype
= o` stores `o` there and drops any initial map.

**Classes and `super`** compile when CTK-JS-001 translates them (its index: "classes and super … as the ladder needs
them"): a class constructor is a function of kind "class constructor" (calling it without `new` throws), methods are
non-enumerable properties of its prototype, and `super.m` reads from the home object's prototype. The census found no
class syntax in any probe's run code (CTK-JS-007's `sources/census/*-syntax.txt`; acorn's matches are inside strings),
so this ticket builds what the corpus and ladder need and no more (open question 4).

### 5.4 Prototypes and lookup

`GetProperty(receiver, key)` (CTK-JS-003's builtin) gains the fast case: for a JSObject in fast mode, scan its map's
descriptors; a field is loaded from the in-object slot or the property array, a constant or native accessor is
dispatched, an `AccessorPair`'s getter is called with the original receiver. A miss continues on `map.prototype`,
whose own lookup may be fast or dictionary. Integer-indexed keys (a Smi, an integral HeapNumber below 2^32 - 1, or a
string whose hash field has the array-index bit) go to the elements (§5.5) of each object on the chain instead.

A *prototype map* (bitField bit 4) is the map of an object that some other map uses as its prototype; V8 gives such
objects their own map so that changes to a prototype do not disturb the transition trees of ordinary objects. Here the
bit is recorded when a map's prototype is set, and `prototypeInfo` holds a `PrototypeInfo`:

```
class PrototypeInfo extends HeapObject { objectCreateMap: Map | Undefined; validityCell: Object; }   // @8, @16
```

`objectCreateMap` is the root map of objects made by `Object.create(thisPrototype)` (so they share maps), and
`validityCell` is unused until CTK-JS-007, whose prototype-chain inline caches are invalidated through it.

`instance_of(o, C)`: `C` not callable throws `TypeError`; a `JSBoundFunction` uses its target; otherwise
OrdinaryHasInstance walks `o`'s prototype chain looking for `C.prototype`. (`Symbol.hasInstance` is consulted from
CTK-JS-006 on.)

### 5.5 Elements and arrays

**Elements kinds** (bitField2 bits 0–3):

| Kind | Elements store | Meaning |
|---|---|---|
| `PACKED_ELEMENTS` (0) | FixedArray | indices 0 to length - 1 all present |
| `HOLEY_ELEMENTS` (1) | FixedArray with `the_hole` | some indices absent; a hole reads through the prototype chain |
| `DICTIONARY_ELEMENTS` (2) | NumberDictionary | sparse, or with non-default attributes (frozen, defineProperty) |
| `SLOPPY_ARGUMENTS_ELEMENTS` (3) | reserved for mapped `arguments` (open question 3) | |

Transitions between kinds go only toward more general ones (packed to holey to dictionary), each a map transition
under a reserved key (`elements_transition_symbol`, a root symbol). V8's Smi and double kinds exist for unboxed speed
and are left out (principle 1).

**NumberDictionary** is CTK-JS-003's NameDictionary's structure with Number keys (indices as Smis or HeapNumbers) and the
same details; its header slot 4 (the identity hash in a NameDictionary) holds the largest index plus one, as V8's
`requires_slow_elements`/max-number-key slot does.

**Arrays.**

```
class JSArray extends JSObject { length: Number; }    // @24; 32 bytes, no other in-object slots
```

`length` is a field of the array; the map's descriptor for `length` is the native accessor `ArrayLength` (writable,
not enumerable, not configurable), so lookup and `Object.getOwnPropertyNames` see it and stores go through its setter,
which truncates (deleting elements from the end) or extends. A store at index `i`:

- `i < capacity`: store; a store past `length` sets `length = i + 1`, and the kind becomes holey if `i > length`;
- `i >= capacity` and `i - capacity < 1024` (V8's `kMaxGap`): grow to `n + n/2 + 16` with `n = i + 1`, the length
  the store needs (V8 applies `JSObject::NewElementsCapacity` to `index + 1`, not to the old capacity: from
  `a = []`, `a[100] = 1` grows the capacity to 167, which holds index 100; growing from the old capacity would give 16
  and store outside the backing store), then as above;
- otherwise, or when the array would need more than 2^28 slots: normalize the elements to a NumberDictionary.

`new_array` allocates with the packed array map and a capacity of 0 (`empty_fixed_array`); array literals allocate the
exact capacity. Array-index keys go to elements on every JSObject, not only arrays (`o[7] = 'seven'` is an element; the
inspector then prints `{ '7': 'seven' }`).

**Arguments and rest.** `rest_args {from}` copies the tail of the caller's argument area into a new packed array.
`arguments_object` (strict code) makes an unmapped `JSArgumentsObject`: elements a copy of all arguments, an own
`length` field, `callee` an accessor that throws (the specification's %ThrowTypeError%), `Symbol.iterator` added by
CTK-JS-006. Both read the area CTK-JS-002's calling convention passes (`argc`, `argv`).

### 5.6 Keyed access, for-in and key order

`GetKeyed(o, k)`, `SetKeyed`, `DefineOwnKeyed {set_name}`, `HasProperty`, `DeleteProperty` classify `k` once: an
integer index goes to elements; anything else becomes a property key by ToPropertyKey (CTK-JS-003) and goes to the named
path. `set_name` gives an anonymous function defined under a computed key its `name` by defining an own `name` data
property (SetFunctionName), which shadows the native accessor.

**Key order** (OrdinaryOwnPropertyKeys): integer indices ascending, then string keys in the order they were added, then
symbols in the order they were added. For a fast-mode object, the elements' present indices then the descriptors in
order; for a dictionary, its entries sorted by enumeration index. `Object.keys`, `for-in`, `Object.assign`,
`JSON.stringify` (CTK-JS-006) and the inspector all use this one builtin, `OwnPropertyKeys(o, filter)`.

**for-in.** `for_in_keys(o)` returns a FixedArray: `o`'s own enumerable string keys, then each prototype's that are not
shadowed by a key already listed, in order (for `null` and `undefined`, an empty array; a string's indices for a
string). `for_in_next(o, i, keys)` returns the key if `HasProperty(o, key)` still holds and `undefined` otherwise, the
interpreter's eval exactly; `for_in_length`, `for_in_continue` and `for_in_step` are plain Smi operations. V8's enum
cache, which skips the `HasProperty` test when the receiver's map is unchanged, is left out (principle 1).

### 5.7 The global object and the built-in objects

The global object stays as CTK-JS-003 built it, in dictionary mode (V8's is too). The built-in prototypes and
constructors (`Object.prototype`, `Function.prototype`, `Array.prototype`, `String.prototype`, `Number.prototype`,
`Boolean.prototype`, the error prototypes, `Date.prototype`, `RegExp.prototype`) become fast-mode objects in the image,
built by the image builder through the same descriptor format, with non-enumerable methods (the specification's
attributes for built-in properties: writable, configurable, not enumerable). Compiled code refers to them by their
image addresses, as constants; the image builder exports those addresses to TypeScript in `ROOTS`, which is how
compiled code finds the global object and the built-in prototypes (the architecture's open question).

### 5.8 The first library

Each is an rtq builtin with the uniform JavaScript signature, registered in the image builder's built-in table
(CTK-JS-003 §5.5), and each follows the specification's algorithm step by step, with the observable order of `Get`,
`HasProperty` and calls kept (a test compares the order of accessor calls with node's, §7).

| Object | Functions |
|---|---|
| `Object` | `Object()`, `keys`, `values`, `entries`, `assign`, `create`, `freeze`, `isFrozen`, `seal`, `isSealed`, `preventExtensions`, `isExtensible`, `getPrototypeOf`, `setPrototypeOf`, `getOwnPropertyNames`, `getOwnPropertyDescriptor`, `defineProperty`, `defineProperties`, `hasOwn`, `is`, `fromEntries` (arrays of pairs only until CTK-JS-006's iterators) |
| `Object.prototype` | CTK-JS-003's, plus `constructor`, `toLocaleString`, `__proto__` (accessor) |
| `Function.prototype` | `apply` (array-like arguments), `bind` (makes a `JSBoundFunction`), CTK-JS-003's `call` and `toString` |
| `Array` | `Array()`/`new Array(n)` (`RangeError: Invalid array length`), `isArray`, `of` |
| `Array.prototype` | `push`, `pop`, `shift`, `unshift`, `slice`, `splice`, `concat` (without `Symbol.isConcatSpreadable` until CTK-JS-006), `join`, `toString`, `reverse`, `indexOf`, `lastIndexOf`, `includes`, `forEach`, `map`, `filter`, `reduce`, `reduceRight`, `some`, `every`, `find`, `findIndex`, `findLast`, `findLastIndex`, `fill`, `sort` (stable: a merge sort, which gives the same order as V8's TimSort for every consistent comparator), `flat`, `flatMap`, `at` |
| `String.prototype` | `split` with a string or `undefined` separator (the regular-expression case is CTK-JS-006's) |
| `Math` | the constants; `abs`, `floor`, `ceil`, `round`, `trunc`, `sign`, `min`, `max`, `sqrt`, `fround`, `imul`, `clz32`, `hypot`, `pow`; `log`, `log2`, `log10`, `exp`, `expm1`, `log1p`, `sin`, `cos`, `tan`, `asin`, `acos`, `atan`, `atan2`, `sinh`, `cosh`, `tanh`, `cbrt` ported from V8's `src/base/ieee754.cc` (fdlibm), so that results agree with node to the bit; `random` (V8's xorshift128+ with a fixed seed: deterministic, and different from node, whose seed is random) |
| `Date` | `new Date()`, `new Date(number)`, `Date.now()`, `valueOf`, `getTime` (the time value only: no parsing, no fields, no time zones; open question 5) |
| `RegExp` | the `regexp` op and `new RegExp(pattern, flags)` make a `JSRegExp` (flags validated, `lastIndex` 0); `RegExp.prototype` getters `source`, `flags`, `global`, `ignoreCase`, `multiline`, `dotAll`, `unicode`, `sticky`, `hasIndices`; `toString`. Matching is CTK-JS-006's |
| errors | error objects become fast-mode objects with an error map; `Error.prototype.toString` unchanged |

`Date.now()` adds WASI's `clock_time_get` to the host interface (CTK-JS-003 §5.8), its only addition in this ticket.

**The inspector.** `console.log` of an object (and `%o`, `%O`, `%j` — `%j` needs CTK-JS-006's JSON) is node 22.23.5's
`util.inspect` with its default options (depth 2, `breakLength` 80, `compact` 3), ported to rtq function by function
from `lib/internal/util/inspect.js`: `formatValue`, `formatRaw` for plain objects, arrays (holes as `<n empty items>`,
extra non-index keys), functions with properties, class instances (`Vec { x: 1 }`, the constructor's name found as
node does, through the prototype's `constructor`), null-prototype objects, boxed primitives, dates (as their ISO
string: open question 5) and regular expressions (`/a/g`); `formatPrimitive` and `strEscape` (single quotes unless the
string contains one and no double quote); `[Getter]`, `[Setter]`, `[Getter/Setter]`; `[Object]` and `[Array]` past the
depth; circular references (`<ref *1>` and `[Circular *1]`); `reduceToSingleString` and `groupArrayElements`
(aligned columns for more than six short entries). Map and Set formatting comes with CTK-JS-006. The port's tests are
the outputs of §3.3 and a table of 60 values printed by node (§7).

### 5.9 tjs ops added by this ticket

| tjs op | From ign | Lowered to |
|---|---|---|
| `new_array`, `create_literal` (expanded), `allocate_object {in_object}` | `new_array`, CTK-JS-001's literal ops | builtins `AllocateJSArray`, `AllocateJSObjectFromMap` |
| `construct`, `instance_of` | `construct`, `instance_of` | builtins `Construct`, `InstanceOf` |
| `clone_object` | `clone_object` | builtin `CloneObject` (CopyDataProperties) |
| `for_in_keys`, `for_in_next` and the three Smi ops | `for_in_*` | builtins `ForInEnumerate`, `ForInNext`; Smi arithmetic inline |
| `rest_args {from}`, `arguments_object` | the same | builtins reading CTK-JS-002's argument area |

`load_named`, `store_named`, `load_keyed`, `store_keyed`, `define_own`, `delete_property` and `has_property` keep
CTK-JS-003's lowering to the generic builtins; only the builtins grow. Every store into an object that may be in the
image goes through CTK-JS-005's write barrier, which this ticket marks: each store builtin calls the rtq macro
`StoreTaggedField(object, offset, value)`, which CTK-JS-005 fills in.

## 6. Alternatives considered

### 6.1 The library: rtq or self-hosted JavaScript

*Self-hosted JavaScript* means library functions written in JavaScript and compiled by this pipeline, as V8 once wrote
its natives (and as SpiderMonkey and JavaScriptCore still write parts of theirs). It is attractive for spec-heavy,
higher-order functions (`Array.prototype.map` calls back into JavaScript on every element) and for large algorithms
that node already has in JavaScript (`util.inspect`). The decision is **rtq for the whole library**, for four reasons:

1. **Observability.** A self-hosted `map` that calls `arr.push` or reads `Array.prototype` can be changed by the
   program that monkeypatches them; V8's old natives needed private intrinsics for every such step, which are rtq
   functions anyway. rtq code calls only what it names.
2. **The front end.** Our only front end is node's bytecode, captured by running a program (CTK-038's capture). A
   self-hosted library would need a build step that runs the pinned node with `--no-lazy` over the library's source
   and commits the listing, and every library change would need that node — CTK-038's tests run without it today.
3. **Calling JavaScript from rtq is cheap to provide**: `Call(callable, receiver, args…)` is one rtq macro over the
   uniform signature (CTK-JS-002), so higher-order builtins in rtq are loops with a call in them, as in Torque.
4. **V8 moved the other way**, from self-hosted JavaScript to Torque and CSA, for the first and second reasons and for
   speed.

The cost is the size of the port, largest for the inspector. The alternative stays open for the inspector alone: if
its rtq port grows past the subset of §5.8, a trimmed copy of node's `inspect.js` compiled by this pipeline is the
fallback, with the capture step of reason 2. Step 12 (an own front end) removes reason 2 and is the time to revisit.

### 6.2 Other decisions

| Decision | Alternative | Why not |
|---|---|---|
| A descriptor array per map | V8's sharing of one array along a transition chain | sharing is a memory optimization with ownership rules (which map may append); per-map copies are simpler and correct |
| Every field tagged | V8's field representations (Smi, Double with mutable HeapNumber boxes, HeapObject) | they exist so the optimizing tier can load unboxed values; they add map deprecation and migration. Step 10 |
| Three elements kinds | V8's six fast kinds (Smi, double, object × packed, holey) | Smi and double kinds are for unboxed speed; the kind field has room for them later |
| Literals lowered to stores | V8's boilerplate copying | boilerplates need the image builder to build maps by its own code, a second implementation of transitions; the store sequence is the specification's definition and reuses the runtime's transitions |
| No enum cache, no slack tracking, no descriptor lookup cache | V8 has all three | speed only (principle 1) |
| Normalize on non-last delete | V8 does the same | — |
| Merge sort for `sort` | port V8's TimSort | identical results for consistent comparators, a quarter of the code; inconsistent comparators give engine-specific orders in node anyway |

## 7. Invariants and tests

1. **Heap invariants under `TK_CHECKS=1`**, checked after every object builtin by `VerifyObject`: the map's
   `ownDescriptors` ≤ the descriptor array's length; every field index < in-object count + property array length;
   `unusedFields` consistent; elements kind matches the store (no hole in a packed store, a NumberDictionary for the
   dictionary kind); an array's `length` ≥ every element index + 1; a deprecated map is never the map of a new object.
2. **Builtins against the host**: `Object.keys`, `Object.getOwnPropertyNames`, `Object.assign`, `JSON`-free
   `Array.prototype` functions and `Math` on generated inputs, compared with the host's results by the rtq harness;
   `Math` functions on 10^5 seeded doubles each, bit for bit.
3. **The order of observable operations**: objects with getters and proxies-free accessors that log their reads,
   passed to `Object.assign`, `Array.prototype.map`, `concat`, `join` and for-in, printed by a corpus program whose
   output node gives.
4. **Maps**: a test program built with `--allow-natives-syntax` under node prints `%HaveSameMap` for pairs of objects
   (same property order, different order, after delete, from the same constructor); the compiled program prints the
   result of the same comparisons made by a test-only builtin `%HaveSameMap` (open question 1).
5. **Whole programs against node** on mid's interpreter, Wasm and native code (AArch64 in the gate).
6. **The inspector**: a corpus program that prints 60 values (§5.8's kinds, nested and long), compared with node.

## 8. Phases, in build order

- **A. Maps and fast properties.** The map's new fields; descriptor arrays, property arrays, transitions,
  `CopyAddDescriptor`; `new_object` in fast mode; GetProperty/SetProperty/DefineOwnProperty fast cases; normalization
  and delete. Gate: objects.js; the `%HaveSameMap` test.
- **B. Accessors and functions.** AccessorPair, AccessorInfo and the native accessors (removing CTK-JS-003's special
  case); the function prototype and `construct`; `instance_of`; `Function.prototype.apply` and `bind`. Gate: shapes.js.
- **C. Elements and arrays.** The kinds, FixedArray and NumberDictionary elements, `JSArray`, growth, the `length`
  accessor, keyed access, `rest_args`, `arguments_object`. Gate: arrays.js, strict.js, machine.js.
- **D. Keys, for-in, literals.** `OwnPropertyKeys`, `for_in_*`, `clone_object`, literals expanded from CTK-JS-001's
  representation. Gate: forin.js.
- **E. The library and the inspector.** §5.8. Gate: closures, text, bits; the inspector program; fast-deep-equal.

## 9. Done when

The index says: the whole corpus compiles; fast-deep-equal runs compiled, natively, with node's output. Made concrete:

- **Every corpus program compiles whole** (every function translates to tjs and the module builds) on every engine.
- **These print exactly their `.stdout`** on mid's interpreter, Wasm under node and native x86-64 (AArch64 in the
  gate), besides CTK-JS-003's twelve: closures, text, bits, machine, arrays, objects, shapes, forin, strict. The other
  four (strings, literals, construct, conversions) compile and run but need CTK-JS-006's library (`JSON.stringify`,
  regular-expression matching, `Set`, iteration and spread, `Symbol`, `BigInt`); their `--check` failure is reported,
  not gated, until CTK-JS-006.
- **fast-deep-equal**, as CTK-JS-001's ladder bundles it with its driver, compiled whole, prints node's output natively on
  x86-64 (and on Wasm and mid's interpreter).
- The corpus programs of §7.3, §7.4 and §7.6 are added (captured with node 22.23.5) and pass.
- apps/js's tests pass in both modes; `npm run gate -- checkpoint --base <the commit the branch started from>` passes at the ticket's milestone (`npm run gate -- test --base …` while working, AGENTS.md), and the coordinator's `npm run gate -- pr` on the pull request's final tree.

## 10. Open questions

1. **`%HaveSameMap` as a check.** Map identity is not observable by JavaScript; the roadmap uses node's `%HaveSameMap`
   to compare our maps with V8's. Our maps follow V8's rules only where §5.2 says so (literals do not use V8's
   boilerplate maps; constructors have no slack), so some pairs will differ from node. Proposed: the test prints only
   pairs where both engines' rules agree, and lists the others as expected differences.
2. **The 128-field limit and 32 literal root maps** are V8-like numbers chosen without measurement; revisit when
   CTK-JS-007 measures.
3. **Mapped `arguments`** (sloppy functions that read `arguments` and have simple parameters): CTK-JS-001 translates them
   for the interpreter if the ladder needs them. None of the probes' run code is sloppy (React, acorn, cookie and
   picomatch are strict modules, ms and semver do not use `arguments` in run code). The elements kind is reserved; the
   design is V8's (`SloppyArgumentsElements` holding the context and the mapped slots) when a program needs it.
4. **Classes, `super`, private fields, static blocks**: compiled as CTK-JS-001 translates them; the ladder's run code
   uses none (census). A program that does is reported by `--stats`.
5. **Date beyond the time value**: `toString`, `toISOString` (the inspector prints dates by it), fields and parsing
   need time zones and a calendar algorithm; deferred until a package needs them, with the clock as the only host
   import.
6. **Freezing arrays**: V8 has frozen elements kinds; here a frozen array's elements become a NumberDictionary with
   read-only attributes. Correct, slower; revisit with ICs.

## 11. What this ticket hands to the next ones

- To **CTK-JS-005**: the full set of classes (all generated visitors), the `StoreTaggedField` macro for the write
  barrier, maps that point to other maps (transitions, back pointers: cycles the collector must handle), image objects
  (built-in prototypes and their maps) that runtime transitions link to heap maps.
- To **CTK-JS-006**: `OwnPropertyKeys` (JSON.stringify's order), the identity hash's place in `properties`, symbols as
  property keys (descriptor keys are Names already), `JSRegExp` objects ready for matching, the reserved
  `Symbol.iterator` slots on arrays and arguments, `concat`'s and `instanceof`'s hooks for well-known symbols, `split`'s
  string case to extend, the inspector's hook for Map and Set.
- To **CTK-JS-007**: maps, descriptors and field indices, which a monomorphic load cache stores; the `validityCell` in
  `PrototypeInfo`; `expectedProperties`; the global dictionary, a candidate for property cells.

## 12. Changes proposed to the architecture

1. **Dictionary mode moved to CTK-JS-003** (CTK-JS-003's §12.1). This ticket keeps fast mode, transitions, elements, arrays
   and the library; it is consistent with the architecture's table once CTK-JS-003's change is accepted.
2. **The whole corpus compiles here, but four programs print node's output only after CTK-JS-006**: strings (its
   `JSON.stringify`), literals (regular expressions, spread), construct (`Set`, spread), conversions (`Symbol`,
   `BigInt`). The architecture's "the whole corpus compiles" holds; "with node's output" moves for these four to
   CTK-JS-006.
3. **BigInt has no ticket.** conversions.js calls `BigInt(5)` and prints `typeof`; nothing in CTK-JS-001 to CTK-JS-007 builds
   BigInts. Proposed: CTK-JS-006 adds a minimal BigInt beside Symbol (a heap object holding a 64-bit value: `BigInt(n)`
   for safe integers, `typeof`, `ToString`, `===`), and full BigInt arithmetic waits for a package that needs it.
4. **Minimal Date and RegExp objects here**, because fast-deep-equal's driver compares two Dates and two regular
   expressions without matching. RegExp matching stays CTK-JS-006's.

## 13. Changes made while building (2026-12-09)

The decisions above stand except where this section says otherwise; each entry names the section it changes, what is
built instead, and why. Superseded text above is left as it was written.

1. **§5.1, §5.7 the roots are immutable; mutable maps live in the image.** CTK-JS-005's card table covers only the
   image (`[allocationStart, image end)`): the roots region must never point into the heap. A map that may gain a
   transition or a PrototypeInfo at run time is therefore never a root: the `{}` map, the array maps, the closures'
   function map and every built-in object's own map are image objects (named, through `IMAGE_OBJECTS`). The roots keep
   the maps that never change: one per class with a single map (strings, FixedArray and its subclasses, the new
   `DescriptorArray`, `TransitionArray`, `PropertyArray`, `AccessorPair`, `AccessorInfo`, `PrototypeInfo`), the
   dictionary maps `ObjectMap` and `NullPrototypeObjectMap`, the global object's, and `BuiltinFunctionMap` (CTK-JS-003's
   strict function map, a dictionary map, renamed: the built-in functions'). A PrototypeInfo is never stored on a root
   map (§5.4's cache is skipped for a prototype whose map is a root). The `Map` grows to 72 bytes, so the roots no
   longer fit below 2048: the host space moves to 4096 and the image to 8192 (`LAYOUT`).
2. **§5.2 fields: offsets and allocation.** The collector visits a JSObject's words from its class's size up to its
   map's `instanceSize` (CTK-JS-005 §5.9), so in-object slots follow the class's own fields and field index f < the
   in-object count n is at `instanceSize - 8 × (n - f)` (V8's `GetInObjectPropertyOffset`), not `24 + 8f`: a subclass
   (`JSArgumentsObject`, `JSRegExp`) keeps its fields and has in-object slots after them. rtq's `new` allocates a
   class's size, so an object of a map with in-object slots is made by the extern macro `AllocateFromMap(map)`: the
   map's `instanceSize` bytes from rtq's allocation path (`Rt.allocate`), the map stored, every other word Smi zero
   (a valid tagged value for the collector; an in-object slot beyond `numberOfFields` is never read), then the class's
   fields stored by rtq. A field at an offset computed at run time is read and written by the extern macros
   `LoadTaggedField(o, offset)` and `StoreTaggedField(o, offset, v)` (§5.9's macro): the latter is the one store of a
   tagged value that rtq's lowering does not see, so CTK-JS-005's `writeBarrier` is called in its binding at the merge.
3. **§5.1 `unusedFields` → `numberOfFields`.** The map records how many of its descriptors are fields (the next
   field's index) instead of the free slots. Whether the property array must grow is decided per object by its
   length: a field index f ≥ n needs `f - n < properties.length`, else the array grows by 3 (V8's `kFieldsAdded`). Two
   objects with one map may have property arrays of different lengths (after a delete of the last property moved one
   back); both are correct.
4. **§5.2 transitions: a TransitionArray or nothing.** `Map.transitions` is `undefined` or a TransitionArray (a FixedArray
   of (key, details Smi, target map) triples); the single-transition encoding (a Map in the field) is a memory
   optimization and is left out (principle 1). An elements-kind transition has the key Smi(kind) and details -1.
5. **§5.2 accessor pairs live in dictionary mode.** Defining an accessor property (`get x() {}` in a literal,
   `Object.defineProperty`, `defineProperties`) normalizes a fast-mode object first; descriptors of fast maps hold only
   fields and the image's native accessors (AccessorInfo). V8 keeps AccessorPairs in descriptors; doing so here would
   need accessor transitions, which exist for speed. acorn's `Parser.prototype` is therefore a dictionary.
6. **§5.7 the built-in objects stay in dictionary mode** (CTK-JS-003's), each with its own image map. V8 makes them
   fast after bootstrapping; that is unobservable and speeds lookups only. The program's own prototypes
   (`Vec.prototype`) are fast.
7. **§5.2 native accessors for functions.** Closures have the image map `FunctionMap` (fast, callable, constructor)
   with three descriptors: `length` and `name` (AccessorInfo FunctionLength, FunctionName; read-only, not enumerable,
   configurable) and `prototype` (AccessorInfo FunctionPrototype; writable, not enumerable, not configurable).
   CTK-JS-003's hard-wired case in `GetOwnProperty` goes. The built-in functions (dictionary mode) get `length` and
   `name` as data properties of their dictionaries in the image. An AccessorInfo shows as a data property (its value
   read through its getter), as V8 shows its own.
8. **§5.5 element indices are Smis.** An integer index is an element when it is in [0, 2^31 - 2]; an array index from
   2^31 - 1 to 2^32 - 2 is stored as a named property (so it does not extend an array's `length`): a known difference
   from the specification, for indices no corpus program or ladder package uses. Indexed accessors and read-only
   indexed properties on prototypes are not consulted by element stores (V8's "no elements" protector assumes the
   same, and invalidates when a program defines one; here such a program would see a difference).
9. **§5.8 integrity levels are dictionary mode.** `Object.freeze`, `seal` and `preventExtensions` normalize the object
   (named properties and, when it has any, elements) and clear the map's extensible bit on a copy of the map; V8 keeps
   frozen objects fast with special transitions (`kFrozen`, `kSealed`), which exist for speed. `isFrozen`/`isSealed`
   read the attributes, so they agree either way.
10. **§5.3 function names: the listing's inferred names are empty.** V8's bytecode listing prints a function's debug
   name, which for an anonymous function is the name its parser inferred from the context (`obj.method`,
   `console.log.f`). Such a function's `name` property is `''`. Whole compilation takes a name that is identifiers
   joined by dots for an inferred one and gives the function an empty name (`jsName` in `whole.ts`). A real name with
   a dot (a computed key `['a.b']() {}`) is misread; no corpus program or ladder package has one.
11. **§5.8 the inspector prints an error as `[Name: message]`.** node prints an error's stack, whose frames compiled
   code does not have (node prints `[Error: boom]` itself for an error whose stack has no frames); an error's own
   `stack`, when a program sets one, is printed as node prints it. Symbol keys, `Symbol.toStringTag`, Map, Set, typed
   arrays and class constructors (`[class A]`) come with the tickets that add them (CTK-JS-006 for symbols and
   collections).
12. **§9, §12.2 iteration over arrays and strings comes here.** "Every corpus program compiles whole" needs the ops
   `get_iterator`, `array_from`, `call_spread` and `construct_spread`, and V8's runtime functions
   `ThrowIteratorResultNotAnObject` and `ThrowPatternAssignmentNonCoercible`. They are built without symbols
   (`runtime/iterate.rtq`): an array, an arguments object, a string (or its wrapper) and the two iterator kinds
   (`JSArrayIterator`, `JSStringIterator`, with %ArrayIteratorPrototype% and %StringIteratorPrototype% and their
   `next`) are iterable as `Symbol.iterator` would make them; anything else is a TypeError "… is not iterable".
   Array.prototype `keys`, `values` and `entries` return array iterators. CTK-JS-006 replaces `GetIterator`'s
   type switch by the `Symbol.iterator` lookup and adds Set and Map. `[...array]` reads the array by index (its
   iterator cannot have been changed without symbols).
13. **§5.8 the library's extras and limits.** Built-in objects may have accessor properties (an AccessorPair in the
   image: RegExp.prototype's getters). `Date` without `new`, with several arguments or with a string argument aborts
   ("a feature this build does not support yet"), as does `String.prototype.split` with a RegExp separator and
   console.log's `%j`, `%o`, `%O`. Math is the helper branch's (log/03-diary-math.md: V8's ieee754.cc, bit for bit).
14. **§7.4 maps.js.** The pair "delete the last property" is left out: this runtime rolls the map back to the parent
   (V8's rule), and node 22.23.5 prints `false` for it. maps.js builds no array or object literal: whole compilation
   recovers a literal's boilerplate from the source, which a parser without V8's natives syntax (`%HaveSameMap`)
   cannot read. The interpreter's `%HaveSameMap` compares the prototype, own keys in order with their attributes, and
   extensibility.

### 13.15–13.19 The integration with the regex engine and the collector, and PR #50's review (2026-12-09)

15. **§5.8, §13.13 RegExp objects on CTK-JS-006's engine.** PR #48's `runtime/regexp.rtq` is the engine (parser,
   compiler, backtracking matcher); this ticket's RegExp objects move to `runtime/regexp-object.rtq`. A JSRegExp's
   `data` is the engine's `RegExpData`, compiled by `RegExpCompile(pattern, flags)` when the object is made: a literal
   (the `regexp` op passes the flags as a string) and `RegExp(pattern, flags)` throw the engine's `SyntaxError` with
   V8's message for bad flags or a bad pattern, and also for what the engine refuses (`u`, `v`, `d`). `flags` holds
   `data.flags` (V8's bits); `source` the escaped pattern; `new RegExp(re)` takes the pattern from `re.data.source`.
   A literal is compiled at each evaluation (CTK-JS-006's design keeps a site's RegExpData in an image slot; that is a
   saving of time, left to it). `RegExp.prototype.exec` is RegExpBuiltinExec on `RegExpExecRaw` (lastIndex read with
   ToLength, used and written back with `g` and `y`; the result an array of the captures with `index`, `input` and
   `groups`, which is `undefined`: named groups are CTK-JS-006's), and `test` is RegExpExec (an own callable `exec`
   first). The string methods that take a regular expression stay CTK-JS-006's. RegExp.prototype's keys are in node
   22's order (`exec` after `constructor`; `toString`, `test`, then `unicodeSets`).
16. **CTK-JS-005's collector over the object model.** `StoreTaggedField` (§13.2) calls the collector's write barrier
   after its store. Every heap class is declared in rtq, so the collector's generated sizes and visitors cover the new
   ones (DescriptorArray, TransitionArray, PropertyArray, AccessorPair, AccessorInfo, PrototypeInfo and the JSObject
   subclasses), and a JSObject's in-object slots, from its class's size to its map's `instanceSize`, are visited as
   tagged words (`AllocateFromMap` fills them with Smi zero). The collector's image is `[LAYOUT.allocationStart, image
   end)` with the moved layout (§13.1); its descriptor sits after the roots, below the host space at 4096. The heap
   verifier's rule 4 checks a map's invariants (`VerifyMap`: descriptors, field indices, transitions, back pointer)
   and an object's (`VerifyObject`, §7.1: mode, fields, properties dictionary, elements as their kind says) in place
   of only the properties dictionary, which a fast-mode object does not have. An object must therefore be valid at
   every allocation: a packed array literal's elements are `undefined` until stored, not holes (a nested literal
   allocates while the outer one is being filled). Test harnesses with a root stack
   (`test/math-probes.ts`) set `m.gc.image` and run the root pass as `compileWhole` does.
17. **§5.5, §13.8 inherited elements are consulted** (PR #50's review). An assignment `o[i] = v` where `o` has no own
   element `i` walks the prototype chain before adding one, as the named path does: a setter (an AccessorPair element
   of a prototype) is called with the original receiver; a read-only element, or a string wrapper's character, refuses
   (TypeError in strict code); a writable data element lets the own element be added. The last sentence of §13.8 no
   longer holds. The walk costs a few loads per prototype on every store that adds an element (V8 skips it with its
   "no elements" protector, a speed-up left out).
18. **§5.5 an array's length against non-configurable elements and `writable: false`** (PR #50's review).
   `ArraySetLength` is the specification's: a shorter length deletes elements from the end and stops above the
   highest non-configurable one (the length set just above it, and the assignment fails: "Cannot delete property 'k'
   of [object Array]" in strict code, `false` from `defineProperty`); a length that is not writable refuses any other
   length. `Object.defineProperty(a, 'length', { writable: false })` normalizes the array (§13.9: attributes other than
   the defaults are dictionary mode) and sets the length entry's read-only bit; the length stays the native accessor
   (`ArrayLength`), and an AccessorInfo whose entry is read-only refuses a store before its setter runs. An element
   past a read-only length is refused (`SetElement`: "Cannot assign to read only property 'length' of object '[object
   Array]'"; `DefineDataElement`, `DefineAccessorElement`: false). A fast array's length is always writable, so the
   check is one map-bit test on that path.
