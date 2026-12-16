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

## Step 4 — Measure all eligible entries while retaining the interrupted case

The original ordered job on local tree `bcf8ac283b3cdcf1` stopped making progress at `START COPY-SEQ.19`. The earlier CL-014A investigation had reported the same reference operation. Instead of deleting the entry from the test set I used RT's public continuation mechanism. The revised jobs preserve the entry and mark it as interrupted. Commit `08b015c` remains the initial observation implementation.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Ran four fresh SBCL processes in r9048. The only difference between the two sequences was the original ENSURE-DIRECTORIES-EXIST.8 case. Repeated the pair in the opposite order.
- Verified a timer on the same SBCL test thread with COPY-SEQ.18, .19 and .20. The helper only interrupts the repeated observation of COPY-SEQ.19, with a five-second interval from CL-014A's complete registration cost. It calls RT:CONTINUE-TESTING. The pending bit stays true. No synthetic Lisp result or assertion replaces the missing answer.
- Ran both complete registry paths with the observer in place. Each job read the validated archive and the manifest afresh. The ordered path used RT::DO-ENTRY, the stock path used RT:DO-TESTS. Both used the same interruption policy. I also ran these jobs on the local SBCL release to expose package-version sensitivity.
- Preserved the original Gate frames as compressed logs and decoded the exact RT failures. Added `73-compare.py` to join a single CTK profile to the primary SBCL reference while preserving all disabled, omitted and unobserved entries.
- Submitted the independent discrepancy replays as r9080. Each selected test runs first in its own freshly registered process. The printer's 66 failures account for most of the diagnostic volume, so the printer has its own job. The other 80 primary discrepancies include the interrupted case. I also included the three extra identities found on the other SBCL release.

### Why

A stalled reference cannot prove either a system failure or a correct return packet. Continuing through RT itself preserves both the original disabled cases and the original comparison for every other entry. A comparison across releases checks how much depends on the chosen reference.

### What worked

The three-form local probe on `f6680c69b36e30dc` and remote j9068 left COPY-SEQ.19 pending and returned COPY-SEQ.18 and .20. Both complete paths agreed on all 21,829 name dispositions in each profile.

- On uu, r9067 tree `50d98373278a11c8` passed all three collection demands. SBCL 2.1.11.debian attempted 21,823 eligible entries with 21,677 successes, 145 mismatches and one interruption. No expected-failure flags were set. Four OPEN cases were disabled by the archive and two loader cases were omitted.
- Locally, tree `ee8814b80e1fcd8b` used SBCL 2.2.9.debian. Its two jobs agreed on 21,674 successes, 148 mismatches and the same interruption. The three additional names are SYMBOL-FUNCTION.ERROR.5, NSTRING-UPCASE.11 and NSTRING-DOWNCASE.11.
- In r9048, four consumers failed twice without the directory prerequisite and passed twice with it. The observed file existence after each process agreed with that intervention.
- The primary ordered frame contained 2,715,608 bytes of JSON. The encoded payload in the Gate log was 494,864 bytes. The stock control packet was 585,348 bytes in the log. Both SHA-256 checks matched after decompression.

### What didn't work

The initial unguarded local job on `bcf8ac283b3cdcf1` was still on COPY-SEQ.19 after several minutes. Its last marker was `START COPY-SEQ.19`. The original r8841 and local jobs remain open until the outer scheduler deadlines. A diagnostic `git log --oneline --all -- ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/*sequences*.tsv` hit `zsh:1: no matches found: ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/*sequences*.tsv` because those files were absent at the worktree base. I reviewed the historical CL-014A sequence scripts directly. The first `git diff --cached --check` reported `71-discrepancies.tsv:31: trailing whitespace.` because the timeout has no diagnostic. I used a dash in the digest column for that row.

### What I learned

Failure diagnostics can be bigger than Gate's entire tail budget. The single PRINT.BACKQUOTE.RANDOM.14 report occupies 1,338,208 UTF-8 bytes on uu. The printout is preserved exactly in the compressed failure JSON. Shortening that output would remove part of the mismatching form or packet.

