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
RelatedFiles: []
ExternalSources: []
Summary: "Trace object registrations through source, reference and VM evaluation."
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
