# Review notes: Chapter 9 (from review/partIIb-newcomer.md: 2 medium, 4 low, and progression items)

## Findings and decisions
- 9-1 (medium), the file layer sits in the kernel after Chapter 8 kept it out; "server" changes meaning. Fix. The end of §9.1 now says plainly that `Files.attach` gives OS-4 a monolithic file layer for this chapter, so that the name-space code reads as one file, and what the microkernel version would cost (each lookup a message to a server process). `MemFS` and `DevFS` are called file systems throughout; "server" is kept for processes (Plan 9's file servers are processes, §9.5). The §9.8 sentence is shortened to a back-pointer.
- 9-2 (medium), the disk model is assumed. Fix. Three sentences before the FFS paragraph: a disk reads and writes whole numbered blocks; a single small write (one 512-byte sector, as OSTEP puts it) happens completely or not at all; a disk may finish pending writes in any order, because moving its head (a seek) is slow and it saves time by reordering. Metadata, transaction and barrier are defined where used. The FFS paragraph is shortened, and cylinder groups move to Further reading.
- 9-3 (low), "seven methods". Fix: "six methods and the root's inode number".
- 9-4 (low), "the one rule". Fix: two ordering rules, stated in both places; the Careful is about the first.
- 9-5 (low), bind's bullets and argument names. Fix: two bullets, `bind(src, dst, flag)` and `mount(fs, dst, flag)`, the same names in the code and in §9.10, with the worked example `bind("/home/ada", "/usr", replace)`.
- 9-6 (low), the import table lacks `open`, `write`, `close`. Fix: rows added, and one sentence on descriptors 0 to 2 (reserved by the book's convention, left empty here) and on why `cat9` opens `/dev/cons`.

## Progression items that concern Chapter 9
- "Block" in three senses: §9.2's new sentences say "disk block" where the sense could be confused. Fix.
- "Server" as a JavaScript object: fixed with 9-1.
- Pipe, terminal, anonymous FTP, non-blocking descriptor, stable storage: glossed in a few words where used. Fix.
- "Kernel thread" (io_uring's polling thread): rephrased as in Chapter 8. Fix.
- FFS "belongs in Further reading": partly. The brief asks for one FFS paragraph; it stays, shortened, and cylinder groups move to Further reading.

## What worked (keep)
Figure 9.1's two resolutions of one inode, Figure 9.2's enumeration, the `cat9` table with its column-by-column paragraph, §9.6's "A name space is a capability" with the 26-byte `..` path, the two formulas $1+T+k$ and $2+T$, the batching exercise.

## Declined
None.
