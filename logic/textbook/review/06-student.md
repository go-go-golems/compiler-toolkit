# Student report on Chapter 6, "Terms in memory"

Read after the digest of Chapter 1 and the full text of Chapters 2 and 3. Chapters 4 and 5 were not in the pack. I did not miss them: Chapter 6 refers to nothing in them. It also does not say whether anything they added to the machine of §3.5 is still there on cells; I cannot tell if that matters.

I worked every exercise and self-check, and typed in the printed code. All printed answers are right. With the pieces that are not printed filled in by myself (see finding 8), my machine gives exactly the numbers of the book: 50/102/462 head attempts, 35/51/231 choice records, 230/1,026/4,266 cells written, 53/822/3,158 most in use, 28 bindings with 7 noted (14 with the direction turned round), 861 with 40 noted, and the bars 21 and 28 of Figure 6.2. I did not have the map program, so I checked only the arithmetic for it. I saw the interactives in their starting state only.

## Findings

### 1. 6.10 Copying or sharing: "For one use of the second append clause, copying writes the pair [H|R], two cells"
- Confusing or contradictory, high
- Two pages earlier, Figure 6.3 showed one use of this same clause writing 14 cells, and the text called that a copy too. Now copying costs 2. I did Exercise 6.6 with the machine I had just learned and got 9 cells for `swap` and 13 for `greet` (my program agrees). The printed answers are 3 and 10. "It costs nothing" for `p(A,B)` is true of a machine I have not seen yet. "This book copies" then left me unsure which of the two the book does. The only hints are in the answer to Exercise 6.5, which I might have skipped, and in the prompt inside Interactive 6.9.
- Fix: before the counting starts, say in two sentences that the machine of 6.9 copies the whole clause, that this is more than copying requires, and that this section counts only the compound terms a variable of the goal gets bound to, which is what the machine of Chapter 7 will write. Move the sentence about terms that are only compared (now in the answer to 6.6) into the text.

### 2. 6.8 A heap that is a stack: "For the moment it is enough to know that every use of a clause puts a copy of the clause at the top"
- Order, medium
- Figure 6.2 shows a full run of the machine on cells before the machine is on cells. I tried to check the first bars. `outfit(S,T)` is a block of 3 cells, but the bar says 5. The clause then adds 16, and I could account for 10. The missing cells are the goal list, which I only learn in 6.9 is on the heap. 6.9 promises "the details" but never comes back to 5 and 21. Exercise 6.4 (a) also has clause copies in it.
- Fix: teach the clause copy and the goal list before this section (see the structural change). At the least, add one line to the caption: 5 = the query's block of 3 and one pair of the goal list; 16 = head 3, three goals 2 + 2 + 3, and three pairs.

### 3. 6.8: "Only a variable that is older than the newest choice point must be noted"
- Missing step, medium
- Figure 6.2 has just shown me two red lines at once, so I asked why only the newest counts. What if the machine later returns to the older one? I had to work out both cases: a cell above the newest mark is above all the older marks too, and a cell between two marks is below the newest, so it is noted. The rule is a main promise of the chapter, and this is the part that I would get wrong when explaining it.
- Fix: two sentences with the marks 21 and 23 of Figure 6.2, or one more option in Check 6.3 with two choice points.

### 4. 6.3 Laying out a term: "constant and the pair LIS are explained in the next two sections"
- Order, medium
- The rule is simple, and I had just done it by hand. The code for it is not the same rule. Four of its lines branch on `pair`, which has not been explained. There is also `a ?? this.reserve(1)`, for a variable that is not an argument of anything. The rule in the text never says where such a variable lives, and neither does the explanation after the code. I could follow the code only on a second reading, after 6.5.
- Fix: print `put` here without the pair, and add the pair in 6.5 as a two-line change. Add one sentence: a variable that stands alone gets one new cell of its own.

### 5. 6.5 Lists and text: "Packed text puts three characters into one INT cell"
- Pacing, medium
- Up to here every section gave me something that the next one used. Pairs are used everywhere later. Packed text, TXT positions and partial strings are used by nothing in the rest of the chapter except half of Exercise 6.2, the helper `isList` in 6.7 and one line of the API, yet they take most of the section and its only interactive. They stand between laying out a term and unifying two, which is where I wanted to go. The pair itself, which I need, gets one printed line and no figure.
- Fix: keep pairs in 6.5, with a small drawing of `[1, 2|T]`. Move packed text behind 6.7 or to the end of the chapter as a section that may be skipped.

