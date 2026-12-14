---
Title: Language migration implementation diary
Ticket: CTK-LANG-001
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/index.ts
      Note: Inspect resolved and raw programs
    - Path: repo://apps/elixir/src/mid/lower.ts
      Note: Reuse Ex and customize Mid lowering
    - Path: repo://apps/scheme/src/index.ts
      Note: Demand direct or checked Scheme programs
    - Path: repo://ttmp/2026/12/14/CTK-LANG-001--migrate-scheme-elixir-and-common-lisp/scripts/measure.mjs
      Note: Measure graph demands and execution on uu
ExternalSources: []
Summary: Migrate three compilers to typed demand graphs while preserving the execution bundles and reference observations.
LastUpdated: 2026-12-14T12:07:59.931801914-05:00
WhatFor: Trace implementation decisions, commands and evidence.
WhenToUse: When reviewing this branch or repeating the checks.
---

# Language migration implementation diary

## Step 1 — Identify source and execution baselines

I started from `207a9bd` in the language worktree. Migrate three compilers to typed demand graphs while preserving the execution bundles and reference observations. I recorded the reference boundaries before changing code so that a new result can be compared to a specific existing observation.

### Prompt Context

**User prompt (verbatim)** "Ok, impement, parallelize if you want, and have the agents commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)"

**Assistant interpretation** Migrate three compilers to typed demand graphs while preserving the execution bundles and reference observations.

**Inferred user intent** Make shared components useful for real compilers and leave a reviewable account of the changes.

### What I did

- Scheme compares both routes with 1,240 ordered Chibi assertions on Mid at `3e5654a8226770679848c692fc14f228a8c57269`. `apps/scheme/test/chibi/README.md` records the pin. Engine tests cover selected programs.
- Elixir's `examples/reference.json` includes encoded values and failure names. Six adapted examples at Elixir `f1e5d770eaa6841cc9536be35794c867774d0dbc` cover five Kernel assignments and one signed literal example. The remaining assignment needs features outside this subset.
- Lisp has 24 translated typed forms at ANSI `b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b`. Separately, CTK-CL-006 distinguishes 408 original expressions, 27 with helpers, one accepted printed form and 21,393 refusals in a 21,829-name registry. The exact lists matter to any rerun. `apps/common-lisp/test/ANSI.md` records the two protocols.

### Why

A return value alone can hide an incorrect mutation, leaked root frame or a missed error. I checked how existing tests observe these effects before selecting additional cases.

### What worked

`npm install --offline --ignore-scripts --no-audit --no-fund` linked 36 packages with no tracked changes. I read the gate policy, feature testing playbook, ticket guides, application code and reference fixtures.

### What didn't work

The lookup `ls ttmp/2026/12/14/CTK-CL-006*` reported `zsh:1: no matches found: ttmp/2026/12/14/CTK-CL-006*`. `find ttmp -type d -name 'CTK-CL-006*'` located the ticket on December 13.

### What I learned

Expanding twice, compiling Ex twice, and reading atom IDs against a different image would all undermine independent demands. State that belongs to execution must remain local to an instance.

### What was tricky to build

The integration spans parallel branches. We agreed on toolkit endpoint labels and the Mid strategy input before editing the language clients.

### What warrants a second pair of eyes

Check coverage by route and distinguish offline reference fixtures from fresh external comparisons.

### What should be done in the future

Run the affected workspace suites and checkpoint against the branch base.

### Code review instructions

Open the application tests above and inspect `.gate.d/10-suites-packages.ts`. Compare the fixtures with the corresponding generation path.

### Technical details

The pre-change gate minima per checks mode are 100 Scheme, 26 Elixir and 62 Common Lisp. The coordinator handles the combined tree and shared-target qualification.

## Step 2 — Expose direct and checked Scheme programs

The Scheme route now starts at the existing frontend graph. A request for direct code consumes the same expanded Core that L0 will check if the caller later asks for the checked program. Both produce independent Mid bundles. The frontend remains independently usable when the caller only wants to inspect expansion.

### Prompt Context

See Step 1. **Commit (code)** `755d17a` — scheme: share expansion across independently demanded direct and checked programs. Toolkit merge `a6b7e85` introduced the stage handles from `169fd9f`.

### What I did

- Added source, file, modules and expansion to `apps/scheme/src/nanopass/pipeline.ts`. Documented every stage with a static summary.
- Added `compiler` to `src/index.ts`. Both batch entry points now demand one named executable from the same definition.
- Wrote opposite-order, selective-replacement and ownership checks in `test/nanopass.test.ts`. The README shows a custom help callback.

### Why

A selector depending on both programs would lower both even when the caller wanted only direct execution. The graph lets these demands remain independent while reusing the same canonical binding objects.

