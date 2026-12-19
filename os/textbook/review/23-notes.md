# Chapter 23: review notes (Part V newcomer review)

| id | severity | decision | change |
|---|---|---|---|
| 23-1 two rules for bytes copied in one column; "copies out" for copy-in | high | fix | The atlas now applies Chapter 3's rule to every system: bytes copied are the bytes a system call or a message moves between a guest's memory and the kernel while the program runs, and the loader's copy of data segments is not counted. OS-12's 6 bytes of instantiation move to "also counted" ("6 bytes instantiated"), with a sentence saying why Chapter 21 counted them. The bytes that migration and checkpoints move are a separate column ("bytes moved"), not bytes copied. `write` and `emit` are described as copy-in, as Chapter 3 defines it, in the prose, Figure 23.2 and the Key points. |
| 23-2 three problems stated against Chapter 18 | medium | fix | Chapter 18 now exists. §23.2 restates its results in a clause each (a received state must be checked before it is resumed, and §18.6's `validateState` does that for the teaching machine; §18.9's five properties) and adds what Chapter 23 contributes: the one-shot rule and the copied bytes. The exercise that duplicated `validateState` is replaced by one on resuming the same serialized continuation twice. §23.3 and §23.7 restate §18.5's rebinding and §18.8's finding (an engine that cannot show its stack can be checkpointed only between calls) instead of only citing them. |
| 23-3 back-end vocabulary in §23.7 | medium | fix | A worked example of one value at one point on the teaching machine, x86-64 and RV32 (where compiler-toolkit's legalization makes an i64 value a pair of 32-bit values), with register allocation, legalization, lifting, lowering and stack maps glossed where they are used. |
| 23-4 six crossings, not seven | low | fix | "six calls of `putc` are six crossings, plus the host's call of `_start`". |
| 23-5 checkpoint every 10 ticks, one checkpoint | low | fix | The text says a tick of OS-11 gives each process up to 50 steps, so the 80-step run spans two ticks, and the one checkpoint is the one taken before the first tick. |
| (trivial) "its rows stay empty" | not numbered | fix | OS-7's module now exists; it has an adapter and a row in both tables and in Figure 23.1. |
| (progression) the §21.8 promise about budgets | not numbered | fixed in Chapter 21 | §21.8 now says which questions Chapter 23 returns to. |
| (progression) monitor "that mediates every operation" | not numbered | fix | §23.6 no longer calls the trusted runner a monitor; it says the runner stands between the agent and everything the agent can reach, as a kernel stands between a process and the world. |
| (progression) "the engine's own store" | not numbered | fix | §23.2 says "a table inside the engine". |
| (progression) "trusted base" | not numbered | fix | "trusted computing base (Chapter 13)". |
| (progression) §23.4 repeats §22.9 | not numbered | fix | §23.4 is a pointer to §22.9 and the statement of what is missing. |
| (task) OS-7 Monolingual | coordinator | done | `lib/atlas23.js` has an OS-7 adapter (hello in OS-7's language, `putc` statements, one shared module with bounds-checked arrays); Chapter 23's tables, Figure 23.1 and the check include it. |

Other changes: Figure 23.1's steps axis now runs to 160 so that OS-7's 146 fits; Figure 23.2 takes OS-12's bytes
from the instantiation count and the exercised bytes from `moved`; the atlas sketch shows a fourth bar, "bytes moved
by the mechanism", when one is present. §23.7 now says that MVVM's ahead-of-time instrumentation (§18.8) is the
closest existing work. `checks/23-frontiers.js` asserts the OS-7 row, the instantiation count, the OS-11 tick and
checkpoint timing, and the double restore of one snapshot.
