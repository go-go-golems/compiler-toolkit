---
Title: 'The package ladder and the front end''s gaps: constants from the source, exceptions in ign, the ladder harness and its gate'
Ticket: CTK-JS-001
Status: active
Topics:
    - compiler
    - javascript
    - typescript
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "How CTK-JS-001 lets real npm packages run on the ign interpreter: exact constants and literal boilerplates recovered from the program's source (acorn, for apps/js only), exceptions in ign as a pending exception checked after each throwing op, the package ladder (pinned tarballs, esbuild bundles, node 22 captures) and its gate suite, node 22 on the gate hosts as fetched data."
LastUpdated: 2026-12-08T20:49:48.204244549-05:00
WhatFor: "The design CTK-JS-001 is built to; its decisions, alternatives, invariants and phases."
WhenToUse: "Before changing apps/js's importer, translator or interpreter for real packages, or the ladder."
---

# The package ladder and the front end's gaps: constants from the source, exceptions in ign, the ladder harness and its gate

## Executive Summary

<!-- Provide a high-level overview of the design proposal -->

## Problem Statement

<!-- Describe the problem this design addresses -->

## Proposed Solution

<!-- Describe the proposed solution in detail -->

## Design Decisions

<!-- Document key design decisions and rationale -->

## Alternatives Considered

<!-- List alternative approaches that were considered and why they were rejected -->

## Implementation Plan

<!-- Outline the steps to implement this design -->

## Open Questions

<!-- List any unresolved questions or concerns -->

## References

<!-- Link to related documents, RFCs, or external resources -->

## 1. Problem

The ign interpreter (CTK-038) runs the corpus, 24 small programs written around what node's bytecode listing gives
exactly. Real packages are not written that way. On 2026-12-08 seven of them (ms 2.1.3, fast-deep-equal 3.1.3, cookie
1.1.1, semver 6.3.1, picomatch 4.0.4, acorn 8.17.0, React 19.2.7's `renderToString`), each bundled by esbuild with a
small driver, all failed before printing anything (`sources/probes-2026-12-08/`). Every failure is one of three causes:

| Cause | Example from the probes | Count over the seven |
|---|---|---|
| a literal's boilerplate: V8 prints `<ObjectBoilerplateDescription[8]>` and `<ArrayBoilerplateDescription …, <FixedArray[3]>>`, not the contents | `f0 @20: CreateObjectLiteral [4], [4], #41` (esbuild's `{ exports: {} }`) | every package |
| a handler table: try/catch/finally | `__require @3: its handler table` (esbuild's own helper) | every package |
| a number V8 prints with six digits | `ms … @66: LdaConstant [5]: … not integral` (`365.25`) | ms |

Behind them wait the bytecodes the translator has no entry for yet: `CreateArrayLiteral`, `CreateCatchContext`,
`SetPendingMessage`, `ReThrow`, `CreateMappedArguments`, `GetTemplateObject`, the class and `super` forms, the
generator forms, `CallRuntime` of runtime functions not implemented (`DefineAccessorPropertyUnchecked`, …),
`InvokeIntrinsic` (`_CopyDataProperties`, …), `CallJSRuntime`, `CallRuntimeForPair`.

The ticket's done-when: the ladder through acorn runs on the ign interpreter with node's output; React's
`renderToString` too if it gets there. Timing is not measured (the user: "we don't care about timing for any of this
work, only once significantly bigger packages start working").

## 2. Evidence: what node 22 prints and where the values are

Probes under node v22.23.5 (V8 12.4.254.21), read with V8's sources at that tag (`ast.cc`, `parser.cc`,
`parser-base.h`, `bytecode-generator.cc`, `bytecode-array-builder.cc`, in `~/.cache/ctk-js/v8-12.4.254.21/`, sha256s
in the diary):

1. **A literal's bytecode carries no position of its own.** `BytecodeGenerator::VisitObjectLiteral` and
   `BuildCreateArrayLiteral` never call `SetExpressionPosition`; the position printed before a `CreateObjectLiteral`,
   when there is one, is the last one set: the statement's (`return [o, …]` prints the `return`'s offset), or a
   property value's (`e: {…}` prints the `{`). Nested literals that are array elements usually have none. The
   brief's hope that "the listing carries source positions for CreateObjectLiteral" holds only by accident.
