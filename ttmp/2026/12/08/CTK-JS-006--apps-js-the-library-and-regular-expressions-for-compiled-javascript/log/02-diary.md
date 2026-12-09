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

## Step 2: The engine in rtq, and the differential harness

### What I did

- `apps/js/runtime/regexp.rtq` (one new file): the classes `RegExpData` and `RegExpCompiler` (root maps added in
  `src/rtq/heap.ts`'s `ROOT_MAPS`, at the end, two lines), `RegExpParseFlags`, the scan (group count), the recursive
  descent parser (`ParseDisjunction`, `ParseAlternative`, `ParseTerm`, `ParseQuantifier`/`EmitQuantifier`,
  `ParseGroup`, `ParseAtomEscape`, `ParseCharacterEscape`, `ParseClass`/`ParseClassAtom`), class range lists (sort,
  merge, close under case, emit inline), `RegExpCompile`, the matcher `RegExpMatchAt` (one attempt, never allocates,
  -1 when its stack is full) and `RegExpExecRaw` (flatten, allocate the stack, retry from p + 1, grow and rerun on a
  full stack, the result `FixedArray` after the match). V8's parser (regexp-parser.cc, as I know it: ParseOctalLiteral,
  ParseBackReferenceIndex, ParseCharacterEscape, ParseClassEscape, ParseIntervalQuantifier) was the model for the
  Annex B corners: `\8`/`\9` as digits, octal up to three digits below 256, `\c` without a letter as a backslash, `\c1`
  only in a class, `{` that is not a quantifier as a literal, a valid braced quantifier at an atom's place as "Nothing
  to repeat", a range with a class escape at either end taking `-` literally.
- `npm run js -- rtq check` passed after one fix: `regexp.rtq:639:31: 4294967263 does not fit in int32` (the mask
  `~0x20` written unsigned; now `-33`).
