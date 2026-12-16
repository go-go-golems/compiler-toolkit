# Part II, second half (Chapters 8 to 10): newcomer review

Reader: a JavaScript programmer with a few years of shipping web apps. I have never studied operating systems or compilers. What I remember of Chapters 0 to 7 is only what the brief allowed: each chapter's opening paragraph, its section headings, the sentences with a bold term, and its Key points. (I listed headings and bold-term lines with grep and read the opening and Key points with offsets. While reading the end of P.4 I also saw the preface's conventions table. I do not count it as remembered.) I read Chapters 8, 9 and 10 line by line, in order. I looked at every figure PNG, the five walkthrough frames and every sketch frame at the point where the text sends me there. I checked every count I could.

Findings: **1 high, 10 medium, 10 low** (the brief allows at most ten low findings, so these are the ten I think help most; smaller items are in the count checks and the term inventory).

---

## Chapter 8

### 8-1. §8.5: "OS-4 can map one page into two instances (`Postbox.share`)."
- Category: confusing or contradictory. Severity: **high**.
- Student: This is the mechanism the whole section runs on, and Chapter 7 told me it cannot exist. Chapter 7's Key points say a linear memory "cannot give memory back, be sparse, share single pages or resume after a fault". Its opening says a linear memory "cannot be unmapped, remapped or shared page by page". Here one page sits "at address 65,536, as its page 1" in the client and "at address 0, as its page 0" in the console. I came up with three explanations. (a) Chapter 7's software MMU does it. That can't be right: the MMU costs 24 to 33 steps per access, and the ring costs only about a quarter more guest steps than copying (38,413 against 30,535), which §8.5 blames on "a mask with 255 and an addition", not on translation. (b) It is a `SharedArrayBuffer`, which I remember from Chapter 4 as "the one exception to sharing nothing". But that is a whole memory, not one page at different addresses. (c) The teaching machine is JavaScript, so the kernel can alias a page. That fits "OS-4 runs only on the teaching machine" (§8.6), but the text never says it. If (c) is true, the ring cannot be built on a real engine. That limit matters for the chapter's promised skill, "say when copying or sharing is the right way", and it is never stated.
- Fix: After the first sentence of §8.5 (or in a Careful), say how `share` works and how this squares with §7.6. For example: "The teaching machine keeps memory as pages, so the kernel can make the client's page 1 and the console's page 0 the same bytes. A real engine cannot (§7.6). It would need a memory imported into both instances, or the software MMU of §7.7." Then add a line in §8.8 saying the ring channel is teaching-machine-only.

### 8-2. §8.2: "14 context switches in all, against 129 when every line is a synchronous call."
- Category: number-noise (count does not follow from the text). Severity: **medium**.
- Student: I tried to derive 14 from the stated rule: the client "runs until the queue is full, then the server drains the queue, then the client fills it again". That gives rounds of 8 lines and 64/8 = 8 server runs. Using the counting rule from the Try it ("after the first switch to the client, two for every line", and the `lines-post` frame where 3 lines give 2), I get 1 + 8 + 7 = **16**, not 14. The sketch's 32-line frame shows `post 8`, but that number fits both 8-line and 10-line rounds, so it doesn't decide anything. The only rule I found that gives 14 is never stated. A `post` that finds the console already waiting in `recv` is handed straight to it without using a queue slot (as `call` does with `handOver` in §8.6). The blocked ninth `post` then goes in when a slot frees. So each round carries 10 lines (1 handed over, 8 queued, 1 blocked), 64 lines take 7 rounds, and 1 + 7 + 6 = 14. I also needed §8.6's "counts a context switch whenever the next process differs from the last" to see why the first run is free. That sentence comes four sections after the number.
- Fix: In §8.2, state the hand-off rule and the switch-counting rule, and give the arithmetic: "10 lines per round, 7 rounds: 1 + 7 + 6 = 14." Or draw a strip like Figure 8.3 for `post`.

### 8-3. §8.2: "What asynchronous delivery buys is fewer context switches." (and the `context switches` column of §8.5)
- Category: motivation. Severity: **medium**.
- Student: From Chapter 5 I remember that on the teaching machine "there is nothing to store", and that it is "a misleading place to see what it costs". OS-4 runs on the teaching machine. So I don't know why 14 instead of 129 is worth anything. The table backs up my doubt: `post` saves 115 switches but only 767 guest steps (29,768 against 30,535), and those steps are presumably the reply handling, not the switches. Chapter 3 called bytes copied "the book's third unit of cost". Chapter 8 quietly adds a fourth (context switches) and a fifth (messages), and splits crossings into IPC and other crossings, without saying what a switch costs or how to weigh it against a crossing. Liedtke's numbers in §8.3 are for a call and its reply, not for a switch.
- Fix: Add one paragraph in §8.2 on what a switch costs on a real machine: saving and loading registers, changing the address space, and the TLB that "must be emptied when the tables change" (Chapter 7). Give one rough number, and say that the book counts switches separately because the teaching machine charges no steps for them.

