# Chapter 8, student reader

I typed the printed listings into a scratch file, with a small memory of my own, and ran the chapter's programs on them. Every printed run and answer that I could rebuild came out as printed: the run of `walks`, the endless loop of Check 8.1, the 8.5 table step by step, oslo then nowhere for Exercise 8.2 (b), `X = lost` in 8.10, and 4n + 8 against 8 words for `count`. I worked the other checks and exercises by hand and found no wrong answer.

## Findings

### 1. 8.2: "Do the run by hand: after every jump, select the instruction that comes next."
- Exercise problem, low
- The run that Interactive 8.1 starts with is printed in full just above it, and its other two programs are put off until after 8.3. So at this point I only copied the listing. The same happens in 8.9: Interactive 8.8 asks whether the stack grows for `count`, one paragraph after the text has given 4n + 8 and 8.
- Smallest fix: start Interactive 8.1 with a different one-goal program (another order of three clauses is enough), and start Interactive 8.8 with the walk instead of `count`.

### 2. 8.3: "13  call city/2"
- Confusing or contradictory, medium
- 8.2 had just taught me: "execute is for a goal with nothing behind it". `city(P, C)` has nothing behind it, so I expected `execute city/2` and thought that I had misunderstood the rule. The answer (`deallocate` stands behind it, so for now it is a goal with something behind it) comes five sections later, in 8.8. Exercise 8.1 says "with call for both goals" and also gives no reason.
- Smallest fix: one sentence under the listing: "The last goal is called too, because deallocate still has to be carried out after it. Section 8.8 does better."

### 3. 8.3: "So the clause puts these things into an environment before it calls anything."
- Missing step, medium
- I can decide which variables are permanent, but the chapter never says which clauses need an environment at all. I had to collect the rule from remarks: `append` "has only one goal and no permanent variable" (8.8), "two real calls and needs an environment" (8.9), "so there is no environment at all" (answer to Exercise 8.3), and `size`, which calls nothing and still has one. My test was `p :- a, b.` It has no variables, so by the text I would write no `allocate`. On my machine that code never stops, because the second goal comes back to itself. It needs `allocate 0`, to keep CP. In the compiler listing this decision is hidden in `facts.frame`, "says whether the clause needs an environment".
- Smallest fix: after the definition of permanent variables: "A clause needs an environment if it has a permanent variable, or if a call has something behind it, because then CP must be kept. With no permanent variable that is allocate 0." Add `p :- a, b.` as a check.

### 4. 8.3: "This is the code for home."
- Missing step, low
- The code has comments for C and P and none for D. I looked for D's instruction and wondered whether a line was missing. D is already in A1, where `owner/2` wants it. 8.2 said this for `walks`, but this is the first listing in which one argument moves and another does not.
- Smallest fix: "D needs no instruction: it is in A1, and owner/2 expects it there."

### 5. 8.4: "return a < this.base ? a < this.old : a < this.guard;"
- Unexplained code, low
- `base` and `guard` are new and nothing says what they are. I guessed that `base` is the address where the stack begins, and I was sure only in 8.5 at `room`. Also, "And who calls backtrack?" is answered only for a failing instruction. How `stop` hands out an answer, and that asking for another answer is simply `backtrack`, I had to infer from the line "another answer is wanted" in 8.5. I had to invent `stop` and `next` to run anything.
- Smallest fix: comments on the two fields ("base: where the stack begins", "guard: the newest choice point"), and one sentence: "When stop is reached, next returns true. Asking for the next answer means calling backtrack."

### 6. 8.4: "With this the graph program of Chapter 1 can be compiled completely."
- Across chapters, medium
- The source of `path/2` is not printed, so I went back to Chapter 1. There the bodies are `path(a,b), edge(b,c)`: path first, edge second. The code here calls `edge/2` first and `path/2` second. So it is not Chapter 1's program, and after 3.8 on left recursion the difference matters. The listing is also 28 lines long and serves one question, about a run that never reaches lines 20 to 28.
- Smallest fix: replace it by the listing that the next sections need (finding 7). If it stays, print the two clauses and say that edge comes first because of 3.8.

### 7. 8.5: "This list has only the steps that change the stack"
- Unexplained figure or code, medium
- The whole section argues with instruction numbers (17, 1, 9, 10, 14, "CP = 24, and there deallocate reads", "CP = 21, and there put_value reads"), and the listing with these numbers is never printed. 8.4 prints three lines of it and then dots. When I turned back to the listing of `home` in 8.3, it runs from 7 to 15. 8.6 prints a third numbering, from 12 to 26. I could follow only by going back to the picture of Interactive 8.4, which happens to show the right code.
- Smallest fix: print the 25 lines for two owners and two cities once, in 8.4, in place of the `path` listing.

