# Newcomer review: Part IV, second half (Chapters 19 and 20)

Reader: a JavaScript web programmer with no operating-systems or compilers background. Earlier chapters were refreshed by skimming only their opening paragraphs, headings, sentences with bold terms and Key points. Chapters 19 and 20 were read line by line, with figures (harness/_figs) and sketch frames (harness/_sketches) looked at where the text places them.

Findings: 0 high, 11 medium, 10 low (Chapter 19: 7 medium, 5 low; Chapter 20: 4 medium, 5 low).

Neither chapter has a place where I stopped completely. Every number I could recompute agreed with the text except two: the restart claim in §20.4 (20-3) and an unstated change of latency in §19.5 (19-11). The problems are about order (pictures and terms that arrive before their explanation), notation that changes between a log and a figure, a time model that is never stated, and programs whose results are quoted but whose code is never shown.

---

## Chapter 19

### Findings

**19-1. §19.1, Figure 19.1:** "Its kernel object is a promise (§19.2) that has become import 1 of K1's table for K2." The figure also has the columns "received: 1 time" and "sent: 1 time", and the tables "questions, for K2 / q1 fulfilled: import 1" and "answers, for K1".
- Category: order. Severity: medium.
- Student: This is the first picture, and I have only just learned what export and import tables are. Half of the figure is things I have not met yet: a promise, the questions and answers tables with a "fulfilled" state, two programs `walk` and `dirs` that only appear in §19.2, and the "1 time" counts. I guessed "1 time" meant how many messages had used the entry. §19.5 shows that it is the sent/received count used for garbage collection, four sections later. The `dirs` handle table lists "h0 … h8 dirs#0 … dirs#8" and then a separate highlighted "h1 dirs#1" row, which looked like two different h1s.
- Fix: Move Figure 19.1 to just after the first run log in §19.2. The text there already says "Figure 19.1 is the state at this moment". Otherwise, draw a §19.1 version with only handle, import and export tables. Add to the caption: "the sent/received columns are counts that §19.5 uses for garbage collection". Draw the dirs `h1` as a highlight inside the h0…h8 row, not as a second row.

**19-2. §19.2 and §19.3, the log and Figure 19.2:** "A descriptor is named from the receiver's point of view, as OCapN's draft does". The log has `resolve q1 = import 1` where Figure 19.2 has "q1 = e1". The pipelined log has `deliver answer 1 · lookup() → q2` where the figure has "q1.lookup() → q2".
- Category: figure-or-code. Severity: medium.
- Student: "Descriptor" is never defined. The only descriptor I know is Chapter 3's file descriptor. I guessed it means the part of a message that names a target or a reference. The rule says a message to K1 names "import 1", and the log obeys it. Figure 19.2 then labels the same message "q1 = e1", from the sender's side. The pipelined log says "answer 1" where the figure says "q1" for the same position. On one page there are four spellings (q1, answer 1, e1, import 1) for two positions, and the convention changes between the log and the figure. I had to work out by hand that q1 at K1 is answer 1 at K2, and that e1 at K2 is import 1 at K1.
- Fix: Define the term in one sentence: "a descriptor is the part of a message that names its target or a reference it carries: `export n`, `answer n`, `import n`, or a gift". Use one notation in both logs and figures. Otherwise add to the Figure 19.2 caption: "e1 is K2's export 1, which K1 records as import 1; q1 is question 1 at K1 and answer 1 at K2".

**19-3. §19.2, §19.3 Try it, §19.7, the time model:** §19.2 says "every message takes the same time whatever its size". The §19.3 Try it says "the bottom half pipelines, one tick per step". §19.7 says "run every process that can run until all of them wait, then advance the clock to the next message's arrival".
- Category: order. Severity: medium.
- Student: In the log, `dirs` answers four lookups at t = 5, the instant they arrive, and the waiting client sends its next lookup at t = 10, exactly when the answer lands. Nothing says that computing takes no time until §19.7, five sections later. Then the Try it says "one tick per step". A step is the book's unit for one executed instruction (Chapter 1), so I read it as "each instruction costs a tick". Then 63 steps cannot fit into 40 ticks. It actually means that each press of Step ▶ advances the clock one tick. The handoff Try it (`step=7`, "At t = 7") uses the word the same way.
- Fix: In §19.2, after "A round trip therefore costs 10 ticks", add: "Running a process takes no ticks: each kernel runs every runnable process until it waits, and then the clock jumps to the next arrival (§19.7). Only the link costs time." In the Try it, write "each press of Step ▶ advances the clock one tick".

