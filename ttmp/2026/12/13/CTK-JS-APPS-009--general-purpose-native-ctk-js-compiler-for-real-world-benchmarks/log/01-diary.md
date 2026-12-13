---
Title: Diary
Ticket: CTK-JS-APPS-009
Status: active
Topics:
    - testing
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T10:15:26.870002055-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary


## Step 1 — Define the untrained experiment

Starting at c82880a, I opened APPS-009 to separate the compiler build from target inputs.

### Prompt Context

**User request (verbatim)**

> ok, so next then , ticket for the full general purpose native CTK, compiling all our realworld benchmarks.
>
> then design doc, then implement, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> thenv ault report

**Interpretation**  Build one reusable compiler and verify previously unseen scripts without target training. Publish the resulting project report in the vault.

### What I did

Created the ticket, guide and tasks. Inspected APPS-008 packaging, the benchmark definitions and WASI host.

### Why

Eliminate both the embedded source and coverage selection.

### What worked

The Node import probe for JS_WORKLOADS returned ten real programs. The pinned Octane and ladder directories and APPS-001 inputs exist locally.

### What didn't work

The initial `echo $T/design-doc/01-*.md` before doc creation returned `no matches found`. `ls apps/js/out` returned `No such file or directory`. The benchmark helper uses third-party caches instead.

### What I learned

The host already supplies fd_read. APPS-005 used an entered-body list for TypeScript.

### What was tricky to build

The compiler and its input impose separate language and memory requirements.

### What warrants a second pair of eyes

Inspect source refusals and ensure that no recorded target bodies enter the build.

### What should be done in the future

Implement and run the entire matrix.

### Code review instructions

Start with design-doc/01. $S denotes this ticket’s scripts and $W its work directory.

### Technical details

Heavy commands run through batch in sequence. No timing requests.

## Step 2 — Read a new script through WASI

After 56a6a71 I added an opt-in input builtin. This checkpoint covers input only.

### Prompt Context

See Step 1.

### What I did

Added WholeOptions.stdin, the matching image global, an fd_read extern and a streaming UTF-8 decoder in runtime/stdin.rtq. Added a focused native test.

### Why

Only the compiler needs input. A single WASI page per read is independent of the length of a script. A code point may straddle reads.

### What worked

`node --conditions=ctk-source apps/js/src/cli.ts rtq check` accepted 711 builtins. `batch bash $S/03-test.sh` passed with interval 1 and heap verification after both corrections.

### What didn't work

`batch bash $S/03-test.sh` first failed with `ctk-js: heap verifier: broken rule 4 at address 1324208` and `wasm trap: unreachable`. The next run failed at `Expected "actual" to be strictly unequal to: 0`. The existing RunMain reports an uncaught JS exception on stdout and exits normally. Assert the UTF-8 diagnostic instead. An exploratory `rg ... apps/js/src/tag*` also gave `no matches found` and `rg ... apps/js/src/rtq/module.ts` gave `No such file or directory`. The runtime builder lives in lib.ts.

### What I learned

VerifyString rejects wide strings without a wide code unit. Scratch must use bytes until the representation is known.

### What was tricky to build

Decode each chunk to raw UTF-16 before allocating a string. The first continuation can produce a surrogate pair, so reserve one extra unit.

### What warrants a second pair of eyes

Review standard input access isolation, byte bounds and the invariant at each allocation.

### What should be done in the future

Exercise the fixed decoder in the compiler and compare with Node.

### Code review instructions

Review stdin.rtq and stdin.test.ts together. The invalid sequences cover truncation, surrogate code points, overlong input, bad continuation and invalid leading byte.

### Technical details

The 65,535 ASCII units place the next four-byte character across the reader boundary. UTF-8 decoding preserves JavaScript source offsets.
