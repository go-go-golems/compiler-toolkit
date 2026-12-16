# Chapter 21: review notes (Part V newcomer review)

Every finding of review/partV-newcomer.md that concerns Chapter 21, with the decision and the change. Chapters 7, 13
and 18, which the reviewer did not have, now exist; where a finding was about an unwritten chapter, the change points
to what that chapter now defines and still glosses it in a clause.

| id | severity | decision | change |
|---|---|---|---|
| 21-1 edge undefined | medium | fix | §21.1 defines an *edge platform* in bold (glossary entry added): a serverless platform whose machines sit in many places near its users, with few machines per place and short request budgets, which is why the start dominates. |
| 21-2 container undefined | medium | fix | *container* defined at its first use in §21.1: an ordinary process that the host kernel shows its own file tree, process list and network (Linux namespaces, broader than Chapter 9's), so starting one prepares a file system and starts a process. |
| 21-3 bytes copied counts the loader's copy | medium | fix | A paragraph before the §21.2 table says that Chapter 3 left the loader's copy of data segments out because a program is loaded once, and that OS-12 counts it (and the resets of §21.4) because it instantiates for every request. Chapter 23's atlas now applies Chapter 3's rule to every system and lists OS-12's instantiation copy apart (23-1). |
| 21-4 "snapshot" never defined | medium | fix | §21.3 defines what a snapshot means in this chapter (memory and globals when no call is in progress, so no stack, and it can be written as a module) and contrasts `m.snapshot()` and §21.8's mid-run snapshots, which need frames. §21.8's "A Wasm snapshot is memory and globals" is corrected to say which kind. |
| 21-5 WebAssembly page merged with the hardware page | medium | fix | §21.4 now says the hardware tracks writes in its own 4,096-byte pages (Chapter 7), so a three-byte change costs 4,096 bytes; §21.3 glosses copy-on-write in a clause and points to Chapter 7, which now defines it. |
| 21-6 hypervisor, VMM, "the monitor" | medium | fix | §21.7 defines a *hypervisor* before the unikernel definition, with a pointer to §1.3's system virtual machines and a note that it is not Chapter 1's monitor; "virtual machine monitor" and the table's "plus the monitor" are replaced by "hypervisor". |
| 21-7 dataplane paragraph | medium | fix | Cut to one sentence with pointers to Arrakis and Demikernel and to Chapters 9 and 11; IX and the four numbers are gone (the ix14 card is removed). Demikernel leaves Further reading; Spice replaces it. |
| 21-8 16 crossings for `hello` | low | fix | "prints eight hex digits and a newline: 1 + (n + 1) + 9 crossings, 16 for `hello`". |
| 21-9 Try its use reset and keep-alive early | low | fix | The reset Try it moved after the `release` listing; the §21.3 and §21.5 Try its say to leave `reset` and `keepAlive` for §21.4 and §21.6. |
| 21-10 tokens and burst | low | fix | "This is a *token bucket*: `tokens` is the budget and `burst` its ceiling." |
| 21-11 two red bars, not three | low | fix | Figure 21.5 and the dashboard sketch draw stopped jobs that overlap in time on separate sub-rows; the caption says the second and third overlap. |
| (counts) §21.5's table does not say its configuration | not numbered | fix | The table's lead says it is configuration D of §21.6. |
| (progression) Wizer re-explained | not numbered | fix | §21.3 cut to one clause and a pointer to §20.6; the README's numbers and the import rule are left to Chapter 20. |
| (progression) the promise in §21.8 | not numbered | fix | §21.8's last sentence now says Chapter 23 returns to the first three questions, and leaves admission across machines as stated here. |
| (progression) "barrier" clashes with Chapter 9 | not numbered | fix | §21.8 glosses a barrier as a point where every thread of the program waits for the others. |
| (progression) "token" reused by Demikernel | not numbered | fixed by 21-7 | The Demikernel sentence no longer mentions tokens. |
| (progression) "namespaces" against Chapter 9 | not numbered | fixed by 21-2 | The container definition says Linux namespaces cover more than Chapter 9's paths. |
| (progression) "virtual machine" in two senses | not numbered | fixed by 21-6 | §21.7 says that it means the system virtual machines of §1.3. |
| (inventory) timer signals, pooling allocator, work-stealing queue, shared object, ahead-of-time | not numbered | partly fixed | "ahead of time" glossed as compiled to machine code before deployment; "timer signals" becomes "timer interrupts delivered to the process"; the pooling allocator clause stays out (Lucet's features are no longer listed). The work-stealing queue is glossed as a queue from which idle cores take work. |
| (inventory) latency never defined | not numbered | fix | §21.5 says latency runs from a request's arrival to the end of its response, in steps of the clock. |
| (inventory) CRC polynomial, Xen, working set, kernel module, page-table entries | not numbered | decline | Each is named only inside a source's description, and the sentence makes sense without it; defining them would add vocabulary the chapter never uses again. |

Other changes made while revising: the Lucet, Drawbridge and GRANNY sentences were shortened to keep the chapter near
its length after the additions; `checks/21-edge.js` now asserts that two of eve's three stopped jobs overlap and the
`$n + 11$` crossings. Figure 21.5 and the dashboard sketch were regenerated and looked at.