### What worked

The earlier runtime request r6169 passed 78 items in six minutes, including the previous Scheme frontend on both CPU architectures. The merged toolkit exposes stable stage handles with help and labels.

### What didn't work

The exploratory command `rg -n '^  (set|node|stage|doc|help)' packages/toolkit/src/*graph*.ts` returned `zsh:1: no matches found: packages/toolkit/src/*graph*.ts`. I located the actual implementation in `packages/toolkit/src/stages.ts`.

### What I learned

Imported module text is read inside expansion. Replacing the dictionary should leave the main file reader cached. Source positions depend on the file name as well as the content.

### What was tricky to build

A mutable operator must be fetched before an operand reassigns the binding. The existing call planner proves which other operators are stable. I retained that policy and tested its observable result in both demand orders.

### What warrants a second pair of eyes

Check that direct lowering receives the initial expanded Core and the checked route uses exactly L3, with an independently owned Mid module.

### What should be done in the future

Collect the graph suite verdict and timed pressure observations in a later entry.

### Code review instructions

Read `git show 755d17a` starting with the two graph constructors. Check the new tests' run counters before and after changing `heap`, `file`, `source` and `modules`.

### Technical details

Graph help and endpoint discovery are passive. Changing heap policy invalidates only future Mid demands. An earlier runnable bundle still creates its own instance on each execution.


## Step 3 — Pair Common Lisp layouts and decoders with their own literals

While the shared Mid strategy work was underway, I moved the independent Lisp graph ahead of Elixir. Source resolution now has its own observable result. Building an output with symbol names no longer extends the literal list inside that result.

### Prompt Context

See Step 1. **Commit (code)** `3dc9fca` — common-lisp: expose resolution and layout without mutating cached literal images

### What I did

- Added `compiler` and `resolvedCompiler` in `apps/common-lisp/src/index.ts`. Both use `planLayout` and `emit`. Source compilation attaches the host observation codec to its raw program.
- Changed `Atoms.image` to append optional names and the lookup table to a private copy only when needed.
- Added tests in `test/compiler.test.ts` for a short result, an empty result, named entry changes, shared tails and a cons held by a special.

### Why

Typed callers already supply word-level forms. Translating them through a source printer would introduce different symbol and integer meanings. Separate inputs preserve each contract and still share the verified emitter.

### What worked

The existing decoder already memoized pairs and strings. A single decoder per observation lets a value and a special refer to the same copied host object.

### What didn't work

No edit or Git failure on this step. The new language tests were submitted together with the Elixir changes.

### What I learned

The table of symbol names is an output of image construction. It can be regenerated several times from one resolution, so appending it to the original literals causes unbounded growth when a caller invalidates lowering.

### What was tricky to build

The special region starts after the maximum result capacity, independently of the actual count. The test returns zero results and later one integer zero through the two entry domains. A second test rebuilds the program, invokes each copy twice and checks that older observations keep their data.

### What warrants a second pair of eyes

Check memory ownership when a caller obtains a DataView after growth. Verify `Atoms.text` computes its address from the selected output word array.

### What should be done in the future

Run the pinned ANSI registry and retain its verdict separately from the translated cases.

### Code review instructions

Start with `git show 3dc9fca` and trace `resolved -> layout -> raw -> mid` for source. For resolved input, `mid` already exposes raw values.

### Technical details

Source arguments use signed 63-bit integers encoded in i64. The typed route accepts signed i64 forms. Decoding an object requires memory from the producing invocation. A new observation creates fresh host identity maps.


## Step 4 — Reuse Ex, scope policies to their consumers and exercise public APIs

I integrated the shared stage, inlining and optimizer changes, then moved Elixir's Mid emitter behind a demand that consumes Ex. This also made two execution ownership issues clear. Public exports must come from the same definition group that governs Ex calls. A session adding host atoms must not mutate the cached compilation.

### Prompt Context

See Step 1. Additional user prompts (verbatim)

> so does "mid" play a special role as an IR in the compiler, or is it just an IR like any other that happens to be really fleshed out?

> alright, revise the docs accordingly, and then lets go

**Assistant interpretation** Use direct IR facilities when they fit, expose independent outputs and make composition and passive inspection visible in the design.

**Inferred user intent** Keep the toolkit's compiler grammar independent of particular languages, backends or intermediate representations.

**Commit (code)** `bd8bec9` — elixir: reuse Ex across lowering policies and isolate session atoms. The Mid API arrived through `556e331`, and the inliner safety fix through `e8b369f`.

### What I did

