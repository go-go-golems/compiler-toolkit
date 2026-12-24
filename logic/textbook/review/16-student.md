# Student review of Chapter 16, Tabling

I typed the library of §16.5, the component code of §16.6 and `improve` of §16.8 into a small machine of my own. I ran the traces of §16.2 and §16.8, the counts, and Exercises 16.1 to 16.4 and 16.6(a) on it. The two memo-table traces of §16.1, `wellFounded`, the other exercises and the checks I worked by hand. **All printed answers are right**: 21,891 calls, the counts 4/16/80 and 8/64/576, the order of answers in Figure 16.2, the ten lines of the `dist` trace, and the answer 2 for `p`.

The promises of Chapter 3 are kept. The program of §3.8 gives four answers and stops, with the recursive goal first and with the edge first. One of them is kept without being named (finding 10).

### 1. §16.6 (line 345): "A new table begins as a component of its own."
- Missing step or example, **high**
- The opening paragraph promises that I can find the tables by hand "whatever the order of the goals in a recursive rule". The printed runs are all for left-recursive rules, with one table. For the edge first I get a figure of the end state and three rules, and I could not get from the rules to the figure. One fact is never said: when the call of path(b,_) has run its clauses and its table is still not complete, **that same call becomes a consumer**. It falls through to `shift` in `tabled`. Until then I took generator and consumer for two different goals, because §16.2 says "path(a, Q) is the generator, and path(a, Z) in clause 2 is a consumer". I also could not see why `tabled` asks `table_complete` after `evaluate`, which ends with `table_close`. Nor is it said which `table_` goal calls `unite`, or that `table_next` now finds nothing for a table that is not a leader.
- Print the run of ?- path(a, Q). with the edge first, in the style of §16.2. This is what my machine did:

  ```
  begin a: b     begin b: c     begin c: a, d
  c asks a, which is open: a, b, c are one component. The rest works for c
  begin d: no answers. d is complete
  c is not the leader: its caller waits for c and works for b
  b is not the leader: its caller waits for b and works for a
  a is the leader: 12 answers are handed over, then a, b, c are complete
  ```

  Add one sentence: "A call that has made a table and finds it still open waits like any other consumer."

### 2. §16.4 (line 175): "Cutting a piece out of the stack"
- Order, difficulty jump, **high**
- §16.2 left me wanting to build the waiting goal, and §16.3 gave me the tool. Then come more than 50 lines of listings on environments, before I have seen the tool used once for a table. It is the hardest section of the chapter, and nothing in §16.5 to §16.8 needs it. When I reached §16.5 I had to go back to §16.2 to remember what we were building. A reader who gives up here misses the core of the chapter for no reason.
- Move the section to just before §16.10, where the machine is the subject anyway. At the end of §16.3 one sentence is enough: "How the compiled machine does this is shown in §16.x. For the library we only need the three predicates."

### 3. §16.2 (line 96): "It is allowed when all clauses of the generator have been run, and every consumer has had every answer."
- Contradictory, **medium**
- I applied this definition to path(c,_) in §16.6. Its clauses have been run, and nobody waits for path(c,_) yet, so every consumer has had every answer. The definition lets me complete it with a and d. The right table is a, d, b, c. What matters there is not who waits *for* the table, but that a goal working *for* it still waits elsewhere. With one table the two are the same, so I did not notice, and §16.6 never says that the definition has changed.
- In §16.2 add "as long as there is only one table; §16.6 deals with several". In §16.6 state the new condition for a whole component.

### 4. §16.5 (line 288): "table_wait(Source, waiting(Answer, Rest, Row, Table))"
- Unexplained code, missing example, **medium**
- This note is the heart of the library, and I never see one. Two things stopped me. First, why are there two tables, Source and Table? In the only run described both are path(a,_). Interactive 16.5 shows the difference ("asks path(a,_), works for path(a,_)"), but the text has no words for it. Second, `step` works only because the note is copied as a whole, so that the Z in Answer is still the Z in Rest. I had to work that out from "Store a copy of W".
- Print the note for the running example and explain its four fields: `waiting(row(Z), <edge(Z,Q)>, row(Q), path(a,_))`, that is, what comes in, what to do, what goes out, and into which table. Say that Z is the same variable in the first two fields.

