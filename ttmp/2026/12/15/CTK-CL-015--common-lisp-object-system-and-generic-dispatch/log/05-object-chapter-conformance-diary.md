---
Title: Object chapter conformance diary
Ticket: CTK-CL-015
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/43-objects.ts
      Note: Gate configuration for inert registration and execution
    - Path: repo://ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/44-structures.ts
      Note: Gate certification of the complete pinned structures chapter
    - Path: repo://ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/45-clients.ts
      Note: Generated class precedence and class clients replay
    - Path: repo://ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/46-documentation.ts
      Note: Documentation replay and reference source setup
    - Path: repo://ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/30-objects.mjs
      Note: Pinned manifest and archive checks
    - Path: repo://ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/31-reference.lisp
      Note: Source proof and reference observation
    - Path: repo://ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/32-vm.mjs
      Note: Shared RT and full universe fixture setup
    - Path: repo://ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/33-class-suite.mjs
      Note: Chapter registration and ordered VM observations
    - Path: repo://ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/35-structures.mjs
      Note: Reuse first-party RT setup and previous expansion proof
    - Path: repo://ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/36-clients.mjs
      Note: Shared consumer fixture registration and additional ordering check
    - Path: repo://ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/36-reference.lisp
      Note: Macro origin proof for class precedence tests
    - Path: repo://ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/37-documentation.mjs
      Note: Exact standard name coverage and documentation gaps
    - Path: repo://ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/sources/30-qualification.txt
      Note: Five-suite Gate verdict with exact counts
    - Path: repo://ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/sources/30-results.tsv
      Note: 805 ordered object registrations with VM and SBCL packets
    - Path: repo://ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/sources/35-results.tsv
      Note: Data for 1299 previous and 95 added paired identities
    - Path: repo://ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/sources/36-results.tsv
      Note: 71 generated class precedence clients and 13 dependent registrations
    - Path: repo://ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/sources/37-results.tsv
      Note: 57 matches and one unresolved standard name sweep
ExternalSources: []
Summary: Trace object registrations through source, reference and VM evaluation.
LastUpdated: 2026-12-15T16:37:25.54670711-05:00
WhatFor: ""
WhenToUse: ""
---

# Object chapter conformance diary

## Step 1 — Inventory the complete object chapter

The refreshed guide was available at 2a9c0c6 before this campaign. The ticket begins with zero previously paired object identities. I reviewed the object loader, inert forms and their registration history before enabling evaluation.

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

**Assistant interpretation** Validate the object system against the entire active object chapter. Preserve upstream definitions, dispatch effects, argument order, multiple values and failure evidence.

**Inferred user intent** A broad claim of coverage should be reproducible against fixed input and should make omissions, changes in selection and real implementation defects visible.

### What I did

- Reviewed the guide, CL-011's registry and packet codec, the CL-004 registrar and CL-014D's standard and generated cohorts. The archive is verified by CL-011 against SHA-256 751860c5cc616b4868b94fd8288cbb168347e061cff747504355d03fe36635c9. I inspected its contents externally without adding upstream source to this checkout.
- Added [43-objects.ts](../gate/43-objects.ts) and [30-objects.mjs](../scripts/30-objects.mjs). Catalog mode passes an empty execution set, checks pending status and exact identity equality, and reports the forms and syntactic operators in the external Gate job log.
- Reviewed the CL-TEST package, RT:DEFTEST expansion, object loader order, object and auxiliary files, read-time expressions, and effects. Body operators and helper dependencies involve package-local definitions, temporary symbols, class and method changes, EVAL on Lisp definitions and forms, errors, predicates and ordinary data. There is no body requiring an external file or a subprocess. The loader itself opens the pinned files. Universe setup requires logical pathname translations and TRUENAME, which can use an in-memory filesystem.

### Why

A flat list of directly readable DEFTEST calls misses generated definitions and the two fresh-symbol reader forms. Independent registration is also necessary to check a declaration such as a class definition with a captured lexical initializer.

### What worked

The first probe used tmux and these commands, with the ticket root as D and the coverage ticket as C.