- `apps/js/test/regexp-harness.ts`: a WASI module (like whole.ts's, without a JavaScript program) with the runtime, a
  test driver in rtq and the cases in the image (`Image.fixedArray`/`string`/`number`); `_start` calls the driver,
  which prints one line per subject (a token per start: `x`, or the captures as `from-to`/`_`) or `E <message>`, the
  message's non-ASCII units escaped. It runs through engines.ts's `runWhole` on mid, Wasm and native. node's lines are
  computed with the flag `d` (capture indices) and `g`/`y` with `lastIndex` as the start.
- `apps/js/test/regexp-cases.ts`: census cases (recorded subjects with their start, every start of subjects up to 24
  units, else 0, the recorded one, the end and six seeded; plus specimen strings, other patterns' subjects and random
  strings over the pattern's own characters), a seeded pattern generator (alternation, groups, lookahead, quantifiers
  with lazy forms, classes, escapes, backreferences, assertions; flags from g i m s y; subjects of up to 10 units over
  an alphabet with case traps: é É ſ K-sign k K s S, U+2028), 85 bad patterns and 7 bad flag strings, 7 refusals,
  depth 256 accepted, and three stack-growing cases.
- `apps/js/test/regexp.test.ts`: four sets × three engines; mid gets a sample.

### What didn't work

- The first error run on Wasm: `/(?i:a)/: E Invalid regular expression: /(?i:a)/: Invalid group, node: C`. The test
  ran under node v24.18.0, whose V8 accepts modifiers; the pinned node 22.23.5 (V8 12.4) rejects them as the engine
  does. The oracle is now the pinned node (captureNode()) run as a subprocess on the cases as JSON; without it, this
  node, and the modifier case is left out.
- `tsc`: `Module '"../src/engines.ts"' declares 'WholeProgram' locally, but it is not exported` (import from whole.ts).

### What worked

Every set matched the pinned node on the first full runs (scratch runs, before the test file):

| Engine | census (111 patterns) | generated | errors and refusals | stack |
|---|---|---|---|---|
| Wasm | 111 cases, 2030 subject lines | seeds 7 (1000), 11, 12, 13 (1500 each): 3480, 5232, 5308, 5264 lines | 93 cases | 3 cases |
| native x86-64 | 2030 lines | seed 7, 1500: 5172 lines | 93 | 3 |
| mid | — | seed 7, 150: 524 lines (56 s) | 93 | — |

A deliberately wrong expectation (`/a/` on "ba") is reported (`/a/ on "ba" from 0: 1-2, node: 0-1`), so the
comparison can fail.

## Step 3: The test's size, a fault run that died, the counts per mode

### What didn't work

- The first full `node --conditions=ctk-source --test test/regexp.test.ts` (four sets × three engines, a module per
  set) ran 819 s and I stopped it (`✖ test/regexp.test.ts (819758.720743ms)`, `cancelled 1`). Timing each set alone:
  Wasm census 7 s, Wasm 2000 generated 9 s, mid census sample 11 s, but mid's stack set did not finish in 300 s
  (`timeout 300 … stack.ts mid` → exit 124): `(?:a|b)*c` on 6000 units without a `c` retries from every position, a
  quadratic search, about a hundred times slower on the interpreter.
- The first planted-fault run (`node … scripts/03-planted-faults.ts wasm 2>&1 | tail -20` in a background shell)
  printed nothing and left fault 1 planted in `runtime/regexp.rtq` (`if (false && pos == Word(st, …`): the process died
  without its `finally`, and the file was not yet committed. I restored the line by hand (the faults are each applied to
  the original text, so only fault 1 could be present; the other anchors were checked unchanged), committed, added a
  backup file that the next run restores first, and run the script detached (`setsid nohup`) since.

### What I did

- The coordinator asked (2026-12-08) that apps/js's `npm test` stay "just enough": the file in seconds per engine,
  smaller counts with `TK_CHECKS=1`, a separate suite if more is needed. The test now builds **one program per engine**
  with all its cases (a module build was most of each set's time), with these counts:

| Engine | TK_CHECKS off | TK_CHECKS on |
|---|---|---|
| Wasm, native | 111 census patterns with all their subjects, 1000 generated, 93 error cases, stack 3000 pairs | 111 census patterns with 4 subjects each, 250 generated, 93 error cases, stack 500 |
| mid | every 6th census pattern (19) with 3 subjects, 40 generated, 93 error cases, stack 100 | skipped (the same module runs on Wasm and native with checks on) |

  Measured: checks off 15.9 s for the file (Wasm 2.8 s, native 2.6 s, mid 10.0 s); checks on 8.2 s (Wasm 4.7 s,
  native 3.0 s). `CTK_JS_REGEXP_GENERATED=N` runs N generated patterns on Wasm and native for a larger run by hand.
- Commit `f066627`: the engine, heap.ts's root maps, the harness, the cases, the test.

## Step 4: Planted faults

### What didn't work

- The second fault run (detached) also printed nothing for a long time: fault 1 (CHECK_PROGRESS never fails) makes
  patterns like `(a*)*` loop forever, so the run hung inside fault 1, in-process, where nothing could time it out. That
  is also what the first run's silence was. I killed it, restored `regexp.rtq` with `git checkout` (it was committed by
  then) and removed the backup. The script now plants each fault in the parent and runs the cases in a child process
  with a 180 s limit; a child that does not end counts as caught (the test would never pass).

### What I did

`scripts/03-planted-faults.ts wasm` (cases: census, 600 generated, errors, stack; later also the corner cases), each
fault applied to the committed source and restored after; the source was checked unmodified and without backup after
each run. Results of the full run:

| # | Fault | Result |
|---|---|---|
| 0 | CHECK_PROGRESS never fails | CAUGHT: no result in 180 s (a hang) |
| 1 | the case table unused (non-ASCII canonicalization off) | CAUGHT: 2 differences (`/(a{0,1}é)|.|/is` on "…Éa") |
| 2 | negative lookahead acts as positive | CAUGHT: 22+ (picomatch's glob pattern on "src/a.js") |
| 3 | a class's last range ignored | CAUGHT: 32+ (semver) |
| 4 | backreference with i compares exactly | **MISSED**: 0 differences |
| 5 | stack overflow retried from p + 1 | CAUGHT: 2 (stack cases) |
| 6 | "Unterminated group" misspelt | CAUGHT: 8 (errors) |
| 7 | legacy octal: three digits up to 0777 | **MISSED**: 0 differences |
| 8 | quantified group's captures not reset | CAUGHT: 1 (`/((a)|(b))*?c/`) |
| 9 | counted loop greedy and lazy swapped | CAUGHT: 29+ (semver) |
| 10 | `m` ignored for `^` | CAUGHT: 3 (generated) |
| 11 | `\n` past the group count taken as a backreference | CAUGHT: 23+ (`/\1/`) |

The two misses were gaps in the inputs: the generator's backreferences rarely meet text that differs from the capture
only in case, and its octal escapes (`\101`) never reached the 32 threshold. Added `cornerCases()` (10 fixed cases:
`(a)\1`, `(ab)\1`, `(é)\1`, `(ſ)\1`, `(k)\1` under i on case variants; `\377`, `\400`, `\777`, `[\400]`, `\101\0101`)
to the test on every engine, and `\400 \377 \777 \08 \39` to the generator's escapes. The test still passes on all
three engines. Rerun of the two (`--only 4,7`): fault 4 CAUGHT, 8 differences (`/(a)\1/i` on "aA"); fault 7 CAUGHT, 12
differences (a generated pattern with `\777`). All 12 planted faults now fail the tests.

## Step 5: Merge 2, a defect verifySSA found, the full tests

### What I did

- **Merge 2**: `git fetch origin`. A direct `git merge origin/main` (ba858da) conflicted in ten files, most of them
  between main and CTK-JS-003's own files (`.gate.d/10-suites-packages.ts`, `runtime/generic.rtq`, `src/rtq/lib.ts`,
  `test/generic.test.ts`, `test/interpret.ts`, designs). CTK-JS-003's head (b5e96d4, "after main's merge") had resolved
  them, so I aborted and merged `origin/ctk-js-003/strings-functions` first: one conflict, this ticket's design's
  done-when line, taken in CTK-JS-003's (the coordinator's) wording → `5b77298`. Then `git merge origin/main`:
  "Already up to date".
