# Review notes: Preface and Chapter 1 (from review/01-newcomer.md, 2 high, 16 medium, 10 low)

## Technical corrections (the text or a figure was wrong)
- C.10 (high): `_start` has 17 instructions because the binary ends every body with an explicit `end`; the listing hides it. Say so after the listing; label Figure 1.4's last column "end (function)"; "all three ends".
- C.13 (high): the validator sketch and Figure 1.4 omit the function's own label. Always list it as the outermost label; add a third bar to Figure 1.4.
- C.7: §1.2 and the Careful disagree on where a program resumes. After a system call: the next instruction; after a fault the kernel fixed: the faulting instruction again.
- C.21: Walkthrough frame 3 shows the state after `local.get $p`; show the state right after the return (next pc 9, stack empty). Frame 4 labelled "later".
- C.26: the third key point pairs replacements wrongly. Rewrite to match the §1.4 table, and say it is the guest that lacks them.
- C.3: §1.9 says four modules and lists three. List the four library files.
- C.16: "five more" listed four. Add the `local.get`.
- C.22: four *runnable* programs; §1.6 must say "every program that ends"; "the host's call of `_start` fails".
- C.24: stepper shows locals as 0 after return; validator labels overprint; header switch unmarked.
- C.6: Figure 1.3 stacks guests on the kernel although the host embeds the engine; no arrow for the host calling an export; return goes to the wrong instance. Redraw with instances inside the engine, the host beside it, the export call, and the return to the caller. Figure 1.1's return to another program is explained in its caption.

## Comprehension gaps, grouped by the fix that closes them
1. Missing hardware vocabulary in §1.2 (C.1, C.2): define **register** and gloss `lea`/`msg` and file descriptor; name the two kernels of Popek–Goldberg (hypervisor and guest kernel), move the cloud motivation there, and give the sensitive-but-unprivileged example (x86 `popf` in user mode silently ignores the interrupt flag).
2. Control flow taught too thinly in §1.3 (C.4, C.11, C.12, C.15, C.23): state `br_if`'s condition; introduce `if … else … end` and region results; numeric label depths with hello's numbers; define the **program counter**; print `upper` and `oob` in §1.7 with a note on `lt_s`/`lt_u` and the unsigned range test.
3. Claims asserted, not shown (C.9, C.14): show why arbitrary jumps break one-pass validation; give one example of what is and is not accepted after a `br`; point the exercise hint at the six-row table.
4. Words used in two senses (C.3, C.8, C.18): the import's module name is a group of host functions, not a Wasm module; "the stack" in the Careful is the **call stack**, defined; the imports are the monitor's service functions, not entry points; the monitor holds control at every crossing.
5. Figure 1.2 (C.5): hex ranges, imports numbered first, opcode, version 1 under specification 3.0, distinct shading.
6. What later chapters add (C.19, C.20, C.25, progression): the OS-0 listing names its second path; fuel on an interpreter is free, Chapter 6 builds it for compiled engines; §1.8 says what Chapter 4 adds beyond instance isolation; §1.5 separates validation from Chapter 12's verifier.
7. Preface (P.1, P.2): terms in the preface are previews; gloss "intermediate form"; list the parts and their chapters; OS sizes "a few dozen to a few hundred lines".
8. C.17 (low): give one measured exchange rate between a crossing and a step on the browser's engine, with the caveat that it depends on the machine.

## What worked (keep)
The `hweolrllod` opening; the system-call listing and "must not trust that the address…"; Figures 1.1/1.3 with the §1.4 table and "nothing interrupts a guest"; "authority is exactly the list of functions it was given"; the hello reading paragraph; the six-row validator table; the three "a module that validates can still…" bullets; the cost model and Figure 1.5; OS-0 in three phases with the results table.

## Declined
None. Every finding is fixed; the lows are one line each. Two ideas the reader suggested moving (the "where the kernel is" table and SVA) stay in §1.4, because the book's owner asked for them in this chapter; their unexplained words (ring 0, LLVM) are glossed in place.
