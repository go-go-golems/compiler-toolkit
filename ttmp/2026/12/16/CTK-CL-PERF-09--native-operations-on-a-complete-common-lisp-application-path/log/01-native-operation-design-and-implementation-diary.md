---
Title: Native operation design and implementation diary
Ticket: CTK-CL-PERF-09
Status: active
Topics:
    - testing
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Independent notes for the guarded operation study."
LastUpdated: 2026-12-16T15:13:54.312231961-05:00
WhatFor: "Keep design assumptions, probes, failed attempts and decisions reproducible."
WhenToUse: "Review each step alongside its source change and evidence."
---

# Native operation design and implementation diary

## Step 1: Relate the cost of a single request to a complete workload

I started from `23216db` in the isolated `ctk/cl-perf-09` worktree at `/tmp/ctk-perf09-reads`. I followed the path from a report's source form to a call that cannot stay inside generated code. One immediate question was whether a cheap primitive can force the publication of every suspended caller. The previous measurements answer that question for a controlled example. They leave open which primitives account for time in the application.

### Prompt Context

**User prompt (verbatim)**

> ok, create the tickets, for each Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
> Adjust when and if needed and update the design docs accordingly.
>
> Then work on them, in parallel if appropriate, and after each big milestone,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** — Own CTK-CL-PERF-09, connect the existing call, heap and window contracts to a measured operation family, then implement and measure it after the design upload and profile are available.

**Inferred user intent** — Reduce the measured distance to SBCL through general compiler improvements. Supply enough detail for an intern to reproduce the analysis, find the guard that makes an operation legal and decide when to reject a performance hypothesis.

### What I did

- Read `AGENTS.md`, the toolkit README, guide, design and API policy, the two required Gate chapters and the feature-test playbook. Read the docmgr, diary, git and textbook skills.
- Probed `docmgr status --summary-only` in the isolated worktree. It found the local ticket tree and 216 tickets. Inspected the ticket, document, task and relation interfaces before using them.
- Created the workspace and independent diary. Recorded the measured baseline from PERF-07 and inspected `native.ts`, `native-sites.ts`, `native-mid.ts`, `native-stack*.ts`, `native-transfer.ts`, `heap.ts` and the language primitives.
- Coordinated the call-site boundary with PERF-10. That work owns the continuation protocol. Operation guards may require extra inputs after the function cells and before the first packed frame. Any read there must be valid each time generated code resumes.

### Why

A single primitive request can change what the runtime must expose to a caller. The experiment needs separate counts for operation hits, service exits, published callers, transfer words and wall time.

### What worked

The existing selector, generated miss branch and verified window already define where an operation may run and where the original bytecode must resume. The PERF-07 data preserve both a representative service and a leaf-only intervention.

### What didn't work

No command failed in the initial inspection. Existing timings cannot identify the expensive operator in the report. Their counts aggregate all the calls.

### What I learned

The ordinary entry, loop and packed stack can each recognize operations. Adding a new name to a recognizer shared by all three is safe only if every consumer understands the new operation and can supply its proof.

### What was tricky to build

A projected field can contain another heap object. The field word remains useful as an ordinary Lisp value, but treating it as another projected object without a fresh identity and shape check would read the wrong state after mutation or a service.

### What warrants a second pair of eyes

Review any plan that retains a literal from a peer after its function is rebound. Confirm that a diagnostic observer cannot create an unaccounted re-entry between projection and use.

### What should be done in the future

Use PERF-08 to choose an operation family. Keep the profile and observer separate from clean timings. Ask the coordinator to publish the reviewed guide before code changes.

### Code review instructions

Start with the guide's evidence table, follow a failed guard to `Machine` and compare the scope of the proposed proof with the existing window verifier. No new compiler behavior is claimed in this step.

### Technical details

```sh
docmgr ticket create --ticket CTK-CL-PERF-09 --title 'Native operations on a complete Common Lisp application path' --topics testing,tooling
docmgr doc add --ticket CTK-CL-PERF-09 --doc-type design-doc --title 'Keeping common Lisp reads and calls in generated code'
docmgr doc add --ticket CTK-CL-PERF-09 --doc-type log --title 'Native operation design and implementation diary'
```

The task IDs and file relations are in `tasks.md` and the document frontmatter. The source commit for the application is `23216db`. The archived timings belong to the PERF-07 study and keep that study's revisions.

### Guide review and validation

I reread the worked example as an intern and checked the route from the transfer planner into `Machine.drive`. The VM instruction counter excludes service requests that still cause a machine step. I made that distinction explicit in the table commentary. I also clarified that building a diagnostic graph does not link an executable. The first link check resolved all 38 design references and four index references. `docmgr task check --ticket CTK-CL-PERF-09 --id bwa5` marked the trace complete. `docmgr doctor --ticket CTK-CL-PERF-09 --stale-after 30` returned `All checks passed`. Gate and timing runs await the measured operator selection.

Two filename probes needed correction while preparing the reproduction instructions.

```text
$ rg 'native|cl/' .gate.d/*lisp*.ts | head -14
zsh:1: no matches found: .gate.d/*lisp*.ts

$ rg -n 'g\.suite|timing|50-time|bench/uu.sh' ttmp/2026/12/16/CTK-CL-PERF-07*/gate/*50* | head -8
zsh:1: no matches found: ttmp/2026/12/16/CTK-CL-PERF-07*/gate/*50*
```

Listing the directories showed the shared workspace suite in `.gate.d/10-suites-packages.ts` and the sustained-service timing definition in the PERF-07 ticket's `gate/82-service.ts`. The guide now uses the actual linked file names. The two PERF-07 receipts confirm run IDs `r11047` and `r11054`.