### 5. Interactive 16.5 (line 319): "The bracket marks the open tables that have to be finished together."
- Order, **medium**
- Tables that finish together are the subject of the *next* section. The caption also sends me to "edge first" here, which means four tables, three of them in one bracket, and goals that work for a table other than the one they ask. The library as I know it at this point cannot even do this. If each table closes itself, as §16.5 reads, path(b,_) is closed with c, a, d, and b is missing. The hint "except for the subject of the next section" (line 259) did not warn me.
- Keep only one-table programs here, and invite the reader back to "edge first" after the three rules of §16.6. The missing path(b,b) would also be a good opening for §16.6: it shows what goes wrong without components.

### 6. §16.6 (line 346): "every table begun after it joins its component"
- Contradictory, **medium**
- Exchange the edges c→a and c→d. Now path(d,_) is begun and completed before path(c,_) asks for path(a,_). By the sentence it joins the component, because it was begun after path(a,_). The code does the right thing, since a completed table is no longer in `this.open`. The reason given has a gap too. "They were all begun on the way from this table back to itself" fails for a→b, b→a, a→c, c→b: path(c,_) is begun by path(a,_) after path(b,_) has returned, and then asks path(b,_). It does belong to the component, but not for this reason.
- Say "every table begun after it that is still open". For the reason: "Each open component was begun while a goal of the one below it was running, so the way leads up the stack, and the new question leads back down."

### 7. §16.6 (line 387): "path(X,Z), path(Z,Y) | n | 80 | 576 | n² (n + 1)"
- Missing step, **medium**
- The table gives three formulas and no reason for any of them. The text after it explains only that the first row needs one table. I got the second row only after finding 1 was clear to me (each of the n tables is read by one consumer, n answers each). The third took me several minutes: for each start, one goal waits for n answers, and each of these makes another goal that waits for n answers, so n · (n + n · n).
- One sentence for each row, or make the second row a self-check and explain the third.

### 8. §16.9 (line 524): "All of these need every answer at once, and a rest is run once for each."
- Confusing, **medium**
- For a goal with a cut behind it, or a goal in a condition, I expected the opposite: only the *first* answer is needed. So the reason did not convince me, and I did the cut cases of Interactive 16.9 by rule and not by understanding. I also could not tell how the library "sees this in table_wait". The answer seems to be the mark that `pack` leaves in the place of a cut barrier (§16.4), but the text does not connect the two. For findall/3, which has no cut, I still do not know how it is noticed.
- Give the reasons apart: `\+` and findall need all answers; a cut or a condition wants to keep one and throw away the others, but the rest is run anew for every answer, and by then there is nothing left to cut. Then name the mark, and say how findall is recognised.

### 9. §16.4 (line 202): "while (cp !== program.behindReset || !this.fits(this.x[1], c[e + 3])) {"
- Unexplained code, **medium**
- To follow `shift` and `pack` I must know what lies at `c[e]`, `c[e+1]`, `c[e+2]` and `c[e+3]`, and that `load(-1)` is Y1. The text gives none of it. I reconstructed the layout from the addresses in Interactive 16.4, which are five apart although only four words are shown. The size word is missing in the picture.
- One line before the listing: "An environment at e holds the older E, CP, its size n, and then Y1 to Yn; `load(-i)` reads Yi." Show the size word in the interactive or mention it.

### 10. §16.1 (line 33): "What should the engine do with a table that is not finished?"
- Across chapters, **medium**
- §3.8 asked a precise question: can the check of §1.6, which gives up a goal that is already being proved further up, be brought back? It showed that c, a and d are then lost, and said that Chapter 16 "finds the right version of the check". I waited for this. The chapter never mentions the check, and the first rule of §16.1 loses only a and d, so I was not sure whether it was the same idea.
- One sentence in §16.2 after "It should wait": "This is the right version of the check of §1.6. A goal that is already being proved is neither given up, as in §3.8, nor started again. It gets the answers of the first one."

