---
Title: Seed intern guide
Ticket: CTK-OS-010
Status: active
Topics:
    - frontend
    - backend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Boot a kernel under QEMU, execute a capability-checked exchange and observe both delivery and refusal over serial."
LastUpdated: 2026-12-19T22:09:42.995008358-05:00
WhatFor: ""
WhenToUse: ""
---

# Seed and the first capability transfer after boot

A freestanding program begins before an operating system has supplied a process, a terminal or a file descriptor. To observe a kernel decision we must first arrange for the machine to enter our code and for that code to produce output. Seed's first experiment boots a kernel, passes an integer between two tasks through an explicitly granted endpoint, withdraws authorization and tries the transfer again.

## Pick a reproducible machine

Use a 32-bit x86 Multiboot v1 kernel under the installed x86 QEMU system emulator. A system emulator supplies a machine on which the kernel runs directly. The guest has no Linux process layer, C library or Node runtime. This is a virtual board experiment. Booting a physical board would require a specific board, boot ROM contract, serial connection and memory map.

The original project notes suggest RISC-V. The local probe found QEMU 8.2.2 for x86, `grub-file`, GNU ld and a compiler able to emit an ELF32 i386 object with `-m32 -ffreestanding -fno-pie`. This choice lets an intern examine each stage immediately. A host process that printed a fabricated boot trace would not exercise the loader, stack setup or device path.

## Read the image before writing the kernel

ELF stands for Executable and Linkable Format. An ELF file describes where the loader should place machine code and data. A separate Multiboot header identifies the kernel to the loader. Use the [Multiboot 0.6.96 specification](https://web.cecs.pdx.edu/~mpj/llp/references/multiboot.pdf), especially sections 3.1 and 3.2. The v1 header contains a magic number 0x1badb002, flags and a checksum whose unsigned sum is zero. Keep it aligned to four bytes and entirely within the first 8192 file bytes. The search bound applies to the file layout. The address where the machine will execute the code is a different quantity.

```text
host tools                    guest execution
boot.S + kernel.c
       |  compiler
       v
objects + linker.ld
       |  linker
       v
ELF32 kernel ---> loader ---> _start
                                 | establish stack
                                 v
                              kernel_main
                                 | dispatch tasks
                                 v
                              serial transcript
```

The entry register EAX carries a second value, 0x2badb002, when the Multiboot loader enters the kernel. Pass it to C before reusing the register. Establish a stack in reserved writable memory before the first C call. Keep interrupts disabled until there is an interrupt table and working handlers. The first experiment uses cooperative execution and polled serial output.

## Design the execution boundary

An operating system needs a trusted component to interpret each task's local handles. Begin with a tiny instruction interpreter in the kernel. Tasks are immutable sequences of operations with private registers. An operation names a slot and a word. The scheduler supplies the current task identity. A task cannot ask to use another task's table or manufacture an address from a word. The kernel and interpreter are trusted native code. This supplies instruction-level confinement for the small language. It does not claim hardware separation of arbitrary C programs.

Use a single message slot so the full and empty cases have visible meanings. Give the producer a send entry and the consumer a receive entry. The same numeric slot can refer to different rights. Bind entries to a channel generation. Advancing the channel generation invalidates older entries without finding every holder. Arrange a trusted control action to revoke the channel after the first exchange.

```text
dispatch(task, instruction):
    check the task's program counter and handle bounds
    resolve the slot within this task
    compare right and current endpoint generation
    if not authorized: report denial and do not access the message
    if send and empty: store word and set full
    if receive and full: copy word and clear full
```

Keep authority checks ahead of buffer updates. A denied send with a distinctive second value should leave the mailbox empty. Add a wrong-direction request while both entries are live so that a missing right can be distinguished from revocation. A transcript containing only the word “boot” would establish neither property.

## Files and implementation sequence

Create the freestanding components under `os/seed`. Use the sibling projects as semantic references. `os/textbook/lib/os4.js` supplies the local-handle IPC model. `os/textbook/lib/os5.js` checks rights and object versions. `os/keys/src/index.ts` demonstrates a parent-grant design on the host. A version per endpoint is the smaller implementation for this target because the experiment revokes all references at once.

1. In `boot.S` put the header in an allocated section and define the entry stub. Reserve a stack and align the C call. The stub must not return to an unspecified caller.
2. In `linker.ld` put that header before code, separate executable and writable sections, and export the entry point. Inspect file offsets with readelf. Check `grub-file --is-x86-multiboot`.
3. In `kernel.c` implement a polled serial writer, a bounded task dispatcher, an endpoint and a trusted boot scenario. Initialize every piece of state before depending on it.
4. In `Makefile` build without host startup files and link an ELF image. Boot it with `qemu-system-x86_64 -kernel`. Use a headless serial console. A QEMU exit device can terminate a successful finite demonstration without powering down the host.

## Evidence to collect

Run `make -C os/seed run` from the repository root. Record the machine model, loader validation, task identities, rights checks, successful result, revocation and final mailbox state. Check for undefined imports with `nm -u`. A kernel with unresolved compiler helper symbols will fail even when each source file compiles.

- Check the receiver obtains the producer's exact word once.
- Check a wrong-direction operation is denied while the endpoint is live.
- Check a later operation on an old generation cannot change the endpoint.
- Use the serial transcript and emulator exit together. A timeout by itself establishes nothing about the final decision.

## Later

- A native user-mode port needs privilege transitions, separate address spaces and an exception return path.
- A physical board needs a new boot and device layer.
- A toolkit backend can replace the task language interpreter once its freestanding ABI is defined.
