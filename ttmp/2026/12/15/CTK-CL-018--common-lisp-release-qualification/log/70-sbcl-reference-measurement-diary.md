---
Title: SBCL reference measurement diary
Ticket: CTK-CL-018
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/70-measuring-the-complete-pinned-rt-suite-on-sbcl.md
      Note: Reference protocol and measurement design
ExternalSources: []
Summary: Record the independent SBCL reference measurement for CTK-CL-018.
LastUpdated: 2026-12-16T02:04:59.839210484-05:00
WhatFor: Reproduce the original driver and investigate per-case outcomes.
WhenToUse: Read before using the reference ledger in a qualification decision.
---

# SBCL reference measurement diary

## Step 1 — Define the SBCL measurement and preserve the whole registration set

This work begins at `78c1745` in a separate worktree. The coordinator's extended guide at `d2416f2` describes the qualification goals and the current CTK registration protocol. I read that version before writing `reference/70-measuring-the-complete-pinned-rt-suite-on-sbcl.md`. The reference measurement has its own files under numbers 70 through 76. No production language code belongs to this branch.

### Prompt Context

**User prompt (verbatim)**

> ok, the goal is to create an industrial-grade lisp compiler. continue following the roadmap and for whatever tickets ahead of you Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
> As you then go trough the tickets and work (in parallel subagents or serially), before you start a ticket, make sure to flesh out the design document in full with all the gained new knowledge, and then start working on them, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each ticket is done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>
> Do add some "retrospective" tickets in there that are used to assess and refactor and tighten up things and take a step back, to stay in line with building a powerful reusable toolkit, using common lisp as a pressure point to make the thing coherent, elegant, reusable, consistent, around a set of sound core components.
>
> Leverage the fact that we can so easily define IRs and compiler passes and different approaches to be bold and not hesitate to run experiments and try different avenues.
>
>  Commit and push the bsidian vault when done (go-go-parc vault).

**User prompt (verbatim)**

> ok continue with the main work, this is good enough for now

> continue

**Assistant interpretation** Qualify an independent SBCL run of the pinned RT archive, distinguishing registration, reference outcomes and order-sensitive differences. The scope is measurement and analysis in CTK-CL-018.

**Inferred user intent** Establish exactly which programs ran and how to use their observations when judging an industrial Common Lisp implementation.

### What I did

- Checked the archive bytes and read `doit.lsp`, `gclload1.lsp`, `gclload2.lsp`, `rt.lsp`, the existing SBCL oracle, the CL-006 manifest and the original registrar.
- Revisited the host-effect review index. The debugger tests install hooks. ED and DRIBBLE are wrong-arity error checks. The environment chapter explicitly excludes DISASSEMBLE.ERROR.3 on SBCL.
- Read Gate's log retrieval code, which retains at most the last MiB and 5,000 lines for this interface. Designed an independent per-case record transport and a full-driver control.
- Prepared docmgr reference and diary files, keeping the shared index, roadmap and task ownership with the coordinator.

### Why

A count of passing names cannot expose a changed identity or an execution result affected by previous forms. Running all 21,829 names blindly would also disregard four disabled notes and two documented driver omissions.

### What worked

The archive digest matched `751860c5cc616b4868b94fd8288cbb168347e061cff747504355d03fe36635c9`. The manifest contains 21,823 pending, four disabled and two omitted entries. The fresh worktree installed 40 packages offline. Docmgr reported all checks passed.

### What didn't work

A pre-install check `ls -la node_modules` returned `ls: cannot access 'node_modules': No such file or directory`, as expected in the fresh worktree. npm warned `1 package has install scripts not yet covered by allowScripts` for esbuild. I did not grant a new script permission. A diagnostic `git ls-tree -r --name-only 78c1745 | grep -E '/CTK-CL-018--' | head -n42` emitted `grep: write error: Broken pipe` after the short selection filled. An exploratory Python source filter with `[[:alpha:]]` emitted `FutureWarning: Possible nested set at position 17`. It was not used as evidence of safety. The editor helper for the first document used a parameter named `text` and reported `TypeError: text is not a function` after writing the file. I renamed the helper parameter and verified the full 136 lines before adding the relations.

### What I learned

The original RT predicate compares multiple values and condition outcomes inside Lisp. Its failure report already contains the original form, expected results and actual printed diagnostics. Re-evaluating each failure to reconstruct those values would introduce extra effects.