2. **The boilerplate is exactly what V8's `ast.cc` says.** An object literal's boilerplate holds its properties up to
   the first computed key or spread (`__proto__` excluded), in order; `ObjectBoilerplateDescription[n]` has n = 2 × that
   count in every probe (`{x:1,[k]:2,y:3}` → [2], `{get g(){}, h:2}` → [4], `{m(){}, __proto__:null, n:1}` → [4] with the
   null-prototype flag). A value that is a literal, or a nested object or array literal that is "simple" (all of its
   values compile-time values, recursively), is stored; any other value is `uninitialized` and a
   `DefineNamedOwnProperty` (or an accessor's `CallRuntime [DefineAccessorPropertyUnchecked]`) follows. An array
   literal's boilerplate holds its elements up to the first spread (`FixedArray[k]`, k that count; holes as holes); its
   elements kind is computed from the constant elements (PACKED_SMI, PACKED_DOUBLE with a `FixedDoubleArray`,
   PACKED/HOLEY_ELEMENTS); non-constant elements are stored with `StaInArrayLiteral`.
3. **What a "literal" is to V8** is decided by its parser: number, string, boolean and null literals, a template
   without substitutions, and the folds of `Parser::ShortcutNumericLiteralBinaryExpression` (`+ - * / % | & ^ << >> >>>
   **` on two number literals) and `BuildUnaryExpression` (`-`, `+`, `~` on a number literal; `!` on any literal).
   `void 0` and `undefined` are not literals: `i: void 0` is stored after the literal is made.
4. **The flags are checkable.** `CreateObjectLiteral`'s flag byte is V8's AggregateLiteral flags (bit 0 shallow, bit 3
   fast elements, bit 4 null prototype) plus bit 5 (fast clone); a boilerplate with a nested literal is not shallow.
5. **Handler tables** are as the guide's §5.5 says: rows `(from, to) -> handler (prediction, data)`, nested ranges
   listed outer first, `data` the register holding the context to restore; the handler starts with the exception in
   the accumulator. A `try/finally` keeps a token and the exception in registers and ends with `SwitchOnSmiNoFeedback`
   and `ReThrow`; `catch (e)` makes `CreateCatchContext r, [scope]` (a context whose slot 2 is the exception);
   `SetPendingMessage` swaps V8's pending message with the accumulator around the handler.
6. **Positions are offsets into the program's text** as the driver read it: `vm.compileFunction` adds no wrapper
   (`{` of the first literal of `lit.js` at its offset, 28).

## 3. Principles

- **Exact or refused.** A value the importer cannot establish exactly stays `inexact` and the translator refuses the
  instruction that needs it, naming why, as CTK-038 does. Recovery from the source never guesses: two candidates that
  V8 would print alike, a count of literals that does not match, a boilerplate size or flag that disagrees, all refuse.
- **The source is the second witness, the listing the first.** Everything recovered from the source is checked against
  what the listing does print: a number's six digits, a boilerplate's size, elements kind and depth, a position where
  there is one.
- **The interpreter is the reference.** Its semantics must be V8's for every program it accepts; anything V8 does that
  it does not model is a refusal or an internal error, never a quiet difference.
- **Exceptions in ign are explicit control flow**, in a shape the compiled tiers can lower (architecture §3.5): the
  interpreter must not depend on a host mechanism that mid cannot mirror.
- **The ladder is standing tooling**, reproducible by one command (downloads pinned by sha256, outside the repository),
  and a gate suite, as apps/c/realworld is.

## 4. Constants and literals from the source

### 4.1 The parser: acorn, for apps/js only

The source has to be parsed as JavaScript: to find each bytecode function's extent, its literals in V8's order, and
its number literals with V8's folds. Two choices:

| Option | For | Against |
|---|---|---|
| **acorn** (8.19.0, MIT, no dependencies) as a dependency of apps/js | complete ES2025 with exact offsets, the de-facto reference parser; acorn is on the ladder already | a third-party dependency in an app (allowed: AGENTS.md restricts the toolkit, not apps; the commit says why) |
| a parser of our own | no dependency; the first piece of step 12 (an own front end) | a full JavaScript parser (regular expressions versus division, templates, ASI, classes, destructuring) only to read literals; months of the wrong work now |

**Decision: acorn**, pinned exactly, in apps/js's `dependencies`. The toolkit stays dependency-free. Step 12, when it
comes, replaces it with the project's own parser behind the same module (`src/source.ts`). 8.19.0 (2026-10-05) is
older than the user's `min-release-age = 7`.

### 4.2 Mapping bytecode functions to the source's functions

`importProgram(listing, source?)` takes the program's text (the corpus's `.js`, the bundle the ladder captured). The
root is the whole text (the driver compiles it as a function body). Each other function is found among the **direct
child functions** (function declarations and expressions, arrows, methods, accessors) of its parent's source function,
the parent being the function whose constant pool names it: the child is the one whose range contains every source
position of the function's listing. Siblings do not overlap, so at most one contains a given position. A function with
no positions, or none that fits, has no source function, and its inexact constants stay inexact.

