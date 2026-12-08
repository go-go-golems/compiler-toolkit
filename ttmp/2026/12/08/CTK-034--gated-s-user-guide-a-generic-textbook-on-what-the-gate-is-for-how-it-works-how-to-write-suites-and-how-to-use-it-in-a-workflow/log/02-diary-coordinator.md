---
Title: 'Diary: coordinator'
Ticket: CTK-034
Status: active
Topics: []
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-08T11:43:46.287517735-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: coordinator

The coordinator's diary for CTK-034: the brief, the review of the guide, the edits outside the guide, the PR. The author's work is in log/01.

## Step 1: The brief, the review, AGENTS.md, and the PR

The user asked for a generic user guide. I briefed an agent to overhaul `tools/gate/docs/user-guide.md` in place and reviewed the result. I reconciled one rule in AGENTS.md that the author left to me, then prepared the PR.

### Prompt Context
**User prompt (verbatim):** "you should write a "generic" user guide, in a textbook authoring style, so that a new developer or new agent learns what gate is for, how it works, how to write tests, where to look for proper reference and more info, and how to use it in its workflow. don't index it on our test runs and all that. Just make a good user guide documentation." Then: "and also how agents should not hesitate to create "task specific" gate setups / scripts to really benefit from its power and JS API and stochastic capabilities etc...", and "i guess we already had a user guide, so i hope we're overhauling it, not creating more documents".
**Assistant interpretation:** Rewrite the existing guide as a textbook for a newcomer, with a chapter on task-specific setups. No history, no new doc files.
**Inferred user intent:** Agents and developers learn to use the gate well from the docs, rather than from friction.
**Commit (code):** see below — "AGENTS.md: point at the gate's user guide; a timing request is a measurement, not a verdict event"

### What I did
- **Briefed the author (log/01)** with the user's words, then relayed the two follow-ups: the task-specific setups chapter, and no new documents. The original brief had allowed a new `docs/internals.md`; the second follow-up withdrew that.
- **Relayed nine topics** from the blind review of how agents used the gate, as plain guidance without stories:
  - a checkpoint only on a tree whose `test` passed;
  - "done" means a passing checkpoint on exactly the final tree;
  - `--suites` vs `--also`;
  - one `wait`, not polling;
  - the `g.fetch` contract;
  - listers run before fetches;
  - who sends `timing`;
  - what `hosts` is for;
  - reading a job that died before reporting.
- **Reviewed the result:**
  - 2,050 lines in 14 chapters and a glossary;
  - a grep for ticket ids, dates and agent letters in `tools/gate/README.md` and `docs/*.md` finds only timestamps inside real log output, plus two generated field descriptions in `config-api.md` that mirror `types.ts` comments (changing those would move the gate's code hash);
  - read the opening and chapter 1.
- **AGENTS.md:**
  - The gate bullet now points at the guide ("read chapters 1 and 8 before your first request").
  - The agents' rule became "No other verdict event … A `timing` request (`tools/bench/uu.sh`) is a measurement, not a verdict: send one when the work needs a number". The old "Nothing else" contradicted `.gate.d/90-events.ts` and AGENTS.md's own "Reported, not gated" rule.

### Why
The author flagged the AGENTS.md conflict (its report, point 8) and left it to the coordinator. AGENTS.md is the repository's policy, not the guide's.

### What worked
The guide carries no history, and its outputs were captured from real runs (the author's requests r1265, r1293 and r1297).

### What didn't work
N/A

### What I learned
N/A

### What was tricky to build
N/A

### What warrants a second pair of eyes
- The AGENTS.md wording on `timing` is a clarification of existing policy, not a new permission. Check that it reads that way.
- The guide is twice the old one's length. Its chapters 1 and 8 are the short path, as its introduction says.

### What should be done in the future
- CTK-035 (gate fixes) changes the output of several commands the guide shows. When it merges, the guide's examples for those commands are updated from its diary's list.

### Code review instructions
`AGENTS.md` (the gate section), then `tools/gate/docs/user-guide.md` chapters 1, 8 and 10.

### Technical details
N/A