```sh
npm run -s gate -- link "$C/gate/74-inventory.ts"
npm run -s gate -- link "$D/gate/43-objects.ts"
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/object-catalog
npm run -s gate -- unlink 43-objects.ts
npm run -s gate -- unlink 74-inventory.ts
```

[Gate](../sources/30-catalog.txt) passed on tree 937089904d17ae7e, job e57e49-j2. The inert catalog has 780 originals, 21 generated-or-unlocated identities, and four unverified literals. All 805 are pending in the pinned inventory.

### What didn't work

A preliminary shell check `ls -l .gate.d/*local*` reported `zsh:1: no matches found: .gate.d/*local*` before any local configurations had been linked. I switched to inspecting the directory listing. Piping `cat` of CL-014D's log/05 through `head -70` stopped the producer early with `cat: write error: Broken pipe`. The catalog job itself had no failure.

### What I learned

Four DEFCLASS-WITH-TESTS invocations generate 21 registrations. GENERATE-SLOT-TESTS supplies two more carrying literal names in a macro body. DEFCLASS.ERROR.12 and .13 use read-time GENSYM. Three tests use *BUILT-IN-CLASSES*, four use *MINI-UNIVERSE*, and three call CHECK-PREDICATE with its default *UNIVERSE*. The initial count of six missed a second built-in declaration test and the three indirect dependencies.

### What was tricky to build

A simple pretty-print of the reference body serializes SBCL-specific comma and quasiquote structures. Replaying original files in upstream order avoids depending on those representations. The in-memory registration mechanism must allow definitions to capture lexical state before deferred evaluation.

### What warrants a second pair of eyes

The loader comments out the long combination file, and DEFGENERIC.30 is conditional on metaclass identity and absent from the pinned registry. Neither may increase this chapter's paired count. The two slot generator tests use empty accessor lists in this archive and provide limited evidence even if both pass.

### What should be done in the future

Prove each generated identity from its producer, record independent SBCL observations and compare the VM with the same complete universe, setup and registered order.

### Code review instructions

Start with the archive digest and chapter filter in the shared registry and the new catalog assertions. Recreate the job and compare the inventory totals with CL-006's inventory.tsv. Check the forms carrying helper calls against auxiliary/ansi-aux.lsp before changing the selected definitions.

### Technical details

The register-only job used the normal Gate fetch and stored no test text in the ticket. Its stdout remains in the Gate cache. Only the submission transcript and reviewed metadata enter version control.

## Step 2 — Prove the missing source identities and collect a complete reference

Catalog work landed in d894c0c. A second Gate configuration now uses the same pin and an explicit ordered manifest. It requires all 805 registry entries to have source evidence before evaluating the first test.

### Prompt Context

**User prompt (verbatim)** Continued from step 1.

**Assistant interpretation** No generated case should be approved on the basis of a name alone. Preserve the upstream input and the distinction between reference and VM results.

### What I did

- Recorded the reviewed identities with `awk -F '\t' '$1=="CATALOG"{print $2}' /home/manuel/.cache/ctk-gate/gated/local-jobs/e57e49-j2/log` redirected into [31-approved.txt](../scripts/31-approved.txt). Verified the SHA-256 of those ordered names and the independently regenerated membership list from the coverage loader.
- Added [31-reference.lisp](../scripts/31-reference.lisp) on top of CL-004's inert registrar. I reused its syntax scanner, packet encoding and body observer and followed the CL-014D generated-structure driver for appending extra fields. I retained the registrar's review timeout for individual bodies.
- Required all 780 direct names to be found by an objects-only scan. I re-expanded the two approved producers after dynamically resetting their macro bookkeeping. I checked exact body and expected values for 21 + 2 registrations.
- For the other two names I disabled general reader evaluation, installed a local reader for exactly the argument-free GENSYM expression, and verified a unique fresh uninterned symbol at the same position. I compared the rest of each body and all expected values exactly.

### Why

Replaying generated definitions alone could repeat a source-selection mistake. The live registry and the source proof must agree independently. Comparing a printed representation of a generated symbol would make an accident of the serial counter part of the contract.

### What worked

