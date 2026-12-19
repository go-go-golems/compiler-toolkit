# Chapter 19: review notes (Part IV, second half, newcomer review)

Every finding of review/partIVb-newcomer.md that concerns Chapter 19, with the decision and the change. Chapters 7, 10
and 18, which the chapter points to, now exist; the pointers were checked against what they define (last rows).

| id | severity | decision | change |
|---|---|---|---|
| 19-1 Figure 19.1 before promises and the questions/answers tables | medium | fix | Figure 19.1 moves to §19.2, right after the first run log, where the text says it shows that moment. Its caption says the sent/received columns are the counts that §19.5 uses for garbage collection. The `dirs` handle table is drawn as three rows (`h0`, `h1` highlighted, `h2 … h8`), so there is only one `h1`. |
| 19-2 descriptor undefined; four spellings for two positions | medium | fix | §19.2 defines a *descriptor* in one sentence and gives one notation, used in the logs, the figures and the sketches alike: `eN` is position N of the export table of the kernel that serves the object (the importer holds the same N), and `qN` is question N of the kernel that sent the message (answer N at its receiver). `lib/os10.js` `show()` now writes `e0.lookup() → q1`, `q1 = e1`, `q1.lookup() → q2`, the same text the figures print; OCapN's receiver-side naming is mentioned once as a wire-format detail. |
| 19-3 time model unstated; "one tick per step" | medium | fix | §19.2, after "a round trip costs 10 ticks": running a process takes no ticks; each kernel runs every runnable process until it waits, then the clock jumps to the next arrival; only the link costs time. Both Try its say that each step of the sketch's timeline advances the clock one tick, and that a tick is not the book's step (one instruction). |
| 19-4 `dirs`, `recv` and `reply` never shown | medium | fix | §19.2 prints `dirs` in full after `walk`, with a one-line table of the four i32 fields `recv` writes at `buf` (tag, method, argument, attached handle or −1) and a sentence on `reply(v, c)` (a capability when `c ≥ 0`, otherwise the value). §19.4 describes Alice, Bob and Carol in two sentences and points to `lib/programs-19.js`; the check asserts the printed listing equals the program. |
| 19-5 "shortening" and E-order used before they are stated | medium | fix | §19.2 states E's rule (messages sent on one reference arrive in the order sent) where promises are defined; §19.3 defines *shortening* in prose (a promise that has become a reference is replaced by that reference when the kernel delivers to it). The Careful now gives the three-line timeline of a real OS-10 run with three kernels, in which a message sent to a promise later than another arrives first, because OS-10 has no embargoes; the check reproduces it. |
| 19-6 too many names; Cap'n Proto levels used before defined | medium | fix | Each section names OS-10's operation first and drops the parallel names; §19.7 gets one table with a row per mechanism and columns for CapTP, Cap'n Proto, OCapN and OS-10, and the Cap'n Proto levels. §19.4 no longer says "level 1" and §19.6 no longer says "level 2" (they point to the table). |
| 19-7 failure known at the tick it happens | medium | fix | §19.6 says that OS-10's `sever` tells both kernels at once, that a real kernel learns of a failure later, from a timeout or a closed connection (§16.5), and that the "finished at" column would grow by that timeout. |
| 19-8 `<-` never explained | low | fix | One sentence glosses `x <- a()` as an eventual send that returns a promise and reads the expression. |
| 19-9 `!` convention after its first use | low | fix | Moved to the system-call table in §19.2. |
| 19-10 Alice's second reference; `take` and `next` | low | fix | Folded into 19-4's sentences in §19.4. |
| 19-11 latency 4 stated after the steps | low | fix | Step 1 of the race says "on a link of latency 4". |
| 19-12 `wait` returns 0 for a reference and for the number 0 | low | fix | The table row says that the program must know from the method whether to expect a value or a reference, as `walk` does. |
| (inventory) kernel object, port, partition, signed, own/borrow, turn, transcript, acyclic | not numbered | fix | Each glossed in a clause where it first appears; distributed acyclic collection gets a one-line example of a cycle across two kernels. |
| (inventory) "link", dereference, authenticated channel, inbox, resolve/settle | not numbered | decline | Each is used in its ordinary sense and the sentences around it make it concrete; Chapter 16 introduced the link. |
| (progression) §19.6 re-derives §16.5 without citing it | not numbered | fix | §19.6 cites §16.5's maybe/at-least-once/at-most-once calls. |
| (progression) handoff is Chapter 17's moved channel end; the proxy is Chapter 18's | not numbered | fix | §19.4 says so in one sentence each, and how a capability differs (it is copied, not moved). |
| (progression) "Chapter 10 made authority a matter of holding a handle" | not numbered | fix | Now "holding a key, an entry in a process's handle table", Chapter 10's own word. |
| (progression) "quiescence" in §19.9 | not numbered | fix | "run until nothing is left to do". |
| (progression) the embargo Careful could move to Further reading | not numbered | decline | Expanded instead (19-5): the run that shows the reordering is the most concrete evidence of why the rule matters. |
| (pointers) Chapter 7 | — | checked | "a garbage collector … (Chapter 7)": Chapter 7 defines garbage collection. Correct. |
| (pointers) Chapter 10 | — | checked, one change | Chapter 10 defines object capability (correct) and calls handle-table entries keys (the opening now uses that word). |
| (pointers) Chapter 18 | — | added | §19.4's proxy points to §18.5, where Chapter 18 introduces proxies in resource rebinding. |
