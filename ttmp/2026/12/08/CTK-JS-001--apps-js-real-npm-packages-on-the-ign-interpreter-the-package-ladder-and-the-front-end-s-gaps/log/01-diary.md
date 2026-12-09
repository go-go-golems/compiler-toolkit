---
Title: Diary
Ticket: CTK-JS-001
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
Summary: "Diary of CTK-JS-001: real npm packages on the ign interpreter, the package ladder, the front end's gaps"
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

A coordinator handed this ticket to me in its own worktree (`compiler-toolkit-wt/js-039`, branch `ctk-js-001/packages`,
from 62a8680). I read the rules (AGENTS.md, apps/js's README), the shared architecture (CTK-JS-002 design-doc/01, §2, §4,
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
**Assistant interpretation:** The coordinator's brief (summary, not verbatim): build CTK-JS-001 alone in this worktree.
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
side (CTK-JS-002's agent owns speculate/tjs/checks/lower/tier/native/rtq), commits pushed to `origin ctk-js-001/packages`,
no PR.
**Inferred user intent:** Real JavaScript, not hand-shaped corpus programs, running on the toolkit's pipeline, climbing
from small packages to React, with the interpreter as the reference later compiled tiers are checked against.
**Commit (design):** 5d2df8f — "CTK-JS-001: the design: constants from the source, exceptions in ign, the package ladder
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

## Step 2: Constants and literals from the source, and try/catch/finally in ign

Design §4 and §5 built as written. `src/source.ts` parses the program with acorn, finds each bytecode function's source
function, lists the literals V8 materializes in the order its generator emits them, aligns them with the
`CreateObjectLiteral`/`CreateArrayLiteral` instructions and checks each pair; numbers and two-byte or long strings are
recovered from the function's own literals when exactly one prints as V8 printed. Handler tables became the
pending-exception model: `eh` ops, `catch_branch`, `caught`, `raise`, `swap_message`. Two new corpus programs
(boilerplates.js, exceptions.js) print node's output; the suite passes in both modes under node 22.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Phases 2 and 3 of the design.
**Inferred user intent:** Real packages' literals and exceptions on the interpreter.
**Commit (code):** 436ddae — "apps/js: constants and literal boilerplates recovered from the program's source;
try/catch/finally in ign"

### What I did
- `npm install acorn@8.19.0 -w apps/js --save-exact`; `npm install esbuild@0.28.2 -w apps/js --save-exact --save-dev`
  (the version apps/workbench already has, so the lock only gains acorn).
- `src/source.ts`: `printG6` (exact %g, round half to even on the double's exact decimal expansion, via BigInt),
  `heapNumberText`, `printsAs`, `parseSource`, `v8Literal` (V8's folds), `shapeOf`/`compileTime`/`boilerplateOf`
  (ast.cc's rules), `literalSites` (the generator's order, dead code, `for` update after body, `switch` tests first,
  calls with a non-final spread), `recoverConstants`.
- `src/program.ts`: constants `object-literal`/`array-literal`, `LiteralValue`; `importProgram(listing, source?)`
  records each function's parent and calls `recoverConstants`.
- `src/ir.ts`: `InternalError`; `object_literal`/`array_literal` (fresh copies; a computed slot is an accessor that
  throws `InternalError`); `catch_branch`, `caught`, `raise`, `swap_message`; `THROWING` and the `eh` attribute added
  to every throwing op with `Ign.extend` (the toolkit's public way to add spec fields), its eval wrapped;
  `DefineAccessorPropertyUnchecked`, `_CopyDataProperties`, `_CopyDataPropertiesWithExcludedPropertiesOnStack`.
- `src/runtime.ts`: `pend`/`hasPending`/`takePending`/`raise`/`swapMessage`; `isInternal` (InternalError, TkError,
  UnsupportedError, a host stack overflow): never given to a program's catch; `runMain` rethrows them.
- `src/translate.ts`: the builder handed to translations is a Proxy that, inside a try range, adds `eh: true` to a
  throwing op and splits the block after it with `catch_branch`; handler blocks are leaders, reachable through their
  ranges, sealed when translation reaches them, start with `caught()` and the context of the row's `data` register;
  `Throw`/`ReThrow` inside a range are `raise` + `jump`; `CreateCatchContext`, `SetPendingMessage`, `InvokeIntrinsic`.
- `src/capture.ts` reads the listing as latin1 (Step 3 explains); `cli.ts` passes the program's text (the `.js`, or
  the one beside a `.listing`); `test/corpus.ts`'s fixture has `source`; `test/source.test.ts` (6 tests).

### Why
- The Proxy rather than editing every translation: which ops can throw is a property of the op (`THROWING`), not of
  each bytecode's translation; one place decides it.
- `Ign.extend` rather than editing each op's attrs: 40-odd ops, and a new op that has an effect is covered without a
  second thought.

### What worked
- `lit.js` and `lit2.js` (Step 1's probes): `same output as node` once `DefineAccessorPropertyUnchecked` and
  `_CopyDataProperties` existed. The ign of `g` (try/catch inside try/finally) shows the expected shape:
  `%6 = call …, eh=true; catch_branch b22(), b12_1()`, the handler `b22: %8 = caught; ctx_new …scope="catch"`.
- exceptions.js printed node's output on its first run, every case: nested, rethrown TypeError, a closure over the
  catch variable, `continue`/`break` through `finally`, runtime TypeError/ReferenceError, catch without binding,
  `finally` overriding a throw with a return, an uncaught rethrow.
- `npm test` (node 22.23.5): `# tests 195 / # pass 195 / # fail 0` in both modes.

### What didn't work
- `numbers()` in the first boilerplates.js had both `0.3333333333333333` and `0.33333333333333337`: refused as designed,
  `LdaConstant [0]: … the source has 2 numbers V8 prints so: 0.3333333333333333, 0.33333333333333337`. The second moved
  to a function of its own; a unit test keeps the refusal.
- The first two-byte string, `'café ✓ 日本'`, was not recovered: V8 printed
  `<String[9]: u#caf\xe9 \x2713 �,>`. `std::isprint(c)` for c over 255 is undefined behaviour in glibc: for U+65E5 it
  answered "printable" and V8 put out the low byte 0xe5 raw (U+672C → `,`). The listing was read as UTF-8, which
  turns such bytes into U+FFFD. Fix: read listings as latin1 and accept either form for each character over 0xff.
- `npm test` after the corpus grew: `not ok 157 - random arguments: …`: `function main has no IR` — the tjs test
  (CTK-JS-002's file) imports corpus listings without their source, and `bare.m()` (returns 3) made boilerplates.js a
  program with an integer function. `m` returns `'m'` now; the tjs tests did not need to change.
- `src/translate.ts` first type error: none; `test/source.test.ts(65,38): error TS2367` comparing a typed op name with
  `'define_own'` (ops of the objects fragment are untyped); cast.

### What I learned
- A program can see a closure's symbol-keyed properties (found in Step 3); everything the runtime attaches to a
  host function must be invisible to the program.
- `printG6` must round on the exact binary value: `3.140625` is `3.14062` in C (half to even), `3.14063` with
  `toExponential(5)`.

### What was tricky to build
- Sealing the handler block: `ended()` would seal it when its normal-edge count reached zero, before the exceptional
  edges of later range instructions were made. Handler blocks are excluded there and sealed when the offset-order walk
  reaches them; V8 lays every range out before its handler (checked, else refused).
- The SSA state on an exceptional edge must be the registers' values before the throwing instruction's writes: the
  split happens inside the op's builder call, before the translation's `setAcc`/`set`.

### What warrants a second pair of eyes
- `literalSites` is a model of `BytecodeGenerator`'s visit order; its checks make a wrong model refuse, but two
  literals of the same shape and size that V8 emits in an order the model does not know would be swapped silently.
  The known reorderings (for, switch, for-in/of, destructuring assignment) are modelled.
- A computed boilerplate slot is an accessor until stored: `Object.getOwnPropertyDescriptor` in between would see it
  (V8's bytecode stores right after the literal, so no program code runs in between).

### What should be done in the future
- The ladder harness (Step 3).

### Code review instructions
- `apps/js/src/source.ts` (top comment, `literalSites`, `recoverLiterals`), `src/translate.ts` (the Proxy in
  `translateFunction`, the handler block start), `src/ir.ts` (end: `THROWING`), `test/source.test.ts`.
- `PATH=~/.cache/ctk-js/node-v22.23.5-linux-x64/bin:$PATH npm test` in apps/js.

## Step 3: The ladder, and every rung runs on the interpreter

The harness (design §7.1–7.2) went in as standing tooling under `apps/js/ladder/`. Its first run had four of seven
rungs running; three bugs and one missing bytecode later, all seven print node's output on the ign interpreter,
React 19.2.7's `renderToString` included. The capture now finds node 22.23.5 wherever it is installed, so the 25
capturing tests also run under the laptop's node 24.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Design phases 4 and 5: the ladder, then climbing it.
**Inferred user intent:** Real packages, small to React.
**Commit (code):** 463fee6 — "apps/js: the package ladder (ms to React renderToString), node 22 found for captures,
closures' contexts kept off the function"

### What I did
- Tarballs: `npm view <pkg>@<v> dist.tarball` for each, downloaded with curl, sha256 computed; all older than 7 days
  (ms 2020-12-08 … acorn 8.17.0 2026-06-11, react/react-dom 19.2.7 2026-06-01, scheduler 0.27.0 2025-10-01).
- `ladder/manifest.json`, `ladder/drivers/*.js` (the probes' drivers, requiring packages by name), `ladder/fetch.ts`,
  `ladder/ladder.ts`; `npm run ladder -w apps/js`, `npm run node22 -w apps/js`; `tools/node22.ts`;
  `capture.ts`'s `captureNode`, `thirdParty`, `nodeDir`; tsconfig includes `tools` and `ladder`.
- First run: `npm run ladder -- --work …/scratchpad/ladder`.
- Debugging scripts in the scratchpad (`dbg.ts`, `dbg2.ts`: the ign call stack at an internal error and a trace of
  `module.run` calls; `pa.ts`: where `printsAs` disagrees with V8's text).

### Why
- Packages required by name through esbuild's `nodePaths` and the cache's `node_modules`: the drivers stay in the
  repository, the packages outside it. `process.env.NODE_ENV` is defined as production so that react's index picks
  the production build and esbuild drops the other; react-dom's legacy server build is not in its `exports`, so the
  rung names it with an esbuild alias.

### What worked
- First run: ms, fast-deep-equal, cookie, semver pass (10, 6, 13, 58 functions, all translated).
- Final run (`npm run ladder`):
  ```
  rung             runs  functions  translated  refused by (functions)
  ms               yes          10          10  -
  fast-deep-equal  yes           6           6  -
  cookie           yes          13          13  -
  semver           yes          58          58  -
  picomatch        yes          36          36  -
  acorn            yes         130         130  -
  react            yes          65          65  -
  ```
- `npm test` under node v24.18.0 (captures through `~/.cache/ctk-js`'s node 22): `ℹ tests 195 / ℹ pass 195 / ℹ fail 0
  / ℹ skipped 0` in both modes (CTK-038 had 25 skipped there).

### What didn't work
- react, first run: `ERROR: Could not resolve "react/cjs/react.production.js"` — the package's `exports` hides it.
  Fixed with `define` and an alias.
- react, second run: `uncaught TypeError: Cannot set properties of undefined (setting 'isReactComponent')`. A
  function node never called (React's `Component`) was an arrow without `prototype`. It is an ordinary function now,
  named, whose call is the internal error.
- picomatch: `InternalError: function scan (never compiled) has no IR`. The trace showed `picomatch#2` reading
  `pico` from its context and getting lib/scan.js's function. Cause: the runtime kept a closure's function name and
  context as symbol-keyed properties of the host function, and picomatch's index.js does `Object.assign(picomatch,
  pico)`, which copies symbol-keyed own properties too: `picomatch#2` took `pico`'s context. Kept in a WeakMap now.
- acorn: `LdaConstant: f1: the constant is a two-byte string …; the source has no string V8 prints so`. The 569
  characters of `nonASCIIidentifierChars` print until U+FE00, whose low byte 0 ends V8's C string: the line stops
  after U+FB1E's raw byte 0x1e, without the closing `>`. `printsAs` accepts that end.
- acorn: `DefineKeyedOwnProperty: f1: no translation yet` — `keywords$1 = {5: …, "5module": …, 6: …}`: V8 stores an
  index key's computed value with `DefineKeyedOwnProperty`, not only class fields (CTK-038's diary thought only those).
- My first mismatch finder used `JSON.parse` on a JavaScript string literal: `SyntaxError: Bad escaped character in
  JSON at position 14` (`\xB7`); used `(0, eval)`.

### What I learned
- esbuild's bundles of these packages use exactly the features the design expected: `__commonJS` with a try/catch,
  `{ exports: {} }`, and `0 && (module.exports = …)` (dead code the alignment must skip).
- Coverage of the ladder is complete at the bytecode level: every function node compiled during a capture is
  translated.

### What was tricky to build
- Finding the picomatch bug: the symptom (a never-compiled function called) pointed at control flow; the cause was a
  host-level leak of the runtime's own bookkeeping into the program's objects.

### What warrants a second pair of eyes
- `fn.length` of a never-called function is 0 (the listing does not give it).

### What should be done in the future
- The gate suite and node 22 on the hosts (next); more rungs for classes, `arguments`, generators.

### Code review instructions
- `apps/js/ladder/` (manifest.json, fetch.ts, ladder.ts), `src/capture.ts` (`captureNode`), `src/runtime.ts`
  (`CONTEXTS`, the never-compiled closure).
- `npm run ladder -w apps/js` (downloads into `../_third_party` beside the repository unless `CTK_THIRD_PARTY` is set).

### Technical details
- Tarball sha256s are in `ladder/manifest.json`; the extraction is `ctk-js-ladder-b015f933e5f6` (the pin of the
  package list).

## Step 4: The gate suite, node 22 on the hosts, and the census's requests

The ladder became the gate suite `ladder/js`, node v22.23.5 and the ladder's packages became fetches the gate runs
before each job, and apps/js's suite now expects its capturing tests to run (195, none skipped). node 22.23.5 is also
installed by hand on uu and bling. Mid-step the coordinator relayed four requests from the CTK-JS-003…045 census; all
four were already met by the work, and design §12.2 records the decisions.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Coordinator note (verbatim, abridged to its list):** "1. Handler tables in ign: CTK-JS-003 compiles try/catch from ign
and prefers explicit handler edges in ign's control flow over a side table (either works; say which you chose and
why). 2. acorn needs `DefineKeyedOwnProperty` (15 uses in the run code) — not on your list yet — and two-byte
(non-ASCII) string constants recovered faithfully. 3. Literal ops: CTK-JS-004 lowers object and array literals to the
specification's sequence of property definitions, so keep the recovered boilerplate in a form that lists each property
and element with its constant (not only an opaque copy). 4. Per the census, React's render runs 74 functions with 121
distinct bytecodes; the only untranslated ones are CreateCatchContext, SetPendingMessage, CreateArrayLiteral and
ReThrow — all yours. No classes or generators in any probe's run code; mapped arguments not needed by the probes."
**Assistant interpretation:** Design phase 6; record the census decisions in the design.
**Commits:** 7852154 (gate), 4e91354 and c21ba4e (design §12), 44582a3 (README).

### What I did
- `npm run gate -- status --all` first: one `pr` active (r1714, ctk-042/two-timing-cpus), nothing else running on our
  suites.
- `ssh manuel@uu.local 'bash -s' < ttmp/…/CTK-038…/scripts/01-fetch-node-22.23.5.sh`, the same for bling: printed
  `/home/manuel/.cache/ctk-js/node-v22.23.5-linux-x64/bin` and `…-linux-arm64/bin`.
- `apps/js/tools/node22.json`: the node pins (moved out of node22.ts) so `.gate.d/02-data.ts` can pin the data by
  reading JSON; the ladder's pin is recomputed there from `ladder/manifest.json` (the same formula as `ladderPin`).
- `.gate.d/02-data.ts`: pins `node-22.23.5` (both archives' sha256s) and `js-ladder`; fetches `node-22.23.5`
  (`node apps/js/tools/node22.ts`, `dir: node-v22.23.5-linux-x64`) and `js-ladder` (`node apps/js/ladder/fetch.ts`,
  `dir: ctk-js-ladder-<pin12>`). `.gate.d/lib.ts`: GATE_READS gains the two JSON files.
- `.gate.d/10-suites-packages.ts`: `TestSpec.fetch`; apps/js at 195 with `fetch: ['node-22.23.5']`; the suite
  `ladder/js` (argv `ladder/ladder.ts --offline --work {work}`, list `--list-items`, records key `interp`, x64 and
  arm64, `expect: { interp: at(7) }`). `.gate.d/90-events.ts`: checkpoint's corpora row takes `ladder/*` (own).
- `tools/gate/test/same-plans.test.ts`: `ladder/js` added to difference 5's ADDED; tools/gate README's suite and item
  tables.
- Design §12 (additions: §12.1 the ladder's fixes, written after them; §12.2 the census decisions).
- `npm run gate -- test --base 62a8680 --also ladder/js --detach`: r1778 (result in Step 5).

### Why
- Explicit edges for handlers (census 1): the SSA builder must make the handler's block arguments anyway; mid's model
  is the same; a side table would make every consumer recompute liveness at the handler.
- The ladder at checkpoint, not test: it captures seven bundles (about a minute); `test` stays the quick loop.
- `--offline` in the suite's argv: the fetch has already run; the runner itself should not reach the network.

### What worked
- `node --test test/same-plans.test.ts` after the change: `ℹ pass 2 / ℹ fail 0`.
- `npx tsc -p .gate.d/tsconfig.json`: clean. The gate's invocation locally: `GATED_ITEMS` (ms, cookie) and
  `GATED_RESULTS` gave `{"schema":"ctk-records/2","item":"ms","key":"interp","outcome":"pass",…}` and the same for
  cookie, exit 0.

### What didn't work
- tools/gate `npm test` with the new suite: `ℹ tests 216 / ℹ pass 213 / ℹ fail 3`: both same-plans tests
  (`+   'ladder/js'` among `the same families, in the same order`) — fixed as above — and `remote: a preempted job
  keeps what it finished; the rest runs in a new job`, the timing-sensitive test CTK-038's diary also saw fail on the
  laptop and pass elsewhere (not this change).
- `npm run gate -- test … --no-wait`: `gate: unknown argument --no-wait`; the flag is `--detach`.

### What I learned
- A fetch's `dir` is a single name, used only to tell the submitter whether a host has the data: for node 22 the x64
  directory's name is given (bling's is `…-linux-arm64`); the fetch itself does the right thing on each host.

### What warrants a second pair of eyes
- `.gate.d/90-events.ts` gained `ladder/*` in a shared row (checkpoint, own): a policy change the coordinator may want
  to confirm.
- `test/apps/js` at 195 assumes the fetch succeeds on both hosts; a failing fetch is a setup error, not a skip.

### Code review instructions
- `.gate.d/02-data.ts` (pins, fetches), `.gate.d/10-suites-packages.ts` (apps/js entry, `ladder/js`),
  `.gate.d/90-events.ts`, `tools/gate/test/same-plans.test.ts`, `apps/js/tools/node22.{ts,json}`.
- `npm run gate -- plan checkpoint --base 62a8680` shows `ladder/js` on both architectures.

## Step 5: The gate's verdicts, and a listing that differs by C library

`gate test` (r1778) passed everything except apps/js's tests on uu: a fresh capture's two-byte string printed
differently there. Fixed in the test, then the checkpoint on the final tree (r1807) passed, with the ladder at 7 of 7
on both hosts and apps/js's 195 tests, captures included, on both.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Phase 6's gates.
**Commits:** 2de4ade (corpus: closures.js), 98f4421 (the import test's comparison; design §12.1).

### What I did
- `npm run gate -- test --base 62a8680 --also ladder/js --detach` → r1778; `npm run gate -- wait r1778` in the
  background.
- Meanwhile closures.js gained two cases (one closure's properties `Object.assign`ed onto another; a never-called
  function's prototype). Checked that they catch the old defects: with 436ddae's runtime.ts, `run corpus/closures.listing
  --check` printed `b:1 b:2 x 2` and `uncaught TypeError: Cannot set properties of undefined (setting 'marker')`, `DIFFERENT
  from node`; with the current one, node's output.
- r1778's failure, from `npm run gate -- log r1778 test/apps/js@x64`: `✖ boilerplates.js: so does every listing of a
  fresh capture, and the committed listing is current … AssertionError [ERR_ASSERTION]: run \`npm run corpus\``, the
  two texts differing by 5 characters at the constant pool. Captured boilerplates.js on uu by hand: the string
  `'café ✓ 日本'` printed `…\x2713 <0xe5>\x672c>` on uu (glibc 2.35) and `…\x2713 <0xe5>,>` on the
  laptop (glibc 2.39). `std::isprint` of a value over 255 is undefined, and the two glibcs answer differently.
- `test/import.test.ts`: the comparison reduces each `<String[n]: u#…` constant to its length. Design §12.1 notes it.
- `npm run gate -- checkpoint --base 62a8680 --detach` → r1807.

### What worked
- r1778: `FAIL … 826 items`; everything else passed, among them `ladder/js @x64 uu interp 7`, `ladder/js @arm64 bling
  interp 7`, `test/apps/js @arm64 bling checks-off 195, checks-on 195`, `test/tools/gate @x64 checks-off 211 (5
  skipped)`, `spec/native` and `bench` on both.
- r1807: `PASS checkpoint ctk-js-001/packages (r1807) on tree 7c3c78c27d029242 after 12:30: 924 items, 113 run, 0 shared,
  811 already proven`; `test/apps/js @x64 uu checks-off 195, checks-on 195`, the same `@arm64 bling`; `ladder/js` 7 on
  both; the realworld programs (doom, lua, sqlite, zstd) natively; every package's tests.

### What didn't work
- r1778, `test/apps/js @x64 uu: checks-off 194 (1 failed)`; `checks-on`: `no record with key "checks-on"` (the
  script stops after the first mode fails).

### What I learned
- A listing's text is not a function of node alone: V8 calls the C library while printing. The values recovered from
  the source make that harmless for execution; only the byte comparison of listings needed to know.

### What warrants a second pair of eyes
- The fetch's first run on a host downloads node (about 30 MB) and the ladder's nine tarballs; both passed on uu and
  bling in r1778.

### Code review instructions
- `apps/js/test/import.test.ts` (`stable`), `apps/js/corpus/closures.js` (end).

## Step 6: Review of PR #39: a destructuring default before its nested pattern (the coordinator)

PR #39 opened (2026-12-08); Codex's review raised one finding, on `apps/js/src/source.ts`'s `pattern`: for a
destructuring default whose target is a nested pattern, V8 evaluates the default before destructuring it, but the
traversal visited the pattern first, so `literalSites` listed the literals in the wrong order (and `recoverLiterals`,
which pairs sites with instructions by index, could swap same-shaped constants or refuse).

### What I did
- Captured `function nested({ a: { b = { v: 1 } } = { v: 2, w: 3 } })`, `function member(arr, o) { [o[[7, 8, 9][0]] =
  [1, 2]] = arr; }` and `function arrayNested([[x = { p: 1 }] = [{ q: 1, r: 2, s: 3 }]])` under node 22.23.5. The
  bytecode creates `{v: 2, w: 3}` (`ObjectBoilerplateDescription[4]`) before `{v: 1}` (`[2]`); `[7, 8, 9]` before `[1,
  2]`; `[{q…}]` before `{p: 1}`. The traversal gave `{ v: 1 }, { v: 2, w: 3 }`, `[7, 8, 9], [1, 2]` and `{ p: 1 },
  [{…}]`: wrong for the nested patterns, right for the member target.
- Fixed it as ECMA-262 orders it (DestructuringAssignmentEvaluation): a target that is a reference is evaluated before
  the value and its default; a nested pattern after its default. The review's suggestion (always the default first)
  would have broken the member-target case. New test in `test/source.test.ts` with the three captured orders.

### What worked
- `npm test -w apps/js`: `ℹ pass 196 ℹ fail 0 ℹ skipped 0` in both modes (node 22.23.5 found). The gate's minimum for
  `test/apps/js` raised to 196.

## Step 7: The gate's jobs after PR #42 (the coordinator, 2026-12-09)

The user, after PR #42 (jobs charged by measured use, elastic `npm test` suites through `CTK_TEST_JOBS`, two timing
CPUs) merged: "We update the gate tool on main after merging #42, rebase / merge main and see what you need to adjust
/ improve your gate jobs to be perfect, not too much, just enough."

### What the job database showed
`npm run gate -- db "SELECT family, arch, … FROM jobs WHERE family LIKE '%apps/js%' OR family LIKE 'ladder%' …"`:
- `test/apps/js` (declared 2 cores, 2 minutes): on uu 71–296 s wall, 6–9.5 threads at the 90th percentile, up to
  1255 CPU-seconds and 3.3 GB peak — `node --test` ran a file per core, unbounded before #42's `CTK_TEST_JOBS`; on
  bling (2 pinned cores) 110–290 s at about 1.2 threads, about 310 CPU-seconds. The slowest tests are the differential
  ones (generic versions on mid, Wasm and native: 85 s; longjumps.js compiled: 76 s; random arguments: 66 s, locally).
- `ladder/js` (declared 2 minutes, timeout 20): 5–16 s for the seven rungs, 1 core, about 400 MB.
- The planner priced `test/apps/js` from its configured 2 minutes.

### What changed
- `test/apps/js`: `jobs: 4` (4 test files at once, up to 8 when the host is idle), `minutes: 3`.
- `ladder/js`: `minutes: 0.3`, `timeout: 10`.
- `.gate.d/90-events.ts`: the ladder moves from checkpoint's corpora row into `TEST_TAKES` (`own`): every `test` of a
  change that edits apps/js runs it (18 s), since it is how the engine's progress is measured; checkpoint keeps it
  through `TEST_TAKES`. Still `own`, not `reached`: it only interprets, so a change in the toolkit, mid or a backend
  cannot change it; when it gains compiled columns (CTK-JS-003 on), it becomes `reached`.
- `tools/gate/README.md` and `apps/js/README.md` say where it runs.

### What worked
- `npm run gate -- plan test --base origin/main` with an apps/js edit: `test/apps/js` x64 and arm64 at 3.0 min on 4,
  `ladder/js` x64 and arm64 at 18 s on 1; checkpoint the same plus its other rows. `npm test -w tools/gate`: 258 pass.
