---
Title: 'The user guide: outline and principles'
Ticket: CTK-034
Status: active
Topics: []
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
  - Path: tools/gate/docs/user-guide.md
    Note: the document this design overhauls, in place
  - Path: tools/gate/test/selfcontained.test.ts
    Note: checks every `user-guide.md §N` pointer in the gate's files against the guide's headings
ExternalSources: []
Summary: "Who the gate's user guide is for, the order of its chapters and why, what stays in the guide and what goes to the reference docs, and where each piece of the old guide goes."
LastUpdated: 2026-12-08T11:18:49.313438844-05:00
WhatFor: "Writing and reviewing the overhaul of tools/gate/docs/user-guide.md."
WhenToUse: "Before changing the guide's structure, or moving material between the gate's docs."
---

# The user guide: outline and principles

## 1. What this is

`tools/gate/docs/user-guide.md` is overhauled, in place, into a generic, textbook-style guide to the gate. This page
fixes the guide's reader, its principles, its chapter order, the split between the guide and the reference docs, and
where every piece of the old guide goes. It is written before the draft, and kept true while drafting.

## 2. The reader

A developer or a coding agent who has never seen the gate and will use it tomorrow, in this repository or in another
one that has a `.gate.d/`. They know git, Node, TypeScript and what a test suite is. They do not know this
repository's history, its machines, or why the gate is shaped as it is.

After reading they should be able to:

1. say what the gate is for and what problem it solves;
2. explain its model: suites, items, records, expectations, verdicts; events and the planner; the server, its hosts and
   executors; declared inputs; fingerprints, evidence and reuse;
3. work with it daily: what to run by hand, when to send `test` and when `checkpoint`, how to find out beforehand what
   an event runs (`plan`), how to wait for a verdict and read a failure, and what evidence "done" needs;
4. write good suites and add them, and build a task-specific gate setup for the work at hand without hesitating;
5. share the machines with others; run without the server;
6. find the reference for everything else.

## 3. Principles

- **Generic, not a history.** No ticket numbers, dates, pull request numbers or stories of what an agent or an
  experiment did. A rule is stated with its reason, not with the incident that taught it. The tickets keep the history.
- **Real output only.** Every command output in the guide was produced by running the command for this ticket (the
  diary records each). Long output is shortened with a marked `…`. Examples may use this repository's configuration
  and output, which is concrete and true, but no example depends on a past run being remembered.
- **The code is the authority.** Every command and option is checked against `--help` and `src/cli.ts`,
  `src/plan.ts`; every rule against the source that enforces it. A doc that disagrees is fixed; the diary lists each
  disagreement.
- **Textbook style** (the `textbook-authoring` skill): each chapter opens with what the reader will understand and why
  it matters, builds the model in prose before the commands, grounds it in real commands and output, uses a table or a
  small diagram where it does work prose cannot, uses no analogies, and ends with a short summary.
- **Overhaul, no new documents.** No new file under `tools/gate/` (the user: "i guess we already had a user guide, so i
  hope we're overhauling it, not creating more documents"). Reference-grade material leaves the guide only for an
  existing reference doc (`cli.md`, `config-api.md`, `scheduler.md`, `dashboard.md`, the README), or stays in the
  guide in a compact form. The ticket's design doc and diary are ticket records, not product docs.
- **No code changes.** The gate's code points into the guide by section number (`load.ts:46` §2 in a user-facing error,
  `verdict.ts:37` §5.3 in the verdict on a read outside the declared inputs, and §3, §3.2, §3.3, §4.2, §5 in comments),
  and `test/selfcontained.test.ts` checks that each exists. Editing those pointers would change files that are part of
  every suite's fingerprint (`inputs.ts` `HARNESS_FILES`) and the gate code `pr` compares with the server's
  (`src/code.ts`). So the guide keeps those section numbers, with those meanings.