### 11. §16.5 (line 257): "A library in thirty lines"
- Exercise problem, low
- The central listing has no self-check and no exercise. I noticed what I had not understood only in §16.6.
- A check such as: "What goes wrong if `fail` is left out at the end of the first clause of run?" (The table is closed with its first answer, before clause 2 has been run.)

### 12. Interactive 16.3 (line 155): "What goes wrong in two questions?"
- Order, low
- Until here the text has not said what happens when `shift` finds no reset, nor that `call(Rest)` stands outside the first one. The answer comes in the solution of Exercise 16.2, after the interactive.
- Add to the list in line 131: "If no reset fits, shift raises an error. A call(Rest) has no reset around it unless you write one."

### 13. §16.7 (line 431): "this.index.place(this.mode ? withoutLast(row) : row)"
- Order, low
- `mode`, `withoutLast` and `improve` belong to §16.8. The note after the listing covers only `improve`.
- Show `add` here without them (three lines), and the extended version in §16.8, where the change is then the point.

### 14. §16.8 (line 470): "the run does not end, for a new reason"
- Missing step, low
- §16.5 says that the query gets its first answer only when the table is closed. Together with this sentence it means that a tabled goal with infinitely many answers gives *none*, where the machine of Chapter 3 at least gave the first ones (append, nat). As a user I would want to know this price of `:- table`.
- One sentence here: "And since the library waits for the complete table, the query does not even get a first answer."

### 15. §16.1 (line 68): "People often call tabling "memoisation for Prolog"."
- Order, low
- This is the first time the word of the chapter's title occurs in the text, and it is not explained. At this point I knew only memo tables, so I could not see what was being compared.
- In §16.2, after the names: "Evaluating goals in this way, with tables, generators, consumers and completion, is called tabling." Put the box after that sentence.

## What worked
- §16.1 and §16.2: two bad rules with their traces, then "It should wait". Interactive 16.2 made me the engine at the right moment.
- The seven-step trace, and the closed-set argument that takes up §1.4 again.
- `price` and `bill`: a tiny example for reset and shift, compared with throw/1 and with the consumer.
- §16.8: the trace with 5 for d, repaired in step 6, then a program where dropping rows goes wrong.
- Exercises 16.4 and 16.5 use the idea on something new.

## The one structural change I would make
Move §16.4 (environments cut out of the stack) behind §16.9, directly before "The same ideas inside the machine". Then the question of §16.2, the tool of §16.3, the library of §16.5 and the components of §16.6 follow each other without a break. The room goes to a printed run with the edge first.

## Can I now...
- **Work out by hand which tables a query fills and when each is complete, whatever the order of the goals.** Left-recursive: yes. Edge first: yes, but only after working out finding 1 for myself. New example: edges p→q, q→p, q→r, r→s, s→r, edge first, ?- path(p, Q). Path(q,_) asks p, which is open, so p and q are one component. Then r is begun, and s, which asks r: r and s are another. That one is complete first, with r: s, r and s: r, s. Then p and q together, with p: q, p, r, s and q: p, r, s, q. My machine agrees, including 12 answers handed over.
- **Say what is left of a goal, store it, and run it several times.** Yes. For `top(Z) :- mid(Y), Z is Y*Y.  mid(Y) :- leaf(X), Y is X-1.  leaf(X) :- shift(need(X)).` the rest of top(Z) has two pieces, Y is X-1 and Z is Y*Y, and none for leaf, whose shift comes last. With 4 and then 6 for the number I get 9 and 25, and the machine agrees.
- **Tell for which programs it is enough to remember answers.** Yes: those in which no goal, directly or through others, asks for a table whose clauses are still running. Take the rules of Exercise 16.3. On a→b, b→c a memo table is enough, because even(a,_), odd(b,_) and even(c,_) finish from the inside out. With b→a it is not, because odd(b,_) asks for even(a,_) again.
