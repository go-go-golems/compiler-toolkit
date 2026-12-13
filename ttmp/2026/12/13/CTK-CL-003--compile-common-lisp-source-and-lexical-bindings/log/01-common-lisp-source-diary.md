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
