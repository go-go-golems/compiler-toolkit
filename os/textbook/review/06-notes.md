# Review notes: Chapter 6, Preemption and scheduling

These notes respond to the newcomer review in `review/partIIa-newcomer.md` (the Chapter 6 findings, the counts log, the progression notes on Chapter 6 against Chapter 5, and the term inventory). The chapter had no high findings, one medium and two low.

## Findings

**6-1 (medium). §6.8: "add to the workload" changes the workload.** Fix. §6.8 now introduces a second workload by name: *hogged*, made of two jobs, A (weight 100) and C (weight 200), both runnable from step 0, and H (weight 300), which never ends. The sketch's `workload` option has the same name. Figure 6.6's caption says "the hogged workload".

**6-2 (low). "Pass" and "fuel" each mean two things.** Fix, one clause each:
- §6.6 calls stride's counter "a *pass*, Waldspurger's word, unrelated to a compiler pass".
- §6.2 says that `$fuel` counts checks, not steps, unlike the teaching machine's fuel. §6.3 already says "a slice of 1,000 checks" and keeps it.

**6-3 (low). The Linux aside is full of jargon.** Fix with one-clause glosses:
- "task, Linux's word for a thread";
- "BPF programs, the eBPF of §2.2";
- "a scheduler class, one of the kernel's interchangeable schedulers";
- "a red-black tree, a balanced search tree";
- "a virtual deadline, the time by which the task would have had its share of the processor";
- SysRq-S, "a key combination".

The paragraphs stay where they are. They are short, and each carries one point the later sections use: CFS is stride, and sched_ext unloads a policy that starves.

## Counts and claims

- **Figure 6.2's "19 lines in, 41 out" against the 20 lines drawn.** Fix. The figure's footer now says the counts are of the program's lines and that the long function header is drawn on two.
- **The 57 decisions of §6.7 against the 61 and 62 of §6.8.** Fix. §6.8 says why: charging the choosing to the clock moves every slice relative to C's wake-ups, and each wake-up that ends a slice early costs one more decision.
- **"A has waited 1,010 steps behind two long slices".** Fix: the old explanation was wrong. The run shows that A ran one full slice and then, by the stride rule, had to wait until B and D had run as much. Their slices kept being cut short by C's wake-ups. Of the 1,010 steps A waited, 721 were the stride module choosing (seven decisions of 87 to 121 steps each) and 289 were other processes' short slices. The text now gives exactly that, and the check script asserts both numbers.

## Progression notes

- **The response-time bound in §6.5 relies on "a slice also ends when another process arrives or wakes up", stated only in §6.8.** Fix. §6.4 already said that OS-3 decides when a process arrives or wakes up. It now also says that the arrival or wake-up ends the running slice. §6.8 keeps its sentence as a reminder.
- **Fuel is bold in §6.1 but has no glossary entry.** Decline the glossary entry. Chapters 1 and 4 use "fuel" before Chapter 6, so an entry in `glossary/06-scheduling.js` would make the term-order rule fail in those chapters. The definition belongs in Chapter 1, at §1.7, where OS-0 first passes fuel to the teaching machine. **For the coordinator:** suggest that Chapter 1 bold "fuel" in §1.7 and that `harness/glossary.js` list it. Chapter 6 would then link back with "(§1.7)" instead of bolding it.
- **The step-counting rule (a false `if` with no `else` skips its `end`).** Fix here, in one clause in §6.2, because the 7-step count depends on it. The rule belongs in Chapter 1's definition of a step. **For the coordinator:** suggest one sentence in §1.6.
- **eBPF against BPF, and "task".** Fixed under 6-3.
- **Big-O and standard deviation.** Fix. The standard deviation is glossed in Figure 6.4's caption ("the typical distance of a random count from its mean"). O(log n) is replaced by "a number of steps proportional to log n rather than to n".
- **Length.** The added glosses bring the prose to about 41,700 characters, about the same as Chapter 1. To make room, I cut sentences in §6.2, §6.3, §6.4, §6.7 and §6.8.

## Term inventory

- **cgroup** (§6.9): fix, glossed as "a group of processes that Linux accounts for and limits together".
- **multicore and core** (§6.9): fix with one clause.
- **OSTEP's five rules** (§6.5): decline listing them. The paragraph states each rule in prose (new processes start at the top, an allotment used moves a process down, periodic moves to the top), and the link goes to the list.
- **CTSS** (§6.5): fix, glossed as "MIT's Compatible Time-Sharing System".
