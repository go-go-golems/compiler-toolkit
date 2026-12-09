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
