# Student review of Chapter 4: Control: cut, negation and errors

Read: `before.txt`, `chapter-3-full.txt`, then `chapter.txt` line by line with every picture. I typed in the printed code, wrote the helpers it assumes (`unify`, `copy`, a small parser), and ran it. Every printed answer, both printed traces and the counts in Interactive 4.1 (61/7/19 and 67/1/1) came out as printed, and so did the answers to all exercises and self-checks. I saw the interactives only in their starting state. For Chapters 1 and 2 I have only the digest, so "not explained earlier" means "not in the digest or in Chapter 3".

Findings: 1 high, 7 medium, 6 low.

### 1. 4.1: "We call a goal deterministic if it leaves no choice point behind when it succeeds."
- Pacing, low
- I stopped to get this definition right, because it comes with a warning (one answer, and still not deterministic). The word is never used again in the chapter, not even for the size program with cuts, and no exercise asks for it.
- Smallest fix: use it once where it pays, for example after the cuts are added ("now `size(7, S)` is deterministic"), or move the definition to the chapter that needs it.

### 2. 4.3: "ControlMachine is built on the Machine of §3.5 and takes next and backtrack from it unchanged."
- Difficulty jump and unexplained code, low
- The section is about one number, the barrier. The listing also brings two dispatch tables, `byFunctor`, `asGoal`, `unknown`, `proceed` and `save`, so I had to search for the three places where the barrier appears. `save` is not in the list of new things, and nothing uses it until 4.6. No `BUILTINS` entry is shown anywhere, although the API invites me to write one.
- Smallest fix: mark the barrier lines in the listing, say that `save` waits for 4.6, and print one entry, `BUILTINS['=/2'] = ([a, b], m) => unify(a, b, m.trail, m.opts)`. That also closes Exercise 3.3, where I put `=` into `step` by hand.

### 3. 4.4: "A cut is a red cut if some query has other answers without it."
- Confusing or contradictory, medium
- Two things did not fit together. (1) Green is defined for "queries that the program is meant for", red for "some query". By these words the cut in Exercise 4.2(a) is green (known lists) and also red (`last(L, X)` with an unknown `L`). The exercise and Interactive 4.4 say that the colour depends on the queries, but the red definition and the key point do not. (2) I could not tell whether a repeated answer counts. "The two answers become five" counts r2 on Monday twice. In Exercise 4.2(b) the lost answers "could only say yes again", and this is called no change. With `edge(a,b)` and `edge(b,a)`, `linked(a,b)` answers yes twice without the cut and once with it. In Interactive 4.4 I would not know which button to press for such a case.
- Smallest fix: define red with the same words as green ("some query that the program is meant for"), and add one sentence: we compare which answers there are, not how often each one comes.

### 4. 4.5: "The connectives are conjunction and the two of the next section; their arguments are goals again."
- Order, medium
- `asGoal` and `CONNECTIVES` handle `,/2`, `;/2` and `->/2` before I had seen what any of them is for. The comma was the worst. Until now a body was a list of goals, and nothing says that `A, B` can itself be one term with functor `,/2`. Then `CONTROL[',/2']` appears in 4.6 without a word, and `( edge(X, Y), \+ edge(Y, _) )`, `catch((X = 1, throw(bad(X))), …)` and Interactives 4.5 and 4.7 all depend on it. Grouping is not explained either. I had to infer from Figure 4.2 that `C1 -> A ; C2 -> B ; D` is an if-then-else inside an else, and from the tree in Interactive 4.5 that in `r(X), ! -> s(X) ; t(X)` the comma binds tightest.
- Smallest fix: begin 4.6 with "a body is also a term: `A, B` is `','(A, B)`; comma binds tighter than `->`, and `->` tighter than `;`", then show `( A ; B )`, and move the `asGoal` listing there. In 4.5, `call(G)` needs only "a variable goal becomes `call(G)`". One sentence at the start of 4.5 should say why it stands here: if-then-else and `\+` take goals as arguments. The opening paragraph of the chapter does not announce it.

