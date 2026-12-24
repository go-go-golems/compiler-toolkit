# Student report on Chapter 20

I read before.txt and Chapter 14, then Chapter 20 from top to bottom with every picture. I worked all exercises and self-checks. Every printed answer is right, except for the mismatch in finding 11. I typed the printed `Table`, `Store`, `rebuild` and `flatten` into a scratch file. They run, and they give the printed trace for three and five, the class and node counts for four letters, and the figures of Interactive 20.3.

15 findings: 1 high, 6 medium, 8 low.

### 1. §20.1: "so there is a path from c on to b. The old rule does not find it"
- Confusing or contradictory (it is also the motivating example of the chapter), high
- I checked it on the running graph. The old rule does find path(c,b), through edge(c,a) and edge(a,b). Without any equality the path rules give 12 rows, and with `same` and the extra rule they give the same 12. So the extra rule adds nothing, and I could not see what the second cost buys. What is really missing is everything that starts at d, such as path(d,b). The printed rules do not find that either, because the first goal `edge(X,Y)` would need `same` for X too. "Every variable that two goals share" does not cover this case.
- Smallest fix: use a fact that the old rules miss. Either say that path(d,b) is missing and print the rule that gets it, `path(X,Y) :- same(X,W), edge(W,Y).`, or choose a graph without the edge from c to a. Then 12 against 9 rows in §20.2 has to be counted again.

### 2. §20.2: "makes 44 rule matches and stores 12 rows of path"
- Missing step, low
- I tried to reproduce 44, as I could in §20.1, and got 39: 17 for `same` and 22 for `path`. Adding the five given facts makes 44, but then the count after the merge should be 15, not 12. The two numbers seem to count different things.
- Smallest fix: count both sides in the same way, and give the sum once (for example 17 + 22 against 3 + 9).

### 3. §20.5, Figure 20.2: "An arrow leads from a node to a class that it uses, if this class has only a number."
- Unexplained figure, medium
- Three things stopped me. (a) The class named `1` looks like a class with only a number, and a*1 uses it, but there is no arrow. "Number" means #7 in one sentence and the constant 1 in the next. The same happens with "a number goes before a name" (§20.3) and "true if the class has only a number" (§20.8). (b) `a` and `1` are drawn as nodes. But §20.3 defined a node as a function applied to classes, and Interactive 20.5 counts only 2 nodes for (a*2)/2. (c) Three nodes are light grey (1, a+a, 2/c). The caption speaks only of "filled nodes", and I first took the grey ones for part of the cheapest term.
- Smallest fix: always say "class number" for #7, and "constant" for 1 and a. Say in one sentence that the drawing shows a constant in its class although it is no node. Explain the grey, or remove it.

### 4. §20.3: "a relation such as edge | all columns | none: the row is there already"
- Unexplained code, low
- I followed `put` with edge(a,b) inserted twice. The key is known, so the code calls `this.merge`, and with "none" that is an error. The listings also contain names with no use yet: `changed` is filled here and deleted from in §20.4, but explained only in §20.7. There `store.changed` and `store.size` appear, which the printed class `Store` does not have.
- Smallest fix: write "either one, they are equal" instead of "none", and add "(for §20.7)" to the comment on `changed`.

### 5. §20.5: "round 4  2 matches, nothing new"
- Order, low
- I looked for the matches of round 4 by hand and found four: a*2, #1/2, 2/2 and a*1. Round 3 has the same problem. Only two sections later do I learn that a match must use a changed row, which gives 2.
- Smallest fix: write "nothing new" without the count, or add "(only matches with a changed row are made, §20.7)".

### 6. §20.7: "In X -> X*1 nothing is marked"
- Missing step, and across chapters, medium
- §20.6 has just told me that a pattern is a rule body and that its matches are a join. The pattern X has no function, so `flatten` returns no goals at all. What is joined, and what is X? By §12.2 a rule with an empty body and X in its head is not even safe. The text steps around this with "If #1 is the class of f(a)". The same kind of rule returns twice in Check 20.3, and there I had to guess that X runs over all classes.
- Smallest fix: one sentence in §20.6 or here: "A left side that is only a variable fits every class (constants too, or not)". Say how the engine finds them.

### 7. §20.7: "Can it take the place of a variable, so that the next new class is made from it, and so on?"
- Missing example, medium
- This is the hard step of the test and a promise of the opening. But it is worked only once, with the answer yes, and even there only X*2 is called marked, while Y/2 is a marked term too. The case "marked, with a variable, and still harmless" has no example, and Interactive 20.7 then asks exactly for that. The obvious candidate is rule 2 of §20.5, which I have used for two sections. The promise also speaks of a set of rules. The only pair of rules in the section (order and grouping of sums) is said to end, but the three steps are not applied to it. By my reading they would say "never ends", since Y+Z is marked and can take the place of X. I tried f(g(X)) -> g(f(X)) myself. A new class does take the place of X and makes another one, yet every run I made ended. So "and so on" is where I got stuck.
- Smallest fix: after the example that never ends, work through (X*Y)/Z -> X*(Y/Z): Y/Z is marked, but the new class never comes into the place of Y or Z, which are always old classes, so only finitely many are made. Then say in one sentence why the pair for sums ends: every class is a sum of some of the letters.

### 8. §20.9: "the goal f(A,B) = T asks the table of f"
- Missing example, medium
- This half sentence is all I get on equations in a body. None of the programs in the section uses one, since all four rules of the analysis have equations only in the head. Exercise 20.6 (a) then asks me to write two rules with two such goals that share T. I managed it only by going back to the P, Q, R goals of §20.6. The clause form `s = t :- …` is also shown first with nested terms on both sides.
- Smallest fix: print one small rule with an equation in its body before the analysis, with one match. For example, for a rule that says a quotient is equal to 1 when both arguments are the same: `T = 1 :- X/X = T.`