### 6. 6.2 One array of cells: "One bit of a cell therefore tells whether it contains an address"
- Confusing or contradictory, medium
- 6.5 says that a TXT cell's value is the address of a cell and the number of a character. TXT has the number 7, so `isAddress` says that it holds no address. In 6.9, `shift` relies on `isAddress`, so by the printed code a clause that contains packed text would be copied with a wrong address. I went back twice to see what I had misread. The text also never says how address and character number share the 29 bits.
- Fix: one sentence in 6.5 or 6.9 that says how TXT is treated when a clause is copied, or that a stored clause never contains it, and how the value is put together.

### 7. 6.7 Unification over cells: "Compare it with the version in Chapter 2."
- Missing step, across chapters, medium
- In Chapters 2 and 3 the trail was the fourth thing I had to understand about `unify`: it was a parameter, it was filled on every binding, and it was what made backtracking possible. Here it is gone, and the list of differences does not mention it. `bind` is called in 6.6 and again here without having been printed or announced; it comes in 6.8. For two sections I believed that the new version no longer records bindings.
- Fix: one bullet: "The trail is no longer handed in. `bind` takes care of it, and Section 6.8 shows how." Mention in 6.6 that `bind` is printed in 6.8.

### 8. 6.9 The interpreter on cells: "The body of a clause is stored as a list whose end is left open"
- Missing step or example, medium
- `step` uses `clause.head`, `clause.body`, `clause.hole` and `clause.cells`, but nothing shows how a stored clause is made, and Figure 6.3 does not show the first two values (STR 0 and LIS 8). I had to find out for myself that one calls `build` for the head and then, with the same variables, for a list of the goals that ends in an extra variable, whose cell is the hole. The figure has only one goal in the body, so I also could not check where the pairs go when there are three. Nor is it said that the empty goal list is now the atom `[]` and that the query is stored as a list as well.
- Fix: print `store`, which is about four lines on top of `build`, and write STR 0 and LIS 8 next to the stored clause in Figure 6.3. Then one exercise: lay out the stored form of `path(X,Y) :- edge(X,Z), path(Z,Y).` and name the hole. (13 cells; the hole is cell 9.)

### 9. 6.9: "Then run join two lists, where the heap only grows."
- Contradictory, exercise problem, medium
- It does not only grow. The first `append` clause is tried for every item, copied, fails, and its 4 cells are given back. For `append([1,2],[3],Z)` the top goes 12, 12, 26, 26, 40, 44, and 8 of the 40 copied cells are given back. The caption of Interactive 6.8 then asks which cells are given back and sends me to this very run to find out. That caption also says "few", while its picture shows 1,706 written and at most 1,230 in use, more than a quarter. The question is not answered anywhere in the text.
- Fix: in Interactive 6.7, "where the top only comes back by the 4 cells of a clause that did not fit". In Interactive 6.8, drop "few" and give the answer in a line after the figure; it prepares Exercise 6.5 well.

### 10. 6.10: "Z is bound to a pair of addresses."
- Missing example, medium
- Sharing arrives in one short paragraph: a term in the stored clause, a row of slots, two addresses. It is the only layout in the chapter that has no picture and no memory table. I can count slots, because the rule for counting is given. I could not draw what Z is after two uses of the clause, or say how one would read the list from it, so I cannot judge the claim that unifying is slower with sharing.
- Fix: one figure for the goal `append([1, 2], [3], Z)` after the first use: the stored clause, four slots with their values, and the two addresses in Z; next to it the same moment with copying.

### 11. 6.3: "a reference never leads to a higher address"
- Confusing, low
- Four lines above, cell 1 holds STR 3 and leads to a higher address. I stopped to look for my mistake. It is meant for REF only. It came back in 6.6 ("references still never lead to a higher address") just before 6.7, where cell 1 becomes STR 9.
- Fix: "a REF cell never leads to a higher address (a STR cell may)".

