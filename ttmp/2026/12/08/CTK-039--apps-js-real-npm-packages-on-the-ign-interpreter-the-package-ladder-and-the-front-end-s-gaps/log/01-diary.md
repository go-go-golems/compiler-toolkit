---
Title: Diary
Ticket: CTK-039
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
Summary: "Diary of CTK-039: real npm packages on the ign interpreter, the package ladder, the front end's gaps"
LastUpdated: 2026-12-08T20:49:48.420179814-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

<!-- Log entries in reverse chronological order (newest first) -->

## 2026-12-08 - Entry Title

<!-- Log entry content -->

## 2026-12-08 - Entry Title

<!-- Previous log entry -->

## Step 1: The brief, the evidence, and the design written first

A coordinator handed this ticket to me in its own worktree (`compiler-toolkit-wt/js-039`, branch `ctk-039/packages`,
from 62a8680). I read the rules (AGENTS.md, apps/js's README), the shared architecture (CTK-040 design-doc/01, §2, §4,
§5), CTK-038's diary and the handoff guide's §5.5, §6 and §11, the probes of 2026-12-08, and the code of the importer,
translator and interpreter. Three probes under node v22.23.5 and V8's own sources at 12.4.254.21 settled how literals,
positions and handler tables really look, and corrected one assumption of the brief: a literal's bytecode does not carry
a position of its own. The design document (commit 5d2df8f) was written and committed before any code.

