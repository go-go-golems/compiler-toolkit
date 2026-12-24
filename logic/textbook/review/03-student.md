# Student reader's report: Chapter 3, Search as a machine

I read Chapters 1 and 2 first, then Chapter 3 in order, and opened all eleven pictures. The printed answers came into view together with the exercises, so I did not solve them blind; I checked each answer by working it through, and ran the code for Exercises 3.1 to 3.4. I typed the printed code into a scratch file and ran it. All printed answers to exercises and checks are right, and so is every number I could rerun (5, 8 and 32 head attempts, 198 against 88, the order b, c, a, d). The findings below are about order, steps and motivation.

### 1. Section 3.1: "This is the top-down step of Chapter 1 with one change."
- Across chapters, high
- There is a second change, and nobody mentions it. In Section 1.6 `prove` carried the list `open`, gave up a goal that was already being proved further up, and I was shown that this loses no proofs. So I had a top-down engine that was complete and always stopped, also on the graph with the cycle. In 3.8 the new machine runs forever on that same graph and is called incomplete. I went back to look for what I had missed: why not keep the check? As a reader I now think Chapter 3 made the engine worse without a reason. I tried it. With the check kept (comparing goals up to variable names), the edge-first rules give b, c, a, d and stop. The left-recursive rules give only b, because path(a,Z_1) counts as a repetition of path(a,Q) and is dropped, although it is needed for the other answers. That is the missing explanation, and it is short.
- Fix: in 3.1 say that the check is dropped for now. In 3.8, after "no order helps", add one paragraph: with variables, a repeated goal may be the one that brings the next answer, so giving it up can lose answers; example path(a,Q) with the left-recursive rule; Chapter 16 finds the right version of the check.

### 2. Check 3.1: "The goal list is edge(a, Z), path(Z, Q). The engine uses the fact edge(a,c)."
- Exercise problem, low
- This is the second row of the table a few lines above, and the text after the table has already explained it. Check 3.2 has the same trouble: it asks for the answers and failures of the outfit tree, and Interactive 3.3 opens on that finished tree, with "2 answers so far" and two nodes labelled "fails". I answered both by looking back, not by thinking.
- Fix: use a step that is not in the table, for example the goal list path(Z, Q), edge(Q, d) with a path rule. In Check 3.2 change one fact (say, add fits(red, blue)) and ask for the new counts, or start the figure at step 0.

### 3. Section 3.2: "answer: Z = [1, 2, 3], after 5 head attempts"
- Confusing or contradictory, medium
- The listing above this line has six attempts, not five. Step 6 tries clause 2 on append([], [3], R_4), although step 5 has just finished the proof and given R_4 a value. I did not understand why the engine goes on, or why R_4 is empty again. Going back for more answers is only introduced in 3.3 and 3.5. The variable numbers changed meaning too: in 3.1, X_3 belongs to the third clause that was used; here H_4 belongs to the fourth attempt, failed ones included.
- Fix: print the answer line directly after step 5, and drop step 6 or put it under "asked for another answer". In 3.1 add half a sentence: from 3.2 on, the numbers count attempts.

### 4. Exercise 3.1, answer: "An underscore stands for a variable that is used only once and needs no name."
- Order, low
- The underscore is explained for the first time inside an answer, after it has been used there. Whoever solves the exercise with named variables may never read this, and Exercise 3.4 needs it. "The Prolog lab" is also mentioned here first, and I did not know what it is.
- Fix: put the sentence about the underscore in the text of 3.2, before the exercise.

### 5. Section 3.3: "shirt(red).          trousers(blue).        fits(red, black)."
- Unexplained figure or code, medium
- The facts are printed in three columns, three to a line. I read them line by line, so trousers(blue) was clause 2 for me and shirt(blue) clause 4. The figures number them by column: shirt(blue) is 2, trousers(blue) is 3, fits(red, black) is 5. The branch labels in Interactive 3.3, "next clause 2" in Figure 3.2 and "clause 5 ... clause 6" in 3.5 made no sense until I found the numbered program in Interactive 3.4. In this chapter the clause order is the whole point.
- Fix: print the seven clauses one per line with their numbers.

