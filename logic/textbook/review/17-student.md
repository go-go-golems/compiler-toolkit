# Student report, Chapter 17 (Demand)

I read the digest, Chapter 12, then Chapter 17 from top to bottom. I worked every exercise and self-check on paper and typed the printed code of §17.7 and §17.8 on top of Chapter 12's evaluator. Every printed number that I could recompute came out right: 4/12 and 5/16/20 matches, 21 for path_fb, the whole table of §17.6, 177/79 row tests, 10 matches with stored rows, the rule matches of the chain in §17.10, 40 in Exercise 17.5. I did not recompute the "work" columns, which need Chapter 13's planner. All printed answers to exercises and checks are right, with the reservations below.

### 1. 17.3: "The body has one derived goal, `peer(P,Q)`."
- Missing step or example, **high**
- Every program worked in the text has at most one derived goal in a body, so its call rules contain only input relations. From that I built a wrong picture. Calls are all collected first, then answers are computed. Interactive 17.2 even has me do it in that order ("First collect the calls ... When there are no more calls, compute the answers"), and §17.3 says "The calls go up to ada ... Then the answers come down". In general the answer to one derived goal supplies the next call, so calls and answers grow together. That is the most important thing about the method, and I first met it in the printed *answer* to Exercise 17.4, four sections later. When I did that exercise I did not know whether `path_bf(X,Z)`, an answer relation, was allowed to stand in a call rule. Nothing had shown it. The same hole returns three more times: Interactive 17.5 has a case with two derived goals, §17.7 says "step 2 for each derived goal" and §17.8 says "If a body has two derived goals, its first goals are matched three times", each without an example.
- Smallest fix: after the `peer` run, one short worked body with two derived goals, for example `path(X,Y) :- path(X,Z), path(Z,Y).` for `path(a,Y)`, with its two call rules (one is dropped), the sentence "there is one call rule for each derived goal, and the derived goals before it belong to its body", and three or four lines of the run in which an answer is followed by a new call. Exercise 17.4 can then use another program.

### 2. 17.2: "A call does not promise a needed fact."
- Confusing or contradictory, **medium**
- The example given is `path(a,d)` with the path first, which "gets four answers, although one is wanted". I checked it with the definition of §17.1 (a fact is needed if it occurs in a proof of an answer). On the running graph `path(a,d)` needs `path(a,c)`, that needs `path(a,b)`, and that can come from `path(a,a)`. So all four answers *are* needed, and the example shows the opposite of the sentence it illustrates. I went back to §17.1 because I thought I had misunderstood "needed".
- Smallest fix: use a graph without the cycle. On the chain a, b, c, d the query `path(a,b)` asks `path(a,_)`, gets three answers, and only `path(a,b)` itself is needed.

### 3. 17.4, Exercise 17.2: "Leaving out a goal of a call rule is safe. Adding a goal is not."
- Confusing or contradictory, across chapters, **medium**
- I tried the sentence at once on the rule in front of me and left out `boss(X,P)`. That gives `ask_peer(P) :- ask_peer(X).`, which is not a *safe* rule in the sense of §12.2, and the engine refuses it. So the rule of thumb that I was meant to take away is false in the book's own vocabulary. (In the same answer, "every boss is asked about, and with eli that is 6 calls" made me count 6 bosses plus eli. She is one of the six already.)
- Smallest fix: "Leaving out a goal of a call rule loses no answer, as long as the rule stays safe (§12.2). Adding a goal can lose answers."

### 4. 17.5: "Here is what the engine makes of it:"
- Difficulty jump, **medium**
- Up to here I changed one rule at a time with three named steps. Now six rules appear together, and three things are new in them: the relation exists in two copies, the goal in the body has been renamed to the copy that it asks (`path_ff(X,Z)` inside a rule for `path_fb`), and a magic predicate has no column. The text explains how to find the letters, but not the step "write a copy of all rules of the relation for each new adornment, rename the derived goals, and only then apply the three steps". I found that order in §17.7 ("two passes"), from the code. Afterwards I could do it. No exercise asks me to write a program with two copies, although that is the first promise of the chapter.
- Smallest fix: print the program after the letters and before the calls, which is what `adorn` returns: `path_fb(X,Y) :- edge(X,Y).` `path_fb(X,Y) :- path_ff(X,Z), edge(Z,Y).` `path_ff(X,Y) :- edge(X,Y).` `path_ff(X,Y) :- path_ff(X,Z), edge(Z,Y).` Then the six rules. The two passes of the code are prepared as well. Add one exercise that asks for such a program in full, for example `path(X,d)` with the edge first, which Check 17.3 needs anyway.

