---
Title: 'Diary: design'
Ticket: CTK-JS-003
Status: active
Topics:
    - compiler
    - javascript
    - typescript
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/08/CTK-JS-007--apps-js-react-rendertostring-compiled-and-the-first-inline-caches/scripts/01-library-census.cjs
      Note: The library census of the probes, evidence for the designs
ExternalSources: []
Summary: 'The design of CTK-JS-003 (strings, functions as values, host output, exceptions), as written by the design agent: what was read, decided and left open.'
LastUpdated: 2026-12-08T20:44:14.54815841-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: design

The design agent's diary for CTK-JS-003. The design document is design-doc/01. Steps are chronological.

## Step 1: The request, the reading, and the evidence the designs rest on

The coordinator sent one agent to write the design documents of CTK-JS-003 to CTK-JS-007, while two other agents build
CTK-JS-001 and CTK-JS-002. This step records the request, what was read before any design was written, and the evidence
gathered by running things (the probes' library census, V8's bytecode for `finally`, node's console formatting). The
same reading serves all five designs; the other four diaries point here.

### Prompt Context

**User prompt (verbatim), 2026-12-08, as the coordinator's brief quotes it:** "can we compile ign tough?", "exactly,
lower ign into mid and then generate native code / wasm", "how would you break this into tickets?", then "ok, create
the tickets and their design docs, and then send off agents to build them (and have them keep diaries and all)." And:
"we don't care about timing for any of this work, only once significantly bigger packages start working".

**The coordinator's brief, summarized (not verbatim):** write one design document per ticket CTK-JS-003 to CTK-JS-007 in the
worktree `compiler-toolkit-wt/js-plan`, branch `ctk-js/plan`; designs only, no code; ground each in the repository's
code; agree with the shared architecture (CTK-JS-002 design-doc/01) and put any different decision under "Changes
proposed to the architecture" with reasons, without editing design-doc/01 or CTK-JS-001's and CTK-JS-002's documents; each
design has purpose, problem and evidence, principles, interfaces (layouts with byte offsets, rtq builtins, tjs ops,
mid features, host imports), alternatives, invariants and tests, phases, done-when (concrete programs and packages),
open questions, and what it hands on; textbook style; no timing before CTK-JS-007; gates are apps/js's tests in both
modes and the corpus and package ladder against node on mid's interpreter, Wasm and native code; survey React 19.2.7's
renderToString and ms, cookie, semver, picomatch, acorn for the language features and library functions they use;
one diary per ticket; commit each ticket's design and diary, push, no PRs; report main decisions, open questions and
proposed changes per ticket.

**Assistant interpretation:** five design documents that a building agent can implement from, each consistent with
the architecture and with each other, plus the evidence they rest on.

**Inferred user intent:** the next agents start building CTK-JS-003 onward without redoing the design work, and the
order of tickets holds.

### What I did

- Read AGENTS.md, apps/js/README.md, the architecture (CTK-JS-002 design-doc/01), the five tickets' index files, the
  handoff documents (01: §1.3 the steps, §11; 02 tjs: §4, §6, §8, §11; 03 rtq: §4, §7, §10, §11), CTK-038's
  design-doc/01 (packages follow-ups) and the vault report "ctk-js After Milestone 1" §4–6.
- Read the code: `apps/js/src/rtq/heap.ts` (tagging, LAYOUT, fixed objects), `lib.ts` (RuntimeModule, Rt, globals
  top/limit, one 64 KiB page), `externs.ts`, `check.ts` (which constructs are refused until phases 3 and 4),
  `runtime/base.rtq`, `number.rtq`; `src/ir.ts` (every ign op), `src/runtime.ts` (HostRuntime: contexts, closures,
  runMain), `src/translate.ts` (head), `src/lower.ts`, `src/tier.ts`, `src/native.ts`, `src/driver.cjs` (the program
  is compiled as a function body, so top-level declarations are locals, not globals).
- Read `packages/mid/src/ir.ts` (the `exn.*` ops, `call`/`call_indirect` with `eh`, `memory.grow/copy/fill`),
  `packages/mid/src/opt/gcroots.ts` (all of it), `apps/wasm/src/translate.ts` lines 190–385 (how Wasm EH lowers to
  mid: pending exception, `checkCall`, dispatch blocks), CTK-032's diary §2 (the design as built, finding 1: the poll
  is a C call natively), `packages/backend/src/x64/select.ts` (exn ops are runtime calls), and grepped
  `packages/backend/src/wasm/` for `exn` (only the `exnref` value type in encode.ts).