### 8. 8.5: "We say that the choice point keeps the environments below it."
- Confusing or contradictory, high
- In the text, "above" and "below" mean higher and lower addresses. In Figure 8.3 and in Interactives 8.3, 8.4 and 8.5 the addresses grow downwards. So the environment that a choice point keeps "below it" is drawn above it, and "both choice points above it" are drawn under it. Figure 8.1 is drawn the other way round, with 105 over 100. I read the central paragraph of the chapter ("whichever is higher ... below the choice point's frame ... every new frame begins above it") three times against Figure 8.3 before I saw that the words are upside down relative to the picture. The rule of 8.9 ("is above the environment, and the environment stays") and the reason in 8.10 ("The stack lies above the heap") use the same words.
- Smallest fix: draw every stack with the high addresses at the top, as in Figure 8.1. If that is too much work, use "newer" and "older" in 8.5 and 8.9, as the rule and Check 8.3 already do, and say once in 8.1: "Higher addresses are drawn further down."

### 9. 8.6: "Step through the cut in Interactive 8.3."
- Exercise problem, medium
- The opening promises that I can "draw what a run has in memory at any moment". I am shown such drawings several times, and I fill in one frame in Interactive 8.4, but no exercise asks me to draw a stack. The moment before instruction 19 is ideal: two choice points, an environment between them, a barrier in Y1 and one entry on the trail. The text describes it in one sentence and lets a button do the rest.
- Smallest fix: turn the paragraph into an exercise: "Draw the stack for ?- home(rex, C) before instruction 19, with all contents. What are B and the first free cell after the cut?" (My answer is at the end.)

### 10. 8.7: "and so does the place where both ways meet again"
- Missing step or example, medium
- `size/2` ends inside both branches, so nothing ever meets again there. The reason for this second dividing line is not given, there is no example, and the instruction `jump`, which must belong to it, is listed and never used or mentioned. I also did not see why the else-part's frame saves no registers, when `try` saves them: the text says "its n is 0" as if that were a law. So for a clause such as `p(X, Y) :- ( X > 0 -> A = 1 ; A = 2 ), q(A, Y).` I could not write the code, although Interactive 8.6 asks me to predict the permanent variables of my own clause.
- Smallest fix: give this clause in place of the plain list of methods, with four or five lines of its code around `jump`, and one sentence of reason for each dividing line. (I suppose: the two ways may leave a variable in different registers.)

### 11. 8.9: "In every round it keeps an environment of 6 words and takes 9 itself"
- Missing step or example, medium
- "The walk through the graph" is not printed. It is only an entry in the menu of Interactive 8.8. From 6 words I can work out that there are three permanent variables, but not which ones, and I cannot check 15n + 9. This is the most important case of the section, a last goal that saves nothing, and it is the one that I could not follow on paper.
- Smallest fix: print the two clauses of the walk under the paragraph on `count`, mark the goal that leaves the choice point, and drop two of the later sentences about Chapter 9 to make room.

### 12. 8.9: "Write a version that does not."
- Exercise problem, low
- The solution needs an extra argument that carries the sum so far. No earlier chapter names this technique, as far as the digest shows, and the section does not prepare it. I know it from another language. Somebody who does not would look for a cut or another order of goals. (`S is X + T` first gives an instantiation error.)
- Smallest fix: a hint in the question: "Use a helper with a third argument for the sum of the items already seen."

### 13. 8.10: "Cell 104 now belongs to somebody else, and A1 still leads there."
- Missing step, low
- The explanation stops one step before the damage. That the answer becomes `X = lost` is mentioned only in the caption of Interactive 8.9, as a question without a printed answer. With four predicates called any, same, first and second I had to write out the cells to see it: cell 104 is now Y2 of `second`, its X, and refers to cell 0. So `same(Y, lost)` follows 104 to 0 and binds the query's variable.
- Smallest fix: finish the paragraph with these two sentences, and let the interactive ask something else (for example, at which step the right side takes its extra cell).

### 14. 8.11: "const isCatch = c[this.b + 1] === program.catcher && open.has(c[this.b + 2]);"
- Difficulty jump, medium
- This is the largest step of the chapter, at its end, and the opening paragraph does not announce it. `program.catcher` is explained nowhere. I worked out that it must be the number of line 9 of `catch/3`, which is how a catch's choice point is recognised. `open` is a method in the listing before and a set here. `mem.build(ball)`, `load(-1)` and `load(-2)` have to be decoded at the same time. The three bullets under the listing and the example with `member` were what I understood it from. The listing added little.
- Smallest fix: keep the code of `catch/3`, `end_catch`, the three steps and the example, say in words that a catch's choice point is recognised by its next instruction (line 9) and its environment, and leave the listing of `raise` to the library's source.

