---
Title: Coverage implementation diary
Ticket: CTK-COVERAGE-001
Status: active
Topics:
    - testing
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T17:54:43.158127808-05:00
WhatFor: ""
WhenToUse: ""
---

# Coverage implementation diary

## Step 1. Separate the language reference from upstream coverage

A selected regression suite can validate a particular implementation decision. It cannot establish how much of the language is supported. I traced the language references in the six projects and measured the actual Common Lisp test registry against the CTK translation list.

### Prompt Context

> ok, merge tem, and open the next PRs. Do you have full test suites for testing coverage of JS, elixir, scheme, common lisp, ebpf, jvm? to make sure our implementation is valid?

> ok, can we pull in some coverage tests? what are the test suites for each language that people commonly use?

> that doesn't sound like all that many tests? how many  CL test cases in total, for example?

> why did you select such narrow selections?

> i see, do the tickets address that?

> do we even use a proper spec for the language / did you download one? and for the other languages?

### What I did

Created CTK-COVERAGE-001 with docmgr. I inspected the design studies, runtime comments, ticket scripts, test fixtures and third-party archives. I checked the primary references listed in the [design](../design-doc/01-from-upstream-inventories-to-compiler-conformance.md). I found cited standards, versioned reference implementations and downloaded test data. I found no complete set of offline standards. The RFC and Elixir documentation links in this audit are pointers for future work. The prior implementation relied on kernel data and Elixir execution respectively.

I used the full archive of sbcl/ansi-test at the revision in CTK-CL-002. I examined doit.lsp, rt.lsp and both gclload files, then added an opt-in gate suite using the existing third-party cache. The two earlier CL tickets cover research and the calling convention. This one owns discovery, case accounting and coverage gaps across languages.

### Why

The 24 examples were chosen to isolate return count, order, conditional evaluation and control transfer. The CL typed input bypasses source handling. Selecting only expressible examples conceals much of the work still required.

### What worked

`sbcl --version` returned SBCL 2.2.9.debian. `sha256sum src.tar.gz` produced 751860c5cc616b4868b94fd8288cbb168347e061cff747504355d03fe36635c9. I used `npm run -s gate -- link ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/gate` then `CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base bbaa365 --suites cl/inventory`. The [third run](../sources/cl-inventory3.txt) passed with the [registry](../sources/ansi-registry.json) from job 37ce1d-j2. I then ran `npm run -s gate -- unlink 74-inventory.local.ts`.

### What didn't work

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base bbaa365 --suites cl/inventory` [first failed](../sources/cl-inventory.txt) with `read outside its inputs: apps/wasm/src/spec/data.ts`. I moved that import into the fetch path. The [second run](../sources/cl-inventory2.txt) failed with `READ error during LOAD: end of file` and `in form starting at line: 4, column: 22, file-position: 194`. I closed the chapter loop before enumerating the registry. The final upstream load emitted `WARNING: Redefining test |SET-SYNTAX-FROM-CHAR-TRAIT-X-NEWLINE|` and compilation diagnostics including `caught 1 fatal ERROR condition`. SBCL completed the load. No pass credit comes from registration.

### What I learned

There are 21,829 registered names across 24 groups. RT disables four through notes, and the loaded-file runner omits two others. The count available to the runner is 21,823. CTK's 24 translations all map to the same 1,423-entry group. The 21,805 unattempted names include the six exclusions. Different SBCL versions or revisions can yield different totals.

### What was tricky to build

An entry can be generated or redefined. Counting syntactic deftest forms misses these effects. The script follows the pinned chapter list in order and records each new RT entry's owner, then walks the final registry once.

### What warrants a second pair of eyes

Review the two pathname exclusions against the original driver's *load-pathname* condition. Keep the reference version alongside any published total. Inspect load-time diagnostics before comparing a future pin.

### What should be done in the future

Implement discovery-to-source ingestion for CL, separate harness blockers from unsupported forms and retain per-case evidence. The remaining language-specific gaps are listed in [tasks](../tasks.md).

### Code review instructions

Start at scripts/registry.lisp and compare with the upstream gclload2.lsp and doit.lsp. Check the digest, source of revision and translated ID matching in scripts/inventory.mjs. Compare the registration result with the separate SBCL execution evidence in CTK-CL-002.

### Technical details

The gate invokes the inventory with a verified archive extracted into a fresh temporary directory. Registration loads upstream Lisp code. It never calls RT's do-tests. The snapshot is metadata only. The first implementation does not credit any original source execution to CTK.

### Commit preparation

`git diff --cached --check` found `scripts/registry.lisp:27: new blank line at EOF.` I removed that line before committing.

## Step 2. Keep offline primary references in the language tickets

I stored nine originals across six ticket source directories, including the complete HyperSpec distribution and Elixir release documentation. The local [reading index](../sources/SPECS.md) links to the documents directly. Each related implementation ticket also points to its reference files.

### Prompt Context

> you can download the specs and put them in the sources/ folder of the tickets, for future reference.

### What I did

I checked the publishers’ download pages and the documents’ terms. I selected HyperSpec 7.0, the original and corrected R7RS-small reports, JVMS 21, ECMA-262 edition 17, Elixir 1.15.1, RFC 9669 and the Linux 6.17 scheduler and verifier guides. I fetched the originals with curl, saved SHA-256 values and added a restore script. I kept the downloads in each ticket’s sources/specs directory and linked both research and implementation tickets to them.

### Why

The Elixir and kernel versions match the experiments. The fixed ECMAScript edition is a new reference point for the coverage audit. It does not establish which edition earlier contributors used. The HyperSpec is a derived reference. Elixir’s release documentation and Linux’s target-specific material require distinct treatment from a standardized language definition.

### What worked

`python3 ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/scripts/fetch-specs.py` verified all nine originals. A second run using just the script and manifest under /tmp/ctk-readings.3Ppw2UYn downloaded everything afresh. `diff -qr --exclude=.gitignore` on each pair of reading directories found no differences, including extracted HTML. All 59 local Markdown links in the twelve SPECS.md files resolved. The Elixir release checksum matched the publisher’s Docs.zip.sha256sum. Python zipfile reported no integrity errors. I confirmed that Python 3.13.2 supplies tarfile.data_filter before extracting.

### What didn't work

`curl -fsSL --max-time 15 'https://www.lispworks.com/documentation/common-lisp.html'` initially returned `curl: (6) Could not resolve host: www.lispworks.com`. The authorized network retry located the complete publisher archive. `pdfinfo` and `pdftotext` on the ECMA PDF emitted `Syntax Error: Can't get Fields array<0a>`. `mutool info -M` independently read all 876 pages and pdftotext extracted the final page. The independently repeated download had the same digest.

