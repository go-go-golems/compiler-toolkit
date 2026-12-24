# Chapter 13, student report

I came through Chapters 1, 2 and 12. I read the chapter in order, worked every exercise and self-check, and typed the printed joins into scratch files. All printed answers to exercises and self-checks are right. The counts I recomputed also agree: 101 and 13, 100 and 94, 3,632 and 48, 3,647, 45 and 29, 3,285 and 209, 596 and 199, 11 and 8 moves. I saw the interactives only in their starting state.

### 1. §13.10: "Only if both answers are yes, every pairwise plan can do far too much"
- confusing or contradictory, high
- This is the sentence I would take away as the chapter's advice, and §13.5 has already refuted it. The bus, train and ferry goals form a chain, not a circle, and there "every order makes at least n × n + 1 partial matches". Under the closing rule the first question is answered no, so I should "begin with a planned pairwise join". For n = 40 that costs 3,285, against 209 with semijoins first. I also ran `triejoin` on it: 174 moves in the order B, A, C, D, which is what I get from the description of `variableOrder`, and 16 in the order B, C, A, D. So semijoins have dropped out of the final decision, and the promise "say for which bodies every order does too much" ends with a wrong answer. The second question has a problem too: §13.4 says that the planner cannot see skew, so I do not know who is supposed to answer it.
- Fix: make the decision three-way. A good order exists: planned pairwise join. No good order, goals in a chain or tree: semijoins first. No good order, goals in a circle: one variable at a time. Put `route` as a third row into the table of §13.10, and say in one sentence who notices the skew (the author of the rule, or the engine by always playing safe).

### 2. §13.7: "Suppose the lists are sorted."
- order, missing motivation, high
- §13.7 ends its first paragraph with a clear wish: find the common values of two lists at the cost of the shorter one. With what I had learned by then, the answer seemed easy. Go through the shorter list and look each value up in an index. Instead the text sorts, without saying why, and I spent two sections on `seek`, tries, `open`, `up` and a doubling search before I saw the method they serve. I believed that sorting was the essential idea. Then §13.11 mentions in passing a plan "with tables instead of sorted lists" that "always goes through the shorter list", and it costs 288 where Interactive 13.9 shows 419 for the triejoin on the same site. So the idea is "one variable at a time", and leapfrog is one way to do it, but the chapter's order tells it the other way round.
- Fix: directly after §13.6, do `ring` one variable at a time by hand, with the table from §13.9 and the rule "go through the shorter list, look up in the other". Then bring in sorted lists as a way to do this step, with one sentence on what they offer over tables.

### 3. §13.8: "for X = d we need the list of the pages that link to d"
- confusing or contradictory, medium
- The next sentence sorts the rows by the first column. In that trie, below d stand the pages that d links to, which is the opposite list. I went back to Figure 13.1 twice to see whether I had the arrows wrong. Only after the class, the interactive and its question does the text say that this needs a second copy with the columns exchanged.
- Fix: open with the list that this trie does give ("for Y = h we need the pages that h links to"), and leave the pages that link to d as the open question that the second copy answers.

### 4. §13.9: "with one line for each link from X to Y"
- missing step or example, difficulty jump, medium
- The whole method is given in four sentences and then as a recursive generator that opens and closes shared iterators while an outer `leapfrog` is paused. The run comes after the code, and it shows only the last level. How X and Y got their values is not shown, only their total, "48 for X and Y". By running it I found 13 moves for X and 35 for Y. Exercise 13.5 then asks why the link (c,d) gets no line, and the answer lies exactly in the level that was never shown. It also conflicts with the quoted sentence: on the site every link has a line, so I had concluded that this is always so.
- Fix: before the code, write out the start of the run: the keys of the first and third trie for X, then for X = a the keys b, h of the first trie against the first column of the second, then Z. Change the sentence to "one line for each pair of X and Y that the first two levels agree on (here every link)".

