# Review notes: Chapter 10 (from review/partIIb-newcomer.md: 4 medium, 2 low, one count disagreement, and progression items)

## Findings and decisions
- 10-1 (medium), "key" used 28 times before §10.7 defines it. Fix. §10.1, right after C-lists, defines OS-5's key (a handle-table entry: an object and a rights mask), says "key 3" means index 3 of the process's own table, and maps the synonyms (capability, C-list entry, handle, reference, grant).
- 10-2 (medium), Figure 10.2 renumbers keys before the rule is given. Fix. The translation rule now comes before the figure (the old Careful becomes the explanation, and a shorter Careful keeps the trap). The figure labels each crossing ("→ compiler's key 2") and lists the compiler's table after the request (0 serve `compile`, 1 the bill with `write`, 2 and 3 received).
- 10-3 (medium), `dup` against `xfer`, copy against move. Fix. §10.1 says that passing a key in OS-5 copies it and the sender keeps its own; `xfer` permits copies into other processes and `dup` copies within one. §10.6 says that Zircon and the Component Model move instead, and that OS-5's `handle` field differs from the canonical ABI in exactly that.
- 10-4 (medium), the promised name-space comparison never comes. Fix. A paragraph in §10.5 applies the four rules to a Plan 9 name space: a per-process list indexed by strings, so designation and authority coincide for the guest of §9.6 (ENOENT plays the part of −9); a parent's bind is an introduction the child cannot see; and `..` must be resolved lexically or the list leaks.
- 10-5 (low), "neither no … nor no …". Fix: rephrased, and the four models listed in one line.
- 10-6 (low), Figure 10.4 caption. Fix: Alice shuts the gate; in the scripted run Bob's ping tells her when.
- Count disagreement (the §10.7 Try it said six checks; the sketch shows seven, the last the compiler's return to `recv`). Fix: the Try it now counts what the frame shows, and Figure 10.2's caption says it leaves out those `serve` checks.

## Progression items that concern Chapter 10
- Chapter 9's file layer dropped: §10.7 says OS-5's files are kernel objects with ACLs, kept minimal for the deputy, and that name spaces are compared in §10.5. Fix.
- "Domain" in two senses: §10.1 notes that Lampson's domains are subjects. Fix.
- "World": the frontier now says "the components' WIT interfaces", not "worlds". Fix.
- §10.4 uses EROS before §10.6: EROS is introduced in a clause where first used. Fix.
- The §10.6 table is a list of names: a paragraph after it glosses node, CNode, derivation tree, tag bit, compartment, `own` and `borrow`; MIPS and FPGA glossed in the CHERI sentence. Fix.
- Alice, Bob and Carol as processes: §10.4 says they are Miller's names for three processes. Fix.

## What worked (keep)
The deputy run both ways from an audit log, the key-7 row, the Careful's last sentence, Figure 10.3's "returned read+dup", caretaker against membrane as table and graphs, §10.5's four rules mapped onto OS-5, the short compiler listing.

## Declined
None.