- Read `apps/c/test/gcroots.test.ts`, `apps/c/src/run/native.ts` and the list of `apps/c/src/run/` (WASI hosts for
  the interpreter, Wasm, native and RV32), `apps/c/package.json` exports (`./wasi-host` is exported).
- Read every corpus program (26) and classified what each needs (design-doc/01 §3.1).
- Read CTK-JS-001's probes (`git worktree js-039`, read-only): drivers and results.
- Wrote and ran two survey scripts, kept in CTK-JS-007's `scripts/` (they serve CTK-JS-006 and CTK-JS-007 most):
  `01-library-census.cjs` (wraps every function of the built-in objects, counts calls from non-`node:` callers,
  records regular expressions at exec time) and `02-executed-syntax.cjs` (V8 block coverage, then construct counts over
  the text of the blocks that ran). Results in CTK-JS-007's `sources/census/`.
- Ran node 22.23.5 (`~/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node`) on a try/catch/finally function with
  `--print-bytecode`, and on console.log cases (design-doc/01 §3.3).

### Why

- The designs must be grounded in code, and several decisions turned on facts only the code shows: the Wasm backend's
  missing `exn.*` emission decided the exception design; driver.cjs's function wrapping decided that globals are only
  real globals; the census decided the regular-expression feature set (CTK-JS-006).

### What worked

- The census, after two fixes (below), on all seven probes under node 24.18.0: e.g. React calls `Symbol.for` 45
  times, `Map.prototype.set` 82, `Set.prototype.add` 72, `String.prototype.charCodeAt` 39, `RegExp.prototype.exec` 11
  with two patterns; semver constructs 76 regular expressions at run time; acorn runs `RegExp.prototype.exec` 2569
  times.
