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

## Step 3 — Remove training and compile unseen programs

Reader commit a876177. This step packages the compiler, separates its input from the build and exercises the native pipeline.

### Prompt Context

See Step 1.

### What I did

Extracted bundle.mjs from APPS-007 and replaced the embedded entry with a stdin driver. Added the native build script, a command-line linker and a differential runner. Used `batch bash $S/01-build.sh` and `batch node --conditions=ctk-source $S/02-programs.mjs unicode richards` for the first check.

### Why

No coverage or training execution can be needed when a compiler receives a program for the first time.

### What worked

First build translated 4,860 functions and emitted 4,859 entries, including the existing stub for ctor. Build peak 16,403,856 KiB. The first compiler (3b55a0d2…) with the initial reader emitted working assembly for Unicode and Richards. Node matched both. The target reported typeof readStdin as undefined.

### What didn't work

`batch node --conditions=ctk-source $S/02-programs.mjs acorn-parse typescript` produced `uncaught ReferenceError: Proxy is not defined` on both. The runner tried to assemble the error text and cc reported `Error: no such instruction: \`uncaught ReferenceError:Proxy is not defined'`. `rg ... packages/mid/src/*root*` gave `no matches found`. The root pass lives in opt/gcroots.ts.

### What I learned

The translateFunction exception path used Proxy even before any operation threw. The IR already has a finite set of throwing operations.

### What was tricky to build

Replaced the Proxy with an object inheriting from the builder and explicit overrides of THROWING. Kept mutable source location and cursor on the original builder. Compiler errors now go to stderr.

### What warrants a second pair of eyes

Check handlers under both source and bytecode generation. Confirm that the two interpreter helper diagnostics stay off the compilation path.

### What should be done in the future

Rerun the large probes on the rebuilt compiler. Determine actual graph storage requirements.

### Code review instructions

Compare apps/js/src/translate.ts to ir.ts THROWING, then follow apps/js/tools/native-compiler/entry.js. The second build includes the verified reader.

### Technical details

The script takes no training input and chooses no body set. The builder records peak RSS separately. File-backed stdin crosses 65,536 bytes in the Unicode case. The two large programs are 505,784 and 10,364,987 bytes.

## Step 4 — Pause with a list of missing capabilities

After 8049a4f the user wrote “ok hold on, keep a list of the stuff we are missing we'll need to implement, ok”. I let the active build finish and launched no additional workloads.

### Prompt Context

See Step 1.

### What I did

Created design-doc/02, linked it from the index and preserved the first four probe receipts plus the rebuild summary.

### Why

The first failure in a target and a refusal inside an interpreter helper have different implications for the native compiler.

### What worked

`batch bash $S/01-build.sh` completed with 4,858 compiled entries. Compiler SHA-256 starts e81f88e9. `docmgr doctor --ticket CTK-JS-APPS-009` passed.

### What didn't work

No additional failures during this step. Acorn and TypeScript remain unverified after the handler change.

### What I learned

The two build diagnostics persist. The benchmark evidence so far does not establish a memory failure.

### What was tricky to build

Preserved the first failed compiler stdout separately from the assembler diagnostic. Removed local paths from that diagnostic.

### What warrants a second pair of eyes

Confirm the catch path, invalid input exit and compiler fingerprint before combining results.

### What should be done in the future

Resume with the checklist when requested. Finish the matrix and vault report afterward.

### Code review instructions

Start at design-doc/02 and compare sources/01-first-probes.json with sources/02-rebuild.json.

### Technical details

The rebuild peaked at 14,334,712 KiB in Node. The compiler shared object is 19,016,736 bytes. No scheduled jobs remain for this ticket.
