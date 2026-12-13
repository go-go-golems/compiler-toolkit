---
Title: Diary
Ticket: CTK-JS-APPS-008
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
LastUpdated: 2026-12-13T09:52:58.711259786-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary


## Step 1 — Establish the target and publish the guide

Starting at 32c6d43, I traced the boundary of APPS-007 and the first x64 operations beyond it. The new ticket covers whole-program assembly in the native compiler.

### Prompt Context

**User prompt (verbatim)**

<pre>
ok, continue. new ticket + design document as usual, Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.


Then implement, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

and when done  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
 Commit and push the bsidian vault when done (go-go-parc vault).
</pre>

**Interpretation**  Extend the native compiler through the x64 backend. Keep the system assembler and linker, verify execution and publish a separate technical article.

### What I did

Created the ticket, tasks and documents using docmgr. Read the previous receipt, its native Mid artifact and the backend. Wrote an intern guide tracing both programs through allocation, assembly and linking.

### Why

The earlier integer-only assembly experiment omitted the top-level caller. The whole-program path tests a backend working on hundreds of functions and an image.

### What worked

The Node JSON probe over APPS-007 scripts/work/program.mid counted 5,530 i64 constants including 39 outside both short immediate ranges. `docmgr doctor --ticket CTK-JS-APPS-008` passed. `remarquee upload bundle ttmp/2026/12/13/CTK-JS-APPS-008--bootstrap-native-whole-program-x64-assembly/design-doc/01-from-javascript-source-to-native-whole-program-assembly.md --name "CTK-JS-APPS-008 - Native Whole Program Assembly" --remote-dir /ai/2026/12/13/CTK-JS-APPS-008 --toc-depth 2 --non-interactive` returned `OK: uploaded CTK-JS-APPS-008 - Native Whole Program Assembly.pdf -> /ai/2026/12/13/CTK-JS-APPS-008`.

### What didn't work

The path helper ran `echo $T/design-doc/01-*.md` before document creation. zsh reported `no matches found` for the uncreated guide. The subsequent docmgr commands created it normally.

### What I learned

The emitter computes fixed signed and unsigned limits with BigInt powers. The existing exact word operations can compare literals directly.

### What was tricky to build

Distinguishing the outer compiler build from the actual target compile determines which output to link and which process to measure.

### What warrants a second pair of eyes

The selected body set is training-specific. The receipt must separate omitted functions from selected failures.

### What should be done in the future

Run the integrated compiler, then inspect failures before making any additional runtime change.

### Code review instructions

Start at design-doc/01 and compare sources/input.json with x64/emit.ts emitImm. $S denotes this ticket’s scripts directory, $B denotes APPS-007/scripts, $W is $S/work.

### Technical details

I normalized each i64.const attribute with BigInt.asIntN(64, value) and counted x < −2147483648 or x >= 4294967296. These are IR counts. The upload confirms cloud delivery only.

## Step 2 — Compose the two compilation stages

After 5500a9d delivered the design, I connected whole-program lowering to the x64 backend in the bundled entry. Training completed and all selected compiler bodies reached the outer backend.

### Prompt Context

See Step 1.

### What I did

Extracted the APPS-007 training and compiler build into train.mjs and build.mjs in that ticket. Both tickets keep their entry sources explicit. The training context provides TextEncoder. Replaced the x64 emitter’s BigInt powers with their exact hexadecimal values. Added separate native generation and direct cc linking commands.

### Why

Using a single in-memory call avoids writing and re-reading Mid. Sharing the build avoids two copies of coverage matching, heap configuration and refusal checks. The Node training context needs the same encoder that the native runtime already provides.

### What worked

`batch bash $S/05-bootstrap.sh` reported 1,757 entered ranges and 4,857 imported functions. All 1,811 selected functions reached linking without a lowering rejection. The host counted 2,997,330 output bytes during coverage and retained no target text.

### What didn't work

The source frontend still reports `ctor` with `new.target (at 474713)` in the host-only helper. It is outside selection. The integrated native execution is pending at this checkpoint.

### What I learned

The selection is larger than APPS-007 by 461 functions. The change reaches allocation and assembly emission even with optional optimization disabled.

### What was tricky to build

The outer build uses compileToSo to build the compiler. Using that API on the inner program would repeat the host backend. The inner link accepts an assembly path directly.

### What warrants a second pair of eyes

Review the four emitter changes against the boundary examples. Check the target entry at scripts/01-train.mjs and the only consumer at scripts/04-check.mjs.

### What should be done in the future

Examine the outcome of native generation and linking before drawing a conclusion.

### Code review instructions

The script sequence is 00-run for Node invocation, 01-train for the bundle, 02-build for the compiler, 03-generate for isolated generation and 04-check for execution. The serial wrapper is 05-bootstrap.sh.

### Technical details

The source digest begins 48bec558. The compiler has two 512 MiB semispaces, as in APPS-007. The host cap of 20 GiB and the stack setting also come from that working build.

## Step 3 — Link the emitted module and observe its argument conventions

The first full run of 92a3abd succeeded. I checked both execution and the values actually passed between native entries.

### Prompt Context

See Step 1.

### What I did

Saved the receipt, selected assembler lines and disassembly in sources. Added a build-specific GDB diagnostic. `objdump --version` reported GNU Binutils 2.42, and `objdump -d -Mintel --disassemble=__ctkw_f313 "$W/program.so"` showed an eight-instruction body.

### Why

An arithmetic result alone does not show which implementation ran. The trace distinguishes the direct typed callee from the uniform entry and verifies the value passed to the console.

### What worked

