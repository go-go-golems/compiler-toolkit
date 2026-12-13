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