With the same two links as step 1, `CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/object-reference` in tmux [passed](../sources/30-reference.txt) on tree f9bcecef55c0b28c, job f5b020-j2. The summary was `REFERENCE 805 MISSES 0`. This is reference evidence only.

### What didn't work

The registration-only approach in step 1 cannot supply comparison packets. The first complete source proof and reference request succeeded without exceptions. Inspecting a long inventory header via `sed -n '1,60p' .../inventory.tsv | head -1` closed the producer early with `sed: couldn't flush stdout: Broken pipe`.

### What I learned

Every active identity returns a packet accepted by the existing encoder. Comparisons of class identity, mutations and generated names are already performed inside the tests. No portable replacement for implementation-specific object printing is needed.

### What was tricky to build

I kept the original CL-004 diagnostic role of the raw form and reused its explicit archive approval boundaries. A separate source proof is limited to this chapter, checks the independent pending list, and completes before observation. No Lisp object is shipped to the VM for execution.

### What warrants a second pair of eyes

Review the binding of the producer bookkeeping, the dispatch reader, and the distinction between the CLOS generator source file and the test registration sites.

### What should be done in the future

Execute the pinned registry and complete object loader through the VM. Confirm the VM's archive expectations as well as actual observations. Report setup and execution errors separately.

### Code review instructions

Compare the source registration proof against the object loader and archived DEFCLASS-AUX. Then trace the added fields to the exact packet comparison in the JavaScript driver.

### Technical details

Reviewed manifest SHA-256 318d1d49b6ea6532e7651cbae26a4456fe47a6827551469408736ba500b9b7d5. The comparison has no exception set. Both pending status and insertion order are checked.

## Step 3 — Load an upstream RT database in one session

The source proof and reference driver landed in 6251bf3. I tried loading the real upstream test package, registration forms and universe in a single Session. The alternative of extracting just the individual bodies misses effects of registration order, lexical capture and shared definitions.

### Prompt Context

**User prompt (verbatim)** Continued from step 1.

**Assistant interpretation** Establish VM coverage against the same approved bodies with their actual helper functions, including disposable in-memory IO for pathname setup.

### What I did

I created [32-vm.mjs](../scripts/32-vm.mjs) with shared setup and [33-class-suite.mjs](../scripts/33-class-suite.mjs) to run the complete chapter. The driver loads both package definitions, RT, the upstream macro definitions, the complete universe and the required definitions from the auxiliary file and standard symbol lists. The VM's reader evaluation permission is scoped to reviewed files. The harness registers all original and generated cases with the real RT:DEFTEST. The driver compares each registered expectation with the SBCL observation before evaluating the entry. A single body result goes to the upstream RT predicate and the CL-011 packet encoder. The final assertions require all names in order, no setup diagnostics and no failed comparisons. The registration source, including the generator, stays in the archive.

### Why

The temporary VM filesystem has no host access. File discovery follows the load order in objects/load.lsp. The nine repeated short-combination helper requests refer to an already loaded file, as in the upstream cache. The unregistered metaclass-dependent DEFGENERIC.30 block is the only conditional registration excluded. Capturing setup diagnostics matters because REPORT-AND-IGNORE-ERRORS allows subsequent forms to continue.

### What worked

The first probe used the same two links as step 1 and `CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/object-fixtures` from tmux. [Tree f7476f3bd5b7910f, job 4a4fda-j2](../sources/30-fixtures.txt) accepted the ordered packet of a three-value synthetic case with both RT::EQUALP-WITH-CASE and RT:DO-TEST. The VM created a universe with 703 members, a mini-universe with 23, 26 built-in classes, a method and a random state. All 805 registrations, including the expansions, succeeded in the subsequent full job. No reference mismatched the archive.

### What didn't work

Automatic permission review for the first submission reported “The automatic permission approval review did not finish before its deadline. Do not assume the action is unsafe based on the timeout alone. You may retry once, or ask the user for guidance or explicit approval.” The single retry succeeded.

