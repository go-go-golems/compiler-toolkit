---
Title: Brief
Ticket: CTK-032
Status: active
Topics:
    - backend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The task every implementer gets: WebAssembly exception handling (final form) in the decoder, validator, interpreter and the x86-64 and AArch64 backends; tested through the gate."
LastUpdated: 2026-12-07T22:39:01.004107896-05:00
WhatFor: ""
WhenToUse: ""
---

# Brief: WebAssembly exception handling

You implement the WebAssembly exception-handling proposal, in its final form, in this repository's WebAssembly
compiler. Several implementers work on this brief at the same time, each in their own worktree and ticket. The facts
about the code as it is today are in this ticket's `design-doc/02-landscape-what-exists-for-exception-handling-today.md`;
read it first.

## 1. Scope

**The feature.** The exception-handling proposal as it was finally standardized (part of WebAssembly 3.0):

- the **tag section** (section id 13, between the memory and global sections), tag imports and exports (external kind
  4), and tag types (a function type index whose type has no results);
- **`try_table`** (0x1f) with a block type and a vector of catch clauses: `catch` (tag, label), `catch_ref` (tag,
  label), `catch_all` (label), `catch_all_ref` (label);
- **`throw`** (0x08, a tag index) and **`throw_ref`** (0x0a);
- the reference type **`exnref`** (0x69), nullable, in locals, parameters, results, tables and `ref.null exn`.

**Where.**

- the binary decoder and the validator (`apps/wasm`, with the module types in `packages/mid`);
- the interpreter;
- the x86-64 and AArch64 native backends (`packages/backend/src/x64`, `packages/backend/src/a64`), including an
  exception that crosses frames compiled by them and an uncaught exception that leaves an exported function.

**Out of scope.** The RV32 backend and the RV32 emulator; the legacy exception instructions (`try`, `catch`,
`catch_all`, `rethrow`, `delegate`), except as the optional stretch in "What success means" allows; the round-trip suites (`spec/rt-*`) beyond
not breaking them.

**What success means.**

1. The proposal's own spec tests (the `tag`, `throw`, `throw_ref` and `try_table` scripts of the WebAssembly spec
   repository's `test/core/`, or their equivalent), **pinned** (a fixed revision and its sha256), pass on the
   interpreter and on the native engine on x86-64 and AArch64. They are not in the spec data the repository pins
   today; obtaining and pinning them is part of the work (§3).
2. Every existing check the gate runs for your change still passes at its current counts.
3. *Optional stretch, only after 1 and 2:* the legacy instructions (`try`, `catch`, `catch_all`, `rethrow`,
   `delegate`), and with them clang's EH-using reference builds of the real-world programs (Lua's `lua`, xz's
   tuktest programs, MicroPython; design-doc/02 §6). Why only a stretch, and why it needs the legacy form: the
   repository's reference compiler, clang 18, emits **only the legacy form** for setjmp/longjmp (`try`/`catch` and a
   tag section) and has no switch for the final form (design-doc/02 §6), so the final form alone cannot run those
   builds. Say in your diary whether you attempt it and why.

## 2. What is open

Everything inside: how exceptions are represented in the mid-level IR (or whether they are), how the interpreter
unwinds, how native code unwinds across frames (tables, a side stack, return flags, `setjmp`-style buffers, or
something else), the runtime support, and the tests you add. Design what you need, record the decisions and the
alternatives in your ticket, and implement them. The repository's `AGENTS.md` applies (tests in both modes, correct
output rather than identical output, the toolkit's rules if you change `packages/toolkit`).

## 3. Testing: use the gate

All testing beyond a quick unit test goes through the gate, `npm run gate -- …` (`tools/gate`). Its references are
`npm run gate -- --help` and `tools/gate/README.md` with `tools/gate/docs/` (the user guide, the CLI reference, the
configuration API, the scheduler).

- **While iterating:** `npm run gate -- test --base <the commit your branch started from>`.
- **At milestones** (for instance: the decoder and validator done, the interpreter passing the spec tests, each
  backend passing them, and your final state): `npm run gate -- checkpoint --base <that commit>`.
- **Never** `pr` or `integrate` (the coordinator's), never `server` (the server is shared), never `cancel` a request
  that is not yours.
- **Not `--here`.** Send your requests to the server. If the server cannot be reached, you may use `--here` and say so
  in the friction log, with the error you got.
- **Quick unit tests by hand are fine** (`node --test` on one test file while you edit it). A workspace's whole test
  suite, the spec suites and the real-world builds go through the gate.
- **Your own suites, expectations and data:** a suite you add, an expectation you change, a fetch and data pin for
  the spec tests you download go into numbered scripts in your ticket's `gate/` directory (for example
  `ttmp/…/CTK-032-<LETTER>--…/gate/45-eh-spec.ts`), linked into your worktree with
  `npm run gate -- link ttmp/…/CTK-032-<LETTER>--…/gate`. Do not edit the committed files in `.gate.d/`. A suite
  declares what it reads; downloaded data is pinned by sha256.
- The gate's server and its machines (uu, x86-64; bling, AArch64) are **shared** with the other implementers and with
  other users. Your requests may wait. `npm run gate -- explain <your request id>` says why one waits.

## 4. The friction log

Keep `various/gate-friction.md` in your own ticket. Add an entry **when a problem happens**, not at the end, for any
problem with the gate, its output or its documentation: a command that did not do what you expected, an error you
could not understand, a wait you could not explain, a question the docs did not answer, a workaround you needed.
One entry per problem:

```markdown
## <time> <one-line title>
- **Command:** the exact command (and the request id, if any)
- **What happened:** the relevant output, quoted
- **What I expected:**
- **Cost:** the time it took or the requests it wasted, and what you did instead
- **Severity:** blocked | slowed | annoyed
```

## 5. Diary and commits

Keep a diary in your ticket's `log/` (`docmgr doc add --ticket CTK-032-<LETTER> --doc-type log --title "Diary"`), as you
work: what you did, what failed with the exact command and error, what you decided and why, your commits and your gate
requests. Never invent output. Commit often on your branch, with messages that say what and why. **Never push.**

## 6. Your ticket

Create it first: `docmgr ticket create-ticket --ticket CTK-032-<LETTER> --title "…"`, with the letter your launch
prompt gives you. Your design, diary, friction log, gate scripts, probes and notes go there.

## 7. Isolation

Work only from the files in your worktree; do not read other git branches, other worktrees, or other agents' tickets;
do not inspect other requesters' gate requests.
