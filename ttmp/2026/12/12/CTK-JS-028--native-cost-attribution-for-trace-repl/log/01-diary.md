---
Title: Diary
Ticket: CTK-JS-028
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T12:27:39.177534523-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — Select the join point

I created CTK-JS-028 and inspected both compiler-toolkit and trace-repl. The latter is in a separate worktree at ../trace-repl-wt/js-028 relative to its repository, on ctk-js-028/native-cost from 68ac7e6. Compiler work continues on the requested CTK branch from 1700258.

### Prompt Context

**User prompt (verbatim)**

> ok, create new ticket + design doc for trace-repl improvements, then implement it, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

**Assistant interpretation** Implement the direct-call workflow just discussed, from native costs to an actual REPL query.

**Inferred user intent** Replace the manual address correlation from CTK-JS-027 with reproducible attribution.

### What I did

Located the installed tool with go version -m and matched the checkout. Read the CTK stage schema and traced native lowering through x64 emission. Created the ticket, design and task list before production edits.

### Why

A label at the allocated call follows layout changes. Existing stage nodes already carry a site and arbitrary attributes.

### What worked

A batch probe of valgrind --tool=callgrind --dump-instr=yes --dump-line=no --compress-pos=no --compress-strings=no on /usr/bin/true produced positions: instr, events: Ir and a caller address immediately after calls=. The profile is in scripts/work/probe.cg.

### What didn't work

`head -65 "$R/AGENTS.md"` reported “No such file or directory”. The trace-repl guide is AGENT.md. `ls -d /home/manuel/go/pkg/mod/github.com/go-go-golems/trace-repl*` reported “no matches found”. Located the sibling Git checkout instead. Searches for packages/backend/src/native and packages/toolkit/src/*clone* missed the implementations in compile.ts and ir.ts.

### What I learned

tk.lower sets the active origin for each lowering, and module cloning also retains its source value. The test of this assumption is a real post-allocation capture.

### What was tricky to build

Function keys alone cannot distinguish adjacent comparisons to different literals. The call site must survive selection and allocation.

### What warrants a second pair of eyes

Check the separation of caller and callee addresses and whether a missing profile could be mistaken for cold code.

### What should be done in the future

Implement the producer, then the consumer and a joined capture.

### Code review instructions

Read design-doc/01 and compare the original manual evidence in CTK-JS-027 sources/switch.txt.

### Technical details

The Go worktree is isolated from main. The compiler worktree holds the common ticket and evidence. No new server or profiler is required.
