---
Title: Common Lisp ABI implementation diary
Ticket: CTK-CL-002
Status: active
Topics:
    - backend
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Lower Common Lisp multiple values, catch and cleanup across separate Mid functions."
LastUpdated: 2026-12-13T17:25:07.150725981-05:00
WhatFor: ""
WhenToUse: ""
---

# Common Lisp ABI implementation diary

## Step 1. Turn the design into a workspace

I created a new private npm application to test the result and transfer protocol across real functions. The first study is closed in `bbaa365`. This implementation has its own ticket and production source tree.

### Prompt Context

**User prompts (verbatim)**

> which tickets can we start ? all three? we only wrote design docs, right?

The coordinator proposed three implementation tickets with central coordination of shared toolkit changes. The user replied as follows.

> ok

The earlier process request still applies.

> create a ticket and store scripts and experiments and design / analysis docs in the tickets. commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

### What I did

Reviewed the CTK-CL-001 study, app workspace conventions, gate guide and feature playbook. Created CTK-CL-002, the design and this log with docmgr. Added `apps/common-lisp/package.json` and `tsconfig.json`. The coordinator owns the lockfile, commits and gate submissions across the simultaneous projects.

### Why

The earlier two-value fixture had no separate Lisp callees. It could not reveal a global-buffer bug or an ABI that corrupts pending results on a nested call.

### What worked

The public Mid interfaces include `mid.program`, `MidControl` and frame operations. The public runtime supplies `instantiate`. Existing frame tests demonstrate the stack-pointer global and the Mid verifier.

### What didn't work

Initial path probes returned `ls: cannot access 'apps/common-lisp': No such file or directory`, `rg: packages/mid/test/program.test.ts: IO error for operation on packages/mid/test/program.test.ts: No such file or directory (os error 2)` and `rg: packages/run/src/index.ts: IO error for operation on packages/run/src/index.ts: No such file or directory (os error 2)`. The runtime export resolves to `packages/run/src/runtime.ts`. A search using `packages/mid/test/{gcroots-precise,frame*,stack*}.test.ts` returned `zsh:1: no matches found: packages/mid/test/stack*.test.ts`. I looked up `packages/mid/test/frames.test.ts` directly.

### What I learned

The interpreter and legalized backend both support a stack frame, but the module must identify its stack-pointer global. A caller-owned area can be passed onward until a cleanup requires a scratch area.

### What was tricky to build

Dynamic shadowing must apply to tag destinations as well as to special bindings. A keyword identifies a lookup slot. It cannot uniquely identify the active destination when nested catches use the same keyword.

### What warrants a second pair of eyes

Check that a local catch in cleanup consumes its own transfer and that any later replacement is routed using the restored destination.

### What should be done in the future

Build the compiler, then compare concrete observations against SBCL and check that every path returns through one frame release.

### Code review instructions

Read the design alongside the earlier study's Section 10. This milestone begins with typed forms. A general Common Lisp reader remains future work.

### Technical details

The private workspace is `@go-go-golems/ctk-common-lisp`. The repository test scheduler is coordinated by the parent agent.