### What was tricky to build

A naive condition around evaluation would also intercept RT's own error-handling cases. The timer checks the live RT name and dynamic in-test state, uses the test thread, and delegates the nonlocal exit to RT. The only exceptional outcome is the timed-out entry. The count of pending tests includes it.

### What warrants a second pair of eyes

The primary and secondary observations differ by host as well as by SBCL version. They show a reproducible difference under those profiles, without attributing it solely to an SBCL code change. A CTK case and SBCL case can both fail for different reasons. Inspect the packets before interpreting the comparison.

### What should be done in the future

Keep the early deadline failures separate. Validate the new fresh replays and investigate any changed disposition. Preserve all observed discrepancies, including those carrying notes about known implementation choices.

### Code review instructions

Start with `71-ledger.txt` and `71-discrepancies.tsv`. Reproduce the digest checks with `71-ledger.py`. Inspect `74-interrupt.lisp` against rt.lsp's CONTINUE-TESTING, then compare `72-effect-records.json` and `73-profile-comparison.txt`.

### Technical details

```sh
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --suites cl/sbcl-rt-ordered
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 1cc4a2c --no-supersede --suites cl/sbcl-rt-effects
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9048 cl/sbcl-rt-effects@x64 --tail 170
python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/72-inspect.py ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/72-effects-log.txt.gz --save 72-effect-records > ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/72-effects-summary.txt
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --suites cl/sbcl-rt-interrupt
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --suites cl/sbcl-rt-ordered,cl/sbcl-rt-stock
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 1cc4a2c --no-supersede --suites cl/sbcl-rt-interrupt,cl/sbcl-rt-ordered,cl/sbcl-rt-stock
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9067 cl/sbcl-rt-interrupt@x64 --tail 40
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9067 cl/sbcl-rt-ordered@x64 --tail 60
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9067 cl/sbcl-rt-stock@x64 --tail 65
python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/71-ledger.py /home/manuel/.cache/ctk-gate/gated/local-jobs/57198e-j2/log /home/manuel/.cache/ctk-gate/gated/local-jobs/57198e-j3/log
python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/71-ledger.py ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/74-local-ordered.txt.gz ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/74-local-stock.txt.gz > ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/74-local-ledger.txt
python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/71-ledger.py ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/74-ordered-log.txt.gz ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/74-stock-log.txt.gz --compare ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/74-local-ordered.txt.gz --save > ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/71-ledger.txt
for cohort in 04-language 06-types 88-context-vm 88-context-native; do python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/73-compare.py ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/$cohort.tsv || exit 1; done > ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/73-profile-comparison.txt
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 1cc4a2c --no-supersede --suites cl/sbcl-rt-fresh-printer,cl/sbcl-rt-fresh-other
docmgr doctor --ticket CTK-CL-018
```

## Step 5 — Compare 149 isolated worlds and preserve the original unbounded attempts

Commit `8fa375f` retained the complete ordered and stock reference. I used the ordered result to choose every failure and the interrupted name for a fresh run, plus the three names that differed across the two SBCL versions. Each replay had a private filesystem and a new SBCL process with all 21,829 definitions registered.

### Prompt Context

Continuing the request in Step 1.

### What I did

I extracted the two r9080 packets, verified the compressed records, order digest, all flags, selected identities and original dispositions, then joined the 149 single-entry results to the ordered run. I kept all original printouts. I added a separate classification of the changed bytes and designed two history controls. I also retained the first unbounded local and remote attempts, including the local scheduler's failed retry.

### Why

A test can remain a mismatch while returning a different list or printing different randomized arguments. Reading only RT's status bit would hide the second observation. Conversely, changes in a printed object identifier alone are weak evidence of different behavior.

### What worked

