# Review notes: Chapter 7, Memory management

These notes respond to the newcomer review in `review/partIIa-newcomer.md` (the Chapter 7 findings, the counts log, the progression notes on Chapter 7 against Chapter 6, and the term inventory). The chapter had one high finding, three medium and four low.

## Findings

**7-1 (high). Figure 7.4 contradicts its caption and its own arithmetic.** Fix. This was a real bug. The figure read the page table after the run had ended, and by then the kernel had cleared the table when the process exited. That change came after the figure was written, and I had not looked at the figure again.
- The generator now reads the table as it was at the access itself, from the snapshot `lib/mmu-07.js` records at each translation.
- It shows entry 255 both before the fault (0, not present) and after it (0x00020003, frame 2, present, writable).
- The result box now reads 0x020000 | 0x0010 = 0x020010, and the ellipsis now says 251 entries.
- The check script now asserts the entry and the result as the figure draws them.

**7-2 (medium). The first page table in the book is a three-level tree, with no figure.** Fix.
- §7.5 now opens with a one-level table in the book's own numbers: 256 entries for a 16 MiB space of 65,536-byte pages, a page number and an offset.
- A new Figure 7.3 draws that table beside the three-level Sv39 tree for two pages far apart. The tree has five tables of 4,096 bytes, 20 KiB in all; a flat table for 2^27 pages of 8-byte entries would take 1 GiB. The generator computes both from the addresses' bits.
- xv6 is glossed as "a small teaching version of Unix", and RISC-V as "an open processor architecture".
- The sentence on the two page sizes is explicit: hardware pages of 4,096 bytes, the book's (WebAssembly's) page of 65,536.
- The chapter now has six figures and one walkthrough, the most STYLE.md allows.

**7-3 (medium). Walkthrough 7.1 leaves out the parent's exit, and the text gives the writes in the wrong order.** Fix.
- `trace` in `lib/mmu-07.js` now records a snapshot when each process ends, and the walkthrough has a sixth step: the parent prints `ABCy` and ends, its entries are cleared, frame 5 is freed, and frames 1 to 4 drop to one reference.
- The text now gives the run order: the parent writes `y` into page 3, prints and ends, and then the child writes `x` into page 2.

**7-4 (medium). The garbage-collector paragraph is built from undefined terms.** Fix. §7.10 now defines a conservative collector, a precise collector, a moving collector and a shadow stack, each in a clause, before using them.
- Boehm's collector is glossed as "a conservative collector for C programs", and MicroPython as "a Python for small devices".
- The name Cheney is dropped: the text says "the copying collector of compiled JavaScript, which moves the live objects into a fresh half of the heap".
- "The caller's frame" becomes "the caller's stack frame".

**7-5 (low). "Frame" and "cache" change meaning.** Fix.
- The walkthrough's frames are called steps in its caption and its text.
- The memory sense is introduced as "a physical frame" in §7.5 and repeated at its first use in §7.7.
- The slab paragraph says "a cache, in Bonwick's sense a pool of objects of one type, not a processor cache".

**7-6 (low). "Power-of-two address", and no buddy example.** Fix. The sentence now says "at an address that is a multiple of its size", and gives the example: the 32-byte buddies at 64 and 96, since 64 ⊕ 32 = 96 and 96 ⊕ 32 = 64; merged, they are the 64-byte block at 64. The check script asserts the example on `Buddy`.

**7-7 (low). In the allocator sketch a step is not an operation.** Fix.
- A step of the sketch is now one operation; `step` runs from −1 to 862 and the default rate is 60 operations a second.
- The Try it links use `step=692` and `step=600`.
- The sketch's colour key now matches Figure 7.2: black for bytes requested, grey for rounding, red for the extent. The part of the run after the cursor is drawn faint.

**7-8 (low). Who runs the allocator, and `os.alloc` used before it is defined.** Fix. §7.1 now says why this chapter's allocators run in the kernel, behind the two system calls `os.alloc(n)` and `os.free(a)` that §7.9 builds. §7.7 points to §7.9 at its first use of `os.alloc`.

## Counts and claims

- **"first ten … next nine … last seven" adds up to 26 of the 27 instructions.** Fix: "next ten", which counts the `end`.
- **"16 GB".** Fix: "16 gigabytes", as the source states it.
- **Length.** The added definitions bring the prose to about 41,800 characters, about the same as Chapter 1. To make room, I cut sentences in §7.3, §7.4, §7.7, §7.9 and §7.10 that repeated a table or the check script.
- **The Key point "24 to 33 steps per access".** Fix: "24 to 35 steps per access, a static offset included".

## Progression notes

- **"Bytes copied" gains a third meaning.** Fix in §7.8, one sentence: the page copies of a copy-on-write fault are counted in Chapter 3's unit, each byte the kernel moves for the process counted once, 65,536 per page. **For the coordinator:** the definition of the unit in Chapter 3 (or STYLE.md's cost-model table) could say "any byte the kernel copies on a process's behalf" once for the whole book, as the reviewer suggests.
- **"Page" has two sizes two sections apart.** Fixed under 7-2.
- **Chapter 1's Key point "the MMU's job is done by bounds checks (Chapter 4)" against §7.6.** Fix in §7.6, one sentence: bounds checks do the MMU's protection; translation is what is still missing, and §7.7 supplies it.
- **A primer on page tables belongs before §4.3 (finding 4-1).** That change is in Chapter 4, so I did not make it. **For W1, through the coordinator:** §7.5 now opens with a one-level table, a figure and the book's own numbers. Chapter 4 can point to it ("pages and page tables, §7.5") or reuse the two-paragraph version.
- **`keepGcRoots` details belong in Chapter 13.** Decline the move. The paragraph is now defined from the ground up (7-4), and it carries the chapter's one point about what garbage collection changes for an operating system. Chapter 13 may return to it.

## Term inventory

- **SunOS** (§7.4): fix, glossed as "Sun's Unix".
- **JVM** (§7.11): fix, glossed as "the Java virtual machine".
- **Swapping** (§7.5): fix, glossed as "writing pages to disk to free frames".
- **Exponential lifetimes** (§7.3 Careful): fix, glossed as "most objects dying young, at a constant rate".
- **The WAT operators of the listing** (`i32.shr_u`, `i32.shl`, `i32.or`): fix, with one clause after the listing ("`>>>`, `<<` and `|` in JavaScript").