### 5. 4.6: "CONTROL['once/1'] = (m, cell, [g]) => ifThenElse(m, cell, asGoal(g), TRUE, FAIL);"
- Order, low
- `once`, `TRUE` and `FAIL` are in the listing before the text mentions them. Check 4.2 uses `( r(X) -> ! ; true )`, but `true` is introduced only in 4.7. In the same way, the table in 4.7 has the row "stops with an error", and errors come in 4.9.
- Smallest fix: introduce `true` and `fail` in the first paragraph of 4.6, and put "(§4.9)" in the table row.

### 6. 4.7: "Two negations together can say every."
- Exercise problem, medium
- Every `\+` in 4.7 up to this point has a goal whose variables already have values. Exercise 4.4 needs the other case in both parts: `Y` and `_` in (a), and `Y` in `\+ ( member(Y, L), Y > X )` in (b), are unbound when `\+` is reached. That such a variable means "there is no Y at all" is explained in 4.8, with `\+ edge(X, _)`. I guessed it for (a), and I did not know whether it was allowed. Then 4.8 opened with a warning about unbound variables, and I doubted my solution.
- Smallest fix: move Exercise 4.4 behind the rule in 4.8, or bring the example `?- node(X), \+ edge(X, _).` (answer d) forward into 4.7.

### 7. 4.7: "What it concludes does follow, if we take the clauses for a predicate to be all the ways in which it can hold."
- Missing example, low
- This is the whole justification of the rule, in two sentences, and I could not say it in my own words afterwards. The next box shows only the failing case (a forgotten edge).
- Smallest fix: one instance. "Read the four edge facts as: `edge(X, Y)` holds exactly for these four pairs. Then 'no edge from d to a' is a consequence."

### 8. 4.8: "If not, will answers be lost or added?"
- Missing step, medium
- Interactive 4.6 asks me to predict this. The text gives one example of each kind and no way to tell them apart. I had to work it out: an unbound outside variable lets the inner goal succeed too easily, so one `\+` fails too often and answers are lost; under a second `\+` the mistake is turned round and answers are added. There is a second gap in recognising such cases. In `?- safe(X), machine(X).` no `\+` is visible, and the variable that has to be bound is the one in the head of `safe`.
- Smallest fix: put that sentence after the danger/safe example, and add "the head counts as outside, so look at how the clause is called".

### 9. 4.9: "What should happen at the goal X is abc + 1?"
- Across chapters, medium
- `is` appears here for the first time. Chapter 2 taught that nothing in a term is evaluated, and Exercise 3.3 mentions only `X = Y` and `X < Y`. So I asked whether `X is 1 + 2` differs from `X = 1 + 2`. It does (3 against the term `1 + 2`), and the whole running example, `S is X + T`, rests on this.
- Smallest fix: before the question, write "`X is E` evaluates the expression E and unifies X with the number. `X = 1 + 2` would bind X to the term."

### 10. 4.9: "total(L, S) :- catch(sum(L, S), error(type_error(_, _), _), S = unknown).  % 3"
- Difficulty jump, high
- This was the only place where I had to go back three times. The first `catch` that I see has a catcher nested two deep. The shape `error(Kind, Details)` is explained only at the end of the section, after about 70 lines and three listings, and `type_error(evaluable, abc/0)` is used in the table before that. In between come the frame, two JavaScript classes, four error constructors, and JavaScript's own `throw` and `catch` in the same lines as Prolog's `throw/1` and `catch/3`. The route of a ball is never written down in one place. The idea itself is easy once found: walk along the goal list to the first frame whose catcher fits.
- Smallest fix: start with `?- catch(throw(oops), oops, X = caught).` and one ball that passes an inner catch. Then give the table of error kinds, then `total`. Before the listings, state the route in one line: `throw/1` or a built-in throws a `Ball` in JavaScript, `step` catches it, `raise` walks the goal list.