Both r9080 jobs on `bc360bd6aaca78df` passed their observation protocol. All 149 statuses agreed with the ordered run. There were 145 mismatches, one interruption at COPY-SEQ.19 and three passing controls. Exactly 61 mismatch reports were identical, 69 differed only in hexadecimal object tokens and one differed only in a temporary job path. The 14 others include an uninterned name, nine randomized backquote tests, three randomized float-formatting tests and APROPOS-LIST.ERROR.2. The fresh diagnostics contain 1,660,916 UTF-8 bytes. The script prints its checksums in `75-fresh-summary.txt`. I changed the summary printing of `71-ledger.py` to be optional when called on each single case and verified that saving the primary ledger still produced the same output.

### What didn't work

The first ordered and stock jobs j8842 and j8843 hit the 30-minute scheduler deadline. The log query said `r8841: no item that has an outcome failed`. The job-specific query returned `gate: j8842 is not a job of r8841: log shows the jobs whose outcomes r8841 has (none yet)`. The first query of the still-running printer replay likewise returned `r9080: no item that has an outcome failed`. I fetched the complete frame once its job settled. A minimal Gate DB query returned `sbcl_probe` with value 1. A query restricted to request r8841 and its tree showed `stop_reason=timeout` for both original attempts. At the coordinator's direction I cancelled that request after saving those records. Its automatic duplicate retries j9083 and j9084 ended with `stop_reason=unneeded`. The cancelled request carries no conformance verdict.

The first local job f22701-j2 reached `START COPY-SEQ.19` and stayed there through the deadline. Gate automatically prepared f22701-j3 from the live worktree under the original declaration, which predated the new timer file. The result was `Couldn't load` the path ending `scripts/74-interrupt.lisp`, `file does not exist.` and `read outside its inputs: ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/74-interrupt.lisp`. That attempt ran zero cases. Both later successful profiles used the driver and declaration together. The local job records and retained logs show the difference.

The first `git diff --cached --check` reported `sources/71-local-attempts.txt:7: trailing whitespace.` The retry's absent marker now prints a dash. Three incidental diagnostics were `cmp: EOF on - after byte 1392, line 24` when I first compared stdout without the original `--save` option, `zsh:1: no matches found: /tmp/ctk-rt-*/.reference/flags` when checking scratch location, and `grep: write error: Broken pipe` from an early-closing source preview. The proper comparison includes `--save`, Gate puts temporary files beneath each job's own `tmp/` and the next source previews consume the whole stream.

### What I learned

The scheduler's stop reason and the agent's own timeout flag are distinct fields. The two scheduler deadlines have `timed_out=0` and `stop_reason=timeout`. The remote Gate log API only gives access to jobs with reported outcomes. The local job log establishes the last observed name directly. I kept the evidence for those two facts separate.

### What was tricky to build

The earlier committed manifest used a dash for the missing diagnostic digest of the interrupted case. The submitted r9080 tree had an empty final field before that whitespace correction. The selection reads only name and chapter. The independent comparer recomputes the expected list from the protected ordered frame and verifies each name. I probed the token matching against digit and letter patterns in the original reader case, including a one-letter negative control.

### What warrants a second pair of eyes

Inspect the stored raw reports before interpreting the classification. The classification is a statement about displayed tokens and cannot prove two arbitrary Lisp objects equal. A local retry can reread an edited worktree with stale declared inputs. Use an unchanged checkout for local long-running jobs.

### What should be done in the future

Complete the targeted predecessor trials in r9118. Compare both occurrences of each condition and look for differences in the printed argument and membership lists.

### Code review instructions

Reproduce `75-fresh-comparison.tsv` from the two `75-*-log.txt.gz` packets and `74-ordered-log.txt.gz`. Compare `71-original-timeouts.txt` with `71-original-stopped.txt`. Check that the ongoing `76-history.mjs` experiment invokes the original RT entries.