### 5. §13.9: "`variableOrder` goes through the goals in the order of the planner"
- missing step or example, medium
- The chapter began by teaching me that order is everything, and here the order of the variables is settled in two sentences without an example. In `ring` it makes no difference, because the rule is symmetric, so I concluded that it does not matter at all. It does. For `near` on the 41-page site the printed `triejoin` needs 54 moves in the order Z, Y, X and about 650 in the order X, Y, Z. The 54 in the table of §13.10 is the good order, and nothing says so.
- Fix: one worked line for `near` (planner: new, link(Y,Z), link(X,Y), so the variables are Z, Y, X), with the two numbers side by side. This would also make a good exercise.

### 6. §13.9: "For one busy Y, the links to all its X together are at most N"
- difficulty jump, medium
- This is the step that makes the method optimal, and it is the densest sentence of the chapter. "Its X" are the pages that link to Y, "the links to all its X" are the second lists for all these X added up, and the sum is at most N because different X have different incoming links. I needed three readings to unpack that. The first group and the whole argument of §13.6 were easy, because there I was told "choose this, then choose that".
- Fix: do it once on the table above it. Y = h is busy, its X are a, b, c, d, e, and their lists h / a h / b h / h / h together hold 7 of the 12 links. Then say it for any busy Y.

### 7. §13.3: "a hash join suits two large inputs that meet once"
- missing motivation, medium
- The section announces that an index "may not be worth it" for a rule that is matched once. Its first comparison is exactly such a case, and the costs are equal: 596 and 199 for both. In its second comparison the hash join loses, 10,100 against 300. So I have the longest function so far, without a run by hand, for a method that never wins in the section that introduces it. It is not used again until the list of operations.
- Fix: either show the gain (for example the rows that a kept index must go on filing although no later join asks for them), with a run of three or four rows, or cut the section to a paragraph. Its table for one join returns in `semijoin`, where it could be introduced.

### 8. §13.4: "In the last case, `link(X,Y)` and `by(X,P)` look alike"
- unexplained figure or code, medium
- The relation `by` has not occurred before. The rule, the page that is "the page X" and the 29 rows are only in the last choice of a menu in Interactive 13.3, and the picture shows `near`. This paragraph is the only place where I learn how the planner fails, and without the interactive I could not follow it.
- Fix: print the rule and the two relevant numbers in the text before discussing it: "the rule …, asked for the page h, which has 12 rows in `link` and one in `by`".

### 9. §13.5: "two passes along the tree remove every row that is in no rule match"
- confusing or contradictory, medium
- I took this to be a promise about `reduce`, which has just been shown and makes two passes. But `reduce` goes through the goals in the order in which the body lists them. I followed it by hand for the same three goals written `train, bus, ferry`. All buses and ferries keep a partner in the first pass, and only the trains shrink in the second. The result is 1, 5 and 5 rows, so four useless buses and four useless ferries remain (the code gives the same). It is also not said what "the goals form a tree" means.
- Fix: say that `reduce` achieves this when the goals are written along the chain, as here, and that in general the passes must follow the connections. One sentence on what is connected in the tree.

### 10. §13.11: "The first plan is the pairwise join"
- confusing or contradictory, medium
- Interactive 13.9 has just told me that on this site the pairwise plan costs 1,017 and the triejoin 419. Here the pairwise join costs 990 and the variable-at-a-time plan 288. The text says "with tables instead of sorted lists for all three plans", but the pairwise plan used a table before as well. (The missing 27 seem to be the rows of the last goal.) The section also introduces a notation, a new cost and a third plan in one paragraph, and the "authors" have not been named. I had to find out from Further reading that Free Join is the paper by Wang, Willsey and Suciu, which has the year 2023 in §13.10 and 2024 there.
- Fix: say what is counted here and why it differs from §13.10, name the paper at "Free Join", and write out one step of the third plan on the site.

### 11. §13.1: "With 41 pages and 99 links"
- missing step or example, low
- I tried to recompute 1,696 and could not. From the figure I expected 80 links with h and the two red ones, 82 in all. That the red chain grows as well is not said. The number 57 in §13.6 depends on the same thing.
- Fix: "the pages also form a chain of 19 further links".

### 12. §13.7: "B goes to its next key"
- missing step or example, low
- The rule before the run says who moves when the keys differ. It does not say who moves when all are equal, so I did not know why it was B. The reason comes only after the interactive and the code, and in Exercise 13.4 the number of moves depends on it (8 or 7).
- Fix: one sentence before the run: "When all agree, report the key and let any one of them go on. We take them in turn."

