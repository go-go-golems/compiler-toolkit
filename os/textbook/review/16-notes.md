# Review notes: Chapter 16 (from review/partIVa-newcomer.md: 7 medium, 10 low, and the progression items for Chapter 16)

## Medium
- 16-M1 (fix): §16.4 says where 116 comes from: 36 bytes for every read, including the final read that returns 0, plus the open (48) and close (32) for a 20-byte path: 48 + 36 + 32 = 116. The Exercise names the open's 47 bytes for the 19-byte path, so the reader can adjust the constant.
- 16-M2 (fix): the three protocol definitions in §16.5 now state the limits: a timeout of $4L$ = 2 ms after each try, at most five tries, then −110 (`ETIMEDOUT`). The crash paragraph refers back to them.
- 16-M3 (fix): the counter counts calls sent, retransmissions included. §16.3 now says so where the round trip is defined ("the kernels count a round trip for every call they send, whether or not a reply comes"), and the loss table's column is renamed "calls sent (with retransmissions)". The text says `journal` does not close its file (101 = open + 100 writes).
- 16-M4 (fix): §16.6 defines what the teaching machine records: the *operand stack* of §1.3 (one array shared by all frames, called the value stack in `lib/machine.js`), and per frame its function, the index of the next instruction, its locals and its *open blocks*: a `block`, `loop` or `if` the frame has entered and not left, recorded with its start and the stack height at entry, so that a branch knows where to go. "Registers" is named as Milojičić's word for this. `Machine.snapshot()` points back to Chapter 15's checkpoints.
- 16-M5 (fix): a gloss under the strategy table: *dirty* (written since it was loaded), *backing store* (the copy on disk or a server a page can be reloaded from), *on demand* (when the program first touches it, Chapter 7).
- 16-M6 (fix): "eager dirty copying at the granularity of byte runs instead of pages; at page granularity it would send `wc`'s whole page, because the page has been written."
- 16-M7 (fix): §16.1 lists `os.putc(c)`, Chapter 1's call that writes one byte to the console and returns nothing; the walkthrough frame says "os.putc(46), a '.'".

## Low
- 16-L1 (fix): the mapping of Birrell and Nelson's five parts is now a two-column table, with a sentence saying that the guest sits above the user, outside the RPC.
- 16-L2 (fix): $T(k)$ carries $b$; the knee is $k = 2L/b + 36$, "1,036 bytes with $b$ = 1 µs per byte".
- 16-L3 (fix): Figure 16.3's caption: far left of the marks, time nearly halves with each doubling; the saving shrinks towards the mark; right of them a doubling saves a quarter or less.
- 16-L4 (fix): "idempotent, so that doing them twice has the same effect as doing them once".
- 16-L5 (fix): Figure 16.4 (d) says the server is down for less than five timeouts; the text's run is down for 10 ms, as long as all five tries.
- 16-L6 (fix): the walkthrough's caption says it runs under the `transfer` policy of §16.7, which keeps the console at home.
- 16-L7 (fix, partly): the bench's timeline parameter must be called `step` (it drives the bench's controls), so the URLs keep it. Both Chapter 16 sketches now say "event k of n" in their headers, and the migration explorer shows the machine step separately ("machine step 3000").
- 16-L8 (fix): the Try it says the sketch runs 20 appends so that the losses are easy to find.
- 16-L9 (fix): the Exercise gives $r$ = 15 − 8 = 7.
- 16-L10 (fix): the bytes-copied counter in the RPC stepper lagged by one event because the kernel logged a read before copying its data out. `lib/net16.js` now logs after the copy-out; the totals are unchanged.

## Progression items for Chapter 16
- `Machine.snapshot()` and `Machine.restore`: pointed back to Chapter 15 where §16.6 first uses them.
- "Register" in two senses: handled with 16-M4.
- Handles 0 to 2: §16.1 says they are standard input, output and error, the file descriptors of Chapter 3.

## Declined
- Moving Walkthrough 16.1 after §16.7 (16-L6's first option): the walkthrough shows the five steps of migration, which §16.6 defines; the caption now names the policy and points to §16.7, which is enough to read it.
