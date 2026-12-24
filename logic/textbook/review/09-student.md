# Chapter 9: report of the student reader

I read Chapter 9 from first line to last, with the digest of Chapters 1 to 7 and Chapter 8 behind me. I worked all exercises, checks and tables. I typed `split`, `left`, `rank`, `narrow` and `ClauseList` into scratch files and ran them. All printed exercise and self-check answers are right. Two results in the text I could reproduce only with information that the text does not give (findings 2 and 5).

## Findings

### 1. 9.9 Programs that change: "Then fail sends it back to retract for the next price, until there are none left."
- Contradictory (across chapters), missing step; severity: high
- What happened to me as a reader: Chapters 3 to 6 and 8 taught me that going back to a choice point takes everything back: bindings, the top of the heap, frames. Here `fail` goes back to the choice point of `retract`, over an `assertz` and over the removal itself. So I expected the old price to return and the new one to vanish, and `raise` to do nothing at all. The whole second half of the chapter depends on the opposite, that changes to the program are not undone. No sentence says so. I worked it out from "Tea becomes 4 and goes to the end of the list" and was sure of it only at the generation table in 9.10.
- Smallest fix: one sentence with the definitions of `assertz` and `retract`: "Backtracking does not take these changes back. They are not on the trail." Then say that `raise` works because of this: `fail` undoes X, P and Q, but not the new clause.

### 2. 9.1 Choice points that should never exist: "path(a, d), §8.4, first answer"
- Across chapters, missing example; severity: medium
- What happened to me: §8.4 is about `home/2`, `owner/2` and `city/2`. Its text has no `path`. The version I remember is the one of Chapter 1, whose recursive rule has `path` first (`path(a,b), edge(b,c)`). With it I count 9 goals and 9 choice points, not 8 and 8. Only with `edge` first do I get 8, 8 and 3. The example comes back in 9.5 ("One useless choice point is left ... the goal edge(c, d)") and in 9.12 (8 20 against 3 10), and there I could not follow it either without guessing the program.
- Smallest fix: print the two clauses of `path/2` and the four edges once, under the table in 9.1, and correct the reference.

### 3. 9.6 Which argument first?: "predicate.all is the bucket with all clauses."
- Unexplained code; severity: medium
- What happened to me: a bucket changes its nature from section to section, and nobody tells me. In `split` (9.3) it is an array of clauses. In the instruction `switch` (9.3) the same table holds addresses of code. In `select`, `rank` and `narrow` it is an object with `clauses`, `places`, `switches` and `entry`. In `read` (9.10) it has a `list`. In `file` (9.11) it has `ranked`, `living` and `list`, and `ranked` is explained as "the list of switches", which I thought was `switches`. "Switch" changes too: first an instruction, then a record `{ place, left, table }`, which also has a `rest` when `narrow` runs. In 9.5 the instruction `switch` is silently replaced by `select`. I could follow each function by itself, but I could not draw the data they work on.
- Smallest fix: at the start of the code in 9.6, a small table or drawing of one bucket and one switch with all their fields, the ones for 9.10 and 9.11 marked as later. Say in one sentence that `select` now takes the place of `switch`, and use one name for `switches` and `ranked`.

### 4. 9.6 Which argument first?: "So we take the average size of the buckets, another included."
- Contradictory, missing step; severity: medium
- What happened to me: I applied this rule to `p(a,1). p(a,2). p(a,3).` The first argument has the buckets `a: 1 2 3` and `another: none`, so the average is 3 / 2 = 1.5. That is less than 3, so I expected a switch there, and expected `p(b, X)` to be left with no clause. The printed code gives 3 for this argument and leaves it out, so `p(b, X)` tries all three clauses. For `noun/2` in 9.7 the rule gives 1.5 as well, but the text says that the place "tells nothing apart". The comment "one key: see Section 9.7" points to compound terms only. The case of one and the same constant everywhere is never mentioned.
- Smallest fix: next to "An argument that is a variable in every head has an average of 7", add that an argument with the same constant in every head is left out as well, although the formula gives less, and say why.

