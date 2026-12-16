---
Title: Diary
Ticket: CTK-OS-001
Status: active
Topics:
    - architecture
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-16T08:19:02.789235483-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1: Establish the source boundary

The checkout was on ctk/common-lisp-world with unrelated files. I made a separate sibling worktree and rebased its new branch onto the fetched compiler main. The external project is already a desktop with two predecessors. Importing just the DSP folder would lose its users.

### Prompt Context

**User prompt (verbatim)**

> One reason I am building tis compilelr-toolkit (rebase main, make a new worktree) is to work on programming-language driven operating system design, around capability based / message passing / mobile processes / all that. I want to add a os/ section to the repository, including a os/textbook section where we migrate my external textbook draft into the repo, and ten also build and integrate the designs in there, also existing design like /home/manuel/code/wesen/2026-12-13--pulse-ir which already includes and pins compiler-toolkit, so it gets evolved as compiler-toolkit changes. The textbook code and setup is at ~/Downloads/programmable-os-workspace.zip .
>
> Create a new worktree and a first docmgr ticket which is to integrate the textbook and pulse IR into the main compier-toolkit repository, where we will build many different OS prototypes and real OS, mirroring a bit the research and prototypes and full featured language support in apps/
>
> Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
>
> Then implement, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

**Assistant interpretation** Bring both executable projects under the same revision and test policy.

**Inferred user intent** Let language and OS experiments inform one another without pin maintenance.

### What I did

- Ran git worktree add -b ctk/os-001 ../compiler-toolkit-wt/os-001 origin/main, then git rebase origin/main after fetching.
- Compared git status, git log HEAD..origin/main and ls-remote in the Pulse checkout. Inspected ZIP inventory, entry point, publication status, chapter claims and Pulse verifier.

### Why

- Remote Pulse main includes operation views and the standard Mid plan. The local checkout at 0a1216f has a modified gitlink and is eleven commits behind.

### What worked

- git -c core.sshCommand='ssh -4 -o ConnectTimeout=8' fetch origin main brought in ab414dc. The original git fetch origin main eventually finished too. Node v24.18.0 and docmgr status --summary-only worked.

### What didn't work

- git -c core.sshCommand='ssh -6 -o ConnectTimeout=8' ls-remote origin refs/heads/main gave "ssh: connect to host github.com port 22: Connection timed out". The same read over -4 returned ab414dc. No network settings changed.
- git branch --unset-upstream reported "fatal: branch 'ctk/os-001' has no upstream information". Already in the desired state.

### What I learned

- The archive contains a second compiler pin in executable form. build.js embeds lib/ctk.bundle.js and Node loads it too.

### What was tricky to build

- Book scripts use CommonJS under an ESM root. Give the book a package boundary and regenerate its bundle before requiring any sketch.

### What warrants a second pair of eyes

- Review exclusions against the original ZIP and the tracked workbench tree.

### What should be done in the future

- Check both consumers through the scheduler on compiler changes.

### Code review instructions

- Compare the guide with apps/wasm/src/index.ts and apps/js/package.json exports.

### Technical details

- Pulse fa05ab839fa615759c05a8ef2ce09248c4288956. Archive SHA-256 c213e4287440874dc62b96bb72abe6d147fd58c484290b49df0af9db114a67c9.

## Delivery

remarquee upload bundle returned OK: uploaded CTK-OS-001 From executable chapters to PatchOS.pdf -> /ai/2026/12/16/CTK-OS-001. This is the pre-implementation design.
