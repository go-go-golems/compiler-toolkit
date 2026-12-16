# How to read this book

This book teaches how modern operating systems work by building small ones that run in WebAssembly, inside this page. Each chapter takes one idea, such as loading a program, switching between programs, checking code before the kernel accepts it, or moving a running program to another machine, and builds it as working code you can run, step through and change. This preface says what the book builds, how to use the bench beside the text, and which conventions every chapter shares.

## P.1 What the book is about

The subject is operating systems. Several programs have to share one machine. Each must be kept from damaging the others and the machine. The services they use have to be named, granted, scheduled and, increasingly, moved between machines. Those questions have not changed since the 1960s. What has changed is where the answers live. Linux now loads scheduling policies, packet filters and security checks as small programs that a verifier inside the kernel checks before running them. Browsers, edge platforms and serverless clouds run thousands of mutually untrusted programs in one process and rely on a compiler and a runtime, not on processor privilege levels, to keep them apart. Research systems go further and treat the kernel as something that accepts, checks, transforms and relocates code.

The book takes that view seriously. It treats an operating system as a set of policies over code: how code is loaded, isolated, verified, scheduled, extended, moved and kept. Two tools make the policies concrete.

- WebAssembly is the machine. It is a portable format for programs with a precise specification, so every program the book's kernels run is real code, and the same program runs in a browser, in a server runtime and in a small program written for this book that runs it one operation at a time. Chapter 1 defines it.
- [compiler-toolkit](lab:demo?id=ctk) is the toolkit for changing programs. It is a library for building compilers in which every operation of a program's intermediate form (the simplified version of a program that a compiler works on between reading the source and writing the output) can be executed, so a transformation of a program can be checked by running the program before and after it. Many OS mechanisms are transformations of the programs they control: a check inserted before every memory access, a counter that lets the kernel stop a loop, a point where a running program can be saved. Chapter 2 introduces the toolkit.

The tools serve the operating systems, not the other way round. When a chapter needs a feature WebAssembly lacks, it says so and builds the mechanism some other way.

You need to be able to program. The kernels in this book are written in JavaScript, and reading JavaScript is enough to follow them. You should know what a function call, an array and a byte are. You do not need to have studied operating systems or compilers: every term is defined before it is used, and Part I uses no mathematics beyond arithmetic. The preface itself, and its table of systems, use some terms as previews; each is defined in the chapter the table names.

## P.2 The example operating systems

An **example operating system** is one of the thirteen small operating systems the book builds, named OS-0 to OS-12. Each is a few dozen to a few hundred lines of JavaScript that runs real WebAssembly programs, and each adds one idea to the ones before it. The table lists them all, so that you can see where the book is heading. The book has five parts: Part I, *The machine underneath* (Chapters 1 to 3); Part II, *Single-machine mechanisms* (4 to 10); Part III, *Code as the OS's raw material* (11 to 15); Part IV, *Beyond one machine* (16 to 20); and Part V, *Frontiers* (21 to 23). Part I builds the first two systems.

| system | name | what it adds | chapter |
|---|---|---|---|
| OS-0 | Bare | runs one program to completion and gives it a console | 1 |
| OS-1 | Loader | loads several programs behind a table of system calls | 3 |
| OS-2 | Fibers | switches between programs that wait, using continuations | 5 |
| OS-3 | Fuel | takes the processor back from a program that will not yield; loadable scheduling policies | 6 |
| OS-4 | Postbox | a microkernel: drivers and file systems as separate programs that exchange typed messages | 8–9 |
| OS-5 | Keys | authority as unforgeable handles that can be attenuated and revoked | 10 |
| OS-6 | Sieve | accepts code that extends the kernel only after a verifier proves it safe | 12 |
| OS-7 | Monolingual | one shared memory, with isolation enforced by types | 13 |
| OS-8 | Patchwork | replaces running components without stopping their clients | 14 |
| OS-9 | Courier | moves running processes, and the connections they talk over, between machines | 17–18 |
| OS-10 | Bazaar | authority that crosses the network | 19 |
| OS-11 | Amber | survives a restart with every process intact | 20 |
| OS-12 | Tenant | thousands of short-lived programs from many owners | 21 |

The later systems reuse the earlier ones. The continuations OS-2 introduces in Chapter 5 come back three times: for scheduling in Chapter 6, for moving processes in Chapter 18 and for persistence in Chapter 20.

