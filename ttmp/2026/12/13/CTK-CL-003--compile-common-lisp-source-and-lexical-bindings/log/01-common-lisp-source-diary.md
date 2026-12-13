---
Title: Common Lisp source diary
Ticket: CTK-CL-003
Status: active
Topics:
    - backend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Lower Common Lisp source and lexical binding through the multiple-value ABI."
LastUpdated: 2026-12-13T18:45:15.3946549-05:00
WhatFor: "Replace manual case translations with executable input and comparable observations."
WhenToUse: "Extending the Common Lisp syntax or reproducing the SBCL comparison."
---

# Common Lisp source diary


## Step 1. Choose a source-level milestone

The existing Common Lisp compiler implements the multiple-value ABI. Its 24 translated ANSI cases start after reading and expansion, so they cannot exercise lexical binding or syntax. This task adds actual source input while keeping the existing Mid builder and transfer protocol.

### Prompt Context

**User prompt (verbatim)** “start scheme + lisp in parallel, might as well. in fact scheme would be cool to be serious about it, i would like to compile SICP with this”

**Assistant interpretation** The Common Lisp work runs independently while Scheme pursues SICP. The user also requested “commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill). backfill diary if necessary. always diary”.

**Inferred user intent** Make the compilers useful with real language examples and honest test counts.

### What I did

Read the earlier Common Lisp design, app, local HyperSpec entries and the pinned ANSI files. Created CTK-CL-003 and the design. Probed `node --version`, `npm --version` and `tmux -V`, which reported v24.18.0, 11.16.0 and 3.4. `npm install --no-audit --no-fund` added 32 packages in the new checkout.

### Why

The existing ABI handles dynamic cleanup. Adding lexical variable locations and primary-value consumption makes the source language usable without a second evaluator.

### What worked

`docmgr status --summary-only` identified the worktree-relative ticket root. The previous pinned ANSI files are present in the gate data cache.

### What didn't work

`cat /tmp/ctk-ansi-count.kr18diYe/data-and-control-flow/setq.lsp` reported `No such file or directory`. This suite includes PSETQ in the control chapter. The cached HyperSpec was in the primary checkout, because the restored archive is ignored.

### What I learned

The Scheme reader carries hygienic keys and adopts a different syntax for symbol case, keywords and dispatch. We considered sharing it. I will keep a small source reader here because its handling of these inputs differs.

### What was tricky to build

The previous negative sentinel convention would collide with source integers. Reserve one tag bit for symbols and retain full machine words in the ABI.

### What warrants a second pair of eyes

Review the primary-value rule on zero returns, and the lexical versus dynamic name spaces.

### What should be done in the future

Implement source compilation and direct ANSI comparisons.

### Code review instructions

Read the design beside apps/common-lisp/src/lower.ts and the ABI fixture in test/transfer.ts.

### Technical details

Base f5dfe78 on ctk-cl/core. The compiler uses a single 64 KiB shadow page and i64 payloads. No test verdict yet.

## Step 2. Compile source expressions and consume multiple values

Design and initial task breakdown landed in `ac4bf9a`. Source programs now enter the existing resolved compiler after ordinary reading, atom encoding and normalization. An intentional missing-value fault demonstrates the difference between integer zero and NIL.

### Prompt Context

See step 1. The requested Common Lisp track needs verifiable programs in parallel with Scheme.

### What I did

Implemented `read.ts`, `atoms.ts` and `resolve.ts`. Extended the static result layout and lowerer with one producer-binding form, parameter mutation, lexical frame cells and special restoration. Wrote the recursive cleanup example and 26 additional offline tests.

### Why

Every operand may have effects or transfer. The primary helper snapshots the first result word for later use while the complete producer area remains valid on a transfer. A separate evaluator would not exercise this contract.

### What worked

`npm run -s gate -- test --here --base f5dfe78 --suites test/apps/common-lisp,typecheck/apps/common-lisp --no-supersede` passed all seven gate items on b6448762224fe288 with 62 tests in each mode and the type check. This includes a recursive Mid and WebAssembly example with a pending transfer, assignment and a short result sequence.

### What didn't work

The first local run of that command reported `<input>:1:61: unsupported token 1+` and `<input>:8:21: unsupported token 1-`. Added these operators to the reader. A separate run with `scalar(0)` replacing `scalar(missing)` caused four behavioral failures per mode. The first, `(values (values 4 5) (values) (values -9))`, produced 0n in place of NIL. TypeScript also reported `TS6133: 'missing' is declared but its value is never read.` The fault was reverted. `npm run -s gate -- test --base f5dfe78 --suites test/apps/common-lisp,typecheck/apps/common-lisp --no-supersede` started a preliminary fault run r5527. With six cases still queued and the fault already reproduced locally I ran `npm run -s gate -- cancel r5527`.

### What I learned

The earlier use of immutable parameter values was insufficient for SETQ. The existing caller argument array already provides separate mutable cells.

### What was tricky to build

LET must evaluate every initializer in the outer scope and only then install all bindings. LET* uses one binding producer per initializer. A missing lane outside the static result area requires no load.

### What warrants a second pair of eyes

Review ordinary and transferred producer completions, shadowed cells and the separation between block and catch tags.

### What should be done in the future

Add native coverage and retain the raw ANSI evidence. The workspace check alone does not establish the broader coverage.

### Code review instructions

Review source.test.ts and examples/bindings.lisp alongside the bind arm in lower.ts. See sources/source.txt, source-ok.txt and fault-local.txt.

### Technical details

`npm run -s gate -- plan checkpoint --base f5dfe78` first reported `error: unable to create temporary file: Read-only file system` from git in the sandbox. Rerunning with shared Git metadata access showed only the workspace and its type check.
