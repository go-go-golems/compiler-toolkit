---
Title: Regular expressions, JSON, Map and Set, Symbol and iteration for compiled JavaScript
Ticket: CTK-JS-006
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
      Note: The ign ops this ticket compiles (regexp, get_iterator, array_from, call_spread, construct_spread)
    - Path: ttmp/2026/12/08/CTK-JS-007--apps-js-react-rendertostring-compiled-and-the-first-inline-caches/sources/census
      Note: The library census and the regular expressions each probe runs, the evidence for the feature set
    - Path: ttmp/2026/12/08/CTK-JS-007--apps-js-react-rendertostring-compiled-and-the-first-inline-caches/scripts/01-library-census.cjs
      Note: The census script
ExternalSources: []
Summary: "CTK-JS-006's design: a backtracking regular-expression engine of our own in rtq (a parser that compiles patterns at run time to a bytecode, and a matcher with an explicit backtrack stack), with the feature set the census of ms, cookie, semver, picomatch, acorn and React requires; RegExp and the string methods that use it; JSON; Map and Set as ordered hash tables; Symbol and the iteration protocol; URI functions; a minimal BigInt."
LastUpdated: 2026-12-09T00:00:00-05:00
WhatFor: "The design of CTK-JS-006, written before its code; it refines CTK-JS-002 design-doc/01 §3.7."
WhenToUse: "Before building or reviewing regular expressions, JSON, collections, symbols or iterators in compiled JavaScript."
---

# Regular expressions, JSON, Map and Set, Symbol and iteration for compiled JavaScript

## 1. Purpose and the user's request

After CTK-JS-003 and CTK-JS-004, compiled code has JavaScript's values, objects and the core of its library. Real packages
need more: five of the seven probed packages run regular expressions, React keys its internal state by `Map`, `Set`
and `Symbol.for`, cookie and the corpus print `JSON.stringify`, and spread and `for-of` go through iterators. This
ticket builds those parts, all owned: native code has no host whose `RegExp` it could borrow (the architecture §3.7).

The user's request, 2026-12-08: "can we compile ign tough?", "exactly, lower ign into mid and then generate native
code / wasm", "how would you break this into tickets?", then "ok, create the tickets and their design docs, and then
send off agents to build them (and have them keep diaries and all)", and "we don't care about timing for any of this
work, only once significantly bigger packages start working". The regular-expression engine is therefore chosen for
being one engine that works on every target with patterns made at run time, not for speed.

