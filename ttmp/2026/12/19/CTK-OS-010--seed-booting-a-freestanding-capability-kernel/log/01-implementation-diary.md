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

Guide revision `6418619`. `remarquee upload bundle ttmp/2026/12/19/CTK-OS-010--seed-booting-a-freestanding-capability-kernel/design-doc/01-seed-intern-guide.md --name "CTK-OS-010 Seed Intern Guide" --remote-dir /ai/2026/12/19/CTK-OS-010 --toc-depth 2 --non-interactive` returned `OK: uploaded CTK-OS-010 Seed Intern Guide.pdf -> /ai/2026/12/19/CTK-OS-010`. This confirms cloud delivery.

## Step 2: Implement and observe Seed

The guest now starts at `_start` and enters the scheduler on a reserved stack. Serial output covers a delivery and three separate reasons to refuse a later operation.

All native code belongs to the kernel. The guest tasks have only operations on local slots. The current target is the x86 QEMU system machine with TCG.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Boot a kernel under QEMU, execute a capability-checked exchange and observe both delivery and refusal over serial.

**Inferred user intent** Make the research claim reproducible and teach its implementation to a new contributor.

### What I did

Built the loader probe, linker script, C dispatcher, UART writer and make target. Recorded the final trace in `sources/serial.txt`.

### Why

An ELF that boots through a real machine loader exercises initialization and dispatch without a host language runtime. The installed emulator supports the i386 entry path.

### What worked

`sh ttmp/2026/12/19/CTK-OS-010--seed-booting-a-freestanding-capability-kernel/scripts/01-boot-probe.sh` reached the exit device. `timeout 10 make -s -C os/seed run` printed six operations, `steps=6 generation=1 full=0` and `SEED PASS`. `grub-file --is-x86-multiboot os/seed/dist/seed.elf` returned zero.

### What didn't work

No implementation failures in this step.

### What I learned

The ELF header is at file offset 0x1000 while its load address is 0x100000. `nm -u os/seed/dist/seed.elf` listed no unresolved symbols.

### What was tricky to build

QEMU maps a guest exit value of zero to shell status 1. The probe accepted that status. The full run writes 16 so make recognizes 33 and rejects a generic emulator failure.

### What warrants a second pair of eyes

Check the alignment adjustment before the C call and the generation check before any channel update. The release step invalidates both ends.

### What should be done in the future

Specify hardware isolation and a physical boot target separately. The immutable instruction language cannot execute arbitrary native guests.

### Code review instructions

Run `make -C os/seed run` and compare with the transcript. Inspect `readelf -SW os/seed/dist/seed.elf` and `cat os/seed/dist/kernel.su`.

### Technical details

GCC reported static frames of 48, 32 and 20 bytes for kernel_main, number and text. The 4096 byte stack covers this call chain and the stub. The wrong-direction call precedes revocation. The channel retains 42 while empty after the rejected 99.