### 4.3 Literals: aligning the bytecode's literals with the source's

For a function with any `CreateObjectLiteral` or `CreateArrayLiteral`, the importer lists the source's literals that
V8 materializes with one of those two bytecodes, in the order V8's bytecode generator visits them:

- object literals that are not empty and do not start with a spread (`{}` is `CreateEmptyObjectLiteral`, `{...x, …}`
  is `CloneObject`), array literals that are not empty and do not start with a spread, and the argument list of a call
  or `new` with a spread that is not last (V8 builds it as an array literal);
- in source order, pre-order (an outer literal before the non-constant literals inside it), skipping nested functions,
  and skipping a nested literal that is a compile-time value of its parent (it is part of the parent's boilerplate);
- with V8's reorderings: a `for` statement's update after its body, a `switch`'s case tests before its bodies;
- with V8's dead code removed: statements after `return`, `throw`, `break` and `continue` in a block, the branch of an
  `if`, `?:`, `&&`, `||`, `??` a literal condition rules out, `while (false)`, `for (…; false; …)`.

The bytecode's own list is its `CreateObjectLiteral`/`CreateArrayLiteral` instructions in offset order (which is the
order V8 emitted them). The two lists must have the same length, and each pair must agree on: the kind; the boilerplate
size (2 × the properties before the first computed key, or the elements before the first spread); for arrays the
elements kind V8 printed; the shallow bit of the flags; and, where the instruction has a source position p, that p
lies between the start of the literal's innermost enclosing statement and the literal's start. Any disagreement
refuses the function's literals: the constants stay inexact, with the reason.

The recovered boilerplate is a constant of kind `object-literal` or `array-literal`: a list of properties (a key, a
value) or of elements, each value one of: a primitive (number, string, boolean, null, BigInt), a hole, a nested
boilerplate (simple object or array, copied anew each time), or **computed** (V8's `uninitialized`).

### 4.4 Numbers, two-byte strings and long strings

For an inexact constant pool entry the candidates are the source function's own literals: for a number, every value
of a number literal and of every subtree of number literals under V8's folds (the subtrees too, so that a fold the
model misses cannot hide the true value behind a wrong one); for a string, every string literal, template string and
property name. A candidate recovers the entry when V8 would print it the same way: a number with
`HeapNumber::HeapNumberShortPrint`'s rule (`<integer>.0` for safe integers, else C++'s default `%g`, six significant
digits, `nan`, `inf`); a string with `String::StringShortPrint` (one- or two-byte, `\xNN` escapes, cut at 1024
characters with `...<truncated>`) and the printed length. Exactly one value must remain; two distinct values that
print alike refuse.

### 4.5 Interpreting a literal