### 13. §13.7: "We count a move as one unit of work"
- unexplained figure or code, low
- At this point a move is `next` or `seek`. In §13.8 `open` and `up` are added, and Interactive 13.7 asks for "as few moves as you can". I had to work out from the total of 94 that `open` counts and `up` does not.
- Fix: say so where `open` and `up` are introduced.

### 14. §13.5: "That takes 24 lookups"
- order, low
- The rule for this count, one lookup for each row that is looked at, comes only after the interactive. I got to 24 (9 + 5 + 5 + 5) by reading it backward.
- Fix: move the sentence "A semijoin costs one lookup for each row it looks at" to this place.

### 15. §13.10, Check 13.3: "it did a little more on both kinds of data"
- exercise problem, low
- The table in the text has `near` only on the site with a home page. The other kind of data can be seen only by trying it in Interactive 13.9.
- Fix: add the row to the table, or mention only the case that is printed.

### 16. §13.8: "It tries distances of 1, 2, 4 and so on"
- missing motivation, low
- `firstRow` is the hardest code of the chapter, and I do not see why it does not simply halve the range. The reason (the cost should depend on the rows skipped, not on the length of the list) was hinted at in §13.7 in a sentence that calls the cost hidden.
- Fix: repeat the reason in half a sentence, with one small search as an example.

### 17. §13.1: "In Chapter 3 the order of goals could decide whether a search ends"
- across chapters, low
- I have not read Chapter 3. Chapter 12 made such remarks with "If you have read Chapter 3", and here that is missing.
- Fix: the same words here.

## What worked
- §13.1 and §13.2: the same small site, two orders, 35 against 2, then the run with one line for each lookup. After that "partial match" and "work" were clear for the whole chapter.
- "An index removes the tests that fail. It does not remove partial matches": this sentence carries the chapter from §13.2 to §13.6.
- Exercise 13.3 as a bridge: I built the body where semijoins fail myself, and the next section starts from it.
- The argument with 100 links and at most 9 busy pages, and Check 13.2 after it.
- The table of the ring run in §13.9: the lines with "none" after three moves show at a glance what is saved.

## The one structural change I would make
Teach "one variable at a time" before the iterators. After §13.6, run `ring` by hand with the table of §13.9, going through the shorter list and looking up in the other, with the levels for X and Y shown too. Only then introduce leapfrog and the trie as one way to carry out that step (with tables as the other way, which prepares §13.11). End with a decision that has three outcomes: a good order, semijoins, or one variable at a time.

## Can I now...
- **"count the work of a body in different orders and choose a good order before the rule runs"**: yes. `expert(A) :- cites(P,Q), author(P,A), topic(Q,logic)` with cites (1,9) (2,9) (3,9) (4,8), author (1,x) (1,y) (2,x) (3,z) (4,z), topic (8,logic) (9,db). Guesses for the first goal: 4, 5 and √2 = 1.4, so topic. Then only cites is connected, and author comes last. Work: 3 lookups + 3 row tests = 6. As written: 9 lookups + 10 row tests = 19. The code agrees.
- **"say for which bodies every order does too much"**: only partly. I can recognise a circle: `friend(X,Y), likes(Y,B), sells(B,X)` is one, and `friend(X,Y), likes(Y,B)` is not. But `route` has no circle, and every order is bad there, so I cannot give a rule that fits both §13.5 and §13.10 (finding 1).
- **"match such a body by hand with the method that avoids it, one variable at a time"**: yes, though I learned the X and Y levels from the code and not from the text. `r(X,Y), s(Y,Z), t(X,Z)` with r (1,2) (1,3) (2,3), s (2,3) (3,1) (3,4) (4,4), t (1,3) (1,4) (2,4). X: {1,2} and {1,2} give 1, 2. X = 1: Y from {2,3} and {2,3,4} is 2 or 3. Y = 2: Z from {3} and {3,4} is 3. Y = 3: Z from {1,4} and {3,4} is 4. X = 2: Y = 3, and Z from {1,4} and {4} is 4. Matches: (1,2,3), (1,3,4), (2,3,4). The code gives the same three. I could not choose the order of the variables for a new body with confidence (finding 5).