**19-4. §19.2, the system-call table:** "`cap.recv(buf) → 0` | suspends until a message arrives for one of this process's objects; copies out its tag, method, argument and attached handle to `buf`".
- Category: figure-or-code. Severity: medium.
- Student: There are seven system calls, but the only listing (`walk`) uses two of them, `send` and `wait`. None of `dirs`, `alice`, `bob`, `carol`, `shared`, `user1` or `user2` is ever shown. I do not know:
  - the layout of `buf` (four i32s? at which offsets?);
  - how `dirs` makes nine objects with `make` and tells them apart by `tag`;
  - what `reply(v, c)` does when it is given both;
  - how Bob gets the reference Alice attached to `take` (is it the "attached handle" in `buf`?).

  So `make`, `publish`, `recv` and `reply` stay abstract. I also cannot check bob's "59 steps and 14 crossings" or user2's 16 steps.
- Fix: Show `dirs` next to `walk`, in about 25 lines: `make` ×9 in a loop, `publish` the first, then a loop of `recv`, a branch on the method, and `reply`. Give the layout of `buf` as a one-line table. That also makes §19.4's `take` concrete.

**19-5. §19.4, Careful:** "Shortening a reference can reorder messages." and "E's rule that two messages sent on one reference arrive in the order they were sent would break".
- Category: undefined-term. Severity: medium.
- Student: "Shortening" appears only once before this, in a code comment in §19.3 ("follow promises that have already become references"). Here it is a verb for the kernel switching Bob's later messages from the promise path to the new export. The ordering rule is a guarantee I am told about only at the moment it would break. I cannot draw the embargo case, "when the promise resolves to an object back on the sender's own kernel": which message takes which path? My guess: message 1 goes from K2 to K3's answer and is forwarded back to K2, while message 2 is delivered locally on K2 at once and overtakes it. The text does not confirm this.
- Fix: State E's per-reference ordering rule in §19.2, where promises are defined. Define "shortening" in prose in §19.3. Give the embargo case as a three-line timeline: m1 is sent to the answer on K3 at t = 0; the resolve at t = 5 says "it is on K2"; m2 is delivered locally at t = 5, before m1 comes back at t = 10.

**19-6. Opening, §19.1, §19.4, §19.7, names:** "The mechanism comes from the E language and its protocol CapTP, and lives on in Cap'n Proto, in Agoric's and Spritely's systems and in the OCapN effort to standardise it". §19.4 says "Cap'n Proto's level 1 works this way", but the levels are defined only in §19.7.
- Category: number-noise (names). Severity: medium.
- Student: I counted fourteen systems, protocols and organisations: E, CapTP, Cap'n Proto, Agoric, SwingSet, Spritely, Goblins, OCapN, Amoeba, Liskov and Shrira's system, wRPC, the Bytecode Alliance, WASI 0.3, and vats. Most mechanisms get three names before or beside OS-10's: `DeliverOp` / `op:deliver` / `deliver`, and `GCExportOp` / `op:gc-exports` / `Release`, and `finish` / `op:gc-answers`. I kept stopping to work out whether a name was a new idea or a new spelling. "Level 1" (§19.4) and "level 2" (§19.6) mean nothing until the list in §19.7.
- Fix: Name OS-10's operation first in each section. Collect the other systems' names in one table in §19.7, with a row per mechanism and columns for CapTP, Cap'n Proto, OCapN and OS-10. Move the Cap'n Proto levels sentence before §19.4, or drop "level 1" there.

**19-7. §19.6, detecting failure:** "a kernel at one end of a link cannot tell which happened", and then "OS-10 does exactly that when a link is severed: each kernel marks every import across it broken". The table says "the second breaks at 12".
- Category: confusing or contradictory. Severity: medium.
- Student: How does K1 know at t = 12 that the link failed? In Chapter 16 a lost message left the caller unable to tell whether the procedure ran. Here both kernels learn of the failure on the very tick it happens, and the waiting client's promise breaks at 12, although its message was not due to arrive until 15. From §19.9 (`net.sever(a, b, t)`) I guessed that the simulator tells both sides. A real kernel would need a timeout, which would change every "finished at" figure in the table. The chapter never says this.
- Fix: Add one sentence: "OS-10's `sever` tells both kernels at once; a real kernel learns of a failure from a timeout or a closed connection, later, and the 'finished at' column would grow by that timeout." Cite §16.5.

**19-8. §19.3:** "E's documentation uses the expression `(x <- a()) <- c(y <- b())`".
- Category: undefined-term. Severity: low.
- Student: The `<-` operator is never explained. I guessed it is an eventual send, but I could not check "at least two round trips" without knowing how the expression is read.
- Fix: Add: "`x <- a()` sends `a()` to `x` and returns a promise. The expression sends `a()` to `x` and `b()` to `y`, then `c` with the second result to the first result. With RPC that is two round trips if `a` and `b` overlap (three in sequence), plus `c`'s own."