Two ign ops, `object_literal {boilerplate, null_proto}` and `array_literal {boilerplate}`, make a fresh host object or
array from the boilerplate on every evaluation (nested boilerplates deeply copied, as V8's deep copy does). A
**computed** slot is made as an accessor that throws an internal error when read: V8 always stores into it right after
(`DefineNamedOwnProperty`, `StaInArrayLiteral`, `DefineAccessorPropertyUnchecked`), so a read of one means the model
of §4.3 was wrong, and it shows instead of passing as `undefined`. The stores define the property as data
(`defineProperty`, configurable), which replaces the accessor.

## 5. Exceptions in ign

### 5.1 Options

| Option | Interpreter | Compiled tiers | Verdict |
|---|---|---|---|
| A. An op that may throw inside a `try` ends its block with an exceptional edge (an `invoke`) | needs a terminator with a result, which `tk.frag.edges` has not (a terminator's edges pass existing values only) | direct | needs a toolkit change |
| B. Blocks unchanged; the interpreter consults the handler table when an eval throws | needs `module.run` to resume in the middle of a function with the registers' values: impossible with SSA values (guide §11.3, §11.4) | must mirror it | rejected |
| C. **A pending exception**: an op inside a `try` range is marked `eh`; it catches what it throws into the runtime's pending slot; the next instruction is a branch on "an exception is pending" to the handler's block | ordinary evals and terminators; the handler block's parameters come from the SSA builder like any join | mid has the same model (`call … eh`, `exn.pending`, a branch), which the compiled tiers lower to | **chosen** |

### 5.2 The design

- Every ign op that can throw has an optional attribute `eh`. With it, its eval catches a JavaScript exception into
  `rt.pending` and gives `undefined`. Internal errors (the toolkit's `TkError`, `UnsupportedError`, the literal model's
  error, a missing function's error) are never caught: a program cannot swallow an engine failure.
- `catch_branch` (a terminator, no operands, two edges: the handler, then the continuation) takes the handler's edge
  when an exception is pending. `caught` (first op of a handler block) takes the pending exception and clears it.
  `raise v` (for `Throw`/`ReThrow` inside a range) sets the pending exception, followed by a `jump` to the handler.
- The translator knows, for each instruction, its innermost handler range (smallest range containing the offset).
  Inside one, every throwing op it builds (the builder is wrapped) gets `eh` and is followed by `catch_branch`; the
  block is split there. Ranges must end at or before their handler (`to ≤ handler`), as V8 lays them out, so that a
  handler block is translated after every edge into it; it is sealed when translation reaches it. Anything else
  refuses the function.
- At a handler: the accumulator is `caught()`, the context is the register the row's `data` names.
- `CreateCatchContext r, [scope]`: a new context in the current one, slot 2 = register r. `SetPendingMessage`: swaps
  the accumulator with `rt.message` (V8's pending message; opaque here, `the_hole` at the start). `ReThrow`: as `Throw`.
- Which ops can throw: those with an `effect`, except those marked `throws: false` (context slots, closures, new
  empty objects, constants).
- tjs never sees these ops in a function it accepts: speculation refuses every op it has no rule for, so a function
  with a handler stays interpreted (CTK-JS-003 lowers `eh` to mid's `call … eh` and `catch_branch` to `exn.pending`).

## 6. Other gaps, as the ladder meets them

Each is a table entry in `translate.ts` with an op whose eval is the host's semantics, and a corpus program that
executes it: `CreateArrayLiteral`; `CreateMappedArguments` (sloppy `arguments`: the host's own mapped arguments object
cannot be made for an ign frame; a sloppy function that reads `arguments` without writing its parameters behaves like
an unmapped one, and one that does both is refused); `CallRuntime` of `DefineAccessorPropertyUnchecked`,
`InvokeIntrinsic` (`_CopyDataProperties`, …); classes and `super` (`DefineClass` and friends) and `GetTemplateObject`
when a rung needs them; with, direct eval and lookup slots only if a rung does.

## 7. The ladder

### 7.1 Files

```
apps/js/ladder/
  manifest.json     the packages: name, version, tarball URL, sha256; the rungs: name, driver, packages, entry
  drivers/<rung>.js the driver: requires the package, prints deterministic results
  fetch.ts          the tarballs into $CTK_THIRD_PARTY/ctk-js-ladder/ (archives/, node_modules/<name>/): downloaded
                    once, sha256 checked, extracted; exits 0 when everything is in place
  ladder.ts         per rung: bundle (the workspace's esbuild, --bundle --platform=node --format=iife) into a work
                    directory, capture under node 22.23.5, import, translate, interpret, compare with node's output;
                    prints the coverage table; writes ctk-records/2 lines for the gate; --list-items
```

The rungs, in order: ms, fast-deep-equal, cookie, semver, picomatch, acorn, react (react, react-dom, scheduler
19.2.7/0.27.0's renderToString); smaller rungs may be added before them. The bundles are made at run time, never
committed. The tarballs come from `registry.npmjs.org`; their sha256 is computed when the manifest is written and
checked at every fetch.

### 7.2 Coverage

For each rung: whether it runs with node's output; the functions in the program (compiled by node during the
capture), the functions translated, and the bytecodes that kept the others from being translated, by count. That is
the measure the architecture's §4 asks for; nothing is timed.

### 7.3 node 22.23.5 where the tests and the ladder run

A capture needs node v22.23.5. `capture.ts` uses the running node when it is that one, else the first found of
`$CTK_JS_NODE`, `$CTK_THIRD_PARTY/node-v22.23.5-linux-<arch>/bin/node`, `~/.cache/ctk-js/node-v22.23.5-linux-<arch>/bin/node`,
and checks its V8. The tests that capture run wherever one is found (today they are skipped on the hosts' node 24).
CTK-038's `01-fetch-node-22.23.5.sh` graduates into the repository as `apps/js/tools/node22.ts` (the same pinned sha256s,
installing into the third-party directory), which the gate declares as a `g.fetch`, so neither the ladder nor apps/js's
tests depend on a host having been prepared by hand; the pin enters the suites' fingerprints (`g.dataPins`). The node
is also installed by hand on uu and bling into `~/.cache/ctk-js` as the brief asks, for runs outside the gate.

### 7.4 The gate suite

`ladder/js/interp` (`.gate.d/10-suites-packages.ts`): `cwd: apps/js`, `argv: node ladder/ladder.ts --records …`,
`list` its rungs, `fetch: ['node-22.23.5', 'js-ladder']`, x64 and arm64, records keyed `interp`, `expect` the number
of rungs that run. Later tickets add one key per compiled engine.

## 8. Invariants and tests

- Every corpus program still prints node's output, interpreted and with integer functions compiled.
- New corpus programs (captured under node 22.23.5): literals of every shape of §4.3 (nested, holes, doubles, accessors,
  computed keys, spreads, duplicates, two-byte strings), numbers with folds, try/catch/finally (nested, rethrow,
  catch contexts, exceptions from callees and from the runtime, `finally` with return), sloppy `arguments`.
- Unit tests: the six-digit printer against values whose print node gives; a refused ambiguity (two candidates); a
  refused misalignment (a listing with one literal removed); the placeholder's internal error; an internal error not
  caught by a program's `catch`.
- The coverage test still requires every translated bytecode to occur in the corpus.
- The ladder suite: the rungs that run keep running.

## 9. Phases

1. This design; the diary.
2. Constants and literals from the source (§4), `CreateArrayLiteral`; corpus programs.
3. Exceptions in ign (§5); corpus programs.
4. The ladder harness (§7.1, 7.2) and node 22 as data (§7.3).
5. Climb: each rung's next refusal fixed (§6), with a corpus program per fix, until acorn runs; then React.
6. The gate suite (§7.4); node 22 on uu and bling; the checkpoint.

## 10. Done when

The ladder through acorn runs on the ign interpreter with node's output (React's `renderToString` too if reached);
the gate's checkpoint passes on the final tree with the ladder suite and apps/js's capturing tests running on both
hosts.

## 11. Open questions

- Whether a mapped `arguments` object needs a real model (a sloppy function writing its parameters and reading
  `arguments`); decided when a rung needs it.
- Whether recovered constants should be written into the committed listings (they would let a listing be run without
  its source); not needed while every listing sits beside its program.

## 12. Additions during the work (2026-12-08)

Additions; the sections above stay as first decided. 12.1 records fixes the ladder forced, written after them (they
were defects and small gaps found while climbing, not changes of design); 12.2 answers the coordinator's census note.

### 12.1 What the ladder taught (phase 5)

- **Two-byte strings in the listing (§4.4).** `String::StringShortPrint` puts a character over 0xff through
  `std::isprint(c)`, which glibc answers for such values by reading past its table (undefined behaviour): some come
  out as `\x<hex>`, others as their low byte, raw. And a raw zero byte (U+FE00 in acorn's identifier tables) ends the
  C string V8 builds, so the line stops there, without its closing `>`. The listing is therefore read as latin1 (bytes
  kept as they are), and `printsAs` accepts, for each character over 0xff, either form, and a print cut at a zero low
  byte. Still exactly one candidate must remain. Which form a character takes depends on the C library: uu's glibc
  2.35 prints U+672C as `\x672c`, the laptop's 2.39 as its low byte. So a committed listing is compared with a fresh
  capture with each two-byte string reduced to its length (the import test); its value always comes from the source.
- **A function node never called (§4.2's map has no IR for it)** is an ordinary function (a `prototype`, its source
  name), whose call is the internal error: React sets `Component.prototype.isReactComponent` on a constructor that
  never runs during the capture.
- **The runtime's bookkeeping is invisible to the program.** A closure's function name and context were symbol-keyed
  properties of the host function; `Object.assign(picomatch, pico)` copies those too, and the copy ran with the wrong
  context. They are kept in a `WeakMap` beside the function.
- **`DefineKeyedOwnProperty`** (§6): V8 uses it for an object literal's index key whose value is computed
  (`{ 5: x }`), not only for class fields: acorn's `keywords$1`. Translated as `define_own_keyed`, like
  `DefineKeyedOwnPropertyInLiteral`.
- **Bundling (§7.1).** `process.env.NODE_ENV` is defined as `production` (react's index chooses its production build
  by it); a rung may alias a module name to a file of its packages that their `exports` hide
  (`react-dom-server-legacy`).
- **The suite's name (§7.4)** is `ladder/js`, with one item per rung and the key `interp` (`ladder/js/interp` would
  have read as a suite per engine; the engine is the key, and later tickets add keys). It runs with `--offline` after
  the fetch `js-ladder`, and checkpoint takes it where a change edits apps/js, as it takes a changed front end's
  corpora. The node pin moved into `apps/js/tools/node22.json`, so that the gate's data pins read JSON and run none of
  apps/js's code.

### 12.2 The census of CTK-JS-003 to CTK-JS-007, and the decisions it asks for

The designs of CTK-JS-003 to CTK-JS-007 (branch `ctk-js/plan`) and their census ask four things of this ticket.

1. **Handler tables: explicit edges in ign's control flow, not a side table.** Chosen in §5 (option C) before the
   census, and what CTK-JS-003 §5.7.3 prefers: every op that may throw inside a range carries `eh` and ends its block
   with `catch_branch handler, continuation`; the handler block starts with `caught` and receives, as block arguments
   made by the SSA builder, the values live at the handler (the context register among them). Outside any range a
   throw is ign's `throw` terminator. Why edges and not a table: the SSA builder needs the edges anyway to give the
   handler block its arguments (a table would leave each consumer to recompute what is live at the handler); the
   interpreter needs nothing but ordinary terminators; and the form is mid's own (`call … eh` then a branch on
   `exn.pending`), so CTK-JS-003 lowers `eh` + `catch_branch` to its sentinel return and `pending_exception` test with no
   splitting of its own. `raise v` + `jump` is a throw inside a range; `caught` is CTK-JS-003's `take_exception`;
   `swap_message` (`SetPendingMessage`) is opaque and may be a no-op in compiled code.
2. **acorn: `DefineKeyedOwnProperty` and two-byte strings.** Both done (§12.1); acorn's 130 functions all translate
   and its rung prints node's output.
3. **Literals as a list of properties and elements, each with its constant.** That is the representation of §4.5:
   `object_literal {properties: [[key, LiteralValue], …], null_proto}` and `array_literal {elements: [LiteralValue,
   …]}`, where a `LiteralValue` is a constant (`value`), a `hole`, a `computed` slot (the bytecode stores it right
   after, by `DefineNamedOwnProperty`, `StaInArrayLiteral`, `DefineKeyedOwnProperty` or
   `DefineAccessorPropertyUnchecked`), or a nested `object`/`array` of the same form. Keys are in V8's order (the
   source's, a later duplicate replacing the value in place). Nothing is an opaque copy, so CTK-JS-004 expands the op into
   the specification's sequence of definitions (nested literals first) without reading the program's source; the
   interpreter's eval materializes the same list into a fresh host object.
4. **React's render: CreateCatchContext, SetPendingMessage, CreateArrayLiteral and ReThrow.** All four are translated;
   the React rung (65 functions compiled during the capture, all translated) prints node's output. As the census
   found, no rung's run code needs classes, generators or mapped `arguments`; they stay out of this ticket (§6, §11)
   until a rung needs them.