### 8-4. §8.5: "The order of the steps prevents a lost wake-up" / "With one producer and one consumer, no lock is needed"
- Category: difficulty-jump / assumes-background. Severity: **medium**.
- Student: Three things stopped me. (1) I have never needed a lock: JavaScript runs one thing at a time. The text tells me one isn't needed without telling me what it is or why it would be. (2) "Lost wake-up" is never defined; I only get its prevention. (3) The book says OS-4 runs one instance at a time (§8.4 Careful: "The order matters even though OS-4 runs one instance at a time"). §8.6 adds "The scheduler runs the first ready process until it blocks". So the console's sequence (set flag, check the tail again, wait) cannot be interrupted, and the client cannot publish "in between". I guessed the paragraph is about real multicore machines, but it is written as a property of OS-4. I also couldn't find how a process gets the handle `h` that `notify` and `wait` take: no spawn example in §8.6 gives one. `new Postbox({ fuel, … })` in §8.8 hints at preemption, which would make the race possible, but nothing says OS-4 preempts.
- Fix: Add a short foundation paragraph: two processes "run at the same time" when they are on two cores, or when a preemptive kernel (Chapter 6) can stop one between any two instructions. Show the lost wake-up as a four-row interleaving (console checks the tail and finds it empty; client publishes, sees no flag, doesn't notify; console sets the flag and waits forever). Define a lock in one sentence. Say whether OS-4 can produce that interleaving, and where the notification handles come from.

### 8-5. §8.5: "the console server sees the same bytes at address 0, as its page 0"
- Category: confusing or contradictory. Severity: **medium**.
- Student: Figure 8.1 gives every process "1 page, own memory". The console server in §8.6 receives at address 0 and writes its reply at 1024, both in page 0. If the ring console's page 0 is the shared page, the client can write anywhere in the console's memory. That undercuts §8.3's case for microkernels: "A bug in a driver server can damage only that server's memory." The trust paragraph only warns that the producer can change "the bytes the consumer is reading". I couldn't tell whether the ring console has a second, private page or keeps everything in locals.
- Fix: Say what the ring console's memory holds and which page is private. Add: "sharing a page gives the peer write access to all of it, so a server keeps nothing else there."

### 8-6. §8.3: "took 10 µs on his L3 kernel and 230 µs on Mach … he summarised short IPC on L3 as 22 times faster than on Mach"
- Category: number-noise. Severity: low.
- Student: 230 / 10 = 23, not 22. I couldn't tell whether 22 comes from a different measurement or is a slip. The paragraph also packs in 486, 50 MHz, 107 cycles, 2 µs, 8,700, 600, 200,000 and 224 cycles on an ARM11. Of those, only 107 cycles against 230 µs teaches me something (entering the kernel is cheap, Mach's IPC was not).
- Fix: Write "about 23 times", or say what the 22 measures. Cut the ARM11 figure or move it to Further reading.

### 8-7. §8.1: "A **channel** is the path that messages take between two parties; in this chapter's system it is the connection between one process and one endpoint"
- Category: confusing. Severity: low.
- Student: Handle (an index), endpoint (a kernel object) and channel (a "connection") arrive in one paragraph. "Connection between one process and one endpoint" sounds exactly like an entry in the process's handle table, so I guessed that. I only confirmed it in §8.6's code: `const ch = p.handles[h]` and `ch.ep`. In between, §8.4's "Each client's channel to an endpoint keeps its own state" made sense only under that guess.
- Fix: Add one sentence in §8.1: "In OS-4 a channel is what a handle-table entry holds: the endpoint, and this process's place in its contract."

### 8-8. Walkthrough 8.1 and Figure 8.3: counters shown before they are explained
- Category: figure-or-code. Severity: low.
- Student: Walkthrough frame 1 shows `crossings 3` before any message has moved, and frame 4 jumps from 4 to 11. The explanation ("the kernel's two calls of `_start`, … and six calls of `dev.putc`") comes two sections later, in §8.6. Frame 2 says the client is "in the kernel: ipc.call" but crossings are still 3; they reach 4 only in frame 3. Figure 8.3's caption says "A whole round costs four crossings", but four rounds × 4 = 16, not the 17 printed below. My count: 5 console waits + 3 client waits + 4 client notifies + 3 console notifies + 2 `map` calls = 17. The rounds are not uniform, and the two `map`s are counted (they are `ipc` imports, which I had to work out). I can see only about 13 red ticks, because several overlap at step 0.
- Fix: Put §8.6's crossing breakdown into Walkthrough 8.1's caption. In Figure 8.3's caption write "2 `map` + 1 first wait + 4 rounds, the last without a client wait or console notify = 17".

### 8-9. §8.4 and §8.6 Try it: the sketch opens at a step that doesn't show what the text describes
- Category: figure-or-code. Severity: low.
- Student: The §8.4 Try it opens `rogue` at `step=4` and says "the four refusals appear on the kernel's lane". The frame shows two refusals, and the panel's reason is cut off: "tag 9 is not a message of". The §8.6 Try it opens `cat` at `step=6` and says "Step forward through the `get` request and watch the bytes-copied counter rise by 16". At step 6 the `get` has already been delivered, bytes copied is already 16 and the file server is running, so stepping forward shows nothing of the sort. The same Try it says "set `system` to `missing`", but the table calls that system "`cat nope`".
- Fix: Open `rogue` after the fourth refusal (or say "step forward twice"), and open `cat` at step 5. Use one name for the missing-file system.