The command `CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/ansi-objects` failed on [tree bc1e5e6d299685cf, job a55639-j2](../sources/30-first.txt). The exact summary was `{"registrations":805,"setupErrors":1,"total":805,"groups":{"match":658,"execution":125,"disagreement":21,"observation":1}}`. The first final assertion failed on `UNDEFINED-FUNCTION DEFINE-METHOD-COMBINATION` reported four times during setup. [The 147 misses](../sources/30-first-misses.tsv) include all returned packets, missing results and diagnostics. In particular, 79 executions had `invalid standard method qualifier`, 10 had `inconsistent class precedence`, and one observation had `cannot print record readably`. A setup failure disqualifies this run as a final coverage measurement.

### What I learned

The complete RT registration database was practical on the first attempt. It exposed a cascade from a prior failed forward declaration into later class definitions. A session per test would hide the effect. I sent the complete failures and reduced forms to the owners of layout, generic dispatch, documentation, class identity and object serialization.

### What was tricky to build

*UNIVERSE* reaches structure layouts, arrays, streams, functions, classes, generic methods, pathnames and random states. Its setup used to prevent evaluation even for checks whose only expected result was NIL. The first full run exercises real objects, including the newly installed random state. The reader remains disabled for test observation.

### What warrants a second pair of eyes

The returned source value of the dispatch probe can be a record when an error should have been signaled. The encoder correctly rejects that record. The primary issue in SHARED-INITIALIZE.ERROR.4 is acceptance of a non-symbol initarg key.

### What should be done in the future

Repeat after the implementation work lands. Reuse the fixture setup on the 93 generated and two literal structure registrations blocked on the universe in CL-014D.

### Code review instructions

Trace the required fixture grants in prepare, then follow register and the ordered entry loop. Inspect the archived result fields independently from the test's returned values. Setup failures remain visible even if a body happens to pass.

### Technical details

The submission transcripts include selected status lines from their Gate job logs. I extracted misses with `awk -F '\t' '$1=="RESULT" && $6!="match" {print substr($0,8)}'` and the same header as the CL-014D results. No executable body is included.

## Step 4 — Reuse the real upstream registry on the complete structures chapter

The first object replay landed in e12c96c. After the universe probe passed, I took on the earlier unpaired structure cases. The chapter exercises generated tests, constructor lambdas and lexical captures, giving a second implementation-level reason to keep RT setup and registration comparison separate from CLOS-specific loading.

### Prompt Context

**User prompt (verbatim)** Continued from step 1.

**Assistant interpretation** Extend conformance only when an executable proof covers each previously excluded case and preserves the earlier packet set.

### What I did

- Inspected structures/load.lsp and its five source files, the CL-014D identities, original approvals, producer proof and packets. The read-time expression computes an integer bound. EVAL constructs definitions from in-archive arguments and reads the reviewed argument-error forms. No input needs a host filesystem mounted in the VM.
- Added [gate/44-structures.ts](../gate/44-structures.ts) and [35-structures.mjs](../scripts/35-structures.mjs). I reused CL-014D's 21-reference.lisp with the 115 reviewed originals passed via CL-011. I required the expected source digests for all 1,279 generated identities and preserved every prior observation. For each of the 95 additions I checked that *UNIVERSE* occurs in the registered body.
- Moved the common ordered replay into the exported compare function in [32-vm.mjs](../scripts/32-vm.mjs). The VM loads all five files directly via the Session reader, including the real DEFSTRUCT-WITH-TESTS generator. It also executes the two literal universe-dependent registrations, so the VM and reference both evaluate the full 1,394 identities.

### Why

The earlier approach checked generated bodies in isolation from a manually prepared list of declarations. The new experiment varied how the declarations and registrations reach the VM. It therefore adds evidence for the VM's own macro expander, lexical environments, shared registration state and the true universe.

### What worked

The second combined [submission](../sources/30-second.txt) ran 805 object registrations with zero setup failures on tree 737f7de6a83d0521. Job 3ab99f-j2 matched 777, leaving ALLOCATE-INSTANCE.5 and 27 object externalization cases for the implementation owners. Job 3ab99f-j3 registered all 1,394 structures with the full universe. All 95 previously unpaired registrations passed on that run.

