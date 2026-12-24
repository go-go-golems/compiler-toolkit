# Student report on Chapter 14

I worked all five exercises, all three self-checks and the questions under the interactives that can be answered without operating them. I ran the printed B-tree, `chains`, `insertUnsafe`, `insertChecked` and `simulate`, and followed the B-tree by hand on 8, 3, 12, 5, 1, 4, 9, 20. Every printed answer to an exercise or self-check is right.

### 1. 14.1 and 14.7: "In a queue of 40 items, all 43 names fall into one class."
- Confusing or contradictory, medium
- In 14.1 the program is built with "let the program repeat statements 3 to 5 for m items". The statements name four things: head, tail, item, cur. So in 14.7 I expected 4 names and could not find 43. Interactive 14.6 then shows i1, i2, i3, and I understood that each repetition has an item name of its own. Nothing in 14.1 warns the reader, because the counts there (63 and 420) come out the same with one name `item` or with twenty; I checked both. "Repeat" also sounded like a loop, in which statement 3 would create only one object, n1. The next sentence does mean a real loop.
- Fix: in 14.1, say that the statements are written out m times, with the names i1, i2, ... and the objects n1, n2, ... Then 40 + 3 = 43 is obvious in 14.7.

### 2. 14.2: "Then each version begins with its delta, and our four rules make these searches:"
- Missing step or example, low
- I could see where most of the eight searches come from, but not "by Q and F together" for load or "by O" for pts. Both arise only when field has the delta in rule 3. The self-check works through rule 4 instead, so the least expected entries stay unexplained. They matter later: they are the example for sharing an order in 14.6.
- Fix: one line below the table: "If field(R,F,O) has the delta in rule 3, pts(Q,R) is searched by R, its second column, and then load by Q and F."

### 3. 14.3: "If rows arrive in a mixed order, one insertion touches 52 lines on average, and more as the array grows."
- Confusing or contradictory, low
- This stands right after "the array fills 200 lines", so I expected about half of the array, 100 lines. Then I tried to get the 47,230 of the next paragraph as 400 × 52 and got 20,800. The 52 is an average over an array that grows from empty to 1,600 rows, while the 400 rows meet a full one, at about 118 lines each. I found that out only by running it.
- Fix: "Over the whole time in which the array grows to 1,600 rows, an insertion touches 52 lines on average; at the end it is about 105."

### 4. 14.3, Exercise 14.2: "It can be stored row after row, or with an array for each column."
- Exercise problem, medium
- The section teaches three things: the lines of a binary search, the cost of an insertion, and merging a sorted delta. The exercise tests none of them. It brings in a new idea, storage by columns, which the rest of the chapter never uses. The other gap of this kind is larger: 14.7, 14.8 and 14.9 have no exercise or self-check at all, although "when it loses rows" is a promise of the opening paragraph.
- Fix: here, ask for the merge and the single insertions on other numbers, and keep columns as part (c) or drop it. After 14.9, add an exercise on a leaf 10, 20 with A inserting 5 and B inserting 15, in alternating steps. The leaf ends as 5, 15, 10 with count 3: the key 20 is lost and the leaf is no longer in order, which the example in the text does not show. Then ask for the same run with the version.

### 5. 14.5: "Each holds the number of the next one, which can be anywhere"
- Missing step or example, medium
- The sorted array, the B-tree and the dense trie each get code or a picture. The hash table gets this half sentence. I know hash tables, but not this one: number of what, next in which sense? So I could not explain why an insertion costs 8.5 lines, more than in the B-tree, when a test costs 2.5, or why the memory is 564 lines. The feedback of Check 14.2 then speaks of "two tables of row numbers", which the text has not mentioned.
- Fix: a small figure with the rows in the order of their arrival, one table for tests, one table for searches by P, and the links between rows with the same P. One clause for the 8.5.

### 6. 14.5: "Here are the four structures side by side, with the 1,600 pairs of 40 values, inserted in a mixed order."
- Missing step or example, **high**
- The first promise of the chapter is that I can choose a structure "by counting the memory that it touches". The table is the place where that should happen, but its numbers are only reported. I could rebuild the dense trie (5 lines of addresses and 40 lines of bits) only after guessing from Figure 14.1 that an address takes two words. For the B-tree I expected about 3 lines, one for each level, and read 6.5. That also spoils the motivation of 14.4: a tree with many rows in a node was meant to touch fewer lines, and it saves one line of 7.6. By running the code with the layout of Figure 14.1, I found 3.0 lines in the top node, 2.3 in the middle one and 1.4 in the leaf, since an inner node costs its first line, sometimes its second, and one more for the child address. Nothing in the text says this. No exercise asks me to count lines for two structures and choose between them; Check 14.2 is about memory only.
- Fix: count one search by hand in the B-tree (three levels) and one in the dense trie, on this relation, before the table. Then one exercise that gives a relation and its use, and asks for the choice with the count.