### Counts I checked in Chapter 8
- ✓ §8.1 message: 4-byte tag + "hello\n" (6) = 10 bytes; matches Walkthrough "lift: copy 10 bytes".
- ✓ §8.2 "13 IPC crossings … and 9": 4 calls + 1 `recv` + 4 × (`reply` + `recv`) = 13; 4 + 1 + 4 = 9.
- ✓ 129 = 1 + 2 × 64; Try it: 3 lines → 7; the `lines` frame at event 8 shows 3 switches after 1½ lines; `lines-post` stops at 2.
- ✗ 14 switches (8-2): 16 by the stated rule; 14 only with the unstated hand-off rule.
- ✓ 107 cycles at 50 MHz ≈ 2.1 µs. ✗ 22× against 230/10 = 23 (8-6).
- ✓ `rogue` table: `done(5)` is 8 bytes; 65,530 + 16 > 65,536; `write("ok\n")` = 7; reply 8. Row `rogue` 46 = 16 (two refused, copied) + 14 + 16, so the fourth refusal (2 bytes) was not copied, which fits "a refused one at most once" (§8.8) but is never said. The sketch's `bytes copied 16` after two refusals ✓.
- ✓ $2(L+4)+16 = 56$ for $L = 16$; 3,584 = 64 × 56; 2,560 = 64 × 40; 129 IPC crossings for both copying channels.
- ✓ Ring: 17 crossings and 8 switches reproduced from "fills the 256-byte ring four times … sleeps three times … the console sleeps five times" (with the two `map`s). "About a quarter more": 38,413 / 30,535 = 1.26.
- ✓ Walkthrough 8.1 against the console listing: the console runs 4 steps to `recv`, then 6 + 12 × 6 bytes + 4 (exit test) + 14 (build `done`, `reply_recv`) = 96; the client runs 5 + 1 + 2. So 9 → 10 → 106 → 108 ✓. Bytes 10 → 20 → 36 ✓; crossings 11 ✓; 3 switches ✓.
- ✓ Figure 8.4: "Welcome to OS-4.\n" is 17 bytes; 116 = 2 × (8 + 21 + 21 + 8); 26 crossings = 3 `_start` + 2 `recv` + 2 `call` + 2 `reply_recv` + 17 `putc`; 6 switches; 494 − 14 = 480 steps ✓. The sketch frame at event 6 (6 crossings, 16 bytes, 3 switches) ✓.
- ✓ Table rows `cat nope` (32 bytes, 7 crossings, 4 switches) and deadlock (4 crossings, 8 bytes, 1 switch).
- ✓ Exercise "each of the four counts doubles": messages 2 → 4, IPC crossings 3 → 6, bytes 36 → 72, switches 3 → 6.
- ✓ Sketch `channels`, 32 lines: 65 / 65 / 9 crossings, 1,792 / 1,280 / 0 bytes, 65 / 8 / 4 switches all follow the rules.

---

## Chapter 9

### 9-1. §9.5 to §9.7: "In Plan 9 a mounted tree belongs to a *file server*, a process that answers file operations as messages" … "hits in the console server" … "`lib/fs9.js` offers both styles to OS-4 processes, as imports of module `fs`"
- Category: order / contradictory. Severity: **medium**.
- Student: I had just learned, in §8.6, that in OS-4 "Drivers and file systems are processes. The kernel moves messages and decides who runs; that is all it does." The opening paragraph says "The build is a file layer for OS-4". So I expected `cat9` to `ipc.call` a file server. Instead it imports `fs.open`, `fs.read` and `fs.write`. §9.6's table counts 6 crossings and no messages or context switches, and `Files.attach(k)` gives every process the `fs` imports directly. So the file system answers system calls inside the kernel. That is the monolithic design §8.3 argued against. Meanwhile "server" now names `DevFS`, a JavaScript object, where Chapter 8 defined a server as a process that receives requests as messages. I thought I had misunderstood Chapter 8 until §9.8's "The file servers of this chapter are JavaScript objects inside the kernel, so that the name space code can be read in one file."
- Fix: Move that §9.8 sentence to the end of §9.1, and say plainly that `Files.attach` gives OS-4 a monolithic file layer for this chapter. Call `MemFS` and `DevFS` "file systems", and keep "server" for processes.

### 9-2. §9.2 and §9.3: "nearly every block read needed a seek" / "cylinder groups each with its own inodes and free-block bitmap" / "The disk may also reorder the writes it has been given"
- Category: assumes-background. Severity: **medium**.
- Student: The crash argument is built on blocks, and "block" is never defined for a disk. In this book it has already meant a basic block (Chapter 2) and an allocator's block (Chapter 7). I guessed a fixed-size piece of disk, which is probably right. I could not guess why "the disk may also reorder the writes", and that sentence is the premise of every crash state in Figure 9.2. Seek, bandwidth, cylinder group, free-block bitmap, metadata ("journals only the metadata"), transaction, "on the platter" and "issue a barrier" are also never defined. The FFS paragraph ends "`MemFS` keeps everything in memory, so this chapter counts lookups rather than seeks", so I learned a dozen hardware words for a disk the chapter doesn't have.
- Fix: Before the FFS paragraph, add three sentences. A disk reads and writes whole numbered blocks (say 4,096 bytes). Each block write happens completely or not at all, but a disk finishes pending writes in whatever order is fastest for it (moving the head, a seek, is slow). Metadata is the file system's own records (inodes, directories, bitmaps), as opposed to the file's bytes. Move cylinder groups to Further reading.

### 9-3. §9.1: "`lib/fs9.js` reduces the interface to seven methods"
- Category: number-noise. Severity: low.
- Student: I counted the listing: `root` ("the inode number of the root directory", a value, not a method), plus `lookup`, `create`, `read`, `write`, `readdir` and `stat`. That is six methods and one number.
- Fix: Write "six methods and the root's inode number".

### 9-4. §9.3: "under the one rule the protocol depends on, that the commit block is written only after the four blocks before it" (and the Careful: "this is the one ordering constraint")
- Category: confusing (count not derivable from the stated rule). Severity: low.
- Student: I tried to reproduce "24 crash states, 24 consistent" from that one rule alone, with the three home writes free. I got 16 log subsets × 8 home subsets before TxE, plus 8 after, = 136 states, most of them inconsistent. 24 = 16 + 8 needs a second rule: the home writes start only after TxE. The journaling paragraph does state it ("Only after the commit is on the disk does it write I, B and D"), but then both later sentences say there is only one.
- Fix: "Two ordering rules: the commit after the four log blocks, and the home writes after the commit. `journal()` enforces both, and this Careful is about the first."

