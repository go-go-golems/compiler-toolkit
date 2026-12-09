---
Title: 'Diary: design'
Ticket: CTK-JS-004
Status: active
Topics:
    - compiler
    - javascript
    - typescript
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The design of CTK-JS-004 (the object model and a first library), as written by the design agent: what was read, decided and left open."
LastUpdated: 2026-12-08T20:44:14.780968298-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: design

The design agent's diary for CTK-JS-004. The design document is design-doc/01.

## Step 1: The request and the reading

This ticket's design was written by the same agent as CTK-JS-003 to CTK-JS-007, after the reading and the evidence recorded
in CTK-JS-003's diary, Step 1 (the user's request verbatim, the coordinator's brief summarized, every file read, the
library census and the syntax survey with their failures and fixes). That step is not repeated here.

### Prompt Context

**User prompt (verbatim), 2026-12-08, as the coordinator's brief quotes it:** "can we compile ign tough?", "exactly,
lower ign into mid and then generate native code / wasm", "how would you break this into tickets?", then "ok, create
the tickets and their design docs, and then send off agents to build them (and have them keep diaries and all)." And:
"we don't care about timing for any of this work, only once significantly bigger packages start working".

**The brief, for this ticket (summary):** maps and transitions, in-object and out-of-object properties, dictionary
mode, prototypes and lookup, elements kinds and arrays, the global object and built-in prototypes, generic property
access builtins; a first library (Object.keys, Array.prototype basics, Math), rtq or self-hosted JavaScript compiled by
the pipeline: decide, with the alternative.

**Assistant interpretation:** the object-model design that CTK-JS-003's dictionary mode leads into, and the decision on
the library's language.

**Inferred user intent:** fast-deep-equal and the rest of the corpus compiled natively next.

### What I did

- Beyond CTK-JS-003's reading: read fast-deep-equal's index.js and ms's index.js; bundled ms and React with the
  workspace's esbuild (`node_modules/.bin/esbuild <probe>.cjs --bundle --platform=node --format=iife`) to see the
  bundle prelude (`__getOwnPropNames`, `__commonJS` with a try/catch, a method under a string key); read the corpus's
  `.stdout` files for literals, conversions, strict, construct, arrays, shapes, forin, objects; ran node 22.23.5 on
  inspector cases (design-doc/01 §3.3).
- Grepped acorn for accessors (`prototypeAccessors.inFunction.get = function` at line 619) and for class syntax
  (none: the survey's `class` matches are in keyword strings).

### Why

- The inspector cases decide that the inspector is part of this ticket's output (strict.js prints `{ b: 2 }`) and how
  much of node's `inspect.js` must be ported (columns for arrays of more than six short numbers, `<ref *1>`).

### What worked

- node 22.23.5 printed, for 16 numbers, three rows of six aligned columns; `[ 1, <1 empty item>, 3 ]`; `{ a: { b: { c:
  [Object] } } }`; `[Object: null prototype] {}`; `Vec { x: 1 }`; `{ g: [Getter] }`; `{ '7': 2, 'a-b': 1 }`;
  `[ "it's" ]`; `<ref *1> { self: [Circular *1] }`.

### What didn't work

- The census's deep-equal numbers include `RegExp.prototype.toString` 2, which first looked like a use by the library.
  It is an artifact: the census replaces the global `RegExp` with a proxy, so `a.constructor === RegExp` is false and
  fast-deep-equal compares `toString()`s. Recorded in design-doc/01 §3.2.

### What I learned

- Every bundle needs `Object.getOwnPropertyNames` and try/catch before any package code runs.
- Of the 25 corpus programs, nine need exactly this ticket; four more need CTK-JS-006 (strings.js because of
  `JSON.stringify`, which CTK-JS-003's first count missed; CTK-JS-003's design, already pushed, is corrected in this
  ticket's commit, see Step 2).

### What was tricky to build

- Literals: V8 copies boilerplates, which would make the image builder build maps with its own code. Lowering a
  literal to its specification's sequence of definitions reuses the runtime's transitions. Decided in §5.3 and §6.2.

### What warrants a second pair of eyes

- §6.1, the library decision (rtq over self-hosted JavaScript), and its fallback for the inspector.
- §12.3: BigInt has no ticket; proposed for CTK-JS-006.

### What should be done in the future

- When CTK-JS-001 defines ign's literal ops, check §5.3's expansion against them.

### Code review instructions

- design-doc/01 §5.1–5.6, §6.1, §12. Re-run §3.3 with `~/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node -e '…'`.

### Technical details

- Map grows to 72 bytes (CTK-JS-003's 32 plus descriptors, transitions, back pointer, prototype info); JSFunction to 56
  bytes (`prototypeOrInitialMap` @48); JSArray 32 bytes (`length` @24).

## Step 2: Corrections to CTK-JS-003's design found while writing this one

Writing the corpus split for this ticket showed two errors in CTK-JS-003's design as first written: the corpus has 25
programs, not 26, and strings.js needs `JSON.stringify` (CTK-JS-006), not only arrays. CTK-JS-003's design-doc/01 §3.1 and
§12.4 were corrected in the same commit as this ticket's design.

### Prompt Context

**User prompt (verbatim):** see Step 1.

### What I did

- Counted the corpus (`ls apps/js/corpus/*.js`: 25) and re-read strings.js (`JSON.stringify(columns('a\\b',
  'c\nd'))`). Edited CTK-JS-003's design-doc/01.

### What didn't work

- No failures.

### Code review instructions

- `git show` of this ticket's commit: CTK-JS-003's §3.1 table and §12.4.