- **A task-specific gate setup is normal.** The guide says plainly that a configuration is a TypeScript program and that
  building a setup for the work at hand is the intended way to use the gate (the user: "agents should not hesitate to
  create "task specific" gate setups / scripts to really benefit from its power and JS API and stochastic
  capabilities").

## 4. The chapters, and why in this order

The model comes first, because the commands only make sense against it; but chapter 1 ends with a short first session,
so a reader sees the whole loop before the parts. Chapters 2–5 keep the numbers and meanings the code points at. The
using chapters (8–12) come after the model, and the guide's opening tells a reader in a hurry to read 1 and 8 first.

| # | chapter | what the reader comes away with | fixed by the code |
|---|---|---|---|
| | opening | what the guide is, how to read it | |
| 1 | What the gate is for | the problem (many agents, shared machines, how much to test, whether a result can be trusted); the gate's three parts; a first session (`plan`, `test`, the verdict) | |
| 2 | A repository describes itself: `.gate.d/` | numbered scripts, how they compose (number = precedence only; imports by name; `g.join`), `config`; the smallest complete configuration (a two-workspace toy repository, every file shown) | §2 |
| 3 | Suites, items and records | the job contract (`GATED_ITEMS`, `GATED_RESULTS`, `ctk-records/2`, the lister); 3.2 how a suite reports; 3.3 verdicts: minimums, known failures; the ledger | §3, §3.2, §3.3 |
| 4 | Events and the planner | why events; 4.2 what a change reaches and how a row takes a suite (`own`, `reached`, `rest`; root files; inert paths; documents); this repository's events with real plans; `--suites`, `--engines`, `--also`; the every-suite rule | §4.2 |
| 5 | Declared inputs and enforcement | what a suite reads; the enforced run; 5.3 a read outside the declared inputs and its fix; limits | §5, §5.3 |
| 6 | Fingerprints, evidence and reuse | the fingerprint and its `?`; evidence, `shared`, `already proven`; the audit; what is never evidence | |
| 7 | The server, its hosts and executors | who does what (client plans and judges, server schedules, executors run); how work is ordered; supersession; failures; quiet timing; the server's gate code | |
| 8 | The working loop | the loop; which event when; size follows reach, not change size; `--base`; supersession; waiting (`wait`, `--detach`, a shell that returns early); reading a failure (`status` → `ledger` → `log` → `--job`); cancelling your own; what "done" needs | |
| 9 | Writing tests and suites | what makes a good suite (fine items, deterministic and fast, inputs as small as true, pinned data, minimum counts, known failures with reasons, cheap or milestone event); adding one (ticket script, `link`, `config`, `plan`, `--also`, `#gate/*`, `g.join`, moving into `.gate.d/`); a runner of your own | |
| 10 | Task-specific gate setups | a configuration is a program; a worked setup (a regression suite, a computed conformance subset, a join); data (`g.fetch`, `g.dataPins`); randomized testing (seeded suites, `g.campaign`, the `campaign` and `sweep` events, `campaigns`/`campaignItems`, a seed as the item, flaky results); timing families; proposals; the life cycle; where the line is | |
| 11 | Sharing the machines | one server for everyone; who sends what; what to keep off the shared hosts; looking without disturbing (`hosts`, `explain`, the dashboard); cancelling | |
| 12 | Without the server: `--here` | what it runs and what it does not keep; enforced or not; other architectures | |
| 13 | Troubleshooting | symptom → cause → fix, generic entries only | |
| 14 | Where to look next | which doc and which source file answers which question | |
| | Glossary | every term the guide defines, one line each, with its chapter | |

Why the toy repository stays: it is the only configuration small enough to show whole, and the only place a reader can
safely break a suite to see a failing verdict and a read outside the declared inputs. Its output is captured for real
with `--here` on the laptop. This repository's configuration is the larger example (real `plan`s, one real failing
request with its ledger and log).

## 5. The guide and the reference docs

| question | where |
|---|---|
| why a thing exists, when to use it, what it looks like in use | the guide |
| every command, option, exit code, output form | `cli.md` |
| every `g.*` function and field, defaults, checks | `config-api.md` |
| how gated orders, preempts, retries; the simulation | `scheduler.md` |
| the dashboard | `dashboard.md` |
| this repository's configuration (files, suites, hosts, runners) | the README |

The guide names the reference for anything it does not cover in full, by file and section.

## 6. Where each piece of the old guide goes

