# Chapter 19, student reader report

I read the digest of Chapters 1, 2, 13, 14 and 15 and the whole of Chapter 12, and then this chapter in order. I worked all six exercises and three self-checks, and all printed answers are right. I typed the printed code with my own versions of the missing helpers. The traces of 19.1, 19.4 and 19.9 came out as printed, and so did the counts I could check (16 and 21 matches, 9 for `edge(d,a)`, 90, 100 and 200 on the chain). I could not check the dense graph, because its edges are not given.

## Findings

### 1. 19.3: "counting leaves a false row exactly when, after the deletion, no way back from the row ends at a given fact"
- Confusing or contradictory, severity high
- This is the sentence I took away as the rule for the promise "predict when counting proofs leaves a false row". I applied it to case 1 of Interactive 19.3, a chain a, b, c, d with `root(a)` withdrawn. No way back from d ends at a given fact, since it goes c, b, a and stops there. So the rule says that b, c and d stay by mistake. In fact counting removes all four and leaves nothing false. The paragraph before it speaks only of rows that are left when the counting has ended, but then I have to do the counting first and nothing is predicted. The circle comes only in the next sentence, as a remark.
- Smallest fix: put the circle into the rule. For instance: "Counting leaves a stored row by mistake exactly when no way back from it ends at a given fact, and some way back never ends because it runs into a circle. If every way back simply stops, at a key that is no root any more, the counts fall to 0 one after the other."

### 2. 19.6: "So far deletions and insertions went separate ways. Arithmetic can treat both alike."
- Missing motivation, severity high
- At the end of 19.5 I had a method that is right on circles and needs only one number per row. Then four sections of new machinery begin (weights, streams, a two-way table, two tables in code), and I did not know what was still wrong with heights. "Treat both alike" sounded like elegance. The answers come late and scattered: fewer units in 19.10 (28 against 52), and "There is no circle in this table" at the end of 19.9. Weights without recursion are the counts of 19.2, which had just failed, so I expected to be told early how the failure is avoided.
- Smallest fix: three sentences at the start of 19.6. Heights need a search for every lost match and again for every row taken out. Counts need no search but fail on circles. The next four sections repair the counts, by keeping one count for each round.

### 3. 19.8: "We want to store changes instead of these sets. In which direction?"
- Missing motivation, severity high
- The two reasons given (b and c found again, d new three times) are about repetition. They did not tell me why one direction would give a wrong result, and that is what matters after 19.2. The quoted remark that a single line can serve "either the updates or a loop, but not both" is not explained either. Only after 19.9 did I see it for myself: a number per row that ignores the rounds is proof counting, and a at round 1 and a at round 4 must not support each other. I also noticed only then that the round of a row is the height of 19.5, and that "every match uses entries of earlier rounds" is the same argument as "all rows are lower". The chapter never says so, although it would have carried me from 19.5 to 19.9.
- Smallest fix: before the table, one short paragraph: "If we keep one count for each row, a circle can support itself (§19.2). In §19.5 the height broke the circle. The round in which a row is found is such a height, so we keep the rounds apart."

### 4. 19.9: "The entries described above are in `known`. In `found`, the weights of all matches are added up for each round."
- Difficulty jump, severity high
- In 19.8 there was one table. Here there are two, and the second one arrives in one sentence between two code blocks, without a reason. Meanwhile I was also meeting versions used twice, a round 0 that the tables of 19.8 do not have, `newTable` and `lastRound` (never explained), and `at`, `touched`, `sumTo` and `addTo` (explained after the second block). I could not follow `nextVersion` on a first reading. The letter r did not help: the prose says "the round after r", `timeVersions` takes the round being computed, and `source` gets `r - 1` under the name r. The picture of Interactive 19.8, with its four blocks, made all of it clear, but it comes last, and it calls the second table "matches", not `found`.
- Smallest fix: before any code, say why two tables are needed ("a row counts once, but we must know how many matches it has left in each round, as in the step from 2 to 1 in §19.6"), and show the four blocks of Interactive 19.8 for the removal of `root(a)`. Then print the code. Use one name for the second table, and call the parameter of `source` `last` or `prev`.