### 9-5. §9.4: "The name space is built with two operations:" followed by "**bind** … `bind(new, old, flag)`" and "The flag says …"
- Category: confusing. Severity: low.
- Student: The list promises two operations, but its second bullet is the flag, not an operation. Mount is tucked inside bind's bullet. The argument names reversed my first reading. `new` is the existing directory being shown somewhere else, and `old` is the path it covers. The code then calls them `bind(src, dst, flag)`, and §9.10 goes back to `ns.bind(new, old, …)`. I only settled which was which from Figure 9.1's "17 → [7] replace" (`/usr` now shows `/home/ada`).
- Fix: Use two bullets, `bind(src, dst, flag)` and `mount(fs, dst, flag)`, with one pair of names throughout and a worked example: `bind("/home/ada", "/usr", replace)` makes `/usr` show Ada's home.

### 9-6. §9.7: the `fs` import table lists only `poll`, `read`, `setup`, `enter`
- Category: figure-or-code. Severity: low.
- Student: `cat9` in §9.8 imports `fs.open` and `fs.write`, and §9.10 lists "open, read, write, close, poll, setup, enter", but the table that documents the guest interface has neither `open` nor `write`. I learned `open`'s parameters (the address and length of a path) and its result (a descriptor, 3 for the first one) only from the listing. I also wondered why `cat9` opens `/dev/cons` instead of writing to descriptor 1, which Chapter 3 told me is the console.
- Fix: Add `open(path, len) → fd`, `write(fd, buf, n) → n` and `close(fd)` rows, and one sentence on why descriptors start at 3 here.

### Counts I checked in Chapter 9
- ✗ "seven methods" (9-3).
- ✓ Figure 9.1: three lookups against two; inode 8 is 28 bytes = "Ada: bind is a system call.\n".
- ✓ Eight subsets, three consistent, five damaged; Figure 9.2's labels match the text's three damage cases.
- ✓ 24 = 16 + 8 and 8 block writes, but only under two ordering rules (9-4).
- ✓ §9.4: Ada's `/bin/cat` in 2 lookups, `/bin/ls` in 3; the sketch frame "2 lookups, 1 9P walk" for the base name space.
- ✓ The whole §9.6 table: 79 = 14 + 9 + 2 × 28; 81 = 14 + 9 + 2 × 29; 37 = 8 + 9 + 2 × 10; 47 = 8 + 9 + 2 × 15; 48 = 9 + 9 + 2 × 15; 19 and 26 are the path lengths; 5 lookups = 2 + 3 for `/dev/cons`; 6 crossings.
- ✓ §9.5: `/usr/lib/motd` is 3 lookups and 2 walks in Ada's name space; `/home/ada/lib/motd` is 4 and 1.
- ✓ Figure 9.4: 9 and 6 crossings for $k = 4$; $1 + T + k$ and $2 + T$ give $2k+1$, $k+2$, $k+2$ and 3.
- ✓ 325 = 8 × 16 + 8 × 8 + 133; 165 = 8 × 4 + 133. The sketch for $k = 4$ (82 and 162 bytes) leaves the same 66 data bytes in both.
- ✓ Exercise: one request in flight costs $k + 2$ for both patterns.

---

## Chapter 10

### 10-1. Lead and §10.1: "OS-5 Keys, OS-4 with every right held as a key" / Figure 10.1 "capability list, one key per object"
- Category: order / undefined-term. Severity: **medium**.
- Student: The word "key" appears on 28 lines before it is defined in §10.7: "An entry of the table is a key: an object, a rights mask, the gates it was obtained through, and the object's version". Over the same pages I am given capability (Chapter 3), handle (Chapter 3, Zircon), C-list entry, reference (Miller) and grant (PatchOS). I guessed "key = a handle-table entry with rights", which turned out to be right. But through §10.2 I couldn't tell whether "key 3" means the number 3 or the thing it names, and that is exactly the distinction the §10.2 Careful turns on.
- Fix: In §10.1, right after C-lists, add: "OS-5, this chapter's system, calls an entry of a process's handle table a key: an object and a rights mask. 'Key 3' means the entry at index 3 of that process's own table." Then add one sentence mapping the synonyms.

### 10-2. Figure 10.2 (right): "pass key 1: /home/user/prog.f" then "compiler: read key 2: /home/user/prog.f"; "pass key 3: /sysx/bill" then "compiler: write key 3: /sysx/bill"
- Category: figure-or-code / order. Severity: **medium**.
- Student: The same file key changes number from 1 to 2 when it crosses, while the bill key keeps the number 3. I first thought the figure was wrong. My second thought was worse: the compiler is using its own key 3, which is the numbers-instead-of-names confusion the Careful warns about two paragraphs later. The rule that explains the figure ("rewrites the number in the delivered message to the receiver's index") comes after the table. That the compiler already holds key 0 (serve) and key 1 (its own bill key) is said only in §10.7 ("Key 1 is the compiler's bill key"). The honest-run sketch (user's keys 1 and 2 become the compiler's 2 and 3) confirmed the rule only once I knew it.
- Fix: Move the Careful's translation rule before Figure 10.2. In the figure, label the crossing ("user's key 1 → compiler's key 2") and list the compiler's table: 0 serve `compile`, 1 the bill with `write`, 2 and 3 received.

