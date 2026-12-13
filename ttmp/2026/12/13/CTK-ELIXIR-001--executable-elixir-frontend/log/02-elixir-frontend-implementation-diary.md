---
Title: Elixir frontend implementation diary
Ticket: CTK-ELIXIR-001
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
LastUpdated: 2026-12-13T10:45:56.986151547-05:00
WhatFor: ""
WhenToUse: ""
---

# Elixir frontend implementation diary

## 2026-12-13 — Parser and workspace

> Ok, then start the 3 tickets for now, and we'll see where we are once we are finished. You can use agents if you think it can be parallelized

I own CTK-ELIXIR-001 on base 39f7e27. The coordinator handles the lockfile and combined checkpoint. No commits requested.

I probed Code.string_to_quoted! with columns and literal_encoder. Elixir 1.15.1 on OTP 26 wraps literal lists, pairs and even the do keyword with our metadata tag. Variables carry nil contexts while zero argument calls have argument lists. Cons tails end with a pipe node. The host lacks built-in :json, Jason, :jsx and :jiffy. A tiny JSON writer for the parser's output keeps package installation independent of Hex. The separate trusted oracle shares only that writer.

I added the private workspace and registered the ordinary two-mode suite alongside apps/query. The workbench ticket is extracting printFunction, which we can use for Ex display.

## 2026-12-13 — Executable Ex and differential checks

The normalizer tags literal atoms, arrays, tuple construction, variables and local calls with locations. The compiler groups clauses by name and arity, emits shape checks before projections, splits guard conjunctions with short-circuit edges and rejoins ordinary case results with a block parameter. The same CFG provides the two workbench views. The compact decision labels refer to the same source positions, blocks and Ex references. Each direct self-tail call transfers to the function header. Ordinary calls re-enter the toolkit interpreter through its context.

- The first `cd apps/elixir && elixir test/reference.exs > examples/reference.json` stopped at `error: module Reference is reserved and cannot be defined`. Renaming our trusted fixture helper to ExReference fixed generation.
- `npm run gate -- plan test --base 39f7e27 --suites typecheck/apps/elixir,live/elixir,test/apps/elixir` initially hit `error: unable to create temporary file: Read-only file system` while writing temporary git objects. The same command with permission to create the gate snapshot planned all three suites.
- I linked the ticket's local live suite with `npm run gate -- link ttmp/2026/12/13/CTK-ELIXIR-001--executable-elixir-frontend/gate`. It needs Elixir and OTP on the host. The ordinary workspace suite uses the portable normalized source and saved reference outcomes.
- `npm run gate -- test --here --base 39f7e27 --suites typecheck/apps/elixir,live/elixir,test/apps/elixir` in tmux passed on tree cd4e7e1dd5f3d40c, seven tests in each checks mode, typecheck and all 19 original reference samples. See [first local gate](../sources/01.log).
- I moved count/1's recursion into the tail position of a case and added two samples for a list prefix pattern and a Unicode atom. The live suite also checks unsupported strings, a macro with a keyword body and the CLI. A frame-depth probe with `node --stack-size=4000` and a minimal recursive countdown reached RangeError at 42,602 frames. The 50,000-step fixture exceeds this depth even with the gate's larger Node stack. Code.format_string! formatted the demo probe and was used to format the Elixir sources.
- The [second local gate](../sources/02.log) used the same command and passed on tree ccbd7579ac711c38. The final fixture has 21 outcomes, including the new prefix and recursive case paths. Seven checks passed in each mode. The typecheck, CLI invocation and live comparisons all passed. By the time I queried `tmux has-session -t elixir-ctk-02`, the job was complete and tmux reported `can't find session: elixir-ctk-02`. No changes to older compilers or the toolkit were needed.

The [app guide](../../../../../../apps/elixir/README.md) covers the supported subset, Node CLI, workbench snapshots and regeneration. The ordinary suite is registered in the shared workspace table. Keep the live suite ticket-local until the gate hosts have an Elixir toolchain. The coordinator owns the combined milestone. No commits made.

I checked all three tasks, verified the lock entry, and ran `docmgr doctor --ticket CTK-ELIXIR-001` successfully. `npm run gate -- unlink 49-elixir.local.ts` removed only this ticket's temporary link before the combined checkpoint.

## Combined checkpoint

The coordinator's [r4894](../../CTK-ARCH-001--architecture-experiments/sources/checkpoint2.txt) passed the workspace typecheck and all seven tests in each mode on uu. The separate live comparison remains the reference for all 21 BEAM results. The code and saved fixtures are in the working tree. No commit was made.
