# Review notes: Chapter 12 (from review/partIIIa-newcomer.md)

| finding | severity | decision | change |
|---|---|---|---|
| F12.1 the subtraction witness does not force ⊤ | medium | fix | §12.3 now gives the witnesses that do: 0 (len = 4) and 2³² − 1 (len = 3, since 3 − 4 wraps); only ⊤ contains both. |
| F12.2 lattice notation with no warm-up; order backwards | medium | fix | §12.3 reordered: what a meeting point needs, the join in words on Figure 12.2 ("the smallest interval that covers both"), then ⊑ as "is contained in", then the name lattice. "Chains of length 2³²" is gone from Figure 12.2; §12.4 says in words why the joins at a loop head can go on for 2³² passes. |
| F12.3 the loop behind 7n + 4 is never shown | medium | fix | §12.4 shows `count-to-n`, marks the 7 instructions of one iteration and the 4 outside, and explains why widening costs 11, 18, then 25 for n = 1, 2 and n ≥ 3 (the threshold is n ≥ 3, not 10; the text and Figure 12.3 now say so, and the check asserts it). |
| F12.4 the loader sketch runs 34 messages | medium | fix | The loader's header says it runs the 32 messages plus the attacker's write and its reply (34), and the Try it says the same. |
| F12.5 the links rule phrase; "four lines" not shown | low | fix | "If the value is local x plus d and the branch learns value ≤ c, it learns x ≤ c − d", and the lines of `lib/os6.js` that keep links through `add` and `sub` are shown. |
| F12.6 the meaning of `run`'s result | low | fix | §12.2: the result is the verdict, as in Chapter 11; nonzero passes the message to the subscriber. |
| F12.7 the `sum` listing is not the whole function; counts include `end` | low | fix | The listing ends with the five instructions after the loop, the counts say they include the final `end`, and the verifier sketch's footer explains the extra trace entries (one per loop head). |
| F13.2 (in Chapter 12) the signed-comparison rule | medium | fix | §12.3 states it next to the transfer functions: a signed comparison narrows only when both intervals lie below 2³¹, where signed and unsigned order agree. |
| counts: "It needs three things" introduces four terms | (count note) | fix | "It needs four things, and each has a name." |
| counts: apps/scx's join explains only the lower bound | (count note) | fix | The join of the arms is [0, 2³² − 1]: below 1 and above 20,000,000. |
| progression: §12.3 is the steepest step | (progression) | fix | Covered by F12.2. |
| term inventory: user space, context, frame pointer, IETF, BTF, SMT solver, local privilege escalation | (inventory) | fix where one phrase does it | Glosses for SMT solver ("a program that decides logical formulas over numbers and bits") and local privilege escalation ("a user gaining the kernel's authority"); BTF is now "its type information". Others declined: they are named in passing in descriptions of Linux. |