| old guide | goes to | notes |
|---|---|---|
| opening paragraph | guide, opening and ch. 1 | rewritten around the problem |
| §1 The model (six terms, the diagram) | guide ch. 1 (overview, diagram), terms defined where first used, glossary | |
| §2 Configuring from nothing (toy: runner, three scripts, `config`, `plan`, `test --here`, a failing run) | guide ch. 2 (files, `config`), ch. 3 (runner, pass and fail), ch. 4 (`plan`) | output re-captured; the toy's script path (a ticket's) is not named; the files are shown whole |
| §2.3 a load error | guide ch. 2, one example | the full table stays in `config-api.md` §2 |
| §3.1 the job contract | guide §3.1 | `config-api.md` cites "user guide §3.1": kept at that number |
| §3.2 report kinds | guide §3.2 | |
| §3.2 this repository's runners and their items | README, "This repository's configuration" | repository-specific reference |
| §3.3 verdicts, the ledger | guide §3.3 | the PR's ledger numbers dropped (history) |
| §4.1 why events (the story of three agents) | guide §4.1, as a principle | story dropped |
| §4.1.1 which event, when (and the agents' story) | guide ch. 8 | story dropped |
| §4.2 rows | guide §4.2 | with what a change reaches (`roots.ts` points here) |
| §4.3 this repository's events, the two rules, `--also` | guide §4.3, §4.4 | |
| §4.4 plans for real changes | guide §4.3, ch. 8 | re-captured |
| §4.5 integrate | guide §4.5, compact | the coordinator's; options in `cli.md` |
| §5.1–§5.3 declared inputs, enforcement, a read outside and the fix | guide §5.1–§5.3 | re-captured on the toy |
| §5.3 the list of undeclared reads the first enforced runs found | guide §5.3, as the kinds of reads to expect | the history dropped |
| §5.4 limits | guide §5.4 | |
| §6.1 the fingerprint | guide §6.1 compact; `scheduler.md` "Evidence across trees" has the full list | |
| §6.2 evidence and reuse, r126/r127 and r184 | guide §6.2 | the run numbers dropped |
| §6.3 the audit | guide §6.3 | r184's counts dropped |
| §7.1 where the server runs (ssh key, `restrict`) | guide ch. 7 compact; `scheduler.md` "Running it on uu and bling" | |
| §7.2 `server up/down`, state, "keeps whatever code runs" | `cli.md` "server" (already there); guide §7 one paragraph | the dated `pr` story dropped |
| §7.3 the commands, wait, supersession, `hosts`, `explain` | guide ch. 8 and ch. 11 | `hosts` output re-captured |
| §7.4 how the server orders work | guide ch. 7 compact; `scheduler.md` "How it decides" | |
| §7.5 a host goes away | guide ch. 7 compact; `scheduler.md` "What goes wrong" and "What is left" | the run's story dropped |
| §8 quiet timing (calibration story, neighbours output) | guide ch. 7 and ch. 10 (timing families); `cli.md` `timing` | the calibration's history stays in `.gate.d/01-hosts.ts`'s comment |
| §9 `.local` links | guide ch. 9 and ch. 10 | |
| §10 `--here` | guide ch. 12 | |
| §11 troubleshooting | guide ch. 13 | entries that are history ("Fixed in c9debee", "Fixed in 37410ff", the PR's 137-vs-139 story) dropped or rewritten as generic symptoms |

The other docs lose their history in the same pass: ticket references, dates, run and PR numbers in `cli.md`,
`config-api.md` (prose only; the generated field tables mirror `types.ts` and stay; the §11 example is tested
verbatim and stays), `scheduler.md`, `dashboard.md` and the README (its "History" section goes). Output that was
attributed to a past run is replaced by output captured for this ticket where a command can be run within the
ticket's limits, and otherwise kept without its attribution.

## 7. The task-specific chapter (ch. 10)

The user's addition asks for this as a real chapter. Its message: a configuration is a TypeScript program; building a
setup for the task at hand is normal. Its worked example is a real ticket script, linked and planned for this ticket
(`gate/45-task.ts`, `gate/95-task-checkpoint.ts`), with the plans' real output:

- a regression suite (one test file alone), a conformance subset computed in a loop over engines, joined to `test`;
- `--also` for the one that runs only on request;
- a fetch with a pin (a pinned fingerprint has no `?`; an unpinned one does);
- a campaign with seeded items and a runner, planned by the `campaign` event with `--seeds`, and run once at this
  task's checkpoints by an event replaced in a file numbered after `90-events.ts`;
- a seeded suite (a lister that prints seeds) as the way to run seeds while working, since agents send `test` and
  `checkpoint` and `--also` takes suites only;
- flaky results as the code has them: the scheduler can confirm a failure by running it again on another host (a pass
  then is `flaky`, never a pass and never evidence), but no client option asks for it; so determinism matters, and a
  seed as the item makes a failure reproducible by hand through the job contract;
- timing families: measured, not gated; one family only (a second breaks the `timing` event), so a task replaces it;
- proposals: a family nothing runs, for the simulation;
- the life cycle and the line (what a setup may change, what it must not do to pass).

## 8. Open points

- The guide's `test` PASS example comes from a request on this ticket's own tree (a documentation change reaches
  `test/tools/gate`); the final tree's evidence is a separate request.
- `AGENTS.md` does not name the guide's sections, so it needs no change; a one-line pointer to the guide is left to the
  coordinator.