**19-9. §19.4:** "every one of Bob's calls breaks and he prints `!!!`".
- Category: order. Severity: low.
- Student: Why '!'? The convention "OS-10's console prints `!` for a negative byte" first appears in §19.6.
- Fix: Move that sentence to the system-call table in §19.2.

**19-10. §19.4 and Figure 19.4:** Bob's and Alice's programs are never described: "Bob calls Carol three times, printing the letters `A`, `B` and `C`", and in the figure "e0.take(e1) → q1", "q1 = 0".
- Category: figure-or-code. Severity: low.
- Student: `take` and `next` first appear as labels in the figure. "Alice … holds two remote references", but §19.1 said a process starts with handle 0 bound to one kernel's bootstrap object. How did she get the second?
- Fix: Add one sentence: "Alice starts with handle 0 bound to K2's bootstrap object (Bob) and handle 1 bound to K3's (Carol); she sends Bob `take` with Carol attached; Bob replies 0 and then sends `next()` three times, printing each answer."

**19-11. §19.5, the race steps:** "exits at t = 16 … before the `drop` reaches it at t = 20".
- Category: number-noise. Severity: low.
- Student: Every run so far used latency 5, and with latency 5 a drop sent at 16 arrives at 21, not 20. I thought the times were wrong until the caption of Figure 19.5 said "latency 4", after the five numbered steps.
- Fix: Write "with a link of latency 4" in step 1.

**19-12. §19.2:** "`cap.wait(p) → v` | … returns its value, 0 if it became a reference".
- Category: confusing or contradictory. Severity: low.
- Student: A promise fulfilled with the number 0 and a promise that became a reference both return 0. How does a program tell them apart? `walk` gets away with it only because it knows which methods return references.
- Fix: Say so: "the program must know from the method whether to expect a value or a reference". Otherwise, give references a distinct return value.

### Checks against the chapter's own examples
- Amoeba: 48 + 24 + 8 + 48 = 128 bits. Agrees.
- "seven system calls": send, wait, make, publish, recv, reply, drop. Agrees.
- `walk`: three lookups from `dirs#0` reach `dirs#3`, so `read` gives 'a' + 3 = 100 = 'd'. The log's `resolve q4 = 100` agrees, but nowhere says that 100 is 'd'.
- I counted the listing's steps by the Chapter 1 rule:
  - prologue 4 (`i32.const`, `local.set`, `block`, `loop`);
  - 16 per pass;
  - final test 3;
  - tail 7;
  - function `end` 1.

  That gives 16n + 15 = 63 at n = 3, and the pipelined version (14 per pass) gives 14n + 15 = 57. Crossings are 2n + 4 = 10 and n + 4 = 7. All agree with the text, Figure 19.2 and the table in §19.7. The sketch frame at t = 0 shows the waiting client at 14 steps and 3 crossings (prologue plus 10 instructions up to the first `wait`), and the pipelined client at 55 steps and 6 crossings (57 and 7, less the `putc` still to come and the final `end`). Agrees.
- "differ in three lines": `local.tee` becomes `local.set`, and `call $wait` and `drop` are removed. Agrees.
- 4 round trips, 40 ticks, 8 messages. The formulas 2L(n+1), 2L and 2(n+1) agree at n = 3 and L = 5. The Try it values for depth 8 and latency 10, 180 and 20, agree. The waiting curve in Figure 19.3 is at 90 for n = 8, which agrees.
- Figure 19.4, proxy: 20 ticks per call, so ABC at 5 + 3×20 = 65. Messages K1–K2 8 plus K1–K3 6 = 14. Agrees.
- Figure 19.4, handoff: 2 + 1 + 8 = 11 messages, ABC at 35, and no K1 message after t = 10. Agrees.
- With `slow` = 20 the deposit arrives at 20 and the withdrawal waits 10 ticks, so ABC comes at 45, "ten ticks later". Agrees.
- The handoff frame at t = 7 shows the gift `K1g1 for K2` at K3, `q1.next()` and `withdraw gift` on the K2–K3 link, and `q1 = 0` on the K2–K1 link. This agrees with the Try it.
- Race at latency 4: every time in Figure 19.5 re-derives. Seven start times, 9 to 15: user2 breaks exactly when K2's answer leaves before 20 (s + 4 < 20) and reaches K1 after 16 (s + 8 > 16), which is 9 ≤ s ≤ 15. Agrees.
- The four rows of the §19.6 table re-derive. The Try it with `sever` = 3 loses 1 message for the waiting client and 4 for the pipelined one. Agrees.
- §19.7 table: proxy with K1 failing at 20 has 5 messages (take, its reply, `next` K2→K1, `next` K1→K3, 'A' K3→K1, lost). The race has 8 messages and finishes at 29. Both agree. I could not check bob's 59 steps and 14 crossings or user2's 16 steps, because there are no listings. user2's 6 crossings fit start, send, wait, send, wait and putc.
- "six kinds of message": deliver, resolve, drop, finish, deposit, withdraw. Agrees.