### 6. Section 3.3: "The tree for ?- outfit(S,T). has three kinds of leaves."
- Confusing or contradictory, low
- Then two kinds follow, and the third item is "branches that never reach a leaf at all", in "some trees", not this one. I looked for the third kind of leaf in the figure.
- Fix: "This tree has two kinds of leaves ... Other trees also have branches that never end."

### 7. Section 3.4: "The engine could be written as a function that calls itself for every goal and tries clauses in a loop."
- Missing motivation, medium
- I already own such a function: `prove` from Section 1.6. My question here was why I cannot simply call unify in it, and the text answers with the call stack and later chapters. The reason I found by trying is closer: `prove` returns the first proof of a body goal and never comes back into it. That was enough when an instance fixed every value. Now edge(a,Z) can be proved with Z = b, a later goal fails, and the engine has to go back into a goal it has already finished. That is what a choice point is for, and the section never says it.
- Fix: two or three sentences before the list of three pieces: take `prove`, show on shirt(S), trousers(T), fits(S,T) that a goal already proved must be entered again, and say that this is what has to be remembered.

### 8. Section 3.5: "if (!unify(goal, head, this.trail, this.opts)) return this.backtrack();"
- Missing step or example, medium
- The chapter promises that I can write this engine, so I typed it in. I had to invent several things: `keyOf` is never explained, `copy` is described but not shown, and there is no example of using the machine. Nothing says how to get an answer out: `next()` returns only true, and I had to work out that I must keep the query's variables myself and dereference them after each call. Chapter 1 did this well with its four lines around bottomUp(instances(program)). Also, the constructor accepts `opts` but never stores it, so `this.opts` is undefined. I passed occursCheck: true and asked ?- same(A, f(A))., and the printed machine said yes. Section 3.8 then says the machine is sound "provided that unify uses the occurs check", which this listing cannot switch on.
- Fix: add `this.opts = opts;`, one sentence each for `keyOf` and `copy`, and a usage listing of four or five lines that builds a query, calls `next()` in a loop and prints the value of its variable.

### 9. Section 3.6: "Saving a choice point stores three small things, however large the current terms are."
- Missing step or example, medium
- One of the three is "the goal list as it was before the step" (3.4). A list of goals did not seem small to me, and I expected the next step to destroy it. The answer is in the last line of the listing, `goalList`, a dense one-liner with reduceRight that the text does not mention: the list is linked, a new body is put in front in new cells, and the old cells never change. So a choice point keeps one pointer. The whole argument of 3.6 rests on this, and I had to discover it.
- Fix: two sentences after the listing, and a small drawing of two goal lists that share their tail.

### 10. Interactive 3.4: "Step to the first failure and watch what is undone."
- Exercise problem, medium
- Nothing is undone there. The first failure is step 4, fits(red, blue) against clause 5. No variable was bound after the last choice, and the trail stays at 4, as Figure 3.3 also shows. The first undoing is at step 5. The cause is the useless choice point for clause 6, which the text presents only later and at step 7 ("One line of the run may surprise you"). It surprised me at step 4. Figure 3.2 had prepared me wrongly as well: it says fits(red, blue) "is about to fail" and shows trousers(T) as the newest place to return to, but the machine first returns to fits(red, blue) itself.
- Fix: "Step to the second failure, step 5." Move the paragraph about the useless choice point before the figure and tie it to step 4.

### 11. Section 3.6: "Both methods on the query append(X, Y, L) with a list L of n items, which has n + 1 answers."
- Order, high
- So far append joined two known lists. That the same clauses can take a list apart is a new and, for me, astonishing idea, and it is introduced in 3.7. But Interactive 3.4 already tells me to try append(X, Y, [1, 2]), and the only evidence in 3.6 is a figure about this query. I did not see why there are n + 1 answers, or where the choices come from, so I could not judge the comparison. After 3.7 I went back and it was easy. In its present place 3.7 also separates 3.6 from 3.9, which needs the copying of 3.6, and it interrupts the way to the question of 3.8.
- Fix: put 3.7 directly after 3.5.

