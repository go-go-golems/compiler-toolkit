---
Title: Diary
Ticket: CTK-JS-APPS-001
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Design, experiments, failures and results of the four-package comparison.
LastUpdated: 2026-12-12T22:03:29.103627781-05:00
WhatFor: Reproduce the probes and audit coverage claims.
WhenToUse: Before extending the package ladder.
---

# Diary

## Step 1 — Separate host and native coverage

Created CTK-JS-APPS-001 on branch `ctk-js-apps-001/package-probes` at `d15191e`, the merged #87 and #88 revision. The design uses one small output per package and keeps both CTK input paths separate.

### Prompt Context

**User prompts (verbatim)**

> we have a colleague working on patchos. What do you suggest? can we try these?
> |  |  |
> |---|---|
> | Markdown-it | Parsing, strings, arrays, object construction |
> | Preact SSR | An independent validation of our React-oriented optimizations |
> | Mustache | Template rendering, dynamic property lookup |
> | TypeScript compiler | A substantially larger compiler workload |

> Create a new ticket and design doc for testing these 4, then implement and commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

**Assistant interpretation** Build and run a reproducible comparison of these four applications. Keep this branch independent of PatchOS.

**Inferred user intent** Find a credible next application for native profiling or language coverage.

### What I did

Read `apps/js/ladder/{ladder,fetch}.ts`, `tools/bench-js/programs.ts`, the source and native APIs and the feature-test playbook. Created the ticket, design and diary with docmgr. The four open tasks separate design, reference data, trials and analysis.

### Why

The browser changes and the native path support different constructs. Reusing the ladder's interfaces with a ticket-local driver keeps this investigation off the permanent scheduler.

### What worked

`npm --prefix "$S" prefix` resolved the ticket scripts directory. The minimal source probe produced two functions and zero refusals. Outside the sandbox, `batch node --conditions=ctk-source --input-type=module -e "import {captureNode,compileSource,translate,HostRuntime} from '@go-go-golems/ctk-js';const c=compileSource('console.log(41+1)');console.log(captureNode(), c.program.functions.size, c.refused.length); new HostRuntime(translate(c.program).module).main()"` found the repository's Node 22.23.5, compiled one function, refused zero and printed 42.

### What didn't work

`ls node_modules/typescript/lib/{typescript,tsc}.js -l` reported `ls: cannot access 'node_modules/typescript/lib/typescript.js': No such file or directory`. The installed tsc.js launches an executable. Pin the JavaScript implementation separately. The in-sandbox `captureNode()` probe returned `null`. The batch probe above resolved the binary outside it.

### What I learned

The source path covers more than the subset V8 compiles for one execution. Their function counts need separate interpretation.

### What was tricky to build

A successful Node subprocess can still print an uncaught exception through the capture driver. The oracle must demonstrate that the package performed its intended operation.

### What warrants a second pair of eyes

Avoid attributing a bundle's missing host API to the compiler. Check emitted source and package identity first.

### What should be done in the future

Prepare isolated package versions and obtain a reference output for every case.

### Code review instructions

Read the interpretation rules in design document 01, then compare the proposed inputs with `apps/js/ladder/ladder.ts`.

### Technical details

Commands in later entries use `T` for this ticket from the repository root, `S=$T/scripts` and `W=$S/work`. Large artifacts stay outside Git.
