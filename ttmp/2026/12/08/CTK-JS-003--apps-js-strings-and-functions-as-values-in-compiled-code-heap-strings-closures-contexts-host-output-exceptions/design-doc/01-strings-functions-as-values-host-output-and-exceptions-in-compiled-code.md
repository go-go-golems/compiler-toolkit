---
Title: Strings, functions as values, host output and exceptions in compiled code
Ticket: CTK-JS-003
Status: active
Topics:
    - compiler
    - javascript
    - typescript
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: apps/js/src/rtq/heap.ts
      Note: The tagging and fixed objects this design extends (Name, String, Context, JSObject, JSFunction, SharedFunctionInfo)
    - Path: apps/js/src/ir.ts
      Note: The ign ops this ticket compiles (str, global_get, ctx_*, closure, get_named, call, throw, typeof, to_string)
    - Path: apps/js/src/runtime.ts
      Note: The interpreter's contexts, closures and runMain, which compiled code must reproduce
    - Path: packages/mid/src/ir.ts
      Note: exn.* ops (not used here, see 5.7), call_indirect, globals, memory.grow/copy/fill
    - Path: apps/c/src/run/wasi-host.ts
      Note: The WASI hosts reused as the host output interface on every engine
ExternalSources: []
Summary: "CTK-JS-003's design: heap strings (one-byte and two-byte sequential, cons strings flattened on read, hashed and internalized), number-to-string (Ryu) and string-to-number, dictionary-mode objects for the built-ins and the global object, closures, contexts and function values called through the function table, the host output interface (a WASI subset) and console.log, exceptions as a sentinel return and a pending-exception global, and whole programs compiled."
LastUpdated: 2026-12-08T21:30:00-05:00
WhatFor: "The design of CTK-JS-003, written before its code; it refines CTK-JS-002 design-doc/01, section 3."
WhenToUse: "Before building or reviewing strings, functions, contexts, console output or exceptions in compiled JavaScript."
---

# Strings, functions as values, host output and exceptions in compiled code

## 1. Purpose and the user's request

CTK-JS-002 compiles every function of a program whose values are numbers, booleans, `undefined` and `null`, and runs the
rest of the program, its top level included, on the ign interpreter, converting values at the boundary. This ticket
removes the boundary. After it, a program whose values are numbers, strings, functions and simple objects is compiled
**whole**: its top level, every function it defines, the library calls it makes, its output and its exceptions, with
no JavaScript engine in the process. That is what native code needs, since a native process contains no engine.

The user's request, 2026-12-08: "can we compile ign tough?", "exactly, lower ign into mid and then generate native code
/ wasm", "how would you break this into tickets?", then "ok, create the tickets and their design docs, and then send
off agents to build them (and have them keep diaries and all)", and "we don't care about timing for any of this work,
only once significantly bigger packages start working". This design therefore contains no timing and no speed goal;
where a choice has a cost in speed, the cost is named and the choice is made for simplicity or correctness.

This document refines the shared architecture (CTK-JS-002 design-doc/01, "Compiling all of ign"), sections 3.1 (values
and heap), 3.3 (calling convention, the parts CTK-JS-002 leaves open), 3.4 (the host interface) and 3.5 (exceptions). It
agrees with that document except where section 12 proposes a change, with reasons.

## 2. Where this starts

This ticket depends on CTK-JS-002. It assumes from CTK-JS-002 exactly the following, and names them so that a reviewer can
check them against CTK-JS-002's own design document when it exists:

| Assumed from CTK-JS-002 | Used here for |
|---|---|
| tjs has the representation `tagged` (an i64, CTK-038's `I64_TAGGING`), and generic ops on it that lower to calls of rtq builtins | every new op of this ticket is a generic op or a constant of that representation |
| a uniform call signature for JavaScript functions, written here `JSCall(callee, receiver, newTarget, argc, argv) → tagged`, where `argv` points to a caller-allocated area of tagged words in mid's frame | calls through the function table, built-in functions, the program's `main` |
| direct calls when the callee is known (CTK-038's immutable context slot resolution) | unchanged |
| the speculate-nothing policy: every ign op that has no int32 form becomes a generic op | unchanged; this ticket adds generic ops |
| rtq phase 3 (classes: layouts, indexed fields, `new`, `Cast<T>`, map and range tests) and the rtq parts of phase 5 that generic ops need | the class declarations of section 5 are rtq classes |

If CTK-JS-002 does not finish rtq phase 3, this ticket does it first (phase A of section 8). Everything about the uniform
signature that this design relies on is the two properties stated in section 5.6.4; the exact parameter order is
CTK-JS-002's.

Code that exists and is used: `apps/js/src/rtq/heap.ts` (tagging, fixed objects, `HeapView`), `lib.ts` (the library
layer: `RuntimeModule`, `Rt`, labels, allocation), `runtime/base.rtq` and `number.rtq`; `src/ir.ts` (the ign ops),
`src/runtime.ts` (the interpreter's contexts and closures, `runMain`), `src/translate.ts`; mid's `call_indirect`,
globals, `memory.grow`, `memory.copy`, `memory.fill`, data segments and imports; `COLD` blocks; apps/c's WASI hosts
(`apps/c/src/run/{interp,wasi-host,native,rv32emu}.ts`).

## 3. Problem and evidence

### 3.1 What the corpus needs

Every corpus program prints with `console.log`, so a program cannot be compiled whole until compiled code can find
`console`, read its `log` property, call it, and format its arguments. The table classifies the 25 corpus programs
(apps/js/corpus) by what they need beyond CTK-JS-002. It was made by reading each program.

| Program | Needs beyond numbers | Compiled whole by |
|---|---|---|
| sum, fib, gcd, nested, overflow, bailouts | `console.log` of numbers | this ticket |
| coverage | `console.log`; `debugger` and block counters (no-ops) | this ticket |
| throw | string concatenation, `throw` of a string, the uncaught-exception line | this ticket |
| counter | closures, contexts, `typeof f`, `f.name`, `f.length` | this ticket |
| logic | `{}` and a method stored on it, a sloppy global created by assignment, `typeof` of an undefined global | this ticket (dictionary-mode objects, section 5.5) |
| longjumps | `{}`, a function stored on it, `o.m?.(…)` | this ticket |
| nullish | `{}` nested, `?.`, `??`, string concatenation of booleans | this ticket |
| closures, text, bits, machine, arrays, objects, shapes, forin, strict | arrays (`[]`, `push`, `join`, indexing), `new`, for-in, `arguments`, `delete`, printing objects | CTK-JS-004 |
| strings, literals, construct, conversions | `JSON.stringify`, regular expressions, `Set`, spread, `Symbol`, `BigInt` | CTK-JS-006 (with CTK-JS-004) |

The programs literally named "strings" and "closures" in the corpus need arrays (and strings.js `JSON.stringify`), so they move to CTK-JS-004's and CTK-JS-006's done-when;
this ticket adds array-free corpus programs that exercise the same features (section 9).

### 3.2 What the packages need from this ticket

A library census of the seven probe drivers (CTK-JS-007's `scripts/01-library-census.cjs`, results in CTK-JS-007's
`sources/census/`, run under node 24.18.0) counts which built-in functions each package calls. The parts that fall in
this ticket:

- every package concatenates strings, compares them, reads `length` and calls `charCodeAt`, `slice`, `indexOf`,
  `toLowerCase` or `trim` (cookie: 14 `charCodeAt`, 9 `indexOf`, 6 `slice`; acorn: 149 `charCodeAt`; semver: 43 `trim`);
- ms calls `parseFloat` and `isFinite` three times each and formats numbers in template literals;
- every bundle starts with esbuild's `__commonJS` helper, whose `__require` is a `try`/`catch` that rethrows
  (bundled with the workspace's esbuild 0.28.2; the probe README records the command); React's run code has 7 `try`
  statements and 3 `finally` blocks (`scripts/02-executed-syntax.cjs` over V8's block coverage).

### 3.3 What node 22.23.5 does that compiled code must reproduce

Run under the pinned node (`~/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node`):

```
console.log([-0], -0, String(-0), 1e21, 123e-20, 0.000001, 1e-7, 2**53, 0.1+0.2, (function(){}), function foo(){}, …)
[ -0 ] -0 0 1e+21 1.23e-18 0.000001 1e-7 9007199254740992 0.30000000000000004 [Function (anonymous)] [Function: foo] …
console.log("%s is %d years", "Bob", 42.5, "extra")   →   Bob is 42.5 years extra
console.log("100%", 3)                                →   100% 3
String(e) for null.x                                  →   TypeError: Cannot read properties of null (reading 'x')
```

`console.log` is not `String` joined by spaces: `-0` prints as `-0`, functions as `[Function: name]`, and a first
argument that is a string is a format string (`%d` of 42.5 prints 42.5: node's `%d` is `Number`, not truncation).

And V8 lowers `finally` before we see it. The listing of

```js
function f(x) { try { if (x) throw 'boom'; return 1; } catch (e) { return 2; } finally { console.log('cleanup'); } }
```

(node 22.23.5, `--print-bytecode`) has two handler-table entries, `(3, 42) -> 42 (data=2)` and `(6, 21) -> 21
(data=3)`, and the `finally` block ends with `SwitchOnSmiNoFeedback [5], [2], [0] { 0: @76, 1: @79 }` over a token
register: token 0 leads to `ReThrow`, token 1 to `Return`, any other value falls through. So `finally` is ordinary
control flow plus handlers and `ReThrow`; compiled code needs handlers, a throw and a rethrow, and nothing that knows
about `finally` (section 5.7.5).

## 4. Principles

1. **One heap, laid out by rtq classes.** Every new kind of heap object is an rtq class declaration; its offsets,
   size, instance type, map, the host's accessors and (in CTK-JS-005) the collector's visitor are generated from it. No
   offset is written by hand twice.
2. **The startup heap image.** Everything a program needs before its first instruction (maps, oddballs, the program's
   string constants, its functions' descriptions, the built-in objects) is built at compile time by TypeScript into
   one image, emitted as data segments at fixed addresses. Compiled code refers to image objects by address, as
   constants. The image is the generated heap constants of the rtq document's phase 5.
3. **The same mechanism on every engine.** mid's interpreter, Wasm and native code run the same mid with the same
   imports; no part of this design has a target-specific path. In particular exceptions and output use nothing that
   the Wasm backend lacks (section 5.7.1).
4. **The interpreter stays the reference.** A compiled program is checked against node's output, and its parts
   against the host (strings, numbers: the host's own `String`, `Number`, `parseFloat` are the oracles).
5. **Correct before fast** (the user, 2026-12-08). Ropes, hashing and internalization are in because without them
   some programs do quadratic work or cannot look up properties; nothing is in for speed alone.
6. **Nothing provisional that the next ticket throws away.** Where this ticket needs a part of the object model early
   (property lookup on built-ins), it builds the part CTK-JS-004 keeps (dictionary-mode objects), not a special case.

## 5. Interfaces

### 5.1 The heap after this ticket

**Terms.** A *tagged value* is an i64: a *Smi* (low 32 bits zero, the value in the high 32) or a *pointer* (the
object's address plus 1). A *heap object* starts at an 8-byte-aligned address with its *map*, a tagged pointer to a
`Map`. A field at byte offset k of the object at tagged pointer o is at o + k - 1 (heap.ts's convention). Addresses are
i32 (mid's linear memory is 32-bit); a pointer's high 32 bits are zero.

**Memory.** Linear memory 0, laid out in four regions:

| Region | From | Holds |
|---|---|---|
| roots | 16 | the fixed objects: maps, oddballs, the empty string, the empty fixed array (generated, `ROOTS` below) |
| host space | 1024 | objects `HeapView` makes for tests (unchanged) |
| image | 4096 | the startup heap image: the program's strings, shared function infos, contexts, built-in objects, tables |
| heap | the image's end, rounded up to 64 KiB | the allocation space: bump allocation from global `top` to global `limit` |

The memory's initial size is the image plus 8 MiB; its maximum is 1 GiB. When an allocation does not fit,
`AllocateRaw`'s cold path calls `memory.grow` for at least the request and at least 1 MiB, and moves `limit`; when
`memory.grow` fails it aborts with `out of memory: the heap of <n> bytes is full` (section 5.8). There is no collector
until CTK-JS-005; the heap only grows.

**The roots table.** The objects at fixed addresses are generated from rtq's classes and a list of root names, and
exported to TypeScript as `ROOTS` (replacing the hand-written `LAYOUT` addresses of heap.ts; `LAYOUT` keeps the region
boundaries). After this ticket the roots are: the meta map and one map per class with instances; the oddballs
`undefined`, `null`, `true`, `false`, **`the_hole`** (the value of a variable in its temporal dead zone, and a deleted
dictionary key) and **`exception`** (the sentinel of section 5.7, never visible to JavaScript); `empty_string`;
`empty_fixed_array`. Their oddball kinds extend heap.ts's `OddballKind`: `the_hole: 4`, `exception: 5`.

**Globals.** The runtime module's globals become: 0 `top`, 1 `limit` (i32, as today), 2 `pending_exception` (i64,
tagged; `the_hole` when none), 3 `gc_interval` (i32, CTK-JS-005's, declared now so the numbering stays).

**Maps.** The map grows from heap.ts's two fields to:

```
class Map extends HeapObject {
  instanceType: int32;     // @8
  instanceSize: int32;     // @12   bytes, or 0 for a variable-sized class (size from the object's length)
  bitField: int32;         // @16   bit 0 callable, 1 constructor, 2 dictionary map, 3 extensible
  prototype: JSReceiver | Null;   // @24 (after 4 bytes of padding)
}                          // 32 bytes; CTK-JS-004 adds descriptors, transitions, the back pointer and elements kind after @32
```

### 5.2 Strings

#### 5.2.1 Representation

A *name* is a value that can be a property key: a string or (CTK-JS-006) a symbol. A string is a sequence of UTF-16 code
units. Its *encoding* is one-byte (every code unit is at most 0xFF, stored as Latin-1, one byte each) or two-byte (two
bytes each, little-endian). A *sequential* string holds its characters; a *cons string* (a rope node) holds two other
strings, `first` and `second`, and stands for their concatenation.

```
class Name extends HeapObject { hashField: uint32; }                 // @8
class String extends Name { length: int32; }                         // @12
@abstract class OneByteString extends String {}
class SeqOneByteString extends OneByteString { chars[length]: uint8; }       // chars @16; size 16 + length, rounded to 8
class InternalizedOneByteString extends SeqOneByteString {}
class ConsOneByteString extends OneByteString { first: String; second: String; }   // @16, @24; 32 bytes
@abstract class TwoByteString extends String {}
class SeqTwoByteString extends TwoByteString { chars[length]: uint16; }      // chars @16; size 16 + 2·length, rounded to 8
class InternalizedTwoByteString extends SeqTwoByteString {}
class ConsTwoByteString extends TwoByteString { first: String; second: String; }
```

The hierarchy is chosen so that every question compiled code asks is one range test on the instance type (rtq
numbers a class's subclasses contiguously): "is a string", "is one-byte", "is sequential", "is sequential one-byte".
"Is internalized" and "is cons" are two map comparisons each. `@abstract` (a class with no instances and no map of its
own) is an rtq addition this ticket makes; Torque has the same annotation. A cons string is one-byte when both its
halves are.

**Invariants** (checked by `VerifyString` under `TK_CHECKS`, and by CTK-JS-005's heap verifier):

1. *Canonical encoding.* A sequential string is one-byte if and only if every code unit is at most 0xFF. Builtins that
   produce two-byte data (`String.fromCharCode`, slices of two-byte strings, `toUpperCase` of `ÿ`) check and narrow.
   Consequence: two flat strings of different encodings are never equal, and equality need not compare across
   encodings.
2. *Cons length.* A cons string has length at least 13 (V8's `ConsString::kMinLength`) and both halves non-empty,
   except after flattening (below). Shorter concatenations are copied.
3. *The maximum length* is 2^29 - 24 code units (V8's `String::kMaxLength` on 64-bit hosts). A longer result throws
   `RangeError: Invalid string length`.
4. *Empty string.* There is one: the root `empty_string` (internalized, one-byte).

#### 5.2.2 Flattening

A builtin that reads characters calls `Flatten(s)` first, which returns a sequential string with the same characters:
`s` itself if sequential; `s.first` if `s` is a cons whose `second` is the empty string (already flattened); otherwise
it allocates a sequential string of `s`'s encoding, writes the characters into it, and **overwrites the cons** so that
`first` is the flat string and `second` is `empty_string`. Later reads of the same cons find the flat copy.

Writing a cons into a buffer cannot recurse on both halves: a string built by `s += c` in a loop is a cons whose
`first` is a cons, n deep. `WriteToFlat(s, buffer, from, to)` loops on the longer half and recurses on the shorter one,
as V8's `String::WriteToFlat` does, so its recursion depth is at most log2(length). It is the only recursive builtin
over strings.

#### 5.2.3 Hashing and internalization

The *hash field* (u32 at @8) is 0 until computed. Once computed: bit 0 is 1, bit 1 says whether the string is a
canonical array index (the decimal form, without leading zeros, of an integer from 0 to 2^32 - 2; CTK-JS-004's elements
read it), and bits 2 to 31 are the hash. The hash is Bob Jenkins's one-at-a-time hash over the code units, seeded with
a fixed constant (deterministic output matters more than resistance to hash flooding today), truncated to 30 bits, with
0 replaced by 1. It is computed over code units, so it does not depend on the encoding, and over the flattened string.

An *internalized* string is the one string of its contents in the *string table*: an open-addressing hash set of
internalized strings, a `FixedArray` in the heap, grown at load factor 1/2. `Internalize(s)` returns the table's
string equal to `s`, adding `s` (converted in place to its internalized map when it is sequential, or a new
internalized copy otherwise) when there is none. Property keys are always internalized, so a dictionary compares keys
by pointer. Every string constant of the program, every key that ign names in an attribute (`get_named {key}`,
`global_get {key}`, …), and every function name is internalized at compile time and placed in the image with the
string table's initial contents. The table is strong: internalized strings are never freed (open question 1).

#### 5.2.4 String constants from the listing

ign's `str {value}` op carries the string as a host string, however the front end recovered it (CTK-038 decodes
one-byte strings exactly; non-ASCII strings come from the source if CTK-JS-001 recovers them). The image builder encodes
each constant by invariant 1 and internalizes it; the tjs op `string_constant {value}` lowers to the `i64.const` of its
image address. A constant the front end could not recover exactly is refused at translation, as today, never guessed.

#### 5.2.5 Builtins

Each is an rtq builtin, checked against the host's operation by the harness of the rtq document (§9: grids, then
seeded random strings that mix one-byte and two-byte characters and lengths around 13).

| Group | Builtins |
|---|---|
| core | `StringAdd(a, b)` (a cons when the result has 13 or more units, else a sequential copy; `RangeError` past the maximum), `Flatten`, `WriteToFlat`, `StringEqual`, `StringCompare` (code-unit order, for `<` and friends), `StringHash`, `Internalize`, `StringCharCodeAt`, `StringFromCharCode`, `SubString(s, from, to)` (always a copy, with narrowing) |
| conversions | `ToString` (per type: the empty string, oddball names, `NumberToString`, functions' source text — see open question 3), `ToPropertyKey`, `ToName`, `StringToNumber`, `NumberToString` (section 5.4) |
| String.prototype | `charAt`, `charCodeAt`, `codePointAt`, `at`, `indexOf`, `lastIndexOf`, `includes`, `startsWith`, `endsWith`, `slice`, `substring`, `substr`, `toLowerCase`, `toUpperCase`, `trim`, `trimStart`, `trimEnd`, `padStart`, `padEnd`, `repeat`, `concat`, `localeCompare` (code-unit order: open question 4), `toString`, `valueOf` |
| String | `String(x)` (called; `new String` is CTK-JS-004's wrapper objects), `String.fromCharCode`, `String.fromCodePoint` |

`toLowerCase` and `toUpperCase` map Latin-1 exactly by a 256-entry table and every other code unit by a table of
simple case mappings generated at build time **from the pinned node** (code unit by code unit,
`String.fromCharCode(u).toLowerCase()`), so that the tables agree with the reference engine's Unicode version; special
casings that change length (`ß` to `SS`) are a second, short table from the same source. Methods that take or return
arrays (`split`) or regular expressions (`match`, `replace`, `search`) are CTK-JS-004's and CTK-JS-006's.

### 5.3 Typeof, ToBoolean, equality and order on strings

CTK-JS-002's generic builtins gain their string cases: `GenericAdd` (ToPrimitive on both, then `StringAdd` of the two
`ToString`s when either is a string, else `NumberAdd` of the `ToNumeric`s), `GenericEqual` (`==`: a string and a
number compare as numbers), `StrictEqual` (strings by contents through `StringEqual`, after a pointer test that
settles internalized pairs), the four relational comparisons (two strings by `StringCompare`), `ToBoolean` (the empty
string is false), `Typeof` (an internalized string constant per answer: `"string"`, `"function"` for a callable
receiver, `"object"`). ToPrimitive of an object is `OrdinaryToPrimitive` (look up and call `valueOf`, then `toString`,
or the reverse for the string hint); `Symbol.toPrimitive` is consulted from CTK-JS-006 on.

### 5.4 Numbers to strings and strings to numbers

**NumberToString(x)** formats a Number as ECMAScript's Number::toString with radix 10. A Smi is printed by integer
division. A double is: NaN, `Infinity`, `-Infinity`, `0` for both zeros, otherwise the *shortest digits that round-trip*
— the fewest decimal digits d₁…d_k and exponent n such that d × 10^(n-k) parses back to x, the closest such when
several exist, the even one on a tie (the specification's rule) — then laid out by the specification's cases (k ≤ n ≤
21: digits then zeros; 0 < n ≤ 21: a decimal point inside; -6 < n ≤ 0: `0.` and zeros; otherwise `d.ddde±n`).

The digits come from **Ryu** (Ulf Adams, "Ryū: fast float-to-string conversion", PLDI 2018), whose output is the
shortest, correctly rounded digit string. Its two tables (5^-q and 5^q, 128 bits each, 668 entries, 10.7 KB) are
generated at build time by TypeScript with BigInt and placed in the image as a `ByteArray` (a new class: `class
ByteArray extends FixedArrayBase { bytes[length]: uint8; }`). Ryu needs the high 64 bits of a 64×64-bit product, which
mid does not have as one op; `UMulHigh64` is an rtq macro of four 32×32→64 products. Ryu is about 300 lines of C;
ported to rtq it is the largest single builtin of this ticket.

**StringToNumber(s)** is ECMAScript's StringToNumber: whitespace and line terminators trimmed at both ends, the empty
string 0, `Infinity` with a sign, `0x`/`0o`/`0b` integers, else a StrDecimalLiteral; anything else NaN. `parseFloat`
and `parseInt(s, radix)` are separate builtins with their prefix grammars. The decimal-to-double conversion must be
correctly rounded, which is a known hard problem; it is done in three stages, each falling back to the next: Clinger's
exact fast path (at most 15 significant digits and |exponent| ≤ 22: one double multiplication or division of exact
values), the Eisel-Lemire algorithm (Lemire, "Number Parsing at a Gigabyte per Second", 2021; its 128-bit table of
powers of five is generated like Ryu's), and the decimal-shift algorithm of Go's `strconv` (`decimal.go`: the digits
in a buffer, shifted by powers of two until the value is in [1/2, 1), then rounded), which is exact for every input and
needs no big integers.

Both are tested against the host on hand-written cases (subnormals, 2^53 ± 1, 5e-324, 1.7976931348623157e308, the
halfway cases of Eisel-Lemire's paper) and on 10^6 seeded random bit patterns (to string and back), on mid's
interpreter for a sample and on Wasm and native code for all.

### 5.5 Objects in dictionary mode: the built-ins and the global object

Property lookup is needed from the first program (`console.log`, `s.charCodeAt`, `f.name`). This ticket builds the
part of the object model that CTK-JS-004 keeps and extends: **objects whose properties are a hash table** (V8's
*dictionary mode*). CTK-JS-004 adds *fast mode* (properties at fixed offsets described by maps), transitions, elements and
arrays; dictionary mode stays as the representation of the global object, of objects with many or deleted
properties, and of `Object.create(null)`.

```
class FixedArrayBase extends HeapObject { length: int32; }                   // @8
class FixedArray extends FixedArrayBase { objects[length]: Object; }         // @16
class JSReceiver extends HeapObject { properties: FixedArray; }              // @8: empty_fixed_array or a NameDictionary
class JSObject extends JSReceiver { elements: FixedArrayBase; }              // @16: empty_fixed_array until CTK-JS-004
class JSGlobalObject extends JSObject {}
```

**NameDictionary.** A `FixedArray` with a five-slot header and then `capacity` entries of three slots:

| Slot | Content |
|---|---|
| 0 | number of entries (Smi) |
| 1 | number of deleted entries (Smi) |
| 2 | capacity, a power of two (Smi) |
| 3 | next enumeration index (Smi) |
| 4 | the object's identity hash (Smi, 0 until CTK-JS-006 asks for it) |
| 5 + 3i, +1, +2 | key (an internalized string, `undefined` for empty, `the_hole` for deleted), value, details (Smi) |

Details: bits 0–2 the attributes (1 read-only, 2 not enumerable, 4 not configurable), bit 3 the kind (0 data, 1
accessor: CTK-JS-004), bits 8–30 the enumeration index. Probing is quadratic, `(hash + i(i+1)/2) & (capacity - 1)`, as
V8's `HashTable::FindEntry`. The table grows to twice its capacity when it would pass 2/3 full, counting deleted
entries. Enumeration (CTK-JS-004's `Object.keys`, for-in) sorts by enumeration index, which is insertion order.

**Lookup.** `GetProperty(receiver, key)` (key internalized), an rtq builtin:

| Receiver | Lookup |
|---|---|
| Smi, HeapNumber | `Number.prototype` |
| String | `length`; an array-index key below the length (a one-character string); else `String.prototype` |
| `true`, `false` | `Boolean.prototype` |
| `undefined`, `null` | `TypeError: Cannot read properties of undefined (reading 'x')`, node's text (section 3.3) |
| JSFunction | its own dictionary; then `name` and `length` from its shared function info unless overridden; then the map's prototype chain |
| any other JSObject | its own dictionary, then the prototype chain, each by its own lookup |

A data property returns its value; a miss on the whole chain returns `undefined`. `SetProperty`, `DefineOwnProperty`
(`define_own`), `DeleteProperty` and `HasProperty` (`in`) follow the specification on dictionaries: a strict-mode
assignment to a read-only property or to a non-extensible object throws `TypeError`, a sloppy one is ignored (the
module's strictness, as `HostRuntime.strict`). `name` and `length` of functions are hard-wired cases here because
there are no descriptors yet; CTK-JS-004 turns them into native accessors in the function maps' descriptors and removes
the special case (section 11).

**Programs' own objects.** `new_object` allocates a `JSObject` with a dictionary map whose prototype is
`Object.prototype` (or `null` for `{ __proto__: null }`), `empty_fixed_array` as elements and a NameDictionary of
capacity 4. This makes `{}`, `o.x = v`, `o.m()`, `?.` and `delete o.x` work now, at the cost of dictionary lookups;
CTK-JS-004 switches `new_object` to fast mode.

**The global object** is a `JSGlobalObject` in dictionary mode, in the image. `global_get {key}` is `LoadGlobal(key)`:
the dictionary, then the prototype chain (`Object.prototype`), else `ReferenceError: <key> is not defined` (or
`undefined` when the read is the operand of `typeof`). `global_set {key}` creates the property in sloppy code and
throws `ReferenceError` in strict code when it does not exist, as `HostRuntime.globalSet`.

**The built-ins of this ticket**, all image objects, each a `JSObject` in dictionary mode or a `JSFunction` (section
5.6) whose code is an rtq builtin: `globalThis`, `undefined`, `NaN`, `Infinity`; `console` with `log` (also `info`,
`debug` as the same function; `error` and `warn` write to fd 2); `Object.prototype` (`toString`, `valueOf`,
`hasOwnProperty`, `isPrototypeOf`, `propertyIsEnumerable`); `Function.prototype` (`call`; `toString`); `String`,
`String.prototype` (section 5.2.5); `Number`, `Number.prototype` (`toString` with radix 10 only, `valueOf`),
`Number.isInteger`, `Number.isFinite`, `Number.isNaN`, `Number.isSafeInteger`, `Number.parseFloat`,
`Number.parseInt`; `Boolean`, `Boolean.prototype`; `parseInt`, `parseFloat`, `isNaN`, `isFinite`; `Error`, `TypeError`,
`RangeError`, `ReferenceError`, `SyntaxError` with their prototypes (`name`, `message` = `""`, and
`Error.prototype.toString`). `Error(msg)` and `new Error(msg)` make a `JSObject` in dictionary mode whose prototype is
the constructor's `prototype` and which has an own non-enumerable `message` when `msg` is not undefined. The image
builder describes the built-ins in one TypeScript table (name, object, property, builtin, attributes), so that
CTK-JS-004 and CTK-JS-006 add rows.

### 5.6 Functions, contexts and calls

#### 5.6.1 Shared function infos and function objects

A *shared function info* (SFI) describes one ign function independently of any closure of it; a *function object* is
one closure of it.

```
class SharedFunctionInfo extends HeapObject {
  name: String;                 // @8   the function's name (empty for anonymous)
  formalParameterCount: Smi;    // @16  the `length` property
  flags: int32;                 // @24  bit 0 strict, bit 1 uses argv (rest or arguments), bit 2 has no IR (stub)
  code: int32;                  // @28  index in the function table
}                               // 32 bytes, all in the image
class JSFunction extends JSObject {
  shared: SharedFunctionInfo;   // @24
  context: Context;             // @32
  code: int32;                  // @40  copied from shared.code at creation: one load less per call
}                               // 48 bytes
```

Two function maps exist, sloppy and strict (both callable; their prototype is `Function.prototype`; dictionary maps,
so `f.x = 1` works). Each built-in function is an image `JSFunction` with an image SFI and the native context.

#### 5.6.2 Contexts

A *context* holds the variables of one scope that closures share (the milestone 1 guide §2.4). It is a fixed array
with V8's slot numbering, which ign's `ctx_get {slot, depth}` already uses: slot 0 is V8's scope info (here always
`undefined`), slot 1 the previous (enclosing) context, slots from 2 the variables.

```
class Context extends FixedArray {}     // objects[0] undefined, objects[1] previous context, objects[2…] variables
```

| ign op | Lowered to |
|---|---|
| `ctx_new {slots}` (a function, block or catch context) | allocate a Context of length 2 + slots, slot 1 = the parent, the variables `the_hole` (a `let` before its initialization) or `undefined` as V8 initializes them |
| `ctx_get {slot, depth}` | `depth` loads of slot 1, then a load of `slot`; `immutable` slots may be read once and kept (CTK-038's resolution) |
| `ctx_set {slot, depth}` | the same walk, then a store |
| `context` (the closure's context) | a load of `JSFunction.context` |

The *native context* is the outermost: an image Context of length 2 with no previous context. A catch context holds
the caught value in slot 2 (V8's `Context::THROWN_OBJECT_INDEX`).

#### 5.6.3 Closures

`closure {target}` lowers to `CreateClosure(sfi, context)`: allocate a JSFunction with the sloppy or strict map
(`sfi.flags` bit 0), the SFI (an image constant), the context and `code = sfi.code`. A function node never called
during the capture has no IR (the interpreter's `newClosure` message); its SFI has flag bit 2 and its code is a stub
that throws `Error: function <name> has no IR: node never called it during the capture, or it uses a bytecode the
translator does not support`, the interpreter's text.

#### 5.6.4 Calls through the function table

The *function table* is table 0 of the module (Wasm's table; natively an array of code addresses, which the native
backend already makes for `call_indirect`): every compiled function, every built-in that JavaScript can call, and the
stubs, each with the uniform signature. A `generic_call` whose callee is not known at compile time lowers to:

```
if callee is a heap object whose map's bitField has "callable" and whose instance type is JSFunction:
    r = call_indirect[JSCall](callee, receiver, newTarget, argc, argv, callee.code)
else:
    r = CallNonFunction(callee, …)      // TypeError: <ToString of callee> is not a function (cold)
```

This design uses two properties of CTK-JS-002's signature and nothing else: (1) every entry of the table has it, so a
built-in and a compiled function are called the same way; (2) its result is a tagged value, which is the sentinel
`exception` when the call threw (section 5.7). `Function.prototype.call` is a built-in that shifts its arguments and
makes the same call. `apply` and `bind` take arrays and are CTK-JS-004's.

**The receiver.** A sloppy function called with `undefined` or `null` as its receiver sees the global object (an image
constant); a primitive receiver of a sloppy function becomes a wrapper object, which CTK-JS-004 adds (until then such a
call aborts with a message saying so). Built-ins behave as strict functions.

### 5.7 Exceptions

#### 5.7.1 The decision: a sentinel return and a pending-exception global

A *thrown value* is any JavaScript value. Compiled code represents a throw as two things: the value is stored in the
global `pending_exception`, and control goes to the innermost handler of the current function or, when there is
none, the function returns the sentinel `exception` (a root oddball). Every call that may throw is followed by a
comparison of its result with `exception` and a branch, marked cold, to the handler or to the function's own
propagation block, which returns `exception` in turn. A handler takes the value from `pending_exception` and stores
`the_hole` there. This is how V8's runtime functions signal exceptions to their callers (they return the `exception`
root and leave the value in the isolate's pending exception).

mid has exceptions of its own (`exn.new`, `exn.raise`, `exn.pending`, `exn.match`, `exn.payload`, `exn.propagate`,
and the `eh` attribute on calls), built for WebAssembly's exception handling (CTK-032). They are not used here, for
four reasons found in the code:

1. **The Wasm backend does not emit them.** `packages/backend/src/wasm/emit.ts` has no case for `exn.*` (only the
   `exnref` value type is in `encode.ts`); exceptions work on mid's interpreter and on the x86-64 and AArch64 backends
   (`x64/select.ts`: `exn.pending` is a call of `ctkw_exn_pending`), and RV32 refuses modules with them. A JavaScript
   exception design on them would not run on Wasm, which the gates require.
2. **Natively each test of the pending exception is a call into the C runtime** (CTK-032's diary, finding 1). The
   sentinel test is a comparison of a register with a constant.
3. **The thrown value must be visible to the collector.** It is a tagged value; in a mid global the collector of
   CTK-JS-005 finds and updates it, where an `exnref` payload lives in the C runtime, outside our heap.
4. **Our functions already return a tagged value**, so the sentinel costs no second result.

The cost is a compare and a never-taken branch after every call that may throw, on every engine; zero-cost unwinding
(Wasm's `try_table`, native unwind tables) would avoid it. That is a question for when speed matters (open question 6).

#### 5.7.2 Which calls may throw

Every call of a JavaScript function (a `generic_call`, or a direct call of a function that may throw) and of every rtq
builtin whose effect includes **throws**. rtq's effect lattice (the rtq document §7: pure, reads, writes, allocates,
transitioning) gains `throws` between `allocates` and `transitioning`: "may throw a JavaScript exception without
running JavaScript" (`StringAdd`'s `RangeError`, `GetProperty` on `undefined`). The checker infers it from calls of
`Throw*` builtins (result type `never`) and of other `throws` callables; `transitioning` implies `throws`. A builtin
whose result is not tagged and that may throw (a rare case: `ToInt32` of an object, which runs `valueOf`) signals by
`pending_exception != the_hole` instead, and the lowering tests that.

rtq gets the matching construct, as Torque has it: `try { … } catch (e: JSAny) { … }` catches a JavaScript exception
thrown by a call inside the block. It lowers to the same tests, with the catch block as the handler.

#### 5.7.3 Handlers from ign

V8 gives each function a handler table: ranges of bytecode offsets, each with a handler offset and the register that
holds the context to restore (`data`). CTK-JS-001 translates handler tables for the interpreter. What compiled code
needs from ign is **an explicit edge from each op that may throw inside a range to the range's handler block**,
carrying as block arguments the variables live at the handler (the context register among them). Two forms satisfy
that:

- (preferred) ign itself ends the block after such an op with a terminator that has two successors, the normal one
  and the handler, as an invoke instruction does; the interpreter's control function catches the host exception and
  takes the handler edge;
- ign keeps blocks as they are and records the handler per op; then tjs construction (`speculate.ts`) splits each
  block after every op that may throw inside a range and adds the edge, reading the live variables with the SSA
  builder as the translator would.

This ticket accepts either and does the second itself if CTK-JS-001 chose a side table (phase E). In tjs the edge is the
terminator `check_exception %r, normal(…), handler(…)` after a call or generic op `%r`; at the handler block, the
op `take_exception` reads and clears `pending_exception`. Outside any range, the handler is the function's single
propagation block, `ret exception`.

#### 5.7.4 throw, ReThrow and uncaught exceptions

ign's `throw` terminator lowers to `global.set pending_exception, v` and a jump to the handler or propagation block.
`ReThrow` is the same (V8 distinguishes them only for its message object; `SetPendingMessage` is a no-op here). The
program's entry (section 5.9) tests `main`'s result: on `exception` it writes `uncaught ` and `ToString` of the value
and a newline to standard output, as `driver.cjs` and `HostRuntime.runMain` do, and exits with status 0, as the
capture does. A `ToString` that itself throws while printing prints `uncaught exception` (the value's description is
lost, as in node when `String(e)` throws: open question 7).

#### 5.7.5 finally

As section 3.3 shows, V8 compiles `finally` into a token register, a handler, a `SwitchOnSmiNoFeedback` and `ReThrow`.
With handlers, `throw` and `ReThrow`, compiled `finally` needs nothing more. A test program (section 9) covers
`finally` after a normal completion, after `return` inside `try`, after `break` out of a loop, after a throw that a
`catch` handles, after a throw that nothing handles, and a `finally` that itself returns (which discards the
exception).

#### 5.7.6 Errors the runtime throws

`ThrowTypeError(template, args…)`, `ThrowRangeError`, `ThrowReferenceError` are rtq builtins of result type `never`:
they make the error object (section 5.5) and throw it. Their message texts are V8's for the cases node prints
(`Cannot read properties of undefined (reading 'x')`, `x is not defined`, `Invalid string length`, `Cannot access 'x'
before initialization`). V8's `x is not a function` names the callee's source text (`f is not a function`), which
compiled code does not have; it prints `ToString` of the value, as the interpreter does today (open question 8).

A stack overflow (unbounded recursion) is not a JavaScript `RangeError` here: it overflows mid's shadow stack or the
native stack and the program stops with a trap. Matching node's `RangeError: Maximum call stack size exceeded` needs a
depth check in every function's prologue; it is left out (open question 9).

### 5.8 The host interface and console.log

The host interface is a **subset of WASI preview 1**, the same imports on every engine:

| Import (module `wasi_snapshot_preview1`) | Used for |
|---|---|
| `fd_write(fd, iovs, iovs_len, nwritten) → errno` | standard output (fd 1) and standard error (fd 2) |
| `proc_exit(code)` | the end of the program, and `Abort` |

No other host function is reachable from compiled code. The choice reuses apps/c's four WASI hosts, which already run
mid programs on every engine the gates use: `runWasi` (mid's interpreter), `wasiHost` and `jsImports` (Wasm under
node), the native host `ctkc-wasi` (`apps/c/src/run/native.ts`, `buildWasiHost`, `runNative`), and `runRv32Emu`. apps/js
imports them through `@go-go-golems/ctk-c/wasi-host` and the module's other exports (a dependency of one app on
another, as apps/js already has on apps/wasm); if apps/c's `run/` modules are not exported, this ticket exports them,
or moves them to a package both apps use (open question 10). `Abort(message)` writes the message and a newline to fd 2
and calls `proc_exit(70)`; it is how compiled code reports a condition that is not a JavaScript exception (out of
memory, an unimplemented feature reached at run time).

**console.log(...args)** is an rtq builtin that builds one string and writes it, with a newline, by one `fd_write` of
its UTF-8 encoding (two-byte strings are encoded with lone surrogates as U+FFFD, as node does on output). The string
is node 22.23.5's `util.formatWithOptions` restricted to what this ticket's values can be:

- If the first argument is a string and there is more than one argument, it is a format string: `%s` (`String` of a
  primitive), `%d` (`Number`, so 42.5 prints 42.5), `%i` (`parseInt`), `%f` (`parseFloat`), `%c` (consumes the
  argument, prints nothing), `%%` (one `%`); `%j`, `%o` and `%O` print objects and come with CTK-JS-004. A specifier
  without an argument left prints itself. The remaining arguments are appended, separated by spaces.
- Otherwise each argument is formatted and they are joined by single spaces: a string as itself, a number by
  `NumberToString` except that -0 prints `-0`, booleans, `undefined`, `null`, a function as `[Function: name]` or
  `[Function (anonymous)]`, an error object as its `stack` (which node prints; here `name: message` followed by node's
  stack lines cannot be reproduced, open question 11), and any other object by CTK-JS-004's inspector.

The interpreter's reference is node's output itself (`corpus/<name>.stdout`), so no host formatter is involved.

### 5.9 Whole programs

A *whole program* is one mid module made of:

1. every ign function of the program, through tjs with the speculate-nothing policy (CTK-JS-002), or the int32 policy
   where CTK-JS-002 applies it (see section 12, change 3);
2. the stubs of functions without IR;
3. the rtq runtime (`runtime/*.rtq`), merged into the module, as the rtq document's open question proposed ("merge for
   now"): mid can then inline builtins' fast paths into JavaScript code;
4. the image as data segments, the roots, globals and the function table;
5. `_start`, the WASI entry: it calls `main` (ign's root function) through `JSCall` with the program's closure, an
   `undefined` receiver and no arguments, handles an uncaught exception (section 5.7.4), and returns.

A program compiles whole only if every function with IR translates to tjs; otherwise the build fails and names the
functions and ops it could not compile (the same report as the interpreter's "not translated" lines). The CLI gains an
engine choice for `run`: `npm run js -- run corpus/fib.listing --engine mid|wasm|native|interp --check` (`interp` is
the ign interpreter, today's default). Coverage, the ticket's measure, is reported by `--stats`: functions compiled,
calls made, builtins reached.

### 5.10 tjs ops added by this ticket

All operate on `tagged` values; "builtin" means the op lowers to a call of the named rtq builtin, with a cold path
where the builtin may throw.

| tjs op | From ign | Lowered to |
|---|---|---|
| `string_constant {value}` | `str` | `i64.const` of the image address |
| `load_global {key}`, `store_global {key}`, `load_global_typeof {key}` | `global_get`, `global_set` | builtins `LoadGlobal`, `StoreGlobal`, `LoadGlobalInsideTypeof` |
| `create_context {slots}`, `load_context {slot, depth}`, `store_context {slot, depth}`, `function_context` | `ctx_new`, `ctx_get`, `ctx_set`, `context` | inline: an allocation and stores; loads; stores |
| `create_closure {target}` | `closure` | inline allocation and five stores |
| `load_named {key}`, `store_named {key}`, `load_keyed`, `store_keyed`, `define_own {key}`, `delete_property {strict}`, `has_property` | `get_named`, `set_named`, `get_keyed`, `set_keyed`, `define_own`, `delete`, `has` | builtins `GetProperty`, `SetProperty`, `GetKeyed`, `SetKeyed`, `DefineOwnProperty`, `DeleteProperty`, `HasProperty` |
| `new_object {null_proto}` | `new_object` | builtin `AllocateDictionaryObject` |
| `typeof`, `to_string`, `to_name`, `throw_if_hole {key}` | `typeof`, `to_string`, `to_name`, `throw_if_hole` | builtins; `throw_if_hole` is an inline comparison with `the_hole` and a cold `ThrowReferenceError` |
| `throw` (terminator), `check_exception` (terminator), `take_exception` | `throw`, handler edges | section 5.7 |

The int32 policy's ops and CTK-JS-002's generic ops are unchanged. ign ops left to later tickets (`new_array`,
`clone_object`, `construct`, `rest_args`, `arguments_object`, the `for_in_*` ops, `instance_of`, `regexp`,
`get_iterator`, `array_from`, `call_spread`, `construct_spread`) make a function fail to compile, with their name in
the report.

### 5.11 mid features used

i64 arithmetic and comparisons, i32 loads and stores of every width, `call` and `call_indirect` with one table,
globals, `memory.grow`, `memory.copy` (copying characters), `memory.fill`, data segments, imports, `unreachable`, and
`COLD` blocks for every exception path and every slow path of a builtin. Frames and stack slots only as CTK-JS-002's
argument areas use them. Nothing new is needed in `packages/`.

## 6. Alternatives considered

| Decision | Alternative | Why not |
|---|---|---|
| Cons strings, flattened on read | sequential strings only | `s += c` in a loop copies the whole string each time; text.js and React's `renderToString` (whose destination appends every chunk to one string, `result += chunk`) do exactly that. The cost of ropes is one `Flatten` call at the start of each builtin that reads characters. |
| — | sliced strings (substrings sharing their parent's characters) | an optimization of `slice` only; they keep the parent alive and complicate the collector; V8 makes them only for results of 13 or more characters. Not now. |
| Canonical encoding (one-byte whenever possible) | V8's rule (a two-byte string may hold only Latin-1 characters) | equality and hashing would compare across encodings; the narrowing check costs one scan of data being copied anyway |
| Jenkins one-at-a-time, fixed seed | V8's current rapidhash, seeded per process | simple, small, adequate distribution for property tables; seeding guards against hash flooding, which is not a concern of this project yet; the hash function is one rtq macro and can change |
| Ryu for number-to-string | Grisu3 with a bignum fallback (V8's `fast-dtoa` and `bignum-dtoa`) | two algorithms instead of one; Ryu is proven shortest and correctly rounded for every double |
| — | Dragon4 / Steele and White with big integers | needs a big-integer library in rtq before BigInt exists |
| Clinger, Eisel-Lemire, then Go's decimal shift for string-to-number | one exact big-integer algorithm | the same objection; Go's fallback is exact with a digit buffer only |
| Dictionary-mode objects in this ticket | special cases for `console.log`, `String.prototype` and `f.name` in the lowering | those would be thrown away by CTK-JS-004; dictionary mode is what CTK-JS-004 needs anyway, and V8's global object is in dictionary mode too |
| A sentinel return and a pending-exception global | mid's `exn.*` | section 5.7.1: no Wasm emission, a C call per test natively, the value outside our heap |
| — | setjmp/longjmp-style unwinding through the C runtime | native only; unknown to the Wasm backend; the collector could not see the frames it skips |
| A WASI subset as the host interface | a private import module (`ctk_js.write`) | four hosts exist for WASI (interpreter, node, native, RV32 emulator), tested by apps/c's suites; a private module needs four new hosts |
| Built-in tables generated from the pinned node (case mapping) | Unicode data files | the reference engine is the oracle; tables from it agree with node's output by construction |
| The rtq runtime merged into each program's module | one runtime module linked at load time | a Wasm module cannot inline another module's functions; the rtq document already proposed merging |

## 7. Invariants and tests

What checks the work, from the smallest unit up:

1. **Builtins against the host** (the rtq harness, `test/rtq-harness.ts`): each string builtin and each conversion of
   section 5.4 is run on grids and seeded random inputs on mid's interpreter, Wasm and native code and compared with
   the host's operation; strings are made with `HeapView` helpers this ticket adds (`HeapView.string(s)` writes a
   sequential string by invariant 1, `HeapView.read` reads any string by flattening on the host side).
2. **Invariants under `TK_CHECKS=1`**: `VerifyString` after every string builtin (encoding, cons length, hash field
   consistency), `VerifyDictionary` after every dictionary mutation (counts, capacity, every key findable), and
   `UnsafeCast` tests (rtq's `TK_CHECKS` rule).
3. **Whole programs against node**: every program of section 9's list, on mid's interpreter, Wasm under node, native
   x86-64 (and AArch64 in the gate), printing exactly `corpus/<name>.stdout`. Output is compared, never the code.
4. **The interpreter unchanged**: every corpus program still gives node's output on the ign interpreter (`run
   --check`), and the existing tests pass in both modes.
5. **Exceptions**: a test per handler shape (section 5.7.5's list), each on every engine, and a test that the
   `exception` sentinel never escapes into a JavaScript value (a program that stores every caught value in a variable
   and prints its `typeof`).

## 8. Phases, in build order

Each phase ends with its tests passing on mid's interpreter, Wasm and native code.

- **A. Classes and roots.** rtq phase 3 if CTK-JS-002 has not done it (`@abstract` added either way); the classes of
  section 5 in `runtime/*.rtq`; the generated `ROOTS`; the image builder (TypeScript: a heap image with relocations,
  emitted as data segments; `HeapView` reads it in tests); the larger memory and `AllocateRaw`'s growth path.
- **B. Strings.** Section 5.2's classes and core builtins, hashing, the string table, `string_constant`; `StringAdd`
  and the string cases of the generic builtins (section 5.3). Harness tests.
- **C. Numbers and strings.** `NumberToString` (Ryu) and `StringToNumber`, `parseFloat`, `parseInt`, with their
  tables and the random tests.
- **D. Host output and whole programs.** WASI imports, `Abort`, `console.log` for primitives, `_start`, the dictionary
  objects needed for `console` and the global object, `LoadGlobal`; the `--engine` option. First gate: sum, fib, gcd,
  nested, overflow, bailouts, coverage compiled whole on every engine.
- **E. Exceptions.** `pending_exception`, the sentinel, `check_exception`, `take_exception`, handler edges (converted
  from CTK-JS-001's representation if needed), `throw`, `ReThrow`, rtq's `throws` effect and `try … catch`, the error
  objects and `ThrowTypeError` and friends; uncaught exceptions. Gate: throw.js and the new exceptions.js.
- **F. Functions and contexts.** SFIs, `JSFunction`, contexts, `create_closure`, calls through the table, the stubs,
  `Function.prototype.call`, `name` and `length`, `typeof` on functions. Gate: counter.js.
- **G. Objects in dictionary mode and the library of this ticket.** `new_object`, the property builtins, the rest of
  section 5.5's built-ins and of String.prototype. Gate: the full list of section 9.

## 9. Done when

The ticket's index says: the corpus programs with strings and closures compile completely, natively and to Wasm, with
node's output. Made concrete:

- **These corpus programs compile whole** (every function, the top level included, no interpreter in the process)
  and print exactly their `.stdout` on mid's interpreter, on Wasm under node, and natively on x86-64 (and AArch64 in
  the gate): sum, fib, gcd, nested, overflow, bailouts, coverage, throw, counter, logic, longjumps, nullish;
- **and four corpus programs this ticket adds**, captured with node 22.23.5 (`npm run corpus`), array-free:
  - `exceptions.js`: throw and catch across functions, rethrow, the six `finally` shapes of section 5.7.5, catch
    contexts captured by closures, errors thrown by the runtime (`null.x`, an undefined global, a TDZ read) caught
    and printed with `String(e)` and `e.message`;
  - `numtext.js`: number-to-string at the format boundaries (1e21, 1e-7, 2^53, 0.1 + 0.2, -0, subnormals) and
    string-to-number (`+s`, `parseFloat`, `parseInt` with radixes, hex, whitespace, `Infinity`), which needs
    CTK-JS-001's exact non-integral constants (if they are not there yet, the doubles are computed from integers in the
    program);
  - `strmethods.js`: the String.prototype methods of section 5.2.5 on one-byte and two-byte strings, strings built by
    `+=` past the cons threshold, and comparisons;
  - `format.js`: `console.log` with format strings (`%s %d %i %f %c %%`, missing and extra arguments), -0, functions
    named and anonymous, and the closures of counter.js and closures.js rewritten without arrays (closures in loops
    over captured `let` bindings, three levels deep);
- apps/js's tests pass in both modes (`TK_CHECKS` off and on), and `npm run gate -- checkpoint --base <the commit the branch started from>` passes at the ticket's milestone (`npm run gate -- test --base …` while working, AGENTS.md), and the coordinator's `npm run gate -- pr` on the pull request's final tree;
- CTK-JS-001's ladder suite gains its compiled columns (mid's interpreter, Wasm, native), which this ticket fills in:
  no ladder package is expected to compile whole before CTK-JS-004 (every bundle needs `Object.getOwnPropertyNames` and
  object literals in fast mode), so the columns report, per package, the ops that keep it from compiling;
- the remaining corpus programs are reported by `run --stats` with the ops that keep them from compiling whole (all of
  them CTK-JS-004's or CTK-JS-006's, section 3.1).

## 10. Open questions

1. **The string table is strong.** Every internalized string lives forever; a program that makes many distinct
   computed keys (`o[prefix + i]`) grows it without bound. V8's table is weak. Decided with the collector (CTK-JS-005):
   weak entries cleared after marking, or left strong.
2. **The tie rule of Number::toString.** The specification's "the even one" tie rule and Ryu's rounding agree on
   every case tested so far by others; this ticket's random test settles it for our port.
3. **Function source text.** `String(f)` and `f.toString()` return the function's source in node. The listing does
   not contain it; the program's source does, and CTK-JS-001 reads source positions. Until then `ToString(function)`
   returns `function <name>() { [native code] }` and differs from node; no corpus program prints it.
4. **`localeCompare`** is ICU collation in node. Code-unit order agrees for ASCII-only strings of the same case only.
   Left as code-unit order with a note in the builtin; a package that sorts with it will show the difference.
5. **Two-byte constants.** Whether CTK-JS-001 recovers non-ASCII string constants from the source. If not, programs with
   them keep failing at translation, as today.
6. **Zero-cost exceptions.** Whether to move JavaScript exceptions to Wasm `try_table` and native unwinding when speed
   matters (after CTK-JS-007), which needs the Wasm backend to emit `exn.*` and the collector to see frames it skips.
7. **A throwing `toString` of an uncaught value**: node prints the original value's description through
   `util.inspect`, not `String`. Rare; recorded.
8. **`x is not a function` with source text**: needs a map from call site to the callee expression's source,
   reachable from the listing's expression positions. Only matters when a program prints the message.
9. **Stack overflow as `RangeError`**: a depth counter in each prologue. Needed by programs that catch stack overflow
   (rare); costs a global load and compare per call.
10. **Where the WASI hosts live**: imported from apps/c, or moved to a package (`packages/wasi`?) that apps/c and
    apps/js both use. Moving is cleaner and touches apps/c; this ticket decides when it wires them.
11. **Printing errors**: node prints an Error by its stack. Programs that `console.log` an error object cannot match
    until stack traces exist; none in the corpus does.

## 11. What this ticket hands to the next ones

- To **CTK-JS-004**: the object header (`JSReceiver.properties`, `JSObject.elements`), dictionary mode and its
  NameDictionary, `GetProperty`'s structure (one case per receiver kind, ready for a fast-mode case), the special case
  for functions' `name` and `length` to turn into native accessors, the built-in table to extend (arrays, `Object.*`,
  `Math`), `new_object` to switch to fast mode, ToPrimitive, wrapper objects to add for sloppy receivers, and the
  console formatter's object case.
- To **CTK-JS-005**: a heap of rtq classes whose sizes and tagged fields are generated; the image (non-moving, and mutable
  for built-in objects and the global object); the globals that hold tagged values (`pending_exception`); the cons
  string's in-place overwrite (a store into an existing object); the strong string table; `gc_interval` declared.
- To **CTK-JS-006**: `Name` with a hash field (symbols are Names), the NameDictionary's identity-hash slot, string
  builtins on which `split`, `replace` and `match` build, the case-mapping tables (for case-insensitive regular
  expressions), `try … catch` in rtq (for iterator closing).
- To **CTK-JS-007**: SFIs (the place for a function's feedback vector), `LoadGlobal` on a dictionary (the first candidate
  for a global inline cache), and the counts of `--stats`.

## 12. Changes proposed to the architecture

1. **Dictionary-mode objects move from CTK-JS-004 to this ticket** (architecture §5's table puts "dictionary mode" in
   CTK-JS-004). Reason: compiled code cannot print without property lookup on built-in objects (`console.log`), and the
   special cases that would avoid it are thrown away by CTK-JS-004. CTK-JS-004 keeps fast mode, transitions, elements,
   arrays and the rest of the library. With it, `{}` in dictionary mode is cheap to add, and three more corpus
   programs (logic, longjumps, nullish) compile whole in this ticket.
2. **Exceptions do not use mid's exception ops** (architecture §3.5: "A `throw` in compiled code uses mid's exception
   ops"). Reason: section 5.7.1; the Wasm backend has no `exn.*` emission, and the gates require Wasm. The
   architecture's other statements about exceptions (handler tables become regions with edges; CTK-JS-003 designs what a
   thrown value is and how `finally` is lowered) stand.
3. **The int32 policy's bailout target in whole programs.** In CTK-JS-002, compiled int32 code that fails a check traps,
   and the interpreter restarts the call. A whole program has no interpreter. Proposed: in whole-program mode a
   function that the int32 policy compiles is compiled twice, int32 and generic, and the int32 version's `bail` block
   calls the generic version with the same arguments (tagged) and returns its result. This keeps restart semantics,
   which are sound because int32 code has no effects (milestone 1 guide §9.1). CTK-JS-002 may decide instead that whole
   programs use speculate-nothing everywhere; either satisfies this ticket.
4. **The done-when's program list** (section 9): closures.js and text.js need arrays, so they move to CTK-JS-004's
   done-when, and strings.js (arrays and `JSON.stringify`) to CTK-JS-006's; this ticket adds array-free programs for the
   same features.
5. **rtq's effect lattice gains `throws`**, and rtq gains `try … catch` and `@abstract` (all three as Torque has
   them). The rtq document (§7) is the place to record them when this ticket builds them.

## 13. Changes made while building (2026-12-08)

The decisions above stand except where this section says otherwise; each entry names the section it changes, what was
built instead, and why. Superseded text above is left as it was written.

1. **§5.1 host space** — *superseded:* "host space | 1024". The roots outgrew 1024 bytes (18 maps of 32 bytes, 6
   oddballs of 32 bytes, the empty string and the empty fixed array from 16): host space starts at 2048. The roots'
   *addresses* are a hand-kept list in heap.ts (`ROOT_MAPS`, `ROOT_ADDRESS`); their *contents* come from the rtq classes
   (`fixedObjects`, classes.ts), so a class change cannot desynchronize them.
2. **§5.1 memory** — the image is followed by the **root stack** (1 MiB, globals 4 and 5), then the heap (4 MiB at
   first; `allocate` grows memory by at least 16 pages up to 1 GiB). Globals as designed: 0 top, 1 limit, 2
   pending_exception, 3 gc_interval, 4 root_sp, 5 root_limit; CTK-JS-002's `abort` moved from 2 to 6.
3. **§5.6.4, §5.10 calls** — *superseded:* direct calls of known callees. In a whole program **every call is a uniform
   call** (`f#call(closure, receiver, newTarget, argc, argv)`, the arguments on the root stack, through `CallFunction`
   and `call_indirect`). Each JavaScript function has only this entry; its declared parameters are read with
   `argument {index}` (undefined past argc). Simpler, one calling convention, and speed is not measured in this work
   (the user, 2026-12-08). Direct entries come back with the optimizing tier.
4. **§5.10 tjs ops** — *superseded:* one tjs op per operation (`load_global`, `create_context`, `load_named`, …). Built:
   one op `runtime_call {builtin}` for every operation that is a call of an rtq builtin with a tagged result (the
   wrappers of runtime/js.rtq return `undefined` where the operation gives nothing), plus `string_constant`,
   `argument`, `call_js`, `construct_js`, `create_closure`, `raise`, `take_exception`, and the terminators `throw` and
   `catch_branch`. Contexts and closures are builtin calls (`AllocateContext`, `LoadContextSlot`, `StoreContextSlot`,
   `FunctionContext`, `CreateClosure`), not inline code: the same reason as 3.
5. **§5.7.3 handler edges** — *superseded:* `check_exception` as a tjs terminator. CTK-JS-001 chose the first form
   (explicit edges): a throwing ign op inside a try ends its block with `catch_branch handler, continuation`. tjs keeps
   that terminator; the lowering sends every op of such a block that may throw (one ign op may become several tjs ops)
   to the handler edge when it threw, and `catch_branch` itself becomes a jump to the continuation. Outside a try, a
   throwing op branches to the function's cold propagation block (`ret exception`). Whether an rtq builtin may throw is
   the checker's `throws` set; the test is `result == exception` for a tagged result, `pending_exception != the_hole`
   otherwise. `swap_message` (SetPendingMessage) gives `undefined`: the message object is opaque. ign's `switch` (V8's
   SwitchOnSmiNoFeedback, finally's completion token) is a chain of Smi comparisons.
6. **§5.8 Abort** — *superseded:* "writes the message … and calls `proc_exit(70)`". Built: `Abort` (rt.abort and rtq's
   `Abort`) calls `ReportAbort(reason)`, which writes `ctk-js: abort: <reason>` to standard error, then traps; the
   engines report the trap as exit status 134 (apps/c's `TRAP_EXIT`). Only `fd_write` is imported; `proc_exit` is not
   needed.
7. **§5.6.3 stubs** — a closure of a function without IR calls `NoIRStub`, which throws an `Error` with the
   interpreter's text (as designed). A function the whole-program translation **refuses** (an op of a later ticket)
   calls `NotCompiledStub`, which aborts: the program runs until it reaches one, and `run --whole --stats` names the op.
8. **§5.9 CLI** — *superseded:* `run --engine mid|wasm|native|interp`. `--engine` already selects the engine of
   CTK-JS-002's mixed mode (`--compiled`); whole programs are `run <program> --whole [--engine mid|wasm|native]
   [--check] [--stats]` (default wasm). The engines are apps/c's WASI runners (open question 10, decided: imported from
   apps/c, which now exports `./run/interp` and `./run/native`).
9. **§12 change 3** — decided: whole programs use **speculate-nothing everywhere** (generic versions only); int32
   versions with a bailout to the generic version are left to the optimizing tier.
10. **§9 the exceptions program** — CTK-JS-001 added a corpus `exceptions.js` (arrays, `JSON`, `instanceof`), so this
    ticket's array-free exceptions program is **`trycatch.js`**. It does not print `x is not a function` (open question 8:
    V8 names the callee's source text); it prints `Invalid string length` instead.
11. **`new`** — `construct` compiles for the built-in constructors only (`Error` and its kin; shared function info flag
    bit 3 "built-in"): `Construct` calls their code with `new.target`. A constructor written in JavaScript aborts
    (CTK-JS-004's object model).
12. **`**`** — V8's `pow` (`Float64Pow`, a port of base::ieee754::pow) was brought forward from CTK-JS-006: logic.js uses
    `**`.
13. **§5.2.5 case mapping and localeCompare** — *superseded:* open question 4's "left as code-unit order".
    `localeCompare` is **not provided** (a wrong order is worse than a missing method). Case mapping covers ASCII,
    Latin-1, Greek and Cyrillic's simple mappings as code (`ToLowerUnit`, `ToUpperUnit` in strmethods.rtq); `ß` → `SS`
    and the accented Greek letters are not mapped. CTK-JS-006 generates the full table (it needs one for regular
    expressions); the two are reconciled to one table at its merge.
14. **block and catch contexts** — ign does not know their size (`slots: -1`); a whole program gives them the most slots
    any of its functions uses (plus the header).
15. **format.js** — `console.log('%s', f)` prints a function's source text in node (`String(f)`), which compiled code
    does not have (open question 3): format.js does not use it. A function expression is named by its variable
    `nameless`, not `anonymous`: the interpreter (runtime.ts) and whole.ts map the name of a never-compiled function
    `anonymous` to the empty name, which is wrong for a function really named `anonymous` (an open question for the
    front end).
16. **§9 the gate** — `npm run gate -- affected` does not exist; the gates are `npm run gate -- test --base …` while
    working and `checkpoint` at the end (the coordinator, 2026-12-08).
17. **the ladder** — the compiled columns are record keys `mid`, `wasm` and `native` beside `interp`; a rung whose
    program does not compile whole fails each column with the ops that refused its functions (`regexp 5, array_literal
    2, …`), and the gate expects 0 passes in them for now. *Corrected (2026-12-09):* the gate's `expect` takes only
    positive minimums, so the compiled columns are not in it until one passes; the ladder suite declares `runtime/**`
    and the native tools as inputs, and its take in checkpoints is `reached`, not `own` (a change to apps/c, mid, a
    backend or the toolkit changes what the compiled columns measure).
18. **§5.2.1 and §8 the invariants** — `VerifyString(s): bool` and `VerifyDictionary(d): bool` are builtins that check
    one object, look one level deep and allocate nothing. They are not called after every string builtin or dictionary
    mutation under `TK_CHECKS` (as §8 item 2 said): that would make every checked run quadratic in a rope's depth. The
    tests call them on what the builtins return (strings-builtins.test.ts, with corrupted objects for the negative
    cases), and CTK-JS-005's heap verifier calls them on every string and properties dictionary it visits (its rule 4).
19. **the abort path allocates nothing** — `ReportAbort` writes its message with `WriteRaw(fd, s)`, which copies a
    one-byte image string into the image's `AbortScratch` (an iovec and 244 bytes) and calls `fd_write`; the collector
    can report through it (CTK-JS-005 asked: `WriteString` allocates the UTF-8 copy and the iovec).
