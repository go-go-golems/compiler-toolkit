# Chapter 20: review notes (Part IV, second half, newcomer review)

Every finding of review/partIVb-newcomer.md that concerns Chapter 20, with the decision and the change. Chapters 7, 10
and 18, which the chapter points to, now exist; the pointers were checked against what they define (last rows).

| id | severity | decision | change |
|---|---|---|---|
| 20-1 `count` never shown; `labels` unexplained | medium | fix | §20.1 prints `count` with the pc of every instruction in the margin (the check strips the numbers and compares with `lib/programs-20.js`), and glosses `labels` as the regions open at that point, outermost first, each with the pc where it opened. The other two programs of the office run are described in a sentence each, with a pointer to the file. |
| 20-2 wall time and the logical tick never defined | medium | fix | §20.3 defines both before the crash: wall time counts the outside world's ticks, downtime included; the logical tick is the world's own clock, saved in the kernel record and restored with it; a restart from the checkpoint of tick 20 at wall time 33 runs logical tick 21 at wall time 33. The sketch's header uses the same two words. |
| 20-3 "runs on with 53 units" | medium | fix | The reviewer is right: restarted from the independent checkpoint, both accounts wait for ever in `recv`, for payments that no saved state will send, and the 53 units are frozen. The text says so, and the check asserts that no payment is sent after that restart and that the consistent restart goes on paying. |
| 20-4 the marker snapshot never connected to epochs and commits; messages to another machine as output | medium | fix | A paragraph after the marker rules says how OS-11 stores the result: a node writes its process, block and kernel records when it records its state, under the initiator's epoch number, which travels with the marker; when every node has recorded and every marker has arrived, each node writes the channel states it recorded and then its commit record; a restart uses the last epoch every node committed. It says that OS-11's world sees the moment of completion directly, where real nodes would need one more exchange (a two-phase commit, as Grasshopper describes). §20.3's table now says "a message to a machine outside the checkpoint", and §20.4 explains that messages between nodes inside it are recorded, not committed. |
| 20-5 epoch undefined | low | fix | §20.2 defines it: checkpoints are numbered from 0, the boot image, and the number, the epoch, tags every record a checkpoint writes. |
| 20-6 dirty bit, write barrier | low | fix | Glossed in a clause each; the sentence notes that Chapter 7's page-table entries had no such flag, and that many processors set one. |
| 20-7 Figure 20.1's 600 steps against 550 | low | fix | The figure is now read at the end of tick 10, the moment of epoch 1, so it shows 550; the caption says so and names the three processes of §20.3. |
| 20-8 why (I − 1)/2 | low | fix | One sentence derives it. |
| 20-9 fork or migration | low | fix | "That is a fork; with the old world stopped, it would be a migration." |
| (progression) the commit record is Chapter 9's journal commit | not numbered | fix | §20.2 points to §9.3's rule that a commit is written after everything it commits. |
| (progression) "checkpoint" shifts meaning from Chapter 15 | not numbered | fix | §20.1 says that Chapter 15's checkpoint was a snapshot plus a position in a replay log, and that here it is a durable snapshot of the whole system with no log; Chapter 18's checkpoint/restore is the same snapshot taken to move. |
| (progression) "migration" in EROS's sense | not numbered | fix | The migrator's sentence says it copies objects to their home locations on disk, and that this is not process migration. |
| (inventory) orthogonal, persistent root, home locations, transaction, buffer-cache flush, non-volatile memory, `"\50"`, data segments | not numbered | fix | Each glossed in a clause where it first appears ("\50" as hexadecimal 50, which is 80). |
| (inventory) FIFO, loci/containers, slice, quantum | not numbered | decline | FIFO is familiar to the reader; Grasshopper's two words are glossed already; slice and quantum are Chapter 6's. |
| (pointers) Chapter 7 | — | checked, one change | Copy-on-write, page tables and the software MMU are Chapter 7's terms. Chapter 7 does not define a dirty bit, so the chapter now glosses it (20-6) instead of implying Chapter 7 did. |
| (pointers) Chapter 18 | — | checked | Resource rebinding is defined in §18.5, validation of a received state in §18.6, checkpoint/restore in §18.8; the three references name them correctly. |
| (pointers) Chapter 10 | — | none | Chapter 20 does not point to Chapter 10. |
