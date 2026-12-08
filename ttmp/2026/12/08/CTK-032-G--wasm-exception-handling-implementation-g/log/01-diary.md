---
Title: Diary
Ticket: CTK-032-G
Status: active
Topics: []
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-08T10:03:52.612973673-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

<!-- Log entries in reverse chronological order (newest first) -->

## 2026-12-08 - Entry Title

<!-- Log entry content -->

## 2026-12-08 - Entry Title

<!-- Previous log entry -->

## 1. Start

> You are agent G of a group working on the same feature in separate worktrees. Your ticket is CTK-032-G; create it first with:
>
>     docmgr ticket create-ticket --ticket CTK-032-G --title "Wasm exception handling, implementation G"
>
> Your brief is the CTK-032 ticket's design-doc/01-brief.md in this worktree (ttmp/2026/12/07/CTK-032--*/design-doc/01-brief.md); its design-doc/02 lists facts about the code as it is. Read both, then do the work the brief describes in this session: design what you need, implement it, test it as the brief says, and keep your diary and friction log as you go. Your branch started from d02bca240a9a; use that commit as the gate's base (--base d02bca240a9a). Your time is limited to about 1 hour; commit working states as you reach them, so that what you have is on your branch when the time ends. When you finish, end with a short summary: what works, what does not, your last commit, and the gate requests you made.

Created the ticket and diary and read the brief and landscape. The documented guide paths moved.
The spec tag API probe returned HTTP 404 (exact command in the friction log). Resolve main to a commit instead.

## 2. Front end and exception edges

Added feature-gated decoder and validation rules and the first interpreter lowering. The type check `npm run check -w @go-go-golems/ctk-wasm` failed with TS2339 in both descriptor emitters because their final import arm assumed a global, and in the native export kind map because it lacked a tag. The native descriptor will carry tag types. RV32 remains outside the brief.

The first spec data probe found the four scripts under test/core/exceptions. The main revision also mixes recursive function types, subtyping and tail calls into the EH scripts. Investigate an upstream test revision that isolates the proposal.

The design write initially failed because docmgr had not created design-doc (exact shell diagnostic in the friction log). Created the folder.

## 3. SSA and native runtime milestone

Added the tag descriptor and runtime for both native targets. Native propagation uses a thread-local pending object across modules, and EH checks occur only after potentially throwing calls. Tags retain instance identity. Native catch branches release exceptions that never became references. Catch-by-reference currently gives them the runtime's process lifetime, matching its existing instance/object lifetime.

`npm run check -w @go-go-golems/ctk-wasm` passed after updating the descriptor consumers. `node --conditions=ctk-source --test apps/wasm/test/eh.test.ts` passed its one test, exercising interpreter propagation, rethrows, distinguished traps, and verified selection on both architectures. Native execution is for the gate.
Git staging and commit failed on the worktree index lock (read-only file system, exact commands and error in friction log). Retrying with the sandbox approval path.
