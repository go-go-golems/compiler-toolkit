# Newcomer review, Part IV (first half): Chapters 16, 17, 18

Reviewer persona: JavaScript web developer, no OS or compiler background. Earlier chapters (0 to 15) refreshed only by
skimming each one's opening paragraph, section headings, sentences with a bold term, and Key points. Chapters 16, 17
and 18 read linearly, with every figure PNG, walkthrough frame and sketch frame looked at where the text places it.
Severity counts: 1 high, 15 medium, 30 low (at most ten low per chapter, picking the ten most useful).

---

## Chapter 16

### Findings

**16-M1. §16.4: where the constant 116 comes from**
- Quote: "plus 36 bytes of headers for each read (a 23-byte call and a 13-byte reply) plus the open and close"; in the Exercise: "so the constant is 115 instead of 116".
- Category: number-noise. Severity: medium.
- Student: I tried to rebuild $T(k)$ from the sentence. For `thesis.txt` the open is 15 + 20 + 13 = 48 bytes and the close is 19 + 13 = 32, so "the open and close" gives 80, not 116. I only got 116 once I noticed that the last read, the one that returns 0, also costs 36 bytes and is not counted in $36\lceil n/k\rceil$. The Exercise then asks me to adjust "the constant" by one byte, which I can only do if I know what is inside it.
- Fix: "...plus 36 bytes for each read, including the final read that returns 0, plus the open and close: 48 + 36 + 32 = 116 for a 20-byte path."

**16-M2. §16.5: retransmission "until a reply comes", then "after five tries"**
- Quote: "*At least once*: retransmit the call after each timeout until a reply comes." Later: "Its 50th write timed out after five tries (−110, `ETIMEDOUT`)".
- Category: confusing or contradictory. Severity: medium.
- Student: From the three definitions I understood that the two retransmitting protocols keep trying forever. Then the crash run gives up after five tries, and the whole statement of Birrell and Nelson's guarantee ("if it reports failure...") depends on that give-up. The timeout length ($4L$ = 2 ms) appears only in the caption of Figure 16.4, and the try limit only as `tries` in the API in §16.9. I couldn't tell whether the 0.1-loss table was also capped at five tries.
- Fix: In the list of three protocols, say "retransmit after each timeout of $4L$ = 2 ms, up to five tries, then report −110". Then the crash paragraph follows on from it.

**16-M3. §16.5 loss table: the "round trips" column counts calls that got no reply**
- Quote: table row "| maybe | 78 | 22 | 91 | 101 | 0 |"; definition in §16.3: "A **round trip** is one message from a node to another and the reply that comes back to it."; "*At most once* makes the same 131 round trips, because it retransmits exactly as often".
- Category: confusing or contradictory. Severity: medium.
- Student: Under *maybe*, 22 calls never got a reply, yet 101 round trips are counted. Under the definition at most 79 or 80 complete round trips happened. The column is really "calls sent, retransmissions included", which is also why the two retransmitting protocols both show 131. I also couldn't work out where 101 comes from: open + 100 writes, so no close? The `journal` source isn't shown.
- Fix: Rename the column "calls sent (with retransmissions)", or define the counter that way in §16.3. Say whether `journal` closes its file.

**16-M4. §16.6: "registers", "value stack", "open blocks", `Machine.snapshot()`**
- Quote: "The registers are what `Machine.snapshot()` returns besides memory: the value stack, and for each frame the function, the index of the next instruction, the locals and the open blocks."
- Category: undefined-term. Severity: medium.
- Student: Chapter 1 defined a register as a slot inside the processor and said WebAssembly is a stack machine that does *not* name registers. Now a stack machine has "registers". "Value stack" might be Chapter 1's "operand stack", but nothing says so. I had never seen "open blocks", or `Machine.snapshot()`, in what I remember. I guessed that an open block is a `block`/`loop` that has been entered and not yet left, and Figure 18.3 two chapters later confirmed it. The term carries a lot of weight: §16.8 uses it ("four open blocks recorded as instruction indices and stack heights"), and in Chapter 18 it is a field of the serialized state and the subject of a `validateState` rule and a forgery.
- Fix: One sentence: "Milojičić's 'registers' are, on the teaching machine, everything `Machine.snapshot()` (Chapter 15) records about where execution is: the operand stack (§1.3) and, for each frame, ... An *open block* is a `block` or `loop` whose start the frame has passed and whose `end` it has not; the machine records where it started and how high the stack was, so that a `br` knows where to go."