After the helper correction, `CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/ansi-structure-universe` in tmux with only 74-inventory and 44-structures from this campaign [passed](../sources/35-structures.txt) on tree 851977e94c6ec9af, job 07ff45-j2. The exact result was `{"registrations":1394,"setupErrors":0,"total":1394,"groups":{"match":1394}}`. The [ledger](../sources/35-results.tsv) records 1,299 previous identities and 95 added. Of those, 93 are generated and two are original.

### What didn't work

The combined command `CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/ansi-objects,cl/ansi-structure-universe` with 43, 44 and 74 linked returned two failed items. Three previously passing identities STRUCT-TEST-27/12, 28/12 and 29/12 had `<string>:182: <eval>:0: unbound function NOT-MV`. The imported subset ended at line 22. I extended the original helper span through line 32, covering both NOT-MV and NOT-MV-FN. The second failure concerned the 28 outstanding CLOS cases above.

### What I learned

The fixture boundary mattered more than a count of failed assertions. The negative result on earlier checks identified a missing helper independent of the test being examined. A trial limited to the 95 additional names would have missed it.

### What was tricky to build

Some serialized forms contain uninterned symbols whose identity can span more than one assertion. VM-native registration preserves the source reader's sharing semantics. The reference driver independently checks generator-site provenance and exact registration syntax.

### What warrants a second pair of eyes

The historical upstream-only designation is retained in the old ledger. Reconciliation must use only the new paired rows for the additional 95, and must verify packet stability for the other 1,299. The earlier generated suite still includes its historical universe exclusion by design.

### What should be done in the future

Use this same registration path when reviewing universe-dependent exclusions in later tickets. Keep registration, identity reconciliation and chapter-specific source authorization distinct.

### Code review instructions

Follow the CL-014D source hashes and packet history in 35-structures.mjs. Confirm the identity order and the names of the newly executable cases by selecting history=new in the ledger. Inspect the runner's final assertions for retained setup errors and dropped identities.

### Technical details

I extracted the rows by prepending the CL-014D header and applying `awk -F '\t' '$1=="RESULT" {print substr($0,8)}'` to the successful job log. The source references in the fixtures column identify the literal file or expansion site. The Gate submission transcripts retain the selected reference, setup and outcome summaries. This ticket changes no prior ledger.

## Step 5 — Close the object chapter and check class precedence through its clients

The prior full structure run and common RT support landed in 2090cac. The implementation owners resolved the recorded class, dispatch, initialization and externalization defects before this replay. I also audited the unpaired names in other chapters.

### Prompt Context

**User prompt (verbatim)** Continued from step 1.

**Assistant interpretation** Evaluate the semantics visible outside the object chapter. Use existing client programs to exercise the shared class ordering and check the historical deferred identities.

### What I did

- Cross-referenced the CL-006 inventory against all 13,999 historical paired identities. The system-construction files have no matching CLOS fixture. The CL-014D review explicitly marked 12 class clients. I took these and the excluded CONDITION-27-READER-IS-GENERIC from CL-013. I also reviewed all 71 class precedence generator registrations.
- Added [36-reference.lisp](../scripts/36-reference.lisp) to expand the two CPL producers, checking all pending names, original forms and expectations before observing any generated case. I reused CL-004 for the 13 literal tests. The only file reads are the upstream sandbox probe for class-precedence-lists.txt and the two reads of file-error.txt.
- Added [36-clients.mjs](../scripts/36-clients.mjs) with the active class definitions, condition declarations from the CL-013 procedure, real CPL generators and actual standard symbol sources. The VM receives an in-memory copy of the required sandbox files. The gate uses this ticket's 45-clients.ts.
- Captured the full object ledger and checked the disputed order of the string literal independently of the upstream conditional.

### Why

The upstream CPL generator builds one generic function with a LIST combination, specialized on the standard classes. Its returned list measures the method ordering a caller actually sees. A predicate which tests only membership of the same classes cannot distinguish two legal ancestors in the wrong order.

### What worked

The [object suite](../sources/36-clients.txt) passed all 805 identities on tree 59d3d02d8e745d5b, job 7559af-j2. There were no setup diagnostics and no exclusions. [30-results.tsv](../sources/30-results.tsv) has one row for each original and generated registration. The 25 initially unresolved cases are all paired, including the two read-time GENSYM cases.