- **Name clashes**: CTK-JS-003's new `conversions.rtq` declares `IsDecimalDigit` and `ParseDecimal`
  (`regexp.rtq:223:1: IsDecimalDigit is declared twice`). The engine's generic-sounding helpers now carry a `Re` prefix
  (`ReWord`, `RePeek`, `ReEmit`, `ReIsDecimalDigit`, `ReParseDecimal`, …), in the fault script's anchors too (all 12
  checked present).
- **A defect the full test found**: `CTK_TEST_JOBS=4 npm test` failed in other files (conversions, generic-builtins),
  whose image module runs `tk.std.verifySSA`: `verify-ssa: ParseGroup: 2 problems / Refuse_return81 has no terminator`.
  `Refuse` was a macro returning `never`; rtq's inlining of such a macro leaves its return block without a terminator
  (the call never returns; the block is dead but malformed). `Refuse` is now a builtin. My harness did not verify SSA;
  `regexpProgram` now applies `tk.std.verifySSA` too. (For CTK-JS-003 / rtq: a `never` macro called as a statement
  produces an unterminated return block.)
- I stopped my first full run by its own process tree (a broad `pkill -f "node --conditions=ctk-source --test"` was
  refused by the permission classifier, rightly: other agents run such tests).
- `CTK_TEST_JOBS=4 npm test` in apps/js after the fix: checks off `tests 300, pass 300, fail 0`; checks on
  `tests 300, pass 299, skipped 1` (mid's regexp run, by design), `EXIT 0`.

## Step 6: The gate

### What I did

- `npm run gate -- plan test --base 4b99dd9`: 21 demands. The merges of CTK-JS-003's branch (and through it main)
  count as this branch's changes against 4b99dd9, so the plan takes every workspace main changed.
- `npm run gate -- test --base 4b99dd9 --detach` → **r2310** (tree 093affd3be58e4f7, HEAD 931c11e), waited with
  `npm run gate -- wait r2310`. Verdict **FAIL** after 16:00: 813 items, 811 passed, 2 failed:
  - `test/apps/js @arm64` (bling, j2312): checks-off 295 passed, 5 failed, all CTK-JS-003's: `numtext.js` (interpreted,
    fresh capture, compiled) and `ParseInt: radixes, prefixes, long digit strings` / `strings to numbers` on the
    interpreter and Wasm: `parseInt("9007199254740993", 36)`-like long digit strings print `1.9896986116031812e+24`
    where node printed `1.9896986116031807e+24` (interp.test.ts:66). Checks-on did not run (the first mode failed).
  - `test/tools/gate @x64` (uu, j2313): one planner test, `#26 (the sema/lower split (CTK-025), merged as 6e334e7):
    test and checkpoint as expected …`: from main's gate changes.
  - Every regexp test passed on both hosts: on bling (AArch64) Wasm 3.5 s, native 4.1 s, mid 11.4 s; on uu (x64) both
    modes. `test/apps/js @x64`: checks-off 300, checks-on 299 (1 skipped).