- Derived the export set while grouping Ex definitions. The same Ex bundle carries lifted dispatch information, a direct runner, the module and decision snapshots.
- Added the `ex`, `replacements` and `mid` stages in `apps/elixir/src/mid/lower.ts` and inputs for source, specialization, heap and Mid strategy. The CLI now requests the appropriate endpoint.
- Preserved root insertion and verification around configurable optimization. Removed the frontend scan that annotated functions containing direct tail calls once `bec7bdb` put the inlining restriction in Mid.
- Made each host session intern input atoms after the literal IDs in its own table.
- Added dynamic Ex help, an example extending the Scheme graph and a table of all four graph constructors to the ticket guide. Updated all three application READMEs with executable demands and ownership information.

### Why

The direct Ex route can already execute and expose decisions. An extra lowering stage would be unnecessary for it. At the same time the source visibility rules and lifted captures are part of the meaning of the Ex compilation, so a bare module cannot suffice for Mid. A single verified program generation stage owns all mutations by the selected Mid strategy.

### What worked

The new tests exercise the opposite choices for specialization, baseline root insertion, an observer on a custom optimizer, source replacement, private definitions and isolation across sessions. The three application typechecks passed in r6302. Fresh BEAM comparisons passed in local Gate r1.

### What didn't work

`git merge --no-edit 0fd11f6` reported `CONFLICT (content): Merge conflict in packages/mid/README.md`. Both branches appended independently useful sections. I retained both. `git diff --check` flagged `packages/mid/README.md:34: leftover conflict marker` until I removed the three-way merge ancestor line. A staged check also reported `ttmp/2026/12/14/CTK-MID-002--composable-mid-optimization-and-backend-preparation/log/02-mid-implementation-diary.md:129: new blank line at EOF.`. I left the other agent's diary untouched and checked the resolved package files.

### What I learned

The toolkit stage handle has enough information for endpoint labels, selection-aware help and run counts. A separate compiler registry in each language would duplicate it. The callback in `midStrategy(...).observe(...)` instead runs only when optimization occurs.

### What was tricky to build

The replacement set uses Ex value identity. A policy change must select a new set for the same Ex graph, while a source change requires a fresh graph and a matching set. A single dependency chain makes these choices explicit. Each new Mid program has its own runtime functions and atom IDs.

### What warrants a second pair of eyes

Verify that both direct and compiled calls use the same visibility rule. Inspect the negative error cases and the native session finalizers. Check that no frontend annotation is needed for a tail transfer.

### What should be done in the future

Review the workbench rendering against the same stage labels and the final combined Gate tree.

### Code review instructions

Start at `compiler` in `mid/lower.ts`, then inspect the CLI and tests. Follow the shared correction through `packages/mid/src/opt/inline.ts` and `packages/run/test/tail.test.ts`.

### Technical details

`npm run -s gate -- test --base 207a9bd --suites test/apps/scheme,test/apps/elixir,test/apps/common-lisp --no-supersede --detach` submitted r6201 for x64 and arm64. The related shared Mid type fixture was corrected independently in CTK-RUNTIME-001.


## Step 5 — Compare live references, repeated calls and demand costs

The migrated entry points passed both checks modes on uu and bling. I repeated the external comparisons through Gate on a host with the reference tools installed. I also separated the cost of requesting a program from the cost of executing it, using the timing allocation on uu. The resulting evidence is in this ticket's `sources/` directory.

### Prompt Context

See Steps 1 and 4. **Commit (code)** `bd5e8eb` — test(languages): capture BEAM and ANSI checks and add isolated graph timing protocol

### What I did

- Used the existing ticket configurations for live BEAM and the full SBCL registry. Version probes found SBCL 2.2.9.debian and confirmed Elixir 1.15.1 on Erlang/OTP 26 after explicit tool selection.
- Compared the current registry by name, status and first blocker with the CTK-CL-006 TSV using [the comparison script](../scripts/compare-reference.mjs).
- Added the local [timing override](../gate/55-language-costs.ts), launcher and graph workload. Measured regular and stress collection on the same reserved CPU. Unlinked all worktree-only suites after use.
- Requested `npm run -s gate -- wait r6201` to retain the [language receipt](../sources/apps.txt).

### Why

A fixed suite total can conceal losses. The named comparison exposes a previously working expression becoming blocked even when a different expression starts working. The run counters independently show that extra demands avoided repeated frontend work.

### What worked