### 12. 6.8: "undo now has two arguments"
- Across chapters, low
- `undo(trail, mark)` of §3.5 had two arguments as well. What changed is that the first one was the list and is now a number, still with the name `trail`, next to `this.trail`.
- Fix: say that, or call the two parameters `length` and `top`.

### 13. 6.9: "3,148 cells are in use when the answer is found"
- Confusing, low
- The table directly above says 3,158, and I took one of the two for a misprint. Both are right. After the answer the machine goes back by 4 cells and tries one more clause, whose copy takes 14.
- Fix: add that half sentence.

### 14. 6.1 What one step of the interpreter allocates: "the second is the map with five regions of §3.8"
- Across chapters, low
- §3.8 only mentions "the map example of the Prolog lab" and two numbers. The program was never printed in Chapter 3, and it is not printed here, although 6.1, 6.9 and Exercise 6.5 use it. I could do the exercise only because its text tells me what the facts look like.
- Fix: print the clause and two of the `next` facts once, in 6.1.

### 15. 6.5: "a factor of up to 24"
- Missing step, low
- Our layout has two cells of 32 bits for a character, and from that I get a factor of 8 at best, not 24. The figure must assume three cells of 64 bits against one byte, but only the three cells are mentioned.
- Fix: "three cells of 64 bits".

## What worked
- 6.1: counting one attempt object by object, on a run I already knew from §3.2. The three observations at its end tell me why each later section exists.
- The paragraph on why an unbound variable refers to itself, and the layout table for `p(k(Y), Y)`, chosen so that Y does not have its place where I first read it.
- 6.7: the same terms and order as in Chapter 2, the printed memory, and "Follow step 4". Check 6.2 and Interactive 6.4 before it make the binding direction stick.
- Check 6.3 with the borderline case of cell 20, Exercise 6.4, and Interactive 6.6, which lets me break the memory first and then repair it.
- Every table can be reproduced, and the last two columns of the table in 6.9 show honestly what is not solved yet.

## The one structural change I would make
Move the first half of 6.9 (a clause stored once and copied by adding a base, and the goal list as pairs on the heap) in front of 6.8, as a section of its own with `store` printed. The order would be: unification, clauses and goals on the heap, the heap as a stack, the machine. Then the bars of Figure 6.2 can be worked out by hand, starting with 5 and 21. The danger in 6.8 also gets a real example, because a variable of the goal is old, the clause copy is new, and binding one to the other is exactly the binding that must be noted. The section on the machine shrinks to choice points, `step`, and the measurements.

## Can I now...

**Write down any term as it lies in memory and read it back?** Yes. `r(s(A,B), [B|C], 7)`:

    0: FUN r/3   1: STR 4   2: LIS 7   3: INT 7   4: FUN s/2   5: REF 5   6: REF 6   7: REF 6   8: REF 8

A is cell 5, B is cell 6 (used again in cell 7), C is cell 8. My typed-in `build` gives the same cells. For packed text I can count the cells. I cannot write the integer of a TXT cell, because its form is not given.

**Say which place a unification changes and whether the change has to be noted?** Yes. A choice point is made now, with mark 9. Then `r(X, [W], Y)` is built in the cells 9 to 14 (9: FUN r/3, 10: REF 10, 11: LIS 13, 12: REF 12, 13: REF 13, 14: CON []) and unified with the first term.
- cell 10 becomes STR 4: not noted, 10 is above the mark
- cell 13 (W) becomes REF 6 (B), the younger to the older: not noted
- cell 8 (C) becomes CON []: noted, 8 is below 9
- cell 12 becomes INT 7: not noted

The program agrees, and its trail is [8]. Why it is enough to compare with the newest choice point I had to find out myself (finding 3).

**Explain why going back to a choice point frees memory without looking at it?** Yes. New cells are only ever taken at the top, so everything made since the choice lies above the mark. Going back takes back everything done since the choice, so nobody needs those cells. Older cells could still lead there, but only through bindings made since, and those are on the trail and are reset first. In my example, cell 8 becomes REF 8 again, top becomes 9, and cells 9 to 14 are free although their old contents are still in the array.

**Does the interpreter of Chapter 3 move onto the array with the same answers?** Yes for the programs that I ran: `path(a,Q)` gives b, c, d, d, and joining and reversing give the right lists. I had to invent the storing of clauses (finding 8).