### 5. 9.8 When an index costs more than it saves: "With two values, half of the clauses are left, and the table pays only from call 9 on."
- Missing step; severity: medium
- What happened to me: I computed this with the costs given just above: 300 looks at first, then 2 + 50 for each call. That pays from call 7 (664 against 700). To get 9 one has to know that each of the two buckets of 50 clauses is compared again when a call first reaches it. That cost is not in the text of 9.8. The same hidden cost is behind "41 times" in Interactive 9.6, which I could only explain afterwards: 21 + 7, then 6 + 3, then 2 + 2.
- Smallest fix: one sentence before the number: "A bucket with several clauses is compared again when a call first arrives there, here 50 looks for each of the two." Then take the 41 of the train apart as the example.

### 6. 9.9 and 9.10: "retract uses begin and further too. It reads the clauses like any goal"
- Across chapters, missing step; severity: medium
- What happened to me: in Chapter 8 a built-in goal is a function that says true or false. It leaves no choice point, and it "does not count as a call". Now `retract` can be asked for more. So is it a call? In `raise`, must X and P then live in an environment? By the rule of §8.3 I would have kept them in registers, and these are lost when the machine comes back to `retract`. The third parameter `again` of `begin` seems to be there for `retract`, but nothing says so. In the same way, `assertz` has to copy a term and compile it while the program runs, which is big news after two chapters about compiling in advance. It appears only in a code comment: "clause: compiled, its code laid down".
- Smallest fix: two or three sentences at the start of 9.10: `retract` is entered like a predicate and counts as a call, with an `again` of its own; `assertz` copies the term with its present bindings, compiles it, and appends the code. The listing of `raise` would show the first point at once.

### 7. 9.10 Two numbers for each clause: "for the clause that it has found it sets died"
- Missing step; severity: medium
- What happened to me: under the logical view a goal still sees clauses that others have removed since. That is the point of the section, and Interactive 9.8 practises it with `cook`. So a running `retract` can find a clause that is already erased. Does it succeed a second time? If it "sets died" as written, `died` moves from 2 to 4, and the clause is alive again for a goal of generation 2 or 3. I tried it with two nested loops over `a` and `b`, and this is what the sentence does.
- Smallest fix: say what `retract` does with a clause whose `died` is already set, with one example of two clauses.

### 8. 9.11 Tables over changing clauses, and erased code: "It can come back for the clause as long as its choice point exists and its g is smaller than died."
- Contradictory, exercise problem; severity: medium
- What happened to me: Interactive 9.9 asks who holds clause 1. The picture says "retract: next clause 2" beside "kept for a goal". The goal has already passed clause 1, and positions only go forward (`p + 1`), so it can not come back for it. By the sentence above I should say that the retract holds it, and by the picture I should say that nobody needs it. Exercise 9.6 (d) admits one way in which the rule keeps too much (only the oldest goal counts), but not this one, which is the case in the running example.
- Smallest fix: "It may still come back for it. The machine looks only at g and not at the position, so it also keeps clauses that the goal has passed, such as clause 1 here."

### 9. 9.11: "free makes the place of such a clause available for a new clause"
- Missing step; severity: medium
- What happened to me: this gives back the code. But 9.10 said that a retracted clause stays in the list, "so the list may hold clauses that a goal must pass over". When does it leave the list, and the lists of all buckets? If it stays, the counter with 20,000 updates has a list with 20,000 dead clauses in front of the living one, and every call walks over them. In my copy with 2,000 updates, `next` passed over two million dead entries. If it is taken out, the positions change, and choice points hold positions. I saw the problem and got no answer.
- Smallest fix: one or two sentences about when dead entries leave the lists, and why no choice point is disturbed.

### 10. 9.11: "Both can be read off the stack."
- Difficulty jump, missing example; severity: medium
- What happened to me: `holders` is the largest function of the chapter. It brings `chain`, `seen`, `running`, `oldest`, `reading` and `clauseAt` together, and one line that relies on a comparison with `undefined`. It comes right after `begin`, `again` and `further`, with no example first. Of its two kinds of holders I had seen only the waiting goal. For the other kind, "A clause can retract itself and go on", no program is shown, and yet Interactive 9.9 tells me to find one, and Exercise 9.6 excludes it ("No body is running").
- Smallest fix: before the code, print a clause that retracts itself, for example `start :- retract((start :- _)), work.`, and list by hand who holds what at one moment: the stack, the clauses found through CP and E, the g of each choice point, the clauses that may go.

