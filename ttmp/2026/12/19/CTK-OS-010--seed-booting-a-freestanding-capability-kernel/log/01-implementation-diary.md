---
Title: Implementation diary
Ticket: CTK-OS-010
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
Summary: "Boot a kernel under QEMU, execute a capability-checked exchange and observe both delivery and refusal over serial."
LastUpdated: 2026-12-19T22:09:48.090277803-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary

## Step 1: Identify the executable question

I started CTK-OS-010 from Glass revision `48f4aa6` on an isolated worktree. Boot a kernel under QEMU, execute a capability-checked exchange and observe both delivery and refusal over serial. The guide precedes code so another contributor can reconstruct the experiment.

### Prompt Context

**User prompt (verbatim)**

> /goal Ok, create all of them, Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
>
> GThen implement them, cocommit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> When a ticket is done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** Boot a kernel under QEMU, execute a capability-checked exchange and observe both delivery and refusal over serial.

**Inferred user intent** Make the research claim reproducible and teach its implementation to a new contributor.

### What I did

Read `os/IDEAS.md` and the corresponding section of the working copy of os/IDEAS.md. Created the guide, diary and three tasks through docmgr.

### Why

Use the existing toolkit and focus the experiment on one observable distinction. The available machine model supports an x86 boot experiment. No physical board is attached for this work.

### What worked

QEMU 8.2.2 is installed. gcc -m32 -ffreestanding -fno-pie -nostdlib made a 32-bit i386 ELF object.

### What didn't work

Opening the GNU HTML manual through web.open returned “is not accessible via this tool.” The Portland State mirror of Multiboot 0.6.96 supplies the v1 definitions.

### What I learned

The available machine model supports an x86 boot experiment. No physical board is attached for this work.

### What was tricky to build

The scope must make this observable. Check the image layout and distinguish logical task separation from hardware isolation.

### What warrants a second pair of eyes

Check the image layout and distinguish logical task separation from hardware isolation.

### What should be done in the future

Write the design, deliver it and implement the trace in the ticket.

### Code review instructions

Begin with [the guide](../design-doc/01-seed-intern-guide.md) and compare its source references with the linked workspace.

### Technical details

Initial workspace command `npm install --offline --ignore-scripts --no-audit --no-fund` linked 119 packages. The user prefers scoped research experiments over unrelated checkpoints.
