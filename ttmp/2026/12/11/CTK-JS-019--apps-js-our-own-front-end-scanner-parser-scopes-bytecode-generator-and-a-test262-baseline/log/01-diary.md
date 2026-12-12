---
Title: Diary
Ticket: CTK-JS-019
Status: active
Topics:
    - compiler
    - javascript
    - front-end
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-11T19:27:38.887066515-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

<!-- Log entries in reverse chronological order (newest first) -->

## 2026-12-11 - Entry Title

<!-- Log entry content -->

## 2026-12-11 - Entry Title

<!-- Previous log entry -->

## 2026-12-11 — the request

The user, 2026-12-11, asked what comes next "in the big scheme of things to getting to run full javascript through our
compiler … (so, not just optimizing, but real JS input)", and after the coordinator's answer (apps/js has no front end of
its own; step 12 of CTK-038's roadmap), said, verbatim:

> then create CTK-jS_019 and implement, and make sure to tell the workers not to overtest and instead move swiftly with
> targeted tests (using the gate runner scripting capabilities to the best of your abilities, and assessing midcourse
> how well the testing is going or if it's slowing us down).

The coordinator's brief: the front end (source → scopes → ign's bytecode, every function, constants exact), checked by
node's output on ign and a compiled engine (bytecode equality a diagnostic only), a test262 baseline (pinned fetch,
items per test file, ign and native, counts per directory, reported not gated except it must not fall), the CLI from
source without node; design first; phases committed and pushed; targeted tests on the laptop, a ticket gate script, one
narrowed checkpoint (x86-64) at the end; PR, vault report.

Worktree `compiler-toolkit-wt/js-019`, branch `ctk-js-019/front-end` from origin/main c028429.

## Step 1 — reading, the ticket, the design

Read AGENTS.md, apps/js/README.md, the CTK-038 handoff (step 12; the guide's §"inexact constants" and the note that
step 12 can move earlier), CTK-JS-001's design (§4.1 acorn, §5 exceptions in ign, §6 the mapped-arguments rule), the
gate user guide ch. 8 and config-api §1.1, §3, §8.5. Read the code the front end must feed: `program.ts` (the `Program`
and `BytecodeFunction` structures), `decode.ts`, `verify.ts`, `translate.ts` (which bytecodes ign supports: no
generators, classes, super, new.target, GetTemplateObject, CreateMappedArguments), `runtime.ts` (closures, contexts),
`whole.ts` (context sizes: `2 + slots`), `speculate.ts` (`knownCallee` needs immutable context loads).

Captured V8's own bytecode for reference shapes (for-of with iterator close, for-in, destructuring, spread, `arguments`)
with `npm run -s js -- bytecode /tmp/…/forof.js <fn>`: e.g. `args` is `CreateMappedArguments` — a bytecode ign does
not translate, so sloppy `arguments` never ran through the listing path.

`npm install` in the worktree (esbuild's postinstall is held by allow-scripts; esbuild is used by the ladder's bundling
and worked in earlier tickets as is).

`docmgr ticket create --ticket CTK-JS-019 …`, a design doc and this diary. Design doc 01 written: acorn as parser (D1),
V8 12.4 bytecode as output (D2), scopes and generator of our own after V8's (D4, D5), per-function refusals for what
ign cannot run (D6), CLI default to our front end with `--v8` (D9), test262 plan (§5), phases (§6).
