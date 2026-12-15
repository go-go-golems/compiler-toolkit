---
Title: File access and pathname diary
Ticket: CTK-CL-014C
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/node-files.ts
      Note: Linux provider.
    - Path: repo://apps/common-lisp/src/world/file-system.ts
      Note: Shared policy and memory provider.
    - Path: repo://apps/common-lisp/src/world/files.ts
      Note: Physical file operations and OPEN decisions.
    - Path: repo://apps/common-lisp/src/world/path-operations.ts
      Note: Pathname primitives and logical translation lists.
    - Path: repo://apps/common-lisp/src/world/path-pattern.ts
      Note: Merge, wildcard and translation semantics.
    - Path: repo://apps/common-lisp/src/world/pathnames.ts
      Note: Pure pathname parsing and component identity.
    - Path: repo://apps/common-lisp/src/world/unit.ts
      Note: Compiled pathname literal relocation.
    - Path: repo://apps/common-lisp/test/files-provider.test.ts
      Note: Provider boundary tests.
    - Path: repo://apps/common-lisp/test/files.test.ts
      Note: Stream integration tests.
    - Path: repo://apps/common-lisp/test/pathnames.test.ts
      Note: Pattern and host regression tests.
    - Path: repo://ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/sources/20-logical-log.txt
      Note: SBCL and VM result packets plus both focused test modes.
ExternalSources: []
Summary: Pathname semantics, translation and provider authority.
LastUpdated: 2026-12-15T13:55:35.123735597-05:00
WhatFor: Review file operations through both providers.
WhenToUse: Changing the runtime path or provider services.
---

# File access and pathname diary

## Step 1 — Check namestring and provider behavior

I read the uploaded entry revision and examined the ownership boundaries in the collector, compiled literal pool, stream interface, and MemFS.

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

**Assistant interpretation** Implement pathnames, translation, file operations and explicit providers alongside the coordinated stream and reader work.

**Inferred user intent** Make file operations usable as a foundation for system loading while keeping ambient host access out of the compiler.

### What I did