### 5. 19.5: "In the last exercise all the work was wasted."
- Confusing, severity medium
- I went back to Exercise 19.3 to see how much heights save there. They save nothing. d has height 2, by a, so when b (also height 2) loses its match, d is not lower, and b and c are taken out and brought back. I count 5 matches and 5 searches, 10 units, which is what delete and rederive needs (7 + 3). On the six keys it is 9 units against 10. So the example that motivates the section is one on which its method does not help, and nobody says so.
- Smallest fix: add a sentence ("Heights keep d here, but b and c still go, because d is as high as b"), or motivate with the case of Exercise 19.4 (b), where nothing is taken out.

### 6. 19.10: "The method with heights needs 52 units, and the loop 28."
- Missing example, severity medium
- After this section I believed that heights are always better than delete and rederive. On the chain only delete and rederive and starting again are given. I ran the printed code for heights on the same deletion: 100 matches and 200 searches, 300 units, the worst of all. Each lost row is searched for twice, once before it is taken out and once after. The loop needs 100. Without these two numbers I could not have answered "which method, when?", and Exercise 19.6 does not ask about heights either.
- Smallest fix: give all five numbers for the chain next to the five for the dense graph (90, 200, 300, 100, 100), with one sentence on why heights search twice. Add heights to Exercise 19.6: 27 units in (a), 15 in (b).

### 7. 19.6: "The rule versions `delta, all` and `old, delta` cover them again."
- Confusing or contradictory, severity medium
- In `Shrinking` (19.2), `old` means the rows that are still there after the deletion, and `all` the rows before it. Here E is what was there before, and `all` is what is there after. Nothing says that the words have changed sides. I noticed it because Check 19.1 and this section treat the same situation, a match of `two` that loses both of its edges. There the match is found once. Here it occurs three times, with −1, +1 and −1. I thought that one of them had to be wrong.
- Smallest fix: one sentence after "the match has been taken away once": "In §19.2 `old` was what is left after the deletion, so this match was found only once. Here `old` is what was there before, and the signs do that work."

### 8. 19.7: "This always works: take the sums, apply Q to each, take the differences."
- Missing example and pacing, severity medium
- This is the only section on a new idea without a worked example on relations, a figure, an exercise or a check. The one example is on numbers, where the two operators undo each other, and it does not show the point, which is an operator replaced by a cheaper one. `delay`, `differences` and `sums` are printed as code and never used again. "The sums before one undo the differences after the previous one" is a chain of operations that I had to draw for myself. What I needed for 19.8 was only the last two paragraphs.
- Smallest fix: either cut it to one paragraph before 19.8 (the rounds are a stream, the updates are a stream, now we need both), or follow `two` through three moments with the changes going in and coming out.

### 9. 19.9: "So there are two joins in each round"
- Missing example, severity medium
- The text names two joins, `delta, all` and `old, delta`, the second one for changed signatures. But both updates of the printed run change only `root`, and so does the other update named under Interactive 19.8. Every line of the run after round 1 comes from the first join. So the join that makes this harder than Chapter 12, old entries of `trusted` with a new signature, is never seen at work. I also found no exercise for 19.8 or 19.9 other than the interactives and Check 19.3.
- Smallest fix: let one update change a signature, and mark each line of the run with its version. A small one: root a, signatures (a,b), (b,a), (b,c); then add (a,c) and remove (b,c). Both matches come from `old, delta`, and the entries are c +1 in round 2 and c −1 in round 3.

### 10. 19.1: "`wrap` puts every stored relation into a `Growing`, whose old rows are the rows stored so far"
- Unexplained code, severity medium
- `insert` returns nothing and stores nothing, so I looked for the place where `state.db` gets the new rows. In §12.8 `evaluate` took `growing.old` out at the end. It works here because `old` is the stored relation itself, not a copy, and `advance` changes it in place. That did not matter much in 19.1, but in 19.5 the method depends on it: `lowerMatch` reads `state.db` in the middle of `propagate` and must see the rows that are left at this moment. I had to work it out before I could believe the code.
- Smallest fix: one sentence in 19.1 ("`old` is the stored relation itself, so `state.db` is up to date when the loop ends") and a reminder in 19.5 ("`state.db` already lacks the rows taken out in earlier rounds").

### 11. 19.4: "back = gone.filter((fact) => matchFor(state, fact))"
- Across chapters, severity medium
- §12.1 says that a relation may have both facts and rules, and that its facts are the rows it starts with. I tried the facts `trusted(a)`, `root(a)`, `signs(a,b)`, `signs(b,a)`, withdrew `root(a)`, and lost `trusted(a)` and `trusted(b)`, although `trusted(a)` is a given fact. `matchFor` looks only at rules, and counting gives such a row no count for being given. Perhaps the site handles this, but the chapter does not say that it leaves the case out.
- Smallest fix: one sentence in 19.1: "In this chapter given facts belong only to input relations. For a relation with both, move the facts to an input relation and add a rule."

