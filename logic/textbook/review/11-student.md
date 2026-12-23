# Chapter 11, student reader

I read before.txt, Chapter 8 and then Chapter 11 in order, with every picture. I worked every exercise and check. I re-ran the counts (120, 48, 25, 7, the queue trace, 52 steps, 66 and 672 values, 557 and 66 for 14 queens) with a small solver of my own, and they are all right. I typed the printed clauses for `freeze`, `dif`, `nat`, `step` and `one_of` into a small interpreter of my own.

## Findings

### 1. 11.8: "The query has two goals, and each one starts the queue once."
- Missing step and difficulty jump, severity high
- "The work by hand becomes a program", but the program has no beginning and no end. I never see what `X #< Y` does: how the propagator gets into Ps of X and of Y, that it is `less(X, 1, Y)`, and who calls `run`. The hook `fd` is only told in words, although `frozen`, `differ` and `among` were all printed. The words cover only a value ("tests that V is in D"). Exercise 11.2 has just taught me to ask what happens if the variable is bound to another variable, and here `X = Y` with two domains gets no answer. All this comes together with a three-part attribute, propagators as terms, and queues passed on as Q0, Q1, Q2. I could follow `keep` line by line, but I could not have written the solver.
- Fix: before `run`, print the clause for `X #< Y` (note the propagator at both variables, then `run([less(X, 1, Y)])`), and after `keep`, the two clauses of `fd`: V is a value, V is another variable. One sentence can say that Q0, Q1, Q2 are one queue at successive moments.

### 2. 11.4, Exercise 11.2: "one_of(X, L) :- put_attr(X, among, L)."
- Exercise problem (the printed answer is wrong), severity high
- The task is "X can only become an item of the list L". My own answer copied the three cases of `freeze`, printed just above. The printed answer has one case, and `put_attr` replaces what was there. So `?- one_of(X, [a,b]), one_of(X, [b,c]), X = c.` succeeds, although c is not in the first list (I ran it). With `X = red` in front, `put_attr` meets a value and not a variable. The answer takes care of two variables that meet, and misses the simpler case of the same variable twice.
- Fix: `one_of(X, L) :- among(L, X).` The three clauses of `among` already treat a value, an old attribute and a plain variable. With this change both queries come out right.

### 3. 11.3, Figure 11.1 and Interactive 11.2: "after put_attr(X, frozen, p)"
- Order, severity medium
- I met `frozen`, `p` and `q` in the figure and on the buttons without knowing what they are. I had been told that waiting goals "belong to the variable", but not how a goal becomes an attribute, or what is done with the attribute when X is bound. The answer ("The name of an attribute is also the name of a predicate", then `freeze` in four lines) comes at the end of 11.4, after the program `step`, its code, and the interruption. While reading `wake` I had to take `wokenGoals` on trust.
- Fix: move the passage from "Which goals does wokenGoals make?" to the end of Exercise 11.2 to the end of 11.3 (see the structural change). At the least, say before the figure that `frozen` is the attribute in which `freeze` keeps its goal, and that p and q stand for two goals.

### 4. 11.4: "woken goals run when the head has been unified, or when a built-in goal has succeeded, before the next instruction"
- Missing example, severity medium
- This is what the opening promises ("between which two instructions they run"), and it is the only place in the chapter without a printed run. Chapter 8 gave one for each new mechanism (8.2, 8.3, 8.5). The text explains the interruption after instruction 12 and stops there. The other half of the rule, a head that binds X, is in the same program (17 binds X to 4, and the goal wakes before 18), but only Interactive 11.3 shows it. Nothing on paper asks me to predict a place. I also did not see why `note(N, X)` is there until the registers were discussed.
- Fix: print the run in the style of §8.2: 12 binds X to 5; interruption before 13, kept: 13, the cut register, X3, X4; `small(5)` fails; 17 binds X to 4; interruption before 18, no registers kept; `small(4)` succeeds. Add a self-check with a head such as `p(7, Y) :- q(Y).`

### 5. 11.5: "unifies, reads the bindings from the trail, takes them back"
- Across chapters, contradictory, severity medium
- §6.8 and `isOld` in §8.4 say that a binding is noted only if the variable is older than the newest choice point, and `change` in 11.3 repeats this. I tried `?- dif(f(A, B), f(1, 2)).` with no choice point: nothing is noted, so E would be the empty list, and `dif` would fail. It cannot take the bindings back either.
- Fix: half a sentence, for example "during this unification every binding is noted, also those of young variables".

### 6. 11.5, Exercise 11.3 (a): "What is left after Y = a, and what after X = a?"
- Exercise problem, severity medium
- I read two separate cases, each starting from `dif([X, Y], [Y, a])`. After X = a alone the lists are [a, Y] and [Y, a], and Y = a is left. The answer says "After X = a they are equal, so this binding fails", which is right only if Y = a has been carried out before. I looked for my mistake for some time.
- Fix: "What is left after Y = a? And if X = a follows?"

### 7. 11.8: "revise for less is shorter and works in the same way."
- Exercise problem, missing example, severity medium
- The section on writing a solver has an interactive and a check, and in none of them do I write or change a propagator. This sentence is the natural exercise, so I tried it. I had H = D − C as the largest value for X and did not know what to give `keep` for the open side. I took X's own smallest value. In Check 11.3 this gives a range such as 5-3 at the end, and I do not know whether `common` returns the empty list for it. With the sum this never happens, so it is not quite "the same way".
- Fix: make it an exercise with the answer, and say that a range whose first number is the larger one is empty.

