---
Title: Seed project report
Ticket: CTK-OS-010
Status: complete
Topics:
    - frontend
    - backend
    - testing
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Booting a capability dispatcher before the first operating system service"
LastUpdated: 2026-12-19T22:48:41.728814-05:00
WhatFor: ""
WhenToUse: ""
---

# Booting a capability dispatcher before the first operating system service

Which parts of a capability system must exist before two tasks can exchange a message? Start with a concrete observation. On a newly booted machine, task A sends the integer 42 using handle zero. Task B receives the same integer using handle zero. When A attempts the very operation that B performed, the kernel denies it. We can account for all three observations by reading two small arrays in the kernel.

Seed implements this experiment in a freestanding i386 ELF executable. I booted it on a QEMU system machine with software CPU emulation. The machine contains the emulated serial device and the loader needed to observe the experiment. The kernel supplies its own execution stack, task interpreter, scheduler, channel and output routines. There is no guest operating system beneath it. The evidence covers this virtual target only.

> [!summary]
> In QEMU the freestanding kernel delivered 42, denied the sender a receive operation and invalidated its old grant before a second send. Six dispatches were enough to observe task-local naming, permissions and endpoint generations.

## From a file on disk to the first C instruction

An executable has a file layout and a memory layout. Confusing them can produce an image whose code is at exactly the intended address yet which the loader cannot identify. Our image contains three words in a section called `.multiboot`. They are the format identifier, a zero flags word and the additive inverse of the identifier. Their sum in 32-bit arithmetic is zero. The [Multiboot specification, sections 3.1 and 3.2](https://web.cecs.pdx.edu/~mpj/llp/references/multiboot.pdf) requires four-byte alignment and places the complete header in the first 8192 bytes of the **file**. It also describes the register values available on entry.

The linker script puts the header first in the executable segment. In the built image `readelf -SW` located it at file offset `0x1000` and virtual address `0x100000`. The three words occupy twelve bytes. The end position in the file is therefore 4108 bytes, within the search area. The virtual address is one mebibyte. The next section holds the executable instructions. The linker places writable data and zero-initialized storage in a separate segment.

```text
file offset    load address     contents
0x1000         0x100000         Multiboot identifier, flags, checksum
0x100c         0x10000c         executable instructions
               0x101000         initialized writable storage
               0x101040         zero-initialized storage including the stack
```

The loader enters `_start` with an identifier in EAX. This value, `0x2badb002`, differs from the identifier stored in the image. The assembly stub disables maskable interrupts, clears the direction flag and sets ESP to the end of the stack reservation. Starting from an address divisible by sixteen, it subtracts twelve bytes and pushes the four-byte register. The stack now has the intended alignment immediately before `call kernel_main`. On entry C can read the original value as its first argument.

I separated the first boot experiment from the dispatcher. A short assembly image compared EAX with the expected value and wrote zero to a QEMU exit port on success. That allowed a test of the loader before C, the stack or serial output could complicate diagnosis. The small image exited with host status one. The full experiment writes sixteen and checks for host status 33, since an ordinary emulator startup error can also produce one.

## The instruction set defines what a task can express

Read `Instruction` before reading the permission check. An instruction has an operation, a slot index and a word. The operation can send, receive or revoke. No operand selects a different task. No operand carries a pointer. The task's program counter and last received word are kept in its kernel record. The instruction arrays are fixed at link time.

The dispatch loop makes one pass over the task records at a time. It skips completed tasks, fetches the next instruction of every remaining task and advances that task's counter. A denied instruction also consumes a turn. Each pass with progress reduces the number of instructions left to execute. When the scheduler observes a pass with no progress, all instructions in the example have run.

```text
scheduler selects A                    scheduler selects B
        |                                       |
        v                                       v
A.table[0] = (send,    0, channel)     B.table[0] = (receive, 0, channel)
                                       B.table[1] = (revoke,  0, channel)
                         \               /
                          v             v
                        generation, full, value
```

A slot has meaning in the table belonging to the selected task. The table gives a native pointer to the destination, the single permitted operation and the generation in which the grant was issued. First the dispatcher checks the slot against the local count. Then it compares the operation with the grant and the stored generation with the live channel generation. Only then can the instruction affect the channel. The integer zero supplied by A and the integer zero supplied by B select different entries in different arrays.

This form of confinement depends on the limited instruction set. All native code, including the interpreter and scheduler, executes with kernel privilege. Loading arbitrary C programs into that environment would invalidate the argument. Running a physical machine or extending the instruction set to include data addresses would require a separate analysis of memory access.

## What the serial output establishes

On the host, run `make -C os/seed run`. The build uses GCC with `-m32 -ffreestanding` and links the objects directly with GNU ld. The loader check runs when the ELF is built. The guest initializes COM1, waits for transmitter availability and writes each character with a port instruction. The recorded output was

```text
Seed i386
A send h=0 word=42 ok
B receive h=0 word=42 ok
A receive h=0 wrong-right
B revoke h=1 ok
A send h=0 word=99 stale
B send h=2 word=11 no-slot
steps=6 generation=1 full=0
SEED PASS
```

The first turn fills an empty channel. The second copies 42 into B's record and clears the occupancy flag. The word in the channel remains 42. Occupancy determines whether a new receive is possible. A's attempt to receive takes place before revocation, so its refusal is evidence about the operation check. B then uses its second entry to increment the generation from zero to one.

When A tries to send 99, the channel is empty and the grant permits sending. The generation difference alone invalidates this call. The last instruction uses slot two in a table with just two entries. The final check compares all six outcomes, the number of executed instructions, the received word, occupancy, generation and retained channel value. Testing the retained word distinguishes rejection before mutation from a write followed by clearing the occupancy flag.

## How much machinery did this require?

The executable has no unresolved symbols according to `nm -u`. GCC's stack usage file reported 48 bytes for `kernel_main`, 32 for decimal conversion and 20 for the serial text routine. The nested path sums to 100 bytes for this build, with additional room required for entry and alignment. One reserved 4096-byte page comfortably covers the observed path. There is no recursion or interrupt handling in the guest.

The hosted Keys system can revoke a particular branch of a delegation tree by following parent grants. Seed increments one generation for the entire endpoint. That smaller operation suffices here because the experiment withdraws access from every existing holder. It also consumes the revoker's own authority. A policy that retains a supervisor or distinguishes two independent delegations would require different state. The next useful experiment is to issue fresh grants after revocation and test both generations against the same channel while defining the fate of unread data.

## Reading the implementation

The experiment is in `compiler-toolkit` on `ctk-os/research`. Inspect revision `c6b451b742` with `git show c6b451b742`. Paths below start at `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/ctk-os-research`. The intern guide and experiment record are in `ttmp/2026/12/19/CTK-OS-010--seed-booting-a-freestanding-capability-kernel`.

- `os/seed/boot.S` — Entry registers, header and stack.
- `os/seed/linker.ld` — ELF section order and segment boundaries.
- `os/seed/kernel.c` — The two programs, grant tables, dispatch loop and serial observations.
- `os/seed/Makefile` — Compiler flags, loader validation and QEMU termination.
- `ttmp/2026/12/19/CTK-OS-010--seed-booting-a-freestanding-capability-kernel/scripts/01-boot-probe.sh` — The minimal assembly boot probe.