### 12. 19.4: "a row that `path` has won can end a match of `apart`"
- Order, severity low
- `apart` is not defined in this chapter. I suppose it is a rule of Chapter 15, but it is not in what I remember of that chapter, and the paragraph makes no sense without its body.
- Smallest fix: print the rule, or say it with `trusted`: a key is `rejected` if it is not trusted.

### 13. 19.10: "The loop keeps for every row its round, and the weight of its matches in each round in which it has some."
- Missing step, severity low
- I tried to get the 44 for the running graph. 16 rows, 16 rounds and 16 weights make 48. It is 44 if only the 12 derived rows have a round. "Every row" sent me the wrong way.
- Smallest fix: "for every derived row", and the sum for the first graph: 16 rows + 12 rounds + 16 weights.

### 14. 19.11: "If the answers of a goal are kept in a subgoal table (§16.1)"
- Across chapters and pacing, severity low
- The section is about tabled Prolog. A reader who came by the Datalog chapters has not met a subgoal table or a goal that is "asked again". There is no example, and it stands between the cost comparison and the API, so it interrupts both.
- Smallest fix: one sentence on what a subgoal table is, one two-table example (one table uses another, a fact changes, both are marked), and "you can skip this if you have not read Chapter 16".

### 15. 19.8, Interactive 19.7: "Fill in input versions 1 and 2."
- Unexplained figure, severity low
- The check box "fill in the table" at the right is not mentioned. I would take it for a mode in which I may start to fill in, but it seems to show the solution.
- Smallest fix: label it "show the solution".

## What worked

- 19.1: "It does not matter whether the last round has found this row or whether it has arrived from outside." One sentence turns Chapter 12 into incremental insertion.
- Interactive 19.2 lets me make the mistake of proof counting with my own hands, and Figure 19.1 shows it at a glance.
- The keys and signatures: one row for each node, so that a drawing of the graph is a drawing of the proofs.
- The complete printed run of delete and rederive, with "yes" and "no" for each search, and Exercise 19.4, which separates the two methods with one edge.
- 19.10 with one unit for all methods, and "To delete, one pays for what is lost. To start again, one pays for what is left."

## The one structural change I would make

Make the loop with weights the answer to the failure of 19.2, not a fresh start. Open 19.6 with what heights still cost, cut 19.7 to a paragraph, and begin 19.8 with "one count for each row fails on circles, so keep one count for each round, because the round is the height of 19.5". Then show the four blocks of Interactive 19.8 on the removal of `root(a)`, with both tables named, before any code of 19.9.

## Can I now...

- **Carry out a deletion by hand without a mistake?** Yes. Root a; signatures (a,b), (b,c), (c,b), (a,c); withdraw (a,b). Delete and rederive: b is out, then c, then c with (c,b) is lost too, 3 matches. Searches: b no, c yes, by a. Continue: c gives b, b gives c again, 2 matches. That is 7 units, and a, b, c are trusted. With heights 1, 2, 2: b goes, because c is as high as b; c stays, by a; b comes back by c with height 3. The code agrees.
- **Predict when counting proofs leaves a false row?** Yes, but only with my corrected rule (finding 1). Root a; (a,b), (b,c), (c,b), (c,d); withdraw (a,b). b and c support each other and d is behind them, so b, c and d stay by mistake. Without (c,b) nothing stays. The printed sentence gives the same answer for both, and that is wrong for the second.
- **Fill in the table with which a recursive evaluation keeps track of changes?** Yes. Root a; (a,b), (b,a), (b,c); then add (a,c) and remove (b,c). Known in version 0: a / a, b / a, b, c. In version 1: a / a, b, c / a, b, c. Entries of version 1: c +1 in round 2, c −1 in round 3. The code of 19.9 gives the same. I can fill in the table, but I could not have written `nextVersion` from the text alone.
- **Say when starting again is cheaper?** Mostly. Chain 1, 2, 3, 4; delete (2,3): 4 rows lost and 2 left, so delete and rederive takes 8 units, counting 4 and starting again 2. For heights (12 units here) the chapter gave me nothing to go on (finding 6).