### 7. 14.5: "If rows arrive in large sorted portions, use a sorted array. Otherwise use a B-tree."
- Missing motivation, medium
- In semi-naive evaluation rows always arrive as a delta, and 14.3 has just shown that a merge of 400 rows costs 500 lines, about 1.25 for each row. The B-tree takes 5.9. So by the chapter's own numbers I concluded that an engine should always use sorted arrays, and I did not see why Soufflé uses a B-tree, or why the table charges the array 51.9. What is missing is the size of the delta: with 8 new rows, the merge still reads and writes about 400 lines, and eight insertions into the B-tree touch about 60.
- Fix: say in 14.3 that a merge costs the whole array however small the delta is, give this second case, and refer to it in the rule for choosing.

### 8. 14.6, Interactive 14.5: "which three of them prove that two orders are not enough?"
- Order, medium
- The section shows how to link boxes until no link can be added. It does not say how I recognise by hand that I have the most links, and the second example shows that being stuck is not enough. The interactive asks for a proof, and the idea of the proof (searches none of which contains another need an order each) appears first in the answer of Exercise 14.4, after the interactive. The second promise is to find the *smallest* number, so I need this test.
- Fix: one sentence before the interactive, on the second example: "P,F and P,Q do not contain each other, so no order serves both, and fewer than two orders are impossible."

### 9. 14.7: "semi-naive evaluation would never match the other 17 as new rows, and what follows from them would be lost."
- Missing motivation, medium
- The only rules that I have seen with `same` in the body are the three that the structure replaces. The text has just said that only the first rule is left. So nobody reads the delta of `same`, and I did not see what could be lost.
- Fix: add one rule that uses it, for example `pts(P,O) :- same(P,Q), new(Q,O).`, and name one lost row: with new(i3,n3), the row same(head,i3) is among the 17, and pts(head,n3) would be missing.

### 10. 14.8: "rows is a list that all threads take from: whoever is free gets the next row."
- Unexplained code, medium
- Two things stopped me. First, if `rows` is a list, `for (const row of rows)` gives every thread all the rows. I ran it with two threads and four rows: each thread did all four. It works only if all threads get one shared iterator (`rows.values()`). Second, this is the hardest code of the chapter, and most of it (`cost.lines`, the inner loop with `join.next()`, `yield*`) is there for a simulation that is not motivated until the next section. In `insertUnsafe`, a few lines below, `yield` means something else: a moment at which the other thread may run.
- Fix: print the plain loop here, with `indexJoin` and `insert`, and say that `rows` is one iterator for all threads. Bring in the ticks in 14.9, where "One tick is the time in which a thread reads or writes one line" explains them.

### 11. 14.9: "It reads the version and the rows, looks at the version again, and only then uses what it has read."
- Missing step or example, low
- The code and the trace show two writers in one leaf. For a thread that only passes through an inner node, I had to imagine what can go wrong and why looking again helps.
- Fix: one sentence with a case from Figure 14.2: B looks for 30 and picks the child 10 20 30; before B enters it, A splits it, and 30 is no longer there.

### 12. 14.10: "all rows with the same Q meet at one worker"
- Confusing or contradictory, **high**
- The section begins with "A worker can only join rows that it has". Rule 3 has three goals. Divided by Q, pts and load meet, but field(R,F,O) has no column Q. By the section's own rule, every worker then needs a copy of all of field, which has 1,682 rows in this program (1,640 for the long queue and 42 for the others). I waited for this and it never came. Two paragraphs later the same question is asked for the other choice only ("load(P,Q,F) has no column R, so every worker needs a copy"), as if it were a price of dividing by R. In fact it is the best argument for R: eight rows to copy, not 1,682. I also could not tell whether the bars of Interactive 14.8 contain the cost of sending rows.
- Fix: after `partition`, go through the three goals for the choice Q: pts and load are divided, field has to be copied. Do the same for R. Then compare both the slowest worker and the rows to be copied. Say that the bars count matching only.