### 11. 4.10: "Say through which port control passes next."
- Exercise problem, medium
- Interactive 4.8 opens on `book a room`, line 6 of exactly the run whose complete trace is printed just above it. I could read off every answer. The program that would test me, `no edge to a`, comes second, and it needs a fact that only the caption gives (the argument of `\+` has its own box).
- Smallest fix: open with a program whose trace is not on the page, and move the sentence about the box of `\+` into the text. Say there too that the `true` and `fail` inside `\+` get no box, because otherwise my trace for Exercise 4.6 has extra lines.

### 12. 4.10: "If it is inside a box that we had left, that box is redone."
- Missing example, medium
- The rule speaks of one box, and in the printed trace a failure never passes more than one port of a kind. I tried `p(X) :- q(X), r(X).`, `q(X) :- s(X).`, `s(1). s(2). r(2).` When `r(1)` fails, the choice point is in the box of `s`, which is inside the box of `q`. Are there one or two redo lines, and in which order? The machine prints `redo q(X)` and then `redo s(X)`. When a goal deep inside fails for good, there are several fail lines, innermost first. I found the order only in two code comments. Predicting a trace is a promise of the chapter's opening.
- Smallest fix: extend the rule ("every box that we had left and that contains it is redone, outermost first; boxes fail innermost first") and show five lines of a nested trace.

### 13. 4.10: "finally { this.pass('exception', left, openBoxes(this.goals)); }"
- Unexplained code, low
- The text says that there are four places and four ports. The listing reports a fifth, and no word is said about it until the caption of Interactive 4.9, two figures later.
- Smallest fix: one sentence after the listing: a ball leaves boxes in a fifth way, which `raise` reports as `exception`.

### 14. 4.11: "CONTROL[functor] = (machine, cell, args) => …"
- Exercise problem, low
- The claim of the chapter is that each construct is a short operation on the goal list and the choice points. No exercise lets me test that by writing one. All exercises are about using or predicting. Chapter 3 had Exercise 3.3 for this.
- Smallest fix: one exercise after 4.7, for example "add `ignore(G)`, which proves G once if it can and succeeds in any case". It is one line with `ifThenElse`.

## What worked
- One booking example carries the cut, the barrier, Exercise 4.1 and the trace. By 4.10 I knew the program by heart and could look at the ports only.
- The table of choice points after each step in 4.2, followed at once by the rule and by Interactive 4.2. After it I never doubted what a cut removes.
- "The arrow is a cut" with Figure 4.2 and the table of three barriers: if-then-else, `once` and `\+` came almost for free.
- The trap `size(7, large)`, its explanation and its repair, and the later remark that if-then-else avoids it.
- `\+ edge(X, a), node(X)`: seeing which question the machine answered instead, side by side with the intended one.

## The one structural change I would make
Split 4.9 in two. First what a program sees: `is`, a third outcome, `throw` and `catch` with a one-word ball, the table of error kinds, `total`, Exercise 4.5. Then how the machine does it: the frame in the goal list, the route of the ball, the listings, Interactive 4.7. This is the order that already works for the cut (4.2, then 4.3).

## Can I now...
- **say which choice points such an operation removes and whether that changes the answers?** Yes. `ok(X) :- p(X), X > 1, !.` and `ok(9).` with `p(1). p(2). p(3).` and `go(a). go(b).`, query `?- go(Y), ok(X).` At the cut with X = 2 the stack holds go:2, ok:2, p:3. The barrier is 1, so ok:2 and p:3 go and go:2 stays. The answers are X = 2 for a and for b. Without the cut there are six (2, 3 and 9 for each), so it is red. The run confirms this.
- **recognise the negated goals that give wrong answers?** Yes for a `\+` that I can see. With `item(a). item(b). item(c). sold(b).`, `item(X), \+ sold(X)` gives a and c, while `\+ sold(X), item(X)` gives nothing: answers lost. `\+ \+ sold(X), item(X)` gives a, b and c instead of b: answers added. I had to find the lost/added pattern myself (finding 8).
- **predict, goal by goal, what a debugger will report about a run?** Partly. For flat programs yes: Exercise 4.6 came out right. For the nested program of finding 12 the rule in the text leaves the number and order of the redo lines open, and I needed the listing to settle it.
