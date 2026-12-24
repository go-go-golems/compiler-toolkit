# Chapter 15, student reader

Read after the digest of Chapters 1, 2 and 13 and the full Chapter 12. I worked all exercises, self-checks and the visible states of the interactives, and rebuilt the printed code (Chapter 12's evaluator, `complete`, `absent`, `Cells`) in a scratch file. The runs in 15.7 and 15.9, the win tables, the stable models and the heights all came out as printed. The only printed answer I disagree with is that of Exercise 15.3 (finding 11).

### 1. 15.1: "The evaluator of Chapter 12 lets us replace its join (§12.11), and this is the new one"
- Confusing or contradictory / across chapters, medium
- §12.11 taught me that a replacement join is called as `join(body, sources)`. The function printed here is `complete(rule, sources, join)`: it takes the whole rule, not the body, and wants another join as its third argument. I put it into `seminaive(program, { join: complete })` in my head, then in a file, and it fails at once (`rule.body` of a body is undefined). So it is not "the new join" but something wrapped around the old one, and I could not see who calls it, or where `rule` comes from if the engine hands over only a body.
- Smallest fix: say "the new join is built around the old one" and print the line that connects them (how the replacement for `join(body, sources)` finds the rule and calls `complete`). The same sentence would explain `seams(program, { assumed })` in 15.4, a name that is used once and never explained.

### 2. 15.1: "every variable of the head and of each negated goal must occur in a goal without \+"
- Exercise problem (not practised), low
- This is a new rule that I need for every program I write, and nothing asks me to use it. §12.2 had a drill and a check for the weaker condition. I was also unsure whether `X` in `alone(X) :- \+ knows(X,_).` is refused because of the head or because of the goal.
- Smallest fix: one short self-check with three rules, one of them unsafe only because of a variable in the negated goal.

### 3. 15.3: "if (growing.length && TOTALS[rule.head.merge])"
- Order, low
- Two of the three tests in `objection` use things that do not exist yet: `TOTALS`, `rule.head.merge`, `unsteady`. The text says they belong to 15.6 and 15.10, but I had already spent time on them. When 15.10 finally describes the third test, it does not name `unsteady`, so I had to search backwards to connect the two.
- Smallest fix: print only the negation test here, and add the other two lines in 15.6 and 15.10, where they are explained.

### 4. 15.4: "On the right a and b stay between them, however long we go on."
- Missing step or example, medium
- I was promised that I can do this by hand, but no sentence says when I may stop. The table stops at step 4, the left half of Figure 15.1 shows five steps for the same board, the right half stops after three, and Interactive 15.4 counts four for that right board. After three steps on the right I had possible {a,b,c}, sure {c}, possible {a,b,c}, and only after doing step 4 (sure {c} again) could I see that nothing will change. The rule is there only in the code (`sizeOf(more) === sizeOf(sure)`). The names do not help either: the same thing is "undefined" in the text, "open" in the figure, "may still win" in the interactive and "undecided" in the code of 15.5.
- Smallest fix: one sentence after the table, "Stop when a sure step repeats the sure step before it; what is possible and not sure then is undefined", add step 4 to the right half of the figure, and write "undefined" in the figure's result row.

### 5. 15.5: "There is another way to deal with a cycle through \+."
- Missing motivation, medium
- I had just learned a method that gives an answer for every program, so I did not see why I should want a second one that can give two answers or none. The use appears only later, in one sentence about answer-set programming ("a program describes what a solution must look like"), and there is no example of such a program. All examples are still the game, where a stable model solves nothing for me. Then come grounding, a two-step architecture explained in the order second step, first step, and a listing. Nothing later in the chapter uses any of it.
- Smallest fix: open the section with a three-line choice program where several models are wanted, for example `in(X) :- item(X), \+ out(X).  out(X) :- item(X), \+ in(X).`, where each stable model is one selection. Cut the grounding part to a few sentences, or mark it as an aside.

### 6. 15.6: "Now ask our question."
- Confusing, low
- I did not know which question. It is the one from the chapter's opening ("can a new fact take a conclusion away?"), which was last asked in 15.2. Game, bounds, guesses and grounders lie in between.
- Smallest fix: repeat the question here in full.

### 7. 15.6: "For each X, the rule counts its matches."
- Missing step, medium
- I know now what `count` means and where it must stand, but not how the engine computes it. Everything else in the chapter has its code. Here the engine only gets a refusal (`TOTALS`), and later `MERGES` explicitly leaves `count` out. With Chapter 12's evaluator in my head I had a real problem: `build` makes one row per match and a relation is a set, so where are the matches of a group collected, and when is the row `reach(a,4)` written? I could not extend my own copy of the evaluator to run the first program of this section.
- Smallest fix: three or four lines of code, or two sentences: the rule runs once, in a round of its own, its matches are collected under the other columns, and one row per group is written at the end.

### 8. 15.8: "When another number is found, the answer becomes many and stays so."
- Confusing or contradictory, medium
- 15.7 gave me a clear test for "says more": the new row still implies the old one, as "at most 3" implies "at most 5". I applied it to the third order and it failed. "Many" does not imply "it is 1", it contradicts it, and as an answer it tells me less, not more. Still it stands on top. The figure's caption repeats "a line leads up to a value that says more". I could learn the merge table, but I no longer trusted my reading of the order, and I needed it again for `same` in Interactive 15.8.
- Smallest fix: give the reading in which it works. For instance, read a value as a report of what has been seen: "1" is "1 has been seen", and "many" is "several numbers have been seen, no matter which".

### 9. 15.8, Check 15.2: "Which of these operations is the merge of a semilattice?"
- Missing step, medium
- A semilattice was defined by an order: first an order, then its merge. The text shows that every merge obeys three laws. The check goes the other way: it gives me only an operation and asks whether there is an order behind it. I could rule out two answers with the laws, but nothing tells me that an operation that obeys them is always a merge, or which order belongs to "longest common beginning". The missing link is that y says at least as much as x exactly when merge(x,y) is y. The same unstated link is the whole content of `has` in 15.9 (`this.merge(best, last(row)) === best`), where I met it unprepared a second time.
- Smallest fix: one sentence after the three laws: "The other direction holds too. If an operation obeys the three laws, call y above x when merge(x,y) is y; this is a partial order, and the operation is its merge." And say in the feedback that a shorter beginning stands higher.

### 10. 15.9: "(If not, advance is moving a delta row to old, and the row is only stored.)"
- Difficulty jump, medium
- `Cells` is the hardest listing of the chapter. `add` does two different jobs, `best` is shared by three objects while `rows` is not, and the second job is explained in one pair of brackets. The run that follows shows only new values, never the three parts. I had to make this table for the key c myself before `mine` and the shared `best` made sense:

  | | best | old | delta | next |
  |---|---|---|---|---|
  | end of round 1 | 5 | | | 5 |
  | start of round 2 | 5 | | 5 | |
  | end of round 2 | 3 | | 5 | 3 |
  | start of round 3 | 3 | 5 | 3 | |
  | start of round 4 | 3 | 3 | | |

- Smallest fix: print such a table for c. Chapter 12 had Figure 12.3 for the same purpose. The row "end of round 2" also shows why d is computed from 5 although 3 is known already.

### 11. 15.9, Exercise 15.3: "Which length is computed from a value that is improved later?"
- Exercise problem, medium
- I found two. d 5 is computed from b 4, which improves to 3 (round 2). a 6 is computed from d 5, which improves to 4 (round 3). The answer names only the first and even mentions the 6 without saying that it is the same case. The question also says "later", and the answer says "in the same round". I thought I had misunderstood the notion.
- Smallest fix: ask "Which lengths are computed from a value that is not final?" and name both in the answer, or ask only for lengths that enter a delta, which leaves the 5 alone.

### 12. 15.10: "The result depends on the order again, so the engine refuses the program."
- Confusing, medium
- The club is the example for condition 1, "the aggregate merges values of a semilattice". But what goes wrong is the test `N < 3`, which holds for a small count and fails for a larger one. That is exactly condition 2, explained in the next paragraph with `C > 4`. So after the club I believed that counts are refused because of such tests. A page later the text says that a test in the other direction ("whether a count has reached a certain number") would be fine for a growing count, and then I could not say what condition 1 is for.
- Smallest fix: show condition 1 with a failure of its own. The fact from 15.8 is enough: a sum inside a cycle, where the same amount is found twice and added twice. Keep the club as an example that breaks both conditions, or move it to condition 2.

### 13. 15.10, Interactive 15.8: "wide(Y, max(min(C,W))) :- wide(X,C), pipe(X,Y,W)."
- Exercise problem, medium
- The first of the eight cases has one aggregate inside another, as far as I knew: `min` had only ever been a name for a merging column. That `min(C,W)` with two arguments is ordinary arithmetic is said nowhere before. The first hint is `max(H1,H2)+1` in 15.11, after the drill. Also, `max` as a merging column has never been run or read out: for `max` "says more" means larger, so all directions of condition 2 turn round, and the text works out only the direction for `min`.
- Smallest fix: before the drill, one sentence that `min(A,B)` and `max(A,B)` may be used in the arithmetic, and one worked rule with `max` as the column (Exercise 15.4 (a) would do as an example in the text).

### 14. 15.11: "A run gives thousands of rows, and one of them is a surprise."
- Missing motivation, low
- The opening paragraph does not announce this topic. When I came to it I had just seen a table that sums up "every kind of rule", with a check and an exercise, and thought the chapter was over. The section is worth having, and it is a good second use of a merging column.
- Smallest fix: half a sentence in the opening paragraph, and a first sentence here such as "The merging column has a second use".

### 15. 15.11: "Matching the head with the row fills in its variables."
- Unexplained code, low
- I followed `explain` by hand for path(a,d). `match(rule.head, noted, {})` compares the head `path(X,Y, min(H+1))` with the row (a,d,3). X and Y are clear. For the last argument `match` as printed in §12.4 knows only a variable or a value, and `min(H+1)` is neither. I could not tell whether H becomes 2 here, or is left open and only limited by `lower`.
- Smallest fix: one sentence on how an argument such as C+W is stored in a head (it is also missing in 15.7, where "calculate computes the sum"), and what `match` does with it.

### 16. 15.11: "path(a,b) follows from path(a,a) and edge(a,b)"
- Confusing, low
- This paragraph follows Interactive 15.9 without a word of introduction. The interactive has just shown path(a,b) with height 1, from one edge, so I first read the sentence as a mistake. It describes what one gets with the heights switched off.
- Smallest fix: begin with "Without the heights, this can happen:".

## What worked
- 15.1: applying rule 3 too early myself, and then the two printed runs side by side. The need for an order was clear before the word stratification appeared.
- The lamp in 15.2: two closed sets whose intersection is not closed. It uses exactly what Chapter 1 proved.
- 15.7: the rounds of `len` that never end, and the new reading "at most 5". This is the best idea of the chapter, and it comes at the moment it is needed.
- The run of `dist` in 15.9 with "better than 5" and "no better than 0", and the remark that the 6 was not a mistake.
- The table at the end of 15.10, which answers the question of the opening paragraph for every kind of rule.

## The one structural change I would make
Put the run of `dist` before the theory. After 15.7, let `min` into the recursive rule at once: the two clauses, the four rounds, "Follow the place c", Interactive 15.7. Then ask what was needed of `min` for this to work, and let 15.8 answer it: improved values say more (the order), repetition and order of arrival do not matter (the three laws), merge and semilattice as the names. Then the `Cells` listing, whose `has` is the link between order and merge, and then 15.10. At present 15.8 brings three axioms, three orders, four terms and three laws between the problem and its solution, and I read them without knowing which of them the solution would need.

## Can I now...
- **Find the order in which a program with negation has to be evaluated, or say why there is none?** Yes. `busy(X) :- meets(X,_).  free(X) :- person(X), \+ busy(X).  ask(X) :- boss(X), \+ free(X).` has meets, person, boss and busy on layer 0, free on 1, ask on 2. If I add `busy(X) :- helps(X,Y), free(Y).`, the arrows go free, busy, free, and the one from busy to free is negated, so free would have to be above itself: no order.
- **Work out by hand what a rule means that negates itself?** Yes, once I had found the stopping rule in the code. Board with (p,q), (q,p), (r,p), (r,s): possible p, q, r; sure r; possible p, q, r; sure r again, so stop. r is won, s is lost, p and q are undefined. The stable models are {p,r} and {q,r}, and both contain r and not s. A program confirmed this.
- **Decide whether a minimum or a count may stand in a recursive rule?** For a minimum, yes. `cost(Y, min(C+P)) :- cost(X,C), road(X,Y,P), C < 100.` is accepted, since a smaller C keeps the test true and gives a smaller sum, and it ends if no price is negative. With `C > 10` it is refused. For a count I can give the engine's verdict (always refused inside a recursion, as in `rank(X, count(Y)) :- beats(X,Y), rank(Y,N), N < 2.`), but because of finding 12 I cannot explain well which of the two conditions is the reason when there is no such test.
- **(From the opening) let a rule count rows?** I can write and read such a rule, and I can name the trap of counting matches instead of values. I could not build it into the engine (finding 7).