- No `checkpoint`: the guide says to send one only on a tree whose `test` passed, and both failures are outside this
  ticket's files (CTK-JS-003's conversions and main's gate). CTK-JS-003 has a checkpoint running on a later head
  (r2290 on 9ffaf0a, not yet on origin when I fetched; I merged b5e96d4).

## Step 7: Merge 3 (main after PR #46), one case table, the refusal a macro again

### Prompt Context

**The coordinator's request (verbatim, its summary line):** "integrate CTK-JS-006 with main after PR #46, finish what
waited on CTK-JS-003, and bring it to a passing checkpoint". The brief, in short: merge `origin/main` (71681a1: PR #46,
CTK-JS-003 final; PRs #44/#45, the gate's jobs and frozen scenarios); `Refuse` can be a macro again (rtq's `never`
macro called as a statement now ends its inlined return block); strmethods.rtq's `ToLowerUnit`/`ToUpperUnit` should
read this ticket's case table as the one table; apps/js expects 306 tests on main; tests in both modes, `npm run gate --
test --base 71681a1`, then `checkpoint --base 71681a1`; native engines only; no timing; keep `RegExpCompile`/
`RegExpExecRaw` as the design states (CTK-JS-004 builds `JSRegExp` on them).

### What I did

- **Merge 3**: `git fetch origin && git merge --no-commit --no-ff origin/main` → "Automatic merge went well": no
  conflicts (the branch had merged CTK-JS-003's branch at b5e96d4 in step 5; main's later changes touch other lines).
  Commit `c27b87f`.
- **The refusal a macro again**: `builtin Refuse` → `macro`. The first full test run then failed one test, main's own
  rtq-classes.test.ts "a macro of result never called as a statement ends its inlined return block (CTK-JS-006 found
  it)": `Error [RtqError]: refuse.rtq:1:1: Refuse is declared twice` — the test declares its own macro `Refuse` beside
  the whole runtime. The engine's is now `RegExpRefuse` (beside `RegExpSyntaxError`, and in the `Re`/`RegExp` naming of
  step 5). Checks off before the rename: `tests 310, pass 309, fail 1` (that test).
- **One case table** (`apps/js/runtime/case.rtq`, generated; `runtime/regexp-case.rtq` removed). The generator
  graduated from the ticket to `apps/js/tools/gen-case-table.mjs` (it now makes core runtime data; the ticket's
  02-case-table.cjs carries a SUPERSEDED line). Under the pinned node:
  `_third_party/node-v22.23.5-linux-x64/bin/node tools/gen-case-table.mjs runtime/case.rtq` →
  `upper 186 runs, lower 173 runs, specials 102 upper, 1 lower; checked 67969 pairs against node's /c/i`. Four
  constants: toUpperCase's and toLowerCase's one-unit mappings as runs (from, to, delta, stride), and their mappings
  longer than one unit (ß → SS, ŉ, ǰ, ΐ, ﬀ…; İ → i̇) as sorted entries of 4 units. It checks that the tables give back
  node's toUpperCase and toLowerCase of every code unit, that Canonicalize (the upper table, a non-ASCII unit never
  mapping to ASCII) is idempotent, and node's `/c/i` on every unit's case relatives.
  - strmethods.rtq: `CaseRunLookup` (the binary search that was regexp.rtq's `CanonicalizeTable`), `CaseSpecialEntry`,
    `ToUpperUnit`/`ToLowerUnit` (ASCII inline, else the table), `MapCase` in two passes (length and width, then the
    units), with V8's "Invalid string length" past the maximum. CTK-JS-003's hand-written Latin-1/Greek/Cyrillic code
    is gone.
  - regexp.rtq: `Canonicalize` is `ToUpperUnit` with the ASCII rule; `CloseRangesUnderCase` walks the upper table and
    skips a non-ASCII unit whose upper case is ASCII (ſ, ı) — the same 1169 units as the old table.
  - Not mapped (written in case.rtq's header and design §5.1.4): the final sigma (`"AΣ".toLowerCase()` is `"aς"` in node
    22.23.5, `"aσ"` here) and the supplementary planes (a surrogate pair maps as two units). Both were so before.
- **apps/js/test/case.test.ts** (2 tests): toUpperCase and toLowerCase through `StringPrototypeToUpperCase`/`…Lower…`
  on the image harness against the pinned node's (a subprocess; skipped without it, since a later node's Unicode
  differs): on Wasm every code unit (16 strings of 4096) and 12 short strings; on mid's interpreter U+00C0–U+05BF
  (256 units of it with TK_CHECKS=1). Wasm 3.5 s, interpreter 2.7 s (checks off).