### What was tricky to build

The qualification guide had progressed beyond the assigned base revision. I read it with `git show`, preserving the requested worktree lineage and the coordinator's ownership.

### What warrants a second pair of eyes

Review the decision to invoke RT's own DO-ENTRY with a private report stream and check that the separate stock-driver pass exercises the same eligibility rules. Review the process-level file write control before starting any complete run.

### What should be done in the future

Run a focused Gate pilot for write isolation and debugger-hook behavior, then execute the original suite and compare it with fresh replays.

### Code review instructions

Read sections 2 through 5 of the reference and compare each field with RT's definitions. The archive and common digest must match the independent CL-006 inventory before the runner publishes complete evidence.

### Technical details

```sh
git worktree add -b ctk-cl/018-sbcl /tmp/ctk-cl-018-sbcl 78c1745
git show d2416f2:ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/design-doc/01-qualifying-a-long-running-common-lisp-compiler-and-runtime.md
sha256sum /home/manuel/code/wesen/go-go-golems/_third_party/archives/ansi-test-b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b.tar.gz
tar -xOzf /home/manuel/code/wesen/go-go-golems/_third_party/archives/ansi-test-b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b.tar.gz ansi-test-b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b/rt.lsp | cat -n
npm ci --offline --no-audit --no-fund
docmgr doc add --ticket CTK-CL-018 --doc-type reference --title "Measuring the complete pinned RT suite on SBCL"
docmgr doc add --ticket CTK-CL-018 --doc-type log --title "SBCL reference measurement diary"
docmgr doc relate --doc ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/70-measuring-the-complete-pinned-rt-suite-on-sbcl.md --file-note '/tmp/ctk-cl-018-sbcl/ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/01-archive.mjs:Pinned and private archive extraction' --file-note '/tmp/ctk-cl-018-sbcl/ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/88-oracle.lisp:Prior SBCL printer measurement' --file-note '/tmp/ctk-cl-018-sbcl/ttmp/2026/12/13/CTK-CL-006--compile-common-lisp-strings-and-characters/sources/inventory.tsv:Independent manifest of 21,829 names' --file-note '/tmp/ctk-cl-018-sbcl/tools/gate/src/hostd.ts:Gate transport length constraints'
docmgr doc relate --doc ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/log/70-sbcl-reference-measurement-diary.md --file-note '/tmp/ctk-cl-018-sbcl/ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/70-measuring-the-complete-pinned-rt-suite-on-sbcl.md:Reference protocol and measurement design'
docmgr doctor --ticket CTK-CL-018
```

## Step 2 — Validate a disposable write root and the original debugger tests

The design committed in `d024f39` required positive and negative file controls before the complete archive could run. I used the temporary directory that `withArchive` already owns. The negative target is another disposable path created by this experiment.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Added `70-confine.c`, `70-runner.mjs` and a focused SBCL pilot. Registered `cl/sbcl-rt-pilot` with the existing Gate archive fetch. The C program restricts writes to the new process's current directory before starting SBCL.
- Kept standard input closed, used a fixed startup configuration and gave SBCL a private home and temporary directory. No host package installation or account change was needed.
- Corrected the diary editor's output target after inspection showed that the first step had been written to the equivalent ticket path in the CL-017 worktree. I moved those same bytes here. The design and diary header were already in `d024f39`.

### Why

A root check on the JavaScript caller alone cannot constrain a later SBCL OPEN. The original tests need real file creation and deletion. The kernel can enforce the boundary while preserving normal SBCL file operations inside that root.

### What worked

After correcting the compile-time UAPI names, remote Gate r8839 passed. The executable reported Landlock ABI 3, allowed the positive control and rejected the sibling with EACCES. SBCL `2.1.11.debian` on uu reported 21,829 registrations, 21,823 pending entries and no declared expected failures. Two standard debugger hook tests passed while the SBCL batch hook was dynamically absent. RT reported 5 expected and 6 actual for LOOP.1.40.

### What didn't work