### 9. §20.9: "The rest is done by congruence"
- Difficulty jump, medium
- Four new rules, a new analysis and nested terms in heads arrive together, and then I see only the final rows, "among others". There #1 and #3 appear, with no word on where #2 went. All earlier sections had a table of steps. I made one for the eight statements. It showed me that no field conflict happens in this example: field(#1,next) is only rewritten once, and head and item are united by statement 5 directly. So the main point, "their fields have the same key, and the contents of the fields are united", is claimed but never seen.
- Smallest fix: a table with one line for each statement (the equation, the classes united, the rows after it), and one more statement that makes two rows field(…,next) meet, for example a store into item.next.

### 10. §20.9: "Rules over relations and equations can stand in one program."
- Pacing, medium
- The section holds five things: the four clause forms, points-to with classes, a comparison of three programs, merging columns, and why there is no negation. The second program of the comparison is only described, not shown, so I could not check its 196 rows. After three pages on points-to, the return to `dist` reads like an afterthought, although it is the nicest proof that one `put` serves everything (I had been waiting for it since §20.3).
- Smallest fix: move the `dist` example to the front, as the first program with an equation, and give the analysis a section of its own.

### 11. Exercise 20.6: "Which steps of §2.3 are these rules, and which step is missing?"
- Exercise problem, low
- The question needs the names of the steps from Chapter 2, and "pair 2 of the table", eighteen chapters back. It asks for one missing step, and the answer gives two, clash and cycle. I stopped at the first.
- Smallest fix: list the names in the question (split, substitute, swap, drop, clash, cycle), and ask which two are missing.

### 12. Opening: "No rule could conclude that they mean the same."
- Across chapters, contradictory, low
- §14.7 had just such a rule: `same(P,Q) :- pts(P,O), pts(Q,O).` And §20.1 begins with "The rules we have can express this."
- Smallest fix: "A rule could say so in a relation of its own, but no other rule took notice."

### 13. §20.6: "Here is an example in which only one pair fits"
- Missing example, low
- The table gives three columns of numbers for a store that I am not shown. I could explain 111 as 1 + 10 + 100, but had to guess the rows behind 23.
- Smallest fix: name the products, for example x1*y1 to xn*yn in one class and the same number with only one common factor in the other.

### 14. §20.3: "The parameter env gives the classes of the variables in a term. It is needed when rules add terms."
- Difficulty jump, low
- Up to here I had tables, class numbers, e-class, e-node, functional dependency, key, merge, two listings, and `stale`. None of the examples has a variable or a stale row, so `env` and `stale` were two open questions while I was still learning what a class number is.
- Smallest fix: move the three lines of example code between the two listings, or say at `stale` and `env` in which section each is used.

### 15. What follows, and how to find it: "How to find it took the other chapters, in two directions."
- Confusing, low
- The closing places every chapter in the map except this one. Chapter 20 appears only under "what follows". But I had just seen the terms of Chapter 2 meet the rounds of Chapter 12, the joins of Chapter 13 and the merging of Chapter 15 in one engine, which is what makes it a good last chapter. It also comes after Further reading, where I nearly did not look.
- Smallest fix: one sentence in the paragraph on where the directions meet: this chapter brings terms from the first direction into an engine of the second.

**Does the closing section work as the end of the book?** Yes, nearly. It takes up the question of Chapter 1, answers its first half in one paragraph, and gives every chapter one plain clause that I recognise for the chapters I have read. Its last advice (keep a simple engine to test against) goes back to §1.8 and is something I can do. It needs the sentence of finding 15, and it should stand where it is seen, before Key points or clearly set apart from them.

## What worked
- One operation, `put`, with three kinds of merge: relation, minimum and function. It ties Chapters 12, 15 and 20 together.
- §20.4: the table of two conflicts, then Interactive 20.2, then the printed run for three and five, then Check 20.1 with four and six. Each step prepares the next.
- §20.5: the puzzle that no order of the rules solves comes before the store that solves it.
- Turning a pattern into goals, matched by hand on five rows. The return to Chapter 13 felt earned.
- §20.8 answers what I was about to ask (circles, and whether the chosen term is right), and Exercise 20.5 tests both the cost and the circle.

## The one structural change I would make
Split §20.9 in two. First "A language with equations": the four clause forms, `b = d` with `dist` as the first program, one rule with an equation in its body, why there is no negation, and Exercise 20.6. Then "Points-to with classes": the four rules, a table statement by statement in which two fields really meet, Interactive 20.9 and the comparison.

## Can I now...
- **work out by hand everything that follows from an equation between terms?** Yes. Mine: p(a) = b, p(b) = c, p(c) = a, and then b = c. Give up c: p(b) = c becomes p(b) = b, and p(c) = a becomes p(b) = a. Conflict, so a = b. Give up a: p(a) = b becomes p(b) = b. One row is left, and a, b and c are one class. The code agrees.
- **foresee whether a set of rules for rewriting terms runs forever?** Only in clear cases. f(X) -> f(g(X)): g(X) is marked, the rule fits f of the new class, so it never ends. f(X) -> g(h(X)): h(X) is marked, but no new f arises, so it ends. For f(g(X)) -> g(f(X)), and for a set of two rules, I could not decide with the three steps (finding 7).
- **choose the cheapest among all terms that the rules make equal?** Yes. Mine: #1 contains y*3 and #2+y, and #2 contains y*2 and y+y. First pass: #1 costs 3 and #2 costs 1. Second pass: #2+y costs 1 + 1 + 0 = 2, so #1 costs 2. Third pass: nothing changes. The term is (y+y)+y.