- V8's bytecode for `finally` (node 22.23.5): handler table `(3, 42) -> 42 (prediction=0, data=2)` and `(6, 21) -> 21
  (prediction=1, data=3)`; the finally block ends `SwitchOnSmiNoFeedback [5], [2], [0] { 0: @76, 1: @79 }`, token 0
  to `ReThrow`, 1 to `Return`.
- node 22.23.5's console: `console.log("%s is %d years", "Bob", 42.5, "extra")` prints `Bob is 42.5 years extra`;
  `String(e)` for `null.x` is `TypeError: Cannot read properties of null (reading 'x')`; calling a variable `f`
  holding 5 gives `TypeError: f is not a function` (V8 uses the source text).

### What didn't work

- First census run: `RangeError: Maximum call stack size exceeded` at the wrapper (`[key](...args) {`), on every
  probe. Cause: the wrappers called `Reflect.apply`, which the census had itself wrapped, and the counting used
  `Map.prototype.set`, also wrapped. Fixed by capturing `Reflect.apply`/`construct` before wrapping and a re-entrancy
  flag around the census's own bookkeeping.
- Second run: `ReferenceError: require is not defined in ES module scope` for every driver: the probes are `.js` files
  under a `"type": "module"` package. Fixed by copying them to the scratchpad as `.cjs`.
- The first counts included node's loader and console internals (e.g. `Function.prototype.call` 21 for React). Fixed
  by counting only calls whose caller's file does not start with `node:` (from structured stack traces); React's
  `.call` count fell to 17. Some console-internal symbols (`console.[kWriteToConsole]`) and `console.createTask` remain
  in the counts; they are node's, and the designs ignore them.

### What I learned

- mid's Wasm backend does not emit exception ops; mid's EH works on the interpreter and natively only.
- mid's frames (`frame.enter`, `stack.slot`) live in linear memory on every target, so the shadow-stack root mechanism
  is target-independent (CTK-JS-005).
- V8 lowers `finally` before ign sees it: compiled code needs handlers and rethrow only.
- React's legacy `renderToString` concatenates every chunk onto one string (`result += chunk`, react-dom-server-legacy
  line 6661, run 30 times by the probe): ropes matter for it.

### What was tricky to build

- Deciding what CTK-JS-003 can compile whole without arrays: every program prints through `console.log`, which needs
  property lookup on built-in objects. The resolution, dictionary-mode objects in CTK-JS-003, is a proposed architecture
  change (design-doc/01 §12.1).

### What warrants a second pair of eyes

- design-doc/01 §5.7: the exception design departs from the architecture's "uses mid's exception ops"; the reasons are
  facts about the backends that a reviewer can check in `packages/backend/src/wasm/emit.ts`.
- §2: the assumptions about CTK-JS-002's call signature; when CTK-JS-002's design exists, check that its signature returns a
  tagged value through which the sentinel can travel.

### What should be done in the future

- When CTK-JS-001's handler-table representation in ign is known, choose between the two forms of §5.7.3.

### Code review instructions

- Read design-doc/01 §5.1, §5.2, §5.5–5.7, §12. Re-run the evidence: `node <CTK-JS-007>/scripts/01-library-census.cjs
  <probe>.cjs out.json` (probes copied as `.cjs`), and `~/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node
  --print-bytecode --print-bytecode-filter=f fin.js` on the function of §3.3.

### Technical details

- Probe copies and coverage output were in the scratchpad (`/tmp/claude-1000/s/183685462892/scratchpad/probes`), not
  kept; the census JSON and the syntax tables are kept in CTK-JS-007's `sources/census/`.

## Step 2: The design of CTK-JS-003

The design document was written in one pass after the reading of Step 1. Its main decisions, each with its reason in
the document: cons strings flattened on read, canonical encoding, Jenkins hashing and a strong string table; Ryu for
number-to-string and Clinger, Eisel-Lemire and Go's decimal shift for string-to-number, with tables generated at build
time; dictionary-mode objects for the built-ins, the global object and `{}`; SFIs, JSFunctions and contexts with V8's
slot numbering; calls through table 0; exceptions as the `exception` sentinel and a `pending_exception` global, not
mid's `exn.*`; WASI `fd_write` and `proc_exit` as the host interface, through apps/c's four WASI hosts; whole programs
as one module with the rtq runtime merged and a `_start`.

### Prompt Context

**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** the CTK-JS-003 design document.
**Inferred user intent:** an implementable design for the first whole-program ticket.

### What I did

- Wrote design-doc/01 (sections 1–12). Checked two claims while writing: React's destination string
  (`result += chunk` at react-dom-server-legacy line 6661, block count 30 in the probe's coverage; line 3430's
  `toString(32)` has count 0, so radix formatting is not needed by the probe) and apps/c's exports (`./wasi-host` is
  exported; `run/interp.ts` and `run/native.ts` are not, hence open question 10).

### Why

- Each decision's reason is in the document's section 6 (alternatives) and section 12 (changes to the architecture).

### What worked

- The corpus classification gives a concrete done-when: twelve existing programs plus four new ones.

### What didn't work

- No failures in this step.

### What I learned

- The corpus programs named "strings" and "closures" need arrays; the done-when cannot literally include them.

### What was tricky to build

- The boundary with CTK-JS-004: dictionary mode here, fast mode there, with `name`/`length` of functions a hard-wired
  case that CTK-JS-004 must remove. Written into §5.5 and §11 so that the removal is not forgotten.

### What warrants a second pair of eyes

- §5.2.1's canonical-encoding invariant differs from V8; every builtin producing two-byte data must narrow.
- §12.3, the int32 policy's bailout in whole programs, depends on CTK-JS-002's choices.

### What should be done in the future

- Record rtq's `throws` effect, `try … catch` and `@abstract` in the rtq document when built.

### Code review instructions

- design-doc/01, then the open questions (§10) and the proposed changes (§12).

### Technical details

- Open questions: strong string table; Ryu tie rule; function source text; localeCompare; two-byte constants;
  zero-cost exceptions later; throwing toString of an uncaught value; `x is not a function` text; stack overflow as
  RangeError; where the WASI hosts live; printing errors.