### Technical details

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 1cc4a2c --no-supersede --suites cl/sbcl-rt-ordered,cl/sbcl-rt-stock
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --suites cl/sbcl-rt-ordered
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate explain r8841
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8841 cl/sbcl-rt-ordered@x64 --tail 85
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8841 --job j8842 --tail 64
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate db 'SELECT 1 AS sbcl_probe'
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate db "SELECT id, created_for, suite, tree, attempt, state, host, timeout_ms, end_kind, timed_out, stop_reason FROM jobs WHERE created_for='r8841' AND tree='be85429aeaba6bf2' ORDER BY attempt,suite"
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate cancel r8841
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate db "SELECT id, created_for, suite, tree, attempt, state, host, timeout_ms, end_kind, timed_out, stop_reason FROM jobs WHERE created_for='r8841' AND tree='be85429aeaba6bf2' ORDER BY attempt,suite"
f=/home/manuel/.cache/ctk-gate/gated/local-jobs/f22701-j2/log; a=ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/71-local-stalled-log.txt.gz; test ! -e "$a" && gzip -nc "$f" > "$a" && gzip -dc "$a" | cmp - "$f" && ls -l "$a" | awk '{print $5,$NF}'
f=/home/manuel/.cache/ctk-gate/gated/local-jobs/f22701-j3/log; a=ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/71-local-retry-log.txt.gz; test ! -e "$a" && gzip -nc "$f" > "$a" && gzip -dc "$a" | cmp - "$f" && ls -l "$a" | awk '{print $5,$NF}'
for d in /home/manuel/.cache/ctk-gate/gated/local-jobs/f22701-j2 /home/manuel/.cache/ctk-gate/gated/local-jobs/f22701-j3; do echo "${d##*/}";cat "$d/end.json";echo;awk '/^START/{last=$2;n++} END{print "starts",n+0,"last",last}' "$d/log";test -d "$d/tmp" && echo scratch-present || echo scratch-gone;done > ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/71-local-attempts.txt
for d in /home/manuel/.cache/ctk-gate/gated/local-jobs/f22701-j2 /home/manuel/.cache/ctk-gate/gated/local-jobs/f22701-j3; do echo "${d##*/}";cat "$d/end.json";echo;awk '/^START/{last=$2;n++} END{print "starts",n+0,"last",(last?last:"-")}' "$d/log";test -d "$d/tmp" && echo scratch-present || echo scratch-gone;done > ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/71-local-attempts.txt
ls -ld /tmp/ctk-rt-*/.reference/flags 2>/dev/null |tail -n8
rg -n 'Local\(|new .*Local|local\.|from .*/local.ts' tools/gate -g '*.ts'|grep -v 'test/'|head -n31|cut -c1-147
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 1cc4a2c --no-supersede --suites cl/sbcl-rt-fresh-printer,cl/sbcl-rt-fresh-other
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate status r9080
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9080 cl/sbcl-rt-fresh-printer@x64 --tail 48
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9080 cl/sbcl-rt-fresh-other@x64 --tail 48
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9080 cl/sbcl-rt-fresh-printer@x64 --tail 48
python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/71-ledger.py ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/74-ordered-log.txt.gz ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/74-stock-log.txt.gz --compare ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/74-local-ordered.txt.gz | cmp - ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/71-ledger.txt
python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/71-ledger.py ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/74-ordered-log.txt.gz ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/74-stock-log.txt.gz --compare ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/74-local-ordered.txt.gz --save | cmp - ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/71-ledger.txt
python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/75-compare.py ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/75-printer-log.txt.gz ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/75-other-log.txt.gz --save > ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/75-fresh-summary.txt
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 1cc4a2c --no-supersede --suites cl/sbcl-rt-history
docmgr doctor --ticket CTK-CL-018
git diff --check
```

## Step 6 — Show two changes in observed values beneath a stable failure label

The replay work in `cb3ec5b` found 14 reports with differences beyond simple job paths or printed object tokens. Two original pairs permit controlled tests of package mutation and random-state consumption. Gate r9118 on tree `ab96d9fa58624ee8` ran all eight sequences as j9119.

### Prompt Context

Continuing the request in Step 1.

### What I did

I retrieved and verified the single 540,207-byte JSON packet and checked all eight selections, the archive and order digests and the execution flags against the primary measurement. I compared the reports for repeated identical histories, with the independent isolated measurements from r9080 and with the whole ordered run from r9067. I recorded the first float in each RT report and the displayed tokens that match READ-SYMBOL.24's output pattern.

### Why

Seeing a random number or a package symbol in one report leaves open whether the observed differences were caused by execution history. Adding one recorded predecessor to an otherwise identical process tests that particular change directly.

### What worked

Each target had two identical reports when run first and two different but mutually identical reports when preceded by the selected case. In each experiment the first-only report matched the prior independent isolated run. FORMAT.E.1 before FORMAT.E.2 changed its first reported input from `-1.820981898805896d158` to `-8.72474820395183d-71`. Running READ-SYMBOL.24 before APROPOS-LIST.ERROR.2 added 88 matching printed tokens and removed none. The target mismatches stayed mismatches. All four evidence summaries reproduced exactly, 53 reference links resolved and the ticket doctor passed.

### What didn't work

No execution failure. Neither two-entry sequence reproduced the entire ordered report. That negative result limits the causal claim to the exact history tried.

### What I learned

Deleting the preceding file-creation test in the earlier experiment changed a verdict. Here, deleting the preceding random-state consumer or symbol creator changed the observed inputs or values while preserving the verdict.

### What was tricky to build

The pinned exponent test prints only inputs involved in a discrepancy. The first reported float may occur after several successful inputs. The reader creates 1,000 candidate names with two letters and zero to three digits on either side. The token count concerns only names matching that shape and containing X in the displayed APROPOS-LIST result. The regular-expression probe accepted `006WX`, `DX28`, `XO` and `92XX90` and rejected `9Y3`.

### What warrants a second pair of eyes

Use the digest-checked raw frame for actual reports. Inspect `reader/reader-test.lsp`, `environment/apropos-list.lsp` and `printer/format/format-e.lsp` in the pinned archive before generalizing the result to another implementation.

### What should be done in the future

Join the ordered reference to the candidate profiles using `73-compare.py` at integration. Preserve the original history or state the change when interpreting a discrepancy.

### Code review instructions

Read the values table in reference/70. Reproduce `76-history-summary.txt` with `76-inspect.py` and compare the two booleans for repeats with the two booleans for prior independent runs.

### Technical details

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 1cc4a2c --no-supersede --suites cl/sbcl-rt-history
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate explain r9118
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9118 cl/sbcl-rt-history@x64 --tail 290
p=ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/76-history-log.txt; a=ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/76-history-log.txt.gz; grep -q '^r9118 cl/sbcl-rt-history @x64 .*its items passed' "$p" && test ! -e "$a" && gzip -nc "$p" > "$a" && gzip -dc "$a" | cmp - "$p" && mv "$p" /tmp/ctk18-sbcl-log.X6PVZt/ && ls -l "$a" | awk '{print $5,$NF}'
python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/76-inspect.py ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/76-history-log.txt.gz > ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/76-history-summary.txt
(cd ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification && python3 scripts/71-ledger.py sources/74-ordered-log.txt.gz sources/74-stock-log.txt.gz --compare sources/74-local-ordered.txt.gz --save | cmp - sources/71-ledger.txt && python3 scripts/72-inspect.py sources/72-effects-log.txt.gz --save 72-effect-records | cmp - sources/72-effects-summary.txt && python3 scripts/75-compare.py sources/75-printer-log.txt.gz sources/75-other-log.txt.gz --save | cmp - sources/75-fresh-summary.txt && python3 scripts/76-inspect.py sources/76-history-log.txt.gz | cmp - sources/76-history-summary.txt)
python3 - <<'PY'
from pathlib import Path
import re
chapter=Path('ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/70-measuring-the-complete-pinned-rt-suite-on-sbcl.md')
links=re.findall(r'\]\(([^ )#]+)',chapter.read_text())
missing=[link for link in links if not (chapter.parent / link).is_file()]
print(len(links), 'links', missing)
assert not missing
PY
docmgr doctor --ticket CTK-CL-018
git diff --check
```
