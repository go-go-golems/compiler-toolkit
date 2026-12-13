---
Title: Diary
Ticket: CTK-JS-045
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Decisions, measurements, validation and publication history for CTK-JS-045.
LastUpdated: 2026-12-12T20:24:50.941536629-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — Establish the scope and prove the prefix

I started the three-ticket series at 61e0f96 on branch `ctk-js-045/ssr-construction`. The first optimization changes how a fresh literal is initialized. The captured IR in CTK-JS-044 already identifies every relevant definition by its original array value.

### Prompt Context

**User prompt (verbatim)** “ok, create all 3 tickets with design doc, and ten implement them, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)  .”

**Follow-ups (verbatim)** “you can use subagents if you want”

“after each ticket,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
 Commit and push the bsidian vault when done (go-go-parc vault).”

**Assistant interpretation** Design all three before implementing. Keep isolated compiler commits, verify changes cumulatively and publish a technical article per implementation.

**Inferred user intent** Reduce the measured SSR costs while keeping the compiler frontend composable and documenting reproducible decisions.

### What I did

Created 045, 046 and 047 with docmgr. Verified that the other branch containing 045 refers to CTK-045, a different ticket. Assigned the loop and construction work to separate agents with disjoint editing boundaries. Read the prior replay, source lowering, helper and GC layout. Checked the vault and its dated report convention.

### Why

Changing all keyed stores would affect assignments, holes and prototype lookup. The literal problem has a narrow proof using the original array and indices.

### What worked

The captured b111 block has all three writes and one unrelated named read. The runtime already initializes every packed tagged slot with undefined.

### What didn't work

`ls -d docs/*guide* packages/toolkit/docs/*guide*` reported `zsh:1: no matches found: docs/*guide*`. Used packages/toolkit/docs. `ls -ld node_modules apps/js/node_modules` found only the root workspace dependencies and reported `ls: cannot access 'apps/js/node_modules': No such file or directory`. The repository links dependencies from its root.

### What I learned

The allocation must precede the first named read. Moving it or its initialization past the read would complicate resumption for no measured benefit.

### What was tricky to build

A property read may invoke JavaScript. The plan allows it only with an unrelated receiver and maintains the ordinary evaluation path.

### What warrants a second pair of eyes

Check exact SSA identity and that no placeholder is omitted in a holey allocation.

### What should be done in the future

Run the focused test on the parent, implement the lowering, then compare one 200-render capture against 044.

### Code review instructions

Read design-doc/01 and apps/js/src/whole.ts near the literal helper and define_own_keyed.

### Technical details

The measured input is the 044 bundle with two training renders and 200 evaluation renders. Keep all large generated artifacts in ignored ticket work directories.

## Step 2 — Replace the second initialization and the generic writes

The same source produced three literal stores followed by three general definitions before the change. The new plan keeps the valid filler installed by AllocateJSArray. It emits each real value by calling JSStoreLiteralElement once at the original definition site.

### Prompt Context

See step 1. Design commits 2ef9273 and 24da35e cover all three tickets before implementation. The goal here is a local proof of the array's shape and privacy.

### What I did

- Added a focused test with a getter that allocates, then throws on the next call. Included an object identity check and a sparse literal. Used `gc: {interval: 1, verify: true}` to collect at every allocation.
- Implemented `packedInitializers` over Ign blocks and keyed its plan by original values. Left element-kind selection and allocation in the shared literal helper. An all-computed plan returns immediately after that allocation.
- Added ticket-local scripts to measure the committed frontend apart from other concurrent edits. Probed `git archive HEAD apps/js/package.json` into the ignored work directory first and verified the package name.

### Why

Waiting until a complete prefix is known rules out partial matches. A single proof at the Ign level works in the speculative and generic translations. Keeping a real tagged object avoids holding the backing store address across a getter.

### What worked

`batch bash "$A/scripts/03-focused.sh" 24da35e apps/js/test/literal-init.test.ts apps/js/src/whole.ts` passed the native differential and the TJS assertions. I then simplified the allocation code to share the existing element-kind choice. The benchmark and final check cover that revision.

### What didn't work

The sandbox's `batch true` probe failed with `OSError: [Errno 30] Read-only file system: '/run/user/1000/batch.start'`. The same probe succeeded through host execution. The deliberate baseline run `batch bash "$A/scripts/03-focused.sh" 24da35e apps/js/test/literal-init.test.ts` failed with `AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal`. Its actual list had the three additional JSDefineOwnKeyed calls. This is the regression the test detects.

### What I learned

A direct literal helper is already sufficiently precise. Changes in representation, shape or prototype never have to be guessed from the profile.

### What was tricky to build

The same Ign operation can produce multiple TJS versions. Tracking original definitions instead of feedback vector indices preserves their identity. The optimizer emits the getter once on the ordinary path and preserves its exception handling.

### What warrants a second pair of eyes

Review the prefix walk at an unrelated get_named, the single return before recursive boilerplate filling and the ordinary path for holes.

### What should be done in the future

Measure against CTK-JS-044, then write the full project report.

### Code review instructions

Compare `apps/js/test/literal-init.test.ts` with `packedInitializers` and the two translation sites in whole.ts.

### Technical details

The count script uses the existing nativeCalls profile and source origins from stages.ts on the exact JS-044 inputs. The archived frontend is temporary. Only the compact JSON belongs in sources.