### What I learned

The four PDFs contain 876 pages for ECMAScript, 626 for the JVM and 88 for each Scheme report. The Elixir zip has 455 members and the HyperSpec archive has 2,350 members. The full copies are convenient for local text searches.

### What was tricky to build

The LispWorks notice covers the complete distribution. I preserved the archive and full directory. The Java specification refers to a limited license in Appendix A. Publisher files stay local. Only the restore instructions, URLs, hashes and narrow ignore rules enter Git.

### What warrants a second pair of eyes

Check sources/specs.json against the publisher links. Except for the independently published Elixir digest, these pins record observed bytes. Investigate a future mismatch before changing a pin.

### What should be done in the future

Connect individual clauses to executable cases in the coverage ticket. Keep a single copy for each version, shared by a study and its implementation.

### Code review instructions

Open sources/SPECS.md, follow the CTK-CL-001 guide to the transfer rules, then check the CTK-ELIXIR-002 link to Kernel. Review the restored paths and git ignore rules in each ticket.

### Technical details

The integration inventory is d319e66. The review version is 3ed4eba in [PR 102](https://github.com/go-go-golems/compiler-toolkit/pull/102). Reference restoration is a documentation operation outside the compiler test suites.

## Step 3. Account for all Scheme events

The Scheme baseline in #108 and implementation in #109 supersede the initial selection.

### Prompt Context

The user requested a complete Chibi run and asked how the language measures compare.

### What I did

Reviewed the independent capture, case index, dashboard and whole-source verifier. Checked the Common Lisp registry and actual source subset separately.

### Why

A reader can count forms while missing multiple observations inside one macro expansion.

### What worked

All 18 Scheme groups match, with 1,240 observations in both checks modes and zero unsupported or unverified cases. The reference job rebuilt the oracle at the pinned Chibi revision.

### What didn't work

The original baseline left 964 assertions rejected, 10 failing and three unverified. CTK-SCHEME-005 records the intervening fixes.

### What I learned

The complete file catches interactions across groups that the isolated mode cannot establish.

### What was tricky to build

The 24 CL translations are included in the later 127 original expressions. The legacy ANSI registry JSON accounts for translations only.

### What warrants a second pair of eyes

The rest of the ANSI registry still needs per-case classification.

### What should be done in the future

Next inventory the full JS discovery list and review live selections.

### Code review instructions

Inspect apps/scheme/test/chibi/cases.ts and whole.ts, and the independent capture in CTK-SCHEME-004/scripts/reference.sh.

### Technical details

The implementation at b6111f6 was tested in b9e9f9-j2. The rerun of Chibi and SICP is recorded in CTK-SCHEME-005/sources/reference.txt.

## Step 4. Reconcile Test262 discovery and scheduled outcomes

The integration review is committed at 0c16328. This step records the actual upstream denominators for the JS runner.

### Prompt Context

“what do we use for coverage?” and “yes, go ahead. make tickets or design docs if you think you need them.”

### What I did

Collected the Git tree by directory and exported r4990 with `npm run -s gate -- wait r4990 --json /tmp/ctk-r4990-ledger.json`. Verified one complete outcome per item and agreement by identity on both hosts. Reused test262.ts to validate the local sparse tree and actual engine lists.

### Why

The native selection includes parser negatives and cases blocked on Ign. Its aggregate count alone does not show how many reached the native path.

### What worked

`CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/_third_party npm run -s gate -- test --here --base 1aa481b --suites js/inventory` passed at fb338b-j2. It found 54,117 files, 18,229 eligible language paths, 2,279 sampled native items and 742 passes on the native path after excluding early negatives.

### What didn't work

`gh api "repos/tc39/test262/git/trees/a1dc3e9acde06ee34e630f3fb881d83d9a64177b?recursive=1"` returned `"truncated":true` at 55,217 tree entries. Read each of the six subtrees individually. The first inventory gate returned `gate: 76-test262.local.ts: suite js/inventory: `timeout` is required`. Used the same timeout as cl/inventory. The r4990 export exited 1 due to numbers-types.test.ts outside the two passing demands.

### What I learned

Comparing per-item results gave zero differences across the two host architectures. Only the failure IDs and selection digest need to be kept.

### What was tricky to build

The 117 harness tests under test/harness are separate from the runner helpers at repository root.

### What warrants a second pair of eyes

The recorded verdict belongs to the indicated tree. The inventory checks the selection independently of later execution.

### What should be done in the future

Compare later outcomes by ID. Keep historic and current trees distinct.

### Code review instructions

Read sources/test262.md and check the inventory against the decision order in apps/js/tools/test262.ts.

### Technical details

The timing and acceptance rules of the real Test262 suite were left unchanged. The inventory ticket runs offline after fetching the existing pinned data.

## Step 5. Join verified Common Lisp tests to the offline HyperSpec

The full registry probe in CTK-CL-004 and immutable lists in CTK-CL-005 now give us a denominator, two sets of successful observations and reproducible refusal categories. I extended the coverage ticket after reviewing the two reports.

### Prompt Context

“yes, go ahead. make tickets or design docs if you think you need them.” Continue the approved ANSI automation and use it to select missing tests.

### What I did

Reviewed revisions f180a1d, b8ff53d, 930a422 and 5802ad6. Published both reports in go-go-parc as 2f708b4 and fcece53. Retained each verified expression's syntactic heads from the existing registration walk. Joined them with the HyperSpec Map_Sym index and the final ledger. Added fixtures in lists.test.ts for every source form absent from that observation set.

### Why

Searching the primary test name misses constructs inside other tests. Searching arbitrary source text counts symbols inside quoted data. The existing registration walk already stops at QUOTE. A syntactic observation still does not prove execution of a branch.

### What worked

The 249 HEADS rows matched the verified ledger exactly. 65 of 97 source forms had hits. The 32 missing forms include all 16 four-level selectors. The new fixture assigns one unique result to each leaf, checks all ten ordinal accessors, and covers declaration, subtraction and type predicates in a separate function. `CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- checkpoint --here --base origin/main --suites cl/coverage,test/apps/common-lisp,typecheck/apps/common-lisp --no-supersede` passed 10/10 on 89696b9ed97a2d7a, including all 91 workspace cases per mode and the inventory.

### What didn't work

`git merge --no-edit origin/main` reported `error: The following untracked working tree files would be overwritten by merge:` for CTK-CL-003/sources/checkpoint.txt. Used cmp to confirm identical contents, preserved the old copy under checkpoint-original.txt and repeated the merge as 46c25cc. The CL-003 and live CL-005 receipts remain outside the staging set.

### What I learned

All 146 previously verified cases stayed verified. The 86 new direct observations and 17 helper-assisted observations include 73 in the cons chapter. One additional printed form compiled without source evidence. 21,579 remain blocked.

### What was tricky to build

The full ledger is keyed by registered test name. Do not add historical translations or the local selector fixtures to the number of ANSI observations. The direct and helper columns are disjoint within each operation. Different operations can share the same test.

### What warrants a second pair of eyes

The index records syntactic heads, including skipped branches. It should remain separate from a future execution profile. A missing head indicates a gap in this specific upstream selection.

### What should be done in the future

Continue the reference mappings for other languages under task i6ak. For Common Lisp, strings and characters now outnumber the remaining list-only candidates among original single-hint forms.

### Code review instructions

Open sources/cl-reference.md and follow VALUES, LET, LET*, CATCH, THROW and UNWIND-PROTECT to the corresponding HyperSpec chapters. Join the listed IDs back to CTK-CL-005/sources/inventory.tsv. The alternate spec root was the primary checkout, which holds the restored reference.

### Technical details

The first inventory-only request on 153b874ef8d24449 passed. Regenerated the cross-reference with `python3 ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/scripts/cl-reference.py /home/manuel/.cache/ctk-gate/gated/local-jobs/59aada-j4/log /home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/13/CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec`. The earlier two-host r5659 predates the selector cases. The new plan reaches only the app and typecheck.