### 12. Section 3.8: "Go back to the original graph, with its edge from c to a, and ask again"
- Confusing or contradictory, low
- The next thing I see is Interactive 3.7 set to "no cycle", and the next paragraph begins "Without the cycle". The graph without a cycle is a chain, not the graph of 3.1 in which d is reached in two ways, so this is the third graph of the chapter.
- Fix: "Take first a chain a, b, c, d, then add the edge from c to a, which gives the graph of Chapter 1."

### 13. Section 3.8: "Is the machine right, in the sense of §1.8?"
- Across chapters, low
- Chapter 1 said that every engine is held against the least model and that "the book uses one engine as a check on the others", and Chapter 2 also reported a test. Here the machine gets an argument of two sentences and no test. I would have liked to know how to test an engine that may never stop.
- Fix: two sentences: on random graphs without a cycle, the set of the machine's answers equals the least model; with a cycle, compare only what it has found after a fixed number of steps.

### 14. Section 3.8 (and Exercise 1.3): "Section 3.6 will show that for a top-down engine the order of clauses can decide whether an answer is found at all."
- Across chapters, low
- That is the promise in Chapter 1. Section 3.6 is about undoing and copying; the order of clauses comes in 3.8.
- Fix: correct the number in Chapter 1, again if sections move.

### 15. Section 3.8: "If the tree has an endless branch, everything to the right of that branch is never visited."
- Exercise problem, medium
- The opening paragraph promises that I can predict on which programs the engine will search forever. The section shows four versions of one program, and Interactive 3.7 prints the results before I can guess. Check 3.3 is about an abstract tree. I never have to look at a program and decide. The text names two causes, a left-recursive rule and a cycle in the data. My own test, ?- append(X, [c], L)., has neither and has endlessly many answers. The last query of Interactive 3.6 hints at this third cause, but 3.8 does not take it up. It also shows that the question is about a program together with a query, not a program alone.
- Fix: one exercise with three or four small programs and queries, such as near(X,Y) :- near(Y,X). in both clause orders, append(X, [c], [a,b,c]) and append(X, [c], L): does it stop, and which answers come first? Before it, one sentence on how to decide: follow the recursive goal and ask whether some argument gets smaller each time. Let Interactive 3.7 ask for a prediction before it shows the runs.

### 16. Section 3.9: "So breadth-first search finds every answer in the tree."
- Confusing or contradictory, medium
- I concluded that breadth-first search solves the problem of the cycle. It does not. I ran the printed loop, changed to breadth-first, on the graph of Chapter 1 with ?- path(a,Q). and the left-recursive rules: it finds b, c, a and d, then b, c, a and d again, and it was still going when I stopped it after 300 nodes. Finding every answer and stopping are two different things, and the chapter has just shown me a machine that fails at both. The difference comes up only by implication, when the last sentence of the section says that Chapter 16 "gives four answers and stops". Iterative deepening raises the same question: does it report the same answer again at every new limit, and when does it stop on a finite tree?
- Fix: after this sentence add "It still does not stop: on the graph with the cycle it finds the four answers and then finds them again." One more sentence says that iterative deepening reports an answer only at the limit where it first appears, and stops when no branch was cut off.

### 17. Section 3.9: "Two methods avoid most of that price."
- Confusing or contradictory, high
- The price is the memory for a whole level of the tree. For iterative deepening the text shows why it is avoided. For interleaving it talks about something else, that every branch gets its turn, and never about memory. I wrote `visit` and `split` as described and counted waiting states on a full binary tree of depth 6 (a word of six bits): breadth-first keeps up to 64 states, interleaving also 64, depth-first 7. In Interactive 3.8 both keep 3. So I had learned something false. The key points put it better ("pay for it with memory or repeated work").
- Fix: "One method avoids most of that price" for iterative deepening. Introduce interleaving with its own purpose: it is fair like breadth-first search, but works with streams in place of one queue, and it can need as much memory.