This document refines the shared architecture (CTK-JS-002 design-doc/01) §3.7 and builds on the designs of CTK-JS-003
(strings, exceptions, the host interface), CTK-JS-004 (objects, arrays, the library in rtq, §6.1) and CTK-JS-005 (the
collector's rules, §5.5).

## 2. Where this starts

Strings (one-byte and two-byte, cons strings, `Flatten`, the case-mapping tables generated from the pinned node:
CTK-JS-003 §5.2), names with a hash field (`Name`), the identity hash in `JSReceiver.properties` (CTK-JS-004 §5.2), objects,
arrays, accessors and `OwnPropertyKeys` (CTK-JS-004), `JSRegExp` objects with `source`, `flags` and `lastIndex` but no
matching (CTK-JS-004 §5.3, §5.8), `try … catch` in rtq (CTK-JS-003 §5.7.2), the collector's rule that no raw pointer into the
heap survives an allocation (CTK-JS-005 §5.5), the stress mode every builtin must pass (CTK-JS-005 §5.7).

## 3. Problem and evidence

### 3.1 What the packages run

The library census (CTK-JS-007's `scripts/01-library-census.cjs`, results in its `sources/census/`; node 24.18.0) wraps
every built-in function, runs each probe driver, counts calls made from the program (not from node's own files), and
records each regular expression when it is executed or constructed. Counts of patterns below are distinct (source,
flags) pairs. For this ticket's parts:

| Package | Regular expressions | Other parts of this ticket |
|---|---|---|
| React (renderToString) | 3 patterns, 13 executions: `/["'&<>]/` (escaping) and `/^[a-zA-Z][a-zA-Z:_\.\-\d]*$/` | `Symbol.for` 45, `Map` 9 made, `set` 82, `get` 6, `forEach` 2; `Set` 8 made, `add` 72, `clear` 10, `forEach` 11, `delete` 1; `Array.prototype[Symbol.iterator]` 2 |
| ms | 1 pattern, flag `i`, 3 executions | — |
| cookie | 3 patterns (classes of `\uXXXX` ranges), each run by `exec` and `test` | `encodeURIComponent`, `decodeURIComponent`, `JSON.stringify` |
| semver | 74 patterns, 76 made at run time by `new RegExp(string)`; flags `g` and `y`; counted quantifiers such as `{0,256}` in 35 | `String.prototype.match` 25, `replace` 19, `split` 248 (16 with a regular expression), `trim` 43 |
| picomatch | 6 patterns, 2 made at run time; lookahead `(?!…)`, `(?=…)` in 2, lazy quantifiers in 4 | — |
| acorn | 24 patterns, 19 made at run time; two classes of non-ASCII ranges thousands of characters long; `[^]`; lazy quantifiers; `RegExp.prototype.exec` 2569 calls | `Symbol.iterator` (a method defined on the parser's prototype) |
| fast-deep-equal | `/a/g` compared, not executed | — |

Flags seen: `g`, `i`, `y`. Not seen in any executed or constructed pattern: the `u`, `v`, `s`, `m` and `d` flags,
lookbehind, named groups, `\p{…}`. A static grep of the packages' files for lookbehind, named groups and `\p{` finds
none; one backreference exists, in picomatch's constants (`/(\\?)((\W)(\3*))/g`, `REGEX_SPECIAL_CHARS_BACKREF`), used
only for some inputs. Two consequences decide the engine:

1. **Patterns are made at run time.** semver builds 76 and acorn 19 with `new RegExp(string)`; picomatch compiles each
   glob to a pattern. A compiler from patterns to mid at build time cannot handle them in native code, which cannot
   generate code at run time until the roadmap's step 11. So the engine must parse and compile patterns at run time,
   in the runtime.
2. **The feature set is the non-Unicode (Annex B) grammar** that node applies to patterns without `u`, with counted,
   lazy and greedy quantifiers, lookahead, backreferences, classes with escapes and `\uXXXX` ranges, and the flags `g`,
   `i`, `y`.

### 3.2 What node prints

Under node 22.23.5, the error texts and formats this ticket reproduces:

```
new RegExp("(")             SyntaxError: Invalid regular expression: /(/: Unterminated group
new RegExp("a", "q")        SyntaxError: Invalid flags supplied to RegExp constructor 'q'
JSON.stringify(cyclic)      TypeError: Converting circular structure to JSON
                                --> starting at object with constructor 'Object'
                                --- property 'self' closes the circle
JSON.parse("{x")            SyntaxError: Expected property name or '}' in JSON at position 1 (line 1 column 2)
decodeURIComponent("%")     URIError: URI malformed
console.log(new Map([["a",1]]), new Set([1,"x"]), Symbol("d"), [Symbol.iterator])
                            Map(1) { 'a' => 1 } Set(2) { 1, 'x' } Symbol(d) [ Symbol(Symbol.iterator) ]
```

### 3.3 The corpus

Four corpus programs compile after CTK-JS-004 but need this ticket for node's output (CTK-JS-004 §9): strings
(`JSON.stringify`), literals (`/ab+c/gi.test`, `s.replace(/o/g, '0')`, spread of arrays and strings), construct (`new
Set`, `new Point(...args)`, `Math.max(...args)`), conversions (`Symbol('s')`, `BigInt(5)`, `typeof` of each).

## 4. Principles

1. **One engine, in the runtime.** The regular-expression parser, compiler and matcher are rtq, so that patterns made
   at run time work on every target. Compiling patterns to mid ahead of time is a later optimization for literals,
   not a second engine now (§6).
2. **The feature set is the evidence's**, plus what is cheap to add beside it (the `m` and `s` flags, `\b`). Anything
   else a pattern uses is a `SyntaxError`-like failure that names the feature, never a wrong match (§5.1.5).
3. **The specification's algorithms, observably.** `String.prototype.replace` calls the regular expression's
   `Symbol.replace` method, which calls its `exec` property, as the specification says; packages rely on the protocol
   only rarely, but a fast path that skips it is an optimization for later, with a guard.
4. **The host is the oracle.** Every part is tested differentially against node's own implementation on generated
   inputs (§7).
5. **rtq for all of it**, by CTK-JS-004's decision (§6.1 there).

## 5. Interfaces

### 5.1 The regular-expression engine

**Terms.** A *pattern* is the source text of a regular expression; its *flags* are the letters after it. To *compile*
a pattern is to turn it into a *program* for the matcher: a sequence of instructions in a byte array. The *matcher*
runs a program against a *subject* string from a start position and either fails or produces the *captures*: for each
capturing group, the start and end of the text it last matched. A *backtracking* matcher tries alternatives in order
and, when one fails, returns to the last choice point with the state it had there. This is the design of V8's
irregexp interpreter and of QuickJS's `libregexp`, whose instruction set the one below follows.

#### 5.1.1 Objects

```
class RegExpData extends HeapObject {   // runtime/regexp.rtq; a root map (heap.ts ROOT_MAPS)
  source: String;              // the pattern, flat, as given (error messages and RegExp.prototype.source)
  program: FixedArray;         // the instructions (§5.1.3): one Smi per word
  flags: int32;                // the parsed flags, V8's bits: g 1, i 2, m 4, y 8, u 16, s 32, d 128, v 256
  captureCount: int32;         // capturing groups, plus 1 for the whole match
  registerCount: int32;        // 2 × captureCount, then the counters and saved positions of quantifiers
}
class RegExpCompiler extends HeapObject { … }   // the parser's state while compiling (§5.1.2), garbage afterwards
```

*Changed while building (phase D, round 1), from the first version of this design:* the program is a `FixedArray` of
Smis, not a `ByteArray` of u16/i32 operands, and character classes are inline in it (an instruction `CLASS n` followed
by its n ranges), not a separate `classes` array. A word is read with one load and one shift where a byte array needs
four loads; inline ranges keep a program one object and make a class's instruction self-contained. Registers and the
backtrack stack are a `FixedArray` of Smis too. All three are declared classes the collector already visits (a Smi is
skipped), so no new layout is needed for them; `RegExpData` and `RegExpCompiler` are the two new classes, each with a
root map.

`JSRegExp.data` (CTK-JS-004 §5.3) holds the `RegExpData`. `new RegExp(pattern, flags)` and the `regexp` op compile at
once, so that a bad pattern throws `SyntaxError` when the object is made, as the specification requires. A literal is
compiled once per site: each `regexp` op has an image slot (initially `undefined`) that keeps the site's `RegExpData`
after the first evaluation, and each evaluation makes a new `JSRegExp` sharing it (V8 shares its boilerplate's data the
same way). The slot is in the image, so storing into it goes through CTK-JS-005's barrier.

**Entry points** (runtime/regexp.rtq), for phases A–C and E–G:

| Builtin | What it does |
|---|---|
| `RegExpParseFlags(flags: String): int32` | the flag bits, or -1 when a letter is not a flag or is repeated, or `u` and `v` are both given |
| `RegExpCompile(pattern: String, flags: String): RegExpData` | parses the flags and compiles; throws `SyntaxError` with V8's message (§5.1.2, §5.1.5) |
| `RegExpExecRaw(data: RegExpData, subject: String, start: int32): Object` | the match at or after `start` (only at `start` with `y`), retried from each later position: a `FixedArray` of 2 × captureCount Smis (start and end of each capture, -1 when unset; capture 0 the whole match), or `null`; `null` when `start` is past the end. It flattens the subject and allocates its stack before matching and the result after it, never during |

`g` does not change a raw match: `lastIndex` is RegExpBuiltinExec's (§5.2), which passes it as `start`.

#### 5.1.2 The parser and compiler

Two passes over the flattened pattern, in rtq:

1. **Scan**: count capturing groups (needed before parsing, because in the Annex B grammar `\5` is a backreference
   only when there are at least five groups, and otherwise an octal escape or, for `\8` and `\9`, the digit itself).
2. **Parse and emit**: recursive descent over the grammar of ECMA-262 §22.2.1 with Annex B.1.2 (the grammar node
   applies without `u`), emitting instructions directly into a growable `FixedArray`. Jumps are **relative** to their
   instruction, so that a quantifier or a `|` found after its operand is compiled by inserting its instruction before
   the operand's code, which moves unchanged. Character classes are collected as range lists, sorted and merged; the
   escapes `\d \D \w \W \s \S` are predefined range lists (`\s` is the specification's White Space and Line Terminator
   set: U+0009–000D, U+0020, U+00A0, U+1680, U+2000–200A, U+2028, U+2029, U+202F, U+205F, U+3000, U+FEFF). With `i`,
   a class's list is closed under canonicalization (§5.1.4) before it is emitted. Recursion depth is bounded by the
   group nesting of the pattern; deeper than 256 is a `SyntaxError` ("Regular expression too large"), where V8, whose
   parser keeps its own stack, accepts any depth.

Error messages are V8's text, `Invalid regular expression: /<pattern>/<flags>: <reason>` with V8's reasons for the
cases the non-Unicode grammar has (`Unterminated group`, `Unmatched ')'`, `Invalid group`, `Nothing to repeat`,
`numbers out of order in {} quantifier`, `Unterminated character class`, `Range out of order in character class`,
`\ at end of pattern`, `Invalid capture group name`, `Too many captures`), and `Invalid flags supplied to RegExp
constructor '<flags>'`. Each is checked against node's message (§7.3).

#### 5.1.3 The program

Each instruction is an opcode word followed by its operand words. `L` is a jump target, stored relative to the
instruction's own position; `r` a register (captures first: capture `n` is registers 2n and 2n+1).

| Opcode | Instruction | Meaning |
|---|---|---|
| 0 | `MATCH` | success |
| 1 | `CHAR c` | the subject's code unit at the position is `c`: advance; else fail |
| 2 | `CHAR_I c` | the same after case canonicalization (§5.1.4) of the subject's unit; `c` is canonical |
| 3, 4 | `ANY` / `ANY_ALL` | any code unit except a line terminator (`.` without `s`) / any code unit (`.` with `s`) |
| 5, 6 | `CLASS n ranges…` / `NOT_CLASS n ranges…` | the unit is (not) in one of the n sorted ranges `[from, to]` (binary search) |
| 7, 8 | `CLASS_I n …` / `NOT_CLASS_I n …` | the same for the unit's canonical form, the ranges closed under canonicalization |
| 9, 10 | `LINE_START` / `LINE_START_M` | `^`; with `m`, also after a line terminator |
| 11, 12 | `LINE_END` / `LINE_END_M` | `$`; with `m`, also before a line terminator |
| 13, 14 | `WORD_BOUNDARY` / `NOT_WORD_BOUNDARY` | `\b` / `\B` |
| 15 | `SAVE r` | register r := position |
| 16 | `RESET a b` | registers a … b-1 := unset (-1): a quantified group's captures, at each iteration |
| 17, 18 | `SPLIT_GREEDY L` / `SPLIT_LAZY L` | a choice point: continue after it and on failure at L / the reverse |
| 19 | `JUMP L` | continue at L |
| 20 | `SET_COUNTER r` | register r := 0, entering a counted loop |
| 21 | `LOOP r min max lazy L_exit` | the head of a counted loop `{min,max}`: below `min` iterations into the body; at `max` to L_exit; in between a choice, the body first unless `lazy` |
| 22 | `LOOP_BACK r L_head` | after the body: register r += 1, continue at L_head |
| 23 | `SAVE_POSITION r` | register r := position (before a quantifier's body that may match empty) |
| 24 | `CHECK_PROGRESS r c min` | fail when the position is still register r's and the iteration was not one of the `min` required ones (counter c, or -1 when every iteration is optional): ECMA-262's RepeatMatcher step that ends an iteration matching empty |
| 25, 26 | `LOOKAHEAD L_end` / `NEGATIVE_LOOKAHEAD L_end` | push a lookahead frame and run the body from the current position |
| 27 | `LOOKAHEAD_END` | the body matched: drop the frames it pushed and its own frame; positive: back to its position, keeping the body's captures, continue at its L_end; negative: fail |
| 28, 29 | `BACKREF n` / `BACKREF_I n` | the text of capture n follows (case-insensitively); an unset capture matches empty |

`x?` and `x*` compile to a split (and a jump back); every other quantifier to `SET_COUNTER`, `LOOP` and `LOOP_BACK` with
a counter register, so `{0,256}` costs one loop, not 256 copies. `SAVE_POSITION`/`CHECK_PROGRESS` are emitted only when
the operand can match empty, `RESET` only when it holds captures. A quantifier `{n,m}` whose numbers exceed 2^30 - 1 is
clamped to it, which no string can reach (V8 clamps to 2^31 - 1).

#### 5.1.4 The matcher

`RegExpExecRaw` runs the program on `Flatten(subject)`, reading code units by the subject's encoding. Its state is the
position, `pc`, and the registers (captures, counters, saved positions); its **backtrack stack** holds frames of
(`pc` and kind, position, a copy of every register): a choice point's, or a lookahead's, which a failure of the body
pops (positive: keep failing; negative: restore and continue after it) and `LOOKAHEAD_END` finds as the topmost
lookahead frame. Copying all registers at each choice point, as QuickJS does, is the simplest correct way to restore
them; it costs time proportional to the number of registers, which does not matter now.

The matcher **does not allocate** while it runs, so that the collector cannot move the subject under it (CTK-JS-005
§5.5): its registers and backtrack stack live in a `FixedArray` allocated before the match. When the stack is full, the
match is abandoned, a twice-larger array is allocated, and the match is run again from the same start position; the
result is the same, since matching has no side effects. Past 64 MiB of stack the match throws `RangeError: Maximum call
stack size exceeded`, V8's behaviour for a regular expression whose backtracking exhausts its stack.

Case-insensitive matching without `u` uses the specification's Canonicalize: a code unit maps to its upper case when
that is one code unit and does not take a non-ASCII unit to an ASCII one. The case mapping is **one table for the
runtime**, `runtime/case.rtq`, generated from the pinned node 22.23.5 by `apps/js/tools/gen-case-table.mjs`:
toUpperCase's and toLowerCase's one-unit mappings as runs (from, to, delta, stride) in rtq string constants,
binary-searched (186 and 173 runs), and the mappings longer than one unit (102 for toUpperCase, such as `ß` → `SS`; one
for toLowerCase, `İ`) as sorted entries. `String.prototype.toUpperCase`/`toLowerCase` (strmethods.rtq's `ToUpperUnit`,
`ToLowerUnit`, `MapCase`) read all four; Canonicalize is `ToUpperUnit` with the ASCII rule (ſ and ı stay). The
generator checks that the tables give node's `toUpperCase` and `toLowerCase` of every code unit back, that
Canonicalize is idempotent, and that node's own `/c/i` agrees with it on every unit and its case relatives (67969
pairs). Not in the table: the final sigma (node's `toLowerCase` maps `Σ` to `ς` at a word's end) and letters of the
supplementary planes (a surrogate pair maps as two units); neither matters to Canonicalize without `u`.
For classes, the compiler adds to the range list the canonical form of every member whose canonical form differs (the
units the upper table moves, but for a non-ASCII unit to an ASCII one: 1169 units); since Canonicalize is idempotent,
"the canonical form of the unit is in the closed list" is exactly the specification's "some member has the same
canonical form".

*Changed at the merge with CTK-JS-003 (step 7 of the diary):* the first version generated `runtime/regexp-case.rtq`,
Canonicalize's runs alone, while CTK-JS-003's `ToUpperUnit`/`ToLowerUnit` mapped Latin-1, Greek and Cyrillic by hand;
the two are now the one table above (CTK-JS-003 design-doc/01 §13 change 13 left the reconciliation to this merge).

A match from position `p` that fails is retried from `p + 1` unless the flag `y` (sticky) is set, as RegExpBuiltinExec
does; a program that starts with `LINE_START` (a pattern whose every match starts with `^`, without `m`) is tried only
at position 0.

#### 5.1.5 What is refused

The `u`, `v` and `d` flags, lookbehind (`(?<=`, `(?<!`) and named groups (`(?<name>`) compile to a `SyntaxError` whose
message is V8's form with the reason `<feature> is not supported by this engine` (`The 'u' flag`, `The 'v' flag`, `The
'd' flag`, `Lookbehind`, `Named capture groups`). A program that uses one fails visibly at the pattern's construction,
the error naming the feature; none of the probes does (§3.1). Without named groups, `\k` is the letter `k` and
`\p{…}` the letters `p{…}`, as in node, so neither needs a refusal of its own. Each is a known addition: lookbehind runs
the body backward (QuickJS's `prev` instructions), named groups need a `groups` object, `u` reads code points instead
of units and needs Unicode case folding and property tables, `d` an `indices` array in `exec`'s result.

**A known difference from V8: group nesting deeper than 256.** The parser recurses once per group, so a pattern whose
groups nest deeper than 256 is a `SyntaxError` with V8's form and its "too large" reason, `Invalid regular expression:
/<pattern>/<flags>: Regular expression too large`, where V8 (whose parser keeps its own stack) accepts any depth. A
program that hits it fails visibly at the pattern's construction; none of the census's patterns nests deeper than a few
levels. 256 levels are accepted (tested). Removing the limit means an explicit parser stack; kept for now (the
coordinator, 2026-12-08).

### 5.2 RegExp and the string methods that use it

All follow ECMA-262 §22.2.6–7 and §22.1.3 step by step, as rtq builtins:

| Builtin | Notes |
|---|---|
| `RegExp(pattern, flags)`, `new RegExp(…)` | IsRegExp (with `Symbol.match`), the copy-of-a-regexp case, flags validated |
| `RegExp.prototype.exec` | RegExpBuiltinExec: `lastIndex` read with ToLength, honoured for `g` and `y`, written back; the result is an array with `index`, `input` and `groups` (`undefined`) as its first three in-object properties after `length` (a map V8 also has, `JSRegExpResult`), captures as strings or `undefined` |
| `test`, `toString`, `Symbol.match`, `Symbol.matchAll` (with its `RegExpStringIterator`), `Symbol.replace` (with GetSubstitution: `$$`, `$&`, `` $` ``, `$'`, `$n`, `$nn`), `Symbol.search`, `Symbol.split` (with SpeciesConstructor and a sticky copy of the regexp, as specified) | each calls the regexp's `exec` through RegExpExec, observably |
| `String.prototype.match`, `matchAll`, `replace`, `replaceAll`, `search`, `split` | dispatch to the argument's `Symbol.*` method when it has one, else the string algorithms (CTK-JS-004's `split` with a string; `replace` with a string pattern and a function or string replacement) |

### 5.3 JSON

`JSON.stringify(value, replacer, space)` is SerializeJSONProperty with `toJSON`, a replacer function or array, the gap
from `space` (a number up to 10 or a string's first 10 units), QuoteJSONString (the well-formed form: lone surrogates
as `\udXXX` escapes), numbers by CTK-JS-003's `NumberToString` (non-finite as `null`), keys in CTK-JS-004's `OwnPropertyKeys`
order, and cycle detection on a stack of the objects being serialized, throwing node's message (§3.2) with the
constructor's name and the property that closes the circle. `JSON.parse(text, reviver)` is a recursive-descent parser
over the flattened text that builds fast-mode objects and arrays through CTK-JS-004's definitions, numbers through
CTK-JS-003's decimal conversion, and calls the reviver bottom-up; its errors are node's texts (`Unexpected token`,
`Expected property name or '}' in JSON at position n (line l column c)`, `Unexpected end of JSON input`). The
inspector's `%j` (CTK-JS-003 §5.8) uses `JSON.stringify`.

### 5.4 Map and Set

```
class OrderedHashTable extends FixedArray {}
//  objects[0] number of live entries (Smi)      objects[1] number of deleted entries (Smi)
//  objects[2] number of buckets, a power of 2   objects[3…3+B-1] buckets: the index of the bucket's first entry, or -1
//  then 2B entries of (key, value, next-in-chain) for a map, (key, next-in-chain) for a set, in insertion order;
//  a deleted entry's key is the_hole
class JSMap extends JSObject { table: OrderedHashTable; }        // @24
class JSSet extends JSObject { table: OrderedHashTable; }
class JSMapIterator extends JSObject { table: OrderedHashTable; index: Smi; kind: Smi; }   // kind: keys, values, entries
class JSSetIterator extends JSObject { table: OrderedHashTable; index: Smi; kind: Smi; }
```

This is V8's `OrderedHashMap`: chaining within buckets, entries appended in insertion order (which is the iteration
order the specification requires), deletion leaving a hole. When the entries are full, the table is rehashed into a new
one (twice the buckets if more than half are live, the same otherwise), and the **old table is kept as a forwarding
record**: its slot 0 points to the new table and its entries area lists the indices of the removed holes, so that an
iterator or a `forEach` in progress on the old table moves to the new one with its index adjusted (V8's
`OrderedHashTable::Rehash` and `Transition`). This is what makes the specification's rule hold that entries added
during `forEach` are visited and deleted ones are not; React's `Set.prototype.forEach` (11 calls) and `clear` (10) run
in the same render.

**Keys** are compared by SameValueZero and hashed by kind: a Smi by its value; a HeapNumber by its bits after mapping
-0 to +0 (a HeapNumber holds no integer in Smi range, CTK-JS-003); NaN to one fixed hash; a string by its content hash
(CTK-JS-003's hash field, which also makes one-byte and two-byte equal strings hash alike); a symbol by its hash field; an
oddball by its kind; a BigInt by its value; any receiver by its identity hash (CTK-JS-004: created on first use, stored in
`properties`, never an address, because CTK-JS-005 moves objects).

Builtins: `Map` (from an iterable of pairs), `get`, `set`, `has`, `delete`, `clear`, `forEach`, `size`, `keys`,
`values`, `entries`, `Symbol.iterator`; `Set` likewise with `add`; the iterators' `next`. `WeakMap` and `WeakSet` are
not built (none called in the census; CTK-JS-005's open question 5).

### 5.5 Symbol

```
class Symbol extends Name {         // Name: map @0, hashField @8
  flags: int32;                     // @12  bit 0 private (never visible to JavaScript), bit 1 well-known, bit 2 registered (Symbol.for)
  description: String | Undefined;  // @16
}                                   // 24 bytes
```

A symbol's hash field is set at creation from a counter mixed by the same hash function as strings, so every symbol has
a fixed hash. Symbols are property keys wherever names are (CTK-JS-004's descriptors and dictionaries hold `Name`s);
`OwnPropertyKeys` lists them last; `Object.keys` and for-in skip them; `Object.getOwnPropertySymbols` lists them.
`Symbol(description)`, `Symbol.for(key)` and `Symbol.keyFor` (the registry is a NameDictionary in the image from
strings to symbols), `Symbol.prototype.toString` and `description`; ToString of a symbol throws `TypeError: Cannot
convert a Symbol value to a string` (CTK-JS-003's `ToString` gains the case); `typeof` is `"symbol"`. The well-known
symbols are roots: `iterator`, `asyncIterator`, `hasInstance`, `isConcatSpreadable`, `match`, `matchAll`, `replace`,
`search`, `species`, `split`, `toPrimitive`, `toStringTag`, `unscopables`. With them, the hooks CTK-JS-003 and CTK-JS-004
left are filled in: ToPrimitive consults `Symbol.toPrimitive`, `instanceof` `Symbol.hasInstance`, `concat`
`Symbol.isConcatSpreadable`, `Object.prototype.toString` `Symbol.toStringTag`. CTK-JS-004's private
`elements_transition_symbol` becomes a private symbol of this class.

### 5.6 Iteration

The iteration protocol (ECMA-262 §7.4) as rtq builtins: `GetIterator(obj)` (look up `Symbol.iterator`, call it, check
the result is an object: `TypeError: x is not iterable` otherwise), `IteratorStep`, `IteratorValue`, `IteratorClose`
(calling `return`, used by rtq builtins that stop early, through rtq's `try … catch`). Built-in iterators: arrays
(`values`, `keys`, `entries`, and `Array.prototype[Symbol.iterator]` = `values`), strings (by code point), `arguments`
objects, Map and Set, the RegExp string iterator. The ign ops that use the protocol: `get_iterator` (the bytecode then
calls `next` itself, CTK-JS-001's translation), `array_from` (spread into an array literal), `call_spread` and
`construct_spread` (spread arguments: the iterable's values copied into the argument area of CTK-JS-002's convention).
`Array.from`, `Object.fromEntries` from any iterable, and `Map`/`Set` constructors use the same builtins. Generators
are not part of this ticket (the census found no `function*` in any probe's run code).

### 5.7 The rest of the library these packages need

| Function | For |
|---|---|
| `encodeURIComponent`, `decodeURIComponent`, `encodeURI`, `decodeURI` (UTF-8, `URIError: URI malformed`) | cookie |
| `Number.prototype.toString(radix)`, `toFixed`, `toPrecision` | packages that format numbers (none of the probes' run code; React's `toString(32)` for `useId` is at react-dom-server-legacy line 3430, not run by the probe; added when a ladder package needs them) |
| `BigInt(n)` for safe integers, `typeof` `"bigint"`, ToString, `===` and `==`, ToBoolean, the inspector's `5n` | conversions.js (CTK-JS-004's proposed change 3). `class BigInt extends HeapObject { bitfield: int32; digits[length]: uint64; }`, V8's layout, so that arithmetic can be added; arithmetic on BigInts aborts naming the operation until then |
| the inspector for Map, Set, symbols as keys and values, RegExp | node's formats (§3.2), in CTK-JS-004's rtq port of `inspect.js` |

### 5.8 tjs ops added by this ticket

| tjs op | From ign | Lowered to |
|---|---|---|
| `create_regexp {pattern, flags, site}` | `regexp` | builtin `CreateRegExpLiteral(site slot, pattern, flags)` |
| `get_iterator` | `get_iterator` | builtin `GetIterator` |
| `spread_into_array` | `array_from` | builtin `IterableToList` |
| `call_spread`, `construct_spread` | the same | builtins that spread the last argument into a fresh argument area, then CTK-JS-003's call or CTK-JS-004's construct |

## 6. Alternatives considered

| Decision | Alternative | Why not |
|---|---|---|
| A backtracking interpreter in rtq | compiling each pattern to mid at build time (V8's irregexp native mode, ahead of time) | patterns made at run time (semver 76, acorn 19, every picomatch glob) cannot be compiled ahead of time in native code before step 11; an ahead-of-time compiler for literals is a later optimization over the same parser, sharing its program format |
| — | an automaton (Thompson NFA, lazy DFA as in RE2) | linear time, but backreferences and lookahead (both used: picomatch) are not regular; ECMAScript's leftmost-first semantics with captures needs a backtracking or a Pike VM with priorities, the latter more complex and still without backreferences |
| — | the parser in TypeScript at build time for literals plus rtq at run time | two parsers to keep in agreement; the run-time one is needed anyway |
| Copying capture registers at each choice point | an undo trail of register changes | the trail is faster for patterns with many groups; copying is simpler and correct; a trail is an internal change of the matcher later |
| Restart with a bigger stack instead of growing in place | allocate during matching | allocation may move the subject (CTK-JS-005); restarting is correct because matching has no effects |
| The full protocol (`exec` through `Symbol.replace`) | V8's fast paths for unmodified regexps | an optimization with a guard (the regexp's map and prototype unchanged); later, with timing |
| V8's OrderedHashTable for Map and Set | a NameDictionary-like open-addressing table with an insertion-order array | deletion during iteration and rehash during `forEach` would need the same forwarding; V8's structure has it built in |
| Refusing `u`, lookbehind, named groups with a named error | implementing them now | no probe uses them; each is a bounded addition when a ladder package needs it, and refusing loudly prevents a wrong match |

## 7. Invariants and tests

1. **The engine against node, differentially.** For each pattern of the census (the 111 distinct patterns in
   `sources/census/*.json`) and each of a set of generated subjects (strings drawn from an alphabet made of the
   pattern's literal characters, class boundaries and a few others, with lengths 0 to 64), `exec` from every start
   position must give node's result: match or not, captures, `index`, `lastIndex` for `g` and `y`. Run on Wasm and
   native code for all, on mid's interpreter for a sample.
2. **A pattern fuzzer**: random patterns from the supported grammar (depth ≤ 4, including counted and lazy quantifiers,
   lookahead, backreferences, classes, `i`), each run on generated subjects against node, with a step budget in both
   (node's runs are bounded by input length; patterns whose node run exceeds a budget are discarded as catastrophic).
   Seeded, so failures reproduce.
3. **Syntax errors**: every message of §5.1.2 against node's, for a table of bad patterns.
4. **JSON**: round trips of generated values through both engines; `stringify` with replacers, `space`, `toJSON`,
   cycles; `parse` of generated JSON and of a table of malformed texts, messages compared.
5. **Map and Set**: a corpus program that inserts, deletes, re-inserts, clears and iterates with `forEach` and
   iterators while mutating (including during a rehash), printing every visited entry; node's output is the oracle.
6. **Symbols and iteration**: a corpus program over well-known-symbol hooks (`Symbol.toPrimitive`,
   `Symbol.iterator` on a user object, `Symbol.hasInstance`), spread of strings with surrogate pairs, early exit from
   iteration (calling `return`).
7. **Under stress**: every test above built with `--gc-interval 1 --verify-heap` (CTK-JS-005).

## 8. Phases, in build order

- **A. Symbol.** The class, the registry, well-known symbols, symbols as keys; the hooks in ToPrimitive, `instanceof`,
  `concat`, `Object.prototype.toString`. Gate: conversions.js (with BigInt, phase F).
- **B. Iteration.** The protocol, the built-in iterators, the four ign ops. Gate: spread in construct.js and
  literals.js.
- **C. Map and Set.** Tables, forwarding on rehash, iterators, `forEach`. Gate: construct.js, the program of §7.5.
- **D. The engine.** Parser and compiler, the matcher, `exec`, `test`; then the protocol methods and the string
  methods. Gate: literals.js; the differential tests of §7.1 and §7.2.
- **E. JSON and URI functions.** Gate: strings.js; §7.4.
- **F. BigInt (minimal), radix formatting if needed, the inspector's new cases.**
- **G. The ladder.** ms, cookie, semver, picomatch, acorn compiled whole, fixing what each needs.

## 9. Done when

The index says: ms, cookie, semver, picomatch and acorn run compiled, natively, with node's output. Made concrete:

- **ms, cookie, semver, picomatch, acorn**, each bundled with its driver by CTK-JS-001's ladder, compiled whole, print
  node's output natively on x86-64 (AArch64 in the gate), on Wasm under node, and under CTK-JS-005's stress mode (on
  mid's interpreter at the ladder suite's interval);
- **the four corpus programs** strings, literals, construct and conversions print their `.stdout` on every engine, so
  that all 25 corpus programs are compiled whole with node's output;
- the differential tests of §7.1–7.6 pass, and the corpus programs of §7.5 and §7.6 are added (captured with node
  22.23.5);
- apps/js's tests pass in both modes; `npm run gate -- checkpoint --base <the commit the branch started from>` passes at the ticket's milestone (`npm run gate -- test --base …` while working, AGENTS.md), and the coordinator's `npm run gate -- pr` on the pull request's final tree.

acorn has two dependencies outside this ticket, both on the front end (CTK-JS-001): its identifier classes are two-byte
string constants (`nonASCIIidentifierStartChars`), which the listing does not give exactly (CTK-JS-003's open question 5);
and its module function uses `DefineKeyedOwnProperty` 15 times (object literals with numeric keys), a bytecode
CTK-038's translator lacks (CTK-JS-007's `sources/census/bytecodes-used.txt`, made by its `scripts/03-bytecodes-used.sh`:
of the bytecodes the five packages' run functions use, the others missing are `CreateCatchContext`,
`SetPendingMessage`, `CreateArrayLiteral` and `ReThrow`, all in CTK-JS-001's scope).

## 10. Open questions

1. **Catastrophic backtracking.** A pattern like `(a+)+b` takes exponential time in node too; the engine has no step
   limit, so a program that hangs in node hangs here. The differential fuzzer discards such patterns.
2. **The literal cache's lifetime.** A site's `RegExpData` lives in the image forever; programs that evaluate a literal
   once pay nothing for it, and a site evaluated many times shares one compilation. Fine until a program compiles
   thousands of distinct dynamic patterns (picomatch per glob): the data of `new RegExp` objects is collected with
   them.
3. **The `u` flag** comes first among the refused features if a ladder package needs it; it needs the case-folding
   tables of Unicode (generated from the pinned node like CTK-JS-003's) and code-point reading.
4. **Fast paths for unmodified regexps** (V8's `IsFastRegExp`): with timing, after CTK-JS-007.
5. **`JSON.parse`'s error positions** for multi-line inputs: node computes line and column; the parser tracks them,
   tested on the table of §7.4.

## 11. What this ticket hands to the next ones

- To **CTK-JS-007**: everything React's census names except what CTK-JS-003 and CTK-JS-004 built (Map, Set, `Symbol.for`, the
  escaping regular expressions, iteration); the census and syntax scripts with their results, as the method for
  finding what else React needs; the regexp literal site slots, which are feedback-like per-site state beside the
  feedback vectors CTK-JS-007 introduces.

## 12. Changes proposed to the architecture

1. **Iteration and spread are this ticket's** (the architecture lists "a regular-expression engine; RegExp, the
   string methods that use it, JSON, Map and Set, Symbol"): the iteration protocol is keyed by `Symbol.iterator`, so
   it comes with Symbol; construct.js and literals.js need it.
2. **A minimal BigInt is this ticket's** (CTK-JS-004's proposed change 3): `BigInt(n)`, `typeof`, ToString, equality;
   arithmetic later.
3. **URI functions are this ticket's** (cookie calls them; no ticket named them).
4. **Four corpus programs' node output** (strings, literals, construct, conversions) is gated here rather than in
   CTK-JS-004 (CTK-JS-004's proposed change 2).
