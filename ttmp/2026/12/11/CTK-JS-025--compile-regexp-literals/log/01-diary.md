---
Title: Diary
Ticket: CTK-JS-025
Status: active
Topics:
    - js
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-11T22:40:11.299427904-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1. Locate the work

The two packages exercise different kinds of patterns. I measured their calls before selecting a grammar.

### Prompt context

~~~~
Your ticket is CTK-JS-025. Your git worktree is /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/js-025-regexp (branch ctk-js-025/regexp). Run every command there and change files only there.

## The task: compile regular expressions (design, then a first slice)
picomatch-many runs at 21.2× node's time and semver-many at 12.8× (profiled native, uu; `ttmp/2026/12/11/CTK-JS-018--*/sources/integration/timing/js018i-after-p.csv`). Both are dominated by regular expressions. V8 compiles each regexp to machine code (irregexp: a regexp → an automaton-like IR → native code, with a bytecode interpreter fallback); find what apps/js does today (search `apps/js/src` and `apps/js/runtime` for RegExp, exec, test, match, replace) and measure how much of those two programs' time is in it.

1. Design doc: how regexps run today; what V8 does (read `~/.cache/ctk-js/v8-12.4.254.21/src/regexp/`, cite files); the design for compiling a regexp to mid ahead of time when its source is a literal (most regexps in these programs are literals), with the existing path as the fallback for what the compiler does not support; which regexp features the first slice covers (choose by what picomatch and semver actually use: list them from their sources) and which it leaves to the fallback; exact semantics to keep (lastIndex, captures, unicode and sticky flags, backtracking order); and the gate section.
2. Build the first slice: literal regexps with the features those two programs use most, compiled to mid through the existing apps/js lowering, with the fallback for the rest.
3. Focused tests: a table of regexps × inputs checked against node's results (captures, indices, lastIndex), run locally.
4. One timing request at the end with picomatch-many, semver-many and the program set, before (origin/main) and after, and one narrowed checkpoint.

## Standing rules from the user (quote them in your diary)
- "don't overtest / test just barely enough / set up gate setup up front (and make it part of the design doc)"
- "commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)"
- "again, minimal testing, let's move forward."
- "we can break any backwards compatibility that would make the design more elegant / streamlined / composable / consistent" (no shims, no old paths kept alive)
- Gates check correct output, never byte-identical output (AGENTS.md).

## Repository facts
- **Orientation:** compiler-toolkit is an npm-workspaces monorepo. Read `AGENTS.md`, `packages/toolkit/README.md`, `apps/js/README.md` and `apps/js/docs/trace-repl.md` first. apps/js is a V8-shaped JS engine: node's `--print-bytecode` listing → ign SSA → tjs (typed JS IR, speculation with guards and bailouts from a training profile) → mid → native or Wasm; its runtime is written in rtq (`apps/js/runtime/*.rtq`). Node 22.18+ runs the TypeScript directly; tests are `node:test`.
- **Tests:** run only focused tests on the files you change, e.g. `node --conditions=ctk-source --test apps/js/test/<file>.test.ts` (pass files, not directories). Do not run the full suite: other agents share this machine.
- **The gate:** read `tools/gate/docs/user-guide.md` chapters 1 and 8. Run `npm run gate -- plan checkpoint --base origin/main` and paste its real output into your design doc's gate section before you build. Send at most one narrowed `npm run gate -- checkpoint --base origin/main --suites <only the suites you reach> --arch x64` at the end, native only (no interp or rv32emu), and no real-world C suites unless you change `packages/mid` or shared lowering. A timing measurement is `tools/bench/uu.sh LABEL …` (one request, only if your ticket needs a number). Results come back over ssh to uu: the gate needs the network.
- **Scope:** you may change `apps/js/` and `tools/bench-js/` where your task needs it, and your own ticket under `ttmp/`. Do not change `packages/` unless your task needs it, and say why in the design if it does. Other agents are working in parallel on apps/js: CTK-JS-021 (an allocation regression in the speculation passes `access.ts`, `maps.ts`, `retype.ts`), CTK-JS-022 (re-speculation after bailouts, the guard and versioning machinery in `whole.ts`), CTK-JS-019 (a new JS front end) and CTK-JS-020 (QuickJS). Keep your changes to what your task needs, to keep merges small.
- **Scripts:** put every probe, benchmark and temporary program in your ticket's `scripts/` directory, numbered in the order you write them (`01-name.ts`), and commit them.
- **Tickets and diary:** create your ticket with `docmgr ticket create` (ID given below) and a diary with `docmgr doc add --doc-type log`. The diary records the request verbatim, what you did, what failed with the exact command and error, decisions, and commits. Never invent output. The design doc is textbook style (prose paragraphs, full-sentence bullets, pseudocode, tables; no analogies).
- **Commits:** commit on your current branch, with messages starting `<ID>:` and ending with the line `Co-Authored-By: Codex (gpt-6.3-astra) <noreply@openai.com>`, as you go, so the last commit always holds working work. Do not push and do not open a PR; the coordinator does both.
- **Never use `git stash`:** every worktree shares one stash stack with other agents. To set work aside, make a temporary commit.
- **Outside your worktree,** use nothing except reading: the pinned node at `~/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node` and V8's source at `~/.cache/ctk-js/v8-12.4.254.21`.