### Term inventory (Chapter 19)

| term or notation | first used | defined |
|---|---|---|
| handle | opening | Ch 3; recapped §19.1 |
| capability, object capability | §19.1 | Ch 3, Ch 10 |
| round trip, latency, link | opening, §19.2 | round trip Ch 16; "link" never defined (used as Chapter 16's) |
| E, CapTP | opening | §19.1 ("the Capability Transport Protocol of the E language"); E never glossed |
| Cap'n Proto, Agoric, Spritely, OCapN | opening | glossed only by use |
| promise | opening | §19.2 (bold) |
| proxy | opening | Ch 18 (italic), used again §19.4 |
| remote reference | opening | §19.1 (bold) |
| kernel object | §19.1 | never (the remote-reference definition rests on it) |
| ambient authority | §19.1 | Ch 3 |
| port (Amoeba) | §19.1 | never |
| export table, import table | §19.1 | §19.1 (bold) |
| position | §19.1 | glossed in place |
| dereference | §19.1 | never |
| authenticated / encrypted channel | §19.1 | never |
| vat | §19.1 | §19.1 (italic) |
| questions, answers tables | §19.1 table | §19.1 table, §19.2 |
| capability list | §19.1 | Ch 10 (a row of the access matrix) |
| bootstrap object | §19.1 | §19.1 (italic) |
| eventual send | §19.2 | §19.2 (italic) |
| pending, fulfilled, broken, rejected | §19.2 | §19.2 (italic) |
| resolve, settle | §19.2 | never (JavaScript vocabulary) |
| `DeliverOp`, `op:deliver`, `deliver` | §19.2 | glossed |
| `Machine.SUSPEND` | §19.2 | Ch 5 |
| EPIPE −32, EINVAL −22, EACCES −13, EBADF −9 | §19.2 to Fig. 19.5 | glossed in place |
| tick | §19.2 | never formally (zero-time processes stated only in §19.7) |
| descriptor | §19.2 | never |
| `export n` / `import n` / `answer n` log notation | §19.2, §19.3 | §19.2 (receiver's view) |
| `e0`, `q1` figure notation | Fig. 19.2 | caption glosses `e0.lookup()` and `q1.lookup()`, not "q1 = e1" |
| promise pipelining | §19.3 | §19.3 (bold) |
| shorten | §19.3 code comment | never in prose |
| inbox | §19.3 | never (guessable) |
| `<-` | §19.3 | never |
| third-party handoff | §19.4 | §19.4 (bold) |
| gifter, receiver, exporter; deposit, withdraw | §19.4 | §19.4 (italic) |
| residual dependency | §19.4 | Ch 16 |
| Cap'n Proto levels 1 to 4 | §19.4 | §19.7 |
| signed (descriptor) | §19.4 | never |
| message order per reference | §19.4 Careful | never stated before it breaks |
| embargo, `Disembargo` | §19.4 | §19.4 (italic, one sentence) |
| distributed garbage collection | §19.5 | §19.5 (bold) |
| acyclic garbage, cycles across vats | §19.5 | never (no example) |
| wire delta, `GCExportOp`, `op:gc-exports`, `Release` | §19.5 | glossed |
| drop, finish | §19.5 | glossed |
| partition | §19.6 | never |
| sever | §19.6 | by example; API §19.9 |
| broken promise contagion | §19.6 | §19.6 (italic) |
| sturdy reference, persistent capabilities | §19.6 | italic phrase; really explained in Ch 20 §20.5 |
| `Net`, run loop | §19.7 | §19.7 |
| turn, transaction (Goblins) | §19.7 | never |
| transcript (SwingSet) | §19.7 | never here (Ch 20 §20.3 explains) |
| resources, own / borrow | §19.8 | resources Ch 3; own and borrow never |
| wRPC, Bytecode Alliance, WASI 0.3 futures | §19.8 | wRPC glossed; the others never |
| quiescence ("run to quiescence") | §19.9 | Ch 14, in a different sense |

### What worked (keep)
- The two failed designs at the start of §19.1 (send the integer, send the address). They made me want the third design before it arrived.
- The four-tables table with "position chosen by" and "its partner on the other side". It is the one thing I kept going back to.
- One tiny client, one log, then a three-line diff that turns waiting into pipelining. Every count around it (steps, crossings, ticks, messages) checks out by hand, and the formulas match the counts.
- The comparison with JavaScript promises, the NaN analogy for contagion, and the bank-withdrawal sentence in §19.6. Each one connects to something I already know.
- The garbage-collection race told as five timed steps, followed by the sweep over start times ("seven start times from 9 to 15"), which I could re-derive.
- Figure 19.4's message counts per link, together with the K1-fails-at-20 experiment: it shows that the handoff is about failure, not only speed.
- The Careful callout on pipelining ("helps only when the client forwards a result without looking at it").

---

## Chapter 20

### Findings

**20-1. §20.1, the snapshot of `count`:** `frames: [ { func: 1, pc: 5, locals: [ 35 ], labels: [ { pc: 0 }, { pc: 3 } ] } ]`.
- Category: figure-or-code. Severity: medium.
- Student: The text explains the fields in words, but the code of `count` is never shown, so I cannot check "stopped before the instruction at pc 5 of function 1, `i32.const 1`" or "whose label opened at pc 3". I also cannot tell what the label at pc 0 is (an outer loop? a block?). `labels` is a field I have not seen explained. I guessed it is the stack of open regions with the pc where each opened. Two things I could check: 550 steps is 11 slices of 50 (ticks 0 to 10), and 2 crossings is `_start` plus one `putc` for 'a', which agrees with "byte 0 is 1".
- Fix: Show `count` (about 15 lines) with pc numbers in the margin, and gloss `labels`: "the regions open at this point, innermost last, each with the pc where it opened". Chapter 19 printed its client; Chapter 20 prints none of the office run's three programs.

**20-2. §20.3, two clocks:** "the machine fails at wall time 28, stays down for 5 ticks, and restarts", then "as they were at the end of tick 20". The table in §20.3 says "resumes at the logical time of its checkpoint".
- Category: undefined-term. Severity: medium.
- Student: Up to here there was one clock, the tick. Now there are two: wall time, which keeps running while the machine is down, and the run's own tick, which goes back to 21 on restart. Neither is defined, and "logical time" appears only inside a table cell. Working from Figure 20.2, I found that the restart at wall 33 runs tick 21, so `d` (first printed at tick 23) appears again at wall 35 and `C` (tick 26) at 38. That is consistent, but I had to reverse-engineer it. The sketch shows "logical tick" and "wall" side by side with no explanation.
- Fix: Define both before the crash: "Wall time counts the outside world's ticks, downtime included. The logical tick is the world's own clock, saved in the kernel record and restored with it. A restart from tick 20 at wall time 33 runs logical tick 21 at wall time 33."

**20-3. §20.4, restarting from the independent checkpoint:** "from the independent checkpoint the system runs on with 53 units".
- Category: confusing or contradictory. Severity: medium.
- Student: I traced it, and the numbers agree with Figure 20.4. A's recorded state at tick 12 is 39, blocked in `recv` waiting for B's round-2 payment (13). B's recorded state at tick 3 is 14, blocked in `recv` waiting for A's round-0 payment (24). The figure says "payments in transit: none recorded". After a restart, neither channel holds a message and each process waits for a payment the other will never send. I could not make the system "run on" at all. Restarting from the marker checkpoint does run: A receives 13 and 14, and B receives A's next payment.
- Fix: If OS-11 deadlocks here, say so: "restarted from the independent checkpoint, both accounts wait for ever for payments that were lost; the 53 units are frozen". If it runs because something else is restored, say what that is.

**20-4. §20.4 against §20.2/§20.7, how a two-node checkpoint is stored:** §20.7 says "it finds the last epoch that every node has committed". §20.9 has `world.at(t, node, mode) // one at tick t: 'independent' | 'markers'`.
- Category: difficulty-jump. Severity: medium.
- Student: §20.2 and §20.3 taught me that a checkpoint is one node's records followed by a commit record. §20.4 gives Chandy and Lamport's rules but never says how OS-11 writes the result.
  - When does A's epoch commit? At tick 12, when A records its state, or at tick 22, when B's marker comes back and the channel state (13 and 14) is known?
  - Where are the recorded in-transit payments written: in A's kernel record?
  - What makes an epoch "the same" epoch on two nodes that recorded at 12 and 17?

  Also, §20.3's table lists "a message to another machine" as output that must be held until commit, while §20.4 records such messages instead. I cannot reconcile the two.
- Fix: Add a paragraph after the marker rules: "In OS-11 a node writes its proc and block records when it records its state, appends each channel's recorded messages when that channel's marker arrives, and then commits the epoch. A restart uses the last epoch that every node has committed. Messages between the two nodes need no output commit, because both ends are inside the checkpoint; only the screen does."

**20-5. §20.2:** "takes the last epoch that has a commit record". `epoch: e` appears earlier, in the `record` code.
- Category: undefined-term. Severity: low.
- Student: "Epoch" is never defined. The rows of Figure 20.1, "epoch 0" and "epoch 1", let me guess "checkpoint number", and §20.8 finally confirms it ("the checkpoint of tick 50", "epoch 5").
- Fix: Add: "Checkpoints are numbered from 0, the boot image. A checkpoint's number, its epoch, tags every record it writes."

**20-6. §20.2:** "WebAssembly gives a kernel no dirty bits" and "A real runtime would need the engine's help, a write barrier, or the software MMU". The EROS paragraph says "every dirty object".
- Category: assumes-background. Severity: low.
- Student: Chapter 7's page-table flags were present, read, write and execute, with no dirty bit. "Write barrier" is a garbage-collector word I do not know.
- Fix: Gloss both: "a dirty bit is a flag the processor sets in a page-table entry when the page is written"; "a write barrier is code run at every store that notes what changed".

**20-7. Figure 20.1:** "read from a run of the three processes of §20.3". The figure shows "steps so far 600" for `count`, while §20.1 gave `steps: 550` at the tick-10 checkpoint.
- Category: order. Severity: low.
- Student: In §20.2 I do not yet know `producer` or `consumer`. The top half says `count` has run 600 steps, but the snapshot taken at the tick-10 checkpoint, which the bottom half shows as epoch 1, said 550. I guessed the top half was read one tick later.
- Fix: Say in the caption at which tick the top half was read, or move the figure to §20.3.

**20-8. §20.3:** "close to $s(I-1)/2$ steps".
- Category: difficulty-jump. Severity: low.
- Student: I expected $sI/2$. I worked it out: a crash on a checkpoint tick loses nothing, one tick later it loses 1 tick, and so on up to $I - 1$, so the average is $(I-1)/2$ ticks. One sentence would have saved the detour. The formula gives 433 at I = 10 against a measured 438, so "close to" is right.
- Fix: Add that one-sentence derivation.

**20-9. §20.8:** "The old world went on running … That is a migration, or a fork if the old world keeps running."
- Category: confusing or contradictory. Severity: low.
- Student: By its own definition, the fifth row, where the old world went on running, is a fork, not a migration.
- Fix: Write: "That is a fork; with the old world stopped, it would be a migration."

### Checks against the chapter's own examples
- The office screen has 46 characters: a to z (26) and A to T (20). The sum of A to T is 1,490. Agrees.
- Block arithmetic:
  - 64 blocks × 1,024 = 65,536, and 131,072 bytes per full checkpoint. Agrees.
  - 2,359,296 = 18 × 131,072, which is 18 checkpoints (boot plus ticks 10 to 170). Agrees.
  - 33,792 = 33 × 1,024. Agrees.
  - At I = 2 the incremental point in Figure 20.3 is about 46 KB, which is 46 blocks: 26 letters plus 20 receipts. This agrees with "at most the number of changes".
- s = 16,831 / 175 = 96.18. Agrees.
- s(I−1)/2 gives 433 at I = 10 (measured 438) and 1,876 at I = 40 (measured 1,868). "Close to" is fair.
- Figure 20.2: `d` at tick 23 and `C` at tick 26 agree with the text. The repeats at wall 35 and 38, and a run that ends 12 ticks later (7 ticks redone plus 5 down), agree.
- The snapshot of `count` (550 steps, 2 crossings, byte 0 = 1) agrees with Figure 20.2. Figure 20.1's "600" does not (20-7).
- The bank program: `"\50"` is 80. Payments by round are 24/6, 18/11, 16/13, 15/14, 15/14 and 15/15, which agree with Figure 20.4.
  - Independent checkpoint: A at 12 = 39 and B at 3 = 14, so 53. The lost payments are 24 + 18 + 16 = 58 and 11 is counted twice: 100 − 58 + 11 = 53. Agrees.
  - 676 = 26² pairs, with recorded totals from 49 to 91 and never 100 (I re-derived these). Both agree.
  - Tick 7 gives 71 with 29 in flight. Agrees.
  - Markers: 39 + 34 + 13 + 14 = 100. Agrees.
- "Runs on with 53 units": by my trace, a deadlock (20-3).
- rot13: "Hello, Amber" becomes "Uryyb, Nzore", 12 bytes. Agrees.
  - 224 + 272 = 496 bytes. Agrees.
  - The data ranges [0, 1) and [257, 512) hold 256 payload bytes.
  - 6,740 − 6,618 = 122, about 120 steps plus the flag check. Plausible.
- Epoch 5 is tick 50. Figure 20.2 shows that `aAbcBdCefDgEh` (13 characters) was printed by tick 50 and `F` comes at 52, so the tail `FijGk…` agrees.
- The restart frame for interval 2 and crash 58 shows a footer of 100 steps, one tick of the two busy processes. This agrees with "the few steps redone". The frame for interval 10 and crash 28 shows 717. Agrees.

### Term inventory (Chapter 20)

| term or notation | first used | defined |
|---|---|---|
| orthogonal persistence | opening | §20.1 (bold); "orthogonal" never glossed |
| checkpoint | opening | Ch 15 (a snapshot plus a log position); here used without a log |
| single-level store | opening | §20.2 (bold) |
| commit | opening | Ch 9 journaling (by use); OS-11 commit record §20.2 |
| pre-initialization | opening | §20.6 (bold) |
| snapshot, `m.snapshot()`, `Machine.restore` | §20.1 | Ch 14, 15, 17, 18 |
| persistence independence, data type orthogonality, persistence identification | §20.1 | §20.1 (italic) |
| reachability, persistent root | §20.1 | roots Ch 7; "persistent root" never |
| `frames`, `pc`, `locals`, `labels`, `stack`, `globals` | §20.1 | pc and locals Ch 1; `labels` never |
| domain (KeyKOS) | §20.2 | glossed |
| checkpoint area, home locations, migrator | §20.2 | migrator glossed; home locations never |
| dirty object, dirty bit | §20.2 | never |
| copy-on-write | §20.2 | Ch 7 |
| transaction | §20.2 | never |
| append-only log | §20.2 | by use |
| epoch | §20.2 (code) | never |
| block | §20.2 | §20.2 (1,024 bytes) |
| write barrier | §20.2 | never |
| software MMU | §20.2 | Ch 7 |
| code by content hash | Fig. 20.1 | Ch 18 |
| loci, containers, stabilise (Grasshopper) | §20.2 | partly glossed |
| office run | §20.3 | §20.3 |
| slice | §20.3 | Ch 6 |
| wall time, logical time | §20.3 | never |
| output commit | §20.3 | §20.3 (italic) |
| record and replay | §20.3 | Ch 15 |
| transcript | §20.3 | glossed |
| torn epoch, tearing the log | §20.3 | by use |
| buffer-cache flush | §20.3 | never |
| consistent checkpoint | §20.4 | §20.4 (bold) |
| FIFO | §20.4 | never (familiar to this reader) |
| marker, marker-sending and marker-receiving rules | §20.4 | §20.4 (italic) |
| `"\50"` data-string escape | §20.4 | glossed as 80, not as hexadecimal |
| persistent reference | §20.5 | §20.5 (bold) |
| persistent identifier, swizzling, foreign object table | §20.5 | §20.5 (italic) |
| byte-addressable non-volatile memory | §20.5 | never |
| sturdy reference | §20.5 table | Ch 19 §19.6 |
| resource rebinding | §20.5 | Ch 18 |
| portrait (Goblins) | §20.5 | glossed |
| Wizer, `wizer.initialize`, data segments | §20.6 | Wizer glossed; data segments never in my skim |
| fork, home node | §20.8 | Ch 7, Ch 16 |
| MVVM, GRANNY, Granules | §20.8 | glossed as names |
| quantum | §20.9 | Ch 6 |

### What worked (keep)
- The first paragraph of §20.1 ("persists by translation", the 30 per cent estimate). It told me why I should care before any definition.
- Printing a real snapshot as data, so that "a process is a value" is something I can read.
- The office run's screen with `dC` doubled. It is the clearest demonstration in either chapter: I saw the problem before the rule ("an effect on the world outside the store cannot be rolled back").
- The table of what lies outside the store: output, clock, connections, and what systems do about each.
- The bank accounts. The rules of the algorithm are abstract, but the example has exact numbers that I could recompute (53, 676 pairs, 49 to 91, 71 at tick 7, 39 + 34 + 13 + 14).
- "WebAssembly gets the first half of this for free": linear-memory offsets as persistent references.
- `rot13` pre-initialization, with its sizes and step counts, and the refusal message "the initializer called os.putc".
- "A checkpoint is a snapshot moved through time; a migration is a snapshot moved through space." This one sentence ties Chapters 16 to 20 together.

---

## Progression (Part IV second half, and what it assumes from earlier parts)

**Assumed but never established in my notes from earlier chapters:**
- Chapter 19:
  - "kernel object" (the remote-reference definition rests on it);
  - JavaScript-style "settle" and "resolve" (fine for this reader, but not established);
  - network partitions and failure detection by timeout;
  - authenticated, encrypted and signed messages;
  - why counting cannot collect cycles.
- Chapter 20:
  - dirty bits (Chapter 7 listed no such flag);
  - write barriers, transactions, buffer caches, non-volatile memory;
  - the hexadecimal escapes of WAT data strings.

**Re-explained without pointing back, or contradicting an earlier chapter:**
- §19.6 re-derives Chapter 16's result that a caller cannot tell whether a lost call ran ("Broken promises tell a program that it does not know what happened") without citing §16.5 or its at-most-once calls.
- §19.4's third-party handoff is the capability version of Chapter 17's moved channel ends (moving instead of copying, no home node), and its proxy is Chapter 18's proxy. Neither chapter is cited, although the comparison would help.
- §20.2's commit record (EROS's final record, OS-11's `commit`) and §20.3's torn-epoch Careful are Chapter 9's journal commit ("a commit written after its contents makes every crash state recoverable"). Chapter 9 is not cited.
- Chapter 10 held authority as "keys" (OS-5 Keys). The first sentence of Chapter 19 says "Chapter 10 made authority a matter of holding a handle". This is a small rename that a reader might take for a different mechanism.
- "Checkpoint" shifts meaning. Chapter 15 defined it as a snapshot plus a position in the replay log; Chapter 20 uses it for a durable system-wide snapshot with no log. Chapter 18's "checkpoint/restore" is a third use.
- "Quiescence" (Chapter 14: no call executing inside a component) is reused in §19.9 for "nothing left to run".
- "Migration" means copying pages to their home locations in KeyKOS and EROS (§20.2, §20.3), but process migration elsewhere in Part IV.
- "Step" means one executed instruction everywhere since Chapter 1, but one tick of a sketch's timeline in Chapter 19's Try it callouts (19-3).

**Jumps in difficulty:**
- Chapter 18 into Chapter 19, and Chapter 19 into Chapter 20, are both gentle. Each opens with a recap (handles, and power loss) and points back by chapter number.
- Inside Chapter 19 there are two jumps: the condensed `deliver` code in §19.3, and the encode/decode/hand fragments in §19.4. The second uses names such as `q` and `d.at` that are never introduced.
- Inside Chapter 20 the jump is §20.4. It goes from one node (consistent by construction) to Chandy and Lamport's rules, and then never connects those rules back to OS-11's store and commit (20-4).

**Ideas that belong elsewhere:**
- The OS-10 run loop (zero-time processes, clock jumps to the next arrival) belongs in §19.2, not §19.7.
- The Cap'n Proto levels list (§19.7) belongs before §19.4, which uses it.
- The comparison of names across systems belongs in one table in §19.7, not in every section (19-6).
- Figure 19.1 belongs in §19.2, at the moment the text says it shows.
- Amoeba's sparse capabilities (§19.1) would sit naturally in Chapter 10's survey of capability systems; here they are a good foil, so keep a one-line version.
- Chapter 19's Careful on embargoes could move to Further reading if it is not expanded (19-5).
- Pre-initialization (§20.6) is used by Chapter 21 for cold starts. Placing it here is right, because it is the same snapshot, and the forward pointer is already there.

**Continuity that works:** §19.6 ends with "Chapter 20 takes up what it means for a reference to outlive a connection". §20.3's table and §20.5 then pick up sturdy references and the broken links of §19.6 explicitly. §20.8 ties back to Chapter 16 (home node) and Chapter 18 (validation and rebinding) by name. These hand-offs are among the best in Part IV.

---

## Top issues, ranked by harm to a newcomer

1. **19-3, the unstated time model and "one tick per step".** It makes me misread every timeline in Chapter 19 and puts the book's own unit, the step, to two uses.
2. **19-2, the log and figure notation.** q1, answer 1, e1 and import 1 name two positions. "Descriptor" is undefined, and the convention changes between the log and Figure 19.2.
3. **19-1, Figure 19.1 placed before promises and before the questions and answers tables.** The first picture of the chapter is half unreadable where it stands.
4. **20-4, the marker snapshot never connected to OS-11's epochs and commit records.** It also leaves the conflict with "a message to another machine is output" unresolved.
5. **20-2, wall time against the logical tick, never defined.** I had to reverse-engineer the whole crash timeline from Figure 20.2.
6. **20-3, "the system runs on with 53 units".** By my trace the restarted accounts deadlock. Either the claim or my model of OS-11 is wrong, and the text gives me no way to tell which.
7. **19-4 and 20-1, programs quoted but never shown.** These are `dirs` (and bob, alice, carol, user2) and `count`. Four of the seven system calls stay abstract, the snapshot of §20.1 cannot be checked, and several step counts cannot be verified.
8. **19-7, failure detected at the exact tick of the failure.** This contradicts the chapter's own "cannot tell which happened" and Chapter 16's lost messages.
9. **19-5, the Careful on shortening and embargoes.** It uses an undefined verb and an ordering rule stated only when it breaks.
10. **19-6, names.** Fourteen systems and organisations, and three spellings per operation, bury OS-10's one name for each mechanism.