### 11. 9.3 A switch on the first argument: "Now we can keep two promises."
- Confusing; severity: low
- What happened to me: I did not know of any promises. The first is not named, and the second is named only after a table and a figure. The box "switch on the first argument (Section 9.3)" in Interactive 9.1 is a third one: "Leave the box empty for now", and no later sentence sends me back to tick it. Here it would have been the best thing to do.
- Smallest fix: "In §3.5 and §4.1 we left useless choice points for later." Then send the reader back to Interactive 9.1 with the box ticked.

### 12. 9.4 A switch is not a cut: "Decide for each of the six cases before you look"
- Exercise problem; severity: low
- What happened to me: the interactive opens with `append` and the two queries that the two paragraphs above it have just answered. Most of the six cases were only copying. The other two predicates are real questions, but I met them last.
- Smallest fix: start with one of the other predicates.

### 13. 9.7 Inside an argument: "they become additional places for the switches inside this bucket"
- Missing example; severity: low
- What happened to me: in `noun/2` every head has a term in argument 1. I tried `fare/2`: its bucket `group/1` holds clauses 2, 3 and 5, and clause 3 has a plain variable there. What is its key at place 1.1? I guessed "none, like a variable". The program `words` in Interactive 9.6 seems to need this case, and there is no exercise on paper for this section.
- Smallest fix: one sentence on a head that has a variable above the place, and a short exercise, for example `last([X], X).` and `last([_|T], X) :- last(T, X).`, where only place 1.2 helps.

## What worked
- 9.1: counting the useless choice points in programs I already knew. I wanted the switch before it came, and Figure 9.1 paid the debt.
- 9.3: filing `fare/2` clause by clause, with "every other key" as a column. After that `split` was easy to read, and Interactive 9.3 tests it well (`sun` against `sun(_)`).
- 9.4: the question "what excludes the other clauses?" with its three rows, and Exercise 9.2 (b) and (c).
- 9.6: the train call followed by hand before `narrow`, with Figure 9.2.
- 9.10: the two cheaper-looking ways that are rejected first, then the run of `raise` with its numbers, Figure 9.3 and Check 9.3.

## The one structural change I would make
Split Section 9.11. "A new clause is filed" belongs at the end of 9.10, with the lists and buckets it works on. Then give erased clauses a section of their own that begins with an example: one moment of `raise` and one of a clause that retracts itself, with the stack drawn and a hand-made list of who holds what. Let the reader do Interactive 9.9 there, and print `holders` and `sweep` only after it, together with the moment at which dead entries leave the lists.

## Can I now...
- **say which clauses a call has to try and build the table that finds them?** Yes. My example: `shape(circle, 1). shape(sq(_), 2). shape(X, 3). shape([_|_], 4). shape(circle, 5).` Table for argument 1: circle: 1 3 5; sq/1: 2 3; a list: 3 4; another: 3; the average is 8 / 4 = 2. Argument 2 has five buckets of one clause and an empty one, 5 / 6, so it goes first. `shape(circle, S)` tries 1, 3, 5; `shape(triangle, S)` tries 3; `shape(circle, 5)` tries only 5. The typed code agrees. With one constant in all heads my prediction was wrong (finding 4).
- **tell the choice points that such a table removes from those that need a condition or a cut?** Yes. `grade(N, pass) :- N >= 50.` and `grade(N, fail) :- N < 50.`: for `grade(70, G)` both heads fit and only the tests differ, so it needs an if-then-else. For `grade(70, fail)` the second argument has different keys, so a table removes the choice point. `last([1, 2], X)`: place 1.2 leaves only the second clause. `last([2], X)`: both heads fit, and no table helps.
- **predict what a running goal sees when the program changes?** Yes, for goals that only read. `p(1). p(2). p(3).`, and after the first answer of `p(X)` the program does `retract(p(2)), asserta(p(0)), assertz(p(9))`. Logical view: 1, 2, 3, since `p(2)` has 0–1 and 0 ≤ 0 < 1, and the new ones are born at 2 and 3. Immediate view: 1, 3, 9, since `p(0)` stands in front of the place already reached. For two `retract` goals that meet the same clause I can not predict it (finding 7).
