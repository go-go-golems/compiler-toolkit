---
Title: Diary
Ticket: CTK-JS-011
Status: active
Topics:
    - compiler
    - javascript
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The building agent's diary for CTK-JS-011: the measurement of what stops each ladder rung compiled, the design, the build, the gates."
LastUpdated: 2026-12-09T16:30:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

The building agent's diary for CTK-JS-011. Steps are chronological.

## Step 1: The brief

### The request (verbatim, the coordinator's brief, 2026-12-09)

> You are building ticket **CTK-JS-011** in the compiler-toolkit monorepo: the JavaScript library in apps/js's compiled
> code (JSON, Symbol and iterators, Map and Set, the String and RegExp methods), measured by the package ladder.
>
> ## Where
> - Worktree: `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/js-011`, branch `ctk-js-011/library`.
>   - The branch starts from `ctk-js-004/objects` (PR #50, the object model, about to merge) at 0b821ab, plus the ticket commit f838486.
>   - Merge `origin/ctk-js-004/objects` again if it moves, and `origin/main` once #50 has merged.
>   - Push only with an explicit refspec: `git push origin refs/heads/ctk-js-011/library:refs/heads/ctk-js-011/library`.
>   - Open no PR and merge nothing into main; the coordinator does that.
> - Ticket: `ttmp/2026/12/09/CTK-JS-011--apps-js-the-library-in-compiled-code-json-map-set-symbol-and-iterators-the-string-and-regexp-methods-and-ladder-rungs/`. Read its `index.md` first.
> - Then read:
>   - AGENTS.md;
>   - `apps/js/README.md`;
>   - CTK-JS-006's design (`ttmp/2026/12/08/CTK-JS-006--…/design-doc/01-…md`), whose library part is this ticket;
>   - CTK-JS-004's design and diary (`ttmp/2026/12/08/CTK-JS-004--…`): maps, properties, elements, the inspector, RegExp objects on the engine, the collector integration;
>   - CTK-JS-002's architecture doc;
>   - CTK-JS-005's design §5.9: what a new heap class needs for the collector (visitors generated from the rtq class, the write barrier, the verifier).
>
> ## Order of work
> 1. **Measure first.** Run the ladder compiled (`npm run ladder -w apps/js`, offline once fetched). For each of ms, semver, picomatch, acorn, cookie and React, find exactly which builtin or operation stops it: `undefined is not a function` names neither, so instrument or bisect. Record the table in the diary, then order the work by how many rungs each item unblocks.
> 2. **Design.** Add this ticket's design to its `design-doc/`, building on CTK-JS-006's.
>    - It covers representations (Symbol values and the well-known symbols; Map/Set as ordered hash tables in rtq; iterator objects; JSON's parser and serializer) and how each meets the collector and the inspector.
>    - It also covers what is deliberately left out.
>    - A design change mid-ticket goes into the document before the code.
> 3. **Build**, in the measured order. Expected areas:
>    - `JSON.parse` and `JSON.stringify`, matching node byte for byte, including indent, replacer and toJSON as far as the packages need;
>    - `Symbol`, `Symbol.iterator`, iterators and for-of;
>    - `Map` and `Set`;
>    - `String.prototype.replace` (string and function replacements, `$` patterns), `split`, `match`, `matchAll`, `search` with regexes;
>    - the rest of `RegExp` (`lastIndex`, flags, global and sticky);
>    - whatever else the measurement names.
>    Error messages are V8's exactly, since corpus outputs are compared with node's.
>
> ## Gates and constraints
> - **Corpus programs** for each new area, captured only under node 22.23.5 (`~/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node`; `npm run corpus -- <name>` captures with it). Never recapture other listings with another node. Each runs whole on mid, Wasm and native, and under the collector's stress mode (a collection at every allocation, the heap verified).
> - **Tests in both modes** (`TK_CHECKS` off and on).
>   - Update apps/js's expected counts in `.gate.d/10-suites-packages.ts`, the ladder's compiled rungs, and the coverage counts.
>   - apps/js's test suite already takes about 19 minutes at 4 workers on uu and about 2.7 GB in whole.test.ts. Keep new tests proportionate: put large differential sweeps in a corpus program or the stress suite, not in a test that compiles dozens of programs.
> - **While working:** `npm run gate -- test --base <the commit you started from or last merged>`.
> - **At the end:**
>   1. `npm run gate -- plan checkpoint --base origin/main`, then `checkpoint --base origin/main --suites <every suite the plan says the change reaches>` on x86-64 and AArch64. Native engines only. Not `pr`.
>   2. Don't commit gate-configuration changes and resubmit while your own checkpoint is running, unless it is failing: a resubmit supersedes the running request.
>   3. Check GitHub Actions on your pushed head (`gh run list --branch ctk-js-011/library`, then `gh run view <id> --log-failed`). It must be green: it runs node 24 on a roughly 7 GB runner, where memory matters.
> - **No timing.** Feature tickets report coverage (the ladder, functions compiled); timing belongs only to the benchmark set.
> - **Refactors:** replace directly, with no shims or old paths kept alive.
> - **Commits** end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
> - **The diary:** keep it in the ticket's `log/` (`docmgr doc add --ticket CTK-JS-011 --doc-type log --title "Diary"`). It holds the request verbatim, what you did, failures with the exact command and error, and the commits. Never invent output.
> - **Scratch:** `/tmp/claude-1000/s/183685462892/scratchpad/js-011/`.
> - **Other agents:** CTK-JS-010 is changing how the gate runs workspace test suites (per file, elastic) in tools/gate and `.gate.d/`. Don't change tools/gate's runner or scheduling. If its changes reach main first, merge main and adapt.
>
> ## Final message
> - The measured blockers table, before and after.
> - The ladder (interpreted and compiled per engine) and functions compiled.
> - What was built and what was left out.
> - Test counts in both modes.
> - The checkpoint id and verdict, and the CI run.
> - Anything a reviewer should look at, and open questions.

### What I did

- Read the ticket's index, AGENTS.md, apps/js's README, CTK-JS-006's design (its §5.2–5.7 are this ticket's), CTK-JS-004's
  design (with §13's changes) and the end of its diary, CTK-JS-005's §5.9; the runtime's base.rtq, iterate.rtq, js.rtq,
  values.rtq, regexp-object.rtq, the built-in table (src/builtins.ts) and the image builder's head.
- `git merge --no-edit origin/ctk-js-004/objects` (eb7e973: its diary of checkpoint r2965), `npm install` at the root.

## Step 2: The measurement

### The ladder, compiled, at the branch's start (tree of eb7e973 merged)

`npm run ladder -- --work $S/ladder` (S the scratch directory; the packages fetched): every rung runs on the
interpreter (ms 10/10 functions translated, fast-deep-equal 6/6, cookie 13/13, semver 58/58, picomatch 36/36, acorn
130/130, react 65/65). Compiled, the same on mid, Wasm and native:

```
ms: pass   fast-deep-equal: pass   picomatch: pass
cookie:  exit 0, line 1: printed "uncaught ReferenceError: JSON is not defined"
semver:  exit 134, line 1: printed "" … ctk-js: abort: a feature this build does not support yet / wasm trap: unreachable
acorn:   exit 0, line 1: printed "uncaught TypeError: undefined is not a function"
react:   exit 0, line 1: printed "uncaught ReferenceError: Symbol is not defined"
```

### Which built-in: a census of each bundle against the built-in table

`undefined is not a function` names nothing, so I measured from the other side: which built-ins each bundle uses under
node, against which ones apps/js's table has. Two scripts in the ticket's `scripts/`:

- `01-builtin-census.cjs <bundle.js> [out.json]` (after CTK-JS-007's census): wraps every function-valued own property of
  the built-in objects, every accessor, and every other configurable own property (globals such as `JSON`, `Symbol`,
  constants such as `Symbol.iterator`) by a counting getter or wrapper, requires the bundle under node 22.23.5, and
  counts the uses whose caller's file is the bundle.
- `02-missing.ts <census.json>…`: the labels of a census that `BUILTIN_OBJECTS` (src/builtins.ts) does not have.

Output (`node --conditions=ctk-source …/02-missing.ts $S/census/*.json`, from apps/js):

```
acorn: globalThis.Symbol 2, String.prototype.replace 20
cookie: globalThis.decodeURIComponent 1, globalThis.encodeURIComponent 1, globalThis.JSON 1, JSON.stringify 1
fast-deep-equal: nothing missing
ms: nothing missing
picomatch: nothing missing
react: globalThis.Map 9, globalThis.Set 8, globalThis.Symbol 33, Map.prototype.forEach 2, Map.prototype.get 6, Map.prototype.set 4, Set.prototype.add 1, Set.prototype.clear 10, Set.prototype.delete 1, Set.prototype.forEach 11, Set.prototype.size 1, Symbol.for 31
semver: globalThis.process 3, String.prototype.match 25, String.prototype.replace 19
```

A function the table has may still refuse a case: `String.prototype.split` aborts (`Abort(5)`, "a feature this build
does not support yet") for a RegExp separator (arrays.rtq), and semver calls `split` 248 times, with a regular
expression in `new Range` (`range.split(/\s*\|\|\s*/)`). semver's `process` is read under `typeof process === 'object'`
and gives node's output without it. acorn's `Symbol` is read under `typeof Symbol !== "undefined"` (it then defines
`Parser.prototype[Symbol.iterator]`); its `undefined is not a function` is `String.prototype.replace`, the only missing
function it calls.

### The blockers

| Rung | Compiled at the start | What stops it, first | What it needs after that |
|---|---|---|---|
| ms | passes | — | — |
| fast-deep-equal | passes | — | — |
| picomatch | passes | — | — |
| cookie | `ReferenceError: JSON is not defined` | the global `JSON` (`JSON.stringify(cookie.parse(…))` loads its callee before it parses) | `decodeURIComponent` (parse: `E%3Dmc%5E2`), `encodeURIComponent` (serialize) |
| semver | abort (exit 134), nothing printed | `String.prototype.match` (missing: SemVer's constructor; the TypeError is caught by `parse`'s try, so `valid` returns null silently), then `split` with a RegExp (Abort 5) in `new Range` | `String.prototype.replace` (19 calls) |
| acorn | `TypeError: undefined is not a function` | `String.prototype.replace` (20 calls, with regular expressions) | — (`Symbol` only under typeof) |
| React | `ReferenceError: Symbol is not defined` | `Symbol.for` (31 calls at module level) | `Map` (9 made; get, set, forEach), `Set` (8 made; add, clear, delete, forEach, size) |

### The order of work, by rungs unblocked

1. **The string methods with regular expressions** (`match`, `replace`, `split`; `matchAll` and `search` with them):
   semver and acorn, two rungs. They dispatch through `RegExp.prototype[Symbol.match]` and the others, so **Symbol**
   (the value, the well-known symbols, symbols as property keys) comes first as their base.
2. **JSON and the URI functions**: cookie, one rung (and the corpus programs strings, exceptions and boilerplates, which
   stop at `JSON is not defined`).
3. **Symbol.for, Map and Set, iteration through `Symbol.iterator`**: React, one rung, and the corpus programs construct
   (`Set is not defined`) and conversions (`Symbol is not defined`; it also needs `BigInt`).

The corpus programs that do not yet print node's output whole (`npm run js -- run corpus/<n>.listing --whole --engine
wasm --check`): boilerplates, exceptions, strings (`JSON is not defined`), construct (`Set is not defined`),
conversions (`Symbol is not defined`), literals (`undefined is not a function`: `s.replace(/o/g, '0')`).

## Step 3: Symbols and iteration (commit f08ee4b)

Symbols first, since every regexp-aware String method dispatches through a well-known symbol.

- `class Symbol extends Name { flags; description }` (base.rtq), a root map; the thirteen well-known symbols are image
  objects named `Symbol<Name>` (src/rtq/symbols.ts lists them, in a module of its own: keeping the list in externs.ts
  made `rtq check` fail with `ReferenceError: Cannot access 'WELL_KNOWN_SYMBOLS' before initialization`, a circular
  import between heap.ts and externs.ts). The built-in table writes `@@iterator` for a key; `Image.key` resolves it.
- Property keys are `Name` everywhere in objects.rtq, maps.rtq, keys.rtq, objectlib.rtq; a symbol's hash is its hash
  field (made from RuntimeState slot 1, a counter, through IntegerHash). Messages use `KeyText(key)`.
- Failure on the way: `sed '500,840s/, key, /, KeyText(key), /'` in objects.rtq also rewrote calls that are not
  messages (SetThroughAccessor, AddDataProperty, DictionaryAdd, DefineDataProperty), so symbol keys were stored as the
  strings `Symbol(desc)`; I reverted those six lines by hand.
- Iteration: GetIterator through `@@iterator` (iterate.rtq), Array.prototype's `@@iterator` the same function object as
  `values`, an unchanged-array fast path guarded by IsArrayIterationUnchanged, Array.from, the arguments object's
  `@@iterator` field.
- Front-end limits met in scratch programs (CTK-JS-001's, not changed here): sloppy-mode `arguments` (mapped arguments
  are not translated: test programs are strict), and literals with nested arrays/objects in some positions
  (`[['p',1],['q',2]].entries()`) that whole compilation cannot recover from the source.

## Step 4: The string methods with regular expressions, JSON, the URI functions (commit 2f931d5)

- regexp-methods.rtq: String.prototype.match, matchAll, replace, replaceAll, search, split dispatch to the argument's
  `@@…` method (GetMethod), else the string algorithm; RegExp.prototype[@@match … @@split] through RegExpExec;
  GetSubstitution; SpeciesConstructor; the RegExp string iterator. A scratch program (`re1.js`: `$` patterns, function
  replacements, split with captures and limits, sticky and global lastIndex, a user `exec` and a user `@@replace`)
  prints node's output on Wasm.
- `npm run ladder -- --offline --work $S/ladder semver acorn literals`: semver and acorn pass compiled on mid, Wasm and
  native.
- json.rtq: stringify and parse as design §4.4. One mismatch on the first run of `json1.js` (a table of 28 bad texts
  against node): I had appended " in JSON" to every caller message, giving `Unexpected non-whitespace character after
  JSON in JSON at position 7`; node's template already ends in "JSON". Fixed; then the program printed node's output.
- uri.rtq and URIError (an error constructor, `URIErrorMap`, `ThrowURIError`). `uri1.js` matches node.
- `npm run ladder -- --offline --work $S/ladder cookie`: cookie passes compiled on the three engines.

## Step 5: Map and Set (commit e33b34f)

- collections.rtq: V8's ordered hash tables as design §4.3, forwarding records for live iterators; identity hashes in
  PropertyArray slot 0 / dictionary slot 4 (maps.rtq: LoadField/StoreField index from 1, the growth copies the hash,
  NormalizeProperties carries it, GrowNameDictionary copies slot 4).
- The scratch program `coll1.js` (every key kind, 1000 entries with half deleted, iteration across deletes, a rehash
  and a clear, forEach adding entries, V8's messages, objects as keys in fast mode, dictionary mode and with a grown
  property array) printed node's output on Wasm the first time, and on mid and native.
- Stress mode found a verifier gap: `run … --whole --engine wasm --gc-interval 1 --verify-heap --check` on sym1.js
  printed `ctk-js: heap verifier: broken rule 4 at address 10224` / `wasm trap: unreachable`. VerifyMap (and
  VerifyDictionary) accepted only internalized strings as keys; a symbol key in a descriptor broke rule 4. Both accept
  symbols now, and VerifyObject checks the hash slot. Then coll1, json1, uri1, re1, sym1 and sym2 pass under stress.
- The inspector: formatMap, formatSet, formatIterator (with the preview: a copy of the iterator is stepped), and the
  tag in getPrefix (design §8 items 4, 5). `insp1.js` found one bug, the cap of 100 entries (`if (n == 100)` skipped
  only the 101st entry); with `n >= 100` it prints node's output.
- `npm run ladder -- --offline --work $S/ladder react cookie`: React passes compiled on mid, Wasm and native.

The coordinator's message arrived here: PR #50 merged into main as 10e9f8e; merge origin/main from now on and use
`--base origin/main`; read tools/gate/docs/playbook-feature-tests.md (PR #54). Merged origin/main (7c497c6, no
conflicts, no file changed beyond #50, which the branch had).

## Step 6: Corpus programs and tests

- Six corpus programs, from the scratch programs: symbols.js, iterators.js, collections.js, json.js,
  regexpstrings.js, uri.js. Two needed changes before capture: symbols.js read `Reflect` (left out, design §6), and
  iterators.js printed `notFn is not iterable`, V8's source-text form (design §8 item 2); it prints the message's end.
- **Failure:** `npm run corpus -- symbols iterators …` ignores its arguments and recaptures every program, under the
  npm's node (v24.18.0): every existing listing changed (the header line `under node v24.18.0`, and addresses). I
  reverted them (`git checkout -- corpus`), deleted the six new listings, and ran the script under node 22.23.5
  itself (`~/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node --conditions=ctk-source tools/capture-corpus.ts`). That too
  rewrote every listing, with only addresses changed (`- shared_info: 0x0c8ff19bca31` → `0x20c98f47ca41`); I reverted
  the existing ones again, so the branch adds the six new captures only, all `under node v22.23.5`.
- Whole: the six, and strings, exceptions, boilerplates, literals, construct (which waited for the library), print
  node's output on Wasm; conversions stops at `BigInt is not defined` (left out).
- Tests (playbook §2): the eleven run whole in a new file, `test/whole-library.test.ts` (list `LIBRARY` in
  test/corpus.ts; whole.test.ts's "other programs" test skips them), so it runs in parallel with whole.test.ts.
  `test/library-builtins.test.ts`: QuoteJSONString, URIEncode and URIDecode against the host on 2000 random strings
  each, on Wasm, 7 s locally.
- Coverage of the corpus (generic.test.ts, `CTK_JS_COVERAGE=1`): 335 functions, 74 with an int32 version, 106 with a
  generic one (was 294, 70, 98 with 40 programs).
- **Planted fault** (playbook §4.4): JsonHex4's lower-case digits made upper case (`StringFromCharCode(55 + d)`):
  `node --conditions=ctk-source --test test/library-builtins.test.ts` failed, `✖ QuoteJSONString is JSON.stringify of
  a string (seed 20261209)`, `actual: '"\\u001F中\\b\\\\/"'`. Reverted.
- Gate configuration: apps/js 378 / 377 (checks off / on: 11 whole-library tests and 2 library-builtins tests more; see step 7
  for the measured count), ladder/js's compiled minimums 7 on each engine (failuresAllowed removed), stress/js-gc 110.

## Step 7: What the other test files said, and TK_CHECKS

- **The interpreter runs in node's realm.** `node --conditions=ctk-source --test test/tjs.test.ts` failed with
  `RangeError: Maximum call stack size exceeded` (`Module.run` → `runtime.ts:213` → `new Map` → `Module.run` …):
  iterators.js replaced `Array.prototype[Symbol.iterator]`, and the ign interpreter, which runs the program's objects
  as node's own, then ran the patched function for node's own `new Map(array)` inside the interpreter, recursively.
  iterators.js now gives one array its own `@@iterator` (the fast path's other guard) instead.
- **node 24's util.inspect differs from node 22's.** `npm run js -- run corpus/symbols.js --check` (the interpreter, on
  the host's node v24.18.0) printed `{ a: 1, b: 3, Symbol(desc): 2 }` where node 22 prints `[Symbol(desc)]: 2`
  (checked: `node -e 'console.log({[Symbol("a")]:1})'` prints `{ Symbol(a): 1 }` on v24.18.0, `{ [Symbol(a)]: 1 }` on
  v22.23.5). interp.test.ts compares the interpreter's output, printed by the host's node, with node 22's capture, so
  the corpus prints no object with symbol keys; the compiled inspector's `[Symbol(…)]: v` is checked by the scratch
  program sym1.js only. Likewise the interpreter's spread names its own variable (`x is not iterable`): the programs
  print only the error's name there. After these changes, `--test-name-pattern '^(symbols|…|construct)\.js'
  test/interp.test.ts`: 22 pass.
- Counts that follow the corpus: tjs.test.ts's integer functions 70 → 74 (`74 !== 70`).
- Recaptured the three changed programs under node 22.23.5 (and reverted the other listings again, as in step 6).
- `test/whole-library.test.ts` took 281 s (checks off, 3 engines) on the busy laptop: over the playbook's 90 s, so it is
  two files now, whole-library-new.test.ts (the six) and whole-library-old.test.ts (the five), sharing
  test/whole-library.ts.
- **TK_CHECKS found four programs aborting** (`TK_CHECKS=1 node --conditions=ctk-source --test
  test/whole-library.test.ts`: symbols, collections, json, boilerplates failed with `wasm: standard error`, `+
  'ctk-js: abort: an internal error\nwasm trap: unreachable\n'`). To find the site I numbered every checked
  UnsafeCast's abort (a temporary change to src/rtq/lower.ts printing `castsite N: <position>` at compile time, and
  ReportAbort printing the reason with RawMessage; both reverted). Reason 567: `json.rtq:273`, `let keys: JSArray =
  UnsafeCast<JSArray>(st.objects[4])` before the test for undefined. The second, by reading: FormatCollection cast a
  Map to JSCollectionIterator to initialize a variable. Both fixed (the cast only where the type holds).
- **A carriage return in an expected output.** `git commit` warned `in the working copy of
  'apps/js/corpus/json.stdout', CRLF will be replaced by LF`; with `core.autocrlf=input` the committed blob had lost
  the CR (`git show HEAD:apps/js/corpus/json.stdout | grep -c $'\r'` → 0, the working file 1), so a fresh checkout
  would fail json.js. json.js now prints each parse error's message through JSON.stringify; recaptured under node
  22.23.5 (commit after 66df091).

## Step 8: The gate's `test`, first try (r3108)

`npm run gate -- test --base origin/main` → r3108. test/apps/js @x64 (j3109 on uu) failed: `checks-off on uu: 1
failed (412 passed)`; `✖ URIEncode is encodeURIComponent and encodeURI … Error [RuntimeError]: unreachable at
AllocateRawSlow … at StringAdd … at URIEncode`. I had raised library-builtins' N from 400 to 2000 and run it only with
the planted fault: 2000 cases' strings exhaust the harness's 64-page heap, which has no collector. The test now moves
the allocation pointer back before each case (7 s checks off, 12 s on, locally). The count was also wrong: my 378
left out the per-program tests the six new corpus programs add to interp.test.ts and import.test.ts; uu counted 413
(412 passed + 1 failed), so apps/js expects 413 / 412. I cancelled r3108 (it was failing) and resubmitted.

## Step 9: The checkpoint (r3134) and main's #56

`npm run gate -- plan checkpoint --base origin/main`, then `npm run gate -- checkpoint --base origin/main --suites
bench-js,ladder/js,stress/js-gc,test/apps/c,test/apps/gb,test/apps/js,test/apps/query,test/apps/tensor,test/apps/typed,test/apps/wasm,test/apps/workbench,test/packages/backend,test/packages/mid,test/packages/rv32,test/packages/toolkit,test/packages/workbench,test/tools/bench,test/tools/bench-js,test/tools/gate`
(every suite the plan named; native engines only) on HEAD f0e067f:

```
PASS  checkpoint ctk-js-011/library (r3134) on tree ecb1c8da9123071e after 49:18: 232 items, 190 run, 0 shared, 42 already proven
pass  test/apps/js @x64                    uu        checks-off 413, checks-on 412 (1 skipped)
pass  test/apps/js @arm64                  bling     checks-off 413, checks-on 412 (1 skipped)
pass  ladder/js @x64                       uu        interp 7, mid 7, wasm 7, native 7
pass  ladder/js @arm64                     bling     interp 7, mid 7, wasm 7, native 7
pass  bench-js @x64                        uu        node 13, node-sparkplug 13, node-jitless 13, ours 13, ours-wasm 13, ign 13
pass  bench-js @arm64                      bling     node 13, node-sparkplug 13, node-jitless 13, ours 13, ours-wasm 13, ign 13
pass  stress/js-gc @x64                    uu        checks-off 110 (2 skipped)
pass  stress/js-gc @arm64                  bling     checks-off 110 (2 skipped)
```

(and every dependent workspace's tests: toolkit, mid, rv32, backend, apps/c, query, tensor, typed, gb, wasm on both
architectures, workbench, tools/bench, tools/bench-js, tools/gate.)

Then, at the coordinator's word: merged origin/main (c2ead36, PR #56: workspace tests per file and checks mode,
elastic) as 4192a3d, no conflicts; `npm run -w tools/gate plans:update` (6 lines of plans.json: apps/js 4 → 19
minutes and 20 → 40 timeout, ladder/js 0.3 → 5.5 and 10 → 15, stress/js-gc 4.5 → 14 and 15 → 25), committed alone as
dee9ab7 ("tools/gate: plans.json regenerated for main's #50 sizes"); tools/gate's `npm test` locally: 271 pass.
CI (GitHub Actions) runs on pushes to main and on pull requests only (.github/workflows/test.yml): there is no run for
this branch until its pull request exists.

## Step 10: r3184 cancelled; generic.test.ts split; main merged twice more

- r3184 (`test --base origin/main --suites test/apps/js,test/tools/gate`, after merging #56) was cancelled at the
  user's word so the gate server could be redeployed with #56's code.
- **The split** (the coordinator's request: generic.test.ts took about 400 s under TK_CHECKS, one core). First cut, five
  files by kind; measured one at a time on the laptop (`node --conditions=ctk-source --test test/<file>`):

  | file | checks off | checks on |
  |---|---|---|
  | generic-tjs (tjs against ign) | 3 s | 5 s |
  | generic-engines (mid, Wasm, before the optimizer) | 70 s | 241 s |
  | generic-optimized (mid, Wasm, native, after it) | 92 s | 388 s |
  | generic-programs (numbers-only programs, Wasm and native) | 38 s | 152 s |
  | generic-int32-off (int32 off, a function with no return, coverage) | 64 s | 273 s |

  Second cut, per engine, measured under checks: mid alone 196 s, Wasm alone 228 s, mid after the optimizer 283 s. So
  the cost is per program (the lowering, mid's optimizer and verifier under TK_CHECKS, the ign interpreter's reference
  answers), not per engine. Third cut, kept: shares of the corpus. `engineTest(optimize, engines, part, parts)` in
  test/generic.ts takes every parts-th program; generic-engines-1…3 (before the optimizer, mid and Wasm),
  generic-optimized-1…4 (after it, mid, Wasm, native), generic-programs-wasm and -native, generic-int32-off (2 tests),
  generic-coverage, generic-tjs: 13 files, 13 tests a mode (8 before). Commit 68d8073. Estimated per file under checks
  from the measurements: about 80 s (engines) and 100 s (optimized); the gate's per-file records (r3213) give the real
  ones (below).
- A self-inflicted failure: `pkill -f "test/generic-" ; …` matched its own shell and killed the command (exit 144)
  before the Python ran; rerun without the pkill.
- Merged origin/main 142696c (#55 trace-repl, #54 numbers and the playbook) as fcaef50. Conflicts: `.gate.d/10-…`
  (apps/js: main's 388/387 + this branch's 48 + the split's 5 = 441/440; main's new test files do not iterate the
  corpus, so no cross term), `.gate.d/37-…` (stress/js-gc 112: 46 programs whole and 10 mixed, on two engines),
  tjs.test.ts (81 integer functions, measured: `random arguments: 81 functions, 23057 inputs ran, 1243 skipped`),
  whole.test.ts (main's NARROWED skip kept with the LIBRARY exclusion), generic.test.ts (main changed COVERAGE; the
  file is split: generic.ts has 361/81/116, measured with CTK_JS_COVERAGE=1), plans.json (main's side, then
  `npm run -w tools/gate plans:update`; plans.test.ts 2 pass). collections, json and symbols still print node's output
  whole natively after #54's whole.ts changes.

## Step 11: r3213 cancelled; the long files split

`npm run gate -- test --base origin/main --detach` → r3213 (257 items). The coordinator cancelled it at the user's
request after 13.7 min: the apps/js job's tail was one process on one core (uu: checks-off whole.test.ts 588 s,
checks-on whole.test.ts over 800 s, checks-on interp.test.ts 468 s, checks-on generic-coverage.test.ts 352 s,
whole-library-new 256 s, whole-library-old 202 s with checks on). The user's direction: no more full `test` requests
while working; split the long files; one narrowed checkpoint at the end.

- **Setup per process** is small, so splitting multiplies nothing heavy (a scratch script timing an import and two
  compiles): `import 536 ms, checkedRuntime 333 ms, first compileWhole 2047 ms, second 1571 ms`; under TK_CHECKS
  `import 525 ms, checkedRuntime 268 ms, first compileWhole 6399 ms, second 6202 ms`. No disk cache.
- **whole.test.ts** → test/whole-helpers.ts (`WHOLE`, `share(k)`, `wholeTests(k)`, `otherTests()`), whole-1 … whole-10
  (ten shares: each program, by cost = 1000 + its listing's lines, to the share with the least so far) and
  whole-other.test.ts (mid without its optimizer; the other corpus programs). CTK-JS-011's eleven programs join WHOLE,
  so whole-library-new/-old.test.ts and whole-library.ts are gone (and `LIBRARY` from corpus.ts). The selectors
  CTK_JS_WHOLE_ENGINES and CTK_JS_WHOLE_PROGRAMS work as before; a named program outside WHOLE goes to share 1. The
  in-process cache of compiled programs is gone: each test compiles its own (the three programs without the optimizer
  compile again in whole-other).
- **interp.test.ts** → its two corpus loops in interp-1 … interp-4 (every fourth program; test/interp-helpers.ts); the
  five other tests stay.
- **generic-coverage.test.ts** → generic-coverage-1 … 3, each a share's counts (`COVERAGE_SHARES`: 128/5/12, 84/25/29,
  149/51/75, which each file checks add up to `COVERAGE` 361/81/116).
- Counts: whole and interp unchanged; coverage +2, so apps/js expects 443 / 442. plans.json unchanged by
  `plans:update`. The playbook (§4.1, §4.2, the change log) names the new files.

Measured on the laptop, three files at a time while other agents loaded it (load average about 7 at the start), with
`time-one.sh FILE MODE` in the scratch directory (`node --conditions=ctk-source --test FILE`, TK_CHECKS=1 for "on");
the same tests run alone took about 2.5 times less (step 10's sequential generic numbers), so these are upper bounds:

| file | tests | checks off | checks on |
|---|---|---|---|
| interp | 5 | 13 s | 46 s |
| interp-1 | 24 | 41 s | 135 s |
| interp-2 | 24 | 37 s | 133 s |
| interp-3 | 24 | 28 s | 117 s |
| interp-4 | 22 | 28 s | 103 s |
| generic-tjs | 1 | 5 s | 13 s |
| generic-engines-1 | 1 | 57 s | 199 s |
| generic-engines-2 | 1 | 69 s | 215 s |
| generic-engines-3 | 1 | 61 s | 233 s |
| generic-optimized-1 | 1 | 70 s | 271 s |
| generic-optimized-2 | 1 | 105 s | 318 s |
| generic-optimized-3 | 1 | 88 s | 232 s |
| generic-optimized-4 | 1 | 43 s | 162 s |
| generic-programs-wasm | 1 | 32 s | 144 s |
| generic-programs-native | 1 | 41 s | 151 s |
| generic-int32-off | 2 | 47 s | 145 s |
| generic-coverage-1 | 1 | 27 s | 111 s |
| generic-coverage-2 | 1 | 29 s | 131 s |
| generic-coverage-3 | 1 | 33 s | 142 s |
| whole-other | 2 | 18 s | 66 s |
| whole-1 | 4 | 91 s | 154 s |
| whole-2 | 4 | 114 s | 153 s |
| whole-3 | 4 | 133 s | 249 s |
| whole-4 | 4 | 134 s | 249 s |
| whole-5 | 5 | 157 s | 294 s |
| whole-6 | 5 | 155 s | 293 s |
| whole-7 | 5 | 156 s | 290 s |
| whole-8 | 5 | 155 s | 294 s |
| whole-9 | 5 | 159 s | 294 s |
| whole-10 | 5 | 139 s | 281 s |

The whole files are from a second run after going from eight shares to ten (eight gave 200–350 s with checks on; load
average 11 when the ten started). Every file passed in both modes. Programs per share (from `share(k)`): 1 collections
machine bits counter; 2 numbers mixed logic gcd; 3 longjumps regexps literals objects; 4 order inspect uri forin; 5
iterators boilerplates closures strict coverage; 6 trycatch regexpstrings arrays overflow throw; 7 indexed format text
strings fib; 8 numtext symbols doubles nullish sum; 9 strmethods json coercions maps bailouts; 10 oddballs exceptions
shapes construct nested. generic-optimized's shares are by index, not cost, and uneven (162–318 s contended); a
cost-balanced share as whole's would even them if a job shows them as the tail.

## Step 12: Split by engine (whole, interp) and the stress suite per file

Two requests from the coordinator, at the user's direction: split the whole files by engine as well as by share
(`whole-mid-k`, `whole-wasm-k`, `whole-native-k`; checks on stays Wasm only; no file above about 60–90 s checks off or
about 2 min checks on; the same for interp and generic where cheap), and split stress/js-gc the same way, run through
the per-file runner. Recorded at the coordinator's request: every program carries all 504 runtime functions (nothing
is pruned before mid's optimizer: 504 before, 504 after). Pruning unreachable functions, and optimizing once per
program, are separate fixes the coordinator may ticket; not done in this branch.

- **whole**: whole-1 … whole-10 → whole-mid-1 … 6, whole-wasm-1 … 16, whole-native-1 … 7 (`SHARES` in
  whole-helpers.ts; the same cost-balanced shares, `balanced(names, k, n)`), one test per program and engine.
  whole-other.test.ts unchanged.
- **interp**: interp-1 … 4 → interp-ign-1 … 4 and interp-wasm-1 … 4 (`interpTests(engine, k)`); the old files already
  had one test per program and engine, so the counts do not move.
- **generic**: not split by engine. Its cost is per program (each compiles the program, then runs it on the engines),
  so a per-engine file would compile everything again; the shares from step 10 stay.
- **stress/js-gc**: gc-programs.test.ts → test/stress/gc-helpers.ts, gc-wasm-1 … 14, gc-native-1 … 14 (the whole
  programs, balanced as whole's), gc-mixed-wasm and gc-mixed-native (the ten numbers-only programs). 30 files; the
  runner's `--script test:gc-stress --list-items` lists 30 items. .gate.d/37-suites-js-gc.ts runs it per file:
  `TEST_RUNNER`, `report: 'records'`, `batch: 1`, `upTo: 30`, checks off only; inputs, arch, tiers and the checkpoint
  join as before; expect 112 (46 × 2 + 20). `minutes` stays 14 until measured.
- **A file without tests counts as one passed test.** Running one checks-on mid file through the gate's runner
  (`GATED_ITEMS` = a file naming `checks-on/test/whole-mid-1.test.ts`) gave
  `{"item":"checks-on/test/whole-mid-1.test.ts","key":"checks-on","outcome":"pass","ms":502,"passed":1,...}`: node's
  summary counts an empty file as a pass, and the gate takes it. So a file whose engine does not run (or whose share
  the selectors empty) now registers one skipped test saying why, in whole-helpers.ts and gc-helpers.ts; the 13
  checks-on mid and native files report a skip, not a pass.
- **Counts**, from r3286's per-file records (results.jsonl) for the files replaced: interp-1 … 4 had 94 tests and
  whole-1 … 10 46 per mode (plus whole-other 2, interp 5). Now interp-ign/wasm 94, whole 46 × 3 checks off and 46
  (Wasm) checks on: apps/js expects 524 / 431 (432 + 92, 431). The duplicate records the reporter emits for helper
  files (`checks-off/test/whole-helpers.ts`, passed 7, beside the file's own line) are why summing every line of
  results.jsonl overstates; the gate counts the `.test.ts` items only, and that is where 432 / 431 came from.
- Mistakes: my first try of the runner set `GATED_ITEMS=checks-on/test/whole-mid-1.test.ts` (it names a file of items,
  not an item), so it started every item until `timeout 120` stopped it. `pkill -f "scratchpad/js-011/dispatch.sh"`
  matched its own shell again (exit 144); nothing of mine was left (checked by each node process's cwd).
- First per-engine measurement (before the Wasm shares went from 12 to 16; laptop, three files at a time, load 1.6
  rising to 7.5), every file passed in both modes:

| files | tests per file | checks off | checks on |
|---|---|---|---|
| whole-mid-1 … 6 | 7–8 | 41–47 s | skip |
| whole-native-1 … 7 | 6–7 | 54–73 s | skip |
| whole-wasm-1 … 12 | 3–4 | 25–33 s | 104–162 s |
| interp-ign-1 … 4 | 11–12 | 1–2 s | 1–5 s |
| interp-wasm-1 … 4 | 11–12 | 29–32 s | 70–118 s |

  Wasm checks on went above 2 min (161–162 s for shares 4–6), so Wasm has 16 shares now (about 3 programs a file).
  The coordinator then asked for no measurement until the split is committed: the run timing the 16 Wasm files and
  the 30 stress files was stopped, to be run again after the commit.

### Step 12, measured after the commit (bca41f8)

The same laptop, three files at a time, load average 7.5 at the start and 6.7 at the end (8–9 in between; heavier than
the first run). `time-one.sh FILE MODE` for the whole files, `time-gc.sh FILE` for the stress files (checks off,
`--stack-size=4000 --test-concurrency=1`, peak RSS from `/usr/bin/time -f "maxrss %M"`). Every file passed.

| file | tests | checks off | checks on |
|---|---|---|---|
| whole-wasm-1 | 2 | 32 s | 114 s |
| whole-wasm-2 | 2 | 30 s | 113 s |
| whole-wasm-3 | 3 | 35 s | 138 s |
| whole-wasm-4 | 3 | 31 s | 127 s |
| whole-wasm-5 | 3 | 29 s | 126 s |
| whole-wasm-6 | 3 | 30 s | 124 s |
| whole-wasm-7 | 3 | 30 s | 120 s |
| whole-wasm-8 | 3 | 30 s | 129 s |
| whole-wasm-9 | 3 | 31 s | 125 s |
| whole-wasm-10 | 3 | 30 s | 127 s |
| whole-wasm-11 | 3 | 31 s | 131 s |
| whole-wasm-12 | 3 | 32 s | 135 s |
| whole-wasm-13 | 3 | 32 s | 128 s |
| whole-wasm-14 | 3 | 30 s | 126 s |
| whole-wasm-15 | 3 | 31 s | 127 s |
| whole-wasm-16 | 3 | 32 s | 130 s |

| stress file | tests | checks off | peak RSS |
|---|---|---|---|
| gc-mixed-native | 10 | 44 s | 881 MB |
| gc-mixed-wasm | 10 | 41 s | 1107 MB |
| gc-native-1 | 3 | 48 s | 1222 MB |
| gc-native-2 | 3 | 74 s | 1227 MB |
| gc-native-3 | 3 | 35 s | 1211 MB |
| gc-native-4 | 3 | 34 s | 1194 MB |
| gc-native-5 | 3 | 34 s | 1704 MB |
| gc-native-6 | 3 | 33 s | 1210 MB |
| gc-native-7 | 3 | 30 s | 1713 MB |
| gc-native-8 | 4 | 39 s | 1663 MB |
| gc-native-9 | 4 | 37 s | 1219 MB |
| gc-native-10 | 4 | 45 s | 2093 MB |
| gc-native-11 | 3 | 34 s | 1714 MB |
| gc-native-12 | 3 | 38 s | 1231 MB |
| gc-native-13 | 3 | 36 s | 1301 MB |
| gc-native-14 | 4 | 46 s | 2006 MB |
| gc-wasm-1 | 3 | 37 s | 1048 MB |
| gc-wasm-2 | 3 | 57 s | 1031 MB |
| gc-wasm-3 | 3 | 25 s | 1528 MB |
| gc-wasm-4 | 3 | 26 s | 1421 MB |
| gc-wasm-5 | 3 | 27 s | 1547 MB |
| gc-wasm-6 | 3 | 26 s | 1137 MB |
| gc-wasm-7 | 3 | 27 s | 1310 MB |
| gc-wasm-8 | 4 | 32 s | 1573 MB |
| gc-wasm-9 | 4 | 27 s | 1745 MB |
| gc-wasm-10 | 4 | 35 s | 1535 MB |
| gc-wasm-11 | 3 | 28 s | 1426 MB |
| gc-wasm-12 | 3 | 31 s | 1423 MB |
| gc-wasm-13 | 3 | 28 s | 1426 MB |
| gc-wasm-14 | 4 | 35 s | 1239 MB |

Whole Wasm with checks on: 113–138 s for 3 programs a file at load 8 (the first run's 4-program files took 104–162 s at
load up to 7.5); checks off 29–35 s. Stress: 1089 s in all, the largest file 74 s (gc-native-2, under contention), the
highest peak 2093 MB (gc-native-10) and 2006 MB (gc-native-14), the rest 0.9–1.7 GB: kept at 14 shares.
.gate.d/37-suites-js-gc.ts `minutes: 9` (1089 s at 2 jobs; uu runs up to 30 at once); plans.json regenerated.

uu's per-file times before this split, from r3286's results.jsonl (records' `ms`): whole-1 … 10 took 160–228 s in
either mode, gc.test.ts 193 s with checks on, generic-coverage-1/2/3 165/166/155 s and generic-optimized-2 154 s with
checks on; those were the tail.

## Step 13: The checkpoint r3341, a time limit, resubmitted

`npm run gate -- plan checkpoint --base origin/main` (main still 142696c, merged), then `npm run gate -- checkpoint
--base origin/main --suites <the 35 suites the plan named> --detach` → r3341 on tree ff6c470f (HEAD 9f10710): 864
items. Before bling's apps/js job ended, the ledger said `711 passed, 1 fail, 152 pending`: test/apps/js @x64 passed
all 152 items (about 13 minutes on uu); stress/js-gc @arm64 passed; the one failure was stress/js-gc @x64,
`checks-off/test/stress/gc-native-2.test.ts` (j3347), `✖ numbers.js whole, a collection at every allocation, the heap
verified: native (106900ms)`: `AssertionError … Expected values to be strictly equal`, standard output cut off after
the line starting `-1 2147483647 2147483646`, standard error empty.

The cause: runNative (apps/wasm/src/run/native.ts) runs the program with `spawnSync(…, { timeout: opts.timeout ??
60000 })`, and a signal becomes TRAP_EXIT with nothing on standard error. numbers.js natively under the stress mode
took over 60 s on uu with many stress files at once (the file passed in 74 s and then 46 s on the laptop). Fixes:
runWhole takes `timeout` (passed to runNative) and, when a signal stopped the program, adds `native: stopped by
SIGTERM (the time limit)` to its standard error; the stress tests pass 10 minutes (the suite's own timeout is 25).
Checked by hand: `runWhole(sum, 'native', { timeout: 1 })` → `{"code":134,"stdout":"","stderr":"native: stopped by
SIGTERM (the time limit)\n"}`; gc-native-2.test.ts locally: 3 pass, 46 s, 1225 MB. r3341 was failing, so I resubmitted
(it supersedes r3341).

### The verdict: r3349 PASS

`npm run gate -- checkpoint --base origin/main --suites <the same 35 suites> --detach` → r3349 (superseding r3341) on
tree 51b5ea70970c5470 (HEAD 3760f54): `PASS checkpoint ctk-js-011/library (r3349) … after 21:36: 864 items, 579 run, 0
shared, 285 already proven`. The lines for this ticket:

```
pass  test/apps/js @x64                    uu        checks-on 431 (14 skipped), checks-off 524
pass  test/apps/js @arm64                  bling     checks-on 431 (14 skipped), checks-off 524
pass  ladder/js @x64                       uu        interp 7, mid 7, wasm 7, native 7
pass  ladder/js @arm64                     bling     interp 7, mid 7, wasm 7, native 7
pass  bench-js @x64                        uu        node 13, node-sparkplug 13, node-jitless 13, ours 13, ours-wasm 13, ign 13
pass  bench-js @arm64                      bling     node 13, node-sparkplug 13, node-jitless 13, ours 13, ours-wasm 13, ign 13
pass  stress/js-gc @x64                    uu        checks-off 112
pass  stress/js-gc @arm64                  bling     checks-off 112
```

The 14 skipped with checks on: the 13 mid and native whole files, and the regex engine's mid test. Every other reached
suite passed (toolkit, mid, rv32, backend, apps c, query, tensor, typed, gb, wasm on both architectures, workbench,
tools bench, bench-js, gate, and every type-check).

Job wall times (end.json `ms`): test/apps/js 795 s on uu (j3350), 1296 s on bling (j3351); stress/js-gc 398 s on uu
(j3359), 446 s on bling (j3360), against about 19 minutes and 599 s / 442 s before the split. The slowest files
(results.jsonl): on uu, gc.test.ts checks on 258 s, generic-engines-2 196 s and generic-optimized-2 186 s checks on,
whole-native-4 … 6 175–185 s checks off; stress gc-wasm-2 267 s, gc-native-2 258 s, gc-mixed-wasm 235 s. On bling,
gc.test.ts 109 s, the generic files 88–92 s; stress at most 45 s. uu ran these with many other items at once, so its
per-file times are several times the laptop's alone; the new tail is gc.test.ts (CTK-JS-005's, not split here) and
generic-engines-2 / generic-optimized-2.

## Step 14: main with CTK-JS-014 (#57) merged into PR #58; pruning and symbol keys

The coordinator: the branch is PR #58; the user merged #57 (CTK-JS-014: profiles, guarded code, pruning of unreachable
built-ins in apps/js/src/prune.ts, mid's optimizer once per program in engines.ts) into main as 369a3a1; merge main,
resolve the conflicts, check that pruning keeps the library's built-ins (symbol-keyed lookups the likely gap), and keep
the testing light: tsc, plans.json, counts, the ladder, the six library programs through a whole-wasm and a
whole-native file, profile.test.ts and guards.test.ts; no gate run.

`git merge --no-commit origin/main`: conflicts in engines.ts, image.ts, interp.test.ts, tjs.test.ts (content), and
generic.test.ts, whole.test.ts (modified on main, deleted here). Resolved:

- **engines.ts**: #57's `optimizedOnce`/`irFor` (one optimized copy per program for every engine, native included) and
  this branch's `timeout` and stderr line; native compiles `optimizedOnce(p)` and runs with `{ timeout }`.
- **image.ts**: both fields, `hashes` (symbols' counter) and `builtinFunctions` (#57's pruning).
- **interp.test.ts**: this branch's version (its corpus loop lives in interp-helpers.ts); #57's change to that loop
  (the ign run records a profile and reads it back) moved into interpTests('ign').
- **tjs.test.ts**: integer functions 90 (77 base, +9 profiles.js, +4 this ticket's programs); run, 5 pass.
- **whole.test.ts**: #57 added `profiles` to WHOLE; added to whole-helpers.ts's WHOLE. **generic.test.ts**: #57 changed
  COVERAGE; generic.ts's COVERAGE is now 380/90/125 (320/77/108 base, +19/9/9 profiles.js, +41/4/8 this ticket),
  measured by share with coverage(k, 3): 113/5/11, 95/26/31, 172/59/83. Both old files deleted. #57's comments that
  named whole.test.ts (guarded.ts, prune.test.ts) now name whole-helpers.ts.

**Pruning broke five library programs.** After the merge, compiled whole on Wasm (a scratch script, `lib6.ts`:
compileWhole, runWhole, the verdict and `p.pruned`): json, uri, regexpstrings, boilerplates and literals printed
`ctk-js: abort: a built-in function the build found unreachable was called` / `wasm trap: unreachable` (code 134);
symbols, iterators and collections passed only because a keyed load kept every built-in. The cause, as the
coordinator suspected: prune.ts takes a key from reachable code's constants only when it is an image string
(`image.stringAt`), and the built-ins under a symbol key (`@@iterator`, `@@replace`, `@@split`, `@@match`, …) are reached
through the well-known symbol, an image object the runtime's code names (GetIterator, String.prototype.replace's
dispatch). Fix: `Image.symbolKeyAt(t)` gives `@@<name>` for a well-known symbol's pointer, and prune.ts takes `stringAt(t)
?? symbolKeyAt(t)` as a key. Then the five print node's output (pruned 144–155 built-ins each). prune.test.ts has a test
(regexpstrings: every built-in under @@replace, @@split, @@match stays); with the rule reverted it fails,
`AssertionError [ERR_ASSERTION]: RegExpPrototypeReplace (key @@replace)`; with it, prune.test.ts 4 pass.

What I ran (checks off, laptop):
- `npx tsc -p apps/js`: clean.
- lib6.ts on Wasm over WHOLE's 47 programs: every one prints node's output; on native over the six library programs:
  all six.
- `node --test test/whole-wasm-15.test.ts test/whole-native-1.test.ts` (regexpstrings and profiles; collections and uri
  among them): 9 pass.
- `node --test test/profile.test.ts test/guards.test.ts`: 19 pass.
- `npm run ladder -w apps/js -- --offline`: all 7 rungs, interpreted and compiled on mid, Wasm and native.
- tools/gate `plans:update` (19 cases, 131 families), `node --test test/plans.test.ts`: 2 pass.

Counts: `--test-name-pattern` with no match does not enumerate on node 24 (every file reported 1 test), so the counts
come from records. #57's new files in its job j3330: prune 3, profile 12, guards 5, guarded-right, -bailouts, -wrong
12 each, in both modes (56). With prune.test.ts's new test (1), profiles.js in interp-ign, interp-wasm and
import.test.ts (one each per mode; import.test.ts has 2 per program: 89 on main, 99 here, 87 at the base) and in WHOLE
(3 checks off, 1 on): apps/js expects 588 / 493 (524 + 57 + 2 + 2 + 3, 431 + 57 + 2 + 2 + 1). stress/js-gc: 47
programs × 2 + 20 = 114.

## Step 15: Two review findings on #58 (Codex, P2)

The coordinator relayed two findings on a599729; each fixed in its own commit with a test that fails before, checks off,
on Wasm and native code and the ign interpreter; no gate request.

**1. @@iterator read twice (984cfbe).** Array.from read `items[Symbol.iterator]` to choose its path, then
AppendIterated → GetIterator read it again; AddEntriesFromIterable (the Map and Set constructors) the same. A getter
ran twice and its second answer was called. Spread, for-of and destructuring go through GetIterator alone (one read).
Fix: GetIteratorFromMethod(x, method), which GetIterator now calls; Array.from and AddEntriesFromIterable pass the
method they read; AppendIterated is split into AppendUnchangedArray (the array fast path, no user code) and
AppendFromIterator. Test: iterators.js gains `readOnce(values)`, an object whose @@iterator getter counts its reads and
gives the method on the first only, through Array.from (with and without mapFn), new Map, new Set, spread and for-of;
node 22 prints each result with 1 read. Before the fix, `npm run js -- run corpus/iterators.listing --whole --engine
wasm --check` exited 1 with `uncaught TypeError: #<Object> is not iterable` (native the same); after it, exit 0 on mid,
Wasm and native, the stress mode (`--gc-interval 1 --verify-heap`) on Wasm, and `same output as node` on ign. The new
functions moved tjs's integer functions to 91 (`91 !== 90`) and coverage share 2 to 99/27/32 (384/91/126).

**2. instanceof with Function.prototype's @@hasInstance on a non-callable (ae7a281).** InstanceOf skipped the call when
the handler was the default and called OrdinaryHasInstance, which throws for a non-callable c; the handler answers
false. Fix: the shortcut only when c is callable. Test: symbols.js gains `borrowed[Symbol.hasInstance] =
Function.prototype[Symbol.hasInstance]`, `({}) instanceof borrowed`, `[] instanceof borrowed` (false, false) and
ordinary cases with a function and Array. My first version used `class Shape {}`: the ign interpreter then stopped
with `not translated: main @1432: LdaConstant [54]: the constant is a constant V8 prints only the kind of`, so it is
`function Shape() {}`. Before the fix compiled code printed `uncaught TypeError: Right-hand side of 'instanceof' is not
callable` (exit 1, Wasm and native); after it, exit 0 on mid, Wasm, native and the stress mode, `same output as node`
on ign. Coverage 385/91/127 (share 2: 100/27/33).

Both programs recaptured under node 22.23.5 (`~/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node --conditions=ctk-source
tools/capture-corpus.ts`, which recaptures every listing; the others reverted with `git checkout`, so only
iterators.* and symbols.* change). `npx tsc -p apps/js`: clean.
