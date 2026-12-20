---
Title: Glass time travel debugger for Courier
Ticket: CTK-OS-005
Status: active
Topics:
    - frontend
    - backend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://os/courier/src/replay.ts
      Note: Shared portable request boundary
    - Path: repo://os/glass/README.md
      Note: Reproduce the experiments and export CLI journals
    - Path: repo://os/glass/src/app.tsx
      Note: Timeline, frames, state and reply controls
    - Path: repo://os/glass/src/trace.ts
      Note: Verifies saved images and resumes a detached copy
    - Path: repo://os/glass/test/trace.test.ts
      Note: Behavioral specifications
ExternalSources: []
Summary: "Inspect Courier calls and resume detached guest images with recorded or edited replies."
LastUpdated: 2026-12-19T21:04:39.063843207-05:00
WhatFor: ""
WhenToUse: ""
---

# Glass time travel debugger for Courier

## Review path

Glass is a separate branch stacked on the exact Courier integration in [PR #129](https://github.com/go-go-golems/compiler-toolkit/pull/129), commit `9ef4834`. Check it with `git diff 9ef4834..HEAD`. The [operating guide](../../../../../os/glass/README.md) explains the two experiments, supported programs and privacy boundary. The [diary](log/01-implementation-diary.md) records each milestone. See the [tasks](tasks.md) and [change log](changelog.md).

| Commit | Inspect | Question |
| --- | --- | --- |
| `a673280` | [replay.ts](../../../../../os/courier/src/replay.ts), [store.ts](../../../../../os/courier/src/store.ts) | Can viewing a recording acquire authority or recover a worker? |
| `9aa5980` | [trace.ts](../../../../../os/glass/src/trace.ts) | Which request takes the replacement and which bytes must match before using the next reply? |
| `d928eec` | [app.tsx](../../../../../os/glass/src/app.tsx), [build.ts](../../../../../os/glass/src/build.ts) | Does the debugger show the state before the answer and identify a diverging branch? |

## Why this shape

A static event list would expose the requests alone. Executing the portable guest recovers the saved fields even between periodic saves. An in-process HTTP service could do that work in Node, but a single file also works without connectivity and lacks a path to the real home. The existing WebAssembly runner, planner and worker reply handling were enough. No shared compiler change was needed on top of Courier.

The simplest cursor implementation restarts from entry on every seek. Instead, the first pass retains the compact logical image at each stop and expands memory only for the selected image. This allows replay from inside a nested call. A small recording fits the intended teaching use. A large journal would need indexing and lazy reconstruction. See [record.ts](../../../../../os/glass/src/record.ts) for the two finite examples. The tree moves on either side of the root question. Saving after alternate calls provides both reconstructed and saved stops for inspection.

Observe the detached state through `trace.inspect(trace.original, 2)`. To exercise the same continuation after changing a decision, call `trace.resume(2, 25)`. To investigate an incomplete trace, inspect its last unanswered stop and `reason`. Divergence at an unsaved boundary is observable through the complete outgoing call. At a saved boundary Glass checks every captured logical image as well. No compiler assembly or generated binary comparison is involved.

## Evidence

- The two-process HTML contains 15 tree and 27 word-count requests. Tree reply 2 changed from 10 to 25, and the guest returned 225 instead of 210. On the file trace, injecting EOF stopped on request 3 with the cursor at 0.
- A separate native CLI journal recorded six moves between two engines. Chrome showed 27 calls, seven worker generations and the expected 12 lines in 244 bytes. The journal digest was unchanged. The image at request 4 matched the 244-byte parked copy.
- Run [check-ui.py](scripts/check-ui.py) from the repository root after building the demos. It launches offline Chrome with Python Playwright, exercises the controls and checks that no HTTP request was attempted. The shell transcript is summarized in the diary.
- [Regression cases](../../../../../os/glass/test/trace.test.ts) include modified outgoing data, a modified saved frame, premature termination of the journal, a wrong final result, repeated resumes and a fork.

## Later

- Lazy reconstruction for long histories would bound retained images.
- Worker isolation would let a reader interrupt guest code that never reaches another request.
- A timeline of admission retries and failures would answer scheduler questions outside the current request axis.
