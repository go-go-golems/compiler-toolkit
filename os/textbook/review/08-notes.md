# Review notes: Chapter 8 (from review/partIIb-newcomer.md: 1 high, 4 medium, 4 low, and progression items)

## Findings and decisions
- 8-1 (high), the shared page contradicts §7.6 and has no mechanism. Fix. §8.5 now says how `Postbox.share` works (the teaching machine keeps a linear memory as a JavaScript byte array, and the kernel makes the client's page 1 and the console's page 0 views of the same bytes), why a real engine cannot do it page by page (§7.6), and what it would need instead (a second memory imported into both instances, which multi-memory allows, or Chapter 7's software MMU). §8.8 states that the ring channel is teaching-machine-only.
- 8-2 (medium), 14 switches not derivable. Fix. §8.2 now states both rules where the number appears: a `post` that finds the server waiting is handed over at once without using a slot, and a switch is counted only when the next process differs from the last. It gives the arithmetic: rounds of 10 lines (one handed over, eight queued, one waiting for a slot), six rounds and a last of four, 1 + 2·6 + 1 = 14. The check script asserts the round size.
- 8-3 (medium), why count context switches. Fix. New paragraph in §8.2: what a switch does on a real machine (save and load registers, change address space, lose TLB entries, Chapter 7), with measured numbers from the Singularity papers (a thread yield 900 cycles on Linux; a message ping-pong between processes about 5,800 cycles), and why the book counts switches, messages and IPC crossings as separate units that it does not convert into one another.
- 8-4 (medium), concurrency never taught; OS-4 cannot interleave. Fix. A foundation paragraph at the end of §8.2 defines running concurrently (two cores, or a preemptive kernel, Chapter 6), a race and a lock. §8.5 shows the lost wake-up as a four-row interleaving, says OS-4 as built is cooperative (it runs a process until it blocks, and its `fuel` is a limit on the whole run, not a time slice), so it cannot produce the interleaving; the flag order matters on a multicore or preemptive kernel. The spawn lines that give the two processes their notification handles are now shown.
- 8-5 (medium), the ring console's only page is shared. Fix. §8.5 says the ring console declares two pages; page 0 is the shared ring and page 1 is private, and it keeps its own state in locals; sharing a page gives the peer write access to all of it, so the console keeps nothing else there. The client's shared page is its page 1, so its page 0 stays private.
- 8-6 (low), 22 against 230/10. Fix: "about 23 times as long", the "22 times" sentence removed, and the ARM11 cycle count cut.
- 8-7 (low), channel. Fix: one sentence in §8.1, a channel is what a handle-table entry holds.
- 8-8 (low), walkthrough counters and Figure 8.3's crossings. Fix. Frame 2 now counts the `call` as the crossing it is (4); the walkthrough caption explains the starting 3 and the final 11. Figure 8.3's caption gives the breakdown of the 17 crossings (two `map`, the console's five waits and three notifications, the client's three waits and four notifications) and says that the ticks at step 0 overlap.
- 8-9 (low), Try it steps. Fix. `rogue` opens at step 6, after the fourth refusal; `cat` opens at step 4, one event before the `get` is delivered; the sketch's missing-file system is renamed `nope`, matching the table's `cat nope`; the refusal reasons fit the panel.

## Progression items that concern Chapter 8
- Hardware vocabulary: device driver, network stack, pager, cycle and MHz, state machine and cache line are glossed where first used. Fix.
- Preemption (Chapter 6) not mentioned: §8.6 says OS-4's scheduler is cooperative, and why. Fix.
- "Kernel thread" in two senses: §8.5 now says "a thread that the kernel runs to poll the ring". Fix.
- §8.7 uses readiness and completion before Chapter 9: the frontier paragraph is shortened and points to §9.7 for both terms. Fix.
- Barrelfish "belongs in Part IV": declined. The brief asks for the multikernel in this chapter; it stays as one paragraph, with cache line glossed.
- Cost units multiply: addressed by the new §8.2 paragraph (8-3).

## What worked (keep)
The ten-byte message table, Walkthrough 8.1, the `rogue` table and its Careful, the rules under the §8.5 table and the "zero-copy moves work" paragraph, the complete console server, `cat4`'s tag trick, Figure 8.4 with step numbers, the doubling exercise.

## Cut for length
The new foundation and explanation paragraphs pushed the chapter past STYLE's prose limit, so two passages went: the §8.5 exercise on publishing the head after every byte, and the cost-model paragraph at the end of §8.3, whose content the new §8.2 paragraph now covers. Several paragraphs were shortened without losing a claim: Tanenbaum–Torvalds, the WIT and WASI 0.3 paragraphs, Barrelfish, the table notes of §8.6, and the frontier. Prose is now about 38,000 characters.

## Declined
Only the Barrelfish move (see above).