**16-M5. §16.6 strategy table: "dirty", "backing store", "on demand"**
- Quote: "only modified pages; the rest are fetched from backing store on demand"; Sprite row: "modified pages are written to a file server".
- Category: undefined-term. Severity: medium.
- Student: "Backing store" and "on demand" mean nothing to me. "Dirty" comes up three times (the table, "This is eager dirty copying", and Sprite's "dirty pages are flushed" in §16.7) and is never defined. From the row I worked out that dirty means modified, but I couldn't tell where the backing store lives, or why a page "fetched on demand" doesn't count as a residual dependency.
- Fix: Add a gloss under the table: "A page is *dirty* if it was written since it was loaded. The *backing store* is the disk copy a page can be reloaded from. *On demand* means when the program first touches it, through a page fault (Chapter 7)."

**16-M6. §16.6: "This is eager dirty copying", but wc's only page is dirty**
- Quote: "With `memory: 'changed'`, it carries only the runs of bytes that differ ... This is eager dirty copying, with the program's own initial image as the backing store."
- Category: confusing or contradictory. Severity: medium.
- Student: The table says eager dirty copying moves "only modified pages". `wc` has one page of 65,536 bytes, and it has written its buffer into that page, so the page is modified. Page-level eager dirty copying would therefore send all 65,536 bytes, the same as `all`. The book's 48-byte figure comes from comparing *byte runs*, which is a different granularity. I thought I had misread the table.
- Fix: "This is eager dirty copying at the granularity of byte runs instead of pages. At page granularity it would send wc's whole page, because the page has been written."

**16-M7. §16.6 Walkthrough and §16.7: `os.putc` is not one of the kernel's system calls**
- Quote: §16.1: "offers the same system calls, `os.open`, `os.read`, `os.write` and `os.close`"; Walkthrough 16.1 frame 5: "step 1,203: os.putc(46), a CWRITE to alpha"; §16.7: "`os.putc` returns nothing, so the interface has no way to report that the console is gone."
- Category: confusing or contradictory. Severity: medium.
- Student: `cat` wrote to the console with `os.write(1, ...)`, which returns a count. `wc` uses `os.putc`, which the chapter never introduced. The crash argument in §16.7 depends on that choice: with `os.write` the failure could have been reported. I also had to work out that 46 is the code for `.`.
- Fix: Add `os.putc(c)` to the list in §16.1 ("and OS-0's `os.putc(c)`, which writes one byte to the console and returns nothing"), and write "os.putc(46) ('.')" in the frame.

**16-L1. §16.3: mapping Birrell and Nelson's five parts onto the kernels**
- Quote: "The user is a kernel that executes a system call on a handle whose node is not its own."
- Category: confusing. Severity: low.
- Student: I expected the guest (`cat`) to be the "user". Instead the "user" is a kernel, `Kernel.receive` is two parts at once, and the guest isn't in the mapping. Figure 16.2 labels the columns well, but this paragraph made me reread three times.
- Fix: A two-column table (B&N part → book function), plus one sentence saying the guest sits outside the RPC, above the user.

**16-L2. §16.4: microseconds equated with bytes**
- Quote: "The two costs are equal at $k = 2L + 36$: 1,036 bytes on the default link".
- Category: number-noise. Severity: low.
- Student: $2L + 36$ is in microseconds, but the answer is given in bytes. This only works because $b = 1$ µs per byte, which $T(k)$ assumed silently (its byte terms carry no $b$).
- Fix: Write $T(k)$ with $b$, and $k = (2L + 36b)/b$, then say "with $b$ = 1".

**16-L3. Figure 16.3 caption: "almost by half"**
- Quote: "Left of them, time falls almost by half with each doubling of $k$".
- Category: number-noise. Severity: low.
- Student: I computed $T(k)$ from the formula. For $L$ = 500: 256→512 saves 35%, 512→1,024 saves 27%. For $L$ = 50: 64→128 saves 33%. Only the doublings far left of the mark come close to half.
- Fix: "far left of them, time nearly halves with each doubling; the saving shrinks towards the mark".

**16-L4. §16.5 Careful: "idempotent"**
- Quote: "make such calls idempotent (writing at an explicit offset instead of appending)".
- Category: undefined-term. Severity: low.
- Student: I know the word from HTTP PUT, but a reader who doesn't gets only an example.
- Fix: "idempotent, so that doing them twice has the same effect as doing them once".

**16-L5. Figure 16.4 (d) and the crash run return different errors for the same write**
- Quote: caption: "answers the next retransmission with −116: the line was written, and the caller was told the call failed"; text: "Its 50th write timed out after five tries (−110".
- Category: confusing. Severity: low.
- Student: In both, the server crashes after executing the write and before replying, yet the figure's caller gets −116 and the text's gets −110. I worked out that the figure's server comes back within the try budget and the text's (down for 10 ms, which is five 2 ms timeouts) does not, but neither place says so.
- Fix: In the caption, "down for less than five timeouts"; in the text, "down for 10 ms, as long as all five tries".

**16-L6. Walkthrough 16.1 sits before the policies it shows**
- Quote: frame 4: "0 console on alpha (stays home)", "3 file on beta, ref 1 (now local)"; frame 5: "a CWRITE to alpha".
- Category: order. Severity: low.
- Student: The walkthrough comes at the end of §16.6, but "home", "stays home" and console forwarding are only explained in §16.7. I didn't know why the console stayed behind.
- Fix: Move the walkthrough after the first paragraph of §16.7, or caption it "under the `transfer` policy of §16.7".

**16-L7. "step" means two things**
- Quote: Try it: "lab:sketch?id=16-distributed/rpc&node=alpha&file=notes&step=10. It shows `cat` on `alpha` ten events in"; the log just above: "step  10  os.read(3, 256, 64)".
- Category: confusing. Severity: low.
- Student: In the log, step 10 is the instruction where the read *starts*. In the sketch, step 10 is the tenth event, *after* the read returned. The sketch's "steps 10" counter happens to match, which made it worse. The migration explorer's top-right "step 0" is also an event count, while its title says "moved to beta at step 1000", meaning machine steps.
- Fix: Call the sketch position "event" in the URLs and on the sketch header, as the Courier and OS-9b sketches already do ("event 0 of 33").

**16-L8. §16.5 Try it: the sketch runs a different `journal`**
- Quote: text: "appends the six bytes `entry\n` to `/home/ada/journal.txt` 100 times"; sketch frame header: "journal: 20 appends to /home/ada/journal.txt on alpha".
- Category: figure-or-code. Severity: low.
- Student: I opened the sketch expecting to reproduce the table (118 lines, 131 round trips) and found a run of 20.
- Fix: Say "the sketch runs 20 appends so that the losses are easy to find", or default the sketch to 100.

**16-L9. §16.7 Exercise: "take r from the table"**
- Quote: "(Its remaining steps are 3,761; take $r$ from the table.)"
- Category: number-noise. Severity: low.
- Student: The table has no column for "round trips if it stayed, after step 1,000". I had to work it out as 11 − 3 = 8 (seven reads and a close), then 15 − 8 = 7.
- Fix: "$r$ = 15 − 8 = 7: fifteen console round trips after the move against the eight file calls it would have made at home."

**16-L10. Sketch frame rpc-s10: bytes copied 19 after the read returned 64**
- Quote: frame: "→ 64, 1 round trip" with "bytes copied 19".
- Category: figure-or-code. Severity: low.
- Student: The chapter's own count (the 895 bytes copied = 19 path + 438 read + 438 written, which I checked) says the first read copies 64 bytes out, so after it returns the counter should read 83.
- Fix: Count the copy-out at the event where the read returns, or annotate that the counter updates when the guest resumes.

### Counts and claims checked (Chapter 16)

These agree with the text, all computed by hand:
- Call size $15 + 4a + p$ and reply size $13 + p$, field by field. READ: 23/77. OPEN: 15 + 19 = 34 (the path `/home/ada/notes.txt` is 19 bytes). Round trips of 1,100 µs and 1,032 µs.
- The log times 1,047 / 2,147 / 3,247 µs.
- The step numbers 3, 10, 18, 24, counted against the `cat` listing. This works only if `block` and `loop` count as steps and the `loop` is not re-executed after `br`.
- Table §16.4. Crossings: 6 and 18. Bytes copied: 45 = 9 + 18 + 18 and 895. Bytes on the link: 159 and 805, message by message. Link times: 4,159 and 10,805. Steps 32 and 116, which are one more than the 31 and 115 instructions I count from the listing (presumably an `end`), consistently in both.
- $R$ = 10. $T(16)$ = 272,428 and $T(1024)$ = 11,356 µs, a ratio of 24.0. 259 and 7 round trips. Exercise: ⌈438/100⌉ = ⌈438/96⌉ = 5, giving 8 round trips, 733 bytes, 8,733 µs.
- Loss table: 78 + 13 = 91. 118 − 100 = 18 = duplicates suppressed.
- The crash console: I counted 49 `.` and 51 `!`, 100 characters.
- Image: 36 + 321 + 65,540 + 120 + 84 = 66,101, and 609. 48 = 32 + 16. MIGRATE 67,129 and 1,637 µs (a call with no arguments). Walkthrough MIGRATE 624 = 609 + 15. Clock 4,818. One console byte costs 1,029 µs (5,847 − 4,818), so CWRITE is 29 bytes.
- Policy table: 23 calls after the move = 7 reads + 15 console bytes + 1 close. 31 = 23 + 8. Totals 35, 19, 11. Link times 11,645 and 20,253 (= 3,181 + 1,637 + 15 × 1,029) and 85,745. The `home` rows are mutually consistent (102,818 − 37,326 = 67,045 − 1,553).

Cannot be checked from the text: 37,326 µs for `home` (the SYS argument layout isn't given), wc's 4,761 steps and its state at step 1,000 (its source isn't shown), and 101 under *maybe* (see 16-M3).

---

## Chapter 17

### Findings

**17-M1. §17.2: the reply exchange is faster than three round trips, and the text doesn't say why**
- Quote: "The whole exchange takes six messages, 44 bytes and 2,539 µs".
- Category: number-noise (and order). Severity: medium.
- Student: §17.1 had just taught me that a send costs a full round trip, 1,014 µs. Three sends (end, letter, answer) should be about 3 × 1,000 + 44 = 3,044 µs. I couldn't make 2,539 until I used the walkthrough's "take(0) returns 1 at 511 µs" and guessed that the server's answer leaves at the same moment as its acknowledgement of the letter: 511 + 505 + 509 + 509 + 505 = 2,539. The fact that OS-9 runs messages concurrently ("it simulates time with events") only comes in §17.7, five sections later.
- Fix: Move the event-time sentence from §17.7 into §17.1, and add after the number: "less than three round trips, because the server sends its answer while the acknowledgement of the letter is still on the link".

**17-M2. §17.4: the linear wanderer's link time is less than its own messages add up to**
- Quote: table row "| linear | `abcde` | `1fghij` | 10 | 2 | 5,332 µs |"; "The move itself is a 267-byte `MOVE` message".
- Category: number-noise. Severity: medium.
- Student: Five values at 1,014 µs is 5,070, plus MOVE (500 + 267 = 767) and WHERE (506), which comes to 6,343. The table says 5,332. It matches only if the MOVE leaves the moment the fifth value arrives (4 × 1,014 + 509 = 4,565), while the fifth acknowledgement is still travelling, and if the WHERE overlaps too. The text never says when the move starts relative to the acknowledgement.
- Fix: "The wanderer calls `go(1)` as soon as its fifth value arrives, while that value's acknowledgement is still on the link, so the MOVE arrives at 4,565 + 767 = 5,332 µs, and the WHERE overlaps it."

**17-M3. §17.5: "whole 65,536-byte page ... k ≥ 130" and "130 times the breakeven"**
- Quote: "for an agent that carries its whole 65,536-byte page is $k \ge 130$. The two images give 130 times the breakeven, because the breakeven is the image size divided by the cost of a question."
- Category: number-noise. Severity: medium.
- Student: I plugged $I$ = 65,536 into $k > (2I − 12)/(2L + 18)$ and got 128.7, so $k \ge 129$, not 130. Working back from the table's 132,762 µs = 2(501 + $I$) gives $I$ = 65,880, which the body never states; it only appears in Key points ("a 65,880-byte one"). The "because" doesn't hold either. If the breakeven is the image size divided by the cost of a question, the two breakevens should differ by the ratio of the images, 65,880/348 ≈ 189, and the real values (0.67 and 129.4) differ by about 193. The "130" is the ratio of the rounded-up integers 1 and 130. The $L$ = 50 figure of 1,117 also needs 65,880 (65,536 gives 1,111).
- Fix: "an agent that carries its whole page, a 65,880-byte image, needs $k \ge 130$". Delete "130 times the breakeven" or replace it with "the breakeven grows in proportion to the image".

**17-L1. §17.1: handle 0 changes meaning from Chapter 16**
- Quote: "The kernel installs a process's first ends at handles 0, 1, … before it starts."
- Category: confusing. Severity: low.
- Student: In Chapter 16, handles 0 to 2 were the console ("handles 0–2 are this node's console"). Here handle 0 is a channel end and `putc` uses no handle. I reread the consumer twice before I believed `recv(0)` wasn't reading the console.
- Fix: "Unlike Chapter 16's kernels, OS-9 binds no console handles; `putc` writes to the local console directly."

**17-L2. §17.1 table versus the listings: results that the table doesn't show**
- Quote: table row "| `send(h, v)` | sends the `i32` value `v` ...", with no result shown; the client listing has "call $send" followed by "drop" (and the same for `chan` and `give`).
- Category: figure-or-code. Severity: low.
- Student: The listing drops a value that the table says isn't returned. What do `send`, `give` and `chan` return?
- Fix: Add "→ 0 or an error" to those rows.

**17-L3. §17.1: where the 9- and 5-byte messages come from**
- Quote: "each a 9-byte value message and a 5-byte acknowledgement"; later 11 (END), 6 (WHERE), 267 (MOVE).
- Category: number-noise. Severity: low.
- Student: Chapter 16 gave a byte-by-byte message format, and I used it to check everything. OS-9 has a different format that is never shown, so I can't predict a new message. Later I had to back out a 6-byte "request" message from the alias totals (511 bytes).
- Fix: A three-row table like §16.3's: VAL = kind 1 · channel 4 · value 4; ACK = kind 1 · channel 4; END, WHERE, REQ, MOVE.

**17-L4. §17.2: "a calculus of processes"**
- Quote: "The **π-calculus** is a calculus of processes in which channels are named".
- Category: assumes-background. Severity: low.
- Student: To me "calculus" means derivatives. The definition uses the word to define itself. The rule below is readable, but I didn't know what "behaves as $P$" means for a process, or that `|` means "running side by side" until the next sentence.
- Fix: "a *calculus* here is a tiny formal language with rules for how its terms step, as arithmetic has rules for simplifying expressions"; read `|` aloud as "in parallel with".

**17-L5. Walkthrough 17.1: two numberings in one frame**
- Quote: frame 2: "1  end 2: reply !".
- Category: figure-or-code. Severity: low.
- Student: Handle 1 holds end 2. The end ids (0 to 3) are never introduced, and the Try it talks only about handles ("handle 1 is empty").
- Fix: Caption: "ends are numbered by the kernel (end 0 to end 3); handles are each process's own indices".

**17-L6. §17.4: "activation records"**
- Quote: "the activation records of operations executing inside an object moved with it".
- Category: undefined-term. Severity: low.
- Student: I guessed "stack frames", the word Chapter 5 used.
- Fix: "activation records (stack frames, Chapter 5)".

**17-L7. §17.4/§17.5: when a WHERE message is sent**
- Quote: §17.4: "the node holding that channel's output end receives one 6-byte `WHERE` message"; §17.5 Try it: "the total is three messages, two of them moves".
- Category: confusing. Severity: low.
- Student: In the wanderer run the output end's node is `beta`, the very node the wanderer moves to, and a WHERE is still sent (2 messages after the move). By that rule the agent's two moves should give four messages, not three. The real rule, `if (holder.node !== notifier)` with the old node as the notifier, is only visible in the §17.7 code, which also uses `size`, `info`, `update`, `forward`, `deliver` and `holderOf` without defining them.
- Fix: In §17.4: "The old node sends the WHERE, unless it is itself the node that holds the output end."

**17-L8. §17.5 table: the "flat" travelling cost moves**
- Quote: "Travelling costs $2(L + 1 + I)$ for an image of $I$ bytes, whatever $k$ is."; table row "| 130 | 133,354 µs | 1,700 µs | 132,764 µs |".
- Category: number-noise. Severity: low.
- Student: 1,698 µs at $k$ = 1 and 10, but 1,700 at 130. Something in the image grew by a byte per move, and the text doesn't say what.
- Fix: A footnote: "at $k$ = 130 the sum needs one more byte in each image".

**17-L9. §17.5: Obliq's "free identifiers" and "execution engines"**
- Quote: "their free identifiers keep their bindings to the sites they came from, through network references"; "procedures can be sent to *execution engines*".
- Category: order / undefined-term. Severity: low.
- Student: Free variables are only defined in §18.2. "Engine" in this book means a WebAssembly engine (§1.3), so "execution engines on other sites" read to me like Wasm engines.
- Fix: "the variables a procedure uses but does not define (its *free variables*, §18.2) keep referring to...", and "Obliq's *execution engines*, servers that run procedures sent to them".

**17-L10. §17.6: Erlang's "link"**
- Quote: "When the machine running one end of a link dies, the runtime of the surviving node delivers an exit message".
- Category: confusing. Severity: low.
- Student: In this Part, "link" is the network between `alpha` and `beta`, and "end" is a channel end. I read this as a network cable having ends. Erlang links are something else: two processes asking to be told if the other dies.
- Fix: "When two processes are *linked* (each asked to be told if the other dies) and the machine running one of them dies..."

### Counts and claims checked (Chapter 17)

These agree with the text:
- 12 messages, 84 bytes, 6,084 µs.
- 44 = 11 + 5 + 9 + 5 + 9 + 5, and 2,539 reconstructed as in 17-M1.
- MOVE 267 = 266 + 1. Image 146 + 92 + 8 + 8 + 12 = 266. 5,332 reconstructed as in 17-M2.
- Alias: 35 messages = 10 + 1 + 6 × 4, where "six remaining values" are five letters plus the final 0. The "ten values" in the text don't include that 0, which briefly threw me.
- Bytes: 343 = 70 + 267 + 6. 511 = 70 + 267 + 6 × (9 + 6 + 9 + 5), which implies an unstated 6-byte request. 11,422 ≈ 5,332 + 6 × 1,015, consistent with that request size.
- Agent: 385 = 1² + … + 10². 2,032, 11,194 and 133,354 from $k(2L + 18) + 2L + 14$. 1,698 µs. 1,117 at $L$ = 50, but only with $I$ = 65,880. The breakeven inequality checks out algebraically.
- §17.7 table: 42 = 10 × 4 + 2 messages and 294 bytes for calling. 704 = 2 × 349 + 6 for travelling.

---

## Chapter 18

### Findings

**18-H1. §18.5: the log has moved from `beta` to `alpha` without a word**
- Quote: §18.1: "Stop `wc` from Chapter 16 at step 1,000, as §16.6 did"; §18.5 table row: "| no | proxy to `alpha` | proxy to `alpha` | 23 | 23,794 µs | `alpha` |"; Walkthrough 18.1 frame 1: "has a copy of /home/ada/log.txt".
- Category: confusing or contradictory. Severity: high.
- Student: Chapter 16 set up the world: "Node `beta` stores the files under `/home`", and `wc` "opens `/home/ada/log.txt` on `beta`". Moving `wc` to `beta` under `transfer` made its reads local, so only the 15 console bytes crossed. Here, moving the same `wc` to the same `beta` makes "seven reads, a close" go back to `alpha`, unless `beta` happens to "have the log". So in Chapter 18 the file lives on `alpha` and `beta` may hold a replica, but nothing says so. I spent a long time convinced the table was wrong. §18.1's "as §16.6 did" makes the mismatch worse.
- Fix: One sentence at the top of §18.5 (or §18.1): "Unlike Chapter 16, OS-9b's kernels share no name space: `/home/ada/log.txt` is stored on `alpha`, and `beta` may hold a replica (`world({ replicas })`)." Then add a column or footnote comparing with Chapter 16's `transfer` run (15 round trips).

**18-M1. §18.1: the four parts of a computation leave out memory**
- Quote: "A running computation is four things: its code, the values it has captured, the rest of the computation still to run, and the resources it holds."
- Category: confusing. Severity: medium.
- Student: Chapter 16 told me that "the memory dominates the image" and is the main design choice. The §18.1 table puts locals under "captured state", frames under "the rest", and handles under "resources". `wc`'s 32 changed bytes of buffer are in no row. Then §18.4's state table has a memory field of 49 bytes. Is memory captured state, or part of the continuation? Chapter 16 split the same image into memory, registers, communication state and kernel context, and nothing maps one split onto the other.
- Fix: Add memory to the "captured state" row ("the locals ... and the 32 bytes of its buffer that differ from the initial memory"), and add one sentence mapping Chapter 16's split onto this one.

**18-M2. §18.3 table row 1 and Key points: "(Chapter 16)" numbers that are not Chapter 16's**
- Quote: "| all code, all memory, no asking (Chapter 16) | 0 | 0 | 515 | 65,687 | 65 | 66,273 | 2 | 67,273 µs |"; "The first row is Chapter 16's eager copy of everything"; Key points: "OS-9b's for `wc` is 195 bytes, against 66,273 for Chapter 16's eager copy."
- Category: confusing or contradictory. Severity: medium.
- Student: Chapter 16's table gave this migration as code 321, kernel state 84, total 66,101 bytes, 67,129 µs. Every number in the "(Chapter 16)" row is different. Presumably this is the same *strategy* in OS-9b's encoding (hashed parts, 4-byte integers, a different handle record). The Key point then compares 195 bytes of *state* with 66,273 bytes of *everything on the link*. The like-for-like comparisons would be 195 against 65,687 (state), or 781 against 66,273 (the whole move with changed memory).
- Fix: Label the row "Chapter 16's strategy, in OS-9b's encoding (Chapter 16's own encoding: 66,101 bytes)". Rewrite the Key point as "195 bytes of state against 65,687 with all memory; 781 bytes on the link against 66,273".

**18-M3. §18.3: code 515 against 419 for the same three parts, and "it always pays in bytes"**
- Quote: "Content addressing ... costs something when it has not: the manifest and the answer are 194 bytes and one extra round trip. On this link the extra round trip costs more time than the 417 bytes of code it saves ... and it always pays in bytes."
- Category: number-noise / contradictory. Severity: medium.
- Student: With `beta` empty, both rows 2 and 3 send all three parts, yet the code column says 515 without asking and 419 with asking. From Figure 18.1, 419 = 311 + 3 × 36. The extra 96 = 3 × 32 must be hashes sent inside the image when there's no manifest, but that's never said. Row 3 puts 879 bytes on the link against row 2's 781, so asking cost 98 bytes, and "it always pays in bytes" is false for an empty target. "417 bytes of code it saves" is really the net saving, 781 − 364, after paying for the manifest.
- Fix: "Without a manifest the image names each part inside itself (32 bytes each), so the code is 515 bytes instead of 419." Change the last clause to "and it pays in bytes whenever the target has any of the code", and make it "saves 417 bytes net".

**18-M4. §18.4: "Every integer in it is 4 bytes", but the sizes say otherwise**
- Quote: "Every integer in it is 4 bytes:"; header row: "status, the result count of a pending call, steps, crossings | 10".
- Category: number-noise. Severity: medium.
- Student: Four integers at 4 bytes each is 16, not 10. The memory row describes count, offset, length and bytes, which gives 4 + 4 + 4 + 32 = 44, not 49. Only by adding Figure 18.2's two runs (59 = 5 + 4 + 2 × 8 + 34) did I find an unlisted 5-byte prefix. The frames row (124) adds up only if locals and open blocks each carry a 4-byte count that the row doesn't mention: 4 + 32 + 4 + 4 + 4 + (4 + 5 × 4) + (4 + 4 × 12) = 124. I did confirm totals 195, 229 and 87.
- Fix: "Every count and value is 4 bytes; status and the pending result count are 1 byte each (header 1 + 1 + 4 + 4 = 10); memory begins with a 1-byte mode and its 4-byte size". Add "a count, then" to locals and blocks.

**18-M5. §18.4 and §18.6: the frame vocabulary that `validateState` is written in**
- Quote: "stack base, result count, locals, and per open block its pc, stack height and result count"; "using the validator's own type stack (§1.5) as the reference for every height"; "every frame but the first starts on the stack at or above its caller's"; "(less a pending result)".
- Category: undefined-term / difficulty-jump. Severity: medium.
- Student: This is the hardest page of the Part, and it rests on words never defined here: stack base, result count, pending call or pending result, type stack, open block (see 16-M4), immutable global. I don't remember §1.5 having a "type stack". "Starts on the stack at or above its caller's" made sense only once I guessed that all frames share one value stack and the stack base is where a frame's slice begins. Figure 18.3 rescues "open blocks" and "height". Nothing rescues "pending result".
- Fix: Before the checklist, a five-line glossary: *value stack* (one array shared by all frames), *stack base* (where this frame's part starts), *result count* (how many values a function or block leaves when it ends), *pending result* (the value an import call still owes a suspended process), *type stack* (validation's record, at every instruction, of how many values are on the stack and of what type). Or a small picture of one stack with two frames' slices marked.

**18-L1. §18.2: "function 5" in a module of two functions**
- Quote: "function 5, instruction 23, means something only for these exact bytes of code"; §18.1: "a module of 317 bytes: two functions".
- Category: confusing. Severity: low.
- Student: Two functions, but index 5? I worked out that imports take the first indices (0 to 3), and §18.3's last paragraph ("both import `os.putc` first") confirms it, but only later.
- Fix: "function 5 (imports are numbered first, so wc's two functions are 4 and 5)".

**18-L2. §18.2: `static e` and `Static τ`**
- Quote: "the form `static e` is allowed only when every free variable of `e` is bound at top level, its value has type `Static τ`".
- Category: assumes-background. Severity: low.
- Student: I don't read Haskell, and τ is never explained.
- Fix: "a value of type `Static τ`, a static pointer to something of type τ".

**18-L3. §18.5: a third meaning of "port"**
- Quote: "A port, such as an open file, and any reference to a device are wrapped in a process".
- Category: confusing. Severity: low.
- Student: Chapter 16's Amoeba and Mach ports identified services. Chapter 17 mentions Hoare's ports. Here a port is a Scheme I/O stream. None of the three is defined.
- Fix: "A Scheme *port* (an open stream, such as a file)".

**18-L4. §18.6 Try it: "the innermost open block"**
- Quote: "which forges the innermost open block"; table: "the third open block, `block $scanned`, moved one instruction"; error: "open block 2 is at pc 21".
- Category: figure-or-code. Severity: low.
- Student: Figure 18.3 shows four open blocks, and the innermost is `loop $scan` at 21. The forgery changes the third, `block $scanned`. "Third open block" and "open block 2" are the same block counted from 1 and from 0.
- Fix: "forges the third of the four open blocks (block 2, counting from 0)".

**18-L5. Figure 18.2: "registers 160 bytes"**
- Quote: "registers 160 bytes".
- Category: figure-or-code. Severity: low.
- Student: The §18.4 table just above splits the state into globals, value stack and frames. The figure uses Chapter 16's word "registers" for the sum (4 + 8 + 148), so I had to add the rows up to match.
- Fix: Label it "globals, stack and frames: 160 bytes".

**18-L6. §18.7: the condensed `migrate`**
- Quote: "send(from, to, 'IMAGE', code(missing) + state + handles);" and "for (const part of received)".
- Category: figure-or-code. Severity: low.
- Student: `dst`, `from`, `received`, `skeleton`, `bodies`, `hashOf`, `indexOf` are all undefined. The manifest/want exchange is collapsed into `dst.store.has`, and `+` on byte arrays reads as string concatenation.
- Fix: Comment the three message sends (MANIFEST, WANT, IMAGE) as separate lines and declare `dst = w[to]`.

**18-L7. §18.8: "one step of wc's work"**
- Quote: "each tick does one step of `wc`'s work"; same paragraph group: "the three ticks on the teaching machine took 1,803 steps".
- Category: confusing. Severity: low.
- Student: A *step* is one instruction (§1.6). A tick here is about 601 steps.
- Fix: "each tick does one chunk of `wc`'s work".

**18-L8. §18.8 research table: unexplained runtimes and compiler terms**
- Quote: "WAMR and WasmEdge"; "by code that an ahead-of-time compiler inserts"; "at stable points".
- Category: undefined-term. Severity: low.
- Student: I know a JIT from Chapter 12, but not "ahead-of-time", "stable points", or that WAMR and WasmEdge are WebAssembly runtimes.
- Fix: Parenthetical glosses: "(two WebAssembly runtimes outside the browser)", "(compiles the whole module before it runs, unlike a JIT)", "(points the compiler chose where the state is easy to describe)".

**18-L9. §18.9: "WasmFX" first appears in a table**
- Quote: "| WasmFX continuations | yes | no | no |".
- Category: undefined-term. Severity: low.
- Student: §18.8 said "the WebAssembly stack-switching proposal" and cited Phipps-Costin. Is WasmFX the same thing?
- Fix: In §18.8: "the stack-switching proposal (WasmFX, [Phipps-Costin et al.])".

**18-L10. §18.5: the console costs a different amount than in Chapter 16**
- Quote: row "| yes, same hash | ... | 15 | 15,330 µs |".
- Category: number-noise. Severity: low.
- Student: 15,330 is 15 × 1,022, so a 22-byte console exchange. Chapter 16's `transfer` run sent the same 15 console bytes at 1,029 µs each (15,435). The file round trips here (8,464 = 8,000 + 180 + 7 × 36 + 32) do match Chapter 16's format. The console format changed silently.
- Fix: A footnote: "OS-9b's console proxy message is 7 bytes shorter than Chapter 16's CWRITE".

### Counts and claims checked (Chapter 18)

These agree with the text:
- Figure 18.1: 127 + 69 + 115 = 311, plus a 6-byte code-section header = 317. 419 = 311 + 3 × 36 (a 32-byte hash and a 4-byte length per part). Tally: 186 + 69 + 126 + 6 = 387, and 384 = 186 + 126 + 2 × 36.
- Migration table: each row's bytes = manifest + want + code + state + handles + 6. Walkthrough 18.1 shows where the 6 comes from: IMAGE 680 = 679 + 1, ACK 5. Link time = (2 or 4) × 500 + bytes. 194 = 97 + 97.
- State: 10 + 49 + 4 + 8 + 124 = 195. Figure 18.2: 229 = 10 + 59 + 160, with 160 = 4 + 8 + 148.
- §18.5: 23 = 7 + 1 + 15.
- "110 244": 12 + 98 lines.
- Hops: 841 = 97 + 97 + 489 + 87 + 65 + 6, with 489 = 381 + 3 × 36. 256 = 97 + 1 + 87 + 65 + 6. 87 = 10 + 49 + 20 + 4 + 4. 1,803 = 3 × 601 (Figure 18.4).
- Tally's `i32.const 17` is the length of `/home/ada/log.txt`.
- Figure 18.3's heights against its listing (pc 23, height 1).

Disagreements are listed above: 18-M2, 18-M3, 18-M4, 18-L10.

---

## Progression across Part IV (first half), and what it assumes from Parts I to III

**Assumed but never established (in what I retained from Chapters 0 to 15):**
- `Machine.snapshot()` and `Machine.restore`. Chapter 5 gave me `Machine.SUSPEND`/`resume`, and Chapter 15 "a snapshot plus a position in the log", but not these calls or what they return. Chapters 16 and 18 build migration on them.
- What the teaching machine records about a frame: "open blocks", "value stack" (Chapter 1 said "operand stack"), "stack base", "result count", "pending result", and validation's "type stack" (§1.5). Chapter 1 defined only the operand stack, the call stack and the program counter. This is the main gap of the Part (16-M4, 18-M5).
- The WebAssembly function index space, with imports numbered first (18-L1).
- `os.putc` as a system call of an OS-1-style kernel (16-M7). Handles 0 to 2 as the console and handle 1 as "standard output" (§16.2): Chapter 3 defined the file descriptor, but I don't recall 0, 1 and 2 being the standard streams.
- "Part II" as a set of chapters (§17.1, "The processes of Part II").
- Paging words that Chapter 7 may have defined but whose memory-transfer use is never glossed: dirty page, backing store, on demand (16-M5).

**Re-explained (mostly well):**
- Chapter 17 restates Chapter 8's channel and then narrows it for CSP, explicitly. This is good.
- Chapter 18 restates the continuation (Chapter 5), the checkpoint (Chapter 15) and stack ripping (Chapter 5), briefly and with pointers. This is good.
- Chapter 18 re-splits Chapter 16's migration image into code, captured state, the rest of the computation and resources, without mapping it onto Chapter 16's split (memory, registers, communication state, kernel context), and drops memory from the split (18-M1).

**Contradictions between chapters:**
- The file's location: `beta` in Chapter 16, `alpha` (with an optional replica on `beta`) in Chapter 18 (18-H1).
- The size and time of "Chapter 16's eager copy": 66,101 bytes and 67,129 µs in Chapter 16, against 66,273 bytes and 67,273 µs labelled "(Chapter 16)" in Chapter 18 (18-M2).
- §17.9: "Chapter 18 extends OS-9 with migration between engines." §18.7: "OS-9b is `lib/os9b.js`: two OS-1-style kernels over Chapter 16's link", with handles, files and a console, and no channels. Which is it? If OS-9b is not built on Courier, fix §17.9. If it is, say where the channels went.
- Console handles: 0 to 2 in Chapter 16 and Chapter 18, none in Chapter 17 (17-L1).
- "Register": a processor slot (§1.2) against Milojičić's category name (§16.6, Figure 18.2).
- "Port": a service identifier (Amoeba, Mach, §16.1–16.2), a CSP naming alternative (§17.1), and a Scheme I/O stream (§18.5), all undefined (18-L3).
- "Engine": a WebAssembly engine (§1.3) against Obliq's "execution engines" (17-L9). "Link": the network (Chapter 16) against an Erlang process link (17-L10). "Step": an instruction against a sketch event (16-L7) and a tick's unit of work (18-L7).

**Difficulty from the end of one chapter to the start of the next:**
- Chapter 15 to 16: smooth. §15.8 "deterministic systems as a substrate for migration" sets up Chapter 16, which opens with history and a two-node model that has one cost formula.
- Chapter 16 to 17: smooth opening (CSP in words), then a notation jump at §17.2 (the π-calculus reduction rule with overbar, angle brackets, `|` and substitution). It is explained in words right after, so the jump is short.
- Chapter 17 to 18: the gentlest opening of the three (a JavaScript closure). The steepest climb of the Part is §18.4 to §18.6: a byte-level frame encoding and a seven-rule state validator built on vocabulary the book never defined (18-M5).

**Ideas that belong elsewhere:**
- OS-9's event-driven time model (§17.7, "it simulates time with events") belongs in §17.1, before the first timing that depends on overlap (17-M1, 17-M2).
- Walkthrough 16.1 belongs after §16.7 introduces the `home`/`transfer` policies it shows (16-L6).
- A definition of an "open block" and of the frame layout belongs where `Machine.snapshot()` first appears (Chapter 15, or §16.6 at the latest), not left to Figure 18.3.
- Obliq's "free identifiers" (§17.5) comes before free variables are defined (§18.2). Either gloss it there or point forward.
- The try limit and the timeout length (§16.5) belong in the protocol definitions, not only in a caption and the API (16-M2).

---

## Term inventory

"Defined" means a bold or italic definition, or an explicit gloss, in the chapter. "Never" means no definition anywhere I could see. Terms carried from earlier chapters name the chapter I remember them from.

### Chapter 16

| term / notation | first used | defined |
|---|---|---|
| distributed operating system | §16.1 | §16.1 (bold) |
| network operating system | §16.1 | §16.1 (italic) |
| node | §16.1 table ("the nodes of a cluster") | §16.1, one paragraph later (italic) |
| $t = L + bm$, $L$, $b$, µs | §16.1 | §16.1 |
| round trip | opening paragraph | §16.3 (bold) |
| prefix table | Fig 16.1 caption | §16.2 (italic) |
| transparency (access, location, migration, failure, relocation, replication, concurrency) | §16.2 | §16.2 (bold + table) |
| multicast | §16.2 | §16.2 (inline gloss) |
| broadcast | §16.2 | never |
| port (Amoeba, Mach) | §16.1 table | never (Amoeba's "identifies a service" partly) |
| capability | §16.1 table | Chapters 3 and 10 |
| reference (ref) | §16.2 | §16.2 |
| epoch | Fig 16.1 / §16.2 | §16.5 |
| standard output | §16.2 | never (handle 1 implied) |
| remote procedure call (RPC) | §16.3 | §16.3 (bold) |
| user-stub, server-stub, RPCRuntime, marshalling, bind | §16.3 | §16.3 (italic) |
| call id | §16.3 table | §16.5 |
| ⌈ ⌉, $R$, $T(k)$ | §16.4 | §16.4 (ceiling assumed from Chapter 3) |
| maybe / at least once / at most once | §16.5 | §16.5 (italic) |
| timeout, tries | §16.5 | value only in Fig 16.4 caption; limit only in §16.9 API |
| ESTALE −116, ETIMEDOUT −110 | §16.5 | §16.5 (gloss) |
| idempotent | §16.5 Careful | never |
| process migration | §16.6 | §16.6 (bold) |
| load balancing, daemon | §16.6 | never (ordinary words) |
| freeze / extract / transfer / rebuild / resume, image | §16.6 | §16.6 (italic) |
| registers (teaching-machine sense) | §16.6 | §16.6 (loose) |
| value stack | §16.6 | never (Chapter 1 "operand stack") |
| open block(s) | §16.6 | never (pictured in Fig 18.3) |
| `Machine.snapshot()` | §16.6 | never |
| eager all, eager dirty, copy on reference, flushing, pre-copy | §16.6 table | §16.6 table |
| dirty, modified page, backing store, on demand | §16.6 table | never |
| data segment | §16.6 | assumed (Chapter 3) |
| home node | Fig 16.1 ("home node alpha") | §16.7 (bold) |
| residual dependency | §16.7 | §16.7 (bold) |
| deputy, body, shadow | §16.7 | §16.7 (italic) |
| `home` / `transfer` policy, SYS, CWRITE | §16.3 list, §16.7 | §16.7 |
| `os.putc` | Walkthrough 16.1, §16.7 | never in this chapter (Chapter 1's putc) |
| socket, register file | §16.8 | never |
| heterogeneous / homogeneous | §16.8 | by example |
| portable instruction set | opening paragraph | §16.8 (by argument) |

### Chapter 17

| term / notation | first used | defined |
|---|---|---|
| communicating sequential processes (CSP) | opening paragraph | §17.1 (bold) |
| `p!e`, `q?x` | §17.1 | §17.1 |
| port (Hoare) | §17.1 | never |
| channel (CSP sense), channel end, `!` / `?` | opening paragraph | §17.1 (refines Chapter 8) |
| OS-9 system calls `send recv chan give take close go here putc` | §17.1 | §17.1 table |
| acknowledgement, value message | §17.1 | §17.1 (sizes given, format never) |
| π-calculus | opening paragraph | §17.2 (bold, circular "calculus") |
| $\bar{x}\langle y\rangle.P$, $x(z).Q$, the parallel bar, ⟶, $Q\{y/z\}$ | §17.2 | §17.2 |
| mobile channel | §17.2 | §17.2 (bold) |
| end ids (end 0 to 3) | Walkthrough 17.1 | never |
| send-and-lose | opening paragraph | §17.3 (bold) |
| alias / aliasing | §17.3 | never (ordinary word) |
| linear ownership, `linear` / `alias` options | §17.3 | §17.3 (bold) |
| offers (waiting on a channel) | §17.3 | §17.3 (gloss) |
| `SHARED`, `CLAIM`, `CLONE` | §17.3 | §17.3 (gloss) |
| `stream`, `future` (Component Model) | §17.3 | §17.3 (as "unbuffered one-way channels") |
| mobile process | §17.3 | §17.4 (bold) |
| activation record | §17.4 | never |
| forwarding address | §17.4 | §17.4 |
| MOVE, WHERE | §17.4 | §17.4 (when WHERE is sent: only §17.7 code) |
| mobile agent | opening paragraph | §17.5 (bold) |
| place, ticket, permit, `meet`, remote programming | §17.5 | §17.5 (italic) |
| execution engine (Obliq), free identifiers, network references | §17.5 | never (free variables: §18.2) |
| breakeven inequality | §17.5 | §17.5 |
| Pid | §17.6 | §17.6 |
| mailbox | §17.6 | never |
| link (Erlang) | §17.6 | never |
| event (simulation), quantum | §17.3 ("every event"), §17.7 | §17.7; quantum Chapter 6 |
| KRoC, KRoC.net, TCP | §17.8 | named |

### Chapter 18

| term / notation | first used | defined |
|---|---|---|
| closure | opening paragraph | §18.2 (bold) |
| free variables | §18.2 | §18.2 (italic) |
| closure conversion, closed function, environment record | opening paragraph | §18.2 (bold) |
| static pointer | opening paragraph | §18.2 (bold) |
| `static e`, `Static τ`, code label | §18.2 | never (τ) |
| content-addressed code | opening paragraph | §18.3 (bold) |
| SHA-256, cryptographic hash | §18.3 | §18.3 (gloss) |
| skeleton, code section | §18.3 | §18.3 (italic); sections Chapter 1 |
| manifest, want, image | §18.3 | §18.3 (italic) |
| serialized continuation | opening paragraph | §18.4 (bold) |
| pc | §18.4 | Chapter 1 |
| stack base, result count, pending call / pending result | §18.4 | never |
| open block | §18.1 | never (pictured Fig 18.3) |
| resource rebinding, proxy | opening paragraph ("proxies") | §18.5 (bold, italic) |
| port (Scheme) | §18.5 | never |
| `Machine.restore` | §18.6 | §18.6 (by what it does not check) |
| `validateState` | §18.6 | §18.6 |
| type stack | §18.6 | refers to §1.5; not recalled |
| immutable global | §18.6 | never |
| authentication, signature | §18.6 | §18.6 (gloss) |
| tick (program style) | Fig 18.1 ("function tick") | §18.8 |
| checkpoint/restore | §18.8 | §18.8 (bold) |
| WAMR, WasmEdge, ahead-of-time compiler, stable points, bytecode | §18.8 table | never |
| stack-switching proposal | §18.8 | Chapter 5 |
| WasmFX | §18.9 table | never named before |
| typed / serializable / resource-explicit / validatable / compiled | §18.9 | §18.9 (list) |

---

## What worked (keep it)

**Chapter 16**
- One cost formula ($L + bm$) and a byte-by-byte message format. With them I could check nearly every number in the chapter: dozens of figures, from 1,047 µs to 102,818 µs, all agree.
- The four-run table in §16.4, with the sentence "That is exactly what transparency means, and also exactly what it hides". The point lands in one look.
- §16.5 builds up step by step: maybe, then at least once, then at most once, then the crash, the epoch, and the precise guarantee. The `journal` table with "13 of the 22 failures the call had arrived" made lost replies concrete.
- The policy table and the honest conclusion "in this model neither move pays off". Also the crash comparison: `home` fails loudly, `transfer` loses output silently.
- §16.8 argues why migration stalled and turns it into a reason for the rest of the Part.

**Chapter 17**
- The reply-channel walkthrough with both handle tables and "channel state kept here". I could watch an end leave one table and appear in the other.
- Figure 17.2, the holders grid: linear against alias in one picture, with the two-holder cells in red.
- The linear against alias wanderer, ending in "both processes, healthy and on a healthy machine, wait forever". It ties residual dependency back to Chapter 16.
- The agent breakeven, derived from the measured costs, plus the general lesson (state small, latency high).
- "An Erlang Pid is an output end that can be copied freely": one sentence that maps a real system onto the chapter's model.

**Chapter 18**
- It opens with a JavaScript closure and then does closure conversion by hand in JavaScript. This is the best on-ramp in the Part for this reader.
- Figure 18.1 makes content addressing visible: `$num` has the same hash in both programs, and "2 of 3 parts sent".
- The forgery table, with a "restored without validation" column. Each check earns its place by showing what goes wrong without it.
- "Set the local that counts lines from 2 to 100 ... `wc` prints `110 244`", a crisp statement of what validation cannot do.
- `tally` as "the stack ripping of Chapter 5 done by hand": a clear payoff of an earlier chapter.
- The five-property definition of the missing object in §18.9, and the table of systems against it.

---

## Top issues ranked by harm to a newcomer

1. **18-H1**: the log file silently moves from `beta` (Chapter 16) to `alpha` (Chapter 18). The rebinding table reads as wrong.
2. **16-M4 + 18-M5**: the frame vocabulary (open block, value stack, stack base, result count, pending result, type stack, `Machine.snapshot`) is never defined. Chapter 18's state encoding and `validateState` are built on it.
3. **18-M2**: the "(Chapter 16)" row and the Key point quote numbers that differ from Chapter 16's, and compare state bytes with total bytes.
4. **17-M1 + 17-M2**: OS-9 timings (2,539 µs, 5,332 µs) can't be reproduced until the event model arrives in §17.7, and even then the overlap is never stated.
5. **16-M2 + 16-M3**: the retransmission protocols are defined without their limits, and "round trips" is counted in a way that contradicts its definition.
6. **18-M3**: code 515 against 419 for the same parts is unexplained, and "it always pays in bytes" contradicts row 3.
7. **18-M4**: "every integer is 4 bytes" contradicts the 10-byte header and the 49-byte memory field.
8. **17-M3**: the breakeven of 130 can't be reproduced from "65,536-byte page"; the 65,880-byte image appears only in Key points.
9. **16-M5 + 16-M6**: "dirty", "backing store" and "on demand" are undefined, and "eager dirty copying" is claimed for a byte-run scheme whose page-level version would send wc's whole page.
10. **18-M1**: Chapter 18's four parts of a computation leave out the memory that Chapter 16 said dominates.
11. **16-M7**: `os.putc` is not one of the stated system calls, yet the crash argument rests on it.
12. **16-M1**: the constant 116 doesn't match "plus the open and close", and the Exercise asks the reader to adjust it.