After the ordering fixes, job f65a37-j2 on tree 566a88e6aced2bc5 [passed](../sources/37-clients.txt) 84 of 84 class clients. [36-results.tsv](../sources/36-results.tsv) preserves their actual chapters. The result includes an independent check, counted as no extra registration, that the STRING, VECTOR, ARRAY, SEQUENCE and T ancestors of the literal appear in that order.

### What didn't work

The exact combined command `CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/ansi-objects,cl/ansi-class-clients` in tmux with 43, 45 and 74 linked returned one failed item. Job 7559af-j3 matched 76 of 84 clients. FILE-ERROR-PATHNAME.5 and .6 hit `<string>:182: <eval>:0: file does not exist`. I supplied file-error.txt from the upstream sandbox. READER-ERROR-CPL, SIMPLE-ERROR-CPL, SIMPLE-WARNING-CPL, BIT-VECTOR-CPL, STRING-CPL.1 and VECTOR-CPL returned NIL instead of T. The class owner corrected the direct parent ordering for these six failures.

I retained the 74-inventory link during the concurrent long combination campaign and then explicitly unlinked it. The second combined command used the same environment and arguments with `--suites cl/ansi-documentation,cl/ansi-class-clients` and links 46, 45 and 74. The class clients passed while documentation failed on two missing bindings, detailed in the next step.

### What I learned

The full universe and real RT setup work for independent chapters without replacing class predicates or changing expected values. The precedence defects surfaced in constructed adjustable vectors, because their direct class changes which branch of the upstream CPL test runs.

### What was tricky to build

The CPL producer emits a conditional branch when the types in the expected order do not form a subtype chain. In the VM the upstream STRING-CPL.2 test notes that the literal does not have STRING as its direct class and accepts that branch. I kept the upstream answer and added a separate test of the actual dispatch order, excluding that check from the paired count.

### What warrants a second pair of eyes

The conditions helper contributes the two exact DEFINE-CONDITION declarations, without its additional registration family. Only the CONDITION-27 reader query enters this new cohort. The other generated condition tests still require a distinct review.

### What should be done in the future

Review other clients of the class system independently, including the array, type, sequence and condition chapters. Avoid deriving coverage from a syntactic reference to a class.

### Code review instructions

Check the literal approvals against CL-014D/scripts/40-reviewed.tsv. Inspect the condition source spans before the 13 client registrations. Reproduce the CPL generator in the external archive, inspect the STRING-LITERAL-ORDER line, and compare both ledgers against the previous union.

### Technical details

The individual client suite can be rerun with 45-clients and 74-inventory linked. The object replay uses 43-objects and 74-inventory. Ledger extraction follows step 4.

## Step 6 — Separate documentation failures from absent standard functions

The 805 object and 84 class client results landed in d20f1cb. The final campaign checks the 58 environment/documentation.lsp registrations, including the method added by the test to DOCUMENTATION itself. This file reaches function lookup and the entire runtime surface through the standard symbol lists.

### Prompt Context

**User prompt (verbatim)** Continued from step 1.

**Assistant interpretation** A failed attempt to look up a required function cannot establish how its documentation behaves. Preserve each observed failure, independently identify the missing names, and require a successful comparison as soon as the program is supported.

### What I did

- Reviewed the 58 original identities and their effects. The program defines temporary functions, classes, methods, structure types and related documentation. It constructs and deletes a local package using UNWIND-PROTECT and exercises generic access to a user-defined documentation slot. None of these tests needs a host file or invokes the missing environment operations themselves.
- Loaded the full cl-symbol-names.lsp from the archive. The harness no longer supplies just two lists. [37-documentation.mjs](../scripts/37-documentation.mjs) checks all bindings required for function, accessor and standard generic function sweeps independently. It authorizes only the current set of absent ordinary names and sends the original test through ordinary evaluation.
- Updated [32-vm.mjs](../scripts/32-vm.mjs) to keep one missing-binding row only if execution really stops at the expected first missing name. A different error, a lost accessor or generic, an additional missing ordinary function, or an unexpected result still fails the suite. Once the list is empty, the full comparison is mandatory.

