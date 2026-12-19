---
Title: Build diary
Ticket: CTK-OS-002
Status: active
Topics:
    - backend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The study of alternatives and the build of os/courier, step by step, with failures and measurements."
LastUpdated: 2026-12-19T17:37:02.49724902-05:00
WhatFor: "Follow why the design and code are as they are, and repeat the measurements."
WhenToUse: "When reviewing or continuing os/courier."
---

# Build diary

The [design diary](01-design-diary.md) records how document 01 was written, by another author. This one covers the study in [document 02](../design-doc/02-choosing-how-to-stop-compiled-code-and-how-to-hand-it-over.md) and the build. Entries are in the order the work happened.

## Step 1: Study the alternatives before building

A review of document 01 had ended with four suggested changes. Two rested on a small probe and two on reading. This step tested all four against their alternatives. Three held. The fourth, committing captured images, was replaced by a simpler argument, and the first changed in a detail that matters: the status word belongs in a global.

### Prompt Context

**User prompt (verbatim):** "ok, epand the scope to study your suggestions and alternatives. \n\nThen, implement, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)"

**Assistant interpretation:** Widen the ticket from a design for a colleague to a study of the suggestions against their alternatives, then build the result, with focused commits and this diary.

**Inferred user intent:** See portable continuations working, with choices that rest on evidence.

**Commit (docs):** 68d66f3, "docs(os): import the CTK-OS-002 design for portable continuations as handed over"

### What I did

- Made the worktree `compiler-toolkit-wt/courier` on branch `ctk-os-002/courier` from `b09a630`, and committed the ticket as it was handed over, so that later changes show as diffs.
- `scripts/01-probe-status-lowering.mjs`: the live sets of document 01's example, and a hand-written status lowering.
- `scripts/02-lowering-costs.mjs`: five lowerings of one kernel. `check` compares results on this laptop, `time` runs on uu through a `timing` request, with `gate/75-lowering-costs.ts` linked for this worktree. Request r11656, job j11657.
- `scripts/03-handoff-model.mjs`: every schedule of one hand-off under document 01's rules and under a one-decision variant.
- Wrote document 02 and marked the sections of document 01 it supersedes, leaving their text unchanged.

### Why

A lowering decides the cost of every call in every guest, and a protocol decides which failures lose a process. Both are expensive to change after the code around them exists.

### What worked

- The liveness analysis keeps `multiplier` and `n, i, s1`, as document 01 derived by hand. With `n` used after the call, `n` joins the outer frame.
- The search found both strands the review had predicted, and none under one decision.

### What didn't work

- The first run of `02-lowering-costs.mjs check` failed with `CompileError: WebAssembly.Module(): Compiling function #0:"leaf" failed: immutable global #0 cannot be assigned @+79`. A Mid `GlobalType` says `mutable`, and the script said `mut`.
- `gate wait r11656` reported PASS without copying the results. They were on uu under `~/ctk-uu/results/` and came back with `scp`.
- The first probe gave a void call the type `'void'`. Mid's is `''`. Nothing had verified that function.

### What I learned

- **A second result is not free natively.** Status as a result took 3.32 ns per call against 1.58 for a plain call. Status in a global took 1.58. I had expected the opposite.
- A driver transition costs 342 ns in process and 12.2 µs through `nativeInstance`. A measurement of document 01's design through that API would have measured the pipe.

### What was tricky to build

The search needs a definition of a stranded process. "No schedule continues to a run" also counts a winner that crashed after starting, which no hand-off rule can prevent. Excluding the states where the admitted worker is dead leaves exactly the losses the rules cause.

### What warrants a second pair of eyes

- My reading of document 01's rules in `03-handoff-model.mjs`. It takes "reading a past decision never produces another start" literally.
- The kernel in `02-lowering-costs.mjs` has a well-predicted branch and one cached global. It is close to the best case for a status check.

### What should be done in the future

Measure the generated lowering on a real program, where cold code and frame writes compete for space. Step 11.5 of document 02 plans it.

### Code review instructions

Start with document 02 §1. Run `node --conditions=ctk-source SCRIPT check` for script 02 and `node SCRIPT` for script 03, from the repository root.

### Technical details

Timing ran on uu's CPU 15 at 3,797 MHz with no other work in its cache group ([state](../sources/os002-lowering.state.txt)).