An exploratory `ls .gate.d/*.local.ts` on an unlinked worktree returned `zsh:1: no matches found: .gate.d/*.local.ts`. The first Gate plan could not write its temporary index and reported `error: unable to create temporary file: Read-only file system`. I reran the same command with access to the repository's Git database. The first remote pilot r8837 then failed when cc reported `‘LANDLOCK_ACCESS_FS_TRUNCATE’ undeclared (first use in this function)` and `‘LANDLOCK_ACCESS_FS_REFER’ undeclared (first use in this function)`. The local Linux UAPI header gives bit positions 14 and 13 respectively. Checking the running kernel first lets the program select those exact rights.

### What I learned

The installed headers and running kernel have distinct versions. Testing a C name alone would have missed usable support on the worker. The older SBCL on uu also means a local 2.2.9 observation belongs in a separate profile.

### What was tricky to build

The worker's SBCL binary installs a batch debugger hook in script mode. The interpreter-specific hook can precede the standard hook tested by the suite. The pilot verified the dynamic binding with a normal return and wrong-arity hook.

### What warrants a second pair of eyes

The launcher controls ordinary filesystem modification for a reviewed archive. It does not sandbox arbitrary programs or hide the installed SBCL core. Review the startup options if the host changes.

### What should be done in the future

Use this exact startup path to run ordered RT observations and an independent stock-driver control.

### Code review instructions

Inspect both `70-*-log.txt.gz` reports and compare the real kernel ABI with `70-confine.c` and `70-runner.mjs`. The marker from the negative control must precede actual test execution.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/70-sbcl.ts
npm run -s gate -- plan test --base 1cc4a2c --suites cl/sbcl-rt-pilot
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 1cc4a2c --no-supersede --suites cl/sbcl-rt-pilot
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8837 cl/sbcl-rt-pilot@x64 --tail 135
rg '^#define LANDLOCK_ACCESS_FS_(REFER|TRUNCATE)' /usr/include/linux/landlock.h
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 1cc4a2c --no-supersede --suites cl/sbcl-rt-pilot
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8839 cl/sbcl-rt-pilot@x64 --tail 120
```

## Step 3 — Separate the full observer from the stock driver

After the successful pilot in `6c62f6c` I submitted two separate Gate jobs as r8841, tree `be85429aeaba6bf2`. Each job receives its own verified extraction and a fresh SBCL process. The request was running at this checkpoint.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Implemented `71-rt.lisp`. It records attached notes, flags and dispositions while matching the original ordered symbols against the CL-006 manifest, then calls RT in either ordered or stock mode.
- Implemented `71-measure.mjs` and `71-run.mjs`. The envelope stores all unabridged failure reports and the stock transcript in their respective measurements. The compressed frame follows the CL-017 image transport pattern.
- Added `71-ledger.py` to verify SHA-256, original order, dispositions, actual returns and per-name differences independently of the producer.

### Why

RT:DO-TESTS combines results into a summary. RT::DO-ENTRY takes a separate report stream while preserving the original comparison. Observing both paths makes a discrepancy in harness behavior detectable.

### What worked

The supplied archive helper, C write restriction and two startup profiles passed the invocation boundary. Both jobs entered the active set. I verified Python's gzip and strict base64 decoding with a two-byte round trip and found the existing CL-017 verification script using the same calls.

### What didn't work

No failures in this step.

### What I learned

Gate reads only the end of a completed job via `hostd.ts`. The previous one-line-per-result design would discard the first chapters. The producer checks that the compressed envelope fits the byte bound. The consumer independently verifies all bytes and all expected names.

### What was tricky to build

The observer checks the original enabled set against RT a second time after execution. In fresh replay mode the remaining pending entries include every unselected name. Only a successful selected name can disappear.

### What warrants a second pair of eyes

The standalone Python ledger parser has not yet consumed the two remote results. Review status membership separately from failure text. The two streams can differ in whitespace even when they describe identical Lisp outcomes.

### What should be done in the future

Retrieve both measurements, report the remaining differences and test a real cross-chapter dependency by admitting only the original filesystem prerequisite in a fresh experiment.

### Code review instructions

Compare the `stock` and `ordered` conditions in `71-rt.lisp` to rt.lsp lines 234–299 and 342–413. Check the transport limit in Gate's `hostd.ts`.

### Technical details

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 1cc4a2c --no-supersede --suites cl/sbcl-rt-ordered,cl/sbcl-rt-stock
python3 -c "import base64,gzip; print(gzip.decompress(base64.b64decode(base64.b64encode(gzip.compress(b'RT')),validate=True)))"
```
