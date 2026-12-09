---
Title: 'Diary: design'
Ticket: CTK-JS-007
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
Summary: "The design of CTK-JS-007 (React renderToString compiled, the first inline caches, timing), as written by the design agent: the React survey, what was decided and left open."
LastUpdated: 2026-12-08T20:44:15.433403265-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: design

The design agent's diary for CTK-JS-007. The design document is design-doc/01. This ticket also holds the evidence all
five designs rest on (`scripts/01–03`, `sources/census/`).

## Step 1: The request, and the survey of what React's render uses

The same agent designed CTK-JS-003 to CTK-JS-007. The shared reading and the first two survey scripts (with the failures of
their first runs) are in CTK-JS-003's diary, Step 1. This step records the React-specific survey and a third script.

### Prompt Context

**User prompt (verbatim), 2026-12-08, as the coordinator's brief quotes it:** "can we compile ign tough?", "exactly,
lower ign into mid and then generate native code / wasm", "how would you break this into tickets?", then "ok, create
the tickets and their design docs, and then send off agents to build them (and have them keep diaries and all)." And:
"we don't care about timing for any of this work, only once significantly bigger packages start working".

**The brief, for this ticket (summary):** what React renderToString still needs after CTK-JS-003 to CTK-JS-006 (from the
survey: Map, Set, Symbol.for, Object.assign, regexes, string methods, try/finally, classes, generators or not), and the
first inline caches (feedback, monomorphic property loads), with timing returning at this point against the ign
interpreter and node. React 19.2.7's production builds at the learn-grids site's node_modules, read-only.

**Assistant interpretation:** a residual analysis of React's needs against the four earlier designs, an inline-cache
design that fits ahead-of-time compiled code, and the timing protocol.

**Inferred user intent:** React compiled natively, then the first measured speed work.

### What I did

- Ran the library census and the syntax survey on the React probe (CTK-JS-003 diary, Step 1) and mapped every call to a
  ticket (design-doc/01 §3.1).
- Checked with V8's block coverage which React lines ran: `result += chunk` (line 6661) ran 30 times;
  `overflow.toString(32)` (line 3430) and two `finally` blocks (lines 3616, 4397) did not run.
- Captured the React bundle with node 22.23.5 through apps/js's CLI (`src/cli.ts bytecode`, with node 22.23.5 first on
  `PATH`), counted bytecodes, and compared with `TRANSLATED` (`src/translate.ts`); then made it a script,
  `scripts/03-bytecodes-used.sh`, and ran it on all seven probes (`sources/census/bytecodes-used.txt`). React: 74
  functions, 121 distinct bytecodes, untranslated `CreateCatchContext` 17, `SetPendingMessage` 35,
  `CreateArrayLiteral` 9, `ReThrow` 9. acorn also lacks `DefineKeyedOwnProperty` (15, in its module function) — added
  to CTK-JS-006's design as a CTK-JS-001 dependency.
- A first attempt counted bytecodes over node's raw `--print-bytecode` output of `driver.cjs`: 137 functions, with
  `CallRuntime [DefineClass]` and `InvokeIntrinsic [_CopyDataProperties]` — node's own internals mixed in. The CLI's
  `bytecode` command, which keeps only the program's functions, gave 74 and no runtime calls.
- Checked that the census's node 24.18.0 gives the same probe outputs as CTK-JS-001's recorded node output: all seven
  identical.
- Read `tools/bench/README.md` and `tools/bench/uu.sh` for the timing protocol (workloads × builds × engines, medians
  of rounds, uu's reserved CPU through gated's `timing` request).
- Wrote `sources/census/README.md` describing the three scripts, their outputs and the census's artifacts.

### Why

- The residual analysis shows React needs nothing beyond the earlier tickets' libraries and CTK-JS-001's bytecodes, so the
  ticket's React work is integration (scale, initialization, stress) and its new design work is the caches.
- Data-driven caches because there is no run-time code generation; named loads and global loads because they are the
  most frequent and the slowest generic operations in React's run functions (`GetNamedProperty` 1348, `LdaGlobal` 159
  static occurrences).

### What worked

- `scripts/03-bytecodes-used.sh` on all seven probes in one loop; outputs recorded verbatim in
  `sources/census/bytecodes-used.txt`.

### What didn't work

- Counting bytecodes over the raw listing mixed node's internal functions in (137 functions, `DefineClass` runtime
  calls); recovered by using apps/js's own importer, which isolates the program's functions.

### What I learned

- Only 74 of React's functions run for the probe; the 346 KB bundle is mostly functions that become stubs.
- V8's `finally` lowering appears in React too: 35 `SetPendingMessage`, 9 `ReThrow`.

### What was tricky to build

- The prototype-chain cache invalidation: a global epoch instead of V8's validity cells, accepted because React's
  prototypes change during initialization only; recorded as a refinement to measure (design-doc/01 §5.3, §6).

### What warrants a second pair of eyes

- §5.3: the stub cache hashes map addresses and is cleared after every collection; check that CTK-JS-005's design gives an
  after-collection hook (it is this ticket's addition).
- §5.2: feedback vectors per SFI rather than per closure site.

### What should be done in the future

- A bigger React driver (hooks, context, `useId`) in the ladder once the probe passes (open question 4).

### Code review instructions

- design-doc/01 §3 (evidence), §5.3–5.4 (caches), §5.8 (timing). Re-run:
  `ttmp/…/CTK-JS-007…/scripts/03-bytecodes-used.sh <probe>.cjs <dir>` from the worktree root.

### Technical details

- Load-slot states: uninitialized (`the_hole`), monomorphic (map, Smi or LoadHandler), polymorphic (FixedArray of up
  to 4 pairs), megamorphic (`megamorphic_symbol`). Smi handler kinds: 0 in-object field, 1 out-of-object field, 2
  native accessor, 3 not found, 4 slow.

## Review of PR #41 (the coordinator, 2026-12-08)

Codex's review of the designs' pull request raised three findings; all three were right.

- **The census's caller filter** (`scripts/01-library-census.cjs`): `captureStackTrace(holder, callerFile)` leaves
  `callerFile` out, so the frames are `fromProgram`, `bump`/`noteRe`, the wrapper (or the constructor proxy's trap),
  then the caller; `sites[2]` was the wrapper, in this script, so the `node:` exclusion never excluded anything. Fixed
  to `sites[3]` (stack limit 5). Regenerated the seven `.json` files under node 24.18.0 from CTK-JS-001's probes (copied
  to `.cjs`; the learn-grids packages are still installed): the regular expressions are identical; the calls that went
  away are node's own (console's `[kWriteToConsole]`, `[kFormatForStdout]`, `[kGetInspectOptions]`, and
  `Function.prototype.call`/`bind` and `String.prototype.toString` from the loader and console: React `call` 17 → 14,
  `bind` 2 → 1, `toString` 7 → 0; acorn `call` 40 → 37, `bind` 1 → 0). design-doc/01's React table and
  `sources/census/README.md` updated; no ticket's scope changes.
- **Gate commands** in the done-when sections of CTK-JS-003 to CTK-JS-007: `npm run gate -- affected` and `full` are not
  gate events (main's AGENTS.md: agents `test --base …` and `checkpoint --base …`, the coordinator `pr`). Replaced.
- **Array growth** in CTK-JS-004 §5.3: growing from the old capacity (`capacity + capacity/2 + 16`) leaves `a[100] = 1`
  on `[]` with capacity 16; V8 applies `NewElementsCapacity` to `index + 1` (167 there). Corrected.
