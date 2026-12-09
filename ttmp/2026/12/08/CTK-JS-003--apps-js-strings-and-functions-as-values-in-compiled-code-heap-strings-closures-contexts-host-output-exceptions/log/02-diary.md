---
Title: Diary
Ticket: CTK-JS-003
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
Summary: ""
LastUpdated: 2026-12-08T21:33:37.675275833-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

The building agent's diary for CTK-JS-003 (design-doc/01 is the contract; log/01-diary-design.md is how it was designed).
Steps are chronological.

## Step 1: The brief, the reading, and the plan of the build

I read the brief, AGENTS.md, apps/js/README.md, this ticket's design-doc/01 in full, CTK-JS-002's design-doc/02 (the
calling convention, §4.4 to §4.9) and its diary, CTK-JS-005's root stack (§5.3), the rtq handoff document's phases, and
the code the design builds on: `src/rtq/{heap,lib,check,lower,types,ast,externs}.ts`, `runtime/*.rtq`, `src/{lower,
tjs,speculate,runtime,tier,ir}.ts`, apps/c's WASI runners (`src/run/{interp,native,wasi-host}.ts`) and mid's
`call_indirect`, imports and `removeDeadFunctions`. No code was written in this step.

### Prompt Context
**User prompt (verbatim, 2026-12-08, as the coordinator's brief quotes it):** "can we compile ign tough?", "exactly,
lower ign into mid and then generate native code / wasm", then for the tickets: "ok, create the tickets and their design
docs, and then send off agents to build them (and have them keep diaries and all)." And: "we don't care about timing for
any of this work, only once significantly bigger packages start working".

**The coordinator's brief (summary, not verbatim):** build CTK-JS-003 alone in worktree js-041, branch
`ctk-js-003/strings-functions` (CTK-JS-002's b83eb66 with the CTK-JS-003..045 designs merged at acf9d63; gate base acf9d63);
follow design-doc/01 as the contract (changes written into it first, shared ones also into CTK-JS-002 design-doc/01);
renumber the globals through `GLOBAL` once (`pending_exception` 2, `gc_interval` 3, CTK-JS-005's 4 and 5, `abort` moved);
do strings, number to string, functions as values, contexts, the uniform call (argv on the root stack), WASI output and
whole programs first; build the compiled side of exceptions against a small separated interface for ign's handler
regions and test it with `throw` without try; do not implement handler tables in the translator (CTK-JS-001's area:
capture, listing, program, decode, translate, runtime.ts, ir.ts); avoid depending on non-integral constants; keep
apps/c changes minimal and tested. Done when the 12 corpus programs plus 4 new ones print node's output on mid's
interpreter, Wasm, native x86-64 and AArch64 through the gate. Gates: own tests, `npm run gate -- test --base acf9d63`,
once at the end `checkpoint`; native engines only; no timing at all; diary; commit, push, no PR; report coverage before
and after, gate ids, commits, what remains for try/catch, open questions, the interfaces CTK-JS-004 builds on.

**Assistant interpretation:** the whole of design-doc/01 phases A to G, with exceptions' compiled side built against
CTK-JS-001's (known, not merged) ign form, and try/catch connected when CTK-JS-001 lands.
**Inferred user intent:** compiled programs with no JavaScript engine in the process, as the next step toward compiling
real packages.

### What I did
- Read the documents and code listed above.
- Looked (read-only) at CTK-JS-001's branch `origin/ctk-js-001/packages` to learn the ign form of handlers it chose, so that
  the compiled side matches it: an op inside a try carries the attribute `eh` and is followed by the terminator
  `catch_branch` with edges `[handler, continuation]`; `caught` takes the pending exception at the handler; `raise v`
  is a throw inside a try; `swap_message` is SetPendingMessage. This is the design's preferred form (§5.7.3, "ign itself
  ends the block after such an op with a terminator that has two successors"), so no side-table conversion is needed.
- Baseline `npm test` in apps/js started (result recorded in Step 2).

### What I learned
- rtq phase 3 (classes with maps, field stores, indexed fields, `new`, casts) is not built: CTK-JS-002 brought forward
  only map tests for fixed maps and `Abort`. Phase A of design-doc/01 therefore includes rtq phase 3.
- The existing native engine of apps/js (apps/wasm's spec host) links imports only against spectest; whole programs
  with WASI imports run on apps/c's `ctkc-wasi` host instead (`buildWasiHost`, `compileNative`, `runNative`), which
  apps/c does not export yet (only `./wasi-host` is).
- mid's `removeDeadFunctions` keeps every function named by an element segment, so the function table keeps its
  entries alive and table indices (the SFI's `code`) are stable.
- `logic.js` uses `**` (`powers`), which CTK-JS-002 refused because V8's pow (fdlibm's) is not ported; it is in this
  ticket's done-when, so fdlibm's `pow` must be ported here (moved forward from CTK-JS-006).

### What should be done in the future
- The build plan (Step 2 onward): rtq phase 3 and the heap; the image; functions, contexts and the uniform call; WASI
  output and whole programs (first gate: the number programs); strings; number and string conversions; dictionary
  objects and the library; exceptions; the new corpus programs.