- **Planted faults** for the new code, each by hand on case.test.ts (strmethods.rtq restored from a copy after, diff
  checked): the special table never consulted → CAUGHT (`toUpperCase of string 0: at 223: got de df c0 c1, node de 53
  53 c0`); toLowerCase reading the upper table → CAUGHT (`at 181: got b4 39c …, node b4 b5 …`); the third unit of a
  special mapping not counted → CAUGHT (`lengths 4102, 4104`). The regexp fault script's fault 1 (case table unused)
  had its anchor in the removed `CanonicalizeTable`; it now replaces `ToUpperUnit(u)` in Canonicalize. Rerun
  `03-planted-faults.ts wasm --only 1,4` (detached): `CAUGHT non-ASCII canonicalization off (the case table unused): 4
  differences; first: generated 20261208/284 /(a{0,1}é)|.|/is on "_1sA-}b\nÉa" …` and `CAUGHT backreference with
  i compares exactly: 8 differences`.
- `.gate.d/10-suites-packages.ts`: apps/js expects `checks-off` 312 and `checks-on` 311 (306 on main; regexp.test.ts
  4, of which mid's is skipped with checks on; case.test.ts 2). `npm test -w tools/gate`: `tests 258, pass 258` (an
  expectation's minimum changes no plan).
- README's rtq row names regexp.rtq and case.rtq; design §5.1.4's case paragraph rewritten as built, with a "changed at
  the merge" note. The entry points `RegExpParseFlags`, `RegExpCompile`, `RegExpExecRaw` are unchanged.

### What didn't work

- The second full run's log was not mine alone: the session's scratchpad is shared with CTK-JS-004's agent, which wrote
  its own `npm test` output (paths `compiler-toolkit-wt/js-004/apps/js`, a whole.test.ts failure `mid 0 !== 134`) to the
  same file name `test2.log`, truncating it under my run. My checks-off half had finished first and is readable:
  `tests 312, pass 312, fail 0` (its case test titles are this branch's). I stopped my own run's process tree (its
  checks-on half could not be told apart) and reran the checks-on half alone into a file of its own
  (`scratchpad/js006/checks-on.log`).
- The checks-on half alone (`TK_CHECKS=1 node --conditions=ctk-source --test --test-concurrency=4 test/*.test.ts`):
  `tests 312, pass 311, fail 0, skipped 1` (mid's regexp run, by design), exit 0. `npm run check` (tsc) clean.
- Commit `5b9fd43`, pushed. `npm run gate -- test --base 71681a1 --detach` → **r2616** (tree e1e2f77bf3bd0b6d), waited
  with `npm run gate -- wait r2616`: `PASS test ctk-js-006/regexp (r2616) on tree e1e2f77bf3bd0b6d after 41:32: 30
  items, 23 run, 5 shared, 2 already proven`; `test/apps/js @x64` (uu) and `@arm64` (bling): `checks-off 312,
  checks-on 311 (1 skipped)`; 14 type-checks ok; `ladder/js` `interp 7` on both. (The step-6 failures are gone: main
  fixed CTK-JS-003's AArch64 parseInt oracle and the planner test.)

## Step 8: The checkpoint

- Commit `7eabb5b` (the diary of r2616), pushed. `npm run gate -- checkpoint --base 71681a1 --detach` → **r2665** (tree
  f51a0c5acf9ef707), `npm run gate -- wait r2665`: `PASS checkpoint ctk-js-006/regexp (r2665) on tree f51a0c5acf9ef707
  after 1:26: 31 items, 1 run, 0 shared, 30 already proven` (the diary commit changed only the inert ttmp/, so r2616's
  items stood). Among them `test/apps/js @x64`/`@arm64` `checks-off 312, checks-on 311 (1 skipped)`, the other
  workspaces' tests (toolkit 52/52, mid 67/67, apps/c 223/223, apps/wasm 276/276 and 278/278 on bling, tools/gate 253
  (5 skipped), …) and `ladder/js` `interp 7` on both machines.

### What remains (for the pull request and later)

- Phases A–C and E–G, and D's rest (`JSRegExp`, `exec`, the Symbol methods, the string methods) wait on CTK-JS-004's
  objects; the entry points they build on are unchanged (design §5.1.1).
- toLowerCase's final sigma and the supplementary planes' case mappings are not done (case.rtq's header, design
  §5.1.4); both were so before the merge, and neither touches Canonicalize without `u`.