### 13. 14.11: "So with every doubling, the poor order needs about twice as many threads only to keep up."
- Confusing or contradictory, medium
- Interactive 14.9 asks how many threads the poor order needs for 8, 16 and 32 queues. From the table I answer 8 or fewer, then nothing, then 32 or fewer. With 16 queues even 32 threads need 2,451 ticks and the good order needs 2,430. As `load` has only 16 rows, more threads cannot help, so the poor order never catches up. The rule in the text made me expect 16, and I thought that I had misread the table. With 4 queues it does not catch up either (451 and 448).
- Fix: say it: "With 4 and with 16 queues it never quite catches up, because there are no more rows of load to share out." Or choose an example in which the first goal has many more rows than there are threads.

### 14. 14.12: "They arrange the workers in a grid with one direction for each of several variables."
- Difficulty jump, low
- Everything before was shown on an example, and these two paragraphs compress two systems into a few lines each. I could not say which workers get a given row.
- Fix: one case: for ring(X,Y,Z) and 2 × 2 × 2 workers, a row link(X,Y) fixes two directions and is copied to the two workers that differ in Z.

### 15. Interactives 14.2 and 14.8: "columns in a row", "by the pointer"
- Unexplained figure, low
- In 14.2 neither the text nor the caption mentions the slider for the columns, so I did not know what I should learn from it. In 14.8 the menu says "by the pointer", a word that the chapter does not use; the text says "the name Q".
- Fix: a question for the slider ("With 8 columns, how many lines does the same search touch?"), and "by the name Q" and "by the object R" in the menu.

## What worked
- The six statements in 14.1 with every rule match printed. I could follow the wrong row field(n1,next,n1) to its cause, and Interactive 14.1 made me find it.
- Figure 14.2 and then the same keys in Interactive 14.3, before the code. The code held no surprise after that, and Exercise 14.3 was easy.
- Figure 14.3: one link that has to move makes the recursive function `chains` understandable.
- The lost key 40 step by step, and then the same threads in the same kind of table with the version. It is the clearest part of the chapter.
- The limit by the most frequent value with Exercise 14.5, and Check 14.3 after 14.11: both have numbers that I could work out myself.

## The one structural change I would make
Make the table of 14.5 the result of counting, not a report. On the one relation of 1,600 pairs, count one search and one insertion by hand in each structure as it is introduced (the array in 14.3 with a large and a small delta, the B-tree level by level in 14.4, the hash table with a figure and the dense trie in 14.5). Then the table collects what the reader has counted, the rule for choosing follows from it, and an exercise asks for a choice with its count. Exercise 14.2 on columns can make room for this.

## Can I now...
- **Choose a structure for a relation by counting the memory that it touches? Half.** My example is visited(User,Day) with 1,000 users, 365 days and 200,000 rows, only tested and inserted. More than half of the 365,000 pairs are present, so it is dense. A dense trie needs 1,000 lines of bits (365 bits fit into one line) and 125 lines of addresses, together 1,125, and a test touches 2 lines. The sorted array has 400,000 words, 25,000 lines. So I take the dense trie. But for the B-tree and the hash table I could only scale the numbers of the table; I cannot count them (findings 5 and 6). And I could not have said at which size of a delta a B-tree beats a merge (finding 7).
- **Find the smallest number of sorted copies that serve all searches of a program? Yes.** The searches A; C; A,B; B,C; C,D; A,B,D. Links: A to A,B, A,B to A,B,D, C to B,C. Six searches minus three links make three orders: A,B,D,C, then C,B,A,D, then C,D,A,B. Fewer are impossible, because none of A,B and B,C and C,D contains another. `chains` finds the same three. The last step I learned from the answer of Exercise 14.4, not from the text.
- **Say when dividing a rule makes it faster, when it gains nothing, and when it loses rows? Mostly.** Faster: 12,000 rows with one value in 3,000 of them and 6 workers; the slowest has 3,000 + 1,500 = 4,500 rows, so 2.7 times as fast, and never more than 4 times. Nothing gained: a first goal with 4 rows and more than 4 threads, or a third thread when one lock guards the whole tree. Rows lost: leaf 10, 20, A inserts 5, B inserts 15, in turns. Both see 2 keys; A makes it 5, 10, 20; B moves the 10 and writes 15 at place 1, which gives 5, 15, 10 with count 3, and 20 is gone. With the version, B starts again and the leaf ends as 5, 10, 15, 20. What I cannot do is say what a division costs in copied rows for a rule with three goals (finding 12).
