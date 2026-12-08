---
Title: "Phase 7: the gate as a self-contained tool, configured by .gate.d"
Ticket: CTK-029
Status: active
Topics:
    - tooling
    - testing
    - ci
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - tools/gate/suites.ts
    - tools/gate/hosts.ts
    - tools/gate/events.ts
    - tools/gate/inputs.ts
    - tools/gate/select.ts
    - tools/gated/src/catalogue.ts
    - tools/gated/src/plan.ts
    - tools/gated/src/server.ts
ExternalSources: []
Summary: "tools/gate and tools/gated become one self-contained tool with no knowledge of this repository. A repository configures it with numbered .js/.ts scripts in .gate.d/. A worktree adds its own scripts by git-ignored *.local symlinks into its ticket's folder, made by `gate link`. This repository's setup moves into .gate.d/, and the legacy in-process runner is removed."
LastUpdated: 2026-12-08T00:00:00-05:00
WhatFor: "How the gate is configured per repository and per worktree, and where repository facts may live"
WhenToUse: "Before adding a suite, a host, an event or a campaign; before working on tools/gate or tools/gated"
---

# Phase 7: the gate as a self-contained tool, configured by `.gate.d`

**The user, 2026-12-08:**
- "yes ultimately i will want to make them a self contained tool. They should be able to load testing scripts from .gate.d/...js , and also .gate.d/worktrees/XXX/...js (so that worktree specific tests can be added) so that it's easy to configure the setup for a specific repository."
- "actually, make it so that the worktree specific overrides are symlinked as ....local.js (which is git ignored), and order of the files 01-... 02-... determines loadnig order. repeat back . they can be js or ts, really"
- "the symlink is not committed, and usually the files will be in a ttmp/... within the worktree, and thus kept in git, but "disabled" when merging back. gate link is nice."
- "ok, can we update ctk-029 then to overhaul that"
- Earlier: "we just need one PR for all of CTK-029 once it's all done". Phase 7 is part of that one PR.

The main design doc (`01-…`) covers phases 1-6. This document adds phase 7 and changes no earlier decision.

## 1. Summary

After phases 1-6, the gate's engine is generic but its boundary isn't. These are generic:
- the scheduler;
- the server;
- the executor;
- `agent.ts`;
- enforcement;
- records and verdicts.

But this repository's facts reach the core by direct imports, and in a few places by code:
- `tools/gated/src/catalogue.ts` imports `SUITES` from `../../gate/suites.ts`;
- the Csmith and timed-bench families are hard-coded;
- `plan.ts` special-cases Csmith;
- `inputs.ts` holds per-workspace exclusions and reads this repository's pin files;
- `select.ts` names `interp` and `rv32emu`.

The user's original prototype kept that boundary. Its engine had no repository knowledge, and its server loaded a config file by path (`--config`).

**Phase 7 restores the boundary and extends it:**
- **One self-contained tool.** `tools/gate` and `tools/gated` become one package, which imports nothing from the repository it tests.
- **A repository configures it with numbered scripts in `.gate.d/`.** These are JavaScript or TypeScript, loaded in the order of their number.
- **A worktree adds its own scripts** through git-ignored `*.local.js`/`*.local.ts` symlinks into its ticket's folder, made by `gate link`.
- **This repository's setup moves into `.gate.d/`.**
- **The legacy in-process runner is removed.**

## 2. The layout

```
.gate.d/
  01-hosts.ts              uu, bling, the laptop: cores, data, exclusive resources
  02-data.ts               data pins: wasi-libc, the spec archive, the real-world extractions
  10-suites-packages.ts    type-checks and package tests
  20-suites-wasm.ts        spec, bench
  30-suites-c.ts           corpora, libc-test, the real-world ladder
  40-suites-gb.ts          the Game Boy suites
  50-campaigns.ts          Csmith as a declared campaign; the timed bench
  60-inputs.ts             input rules per workspace (exclusions), on-request engines
  90-events.ts             the event table (test, checkpoint, pr, integrate, timing, sweep, campaign)
  55-eh-spec.local.ts  ->  ../ttmp/2026/12/08/CTK-0xx--…/gate/55-eh-spec.ts   (a worktree's override; git-ignored)
```

