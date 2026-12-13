---
Title: Diary
Ticket: CTK-JS-APPS-011
Status: active
Topics:
    - js
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Share activation storage, control flow and garbage collection across native generators and async functions."
LastUpdated: 2026-12-13T13:53:49.145148224-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — Choose the native activation boundary

I followed a suspension from bytecode emission through Ign to the point where native lowering declines the function. The design uses the host implementation as the behavioral reference.

### Prompt Context

**User request (verbatim)**

> ok, create the three tickets and write design docs, and add to ROADMAP. Then open a PR.

**Follow-up (verbatim)**

> i merged your branch btw. at the end,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

The requested deliverable is a planning PR and a published project report. Implementation remains open.

### What I did

I read generate.ts suspend, translateFunction, the four frame operations in ir.ts, HostRuntime.activation, the mapping iterator and the timer queue.

### Why

The existing translator already saves values and builds resume blocks. Reconstructing control flow from syntax again would duplicate that logic.

### What worked

The existing mode, purpose and site fields express the differences between awaiting, yielding and resuming through a finally block.

### What didn't work

No failure in this design step. The shared branch setup is documented in APPS-010, Step 1.

### What I learned

A saved activation needs to own its arguments. Registers and the caller's transient argv area cannot represent suspended data after return.

### What was tricky to build

The same function can have overlapping activations. A promise job may resume one while another remains pending. Jobs need independent GC roots and ordering.

### What warrants a second pair of eyes

Check the handling of delegated throw and pending return across a yielding finally. Inspect the queue when a callback schedules more work.

### What should be done in the future

Start with the two-activation forced collection case, then implement the promise and iterator milestones.

### Code review instructions

Review whole.ts around the resumable refusal against runtime.ts activation and front/generate.ts suspend. Follow the task file in order.

### Technical details

The receipt's 17 refusals describe static coverage only. No native TypeScript application execution was inferred.

## Step 2 — Review the proposal against the merged implementation

Commit 407ced9 added the three designs on top of the merge of PR #89. The combined project report lives in APPS-012, design-doc/02.

### Prompt Context

See Step 1 for both requests. This checkpoint covers the planning documents and their supporting evidence.

### Evidence and commits

- `docmgr doctor --ticket CTK-JS-APPS-011` passed. A local link check covered 74 paths and anchors across the original planning change.
- I ran the report's two examples with Node v24.18.0. For the generator I also used the following HostRuntime probe. Its result agreed with Node. The second yield preserved the requested return value 9.

```sh
node --conditions=ctk-source --input-type=module <<'JS'
import { compileSource, translate, HostRuntime } from './apps/js/src/browser.ts'
const { program, refused } = compileSource("function* example(n) {\n  try {\n    yield n\n  } finally {\n    yield n + 1\n  }\n}\nconst g = example(4)\nconsole.log(JSON.stringify([g.next(), g.return(9), g.next()]))")
const { module, skipped } = translate(program)
console.log('refused', refused.length, 'skipped', skipped.length)
const rt = new HostRuntime(module, globalThis)
rt.onAsync = e => console.log(e.phase, e.offset ?? '-', e.purpose ?? '-', e.outcome ?? '-')
rt.main()
JS
```

### Noteworthy decisions or failures

The planning PR targets main directly because PR #89 merged while I was writing. No implementation, suite or timing claims are part of this change.

### Remaining requirements and next action

Lower Ign frame operations through TJS with a GC-managed activation and explicit resume entry. The open tasks describe the remaining implementation.