### Why

Removing names from the archive fixture would turn an incomplete scan into an apparent success. Keeping the program intact gives a real observed diagnostic and a precise prerequisite list for RET4 and the remaining system and environment tickets.

### What worked

After the object and output owners connected DESCRIBE and DESCRIBE-OBJECT, [the five-suite request](../sources/30-qualification.txt) passed on tree 8c8cc0272b19e6a0. I linked 74-inventory plus 43-objects, 44-structures, 45-clients and 46-documentation, submitted the following in tmux and removed these five links after completion.

```sh
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/ansi-objects,cl/ansi-structure-universe,cl/ansi-class-clients,cl/ansi-documentation,cl/object-fixtures
```

| Job | Registered | Paired | Previous | New |
| --- | ---: | ---: | ---: | ---: |
| e08d6f-j2 fixture smoke | — | — | — | — |
| e08d6f-j3 objects | 805 | 805 | 0 | 805 |
| e08d6f-j4 structures | 1,394 | 1,394 | 1,299 | 95 |
| e08d6f-j5 clients | 84 | 84 | 0 | 84 |
| e08d6f-j6 documentation | 58 | 57 | 0 | 57 |
| Campaign | 2,341 | 2,340 | 1,299 | 1,041 |

The four ledgers add 1,041 distinct registrations to the historical 13,999. A separate metadata join gives 15,040 of 21,829 with 6,789 still outside this union. The historical total is the CL-014D result. The parent owns integrated replay and any other cohorts.

### What didn't work

[Job f65a37-j3](../sources/37-clients.txt), submitted with the second command from step 5, reported `<string>:182: <eval>:0: unbound function APROPOS` in DOCUMENTATION.FUNCTION.T.9 and `<string>:182: <eval>:0: unbound function DESCRIBE-OBJECT` in T.12. The first run therefore matched 56 of 58. The new generic function fixes T.12. The archive observation for T.9 remains a one-value NIL packet, but the VM still raises the APROPOS error. Its [actual VM result](../sources/37-results.tsv) is null. All 26 unavailable ordinary functions appear in that diagnostic. None contributes a paired result.

### What I learned

A program focused entirely on documentation can still depend on package bindings supplied by other roadmap milestones. In contrast, a standard generic method documentation check exercised inheritance and user-defined reader and writer methods on real objects. Its successful comparison justifies the additional coverage independently of any missing ordinary functions.

### What was tricky to build

The archival registration and reference both succeeded in the unresolved program. Only the first missing binding appears in the exception. The harness walks the exact standard function list with FBOUNDP beforehand to discover the remaining 25 gaps without invoking a host effect. It uses that list as diagnostics and a bound on permitted omissions.

### What warrants a second pair of eyes

The missing-binding outcome is specific to the one ordinary function sweep. The field history=upstream-only says SBCL and the archive agree but the VM cannot provide the packet. Do not sum the Gate verdicts as a number of paired identities. The structure replay also has a substantial overlap with previous work.

### What should be done in the future

Revisit the missing function list with the system construction and environment owners. The current comparison automatically ceases to accept the unpaired outcome once all the functions exist. Preserve the raw ledger of this run for historical reconciliation.

### Code review instructions

Check the RT observer, the closed list of known absent names and their independent discovery, then verify the new ledger's only null entry. Compare the ordered identity sets against the CL-014D union. Recreate the five-suite request after changes to shared harness code.

### Technical details

The j2 through j6 logs live in the external Gate job cache. The ticket contains the combined verdict, selected summary lines, evidence ledgers, scripts and focused diagnostics. This is a local x64 correctness campaign. Cross-host checks and timing belong to the parent campaign.

**Commit** 7bf7e2d contains the documentation comparison and the combined qualification evidence. `docmgr doctor --ticket CTK-CL-015` reported all checks passed. The scoped `git diff --check 9eb47fc..HEAD` emitted no diagnostics. All temporary Gate links owned by this campaign were removed.
