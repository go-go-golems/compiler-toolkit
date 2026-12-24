# Chapter 10, student reader

I worked all exercises and checks. The printed answers are right. I typed `need`, `slide` and `copying` into a scratch file and ran them on the heap of Figure 10.1, Exercise 10.3, the trip and the menu; the results agree with the book.

### 1. 10.7: "L is older than the choice point, so it is on the trail, and is unbound before anybody can read it."
- difficulty jump, missing example. Severity: high
- What happened: This is the hardest idea of the chapter, and the only one without a picture or a worked state. To check the sentence I had to draw the stack for `?- stock(R).` myself: environment 100 with R, L, S in 103 to 105, the frame of `supply` at 106, A1 = REF 104 in it. Only then did I see that A1 leads to a word of the stack, and that S (105) is on the trail as well, because `sum` has bound it. The text mentions L only. Straight after that come the three steps for several choice points and two dense listings (`splice`, `unshift`, `part`, `parts`). The first time I did the steps on numbers was Exercise 10.4, where cells 4, 7, 5 and 12 have no program behind them.
- Smallest fix: before the code, a small table for the `stock` state: the present computation marks cell 0; trail entries L and S, both unmarked, so both are unbound and dropped; the frame then marks L (now unbound) and R; 1 cell is left. Interactive 10.6 then follows from it.

### 2. 10.6: "The trail holds addresses. They are corrected like all others."
- confusing. Severity: medium
- What happened: I tried it with an entry whose cell is garbage. Heap `0: REF 0, 1: CON x, 2: INT 7, 3: CON keep`, roots 0 and 3, trail entry 1. By the rule of 10.5 the entry becomes `to[1]` = 1, and new cell 1 holds `keep`. Going back would then wipe out a needed cell. An entry for a garbage cell has no correct new address, so the sentence cannot be the whole story. The answer is in 10.7 (such an entry is dropped), but there it is presented as a way to save memory. Nobody says that it is also what makes the sentence in 10.6 true.
- Smallest fix: "Entries whose variable is marked are corrected like all others. What happens to the rest is the subject of the next section."

### 3. 10.6: "and so are the live variables on the chain that begins at the saved E and CP"
- missing step. Severity: medium
- What happened: I tried the rule on the choice point of an if-then-else (§8.7) whose condition calls a predicate. `try_me_else` saves E = the environment of this clause, but CP is still the caller's, because no `call` of this body has run yet. So `liveAt(cp)` gives me the live list of another clause for this environment. The else-part begins at `next`, and it needs P and S. I could not say what the roots are, although this construct is everywhere in earlier chapters. `needLater` is described only as doing "the same".
- Smallest fix: one sentence on where the live variables of an else-part are written, for example on `try_me_else`, and one such state in Interactive 10.4 or 10.6.

### 4. 10.4, Interactive 10.4: "For each variable on the stack, ask whether a goal behind the marked one still contains it."
- exercise problem, contradictory. Severity: medium
- What happened: The first state is the call of `sum`. I followed the hint for H: `half(S, H)` is behind the marked goal and contains H, so I would select it. The definition and the table say D and S only, because H has no value yet. The hint drops the first half of the definition, which is the half this state is there to test. The instruction above it, "those that the machine will still read", has the same gap.
- Smallest fix: "ask two things: does it have a value by now, and does a goal behind the marked one still contain it?"

### 5. 10.2: "Everything that it can use from now on begins in a few places."
- order. Severity: medium
- What happened: The two places that follow are the argument registers and the query's variables. Coming from Chapter 8, I missed the environments of the bodies that wait, and also the choice-point frames. The list reads as complete, so I thought I had misunderstood what an environment is for. `rev` has neither, but I had to find that out myself. Environments arrive in 10.4, choice points in 10.6, handles in 10.10, and each time the list is silently reopened.
- Smallest fix: "In this program no body waits and no choice is open. Sections 10.4 and 10.6 add the roots on the stack."

### 6. 10.8: "if (marked[a] === 1) {                         // not copied yet"
- unexplained code. Severity: medium
- What happened: The paragraph before describes a collector with no marking phase, which "never looks at garbage". The code needs marks from the start, uses 2 for "copied", and reads `joined`, which is said to be noted "during the marking", although `need` in 10.3 notes no such thing. The two areas are hidden too: `old` is a copy of the heap and the new area is the old array `c`, the reverse of what I had pictured. I found out that this version marks first only in 10.9, from "twice in our version".
- Smallest fix: two sentences before the code: "Our version marks first, so that it knows which cells belong together. `old` is the old area, and the new one is written over the heap from address 0."

### 7. 10.9: "So the line between old and young must also be a line for `isOld`, or a second list is needed."
- pacing, difficulty jump. Severity: medium
- What happened: Up to Exercise 10.5 this section is clear and I could compute with it. Then generational and incremental collection come in three paragraphs without an example, a figure or an exercise. "Old" already means "older than the newest choice point" (§6.8), and here it also means "has survived a collection"; "generation" was the program's counter in §9.10. I could not reconstruct why a missing trail entry loses a cell.
- Smallest fix: one concrete case (a list kept from a collection, its open end bound to a new pair, no choice point, so no note, and the pair is lost), or cut the passage to two sentences and leave the rest to Further reading.