### 10-3. §10.1: "`dup` (may be copied) and `xfer` (may be passed in a message)"
- Category: contradictory. Severity: **medium**.
- Student: §10.2 says passing "installs a copy in the compiler's table", and §10.7 says lowering "pushes a copy onto the receiver's table". The sender keeps its key. So a key with `read+xfer` and no `dup` (the user's keys in Figure 10.2) does get copied, which seems to contradict `dup` meaning "may be copied". Then §10.6 says passing an `own` handle "moves it, as Zircon's channels do", and calls OS-5's `handle` field "a small version of the same lifting and lowering". I couldn't tell whether OS-5 copies or moves, or why two separate copy rights exist.
- Fix: Say it outright. "Passing a key in OS-5 copies it, and the sender keeps its own; `xfer` permits copies into other processes, `dup` copies within one. Zircon and the Component Model move instead." Or make OS-5 move, and fix §10.6's comparison either way.

### 10-4. Lead: "a name space in Chapter 9" (the only mention of name spaces in Chapter 10)
- Category: motivation (a promised comparison is missing). Severity: **medium**.
- Student: §9.6 is titled "A name space is a capability" and ends "Chapter 10 makes the comparison precise". §9.9 adds that "capability handles (Chapter 10) make every grant explicit but have no unions". Chapter 10 lists name spaces among the authorities in its first sentence and never comes back to them (one occurrence). I was waiting to learn: does a name space have "no designation without authority"? Is the guest's ENOENT the same kind of protection as the key world's −9? Is a parent's bind an "introduction" in §10.5's sense?
- Fix: Add one paragraph in §10.5 that applies the four rules to a Plan 9 name space. It is a per-process list indexed by strings, so designation and authority coincide (the guest's `cat9`). But a parent's bind is an introduction the child cannot see, and `..` must be resolved lexically (§9.6) or the list leaks.

### 10-5. §10.5: "the ACL model has neither no designation without authority nor no ambient authority, and only the object-capability model has all of their properties"
- Category: confusing. Severity: low.
- Student: I had to parse "neither no … nor no …" twice. "No ambient authority" is used as the name of a property that was never introduced as one, and I am not shown the four models or "all of their properties".
- Fix: "The ACL model lacks two of their properties: no designation without authority, and no ambient authority. Only the object-capability model has all of them." Optionally list the four models in one line.

### 10-6. Figure 10.4 caption: "Bob asked Carol for a key to her file, read four bytes of it, and asked Alice to shut the gate."
- Category: confusing. Severity: low.
- Student: I read this as saying revocation needs the revoked party to ask for it. §10.4 says Alice shuts the gate herself with `revoke`. The sketch's "read after ping" panel suggests the scripted run has Bob ping Alice to trigger the revocation, but "ping" is not in the text.
- Fix: "…read four bytes of it; then Alice shut the gate (in the scripted run, Bob's ping tells her when)."

### Counts I checked in Chapter 10
- ✓ Six rights bits: `read`, `write`, `send`, `serve`, `dup`, `xfer`.
- ✓ "The check that matters is the fourth": send, open `prog.f`, read, open `/sysx/bill`.
- ✓ The deputy table, reconstructed. `call` returns 8 (the `done` reply); `done(14)` = "PROGRAM HELLO\n". Crossings 11 / 8 / 7 / 4 counted from the calls each server makes. Bytes: the key-world request is 12 bytes (tag and two handles); 75 = 2 × 12 + 14 + 14 + 7 ("user 1\n") + 2 × 8; 54 = 75 − 14 − 7 (refused write, no billing); 12 = one lift, refused. ACL world: 158 = 179 − 21, the 7 bytes saved by the shorter output path copied three times.
- ✓ Figure 10.3: rights intersect; "all" on a `read+dup` key returns `read+dup`.
- ✓ The revocation table matches Figure 10.4 (caretaker 4 then 4; membrane 4 then −9).
- ~ The ACL sketch says "check 4 of 8" and the honest key-world frame shows 7 checks, the last being "serve key 0". Figure 10.2 shows 7 and 5 checks because it leaves out the final serve check, and §10.7's Try it lists six checks where the frame shows seven. A small disagreement, but a reader counting rows will notice.

---

## Progression across Part IIb, and what it assumes from earlier parts

**What these chapters assume that no earlier chapter established (from what I remember).**
- Concurrency. §8.4's Careful ("a sender that runs concurrently, on another core or in another thread"), §8.5's lock and lost wake-up, and §10.7's exercise (time-of-check-to-time-of-use) all assume two things running at once. Parts I and IIa gave me cooperative (Chapter 5) and preemptive (Chapter 6) scheduling on one processor. The only "at the same time" I remember is Chapter 4's Worker and `SharedArrayBuffer`. No chapter defines a core, a lock or a race. This is the biggest gap in the part (8-4).
- Hardware vocabulary: driver and device driver (from the lead of Chapter 8 on, never defined), network stack, pager, cycles and MHz, cache line (§8.5), disk block, seek, platter, barrier (§9.2 to §9.3, see 9-2), MIPS, FPGA, compartment (§10.6).
- Systems vocabulary: state machine (§8.4), metadata and transaction (§9.3), pipe and terminal (§9.7), anonymous FTP (§9.6), Unix groups (§10.1).
- §10.2 says "Chapter 3 told Hardy's story". Nothing of it is in Chapter 3's bold sentences or Key points, so I had no memory of it. The one-sentence retelling is enough, so this did no harm.
- §8.1's "little-endian" comes from the preface's conventions, which the skim did not cover.

**What they re-explain or contradict.**
- Chapter 7 says a linear memory cannot share single pages; §8.5 shares one page at two addresses (8-1).
- Chapter 5 says a switch costs nothing on the teaching machine; Chapter 8 makes switches the payoff (8-3).
- Chapter 6 built preemption (OS-3, fuel); OS-4's scheduler runs a process "until it blocks, ends or traps", and the change is never mentioned, even though `new Postbox({ fuel, … })` accepts fuel.
- Chapter 8 says OS-4's kernel only moves messages and schedules; Chapter 9 puts the file system inside it (9-1). Chapter 10 then drops Chapter 9's file layer: OS-5's files are `k.file(name, text, acl)`, with no name spaces.
- "Kernel thread": Chapter 5 uses it for a thread the kernel schedules (as opposed to a green thread); §8.5 and §9.7 use it for a thread running inside the kernel ("a kernel thread that polls a shared ring").
- "Block" now has three meanings: basic block (Chapter 2), allocator block (Chapter 7), disk block (Chapter 9), plus the verb (a process blocks).
- "Server": a process (Chapter 8), then a JavaScript object (`cons` server, §9.6).
- "Domain": Chapter 4's isolation domain, then Lampson's domains, which are subjects (§10.1). Nothing connects them.
- "World": the ACL world and the capability world (§10.2), then WIT worlds (§10.8).
- Names: Ada and Bob are users with files in Chapters 3 and 9. In Chapter 10 Bob is a process beside Alice and Carol, and "user" is a process too.
- Cost units multiply: steps, crossings and bytes copied (Part I), then context switches, messages and IPC crossings (Chapter 8), then lookups and walks (Chapter 9). Nothing says how to weigh them.
- Good re-explanations, kept short: copy-in and copy-out (§8.1), handles as in OS-1 (§8.1, §9.6), capability as Chapter 3's "first definition" developed (§10.1 to §10.5), PatchOS's broker (§10.3, §10.4).

**Jumps in difficulty.**
- From the end of Chapter 7 to the start of Chapter 8: none. §8.1's byte table is a gentle start.
- Inside Chapter 8: §8.3 (history packed with hardware numbers) and §8.5 (shared memory and sleeping, which needs concurrency the book hasn't taught).
- From the end of Chapter 8 to Chapter 9: §8.7 is dense. It uses completion-based, readiness, `select` and "a zero-length read" before Chapter 9 defines any of them. Chapter 9's start is gentle.
- Inside Chapter 9: the FFS paragraph and the disk model of §9.2 to §9.3, and the run of Linux names in §9.7 (`select`, `poll`, epoll, interest list, `epoll_wait`, `io_uring_enter`).
- From the end of Chapter 9 to Chapter 10: gentle. The access matrix is a table I can read at once.
- Inside Chapter 10: the §10.6 survey table (node, CNode, tag bit, derivation tree, `externref`, `own`/`borrow`, "outside this chapter's sources") is a list of names, not an explanation.

**Ideas that belong elsewhere.**
- A short concurrency foundation (two runners, an interleaving, a lock, time-of-check-to-time-of-use, lost wake-up) belongs before §8.4, since Chapters 8 and 10 both rely on it.
- §8.7's readiness and completion discussion belongs after §9.7, or should shrink to a pointer to it.
- Barrelfish (§8.5) reads like Part IV material (machines as networks), or Further reading.
- §9.8's "The file servers of this chapter are JavaScript objects inside the kernel" belongs in §9.1.
- §9.2's FFS layout belongs in Further reading, since `MemFS` has no layout.
- §10.7's definition of a key belongs in §10.1.
- §10.4 uses EROS's version numbers before §10.6 introduces EROS.
- The comparison of name spaces with capabilities promised in §9.6 belongs in §10.5 (10-4).

---

## Term inventory

First use is the section where the term or notation first appears in these chapters. "Never" means nothing in Chapters 0 to 10 that I remember defines it.

### Chapter 8
| term / notation | first used | defined |
|---|---|---|
| inter-process communication (IPC) | lead | §8.1 (bold) |
| message | lead | §8.1 (bold) |
| tag | §8.1 | §8.1 (italic) |
| little-endian | §8.1 | never in what I remember (preface conventions) |
| endpoint | lead | §8.1 (bold) |
| handle, handle table | §8.1 | Chapter 3 |
| the right to receive; `serve` | §8.1 | not in Chapter 8; "rights" §10.1 |
| channel | §8.1 | §8.1 (bold; not in the glossary); equal to a handle-table entry only in §8.6's code |
| copy-in, copy-out, bytes copied | §8.1 | Chapter 3 |
| synchronous IPC, asynchronous IPC | lead | §8.2 (bold) |
| send, receive, call, reply | §8.2 | §8.2 (italic) |
| serve / server, client | §8.1 ("the process that serves it") | §8.2 (bold / italic) |
| context switch | lead | Chapter 5; OS-4's counting rule §8.6 |
| `call`, `send`, `recv`, `reply`, `reply_recv`, `post`, `notify`, `wait`, `map` | §8.2 table | §8.2 table; `map` explained §8.5 |
| `msg`, `len`, `buf`, `cap` | §8.2 table | "a pointer and a length"; `cap` (capacity, not capability) never glossed |
| peer | §8.2 table | never |
| L3, L4, seL4 | §8.2 | seL4 §8.3; L3 and L4 never |
| bounded queue | §8.2 | §8.2 (inline) |
| notification | §8.2 table | §8.2 (italic) |
| driver, device driver, user-level driver | lead ("console driver") | never |
| deadlock | §8.2 Careful | by example |
| monolithic kernel | §8.3 | §8.3 (bold) |
| microkernel | lead | §8.3 (bold) |
| network stack | §8.3 | never |
| Mach | lead | §8.3 (as "the first widely used microkernel") |
| pager, unique identifier | §8.3 | never |
| 486, MHz, cycle, µs, ARM11 | §8.3 | never |
| machine-checked proof, abstract specification | §8.3 | never |
| reply right | §8.3 | never |
| MINIX | §8.3 | §8.3 (inline) |
| typed IPC | §8.4 | implied |
| channel contract | Figure 8.1 ("each with a contract") | §8.4 (bold) |
| state machine | §8.4 | never |
| Singularity, Sing# | lead | §8.4 (inline) |
| lift, lower | Figure 8.1 | §8.4 (italic) |
| −22 EINVAL, −14 EFAULT | §8.4 | Chapter 3 |
| −9 EBADF, −2 ENOENT | §8.6 | §8.6 (comments) |
| time of check to time of use | §8.4 Careful | §8.4 (inline) |
| core | §8.4 Careful | never |
| canonical ABI, WIT | §8.4 | Chapter 3 |
| `list<u8>`, `u32`, resource | §8.4 | never (resource: Chapter 3 in passing) |
| WASI 0.3, `stream<T>`, `future<T>` | §8.4 | §8.4 (inline) |
| exchange heap | §8.5 | §8.5 (italic) |
| ring buffer; head, tail; producer, consumer | lead | §8.5 (bold / italic) |
| $i \bmod N$; "a mask with 255" | §8.5 | that the mask computes mod 256: never |
| lock | §8.5 | never |
| zero-copy | §8.5 | §8.5 (bold) |
| lost wake-up | §8.5 | never |
| io_uring | §8.5 | §9.7 |
| kernel thread (inside the kernel) | §8.5 | Chapter 5 defines a different sense |
| multicore, cache line | §8.5 | never |
| multikernel, Barrelfish | §8.5 | §8.5 (by description) |
| OS-4, Postbox | lead | §8.6 |
| `Machine.SUSPEND`, `wake` | §8.6 | Chapter 5 / §8.6 |
| data segment | §8.6 | never in what I remember |
| motd | Figure 8.1 | never |
| completion-based, readiness | §8.7 | §9.7 |
| `select` | §8.7 | named only, §9.7 |
| `async func`, `stream.forward` | §8.7 | §8.7 (inline) |

### Chapter 9
| term / notation | first used | defined |
|---|---|---|
| file system | lead | §9.1 (bold) |
| file, directory | §9.1 | §9.1 (inline) |
| inode | lead | §9.1 (bold) |
| directory entry | lead | §9.1 (bold) |
| link, `nlink`, "1 link" | Figure 9.1 | "the number of names that refer to it", §9.1; the word "link" never |
| virtual file system (VFS) | §9.1 | §9.1 (bold) |
| superblock, dentry | §9.1 | superblock never; dentry inline |
| `MemFS`, `lookup`, `create`, `readdir`, `stat` | §9.1 | §9.1 listing |
| −20 ENOTDIR | §9.1 | name only |
| path resolution; path component | §9.2 | §9.2 (bold); component never |
| name space, mount table, `replace` | Figure 9.1 | §9.4 (the caption points there) |
| block (disk), seek, bandwidth, cylinder group, free-block bitmap | §9.2 | never |
| free list (of disk blocks) | §9.2 | Chapter 7, allocator sense |
| crash state, consistent | §9.3 | by example |
| I, B, D | §9.3 | §9.3 (inline) |
| fsck | §9.3 | §9.3 (inline) |
| metadata | §9.3 | never |
| journaling, write-ahead logging, journal | lead | §9.3 (bold) |
| atomic | §9.3 | implied by "all of the update or none" |
| TxB, TxE, commit block, home location | §9.3 | §9.3 (inline) |
| transaction | §9.3 | never |
| replay, roll back, roll forward | §9.3 | §9.3 and Figure 9.2 caption |
| ordered journaling, ext3 | §9.3 | ordered journaling inline; ext3 never |
| platter, barrier | §9.3 Careful | never |
| Plan 9 | lead | §9.4 |
| bind | lead | §9.4 (bold) |
| mount | lead | §9.4 (inside bind's bullet) |
| union directory | lead | §9.4 (bold) |
| `before`, `after`, creation flag | §9.4 | §9.4 (inline) |
| mount point | §9.4 code comment | never |
| resolving `..` lexically | §9.4 code comment | §9.6 |
| 9P | lead (and the §9.4 sketch's "1 9P walk") | §9.5 (bold) |
| file server | §9.5 | §9.5 (italic); Chapter 8 "server" |
| attach, walk, clunk, fid | §9.5 | §9.5 (inline) |
| `DevFS`, `cons`, `/dev/cons` | §9.5 | §9.5 (inline) |
| Wanix, task, pipe, terminal, v86, OPFS | §9.5 | pipe and terminal never; others inline |
| anonymous FTP | §9.6 | never |
| confinement | §9.6 | never |
| readiness I/O | lead | §9.7 (bold) |
| completion I/O | lead | §9.7 (bold) |
| completion queue | §9.7 | §9.7 (bold) |
| `select`, `poll`, epoll, interest list, ready list, `epoll_wait` | §9.7 | §9.7 (inline) |
| submission ring, completion ring, polling mode, `io_uring_enter` | §9.7 | §9.7 (inline) |
| −11 EAGAIN; non-blocking descriptor | §9.7 | name only; never |
| stream (a process's input), tick, stream clock | §9.7 table | §9.7 (inline); tick Chapter 5 |
| edge-triggered | §9.7 Careful | inline; the opposite form never named |
| promise | §9.7 | the reader's own background |
| idle hook | §9.8 | never |
| stable storage | §9.9 | never |

### Chapter 10
| term / notation | first used | defined |
|---|---|---|
| access matrix | lead | §10.1 (bold) |
| subject, object, domain | §10.1 | §10.1 (inline); "domain" not related to Chapter 4's |
| access control list (ACL) | lead | §10.1 (bold) |
| permission bits, owner, group | §10.1 | never |
| C-list | §10.1 | §10.1 (inline) |
| capability | lead | Chapter 3; the row form in §10.1 |
| key | lead | §10.7 |
| rights, rights mask | lead | §10.1 (bold) |
| `read`, `write`, `send`, `serve`, `dup`, `xfer` | §10.1 | §10.1 (inline) |
| Zircon, Fuchsia | lead | §10.1 (inline) |
| confused deputy | lead | §10.2 (bold) |
| ambient authority | §10.2 | Chapter 3 |
| ACL world, capability world | §10.2 | by use |
| identity; principal | §10.2; §10.9 | never |
| audit log | Figure 10.2 caption | §10.9 API |
| no designation without authority | §10.2 | §10.2 (italic) |
| key field, `handle` field | §10.2 | §10.2 Careful; §10.7 |
| `compiler:rw user:r`; `r`/`w` beside `read`/`write` | Figure 10.2 | never |
| principle of least authority (POLA) | §10.3 | §10.3 (bold) |
| authority against permission | §10.3 | §10.3 (italic) |
| attenuation, `dup(h, rights)` | lead | §10.3 (bold) |
| PatchOS, grant, broker | §10.3 | Chapter 3 |
| revocation | lead | §10.4 (bold) |
| caretaker; gate, forwarder | lead | §10.4 (bold; inline) |
| E (the language) | §10.4 | never |
| membrane | lead | §10.4 (bold) |
| EROS, version number | §10.4 | version numbers §10.4; EROS §10.6 |
| derivation (seL4), `retire` | §10.4 | §10.4 (inline) |
| object capability | lead | §10.5 (bold) |
| initial conditions, parenthood, endowment, introduction | §10.5 | §10.5 (list) |
| "only connectivity begets connectivity" | §10.5 | §10.5 |
| "no ambient authority" as a property | §10.5 | never |
| KeyKOS, GNOSIS | lead | §10.6 |
| node, CNode, derivation tree | §10.6 table | never |
| tag bit | §10.6 | §10.6 (inline) |
| compartment, MIPS, FPGA, CheriBSD | §10.6 | never |
| `externref`, reference types | §10.6 | §10.6 (inline) |
| `own`, `borrow` | §10.6 table | `own` inline; `borrow` never |
| OS-5, Keys | lead | §10.7 |
| live key; `off` | §10.7 code | live inline; `off` never |
| module `key` (guest imports) | §10.7 listing | §10.9 |
| WIT world | §10.8 | never |
| copy flag | Further reading | never |

---

## What worked (keep it)

- **Concrete bytes first.** §8.1's ten-byte message table, then Walkthrough 8.1 showing both memories, the kernel's actions and the contract's state. Every number in the walkthrough checked out against the console listing (108 steps, 36 bytes, 11 crossings).
- **The `rogue` table.** Each bad message with the kernel's own words for why it was refused. The Careful that follows ties "copy first, then check the copy" to a number I can see (bytes copied counts refused messages) and to the sketch (16 bytes after two refusals).
- **§8.5's rules under the table.** "A synchronous line costs two IPC crossings and $2(L+4)+16$ bytes copied …" let me reproduce 129, 3,584 and 2,560, and with some work 17 and 8. The "surprise" paragraph ("Zero-copy moves work from the kernel into the processes; it removes the copy, not the cost of getting the bytes into place") is the best sentence in the part.
- **The small, complete console server**, and the claim it proves: it "never checks a tag" because the contract guarantees a `write`. Also `cat4`'s trick of turning `data` into `write` by overwriting one tag.
- **Figure 8.4's sequence diagram** with step numbers in the margin. Every total (116, 26, 6, 480) is derivable. The §8.6 exercise's "each of the four counts doubles" checks out.
- **Figure 9.1's two resolutions of one inode side by side**, and **Figure 9.2's enumeration of every crash state**. Seeing all eight subsets labelled taught me more than the prose did.
- **§9.6's `cat9` table plus the paragraph that explains every column.** I reproduced every number in it (lookups, crossings, bytes copied, and what `open` returns). The guest's failures "cost the path and nothing else".
- **"A name space is a capability"**, tying Chapter 9 back to Chapter 3's handles, with the `..` trap shown as a 26-byte path that costs one lookup.
- **Readiness against completion as two formulas**, $1+T+k$ and $2+T$, with both special cases. And for a JavaScript reader, the comparison with promises ("which settle when an operation is complete").
- **The batching exercise in §9.8** ("What made completion cheap in a burst was batching, not completion itself"). It corrects the conclusion I had just drawn.
- **The confused deputy run both ways from an audit log** (Figure 10.2), with a table whose crossings and bytes I could reconstruct, and the "key 7" row showing that a number is not a key.
- **The §10.2 Careful** ("A capability is a reference the holder cannot forge or reinterpret, not an integer that happens to index a table"), and **Figure 10.3**'s "asking for all rights … returned read+dup".
- **Caretaker against membrane**, as a table and as two side-by-side graphs where one red arrow survives.
- **§10.5's four ways to obtain a reference, mapped onto OS-5**, and the compiler server listing being short "because the kernel has done all the checking".
- **Chapter 10's first sentence**, listing the authority each earlier chapter gave a process. It is the kind of recap Part II needs more of.

---

## Top issues ranked by harm to a newcomer

1. **8-1 (high).** §8.5's shared page contradicts Chapter 7 and gives no mechanism. The section's main channel rests on something I was told cannot exist.
2. **9-1 (medium).** Chapter 9 puts the file system in the kernel right after Chapter 8 said OS-4 keeps it out. The explanation waits until §9.8, and "server" changes meaning.
3. **8-4 (medium).** The ring's sleeping protocol needs concurrency (locks, lost wake-up, interleavings) that no chapter has taught, and it contradicts "OS-4 runs one instance at a time".
4. **10-1 (medium).** "Key" is used on 28 lines before §10.7 defines it, alongside five synonyms.
5. **10-3 (medium).** `dup` against `xfer`, and copy against move. The chapter never says whether passing a key copies it, and its comparison with the Component Model implies the opposite of its own code.
6. **10-2 (medium).** Figure 10.2 renumbers keys before the rule that explains renumbering. It looks like the very numbers-confusion the chapter warns against.
7. **8-2 (medium).** The headline "14 against 129" cannot be derived from the rule given (I get 16).
8. **8-3 (medium).** No reason is given to care about context switches on a machine where they cost nothing, and the part adds cost units without saying how to weigh them.
9. **9-2 (medium).** The disk model (block, seek, write reordering, metadata) is assumed, yet it is the premise of the whole crash argument.
10. **10-4 (medium).** The name space against capability comparison that §9.6 promises never comes.
11. **8-5 (medium).** The ring console's only page is shared with its client, which undercuts the isolation argument of §8.3.