The file names and their split are illustrative. The rules are:

- **What gets loaded.** Every file in `.gate.d/` (not in subdirectories) whose name matches `NN-name.{js,ts,mjs,mts}` or `NN-name.local.{js,ts,mjs,mts}`, where `NN` is one or more digits.
- **The order.**
  - Files load by number, compared as numbers, so shared and `.local` files form one sequence.
  - A tie is broken by the rest of the name, alphabetically.
  - A later file builds on or overrides what earlier ones set.

  > **Note (CTK-033, 2026-12-08):** the number's role is narrowed by CTK-033 design-doc/01 §6.0 (D0, "How a
  > configuration is composed"). As built here, the order also decided whether a script could add a suite to an event
  > (only after the file that declares the event) and whether a ticket script's relative import of a shared helper
  > resolved; both tripped CTK-031's agents. From CTK-033 on, a suite joins an event with `g.join(event, take)` from a
  > file of any number (joins are applied after the last file), shared code is imported by name (`#gate/lib.ts`, a
  > subpath import of the repository's `package.json`), and the number only orders definitions of the same name
  > (`replace`, `remove`). The text above is kept as phase 7 designed it.
- **TypeScript needs no build step:** Node 22.18 or later strips types natively. Types for authors come from the tool's own exported declarations.
- **`.gitignore`:** `.gate.d/*.local.*`.

## 3. What a script contributes

Each script exports one default function. It receives the configuration so far and changes it through one small API. The repository's facts are expressed only through this API:

```ts
import type { GateConfig } from '@go-go-golems/ctk-gate';

export default (g: GateConfig) => {
  g.host({ name: 'uu', arch: 'x64', cores: 12, data: […], exclusive: { timing: 1, 'board:p4': 1 }, ssh: 'uu.local' });
  g.suite({ name: 'spec/native', workspaces: ['apps/wasm'], argv: […], list: […], expect: {…}, inputs: {…}, data: […] });
  g.campaign({ name: 'csmith', reaches: ['apps/c'], argv: […], seeds: 440, items: 'seeds' });
  g.timing({ name: 'bench/timed', argv: […], declare: {…} });
  g.inputRule('apps/c', ['!corpus/**']);
  g.dataPins(() => readPinsFromManifests(g.root));   // a provider the repository supplies
  g.onRequest(['interp', 'rv32emu']);
  g.event('checkpoint', {…});

  // overriding by name, in a later file
  g.suite.replace('spec/native', s => ({ ...s, expect: {…} }));
  g.suite.remove('gb/image-check');
};
```

**What everything becomes:**
- **Suites,** hosts, events, campaigns, timing families, input rules, data pins and on-request engines are all declared, none imported.
- **Csmith** becomes one campaign among possibly several. The planner's rule "a campaign once at `pr` when the change reaches its workspaces" applies to every campaign, not to Csmith by name.
- **The data-pin provider** is code the repository supplies. The tool calls it and doesn't know where pins live.

**What the API checks:**
- unknown keys;
- a suite with no inputs (unless marked `unenforced` with a reason);
- an event table that breaks the planner's rules, such as a row below `pr` that selects every suite.

## 4. Worktree overrides: `.local` symlinks into the ticket's folder

**Where the files live.** A worktree's own gate scripts live in its ticket's folder, e.g. `ttmp/2026/12/08/CTK-0xx--…/gate/55-eh-spec.ts`. They're committed with the ticket, so they're kept in git, reviewable, and travel with the branch.

**How they're switched on.** A symlink in `.gate.d/` named `55-eh-spec.local.ts` points at the file. The symlink is git-ignored and never committed.

**Merging back disables them.** The ticket's files reach main, but no symlink does, so main's gate loads only the shared files. To keep an override for good, move it into `.gate.d/` as a regular numbered file, in the same PR or a later one.

**Commands:**

| command | what it does |
|---|---|
| `npm run gate -- link FILE…` or `link TICKET_DIR` | makes a `.local` symlink for each file, named by its number and name. A directory means its `gate/*.{js,ts}`. It refuses a name that is already taken. |
| `npm run gate -- unlink [NAME…]` | removes `.local` symlinks: the named ones, or all of them |
| `npm run gate -- config` | lists the files loaded, in order, each marked shared or `.local` with its target, and the resulting suites, hosts, events and campaigns, each marked with the file that last set it |

`plan`, `test`, `checkpoint` and `pr` print the loaded files in their first lines, so an override never acts silently.

**Phase 6's rule still holds.** No workspace's code reads `ttmp/` (`check/ticket-references`). The gate's own loader follows a symlink the user made, and nothing in a workspace names the ticket's path.

## 5. What gated's server sees

The server runs jobs in a copy of the tree on uu and bling, and a git-ignored symlink isn't in that copy. So:

- **The client resolves the configuration before submitting.**
  - It reads `.gate.d/` in the worktree, following `.local` links.
  - It sends the content of every loaded file with the request, as `{ name, local: boolean, sha256, text }`.
  - The server and executors load the configuration from that content, never from their copy's `.gate.d/`.
- **The configuration enters fingerprints:**
  - the configuration as a whole for every demand;
  - a suite's own definition for that suite.

  A request with a `.local` override therefore never shares results with one without it.
- **Tracked `.gate.d/` files are inputs like any other file:** a change to `30-suites-c.ts` reaches the suites it defines.

## 6. The self-contained package

**The package.** `tools/gate` and `tools/gated` merge into one workspace, e.g. `tools/gate`, published as `@go-go-golems/ctk-gate`. It exports:
- the `gate` command;
- the config API's types;
- the scheduler, server and executor.

**What it may import:** Node's standard library and its own files. Nothing under `apps/`, `packages/` or `ttmp/`. A test enforces this by scanning its imports.

**Proving it is generic:** a test runs the tool end to end on a toy repository, with its own `.gate.d/`, two workspaces and a fake runner. It covers:
- `plan` for each event;
- a local run;
- a `.local` override linked and unlinked;
- a submission to an in-process server.

**The repository's root `package.json`:** `"gate": "node tools/gate/bin/gate.ts"` or the package's bin, with the config found by walking up to the nearest `.gate.d/`.

## 7. Migrating this repository

- **Moving code into `.gate.d/`:**

  | today | goes to |
  |---|---|
  | `tools/gate/suites.ts`, `hosts.ts`, `events.ts` | `.gate.d/` |
  | the Csmith and timed-bench families (`catalogue.ts`) | `50-campaigns.ts` |
  | per-workspace exclusions and pin readers (`inputs.ts`) | `02-data.ts` and `60-inputs.ts` |
  | `ON_REQUEST` (`select.ts`) | `60-inputs.ts` |
  | Csmith's special case in `plan.ts` | removed; the general campaign rule replaces it |

- **Nothing about what runs may change.** For each of the six PR fixtures of 2026-12-07 and phase 6's single-file cases, `plan` must give the same demands before and after the move. A test compares them.
- **Removing the legacy runner:**
  - delete the old in-process driver (`--local`, the `affected`/`full`/`quick` tiers' own scheduling);
  - `npm run gate -- EVENT` is the only way in;
  - a local run, for the laptop or CI, goes through the same planner and executor with an in-process scheduler, not a second code path.
- **The docs:** AGENTS.md, `tools/uu/README.md` and the gate's README describe `.gate.d/`, `gate link` and `gate config`.

## 8. Tests

- **The toy repository's end-to-end test** (§6).
- **Loader tests:**
  - numeric order and ties;
  - `.js` and `.ts`;
  - `.local` symlinks;
  - a file that isn't loaded (wrong name, a subdirectory);
  - an override that replaces and removes by name;
  - an unknown key;
  - an event table that breaks a rule.
- **Same plans before and after the move** (§7).
- **The server receives the configuration with the request:** a `.local` override changes a fingerprint, and the executor uses the sent configuration, not its copy's.
- **The import scan** (§6).
- **The gate's own scenarios and unit tests,** unchanged in what they check.

## 9. Decisions (were open questions)

1. **The package's name and place:** it stays at `tools/gate`; `tools/gated` merged into it as one workspace,
   `@go-go-golems/ctk-gate` (decided 2026-12-08, the coordinator's brief).
2. **What `link` takes:** any file inside the worktree (a directory: its `gate/` files); a file outside it is refused,
   and so is a name already in `.gate.d/`.
3. **`.local` files at `pr` and `integrate`:** the planner refuses a configuration that loads any `.local` file, so a
   pull request's gate is always the tracked configuration (main's plus the branch's committed `.gate.d/` changes). At
   `test` and `checkpoint` a `.local` file may change or remove anything.

## 10. As built (CTK-029 phase 7, log/06)

What was built differs from §1-§8 where the work showed a better way; each difference and why:

- **The server never runs configuration code** (§5 had the server load the configuration from the sent files). The
  client loads `.gate.d/`, and each demand carries what its job needs, resolved: `run: {tool, suite, inputs, fetch}`
  (the suite's definition, its declared inputs as globs, the commands that fetch its data, and where the gate is in the
  tree). The executor starts that tree's `<tool>/agent.ts --job`; job.ts runs from the job file; the server lists items
  with the sent suite definitions. The request carries the configuration's identity (`config: {hash, files: [{name,
  local, sha256}]}`), which the server logs. Why: the server is shared by every worktree, so a worktree's script
  (`.local` or a branch's change) must never run there, and the result is the same: the executors run what the client
  planned, never their copy's `.gate.d/`. Hosts and the server's own settings reach uu and bling as `deploy.json`,
  written by `server up` from the client's configuration.
- **Fingerprints** (`ctk-inputs/4`): the declared files, the suite's definition, the harness (`HARNESS_FILES` relative
  to where the gate is in the tree), plus two lines the caller adds: the jobs' environment on the hosts of the
  architecture, and the hash of the `.local` files when there are any. The configuration as a whole is not in every
  fingerprint (§5 said it would be): a suite's definition is, and a tracked `.gate.d/` change reaches the suites it
  declared through selection (each family knows the files that declared or touched it; a non-numbered helper such as
  `lib.ts` reaches everything). Putting the whole configuration in every fingerprint would make a change to one
  suite's minimum rerun every suite, with no change to any job's work.
- **The event table's rules** are the tool's, not this repository's: config.ts no longer refuses `mayTakeEverything`
  for `test`, `checkpoint` and `timing` by name (a two-suite repository's `test` may take both); this repository's
  `90-events.ts` sets it false for them, and the planner refuses a plan that takes every suite without it.
- **A local run** is `npm run gate -- EVENT --here`: the planner, `Remote` (the server's scheduler driver) and
  `Hostd` (the executor) joined in-process, the worktree as the tree (no upload), the state in a temporary directory.
  The toy repository's test covers it; the in-process socket server keeps its own test (server.test.ts).
- **Layout of this repository's `.gate.d/`:** `01-hosts.ts`, `02-data.ts` (pins, the spec fetch, `ttmp/` inert),
  `10-suites-packages.ts`, `20-suites-wasm.ts`, `30-suites-c.ts`, `35-suites-bench.ts`, `36-suites-realworld.ts`,
  `40-suites-gb.ts`, `50-campaigns.ts`, `60-inputs.ts`, `90-events.ts`, the helper `lib.ts`, and a `tsconfig.json`
  that type-checks them against the package's types.
- **Same plans:** every family and all 133 plans (the nine PR cases of 2026-12-07 and phase 6's ten single files, × 7
  events) equal the snapshot taken before the move, except tools/gated's families (merged), the npm workspace list
  without tools/gated, and tools/gate's and check/ticket-references' inputs and definitions (picked in the same places
  with the same strength). `tools/gate/test/same-plans.test.ts`.
