---
Title: Diary
Ticket: CTK-038
Status: active
Topics:
    - compiler
    - javascript
    - typescript
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Diary of CTK-038: studying the ctk-js handoff zip"
LastUpdated: 2026-12-08T17:12:02.203317671-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## 2026-12-08 - Step 1: the ticket, and studying the handoff

### The request

> create a new docmgr ticket, study ~/Downloads/ctk-js-handoff.zip and tell me what it is about, in your own words.

### What was done

1. Inspected the zip: `unzip -l ~/Downloads/ctk-js-handoff.zip` lists 13 entries, 956,850 bytes uncompressed: `README.md`,
   `ctk-js-milestone-1-spike.patch`, three documents under `docs/` and five PNGs under `docs/img/`. sha256 of the zip:
   `9b48af8b8a1a748be8de077301cc3533aea05c18973e5a700a615b45dec23c9c`.
2. Extracted it into an empty scratch directory and read the README in full, the milestone 1 guide (sections 1-4 in
   full, 5.6, 7.5-11), the tjs document (sections 1-2, 7-8, 10-11) and the rtq document (sections 1-4, 10-11). Looked at
   `docs/img/roadmap.png`.
3. Chose the ticket number. The handoff says "probably CTK-029". Listing ticket directories across every local branch
   (`git ls-tree` on `ttmp/2026/12/0{6,7,8}/`) and every worktree showed CTK-028 through CTK-037 in use, CTK-029 being
   gated. Created **CTK-038**:
   `docmgr ticket create-ticket --ticket CTK-038 --title "apps/js: a JavaScript engine in V8's shape on the toolkit; the ctk-js handoff (milestone 1 spike, tjs, rtq)" --topics compiler,javascript,typescript`.
4. Checked the patch without touching the working tree:
   - `git apply --numstat`: 54 files, +4577 -0; everything under `apps/js/` except `package-lock.json`.
   - `git apply --cached --check` against a temporary index read from each ref: applies cleanly to `6e334e7`, to
     `HEAD` (`36a6904`) and to `origin/main` (`7f56903`, after `git fetch`).
   - `git rev-list --count 6e334e7..origin/main` printed `243`.
   - `git ls-tree --name-only origin/main apps/` has no `apps/js`.
   - `node --version` on the laptop printed `v24.18.0`.
5. Copied the extracted handoff into `sources/ctk-js-handoff/` so the ticket doesn't depend on `~/Downloads`.
6. Wrote `analysis/01-what-the-ctk-js-handoff-is.md`: the handoff in my own words, the pipeline, tjs, rtq, the roadmap,
   what Phase A and Phase B ask for, and what was checked against the repository.

### What was not done

- The patch was not applied and its tests were not run. The user asked for a study, not for the work; the README's
  "Prompt to start Claude Code with" was read as content, not acted on.
- Nothing was committed.

### Things to decide before anyone starts Phase A

- The base: start from `6e334e7` as the README says and rebase later, or apply onto current `origin/main` and fix what
  243 commits of `packages/mid` and `packages/backend` changes broke. "Applies cleanly" only means the new files don't
  collide.
- Whether the handoff's "changes under `packages/` are out of scope" still holds once the patch is on current main.
- Where node v22.23.5 lives for captures (CI runs node 22; the laptop and gate hosts run node 24).

## Step 2: A worktree on origin/main, the spike committed as handed off, one drift fix, and node 22.23.5

The work starts from current `origin/main` (`7f56903`, PR #35), not from the handoff's base `6e334e7`. The pull request
lands on main, and 243 commits of drift are better found now and fixed in visible commits than in a rebase at the end.
The handoff's patch is committed unchanged first, so every later change is a reviewable diff against what was handed
off. On this base the type check failed on one field CTK-032 added; with it, the suite passes as the README predicts
for node 24 (42 pass, 7 skipped per mode), and under a freshly fetched node v22.23.5 all 49 pass in both modes, which
also proves the committed corpus listings equal fresh captures.

### Prompt Context
**User prompt (verbatim):** "Create a worktree, and then implement the ticket and do the work. commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)."
**Assistant interpretation:** Do the handoff's work order (Phase A: milestone 1; Phase B: rtq to a compiled first builtin) in a new worktree, with commits per task and an investigation-format diary in this ticket.
**Inferred user intent:** Land `apps/js` in the repository under its rules (tests in both modes, gate, diary), not just study it.
**Commit (code):** 01c2a51 — "apps/js: milestone 1 spike as handed off: import, interpret, compile integers through tjs; rtq library prototype"; 57df57a — "apps/js: the Wasm module shells name no tags (WasmModule gained tags in CTK-032)"

### What I did
- `git worktree add -b ctk-038/js /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/js origin/main`; moved the
  (uncommitted) CTK-038 ticket directory from the main checkout into the worktree.
- `git apply sources/ctk-js-handoff/ctk-js-milestone-1-spike.patch`, `npm install`, `npm test` in `apps/js`.
- Committed the patch and the ticket unchanged (01c2a51), then fixed the type error (57df57a).
- Read every source file and test of the spike in the guide's order (bytecodes → decode → listing → program → ir →
  runtime → translate → tjs → speculate → checks → lower → tier, native; rtq heap → lib → number).