### Prompt Context
**User prompt (verbatim):** "can we run real programs by compiling to ignition with node and then compiling the IR with
ctk ? Ideally I would like to ... compile react (but smaller programs on the way make sense I guess :)", then "i mean
try with smalle rpackages first", then, for the tickets: "ok, create the tickets and their design docs, and then send
off agents to build them (and have them keep diaries and all)." And: "we don't care about timing for any of this work,
only once significantly bigger packages start working".
**Assistant interpretation:** The coordinator's brief (summary, not verbatim): build CTK-039 alone in this worktree.
Design first (docmgr design-doc: problem, evidence, principles, interfaces, alternatives, invariants, phases,
done-when), with the key question of recovering literal boilerplates and doubles from the source and how to parse it;
a ladder harness as standing tooling (pinned packages with sha256, a download script into a cache outside the repo,
esbuild bundles, node 22.23.5 captures, comparison with node); a gate suite for it; node 22.23.5 on uu and bling (the
CTK-038 fetch script), so apps/js's capture tests run there; the front end's gaps in the order the ladder hits them
(literals and doubles from the source, CreateArrayLiteral, handler tables in the interpreter, then classes, super,
mapped arguments, catch contexts, template objects as needed). Done when the ladder through acorn runs on the ign
interpreter with node's output (React if reached). Rules: tests in both modes, gate `test --base 62a8680` while
working and `checkpoint --base 62a8680` once at the end, native engines only, no timing, detached long jobs, design
changes written down first, ticket scripts numbered in scripts/, ownership of the importer/translator/interpreter
side (CTK-040's agent owns speculate/tjs/checks/lower/tier/native/rtq), commits pushed to `origin ctk-039/packages`,
no PR.
**Inferred user intent:** Real JavaScript, not hand-shaped corpus programs, running on the toolkit's pipeline, climbing
from small packages to React, with the interpreter as the reference later compiled tiers are checked against.
**Commit (design):** 5d2df8f — "CTK-039: the design: constants from the source, exceptions in ign, the package ladder
and its gate"

### What I did
- Read the code end to end: `capture.ts`, `driver.cjs`, `listing.ts`, `program.ts`, `translate.ts`, `ir.ts`,
  `runtime.ts`, `cli.ts`, the tests' harness (`test/corpus.ts`, `interp.test.ts`); mid's `SsaBuilder` (ssa.ts) and its
  exception ops (`exn.*`, `call … eh`); the toolkit's `Module.run` (ir.ts 1071–1120) and guide §2–3 on terminators.
- Probe 1 (`scratchpad/p1/lit.js`): nested object and array literals, doubles, `!0`, `void 0`, `null`, a template,
  `1/3`, holes, and a try/catch/finally; listed with `npm run js -- bytecode` and as raw text.
- Probe 2 (`lit2.js`): computed keys, index keys, duplicates, a getter, a method with `__proto__: null`, object and
  array spreads, a double array.
- Fetched V8 12.4.254.21's `src/ast/ast.cc` (d8225dca…), `src/parsing/parser.cc` (e4303305…),
  `src/parsing/parser-base.h` (1a1f3c42…), `src/objects/literal-objects.cc` (1404af5f…) into
  `~/.cache/ctk-js/v8-12.4.254.21/` (raw.githubusercontent.com at the tag) and read the boilerplate builders, the
  parser's folds and `VisitObjectLiteral`/`BuildCreateArrayLiteral`; `bytecode-array-builder.cc`'s
  `CurrentSourcePosition` and the flag `ignition_filter_expression_positions`.
- Wrote and committed the design document (design-doc/01).

### Why
- acorn rather than a parser of our own, the pending-exception model rather than exceptional edges, node 22 as gate
  data rather than a host preparation: the design's §4.1, §5.1 and §7.3 give the alternatives and reasons.

### What worked
- `lit.js` under node 22: `{a:1,b:'two',c:n,d:[1,2.5,'x'],e:{x:1,y:[n,2]},g:-0.5,h:!0,i:void 0,j:null,k:\`t\`,l:1/3}` is
  `CreateObjectLiteral [0], [0], #12` with `<ObjectBoilerplateDescription[22]>` (11 properties × 2), followed by stores of
  exactly `c`, `e` (built by its own `CreateObjectLiteral [2]` with `[4]`) and `i` (`LdaUndefined`): `void 0` is not a
  literal, `!0`, the template and `1/3` are.
- `lit2.js`: `{x:1,[k]:2,y:3}` → `[2]`, then `DefineKeyedOwnPropertyInLiteral` for `[k]` and `y`; `{get g(){…}, h:2}` →
  `[4]` and `CallRuntime [DefineAccessorPropertyUnchecked], r10-r14`; `{m(){}, __proto__:null, n:1}` → `[4]`, flags
  `#57`; `{a:1, ...v}` → `[2]` and `InvokeIntrinsic [_CopyDataProperties]`; `[1, ...v, 2]` → `FixedArray[1]` and the
  iteration protocol inline; `[1.5, 2]` → `PACKED_DOUBLE_ELEMENTS, <FixedDoubleArray[2]>`.
- The handler table of `g` (try/catch inside try/finally): `(3, 43) -> 43 (prediction=0, data=2)`,
  `(6, 22) -> 22 (prediction=1, data=3)`; the handler at 22 does `Star4; CreateCatchContext r4, [0]`; the finally's
  `SwitchOnSmiNoFeedback [4], [2], [0] { 0: @77, 1: @80 }` with `ReThrow` at 79.

### What didn't work
- The brief's premise "the listing carries source positions for CreateObjectLiteral and the outermost
  CreateArrayLiteral" does not hold as a rule: in `lit.js` the return's array literal prints `224 S>`, the offset of
  `return` (the literal's `[` is at 231); `{p: n}` and `[n, 1]` as array elements print none. V8's generator never sets
  a literal's own position. Hence the alignment of design §4.3 instead of a lookup by position.

### What I learned
- `ObjectBoilerplateDescription[n]` is 2 × the boilerplate properties in every case probed (accessors and methods
  count; `__proto__` does not).
- CreateObjectLiteral's flags: `#41` = fast clone (32) + fast elements (8) + shallow (1); `#12` = fast elements +
  needs allocation site, not shallow; CreateArrayLiteral `#37` = fast clone + needs site + shallow, `#4` = needs site.

### What was tricky to build
- Nothing built yet.

### What warrants a second pair of eyes
- Design §4.3's order model of V8's bytecode generator is the riskiest part; its checks (count, kind, size, elements
  kind, shallow bit, position bounds) are what makes a wrong model refuse rather than mislead.

### What should be done in the future
- Phase 2: `src/source.ts` (acorn), recovered constants, `object_literal`/`array_literal`.

### Code review instructions
- design-doc/01, §2 (evidence) and §4–5 (the two decisions that shape the code).

### Technical details
- node: `~/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node` (present on the laptop from CTK-038).
- acorn versions on the registry (`npm view acorn time`): 8.17.0 2026-06-11, 8.18.0 2026-07-28, 8.19.0 2026-10-05.
