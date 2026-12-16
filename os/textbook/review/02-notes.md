# Chapter 2: review notes (newcomer review, review/02-03-newcomer.md)
Every finding is fixed; none declined.
- C2.1 (high) total never shown: §2.6 now prints total's WAT (memory, data segment at 16 = 5, 7, 9), its Mid, and says total(p, n), total(16, 3) = 21. The check asserts both listings.
- C2.2 countLoads on the wrong program: the snippet begins `const c = lift(wat(total))`; align=4 glossed.
- C2.3 fuel contradiction: §2.1 says OS-0's fuel works only on the teaching machine; on the browser's engine it can't stop, count or save.
- C2.4 table of forward references: cut to five rows readable now, each with a plain clause; the sched_ext row and duplicate pointers removed.
- C2.5 eBPF undefined: now defined in bold in §2.2 (moved into Chapter 2's glossary); Clang flags dropped; registers are virtual but map onto real ones when the kernel translates; "maps directly" reworded.
- C2.6 two meanings of value: §2.2 says each line up to ret defines a value; §2.7 says the toolkit counts every operation as a value, so 15 and 40 are lines of Mid.
- C2.7 %7 and creation order: §2.3 replays the translator's events in order (%1 at first local.get $n, %2, %3 at first local.get $acc, then the arguments filled in at br $top; locals start at zero, so %7 = 0 created last). §2.4 and Figure 2.4's caption point back to it.
- C2.8 tk API unexplained: where tk comes from, one clause per call, "Mid is an IR built the same way".
- C2.9 br vs br_if: a Careful in §2.3.
- C2.10 i64/offset/align: §2.7 says the counters are i64 (outside the subset, so no overflow), at 65,536, offset is added to the address.
- C2.11 counters writable by a hostile guest: one sentence; Chapter 6 keeps fuel in a global, out of memory (checked against lib/meter-06.js).
- C2.12 "the front end calls": now "profileMid is ordinary code that you call"; PatchOS glossed with a pointer to §3.11.
- C2.13 f0, instantiate, resolve, a: comments say f0 is function 0 by index and instantiate is Mid's interpreter with the module's memory; Try it says a is the argument n.
- Checked-claims slips: "lib/inspect.js, in full" -> "the function in lib/inspect.js"; translate sketch header counts rows from 0 like Figure 2.2 ("translated row 6 (rows 0 to 13)"); "locals name" -> "what each local names"; Figure 2.2's "0 (not yet set)" -> "no name yet (holds 0)"; Figure 2.4 caption mentions ret, block and the ends.
Progression section:
- "engine" stretched to Mid's interpreter: §2.5 now says so and widens the word explicitly.
- Chapter 3 used nothing from Chapter 2: fixed on Chapter 3's side (it lifts `cat` to Mid and counts its five import calls).
- Declined: moving Chapter 2 after Chapter 3. Every chapter's §/Chapter numbering and many cross-references would change, and Chapter 3 now uses Chapter 2, which was the reviewer's alternative.
- The table's forward pointers were reduced with C2.4; the remaining "Chapter N" pointers are the book's map of where each mechanism is built, which the reviewer did not object to beyond the table.