## Final message
Your ticket path, what you found or built with the real numbers, the gate request id and its result (if you sent one), what is left open, and your last commit hash.
~~~~

### What I did and why

At 08bafb2 I checked the capture node (v22.23.5), gate chapters 1 and 8, the feature playbook and the compiler and runtime. I used the ladder manifest, scripts/01-sources.sh and pinned node on scripts/02-count.cjs. Both tarball digests match the manifest. The driver loads each package before counting so counts omit initialization. See sources/counts.txt.

### What worked and what failed

The gate reported uu connected. `ls ~/.cache/ctk-js/v8-*/src/regexp` gave `zsh:1: no matches found: /home/manuel/.cache/ctk-js/v8-*/src/regexp`. I read the same tag on raw.githubusercontent.com. `ls apps/js/ladder/node_modules/{picomatch,semver}` reported `No such file or directory` for both. I fetched them into the ignored scripts/node_modules directory. `ls -la apps/js/third_party` also reported `No such file or directory`.

### What I learned and review instructions

Trace split through RegExpPrototypeSplit and RegExpConstructor. The tricky part is the sticky copy, which explains the high count for a flag absent from the literal. Review the feature table and fallback boundary before evaluating speed. Next measure actual time independently of invocation counts.

## Step 2. Compile deterministic matches

Following Step 1, I generated a private rtq program only for modules with eligible literals. The general runtime remains the input for other modules. Design commit e659c5e records the initial plan. The first git add and commit failed with `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/worktrees/js-025-regexp/index.lock': Read-only file system`. Repeating with permission for linked metadata worked.

### What I did and why

scripts/03-rtq.ts printed Probe and true under node --conditions=ctk-source. I used the existing parser, checker, lowering, IsStrWhiteSpace and ReIsDecimalDigit. Renaming only the two original builtin declarations leaves callers targeting the generated dispatchers. This also covers sticky clones without bypassing observable property reads. See src/regexp-literals.ts and compileWhole.

### What worked and what failed

`node --conditions=ctk-source --test apps/js/test/regexp-literals.test.ts` passed one test, zero skipped (sources/local.txt). The table compares the Wasm output with a fresh Node capture, including an astral prefix, sticky misses, full and optional captures and backtracking. An exploratory `rg '~\\(' apps/js/runtime` reported `error: unclosed group`. I used a positive mask equality for allowed bits.

### Review and next work

Inspect the skip after a failed end assertion. For an unprefixed greedy run, every shorter suffix from inside it ends at the same nonmatching code unit. Check the generated calls use negative IDs only within one module. The next question is how much of the baseline is spent below the object methods.