- Wrote `scripts/01-fetch-node-22.23.5.sh`: nodejs.org's official v22.23.5 build into `~/.cache/ctk-js/`, checked
  against the sha256 of SHASUMS256.txt pinned in the script (x64 `cdeb8670…240f8`, arm64 `2babb9eb…e09`), and a check
  that its V8 is `12.4.254.21-node.57`. It prints the bin directory to put first on PATH.
- Ran `npm test` under that node.

### Why
- Base on `origin/main`: the README's `6e334e7` is 243 commits old; drift is cheapest to find at the start.
- Commit the patch before fixing it: the handoff asks for it, and the diff of every fix stays small and attributable.
- A ticket script for node 22, not `nvm install`: one reproducible, checksummed fetch (the repository's rule for
  third-party downloads), usable on the gate hosts too.

### What worked
- `git apply --check` was clean; `npm install` linked the new workspace (`package-lock.json` +22 lines).
- After the fix, `CTK_JS_CAPTURE=0 npm test` on node v24.18.0: `ℹ tests 49 / ℹ pass 42 / ℹ fail 0 / ℹ skipped 7` in
  both modes, the native x86-64 test included.
- Under node v22.23.5 (`PATH=~/.cache/ctk-js/node-v22.23.5-linux-x64/bin:$PATH npm test`): `# tests 49 / # pass 49 /
  # fail 0 / # skipped 0` in both modes.

### What didn't work
- The first `npm test` on origin/main failed in the type check:
  ```
  src/lower.ts(124,29): error TS2352: Conversion of type '{ types: …; customs: never[]; }' to type 'WasmModule' may be a mistake …
    Property 'tags' is missing in type '{ … }' but required in type 'WasmModule'.
  ```
  CTK-032 (Wasm exception handling) added `tags` to `WasmModule`. Fixed by adding `tags: []` to the shells in
  `lower.ts` and `rtq/lib.ts`. My first `sed` also added `tags: []` to `interpreterContext`'s `MidRuntime` object,
  which has no such field (`TS2353: Object literal may only specify known properties, and 'tags' does not exist in
  type 'MidRuntime & { dv: DataView<ArrayBufferLike>; }'`); removed that line.

### What I learned
- The gate's registry moved: `tools/gate/suites.ts`, which the handoff's task 9 names, no longer exists. Workspaces are
  registered in `.gate.d/10-suites-packages.ts` (the `TESTS` list), and every gated job runs *enforced*: a job that
  reads a file outside its declared inputs fails.
- Nothing else of the 243 commits broke the spike: mid, the backends and `apps/wasm`'s native host kept their APIs.
- The handoff's ticket number was stale (CTK-029 is gated); this is CTK-038 (Step 1).

### What was tricky to build
- Nothing yet; the drift was one field.

### What warrants a second pair of eyes
- `apps/js` depends on `@go-go-golems/ctk-wasm` (the app `apps/wasm`) for its native path (`buildHost`,
  `compileToSo`, `hostTarget`). App-to-app dependencies are unusual here; it should be named in the gate entry's
  inputs if the resolver does not follow it.

### What should be done in the future
- Phase A, guide §10.4 tasks 2-10, then tjs tasks 1-3 (next steps).

### Code review instructions
- `git show 57df57a` (two lines). Validation: `cd apps/js && npm test` (node 24: 42/7 skipped per mode); with
  `PATH=$(ttmp/.../scripts/01-fetch-node-22.23.5.sh):$PATH npm test`, 49/49.

### Technical details
- Worktree: `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/js`, branch `ctk-038/js` from `7f56903`.
- Under node 22 the test runner prints TAP (`# pass 49`), under node 24 the spec reporter (`ℹ pass 42`).