- Reviewed [MERGE-PATHNAMES](https://www.lispworks.com/documentation/HyperSpec/Body/f_merge_.htm), [TRANSLATE-PATHNAME](https://www.lispworks.com/documentation/HyperSpec/Body/f_tr_pn.htm), [LOGICAL-PATHNAME-TRANSLATIONS](https://www.lispworks.com/documentation/HyperSpec/Body/f_logica.htm), [OPEN](https://www.lispworks.com/documentation/HyperSpec/Body/f_open.htm), [CLOSE](https://www.lispworks.com/documentation/HyperSpec/Body/f_close.htm) and [EQUALP](https://www.lispworks.com/documentation/HyperSpec/Body/f_equalp.htm).
- Extended the initial Node probes with durable writes, link and rename publication, directory enumeration and no-follow metadata under an opened directory in a new temporary tree. Recorded thirteen SBCL packets with the working directory also confined to the test tree.
- Built pathname readers, namestrings, components, portable literals, structural comparisons and hashes. Wrote iterative component matching with star capture and a variable-length directory operator.

### Why

Two physical names with the same printed spelling can have different version components. Keeping a private serialized tuple behind the nominal Lisp record preserves that distinction and avoids embedding a live translation environment in the compiled unit. Decimal versions remain exact across worlds.

### What worked

The [reference run](../sources/20-sbcl.txt) on tree 59a8e87f62bcc90f passed. The [packets](../sources/20-sbcl-log.txt) included case-sensitive physical names under both EQUAL and EQUALP, and case conversion during logical translation. The [first implementation run](../sources/20-paths.txt) on c21a58483628657a passed two tests in each mode. These cover a 30-digit version, shared pathnames, noncanonical physical components, wildcard depth and replacement.

### What didn't work

The initial reference command was `npm run -s gate -- test --here --base a428eb0 --no-supersede --suites cl/files` with 58-files.ts linked. SBCL rejected the third argument NIL in PARSE-NAMESTRING. Its [log](../sources/20-probe-log.txt) includes `Constant NIL conflicts with its asserted type (OR STRING PATHNAME SYNONYM-STREAM FILE-STREAM).` I supplied *DEFAULT-PATHNAME-DEFAULTS* and resubmitted the same command. The host descriptor probe succeeded in both runs.

### What I learned

SBCL can return a nonempty tail of a list as the truth value of WILD-PATHNAME-P. Normalizing generalized booleans is necessary when checking this operation across runtimes.

### What was tricky to build

A recursive directory wildcard can legally consume no directories. Matching keeps the last such position and retries with a longer capture if the fixed suffix fails. Entity comparison uses a private record tag so unrelated records retain identity semantics.

### What warrants a second pair of eyes

Physical pathnames distinguish representation from provider coordinates. Validate whole path segments in the providers even after physical conversion. Linux [O_NOFOLLOW](https://man7.org/linux/man-pages/man2/open.2.html) applies only to the final segment. [rename](https://man7.org/linux/man-pages/man2/rename.2.html) changes directory entries directly.

### What should be done in the future

Install the shared OPEN policy, positioned files, provider boundary checks, directory enumeration and host-facing transfer tests. Coordinate the reader and printer once available.

### Code review instructions

Inspect pathnames.ts and path-pattern.ts first. Then check equality.ts, hashing.ts and unit.ts. Reproduce by linking gate/58-files.ts, running the command above inside tmux and unlinking only 58-files.ts.

### Technical details

The file's literal pool stores component data independent of World. Repeated references still use the existing UnitBuilder slot map. EQUALP on a physical pathname uses the same case-sensitive identity as EQUAL. The logical grammar normalizes names to uppercase during parsing.

## Step 2 — Bind logical hosts and implement positioned providers

I added the standard component operators, a shared file request and both file providers. Physical names can be parsed and compared without any installed authority. A provider receives only a directory-relative sequence of validated strings.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Preserve the existing WASI tree, supply explicit authority to a Linux subtree and make the same OPEN policy apply on both.

**Inferred user intent** Build real file operations suitable for use by a persistent compiler session.

**Commit (code)** 6ecb998 — Preserve Common Lisp pathname components through comparison, translation and loading.

### What I did

- Installed dynamic defaults, case conversion, indexed namestring parsing, component-level wildcards and logical translation rules. Rules retain detached pathname data and getters construct fresh Lisp objects.
- Implemented a shared policy for existing and absent files. New files are created exclusively. Supersession and new versions use staged replacement. RENAME preserves a backup with one or more trailing tildes. RENAME-AND-DELETE keeps the old file until successful replacement. OVERWRITE and APPEND modify the live file.
- Reused MemFS file and directory nodes. Implemented explicit offsets, holes, growth, and a weakly keyed timestamp for files written through this adapter.
- Implemented nodeFiles in its own host module. A root descriptor remains owned by the host. Each open handle retains the authorized parent directory descriptor until close. Each directory open applies O_DIRECTORY and O_NOFOLLOW. Regular file access rejects symbolic links and hard-link aliases. A failed publication discards the staged inode only if its name still refers to the same file.
- Connected OPEN to the stream layout and byte-file handoff. Pathname-only and direct provider tests can run before the coordinator finishes the Stream service.

### Why

A plain path concatenation can cross a symlink in a parent directory. Resolving a single component from an already opened directory descriptor prevents that traversal. Creating a new file with O_EXCL protects against concurrent creation after the policy decision. A descriptor still refers to its inode after an ordinary namespace rename.

### What worked

[Tree 08d9bf98897ec3ae](../sources/20-providers.txt) passed the first five tests in both modes. [Tree 77da783237bcaf4a](../sources/20-host.txt) passed six per mode after adding host translation, dynamic binding, non-BMP indexing and a missing-parent NIL return. The [log](../sources/20-host-log.txt) includes the Linux sentinel fixture. The test changed the publication target to a symlink after opening, rejected publication, and read the external sentinel unchanged.

### What didn't work

The first tmux submission of the provider tests was not started. Automatic approval reported `The automatic permission approval review did not finish before its deadline. Do not assume the action is unsafe based on the timeout alone. You may retry once, or ask the user for guidance or explicit approval.` Retrying the same command once succeeded.

```sh
tmux new-session -d -s cl014cfilesproviders '(npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/58-files.ts && npm run -s gate -- test --here --base a428eb0 --no-supersede --suites cl/files; npm run -s gate -- unlink 58-files.ts) > ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/sources/20-providers.txt 2>&1'
```

### What I learned

Missing ancestors and missing final components both need to honor IF-DOES-NOT-EXIST NIL. The first memory implementation raised an error for the former in the helper that opened the parent. I corrected it before the combined provider and pathname test.

### What was tricky to build

Opening a new direct file and superseding an existing file need different abort paths. A direct newly created file must be removed only while it still occupies its original slot. An existing file must survive aborted supersession. An in-place overwrite cannot be undone after the write reaches the inode.

### What warrants a second pair of eyes

The Linux provider assumes host-managed ancestors, mounting policy and no adversarial hard-link insertion. The separate staging name can be visible to directory observers before publication. The provider does not provide multi-process transaction isolation. Directory entry replacement uses Linux same-directory rename.

### What should be done in the future

Run complete source-level packets and WITH-OPEN-FILE transfers once the reader, printer, session and stream service are connected. Review failures against the active host and transparent implementation differences.

### Code review instructions

Read the policy in file-system.ts, then node-files.ts alongside files-provider.test.ts. Inspect the stream transfer boundary in files.ts and dynamic defaults in path-operations.ts. Run the command above with a new session and log name.

### Technical details

File metadata reports Unix milliseconds to the Lisp layer and converts to whole seconds from 1900 there. Files written outside the memory adapter can lack an available timestamp. USER-HOMEDIR-PATHNAME returns NIL since the provider grants no home directory. An installed logical host can be reused without a loader. Unknown translation tables need an explicit SETF because this session has no external host catalog.

## Step 3 — Execute real file operations and verify packets against SBCL

I connected the focused test suite to the coordinator's live Session and Streams integration. The memory and Linux adapters now execute the same VM file operations under collection stress. The file system effects of a small portable program are compared independently with SBCL.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Demonstrate that portable literals, dynamic defaults, logical host policy and ownership rules compose with real file operations and nonlocal control transfers.

**Inferred user intent** Establish reproducible behavior for applications that load and process files from multiple sessions and host providers.

**Commit (code)** f020b99 — Add logical hosts, positioned memory and Linux providers and Common Lisp file operations.

**Commit (code)** 32223cf — Verify VM file outcomes against SBCL and preserve logical and relative rename targets.

### What I did

- Compared thirteen pathname forms through both implementations. The reference and VM both normalize generalized boolean values before printing.
- Added fourteen filesystem forms to the supplemental comparison. Each run creates a new temporary directory for SBCL and an empty MemFS for the VM. The programs use their own relative paths. Compared the final bytes of the renamed text file and a two-byte binary file before cleaning up the fixtures.
- Exercised selected Linux and memory operations through Machine.call with the real Streams instance. Checked file metadata, direct and displaced names, closed-stream queries, UTF-8 seek positions, NIL returns, append, explicit supersession abort, recursive enumeration and cleanup.
- Checked source compilation into a new stress-collecting Session. Checked #P in EQUAL and SXHASH and the FILE-ERROR-PATHNAME payload before installing any provider.
- Added [GET-UNIVERSAL-TIME](https://www.lispworks.com/documentation/HyperSpec/Body/f_get_un.htm) using the same conversion from Unix milliseconds as FILE-WRITE-DATE. Corrected [RENAME-FILE](https://www.lispworks.com/documentation/HyperSpec/Body/f_rn_fil.htm) so the primary result can be a logical pathname and the remaining two are physical truenames.

### Why

The Lisp program needs the requested pathname to retain host information, while filesystem operations must use a physical identity. A filename comparison alone cannot catch silent corruption in append, overwrite or element-width conversion. The two byte comparisons check the actual data retained at the end of the program.

### What worked

| Run | Result |
|---|---|
| [047f9325e5973dcf](../sources/20-packets.txt) | 13 SBCL pathname result packets, six focused tests per check mode |
| [d08c8f5e5d976c2a](../sources/20-resolved.txt) | Relative rename corrected and nine tests per mode |
| [b4333458590083a1](../sources/20-roundtrip.txt) | 27 packets, two byte comparisons, nine tests per mode |
| [21ba36cd7e766a51](../sources/20-logical.txt) | 27 packets, two byte comparisons, ten tests per mode |

The [final focused job](../sources/20-logical-log.txt) observed text octets 88, 108, 112, 104, 97 and 33. They spell Xlpha! after overwriting the first letter and appending punctuation. Binary output contained 0 and 255. The file produced by an aborted creation was absent in both systems. The coordinator's earlier [integration run](../sources/c14-join1.txt) passed 479 application tests in both check modes and typechecked tree cb808487d8fc6c2e. That run predates the final edits.

### What didn't work

The [namespace request](../sources/20-namespace.txt) failed both VM fixtures at RENAME-FILE. The exact command was `npm run -s gate -- test --here --base a428eb0 --no-supersede --suites cl/files` with 58-files.ts linked. The [Linux error](../sources/20-namespace-log.txt) was `Error: ENOENT: no such file or directory, open '/proc/self/fd/24/src'`. The memory error was `Error: directory does not exist`. When merging the name part into src/a.txt, the missing directory first inherited src and then entered the relative-directory path, producing src/src/part.txt. I now merge relative segments only when the supplied pathname has a directory.

### What I learned

The logical translation loop must permit multiple rules within the same host. A host can direct a source subtree under a second prefix and match a more specific rule there. Cycle detection now uses the full current component state. The new test covers a same-host transition and final physical target. Nonterminating user rules that grow forever without repeating an exact state are outside this protection.

### What was tricky to build

The lexical binding of a stream inside WITH-OPEN-FILE does not confer filesystem authority. The stream acquires a handle only from the selected provider. On a THROW, cleanup aborts the staged replacement and the old file remains. The test reads the old byte sequence directly from MemFS after the transfer.

### What warrants a second pair of eyes

The pinned ANSI archive has SHA-256 751860c5cc616b4868b94fd8288cbb168347e061cff747504355d03fe36635c9. I reviewed the selected chapters by reading archive source, without executing their bodies outside Gate. I sent the following candidate and fixture findings to the coordinator.

- The inventory locates 214 original pathname and 87 original file forms. These are source counts. The coordinator owns selection, execution and classification.
- Include auxiliary/pathnames-aux.lsp for could-be-pathname-designator and explode-pathname. Include the *null-pathname* definition before make-pathname-test in pathnames/make-pathname.lsp. Preserve the conditional definitions of delete-all-versions. Auxiliary macros include signals-error, signals-error-always, notnot-mv, notnot, equalt, equalpt and do-special-strings.
- Use a private directory and isolated corresponding memory tree. Supply CLTEST and CLTESTROOT translations for both, rooted within their own fixtures. Create the .txt fixtures named directory-namestring, enough-namestring, ensure-directories-exist, file-author, file-error, file-namestring, file-write-date, host-namestring, logical-pathname, pathname, probe-file and truename. Keep nonexistent and scratch absent before their tests.
- Separate tests requiring LOOP over *pathnames* or *logical-pathnames*, FILE-ERROR-PATHNAME.1 through .6 using CLASS-OF and FIND-CLASS, and DIRECTORY.8 requiring at least thirty directory entries. Do not interpret an empty directory as the intended DIRECTORY.8 baseline.

### What should be done in the future

The coordinator will record cumulative differential and multi-host qualification. Further deployments should choose a host-controlled translation catalog before using LOAD-LOGICAL-PATHNAME-TRANSLATIONS for new names. The current service uses explicit SETF declarations. A concurrent multi-writer service would need a stronger publication and conflict contract than the current trusted root.

### Code review instructions

Read the three app files files.test.ts, files-provider.test.ts and pathnames.test.ts. Review the paired SBCL forms and temporary tree ownership in scripts/20-files.mjs. Compare the failed and corrected logs. The focused command is repeated here with configuration management.

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/58-files.ts
npm run -s gate -- test --here --base a428eb0 --no-supersede --suites cl/files
npm run -s gate -- unlink 58-files.ts
```

### Technical details

The tests reuse Heap stress collection and the existing byte stream layout. The Linux fixture opens an explicit temporary root. The host closes each provider independently after stream disposal. The positioned read cache is owned by the stream service with a Linux block size from fstat. Timing and cross-host qualification remain separate coordinator activities.
