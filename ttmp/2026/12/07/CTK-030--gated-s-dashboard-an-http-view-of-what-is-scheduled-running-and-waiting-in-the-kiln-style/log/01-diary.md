---
Title: Diary
Ticket: CTK-030
Status: active
Topics:
    - tooling
    - testing
    - ci
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Diary of the gated dashboard ticket"
LastUpdated: 2026-12-07T21:48:03.770389299-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1: The ticket and the design

The user asked for an HTTP dashboard for gated while CTK-029's final `pr` request was running. That turn had already
established that gated is one server on uu, reached through an ssh-forwarded unix socket, with no HTTP side and
nothing to view but CLI text. This step creates the ticket and writes the design (design-doc/01): a read-only page and
a JSON plus Server-Sent Events API, served by the server on uu's loopback interface and reached with `npm run gate --
dashboard`, in the style of the user's *Scheduling Verification* book. Nothing is implemented yet.

### Prompt Context
**User prompt (verbatim):** "I see. Can we add a nice HTTP dashboard to view what is going on as things are
scheduled. Use the style CSS / widgets of @~/Downloads/Scheduling Verification.zip . ? Make a new docmgr ticket and
design document."
**Assistant interpretation:** a new docmgr ticket with a design document for a live scheduling dashboard, using the
zip's CSS and widgets; implementation later.
**Inferred user intent:** watch what gated schedules, runs and waits on, in a page that looks like their own system.
**Commit (code):** N/A (docs only; see the commit that adds this ticket)

### What I did
- `unzip -l ~/Downloads/"Scheduling Verification.zip"`: `index.html` (87,072 bytes) and `book.json` (663,315 bytes).
  Unpacked into a new empty directory (`/tmp/schedviz-zip-14Iv`), read with `python3 -I`, never run; sha256
  `62c0a5f005626ff03686524f3791545a08b58b44f4ce78f4dd8c24c0336c195d`. Not committed.
- Listed its style sheet (42,229 characters, 178 classes) and read the rules of the widgets a dashboard needs
  (`.bar`, `.pill`, `.seg`, `.chip`, `.eyebrow`, `.ledger`, `.callout`, `.btn`, `.tl`, `.bench-card`, the figure fill
  classes) and the `:root` tokens; read `book.json`'s `lib/sketchkit` (the same palette for canvas) and the
  `03-scheduling/backfill` sketch (cores as lanes, jobs as rectangles), which is the model for the host lanes.
- Read what gated can feed a page: the socket ops (`requests`, `status`, `explain`, `ledger`, `records`, `hosts`,
  `toolchains`), `Job`'s fields (queued/started/ended times, host, `blockKind`, `stopReason`), `Remote.cpusOf` (a
  running job's CPU ids) and `hostsView()`.
- `docmgr ticket create --ticket CTK-030 …`, `docmgr doc add --doc-type design-doc …`, `docmgr doc add --doc-type
  log --title Diary`; checked that no branch has a CTK-03x ticket yet.
- Wrote design-doc/01 and tasks.md.

### Why
- The user's request.

### What worked
- The zip's widgets map directly onto what gated has: `.ledger` for a request's counts, `.pill` for the bar's
  counters, `.chip` for a queued job's reasons, the backfilling sketch's lanes for the hosts' cores.

### What didn't work
- N/A

### What I learned
- gated already keeps everything a 6 h view needs: ended jobs stay in the scheduler's snapshot for two days.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- Serving HTTP from the server process (vs a separate process) and binding to loopback only, with ssh as the access
  control (design-doc/01 §4, §8).

### What should be done in the future
- Implement phase 1 (the API) after CTK-029's pull request lands.

### Code review instructions
- Read design-doc/01.

### Technical details
- N/A
