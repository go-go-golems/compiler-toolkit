# Student review of Chapter 12, Bottom-up evaluation

Read as someone with Chapter 1 in full and Chapter 2 in summary behind me, and nothing of Chapters 3 to 11. I worked every exercise and self-check, and I ran the printed code with a small parser and `load` of my own. All printed counts I tested came out as stated (40, 136, 16, 34, 52, 72, 43 matches with 17 and 45 joins, 66, 231, 572, 656, 190, 1,159). The one printed answer I dispute is in finding 1.

I know Chapter 2 only from its summary, so I could not check whether `route/3` and the `nat` example of §12.1 were really met there.

## Findings

### 1. §12.1, Exercise 12.1: "there are at most 259 rounds"
- Across chapters / exercise problem, medium
- I got 260. The only way of counting rounds I know at this point is that of §1.3, where round 1 adds the program's facts. So one round adds the flight rows, up to 258 rounds add a derived row each, and one last round adds nothing. The printed reason, that every round but the last adds at least one of the 258 derived rows, is not true of that first round. Only in §12.5 do I read that "the rounds therefore start one step later than in Chapter 1". I thought I had misunderstood the bound.
- Smallest fix: say in the exercise or in §12.1 that the facts are now there before round 1. Or ask only for the number of rows, and for the rounds after §12.5.

### 2. §12.5 to §12.9: "They take 136 row tests, where Chapter 1 needed 420 rule checks"
- Missing step / missing motivation, medium
- §12.3 gives me two units and says "we will need both". After §12.5 the row test disappears from the counts. I had 420 for Chapter 1 and 136 for naive evaluation, and waited for the third number, which never came. Semi-naive evaluation is reported in rule matches only.
- This hurts in §12.9. Components change nothing in the unit I have learned (43 matches either way), so the section seems to save nothing. The saving is then given in a third unit, "joins", introduced in the sentence before the trace. The 45 for a single loop is stated without saying where it comes from (5 joins in round 1, then 5 in each of 8 rounds).
- Smallest fix: give the row tests in both places. I measured 64 for the run of §12.6, and 292 with components against 352 in a single loop. Add half a sentence on how 45 comes about.

### 3. §12.7: "Three blocks do not need three joins."
- Difficulty jump, medium
- Up to here the section goes in small steps: a tempting mistake, a lost row, a table of four cases, a square with blocks. Then one paragraph merges two blocks into one join, generalises from two goals to any number, adds goals that do not grow, and is followed by code with nested arrow functions and a nested conditional. I could follow each word, but I had to draw the square again to see that "delta, all" is its whole lower half and "old, delta" its upper right block. "Everything else takes all rows" covers two different cases, growing goals after the delta goal and goals that do not grow, and I noticed that only from the output for the build tool.
- Smallest fix: name the two versions on the square of Interactive 12.5 before the general rule ("the lower half is delta, all; the upper right block is old, delta"), and say that "everything else" means those two cases.

### 4. §12.7 and §12.8: "For the second path rule, versions returns ['delta', 'all'] and ['old', 'delta']."
- Missing example / exercise problem, medium
- The opening promises that I can run the engine by hand. Everything I run by hand (the trace in §12.6, Interactive 12.4, Check 12.2, Exercise 12.3) has one recursive goal. Once there are versions, which is the harder half of the chapter, I never use them myself. Exercise 12.4 asks me to write versions down, not to run them, and Interactive 12.7 plays the run for me. There is no printed trace to compare with, as there was in §12.6.
- Also, the promise to "say which answers get lost" is only practised backwards: Interactive 12.6 goes from the lost targets to the mistake, never from the mistake to the lost targets.
- Smallest fix: one exercise on the build program, which is already there. (a) For each target, which version finds it, and in which round? (lib, app and pack by the first version in rounds 2, 3 and 4; test and release by the second in rounds 3 and 5.) (b) Which targets are never built if new A with old B is left out? (app, and therefore pack and release.)

### 5. §12.8: "const standard = { join, versions, components, relation: newRelation };"
- Difficulty jump / missing motivation, medium
- This is the listing the chapter has been building towards, and about half of what I had to decode was not semi-naive evaluation. `use`, `parts`, `standard` and `newRelation` are there for later chapters, and I learn that two paragraphs after the listing. `components` comes with a request to pretend. `load` suddenly has a second argument, and `newRelation` is never shown or explained. The loop itself (every rule once on everything, then advance and match all versions until nothing grew) is simple, and I found it only on the second reading.
- Smallest fix: print `seminaive(program)` first for one group of relations, with `join` and `versions` called directly. Let §12.9 add the outer loop over components, where it is motivated, and show the replaceable parts in §12.11, which explains them anyway.

### 6. §12.9: "draw the dependency graph: a node for every relation, and an arrow from q to p"
- Order / unexplained idea, medium
- I am told to draw a graph, but I do not see one until after the definition of "rests on", the definition of a component, the argument that arrows between components go one way, the table of lists, the argument about sizes, the listing and the trace. When Interactive 12.8 finally shows it, with a dashed box around odd and even, the definitions are obvious. Without it I read "a largest possible group of relations of which each rests on all the others" three times. The arrow direction (from the used relation to the user) is also easy to get the wrong way round in words alone.
- Smallest fix: move Interactive 12.8 up to directly after the sentence "We say component for short. odd and even form one." The list of what each relation rests on, the sizes and the code can then refer to it.

