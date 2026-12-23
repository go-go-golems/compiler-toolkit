---
Title: Courier design diary
Ticket: CTK-OS-003
Status: active
Topics:
    - frontend
    - backend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Design investigation, probes, review and delivery for CTK-OS-003."
LastUpdated: 2026-12-19T18:12:50.610811307-05:00
WhatFor: "Track the evidence behind the implementation guide."
WhenToUse: "When taking over the ticket or checking publication."
---

# Courier design diary

## Step 1: Locate the extension boundary

The previous review covered a working implementation on a separate branch. This ticket specifies my own design. I kept the compiler contracts that survived review, investigated how to make the compiler optional and looked for a better boundary between recovery and placement.

### Prompt Context

**User prompt (verbatim)**

> Ok, create a new docmgr ticket for your own implementation of COurier, and Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.

**Earlier steering (verbatim)**

> could this be into a loadable extension of mid / a separate IR, to make this modular keeping in line with the concept of the repo?

> other frontends are not necessarily all that great either, btw. if there are improvements you think worthwhile, tell me so

**Assistant interpretation** Prepare a design and implementation handoff, with the compiler and OS responsibilities separated. No prototype requested in this step.

**Inferred user intent** Make it possible to compare the designs and give a new engineer enough information to build and evaluate this one.

### What I did

- Compared main `b09a630` with `ctk-os-002/courier` at `c22d462`. Checked the public Mid operations, the private IR test, serialization, the graph clients in JS and Scheme, C's pipeline and Wasm's translator.
- Ran `docmgr status --summary-only`, created CTK-OS-003 with `docmgr ticket create` and added a design document and log with `docmgr doc add`.
- Checked how the gate opens its SQLite database and tried two disposable Node database probes, in memory and in a new temporary directory.

### Why

Private operations and whole-module transforms solve different problems. The kernel also needs durable ownership and service results. The guide should explain where existing mechanisms suffice and where the proposed system adds something.

### What worked

- The earlier Node probe using `node --conditions=ctk-source --input-type=module` added `probe.id` to one `createMid()` instance. Presence in that instance, the shared definition and another instance was `true false false`. `requireStandardMid` reported `probe: lower private operation probe.id before consuming standard Mid` as expected.
- A `tk.graph` around the colleague's sum ran no stages on description. Requesting its plan ran just input and stops, producing `outer#0` and `inner#0`.
- Node's `DatabaseSync` accepted `BEGIN IMMEDIATE` with a bound byte array. On disk the connection reported `wal` and synchronous mode 2 after requesting FULL. Two inserts under one key with conflict handling changed 1 and 0 rows. A second key was rolled back. Reopening showed only key 1 with byte 65. I removed only the disposable probe file and its temporary directory.

### What didn't work

No unexpected command failure during this investigation. The private operation rejection was an intentional boundary check.

### What I learned

The existing Mid factory suffices for local instruction experiments. The program builder and standard reader construct ordinary Mid. A transformation over imported ordinary Mid is a better first extension point for Courier.

### What was tricky to build

The design needs a stable description of the continuation even though the compiler will replace values, rename functions and change the physical layout. A plan with stable site and field roles must have a separate lifetime from live SSA objects.

### What warrants a second pair of eyes

Verify the proposed recovery history against the earlier review case and the compiler sequence against all uses of the pre-rewrite values.

### What should be done in the future

Write the chapter and review the entry points, resource boundaries and regression criteria together. The SQLite probes demonstrate API behavior only.

### Code review instructions

Read the ticket guide and compare cited files at their named revisions. The main checkout does not contain the colleague's Courier directory.

### Technical details

No application code, compiler module, tests or gate scripts changed. No implementation commit.

## Step 2: Build the chapter around two traces

The first trace teaches how the compiler remembers a nested call. The second teaches why a recovering process that waits for request 3 can be behind a kernel that already committed request 4. The two fit together once the program manifest, saved image and admission have different owners.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Provide a technical, chapter-shaped implementation guide and handoff, including the implications for other frontends.