### 8. 10.10: "If the machine goes back to a choice point older than the handle, the term is gone, as if it had never been built."
- contradictory. Severity: medium
- What happened: In 10.6 I learned that going back gives up exactly the cells newer than the choice point. Take `T = level(5, high), member(X, [1, 2]), keep(T), fail`. The choice point is older than the handle, but T is older than the choice point, so the term is still there after going back. Is the handle void or not? The sentence compares the choice point with the handle and draws a conclusion about the term.
- Smallest fix: say what the rule is about (the handle becomes void even if the term survives, or the test is on the term's address), with this case as the example.

### 9. 10.10, Exercise 10.6: "Which of these loops run in constant memory with our collector?"
- exercise problem, pacing. Severity: medium
- What happened: A good exercise, but it tests 10.2 and 10.4 (roots, live variables) and stands at the end of the section on handles. Handles themselves have no exercise. The section also turns from terms held by the host to clauses and atoms, which are not terms that others hold, so I lost the thread of its title.
- Smallest fix: move Exercise 10.6 behind Exercise 10.2, and ask here what a handle says after a given collection and a given failure. Give clauses and atoms a short section or box of their own.

### 10. 10.1: "A job writes 41 cells."
- missing step. Severity: low
- What happened: The caption of Interactive 10.1 asks me to predict the curve for eight items, but 41 is not taken apart. I had to work out 11 for the call, 10 for the five lists `[H]` and 20 for `append` before I could predict 89. The 111 extra cells in 41,111 (the variables of the three `digit(_)`) and the 3 in 44 are not explained either.
- Smallest fix: one line with 11 + 10 + 20, and one on the 111.

### 11. 10.5: "The garbage lies between the needed cells, in holes."
- confusing. Severity: low
- What happened: 10.2 made a point of saying that reachable cells are not all needed. From 10.5 on, "needed" means "marked", also in the main rule. In 10.7, "reachable, and still not needed", it goes back to its first meaning.
- Smallest fix: "We call the marked cells the needed ones, although some may never be read."

### 12. 10.5: "the words of the stack that were marked"
- missing step. Severity: low
- What happened: The word of L in Figure 10.2 holds LIS 1 and is not marked. After sliding it still holds LIS 1, which now leads somewhere else. That is harmless, but after §8.10 a dangling address alarms me.
- Smallest fix: "Words that were not marked keep their old content. Nobody reads them."

### 13. 10.6, Figure 10.3: "The two shaded blocks are the terms 2 + 1 and D - 1."
- unexplained figure. Severity: low
- What happened: The second shaded area is cells 10 to 13, and D - 1 takes only 11 to 13. Cell 10 is the variable N. I needed this in 10.8, where cell 7 "holds INT 2, the nights in Rome", because N is written first.
- Smallest fix: "the terms 2 + 1 and D - 1, and in cell 10 the variable N".

### 14. 10.9, Exercise 10.5: "With which factor does sliding need 3 looks for each cell written?"
- exercise problem. Severity: low
- What happened: The table a few lines above has the row "4 | 855 | 3.0". I read the answer off instead of using the formula.
- Smallest fix: ask for 4 looks (f = 2.5), which is not in the table.

### 15. 10.10 and 10.11: "Reclaim.load(program, 'watch(5)', ..." and "'slide', 'segments', 'top', 'copy'"
- order. Severity: low
- What happened: `watch` is shown only in the interactive below the code, so the printed output `level(5, high)` came from nowhere. In the table of 10.11, 'top' is never connected with the first repair of 10.8.
- Smallest fix: print the two clauses of `watch` above the code, and put the names 'top' and 'segments' at the two repairs.

## What worked
- 10.1: the same jobs done in two ways, with counts, shows the problem before any new term appears.
- 10.3: the marking trace for Figure 10.1, and `greet` as the reason for marking cell by cell.
- 10.5: one rule in one sentence, then the complete table by hand, then the code. Exercise 10.3 was easy after that.
- 10.8: the trip goes on from Figure 10.3 to a wrong "no". It is the best passage of the chapter, and the "Careful" box with 208 of 210 makes it stick.
- Cell 4 in Figure 10.1, garbage that leads to a needed cell, and the cyclic term in Exercise 10.1.

## The one structural change I would make
Give the roots one table, as §8.1 did for the parts of the state. Begin it in 10.2 with all its rows named and the later ones pointing ahead: argument registers, query variables, waiting environments (10.4), choice-point frames with their arguments, chain and else-part (10.6), handles (10.10). Next to it, say what happens to the trail: marked entries are corrected, the others are dropped (10.6, 10.7). This settles findings 2, 3 and 5, and the reader can use the table as a checklist when marking by hand.

## Can I now...
- **Mark by hand what a state still needs: yes for calls and ordinary clauses, not for an open if-then-else (finding 3).** My heap: 0: REF 0, 1: INT 9, 2: CON [], 3: CON hat, 4: LIS 1, 5: CON tie, 6: FUN pt/2, 7: LIS 4, 8: REF 0, 9: INT 3, 10: CON []. Roots: A1 = STR 6 and the query variable in cell 0. STR 6 gives 6, 7, 8; LIS 4 gives 4, 5; LIS 1 gives 1, 2; REF 0 gives 0. Garbage: 3, 9, 10. The code marks the same cells.
- **Slide the cells and correct every address: yes.** New heap: 0: REF 0, 1: INT 9, 2: CON [], 3: LIS 1, 4: CON tie, 5: FUN pt/2, 6: LIS 3, 7: REF 0. A1 = STR 5, top 8. With an old heap mark of 6, the new one is 5. The code agrees.
- **Predict which backtracking goes wrong in another order: yes.** Copying from A1 puts the old cells in the order 6, 7, 8, 0, 4, 5, 1, 2. The three newer cells land at 0 to 2. With mark 5, going back gives up new cells 5, 6 and 7, that is `tie` and the list [9], which are older than the choice point. The next attempt writes over them. If no cell from 6 on were needed, nothing would go wrong.