### 15. 8.8: "Here is the part of the compiler that decides these things."
- Pacing, medium
- This listing and its explanation take about 220 words, no exercise or later section uses them, and several names stay unexplained (`lastCall`, `g.to`, the third argument of `terms`). It also breaks the line from "give the frame up before the last goal" (8.8) to "but is it free then?" (8.9). It is the largest single piece that I would not miss. These are the places where I lost nothing when I skipped them, with rough savings:

| Place | Cut | Words |
|---|---|---|
| 8.8 | the listing of `clause`, `goal`, `leave` and the paragraph under it; keep one sentence with the rule of finding 3 | 180 |
| 8.4 | the `path` listing with its question and answer, replaced by the two-owner listing | 60 |
| 8.4 | the `try`/`catch` around `step`, which belongs to 8.11; the line with `this.backtrack()` is enough | 20 |
| 8.5 | the box "E is not the top of the stack" (Figure 8.3's caption says it already) | 20 |
| 8.5 | the paragraph on two stacks, except its last sentence | 30 |
| 8.8 | the sentence on the 1980 system | 25 |
| 8.9 | two sentences on what Chapter 9 will do better | 40 |
| 8.10 | the paragraph "One could avoid all this" with the measurements | 60 |
| 8.11 | the listing of `raise` | 95 |
| 8.11 | the listing of `metacall`; the paragraphs around it say the same in words | 55 |
| 8.11 | the paragraph on the built-ins of Chapter 5, down to one sentence | 30 |
| 8.1 | the sizes of the two areas in the library, and "Come back to it after each section" | 45 |

  Together about 660 words. The additions asked for above cost about 200, so 8.7 or the key points would have to give up a little more to reach the full 10 percent (about 900 words).
- Smallest fix: make the first, second and ninth cut. They remove the most, and they remove the parts that I found hardest to connect with the rest.

## What worked

- The table in 8.1. It gave every later section a reason, and 8.2 to 8.6 fill it row by row.
- Check 8.1. The endless loop shows why CP must be kept before the environment is introduced.
- 8.5's question "Why must it stay?" with the state after the first answer, and then `room` as the answer in one line.
- The before/after listing in 8.8, followed at once by 8.9: last is not enough. Check 8.3 and Exercise 8.5 test exactly this.
- The ends left loose in Chapter 7 are tied up: arguments saved in the choice point, the missing instruction of `append`, a safe place for the caller's variables. The order of heap and stack from 8.1 gets its reason in 8.10.

## The one structural change I would make

Let one program carry 8.4 to 8.9: print the complete numbered code for two owners and two cities once, in 8.4, in place of the `path` listing, and refer every instruction number, frame and drawing in 8.5, 8.6, 8.8 and 8.9 to it, with all stacks drawn in the same direction as the words "above" and "below".

## Can I now...

- **Write the code for a clause body and say which variables need a place outside the registers?** Yes for goals in a row, once I had found the rule for `allocate` myself (finding 3). No for an if-then-else with something behind it (finding 10). My example is `deal(A, B) :- wants(A, T), T > 5, sells(B, T, P), pay(A, B, P).` The parts are head and wants, then the test and sells, then pay. All four variables are permanent, A Y1, B Y2, T Y3, P Y4. The code is `allocate 4, get_variable Y1, A1, get_variable Y2, A2, put_variable Y3, A2, call wants/2, put_value Y3, A1, put_constant 5, A2, builtin >/2, put_value Y2, A1, put_value Y3, A2, put_variable Y4, A3, call sells/3, put_value Y1, A1, put_value Y2, A2, put_unsafe_value Y4, A3, deallocate, execute pay/3`. It ran and gave the right answer, with 7 words of stack.
- **Draw what a run has in memory at any moment?** Yes, but nothing in the chapter made me do it. For `?- home(rex, C).` with the cut, before instruction 19: at 100 the choice point for `home` (B 0, next 13, E 0, CP 0, trail 0, heap 1, n 2, CON rex, REF 0); at 109 the environment (E 0, CP 0, n 3, Y1 INT 0, Y2 REF 0, Y3 CON ann); at 115 the choice point for `owner` (B 100, next 2, E 109, CP 19, trail 0, heap 1, n 2, CON rex, REF 114). The trail holds 114. After the cut B is 0 and the next frame begins at 115. The run on my machine shows the same cells.
- **Predict when a call gives back the memory of its clause, so that a loop runs in constant space?** Yes. My example is `all([]).`, `all([X|Xs]) :- good(X), all(Xs).` with `good(1).` and `good(2).` For a list of 2s, `good` succeeds with its last clause and leaves nothing, so I predicted a constant 12 words (environment 4, choice point of `good` 8). For a list of 1s every item keeps 4 + 8, so 12n + 8. Measured: 12, 12, 12 and 20, 44, 128 for 1, 3 and 10 items.