- Distributed Gate r6201 passed 80 items in 8 minutes 30 seconds. Each host and checks mode passed 103 Scheme, 28 Elixir and 113 Common Lisp tests. Chibi verifies the complete 1,240-event sequence through the direct and checked Mid routes.
- Local Gate r1 passed the three external suites in 26 seconds. [BEAM and SBCL summary](../sources/reference-summary.json) records 33 Demo outcomes including six errors, six adapted Kernel examples and the closure equality results. SBCL compared 127 original expressions including the previous 24 translations. All 21,829 registry names retained their status and first blocker. 408 original verifications, 27 with assistance, one printed form and 21,393 refusals remain distinct.
- Isolated Gate r6315 passed on uu. [The ticket guide](../design-doc/01-moving-three-language-compilers-onto-shared-facilities.md) reports the execution medians and limitations. The direct Scheme pressure demand followed one 33.649 ms expansion, with four later builds sharing it. First direct lowering was 302.024 ms. Its immediate cached retrieval took 0.042 ms. The Ex fixture took 3.753 ms to compile. The four Mid demands reused it. The Lisp fixture resolved in 5.606 ms, computed layout in 0.249 ms and demanded Mid in 5.026 ms. These are single demand observations.

### What didn't work

`elixir --version` initially printed `No version is set for command elixir`. The explicit ASDF choices below matched the fixture revisions. `npm run -s gate -- status r6201` once reported `gate: ssh to manuel@uu.local failed (exit 255): ssh: connect to host uu.local port 22: Connection timed out`. The request continued, and a later status retrieval succeeded. A separate Mid fixture typecheck issue and its correction are recorded in CTK-RUNTIME-001.

### What I learned

The forced-collection Elixir walk took 0.286 ms median without specialization, slightly faster than its normal 0.333 ms. It has zero surviving heap data at a collection, a very small semispace and a different allocation check. The result cannot support a general prediction of collection cost. Public behavior and precise-root checks carry the correctness claim.

### What was tricky to build

I kept the graph inputs stable during repeated use. The shared Scheme graph reuses one expansion and one L3 for both heap policies. Each Elixir change of specialization computes its own replacement set without invalidating Ex. The WebAssembly module is instantiated before measuring calls. The Lisp batch includes its host codec. A stress Elixir session must overwrite discarded semispace contents even when the entire loop's temporary structures die early.

### What warrants a second pair of eyes

The ABBA order balances only the two heap modes within a policy. Scheme direct and checked builds and Elixir specializations run in a fixed sequence. Compare the individual samples with the timing core state before interpreting differences. Review the external comparisons separately from internal code-generation tests.

### What should be done in the future

Use the coordinator's integration verdict for the combined tree. A stable cross-route speed comparison would require balancing route order too. It is outside this correctness migration.

### Code review instructions

From the repository root after workspace installation, run these commands. For a long-running process use tmux. The local reference request requires the pinned tools and Gate's third-party cache or network access to populate it.

```sh
npm run -s gate -- link ttmp/2026/12/13/CTK-COVERAGE-001*/gate/74*
npm run -s gate -- link ttmp/2026/12/13/CTK-CL-003*/gate/75*
npm run -s gate -- link ttmp/2026/12/13/CTK-CL-004*/gate/76*
npm run -s gate -- link ttmp/2026/12/13/CTK-ELIXIR-001*/gate/49*
ASDF_ELIXIR_VERSION=1.15.1-otp-26 ASDF_ERLANG_VERSION=26.0.2 npm run -s gate -- test --here --base 207a9bd --suites live/elixir,cl/coverage,cl/source --no-supersede
npm run -s gate -- unlink 49-elixir.local.ts
npm run -s gate -- unlink 74-inventory.local.ts
npm run -s gate -- unlink 75-ansi-source.local.ts
npm run -s gate -- unlink 76-ansi.local.ts
```

The recorded comparison used `node ttmp/2026/12/14/CTK-LANG-001--migrate-scheme-elixir-and-common-lisp/scripts/compare-reference.mjs /home/manuel/.cache/ctk-gate/gated/local-jobs/7c173d-j{2,3,4}/log`. For a fresh run supply the new logs in the order live/elixir, cl/source, cl/coverage. The script compares metadata and does not redistribute upstream test bodies.

```sh
npm run -s gate -- link ttmp/2026/12/14/CTK-LANG-001--migrate-scheme-elixir-and-common-lisp/gate/55-language-costs.ts
OUT=ttmp/2026/12/14/CTK-LANG-001--migrate-scheme-elixir-and-common-lisp/sources tools/bench/uu.sh ctk-lang-001
npm run -s gate -- unlink 55-language-costs.local.ts
```

### Technical details

The [raw JSON lines](../sources/ctk-lang-001.jsonl) have 13 demand observations, 32 Scheme and Elixir timed invocations and one Lisp batch. Existing CTK-SCHEME-007 bounds and the Elixir allocation fixture fix the workload choices. [CPU 15 state](../sources/ctk-lang-001.state.txt) records a four-second command and a clock of 3,796 MHz before and 3,794 MHz after. I trimmed trailing whitespace in this state receipt. [Gate's timing transcript](../sources/timing.txt) shows request and queue time separately.