### 7. §12.2: "An engine that takes its values from rows has a further problem"
- Order, low
- The first reason against the rule (colour(red) changes the answer) convinced me. The second depends on how an engine matches rows, which is §12.3. In the same section `unsafe` uses `goal.args`, `t.var` and `rule.head` before the paragraph below it says how rules are stored, so I read the code twice.
- Smallest fix: put the example object `{ rel: 'edge', args: [...] }` before the listing, and hint that the next section takes values from rows.

### 8. §12.4: "The star makes it a generator function: yield delivers one result"
- Missing step, low
- `yield` is explained but not `yield*`, and that is the line that makes `join` work: it passes on every result of the call for the remaining goals. I could not follow the recursion by hand until I looked it up. It returns in `Both`.
- Smallest fix: one clause, "yield* hands on all results of the inner call, one after another".

### 9. §12.7, Exercise 12.4 (c): "make 52 rule matches instead of 40"
- Order / confusing, low
- The only 40 I had seen was the total of naive evaluation on the other path program, so I read this as "worse than naive". That the two-goal program needs 40 by itself, and that the two numbers agree by coincidence, comes in §12.8. Interactive 12.7 then shows "16 / 52" on its step counter, where 52 is something else again.
- Smallest fix: "instead of the 40 that this program needs with old (§12.8 counts them)". Or move the coincidence remark up to here.

### 10. §12.9, trace: "round 8   1 join   12 matches   new: 12 rows"
- Confusing, low
- §12.5 says that a last round which finds nothing is needed, and odd and even have their round 7 for this. For both and loop there is no such round, and I wondered whether it was forgotten. When I followed the code, `advance` returned true after round 8 and the loop went round once more with no versions to match.
- Smallest fix: one sentence, "a component whose rules have no growing goal is finished after one round, because it has no versions".

### 11. §12.10: "with 1,159 rule matches instead of 190"
- Missing step / no exercise, low
- The idea of the section, which is also the last key point, is that I can predict the number of matches by counting instances whose body holds. The numbers are only stated, no exercise asks for them, and I had to work out for myself that a chain gives one match per edge and one per choice of start, middle and end.
- Smallest fix: a short exercise: count the matches of both rules on a chain of five nodes. (10 and 14: with two path goals, 4 for the edges and 10 for the choices of three nodes in order.)

### 12. §12.3 and §12.7: "On the path program, one mixed block is enough, whichever it is."
- Exercise problem, low
- Interactive 12.5 ends with the question "Is one enough to find all twelve rows?", and this sentence, directly below, answers it. The same happens after Interactive 12.2 ("When does matching stop being the better method?" and then "On a small graph where nearly everything is connected with everything, it does not"). I had read the answers before I had touched a control.
- Smallest fix: let the text start with something else first, or ask in the caption for what the text does not give, such as the number of edges per node at which matching begins to lose for n = 8, and why.

## What worked
- Trying delta with delta first, watching the run stop at 8 of 12, and then asking what happened to path(a,d). I will not forget why old rows are needed.
- The sentence in §12.6 that a really new match uses at least one row from the last round, derived before any algorithm is given.
- Figure 12.2: naive and semi-naive evaluation side by side, one line per instance. It explains the whole chapter at a glance. Figure 12.3 does the same for old, delta and next.
- The build tool program, where every one of the three combinations is needed exactly when the text says so, and the puzzle of Interactive 12.6, which I could solve by reasoning alone.
- Exercise 12.5, which made me understand each test in `add` by taking it away.

## The one structural change I would make
Split the main listing of §12.8 in two. First show `seminaive` for a single group of relations, without `use`, `parts` and `components`, followed by a hand run of the build program with its two versions. Then open §12.9 with the picture of the dependency graph, and add the loop over components to the listing there, where the reader has just seen why it is needed. The replaceable parts wait for §12.11.

## Can I now...

**Run it by hand on a small program: yes, though for two recursive goals I had to make up my own practice.** Edges (x,y), (y,z), (z,y), with path(X,Y) :- path(X,Z), path(Z,Y).
- Round 1: 3 matches, delta xy, yz, zy.
- Round 2, delta/all: xy+yz = xz, yz+zy = yy, zy+yz = zz. The version old/delta finds nothing, since old is empty. 3 matches, delta xz, yy, zz.
- Round 3, delta/all: xz+zy, xz+zz, yy+yz, yy+yy, zz+zy, zz+zz. Then old/delta: xy+yy, yz+zz, zy+yy. 9 matches, nothing new, stop.
- 6 rows and 15 matches. Count to check: 3 edges, and 3 starts × 2 middles × 2 ends = 12 instances of rule 2. The printed code gives the same.

**Say which answers get lost when old and new rows are combined wrongly: yes.** Sources a and b; needs(c,a,b), needs(d,a,c), needs(e,c,d), needs(f,c,a). Leave out old A with new B. c is found in round 2 (new, new). f needs c (new) and a (old), so it is found in round 3. d needs a (old) and c (new), so it is never built, and e is lost with it because it needs d. The faulty run gives a, b, c, f, as I predicted.

**Find the order in which the relations of a larger program have to be evaluated: yes.** p :- q, e. q :- p. q :- e. r :- s. s :- r, q. s :- e. t :- r, p. (e is input.) The lists: p {p,q}, q {p,q}, r {r,s,p,q}, s {r,s,p,q}, t {t,r,s,p,q}, of sizes 2, 2, 4, 4, 5. So first p with q in one loop, then r with s, then t. `components` agrees.