**Inferred user intent** Allow a new contributor to build the design and compare it with the existing prototype.

### What I did

- Wrote eleven sections spanning the modular compiler, generated call paths, process driver, memory boundary, ownership, effects, capability bindings and milestones.
- Read back the progression, compared the diagrams to the control flow, checked the source paths and reviewed the pseudocode against the five findings from CTK-OS-002.
- Ran the §1 read-only planning exercise with Node and the reference worktree, then checked the links, anchors and docmgr relations. Added four open implementation milestones.

### Why

The optional package does not need a second vocabulary for arithmetic or control flow. A static plan serves both compilation and validation. The home separately owns current execution and previously committed effects.

### What worked

- On `c22d462`, `planStops(sum({ late }))` reported parent and child save counts of 1 and 3 with late use off, then 2 and 3 with it on. The chapter gives the executable query and observations.
- All 29 local guide links and 4 index links resolved. The three named anchors matched headings. The guide has 24 closed fenced blocks. `docmgr doctor --ticket CTK-OS-003 --stale-after 30` reported “All checks passed”.

### What didn't work

No unexpected failures in the writing and validation step. Prior review failures are worked examples, not claims of new implementation results.

### What I learned

The reference planner already separates inspection from lowering. A change to the surrounding stage graph is sufficient to compose that behavior with the frontend. The compiler needs to preserve the program's feature assumptions alongside a serialized standard module.

### What was tricky to build

**Teaching gaps.** Added a runnable planner exercise before the proposed package API, named the home in the opening story, and made the logical memory boundary visible in the diagram.

**Technical corrections.** Clarified how to retire a persisted running owner after restart, how to check the current offer on admission, how to atomically store checkpoint bytes and a park, and how to keep a new placement separate from replaying a historic answer.

### What warrants a second pair of eyes

Have an intern follow the three-stop loop and the C/D replay boundary without relying on the prior ticket. This was author review, not independent usability testing.

### What should be done in the future

Use the four tasks in this ticket to implement, measure and qualify the design. Preserve the old revision as a comparison point.

### Code review instructions

Read §§2–4 for compiler decisions and §§6–8 for the kernel's promises. §10 maps them to observable outcomes. Main carries the guide only.

### Technical details

The design includes direct source references, external links for SQLite semantics and explicit revision labels. No new gate run or feature implementation belongs to this documentation pass.

## Step 3: Deliver the chapter

The single design document was bundled with a table of contents and delivered to reMarkable. The checklist and diary remain in the ticket.

### Prompt Context

**User prompt** See Step 1 for the upload request.

**Assistant interpretation** Deliver the guide as a single PDF under the new ticket number.

**Inferred user intent** Make the chapter available for reading and annotations away from the workstation.

### What I did

From the repository root I ran

```sh
remarquee upload bundle ttmp/2026/12/19/CTK-OS-003--courier-as-an-optional-mid-extension/design-doc/01-building-courier-with-portable-continuations-and-a-recoverable-kernel.md --name "CTK-OS-003 Building Courier as an Optional Mid Extension" --remote-dir /ai/2026/12/19/CTK-OS-003 --toc-depth 2 --non-interactive
```

### Why

A new folder and distinct document name keep the previous Continuations guide available for comparison.

### What worked

The command exited 0 and supplied this receipt.

```text
OK: uploaded CTK-OS-003 Building Courier as an Optional Mid Extension.pdf -> /ai/2026/12/19/CTK-OS-003
```

### What didn't work

No upload failure. No overwrite or authentication retry was required.

### What I learned

The receipt establishes cloud delivery only.

### What was tricky to build

The content is a proposal for a subsequent implementation. The source guide distinguishes the earlier working build from new package APIs.

### What warrants a second pair of eyes

Physical synchronization and on-device layout were not checked.

### What should be done in the future

The implementation milestones remain open.

### Code review instructions

Use the guide linked in the ticket index. No code was changed or committed.

### Technical details

Only the design document was included in the bundle.