`batch bash $S/05-bootstrap.sh` exited 0. The assembly occupied 2,997,331 bytes and the linked program 591,000 bytes. Both Node and the program printed `42` followed by a newline. `batch bash $S/06-call.sh` observed EDX 21, a low double of 42 in XMM0, and one ConsoleLog argument with bits 0x0000002a00000000. `batch npm run check -w packages/backend` passed both TypeScript configurations.

### What didn't work

No runtime failure occurred in this build. No gate, full suite or timing run was requested. The experiment leaves the unselected ctor refusal in the receipt.

### What I learned

The outer Node builder peaked at 9,035,496 KiB. The native producer peaked at 1,063,168 KiB. They compile different programs. The existing semispace sizes sufficed.

### What was tricky to build

The APPS-007 Mid metadata identifies index 313. In the actual output the caller loads 21 into EDX and calls this symbol. At function entry the top of the stack holds the return PC. A one-shot breakpoint there lets GDB read the returned value before the caller changes it.

### What warrants a second pair of eyes

The GDB helper uses Linux x64 conventions, this function numbering, the runtime memory base in r15 and the host call site at wasi-host.c:1000. It is a diagnostic and does not constrain future code generation.

### What should be done in the future

Publish the article with the linked evidence. The next independent engineering test would use the compiler as the input program.

### Code review instructions

Read the lines prefixed 106664 through 106744 in sources/caller.txt with sources/direct.txt. The branch to the untagged adapter abort is explained by whole.ts defineAdapter.

### Technical details

The assembly includes 314 numbered function bodies. The result file is a small receipt. Large artifacts remain under scripts/work.

## Step 4 — Account for ELF bytes and measure existing tree shaking

The user asked two follow-up questions while I prepared the report.

> why did you use GDB? and how big is the generated binary for twice itself, once in ELF?
>
> If I understand, you compiled ctk into native, then used ctk to compile `twice` to x86 native?

> which why is it 591 kB? what is so big in it, and how much could we shake (if we even have a shake step)?

I distinguished static size, dynamic calling convention and a host-side experiment using the existing Mid passes.

### Prompt Context

See Step 1.

### What I did

Checked the linked ELF with readelf, objdump, nm and size. Joined text symbols to rtq builtin names, counting each address once. Wrote scripts/07-size.mjs to reproduce three host builds and exercise stripped copies of all four artifacts. Added the size analysis to the ticket article.

### Why

Disabling heap verification lowered a constant flag to zero. The unsimplified branch still contains a call and keeps the verifier reachable. The experiment tests the effect of simplifying only the collector and then the rest of the program.

### What worked

GNU readelf, objdump and strip reported version 2.42. A Node import probe confirmed that simplifyFunction and removeDeadFunctions are functions. `batch bash $S/00-run.sh 07-size.mjs` reproduced the native 591,000-byte control size and reduced it to 520,560 or 508,272 bytes before stripping. The smallest stripped file was 481,056 bytes. All stripped programs matched Node.

### What didn't work

No experimental build failed. The production build still has two constant-false verifier calls and retains 11 removable functions. I kept the pass-order change experimental because the follow-up requests attribution and an estimate. No broader compiler default was changed.

### What I learned

Of the 321,711 text bytes, named rtq functions explain 313,024. The module also retains 198,808 bytes of startup image. Slot pruning cannot compact this already finalized data.

### What was tricky to build

ELF aliases can double-count functions. Strip has different savings in different variants. Savings are calculated relative to the original file, without adding unrelated opportunity estimates.

### What warrants a second pair of eyes

Verify the collector with explicit verification enabled before changing pass ordering. A proof that a method is uncallable is insufficient to delete an observable property.

### What should be done in the future

Investigate fixed-array owners and an early branch-cleanup pass. Treat the host measurements as an experiment until native builds reproduce the change.

### Code review instructions

The report is in design-doc/02. Start at section 7 and compare sources/size.json, runtime.txt and elf.txt. See scripts/07-size.mjs for the isolated variants.

### Technical details

GNU readelf reported 22 bytes for __ctkw_f313, 43 for the uniform stub, 544 for the top-level script and 32 for the command entry. The separate GDB diagnostic checked actual values. The acceptance run does not depend on GDB.

## Step 5 — Publish the complete project report

The report and evidence were committed in 97ef240. I copied the full report body to a new dated project note, checked the copy, committed just the article and pushed go-go-parc.

### Prompt Context

See Step 1 and the follow-ups in Step 4.

### What I did

Applied the vault's project-report metadata and kept all sections, tables, diagrams and assembly excerpts. Checked the copy with `cmp`. Used `git commit --only` for the new file and `git push origin main` in go-go-parc.

### Why

The vault should stand alone for a reader who cannot access the local worktree.

### What worked

The vault commit c7e8e8d added one article. The push reported `632e736..c7e8e8d  main -> main`. The uploaded design is distinct from the later article.

### What didn't work

`docmgr doctor --ticket CTK-JS-APPS-008` reported `frontmatter delimiters '---' not found` for scripts/work/size.md. This was an ignored partial draft already included in the report. I renamed the draft size-section.txt and reran doctor successfully. The copy command reported a portability warning for cp -n. The destination was new and cmp succeeded.

### What I learned

Docmgr inspects Markdown even in ignored generated directories.

### What was tricky to build

The article distinguishes measured host variants from the unchanged production compiler.

### What warrants a second pair of eyes

The measured size reduction applies to this one script. A later change to production needs separate correctness evidence.

### What should be done in the future

Compare branch simplification before reachability in ordinary and verification builds.

### Code review instructions

Open the dated vault project report and section 7 for the size study. Review scripts/04-check.mjs and 07-size.mjs separately.

### Technical details

The article is `Projects/2026/12/13/PROJECT REPORT - CTK-JS-APPS-008 - How a native JavaScript compiler generated the code for its own runtime.md`. No compiler branch was pushed. The vault's two pre-existing untracked paths were left untouched.
