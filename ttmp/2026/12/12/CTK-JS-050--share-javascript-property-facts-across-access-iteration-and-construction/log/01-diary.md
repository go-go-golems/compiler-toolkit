---
Title: Diary
Ticket: CTK-JS-050
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Why the first experiment targets two absent-property reads."
LastUpdated: 2026-12-12T21:42:38.145181471-05:00
WhatFor: "Resume with the measured costs and unresolved questions."
WhenToUse: "Before starting implementation."
---

# Diary

## Step 1 — Preserve the evidence and decide where to resume

I opened one follow-up ticket at the end of the 048 work. I saved the mapping from bytecode offsets to feedback slots because the large trace archive is ignored by Git. A future checkout can now distinguish shared feedback slots from separate executions without repeating the captures.

### Prompt Context

**User prompt (verbatim)**

> ok, write up your current findings and ideas as a follow up ticket, so that can wrap it up for the day. We'll pick up from there next time.

**Assistant interpretation** Record findings, alternatives and the first experiment in one ticket. Stop before implementation.

**Inferred user intent** Resume the investigation without reconstructing the performance history or treating the proposed architecture as a settled choice.

**Commit (baseline)** `023ff0e` — CTK-JS-048: explain the remaining SSR work and close the child array investigation.

### What I did

Checked `git status -sb`, the 048 diary and `docmgr status --summary-only`. Created CTK-JS-050 with `docmgr ticket create`, then added a design document and diary. Read the 048 sites, edges, feedback and local Ignition records alongside `whole.ts`, `profile.ts`, `access.ts`, `maps.ts` and `ics.rtq`.

### Why

A frequently executed helper is evidence of cost. Its name alone cannot establish which path it took. The two reads of `type.prototype` deserve separate treatment from megamorphic sites.

### What worked

The 048 edge table counts 422,074 entries into `LoadICMiss` and exactly 422,074 calls from there to each of `UpdateLoadIC` and `GetProperty`. The saved five offsets map to three training slots. `renderElement` at 6 and 12 shares one slot with a single recorded map. `exports.createElement` at 11 and 22 shares one slot with both own and absent holders.

### What didn't work

With `T` set to the 048 ticket and `F=$T/scripts/work/replay`, the exploratory `python3 - "$T/sources" "$F/work"` lookup indexed every matching name with `p['functions'][a['fn']]['slots'][str(v['attrs']['slot'])]`. It reached an unrelated unrecorded slot and raised `KeyError: '311'`. The exact-site extraction used `python3 - "$T/sources" "$F/work" "$N/sources"` with `N` this ticket and selected only the five relevant offsets. It succeeded. No missing slot was treated as an absent property.

### What I learned

The recorder tracks holders independently of the bounded receiver list. Lack of a list can preclude static specialization while still leaving useful information for selecting a runtime policy.

### What was tricky to build

The two source reads of `props.ref` appear as three cost rows because one function is also inlined. The two reads of `type.prototype` share a profile slot but have different bytecode offsets. See the table in the design document.

### What warrants a second pair of eyes

Check the speculative and generic miss continuations separately. A receiver can acquire a property or inherit a getter after training. An assignment may call a setter even on a fresh destination.

### What should be done in the future

Start with the named-load experiment. Use its result to decide whether to generalize the existing map analysis or leave the change local. Proposed later work remains in this ticket.

### Code review instructions

Compare the short extract with 048's `feedback.json`, `sites.tsv` and `edges.tsv`. Read `LoadICMiss` before interpreting helper calls as full lookups.

### Technical details

The extract pairs the `get_named` label from the `ign` track in `capture/c/stages.json.gz` with `profile.json` at the captured function key and slot. Both original files are under `$F/work`. The original timings, generated-code hashes and profiler outputs remain under 048. No new workload was run.

### Handoff checks

`docmgr doctor --ticket CTK-JS-050 --stale-after 30` passed. The local link check resolved all 16 links in the initial ticket documents. Recomputing the selected rows from the saved TSV confirmed 1,426,600 calls and 428,262,064 inclusive instructions, 5.82% of the recorded total. The README points to the same handoff, design and tasks. Five investigation tasks remain open.

## Step 2 — Prepare the accumulated JS changes for review

The review spans 043 through 050, including the measured changes to the renderer and the open handoff. Production and test changes are confined to `apps/js`. The other files are ticket evidence and reports.

### Prompt Context

**User prompt (verbatim)**

> Now open a PR with what we have so far.

**Assistant interpretation** Publish the current branch for review against main. Leave 050 open.

**Inferred user intent** Give the coordinator a single reviewable change with its measurements and outstanding validation clearly identified.

### Evidence and commits

- `c5284c3` recorded the 050 handoff. `git fetch origin main` returned `dcc5c0a`. `git merge-tree --write-tree --name-only origin/main HEAD` completed without conflicts. No existing open PR matched the branch.
- `git diff --check origin/main...HEAD` passed. The largest new blob was 319,474 bytes. The 044 through 048 series, including 049 before 048, has the same recorded output at every measured revision.
- `npm run -s gate -- plan checkpoint --base origin/main` identified only the JS and dependent benchmark workspaces. The plan covered 13 items across the two hosts.

### Noteworthy decisions or failures

The first plan attempt printed `gate: spawnSync git EPERM`. The same read-only plan outside the sandbox succeeded. `ls .gate.d/*local*` produced `zsh:1: no matches found: .gate.d/*local*`. `find .gate.d -name '*.local.ts'` confirmed there were no local overrides.

### Remaining requirements and next action

Publish the branch and open the PR without merging. The coordinator owns the narrowed native checkpoint before merge. No new timing or gate request was sent.
