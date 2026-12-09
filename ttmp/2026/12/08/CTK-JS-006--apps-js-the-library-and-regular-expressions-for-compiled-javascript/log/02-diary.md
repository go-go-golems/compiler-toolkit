---
Title: Diary
Ticket: CTK-JS-006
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
Summary: "The build of CTK-JS-006 phase D, the regular-expression engine (parser, compiler, matcher in rtq), by its implementing agent: what was asked, done, failed and learned, step by step."
LastUpdated: 2026-12-08T22:27:21.370576019-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: the regular-expression engine (phase D)

The implementing agent's diary for CTK-JS-006's phase D. Steps are in the order they happened (oldest first). The design
is design-doc/01 §5.1; the design agent's diary is log/01-diary-design.md.

## Step 1: The request, the reading, the first merge, the evidence

### Prompt Context

**The coordinator's brief, Scope section (verbatim):**

> Phase **D, the engine** (design §8), as far as it does not need the object model (CTK-JS-004, not built yet):
> - the parser and compiler of §5.1.2 in rtq (scan, recursive descent over ECMA-262 §22.2.1 with Annex B, emitting the program of §5.1.3 into a growable `ByteArray`; character classes as sorted, merged range lists, binary-searched — acorn's identifier classes have thousands of non-ASCII ranges);
> - `RegExpData` (§5.1.1) and the matcher `RegExpExecRaw(data, subject, start)` of §5.1.4: backtracking, captures and counters, lookahead, backreferences, `i`/`m`/`s`/`y`/`g` behaviour, the empty-check, the non-allocating backtrack stack with retry on overflow, the retry from `p + 1`;
> - V8's error messages and the refusals of §5.1.5;
> - case canonicalization: use CTK-JS-003's case-mapping tables if its branch has them by then; if not, generate the table from the pinned node 22.23.5 (`apps/js/src/capture.ts` finds it) into a generated rtq/TS table with its generator script in the ticket's `scripts/`, and note it for CTK-JS-003 so there is one table in the end.
> Test it **differentially against node's own RegExp** at the level of `RegExpExecRaw` (match or not, and every capture's start/end), on mid's interpreter, Wasm and native x86-64: every pattern in the census with subjects drawn from the packages' runs where you can get them, plus generated patterns and subjects (a seeded random generator over the supported grammar), plus the error cases (message text equal to V8's). Planted faults must fail the tests (record which ones you planted and that they failed).
> **Not now**: the `JSRegExp` object, `exec`'s result array, `RegExp.prototype` methods, `String.prototype.replace/match/split`, Symbol, iteration, Map/Set, JSON, BigInt (phases A–C, E–G) — they need CTK-JS-004's objects. Leave a clean entry point (`RegExpExecRaw` and the compile function, with captures in a `ByteArray`/`FixedArray`) for them.
> **Done for this round:** the engine compiles every census pattern (or refuses with the design's message where the design says so — the census says none of the probes needs a refused feature), the differential tests pass on mid, Wasm and native, apps/js's tests pass in both modes, `npm run gate -- affected --base 4b99dd9` passes.

A correction came during this step: the gate has no `affected` event; `npm run gate -- test --base 4b99dd9` while
working and `npm run gate -- checkpoint --base 4b99dd9` at the milestone (tools/gate/docs/user-guide.md chapters 1 and 8,
tools/gate/docs/cli.md). The design's done-when now says so.

### What I did

- Read AGENTS.md, apps/js/README.md, the design (all of it), the rtq compiler (`src/rtq/ast.ts`, `types.ts`,
  `check.ts`, `externs.ts`), the runtime (`base.rtq`, `strings.rtq`, and after the merge `builtins.rtq`, `objects.rtq`,
  `strmethods.rtq`), the test harnesses (`rtq-harness.ts`, `image-harness.ts`, `generic-builtins.test.ts`,
  `strings-builtins.test.ts`), `whole.ts` and `engines.ts`, CTK-JS-005's §5.5 and its visitor rule.
- **Merge 1**: `git fetch origin && git merge origin/ctk-js-003/strings-functions` → `d38db51` (CTK-JS-003 had moved
  from 4b99dd9 to 35f5a8e: values.rtq, builtins.rtq, js.rtq, strmethods.rtq, whole.ts, engines.ts). No conflicts.
- CTK-JS-003 has no case-mapping table (strmethods.rtq's `ToUpperUnit`/`ToLowerUnit` cover Latin-1, Greek and Cyrillic
  by hand). So I generated one: `scripts/02-case-table.cjs` under the pinned node
  (`_third_party/node-v22.23.5-linux-x64/bin/node`) writes `apps/js/runtime/regexp-case.rtq`: 184 runs
  (from, to, delta, stride) of the 1169 code units whose canonical form differs; it checks idempotence and that node's
  `/c/i` agrees on 67969 (unit, relative) pairs. Output: `184 runs; checked 67969 pairs against node's /c/i`.
- `scripts/01-regexp-subjects.cjs`: reads the 111 distinct census patterns from CTK-JS-007's `sources/census/*.json`
  and runs the seven ladder drivers under the pinned node with `RegExp.prototype.exec` and the `Symbol.replace/split/
  match/matchAll/search` methods wrapped, recording each (pattern, subject, start). Output
  `apps/js/test/fixtures/regexp-census.json`: `111 patterns, 31 with subjects, 362 subjects`. The other 80 patterns
  (semver builds 74 and runs few of them on the driver's inputs; acorn's identifier classes are built but the input has
  no non-ASCII identifier) get generated subjects in the test.
- Wrote the design changes before code (design-doc/01 §5.1.1–5.1.5): program and stack as `FixedArray`s of Smis,
  classes inline in the program, relative jumps (so quantifiers and `|` insert their instruction before the operand),
  the opcode table with numbers, the entry points (`RegExpParseFlags`, `RegExpCompile`, `RegExpExecRaw` returning a
  `FixedArray` of capture registers or null), the case table's origin, the refusal texts.

### What didn't work

- `node 01-regexp-subjects.cjs …` first failed with `Error: Cannot find module 'apps/js/ladder/drivers/ms.js'`
  (relative paths given to `require`); fixed by resolving the arguments. Then
  `ReferenceError: require is not defined in ES module scope` (the drivers are `.js` under apps/js's
  `"type": "module"`): fixed by compiling each driver as a CommonJS module (`Module.prototype._compile`). Then React:
  `TypeError: dispatcher.getOwner is not a function` (react's development build); the ladder bundles with
  `process.env.NODE_ENV` = production, so the script sets it too.

### What I learned

- `node 22.23.5`'s `/c/i` without `u` is exactly the specification's Canonicalize over `toUpperCase` on every unit
  checked: no V8 special case was needed in the table.
- rtq classes with a fixed map need a root map in heap.ts's `ROOT_MAPS`; new classes elsewhere would need `map:` given.

### What warrants a second pair of eyes

- The `FixedArray`-of-Smis program/stack instead of the design's `ByteArray` (written into the design, §5.1.1).