### 8. 11.11: "A guard, a test that must succeed, can stand before the body, followed by |."
- Missing motivation, exercise problem, severity medium
- A second language with its own notation, matching in place of unification, and rules that are never taken back, all on one page. The opening paragraph does not announce it, the key points do not mention it, and it has no check or exercise. No guard is shown, and then Interactive 11.9 sends me to "the program gcd, which has a guard", whose rules I have not seen. The reason given (writing a propagator for each new kind of constraint) does not match the example: `leq` removes no values from domains.
- Fix: print the rules of gcd with one step carried out, add one self-check on fitting (does `leq(X, X)` fit `leq(A, B)`, and what if A = B follows?), and name the section in the opening and in the key points. Or mark it as an outlook.

### 9. 11.3: "the trail needs two numbers, the old content and the place"
- Across chapters, severity low
- I come from the chapter on garbage collection (not in my pack). The trail now also holds old contents such as `STR 1`, which may be the only way to a term, and `woken` holds addresses. I asked myself whether the collector must know both. The chapter never mentions the collector.
- Fix: one sentence in 11.3 after the code of `undo`.

### 10. Opening: "The machine needs one change for that, at the place where a variable is bound."
- Contradictory, severity low
- I then counted `deref`, `bind`, two-number trail entries, `undo`, `step`, `wake` and `resume`. I kept asking which of them was the one change.
- Fix: "one new hook, where a variable is bound, a trail that remembers old values, and a call that no clause contains".

### 11. 11.3: "SICStus Prolog (Section 4.11) keeps a time stamp"
- Confusing, severity low
- I went back to §4.11 of this book, which is about the four ports. Only Further reading shows that a section of the paper by Carlsson and Mildner is meant.
- Fix: name the paper at this place.

### 12. 11.3, Interactive 11.2: "Before each one, say which entry the trail will get."
- Exercise problem, severity low
- For the button `put_attr(X, size, 3)` I could not say it. The text does not tell whether a second attribute goes to the front of the chain (cell 6 changes) or to its end (cell 4 changes).
- Fix: one clause after "terms of the form att(Name, Value, Rest)".

### 13. 11.5: "The terms are different for ever, and nothing has to wait."
- Missing step, severity low
- `dif` watches both sides when both are variables. In `dif([X, Y], [Y, a])`, X = b makes the terms different for ever, but the pair still hangs on Y. With the printed clauses my interpreter shows it as a residual goal. I did not know whether that is meant.
- Fix: one sentence in 11.6: a copy on the other variable stays until that variable is bound, or the printing leaves out what is already settled.

### 14. 11.5, Interactive 11.4: "A second attempt looks at the first place where the terms differ."
- Unexplained code, severity low
- The interactive asks for eight predictions about three versions, and only two of them are printed. For queries that begin with two bare variables I had to guess what "keeps the first difference" does.
- Fix: say after the code of `dif` that the second attempt is the same program with `watch(V, V, T), watch(T, V, T)` in place of `watch(V, X, Y), watch(T, X, Y)`. That also shows the whole difference in one line.

### 15. 11.8: "apart(X, C, Y) for X + C ≠ Y"
- Confusing, severity low
- `apart/2` of 11.1 waited for both values, this one acts as soon as one is known. And I had to find out for myself why waiting is enough here: as long as the other domain has two values, every value has a partner. 11.9 then uses this fact without having stated it.
- Fix: another name (`differs`, `noteq`), and this reason in half a sentence.

## What worked

- 11.1 and 11.2: one small problem, three counts (120, 48, 7 against 25), and a hand run that shows both the wake-ups and the way back.
- The false attempts before the right one: the test after the cut in 11.4, and `dif1` and "too strict" in 11.5. "What would make the two terms equal?" is the best moment of the chapter.
- 11.7: the table by hand first, then Interactive 11.5, and only then the queue; the trace in 11.8 is the same example and says why it has more lines.
- 11.9: two colours on a triangle. I saw at once what propagation cannot see, and X = 3 shows it again where solutions exist.
- 11.10 admits that fewer values can mean more work, and has numbers for both.

## The one structural change I would make

Separate what runs from when it runs. Let 11.3 end with the rule "an attribute's name is a predicate", the four lines of `freeze` and `frozen`, and Exercise 11.2. The reader then knows what `frozen`, p and q in Figure 11.1 are, and has a complete `freeze` that lacks only the moment. 11.4 can then be about one question, between which two instructions, with a printed run and a check of its own.

## Can I now...

- **Say which waiting goals a binding wakes and between which two instructions they run?** Yes, after some work with Interactive 11.3. Mine: `p(7, Y) :- q(Y).` and `?- freeze(X, X > 3), p(X, Y).` The code is `get_constant 7, A1`, `get_variable A1, A2`, `execute q/1`. The first instruction binds X, but the second still belongs to the head, so `7 > 3` runs before `execute`. Kept are the place, the cut register and A1.
- **Remove impossible values by hand until nothing changes?** Yes. X in 2..6, Y in 1..4, Z in 1..6, with X #< Y and X + Y #= Z. The order leaves X in 2..3 and Y in 3..4. The sum leaves Z in 5..6. A second look at both removes nothing. My program agrees.
- **Tell what this cannot find out, so that a search has to finish the job?** Yes. In the same example X = 3 stays: it has the partner 4 under the order, and 3 + 3 = 6 under the sum. But Y = 4 gives 7, so no solution has X = 3. Labelling fails at once for 3 and leaves (2, 3, 5) and (2, 4, 6) for X = 2. And X #= Y with X #\= Y on 1..2 removes nothing and has no solution.
- **Build the three things that the opening names?** Goals that wait: yes. `dif`: yes, except for finding 5. The solver: not from the text alone, because of finding 1.
