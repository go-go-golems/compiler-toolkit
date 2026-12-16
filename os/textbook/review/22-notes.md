# Chapter 22: review notes (Part V newcomer review)

| id | severity | decision | change |
|---|---|---|---|
| 22-1 induction and proof obligations assumed | medium | fix | §22.1's table glosses a proof obligation (a lemma the proof assistant demands). §22.4 now has a worked inductive argument for the run-queue invariant (base, step, conclusion), so the exercise asks the reader to extend an example instead of inventing the form. |
| 22-2 Figure 22.1 shows the bug before §22.4 | medium | fix | Figure 22.1 (§22.3) now shows only the correct step, from three processes. A new Figure 22.2 in §22.4, after the paragraph about refinement noticing one step late, shows the step after the bug, captioned as the step where the refinement check first notices. Later figures are renumbered. |
| 22-3 what the checker checks | medium | fix | §22.5 says how bounded waiting, a property of executions, becomes a state invariant (each state records every process's waiting count) and lists exactly what is checked: invariant 1, the permutation; invariant 2, no waiting count above k; and, with `refinement`, each step against the specification. The Key point says "violation of either invariant". |
| 22-4 the two Try its at k = 2 | medium | fix | The first Try it says the weights stay at two processes and why aging passes (its worst wait for two is 2); the second opens with "with a third process". |
| 22-5 symbolic inputs | medium | fix | Two sentences in §22.7: a symbolic input is a variable, running on it gives a formula per result, the solver checks the formulas, nothing is approximated, unlike Chapter 12's intervals. SMT is expanded, and Z3 is named as an SMT solver. |
| 22-6 `pick(n, r)` | low | fix | §22.5 says what n and r are. |
| 22-7 the listing returns no trace for a failed step | low | fix | The listing returns `trace` for a failed step, as `lib/verify22.js` does. |
| 22-8 explorer counters are whole-search totals | low | fix | The sketch labels them "for the whole search". |
| 22-9 trusted base undefined | low | fix | Chapter 13 now defines the trusted computing base; §22.7 uses the term with a pointer, and so do §23.4 and §23.7. |
| (counts) "exponentially" | not numbered | fix | "faster than exponentially: the factor itself grows, with the n! orders of the queue". |
| (progression) "interleaving", "fine-grained locks", "multicore" | not numbered | fix | The lead's "interleaving" is glossed (the order in which the steps of programs and devices happen); CertiKOS's sentence says "on several processors at once, with locks that each protect a small piece of shared state". |
| (progression) `dup` clashes with OS-5 | not numbered | fix | §22.7 says "POSIX's `dup(oldfd)`, which copies a file descriptor". |
| (progression) "security monitors" | not numbered | fix | Glossed as the small privileged programs that manage enclaves. |
| (progression) §22.9 and §23.4 say the same thing | not numbered | fix in Chapter 23, decline here | The brief asks Chapter 22 for a frontier paragraph on verified policy plugins, so §22.9 keeps the survey. §23.4 is cut to a pointer to §22.9 and the precise statement of what is missing. |
| (inventory) bit vectors, Rosette, Komodo, F\*, Prusti, Lean, FIFO, CFS, work-conserving | not numbered | partly fixed | Work-conserving is glossed in §22.9 (never idle while a process is runnable); the rest are names of tools or systems inside a source's description and are left as names. |

Other changes: the figures after the new Figure 22.2 were renumbered (22.3 to 22.6); `figs/22-verification/refinement.js`
draws one square and `figs/22-verification/refinebug.js` reuses it for the buggy step. All six figure PNGs and the
explorer frames were looked at after the change.