### 18. Section 3.9: "function pull(stream) {"
- Difficulty jump, medium
- Until here, one idea came per section, with a run. Now there are breadth-first search, iterative deepening and interleaving on one page, with three listings and no trace, exercise or check. The conventions change silently: the goal list is now an array, `copy` has two arguments, not three, states carry `clause: c.n` and `depth`, which nobody uses, and `start` is never built. `pull` was the hardest code of the chapter for me. It recurses on a stream made of streams, calls two functions that are not printed, and swaps its two parts. I had to write both missing functions and run it before I trusted that the branches take turns.
- Fix: show `start`, remove the two unused fields, and give a run of `pull` in five or six lines, for example with an endless branch A and a finite branch B, showing the stream after each call. Add an exercise: in which order do the three searches visit the outfit tree?

### 19. Interactive 3.8: "depth-first search finds nothing, and the others find answers at once"
- Unexplained figure, medium
- The figure shows ?- nat(X). but the program appears nowhere, neither in the figure nor in any of the three chapters. I had to guess two clauses. The last column then says the opposite of the text: depth-first search keeps 40 states, breadth-first search 3, iterative deepening 6. I had just read that breadth-first search is the one that pays with memory. The strip for iterative deepening is mostly repetitions, although the text said that repeating costs only a constant factor. This tree does not grow from level to level, and the figure does not say so.
- Fix: print the two clauses of nat in the text and in the figure. Start with the finite tree, where the last column supports the text. Then switch to nat, with one sentence on why the numbers turn round there.

## What worked

- The table in 3.1 with "clause used" and "what is bound", followed by the remark on its third line, made the resolution step clear at once.
- The outfit example is small enough to hold in the head, and it is carried from the tree through Figure 3.2 and the stepper to Figure 3.3.
- Figure 3.2 with the trail marks drawn as red bars. The rule "beyond the mark is unbound, before the mark stays" follows from the picture.
- Exercise 3.2 (exchange the choice point and unify) is the best question of the chapter: I had to understand the machine to answer it, and running it confirmed both parts of the answer.
- Interactive 3.7, four programs with one meaning side by side, and Check 3.3 after it.

## The one structural change I would make

Move Section 3.7 (One relation, many questions) to directly after 3.5. The machine then first shows what backtracking is good for, append(X, Y, L) is understood before 3.6 measures it, and 3.6 (copying), 3.8 (lost answers) and 3.9 (other searches, which copy) follow one another without a break.

## Can I now...

- **Write such an engine in about forty lines: yes, with gaps I had to fill.** I typed the listing and added `copy`, `keyOf`, a printer and the reading of the answer (finding 8). My example: parent(tom,bob). parent(tom,liz). parent(bob,ann). grand(X,Z) :- parent(X,Y), parent(Y,Z). For ?- grand(tom,Q). I worked out by hand one answer, Q = ann, at head attempt 5, and the end of the search after attempt 10. The program did the same.
- **Say what it remembers at any moment, and why: yes.** In the same run, just after attempt 6 has bound Y_1 to liz: the goal list is parent(liz, Q). The trail holds X_1, Z_1, Y_1. There is one choice point: goals parent(tom, Y_1), parent(Y_1, Q), next clause 3, trail mark 2. The mark is 2 because X_1 and Z_1 were bound before the choice and must stay. The running program showed the same state. What I could not say from the text is why saving the goal list is cheap (finding 9).
- **Predict on which programs it will search forever: only for programs like path.** For edge(a,b). near(X,Y) :- near(Y,X). near(X,Y) :- edge(X,Y). and ?- near(b,Q). I predicted no answer and no end, and with the two near clauses exchanged Q = a again and again. Both were right. I also guessed that ?- append(X, [c], L). never stops, and it does not, but only by analogy with the last query of Interactive 3.6. The chapter gave me no way to see it from the clauses (finding 15).
