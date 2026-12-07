---
Title: 'Diary: gated in, and the planner'
Ticket: CTK-029
Status: active
Topics:
    - tooling
    - testing
    - ci
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-07T18:19:45.88517948-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: gated in, and the planner

## Step 1: The brief, the prototype unpacked, and a baseline

CTK-029 phases 1 and 2: bring the user's `gated` prototype into the monorepo as `tools/gated`, generate its
catalogue from `tools/gate/suites.ts`, and build the planner (`npm run gate -- plan EVENT`). The worktree is
`compiler-toolkit-wt/gated-a`, branch `ctk-029/gated-planner`, from main 6e334e7 plus the ticket's two commits
(6a396ec, 0210564). Another agent does phase 3 (per-item records in the runners) in parallel on
`ctk-029/item-records`; I don't touch the runners.

I read the design doc in full (§5, §6.1, §7 phases 1-2 and §8 are mine for these phases), the prototype's README and
scenario report in `reference/`, AGENTS.md ("Gates", "Refactors"), `tools/gate/{suites,hosts,select,gate,types}.ts`,
then unpacked the zip and read all of it before copying it in.

### Prompt Context
**User prompt (verbatim):**
- "we implemented a prototype version of a better scriptable / pluginable gate tool, in ~/Downloads/gated.zip and ~/Downloads/SCENARIOS.md . Look at it and tell me what you think."
- "create a new docmgr ticket + design doc for the new gated."
- "ok, do CTK-029"

(Relayed by the coordinating agent, whose brief scopes this agent to phases 1 and 2.)

**Assistant interpretation:** Phase 1: `tools/gated` as a private workspace, changed only for paths, imports, the
workspace entry and the tsconfig/test wiring; a catalogue generated from `SUITES` that the simulation reads (with a
test that every suite has a family), with an optional item lister per suite for phase 3 to plug into; the 23
scenarios holding on the real catalogue; a new scenario of the phase 4c day under the default policy and `TODAY`;
`test/tools/gated` in `suites.ts`. Phase 2: the planner as a library and as `npm run gate -- plan EVENT [--base REV]`,
the policy table per design §5 (deciding open question 1), its four rules, and the PRs of 2026-12-07 (#21, #22, #24,
#25, #26, #27) as test cases. Narrow testing: the package's tests, tools/gate's tests and the type check while
working; one `npm run gate -- affected --base origin/main` at the end. Commit, never push.
**Inferred user intent:** Make "how much is tested when" a policy in code that agents can't misread, so the
overtesting of 2026-12-07 (three full gates for one future PR) becomes impossible by construction, and get the
scheduler into the repository with numbers that come from the real suites rather than a transcription.
**Commit (code):** see Step 2.

### What I did
- `sha256sum ~/Downloads/gated.zip` → `84e6f13317b20734afa51635d5dd3f9f41d896d2db0df0e1b2dd04ebc40ecc24`, as the
  brief says. Unzipped into a fresh empty `/home/manuel/.claude/jobs/7781beb1/tmp/gated-unzip-a/` and read every
  file there; nothing was run from that directory.
- Copied `src/ sim/ test/ examples/ README.md package.json tsconfig.json` to `tools/gated/` (29 files). Left out
  `SCENARIOS.md`: it is `npm run report`'s output, and the ticket already keeps the as-received copy in
  `reference/02-prototype-SCENARIOS.md`.
- Root `package.json`: `"tools/gated"` after `"tools/gate"` in `workspaces`; `npm install` (no new dependency: the
  prototype's devDependencies are `@types/node 24.19.4` and `typescript 7.0.2`, the same pins as tools/gate). The
  lockfile gained only the workspace link. `.npmrc`'s min-release-age is untouched.
- Baseline, in the repository copy: `cd tools/gated && npm test` → `tests 55, pass 55, fail 0` (14 s): 25 core tests,
  23 scenarios plus the determinism test, the real-process and socket tests.

### Why
- The as-received code is committed first and unchanged, so every later change to it is a reviewable diff.

### What worked
- The prototype runs unchanged inside the monorepo on Node v24.18.0.

### What didn't work
N/A

### What I learned
- `tools/gate/suites.ts` has no Csmith suite: Csmith is CTK-011's ticket script (`apps/c/docs/testing.md`, "Csmith").
  The planner's "Csmith once at `pr`" needs the prototype's proposed `csmith` family.
- The prototype's units are finer than workspaces (`backend/a64`, `rw/zstd`, `c/realworld`). The repository's only
  declared inputs today are workspaces and their package.json dependencies (`select.ts`); finer ones are phase 6.
- Adding a workspace changes the root `package.json` and the lockfile, and `select.ts` treats any change outside the
  workspaces as reaching everything. The final `affected --base origin/main` will therefore select every suite unless
  restricted; to check with `--dry-run` at the end.

### What was tricky to build
N/A

### What warrants a second pair of eyes
N/A

### What should be done in the future
N/A

### Code review instructions
- `diff -r <unzip>/gated tools/gated` shows only `SCENARIOS.md` missing in the first commit.

### Technical details
- The zip's layout: `gated/{src,sim,test,examples}`, `package.json` (`@go-go-golems/ctk-gated`, private),
  `tsconfig.json` (includes `src sim test`).
