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

## Step 4. Reproduce and repair the binding bug from review

I examined the three stacked GitHub PRs and reproduced the open review comment against Elixir. This local change prepares the bottom branch for another check.

### Prompt Context

> morme PRs we can open ? or should we merge the current ones

> (maybe there's codex findings)

### What I did

Read the review threads for #92, #93 and #94. Only [#92](https://github.com/go-go-golems/compiler-toolkit/pull/92#discussion_r4906216295) had an unresolved finding. Compared the exact CI failures on all three branches. Built the new regression on the unchanged #92 source and ran it again after the fix.

### Why

Elixir evaluates sibling forms in order with the incoming bindings. Binding during an earlier expression changes what a later form in the enclosing sequence can see. It must not change an adjacent element of the same tuple.

### What worked

`elixir -e` on the function in examples/siblings.ex returned `{{2, 1}, [3, 2], {4, 3}, 4}` for input 1. The repaired PR worktree passed eight Elixir and six JS number tests in each mode plus both type checks. The integrated worktree passed the live Elixir comparison and the eight cases per mode.

### What didn't work

`elixir src/quote.exs siblings.ex < examples/siblings.ex > examples/siblings.json` in the new temporary worktree returned `No version is set for command elixir`. Generated the fixture with the configured compiler checkout instead. Before repair, `npm run -s gate -- test --here --base 1aa481b --suites test/apps/elixir` reported `Expected values to be strictly deep-equal:` for siblings.test.ts in both modes. CI jobs 151234647096, 151234719424 and 151234789616 all failed on the stale BigInt and generic negation assertions.

### What I learned

Using changed-value comparisons to detect writes misses `x = x`. Track explicit writes during each child and publish them in order after the full group.

### What was tricky to build

Each cons is a nested pair. The pending write set from its tail must reach its parent after lowering the child, without exposing the head assignment to that tail. Self-tail calls also bypass ordinary call lowering.

### What warrants a second pair of eyes

Review the handling of repeated assignments and the distinction between an ordered sequence of forms and siblings within one form. The JavaScript repair at the base of the stack exercises tagged and numeric negation.

### What should be done in the future

Retest the published PR heads when updated. No merge, remote update or review dismissal was made here.

### Code review instructions

Read src/compiler.ts siblings and the binding case. Compare the fixture with test/siblings.test.ts. Check the red and green transcripts under sources.

### Technical details

Linked gate/54-numbers.ts with the ticket gate directory for the focused run on #92. The command used `--suites test/apps/elixir,typecheck/apps/elixir,js/numbers,typecheck/apps/js`. The separate integrated run used `--base bbaa365 --suites test/apps/elixir,typecheck/apps/elixir,live/elixir`.