### 5. 17.7 and 17.11: "`function adorn(program, query, derived = program.derived)`"
- Unexplained code, **medium**
- The third parameter of `adorn` is not mentioned in the text. In §17.11 the function `whole` returns "relations that are computed completely", followed by "This is what `rewrite` does", and I had to guess that `derived` is there so that `rewrite` can pass the derived relations without those in `whole`, and that it also adds their original rules to the result. The rewritten `ship` program under this way out, the one that the library really runs, is never shown. In §17.8 `stillNeeded` takes `calc = []` out of the rule and never uses it. I searched the chapter for it twice.
- Smallest fix: one sentence in §17.7 ("`derived` names the relations to be asked; §17.11 will pass fewer"), one line in §17.11 with that call, and the resulting rule `ship(X) :- ask_ship(X), module(X), \+ stale(X), tested(X).` beside the unchanged rules for `tested` and `stale`. Remove `calc` or say what it is for.

### 6. 17.8: "With a second derived goal further right, the next supplementary predicate builds on the first."
- Missing step or example, exercise problem, **medium**
- The section has one program, with one supplementary predicate that keeps all its variables. Two of its points cannot be seen there: that columns are dropped (`stillNeeded`) and that one stored relation builds on another. There is also nothing for me to do: Interactive 17.7 only compares totals, and its first question ("One of the three units speaks against the stored matches. Which one, and why?") is answered in the paragraph just above it. I could not tell whether I had understood until I ran the code on a program of my own.
- Smallest fix: one exercise. "Write the supplementary version for `t(X,Y) :- e(X,A), t(A,B), f(B,C), t(C,Y).` asked as `t(a,Y)`. Which columns does each stored relation have?" (I get `sup(X,A)`, then `sup(X,C)`; A and B are dropped.)

### 7. 17.10, Check 17.3: "Write rule 2 with the edge first."
- Exercise problem, **medium**
- After §17.6 and Exercise 17.3, which are all about exchanging the goals of a body, I read this as `path(X,Y) :- edge(Z,Y), path(X,Z).`, the same rule with the edge goal in front. Then the recursive goal is asked as `fb`. I ran it: 4 calls and all 12 facts, so by my reading the option is wrong. The feedback says `bb`, and only then I remembered that "the edge first" is the name of a different rule from §17.1. The case also puzzled me for another reason: in `edge(X,Z), path(Z,Y)` asked as `fb`, the first goal shares nothing with the call, which §17.6 has just called the bad order, and yet it wins here. In rule matches it needs 16, the same as no demand at all.
- Smallest fix: print the rule in the option, `path(X,Y) :- edge(X,Z), path(Z,Y).`, and add to the feedback why exchanging the goals of the old rule does not help on this graph: from d one gets back to every node, so everything is asked for.

### 8. 17.11: "There are two ways out."
- Confusing or contradictory, **medium**
- My first thought at Figure 17.2 was: why not put `\+ stale(X)` last? The text says that there are two ways out, and this is not one of them, so I assumed that it does not work. Then Exercise 17.6 shows exactly that it does: with the positive goal in front the program keeps its layers. I checked `ship` with `tested(X)` before `\+ stale(X)`, and the circle is gone. So the example that motivates the section can be repaired by exchanging two goals, and the text does not say so. It took me a while to find out why this is not a general remedy.
- Smallest fix: two sentences after the figure. "Here it would help to ask `tested(X)` before `\+ stale(X)`. It does not always help:" and a pointer or a small case. One that I found, with every negated goal last, is `p(X) :- n(X), \+ a(X).` `a(X) :- m(X).` `s(Y) :- p(X), t(X,Y), p(Y).` for `s(Y)`. The second `p` goal is asked with values from the first, and the layers are lost again.

### 9. 17.1, Figure 17.1 and Interactive 17.1: "Mark the needed facts, first with the path first, then with the edge first."
- Exercise problem, low
- The figure directly above shows both solutions in red. I copied them. Only the chain at the end was a task.
- Smallest fix: put the interactive before the figure, or start it on the chain.

### 10. 17.3, Interactive 17.3: "Then run the two `path` programs. Which of them saves nothing, and where do its additional matches come from?"
- Order, low
- The two rewritten path programs are printed only after the interactive, so I was running rules that I had not seen. The table that follows them then gives the answer in full.
- Smallest fix: move the last two sentences of the caption, or the interactive, below the two programs, and place the table after it.