## P.3 The bench and the sketches

The reader has three panes: the contents on the left, the chapter in the middle and the bench on the right. The **bench** is the pane where code from the chapter runs. On a narrow screen the contents move into the menu under the chapter title, and on a phone the bench opens from the Bench button at the top.

A **sketch** is a small JavaScript program that runs one idea from the chapter on the bench and draws what happens on a canvas. A sketch has named parameters, which the bench shows as controls under the canvas. A sketch that runs a program step by step also gets a timeline: buttons for the first step, one step back, one step forward and the last step, a slider for any step, and the arrow keys, Home and End when the canvas has focus. **Edit source** opens the sketch's code. Change it and press **Run**, or Ctrl+Enter. Your edits stay in this browser, and **Revert** restores the original.

> **Try it.** Open [the OS-0 stepper](lab:sketch?id=01-virtual/stepper&step=9) from Chapter 1. It shows a program nine steps in, paused just after it has written its first character. Press **Step ▶** a few times and watch the marked line move, then press **Play**.

Callouts in the text come in three kinds:

- A **Try it** callout opens a sketch with the settings the text describes, says exactly what to change, and says what you should see.
- An **Exercise** callout asks a question and gives the shape of the answer.
- A **Careful** callout names a pitfall, usually a convention that is easy to get backwards.

A link with a red ▸ after it opens something on the bench: a sketch, or a card for a paper, a specification or a project, with links to the original. An ordinary underlined link leaves the book.

Everything runs locally in this page: the book's own small assembler and teaching machine, and the parts of compiler-toolkit that Chapter 2 uses, bundled into the page. Nothing you type is sent anywhere.

## P.4 How a chapter is built

Every chapter has the same shape, so that once you have read one you know where to look in the next:

1. A lead paragraph states the problem, names the mechanism and says what you will be able to do afterwards.
2. Foundation sections define the terms the chapter needs, in the order they depend on each other. Each term is printed in **bold** where it is defined, and a term used before its definition points to the section that defines it.
3. Technique sections explain each mechanism: what problem it solves, how it works, code, a worked trace, a figure and a sketch.
4. A build section assembles that chapter's example operating system from the pieces.
5. *Toward a reusable API* lists the functions the chapter added to the book's library, with a line on what each does.
6. *Key points* sums up the chapter in complete sentences, and *Further reading* lists the sources worth opening next, with a line on why.

Figures are computed. A script draws each one from the same code the sketches run, so a figure cannot disagree with the program it describes. Read the captions: each says what is drawn and what to look at. A *walkthrough* is a figure with several frames; step through it with **Prev**, **Next**, the dots or the arrow keys.

Every number in the text comes from running the book's code, and a check script reruns each chapter's numbers when the book is built. A number appears only where it teaches something: a cost that changes a decision, a threshold, a result that surprises, or a sanity check you can repeat on the bench.

## P.5 Conventions

| topic | convention |
|---|---|
| programs that run in WebAssembly | the WebAssembly text format, one operation per line, with `$names` for functions, locals and labels (Chapter 1) |
| kernel code | JavaScript |
| numbers | decimal, unless written `0x…`; a byte is two hex digits |
| byte order | little-endian, as WebAssembly defines it: the low byte of a number is at the lowest address |
| memory page | 65,536 bytes |
| entry point | a function named `_start` that the kernel calls; it takes and returns nothing |
| console | the two functions `os.putc` and `os.getc` that OS-0 provides (Chapter 1) |
| cost | steps and crossings (§1.6), and bytes copied between a program and the kernel (Chapter 3) |
| sources | the first time a chapter names a method, a system or a result, it links the original source |

## P.6 Companions

The book does not try to replace a classical operating-systems text. It assumes nothing from one, but a reader who wants a second explanation of a classical mechanism should keep [Operating Systems: Three Easy Pieces](lab:demo?id=ostep) at hand. It is free, clear, and organized the same way as Part II of this book. The [xv6 book](lab:demo?id=xv6) walks through a complete small kernel for a real processor, and it is the best place to see the hardware mechanisms that Chapter 1 summarises. The [WebAssembly specification](lab:demo?id=wasmspec) is the reference for the machine. The [compiler-toolkit guide](lab:demo?id=ctk) is the reference for the bench.
