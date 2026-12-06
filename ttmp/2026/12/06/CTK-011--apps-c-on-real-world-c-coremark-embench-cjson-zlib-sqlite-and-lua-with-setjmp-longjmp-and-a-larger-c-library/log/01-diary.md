---
Title: Diary
Ticket: CTK-011
Status: active
Topics:
    - compiler
    - c
    - webassembly
    - rv32
    - esp32-p4
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: The coordinator's diary for CTK-011, ctk-c on real-world C up to Lua.
LastUpdated: 2026-12-06T10:32:01.797977173-05:00
WhatFor: What was asked, decided, delegated, verified and measured, in order.
WhenToUse: To resume CTK-011 or review it.
---

# Diary

The coordinator's diary (the main agent). Each agent of this ticket keeps its own diary in `log/` (`02-diary-…` on).
Entries are in chronological order.

## Step 1: The requests, what ctk-c lacks for real projects, and the plan

The user asked to test ctk-c on real-world C with several files, then for a ticket that works up to Lua with setjmp/longjmp
and whatever else the projects need, and a script that reproduces everything including the downloads. I checked what
ctk-c has for that today, created CTK-011 on a new branch `ctk-011/realworld` (from `ctk-008/c`, PR #7) and wrote the
plan (`design-doc/01-plan-…`). The interleaved review fixes for PR #7 are recorded in Step 2.

### Prompt Context
**User prompt (verbatim):** "Ok, now I want to test it on real world stuff with like, multiple C files and stuff. How would you approach that?"

Then, during the same turn:
- "ok, create a new docmgr ticket for all that and work your way up to lua.  Keep a detailed diary as you work (see skill). Expand the libc as needed. Add setjmp/longjmp and all the other features needed."
- "make a script though so the whole thing can be reproduced including downloading thirdparty"
- "after sqlite - lua what would be next do you think?"
- "extend the benchmark artifact btw as you go (not the live demo one, the previous one)"

**Assistant interpretation:** Build a reproducible campaign that compiles real projects with ctk-c, from small ones to
Lua with its test suite. Add to ctk-c and its library what the projects need, setjmp/longjmp included. Keep the
benchmark dashboard (artifact `17c01e0e-…`, not the showcase page) up to date with the numbers as they come.

**Inferred user intent:** Find out whether ctk-c is a compiler for real programs, not only for test suites, and make
the result checkable by anyone who reruns one script.

**Commit (code):** N/A (ticket and plan; committed with Step 2's merge)

### What I did
- **Checked ctk-c's starting point** in the `c` worktree (`ctk-008/c`, a5a90b5):
  - `apps/c/README.md`'s command-line section: `ctk-c a.c b.c … -o prog.wasm` links several files with the C library
    (`src/link.ts`). There is no `-c`.
  - `ls apps/c/libc/include`: alloca, assert, ctype, errno, inttypes, math, setjmp, stdio, stdlib, string, strings,
    time and wchar. No unistd, sys/*, fcntl, signal or locale.
  - `libc/include/setjmp.h` is `#error "setjmp.h: setjmp and longjmp are not supported by ctk-c on wasm32 (no way to
    unwind the wasm stack)"`.
  - The WASI hosts: `native/wasi-host.c` implements `args_*`, `environ_*`, `fd_write`, `fd_read`, `fd_close` (fds 0–2),
    `fd_seek`, `fd_fdstat_get`, `clock_time_get`, `random_get`, `sched_yield`. `src/wasi.ts` covers the same for the
    interpreter. No `path_open`, no preopens.
  - No WASI SDK on the machine (`ls ~/wasi-sdk* /opt/wasi-sdk*`: no match); `/usr/bin/clang` and rust-lld are there, as
    the benchmarks use.
- **Created the ticket:** `git worktree add ../realworld -b ctk-011/realworld ctk-008/c`, then `docmgr ticket create-ticket
  --ticket CTK-011 …`, `docmgr doc add` for this diary and the plan.
- **Wrote the plan:**
  - the project ladder: CoreMark, Embench-IoT, cJSON, zlib, SQLite with speedtest1, Lua 5.4 with its test suite;
  - oracles that need no trust in the code: the projects' own checks, and a clang wasm32 build with ctk-c's library run in wazero;
  - the reproduction script and its harness;
  - a confined file system in the three WASI hosts;
  - setjmp/longjmp by unwinding through returns;
  - the library additions;
  - failure triage with reduction;
  - phases and gates.

### Why
- **Downloaded code is never trusted:** never run natively and never built by its own scripts. Hence the manifest per
  project, written by us, and oracles that run inside WebAssembly sandboxes only.
- **SQLite before Lua:** SQLite needs no setjmp, so setjmp is built in parallel with rungs 1–5 and Lua comes last.
- **Unwinding by return for setjmp:**
  - none of our engines implements WebAssembly's exception-handling proposal, nor does wazero;
  - ctk-c always links the whole program, so the compiler knows which calls can longjmp and can test a flag after those calls only.

### What worked
- The ticket, the worktree and the plan are in place.

### What didn't work
- **First Write to `apps/c/src/opt.ts` (Step 2's fix) refused:** "File has not been read yet. Read it first before
  writing to it." It worked after reading the file.
- **Same for `apps/c/test/compile.test.ts`.**

### What I learned
- **No files at all in the WASI hosts.** The showcase's `files` example works through its own in-page file system
  (`apps/showcase/src/vfs.ts`), not through the hosts. Lua's test suite will need the hosts' file system as much as setjmp.

### What was tricky to build
- N/A (planning).

### What warrants a second pair of eyes
- **The setjmp design's claim about locals:** it treats C's indeterminate non-volatile locals as "keep their current values", which C allows. Real code that
  relies on volatile (Lua does not) behaves the same.

### What should be done in the future
- **After SQLite and Lua** (the user asked what comes next): QuickJS (computed goto, ~70k lines, and the chance to run
  the toolkit itself inside a ctk-c-compiled QuickJS on the P4), chibicc (a C compiler compiled by ctk-c, which must
  then compile itself to the same bytes) and MicroPython (an embedded interpreter with its own setjmp-based
  non-local returns).

### Code review instructions
- Read `design-doc/01-plan-…` first. Phases P1 and P2 are given to agents with this plan as their brief.

### Technical details
- Branch `ctk-011/realworld` from `ctk-008/c` at a5a90b5; ticket path
  `ttmp/2026/12/06/CTK-011--apps-c-on-real-world-c-coremark-embench-cjson-zlib-sqlite-and-lua-with-setjmp-longjmp-and-a-larger-c-library/`.

## 2026-12-06 - Entry Title

<!-- Log entry content -->

## 2026-12-06 - Entry Title

<!-- Previous log entry -->

## Step 2: Where SQLite stands, and rungs 7–9 plus a proposed next series

The user asked where the work towards SQLite stands, then said not to drop other work for it, then asked where the
list of projects lives and for three more projects in it. The answer to the first question came from a probe:
SQLite's amalgamation, downloaded and checked, fed to ctk-c with no changes. The list lives in the plan's section
"The project ladder"; I added chibicc, QuickJS and MicroPython as rungs 7–9 and a proposed, unscheduled series beyond them.

### Prompt Context
**User prompt (verbatim):** "where are we on our journey working towards sqlite ?", then "is sqlite queued up though?
like we don't need to jump on it if you were doing something else.", then "where do you keep the list of benchmarks to
compile (sqlite, lua, etc...) ? can you add chibicc, quickjs, micropython to the list? what would be the next set of
increasingly ambitious projects?"
**Assistant interpretation:** report SQLite's state without starting P5; add three rungs to the ladder; propose what
comes after them.
**Inferred user intent:** keep one list of target projects that grows in ambition, and know how far SQLite is.
**Commit (code):** b398034 — "CTK-011 plan: rungs 7-9 (chibicc, QuickJS, MicroPython) and a proposed next series …";
this step's commit holds two corrections to it and this entry.

### What I did
- Downloaded SQLite 3.54.1's amalgamation into a new, empty scratch directory (the probe only; P5 will fetch it
  through the manifest). 2,990,966 bytes; SHA3-256 `92281c86e2957f9b9305890f9ac04204caa7b677cc868dc326d942689df28e30`
  equals the value on sqlite.org's download page; its sha256 for the manifest is
  `0a9c8e34352dad46006aa82836d5383bff9dc6bc9ce5a60553c05aa30e6ad1f9`. `sqlite3.c` has 271,131 lines.
- Compiled it with ctk-c at ctk-008/c plus the uncommitted PR #7 fixes (compile only, nothing run):
  - `-nostdlib -DSQLITE_OS_OTHER=1 -DSQLITE_THREADSAFE=0 -DSQLITE_OMIT_LOAD_EXTENSION`:
    `sqlite3.c:15832:2: error: 'stdio.h' file not found` (11.9 s, 789 MB max RSS). -nostdlib has no headers.
  - With the C library and a three-line `main` that opens `:memory:`:
    `sqlite3.c:40744:2: error: 'sys/types.h' file not found` (10.3 s, 760 MB max RSS).
- Plan: rungs 7 (chibicc), 8 (QuickJS), 9 (MicroPython), each with what it brings and its oracle; then
  "Beyond rung 9: a proposed next series (not scheduled)": zstd/xz, Tcl (which opens SQLite's own Tcl tests),
  doomgeneric, TinyCC, CPython's wasm32-wasi configuration, and the QuickJS fixpoint. tasks.md got matching entries.
- Corrected two of my own statements in b398034: QuickJS frees memory by reference counting with a cycle collector,
  not a tracing GC; and chibicc assumes a 64-bit host in places, so its differences need tracing before ctk-c is blamed.

### Why
- The probe answers "where are we" with a fact rather than an estimate: the first thing SQLite needs is the C
  library's POSIX headers, which the harness agent is adding for its file system (P1), not a compiler change.
- chibicc gives an exact oracle (assembler text); QuickJS closes the loop with the toolkit itself; MicroPython's
  conservative GC needs a ctk-c mode no other rung needs.

### What worked
- ctk-c read the first 40,744 lines of the amalgamation in about 10 s without a parse or type error.

### What didn't work
- See the two compile errors above; both are missing headers.

### What I learned
- The checksum sqlite.org publishes is SHA3-256, not sha256; the manifest records the sha256 we compute.

### What was tricky to build
N/A

### What warrants a second pair of eyes
- Rung 9's claim that MicroPython's GC misses pointers held only in Wasm locals: MicroPython's own Emscripten port
  works around the same problem by scanning Emscripten's stack; check the approach before building the ctk-c mode.

### What should be done in the future
- P5: choose between SQLite's Unix VFS over the WASI file system (needs `fcntl` locks, `getpid` and more) and
  `SQLITE_OS_OTHER` with a small VFS of our own.

### Code review instructions
- Plan, section "The project ladder" and "Beyond rung 9"; tasks.md, "Later rungs".

### Technical details
- The probe lives in `/tmp/claude-1000/s/143966256292/scratchpad/sqlite-probe/` (dl/, src/, mine/main.c, out/).

## Step 3: The proposed series joins the ladder (rungs 10–15 and L)

The user asked to put the proposed projects on the list too. Rungs 10–15 moved from the plan's "proposed, not
scheduled" table into the ladder table, with phases P8 and P9 that say what each rung waits for; the gb-riscv32 rung
became rung L, local only. tasks.md has one entry per rung.

### Evidence and commits
- User prompt (verbatim): "ok, add all of them to the list too"
- The ladder table now has 15 rows; phases P8, P9 and L added; tasks.md "Later rungs" lists rungs 7–15 and L.

### Noteworthy decisions or failures
- My first edit script cut the plan at positions computed before it inserted rows 10–15 into the ladder table, so
  the ladder showed rows 11–13 twice and lost text. I rebuilt the plan from 1c35bbe's copy, replacing the section
  before inserting the rows, checked that the ladder lists rungs 1–15 once each, and amended the unpushed commit.
- Order of dependencies: Tcl after SQLite (P5) so its first use is SQLite's Tcl tests; TinyCC after chibicc (rung 7);
  CPython after MicroPython and Tcl; the fixpoint after QuickJS (rung 8).

### Remaining requirements and next action
- None for the list; the rungs are taken in order once P1–P6 land.