### 11. 17.6: "`peer(P,Q)` first, two orders | ff | 2 | 26 | 27"
- Missing step, low
- 26 facts are more than the 23 that exist, and I thought it was a mistake until I remembered the sentence about several copies in §17.5. I also could not get the 10 calls of the second line without listing them (1 for eli, 6 for cora, 3 for ada).
- Smallest fix: "23 in `peer_ff` and the 3 answers once more in `peer_bf`", and the list of the 10 calls in half a line.

### 12. 17.3, 17.6, 17.8: "In the name `sup_2_1`, 2 is the number of the rule"
- Confusing, low
- "Rule 2" is the recursive rule of `peer` in §17.2, the call rule after the rewriting in §17.3, the recursive rule again in §17.6 ("Body of rule 2"), and in the name `sup_2_1` the second of the *copied* rules, as the code shows (`n + 1` over the output of `adorn`).
- Smallest fix: letters for the rewritten rules in §17.3, and "the number of the rule in the result of `adorn`" in §17.8.

### 13. 17.5 and 17.11: "the variables of all goals further left, because a row that fits a goal gives them values"
- Across chapters, low
- §15.1 says that a negated goal gives no variable a value. When §17.11 brings negated goals in, this rule is not corrected, and the printed `adornRule` adds the variables of a negated goal as well. For `p(X) :- \+ bad(X), t(X).` asked as `p(X)` it produced `ask_t_b(X) :- ask_p_f, \+ bad_f(X).`, where X has no value.
- Smallest fix: in §17.11, "a negated goal makes nothing known, so goals that give its variables values have to stand before it", or say that the library arranges this.

### 14. 17.11: "Use the two bounds of §15.4."
- Missing step, low
- The first way out has code and a price. The second has a citation and one sentence of result. I do not know how to run it (is it `whole: []` together with `wellFounded`?), nor when I would prefer it.
- Smallest fix: the two bounds for `ship(app)` in two or three lines, and the call in the library.

## What worked
- Calls first as a table in words (§17.2), then "Read a line of the table as a sentence ... That is a rule" (§17.3). The magic predicate explains itself this way.
- The three steps with a purpose in each title. I could repeat them without looking.
- The table of six orders in §17.6: it shows that more known arguments and fewer calls are both bad guides.
- Exercise 17.2 (three wrong call rules) and Interactive 17.4 (another question to the same program) test exactly the idea of their sections.
- The honest costs: §17.10, Exercise 17.5, and the condition list before the comparison with tabling. The `peer` example carries from the table to the stored rows without a change of data.

## The one structural change I would make
Bring a rule body with two derived goals into the main text at the end of §17.3 (now it exists only in Exercise 17.4), so that the reader sees an answer lead to the next call before adornments, orders, code and supplementary predicates build on it. It can then serve as the example in §17.5 and §17.8.

## Can I now...
- **Rewrite a small program for a query by hand?** Yes. New program: `part(X,Y) :- has(X,Y).` `part(X,Y) :- has(X,Z), part(Z,Y).` `costly(X,Y) :- part(X,Y), dear(Y).` for `costly(bike,Y)`. By hand: `ask_costly_bf(bike).` `ask_part_bf(X) :- ask_costly_bf(X).` `costly_bf(X,Y) :- ask_costly_bf(X), part_bf(X,Y), dear(Y).` `part_bf(X,Y) :- ask_part_bf(X), has(X,Y).` `ask_part_bf(Z) :- ask_part_bf(X), has(X,Z).` `part_bf(X,Y) :- ask_part_bf(X), has(X,Z), part_bf(Z,Y).` The typed code gives the same six. For two copies of one relation, or two derived goals in a body, I was sure only after running the code (findings 1 and 4).
- **Predict from the order of the goals what will be computed?** Yes. Facts: `has` is bike-wheel, wheel-hub, wheel-rim, car-engine, engine-hub, and `dear(hub)`. As written I predicted 5 calls, 6 facts, 10 matches against 12 facts and 12 matches in full. With `dear(Y)` first, `part` is asked as `bb`: 5 calls, 3 facts, 7 matches. Both predictions were right.
- **Say when the rewriting costs more than it saves?** Yes. For `part(X,Y)` with nothing known: 5 calls, 11 facts instead of 8, 19 matches instead of 8. As predicted, `part_ff` computes everything and `part_bf` some of it again.
- **Say when the result can no longer be evaluated in layers?** Yes, for one rule. `ok(X) :- person(X), \+ banned(X), member(X).` with `banned(X) :- member(X), late(X).` loses its layers, because the call rule for `member` contains `\+ banned`. With `member(X)` before `\+ banned(X)` it keeps them. For a whole program I would draw the graph. The text led me to believe that reordering was no way out at all (finding 8).
