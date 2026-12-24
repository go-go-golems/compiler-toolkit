# Student review of Chapter 2, "Terms and unification"

I read Chapter 1 first, then Chapter 2 from top to bottom, and worked every exercise and check before reading its answer. I also typed in the chapter's own `deref`, `bind`, `unify` and `occurs` and ran the examples on them. All printed answers are correct as stated: the table of six pairs, Exercises 2.1 to 2.3, Checks 2.1 to 2.3, the five-step run, the counts 6 and 119, and 2, 6, 38, 1,446. Two of them do not agree with the code printed next to them (findings 6 and 9).

Findings: 2 high, 9 medium, 6 low. Line numbers refer to `chapter.txt`.

## High

### 1. 2.3 Making two terms equal, by hand: "If the two terms share a variable name, they share the variable"
- Category, severity: confusing or contradictory, high (lines 61, 65, 74, 102, 211)
- What happened to me as a reader: Section 2.2 taught me to ask what two terms have in common, meaning a term that is an instance of both. I used that on pair 5, f(X, b) and f(a, X). f(a, b) is an instance of the first (X = a) and of the second (X = b), so they have a common instance. The table says "none". The sentence at line 65 is the reason, because one substitution now has to serve both terms, but nothing tells me that the question has changed since 2.2. Section 2.4 then says "Look again at Interactive 2.2" as if the two ideas were the same, and 2.6 says that "whenever a pair has a common instance among all small variable-free terms, unification succeeds", which pair 5 refutes if I use the word as 2.2 defined it.
- Smallest fix that would have helped: At line 65, add two sentences: "In Section 2.2 each term could be filled in by its own substitution. A unifier is one substitution for both, so f(X, b) and f(a, X) have the common instance f(a, b) and still no unifier; the two questions agree when the terms share no variables." Then say "common instance under one substitution" at line 211.

### 2. 2.9 Toward a reusable API: "unify the goal with the head"
- Category, severity: missing step, and in the wrong place, high (line 294)
- What happened to me as a reader: This is what the chapter was for ("the operation that makes the list unnecessary"), and it is one paragraph under an API table. I tried my own goal, path(b, X), with the same rule path(X,Y) :- edge(X,Y). By the rule at line 65 the two X are one variable, so I get X = b, then Y = b, and the body reads edge(b, b). That is wrong: I asked for everything reachable from b. The code does the same if the X is shared. The example in the text works only because its goal variable happens to be called Q. The only hint that the head needs new variables is half a sentence in 2.7 ("a head's variables are new"), which I could not understand there. The example also uses the rule without Z, so I never saw what happens to a variable that occurs only in the body, which is the case that had 64 instances in Chapter 1.
- Smallest fix that would have helped: A short section of its own, before the API table, with three steps: give the rule new variable names; unify the head with the goal; read off the body. Do it once for path(b, X) with path(X1,Y1) :- path(X1,Z1), edge(Z1,Y1), which leaves path(b, Z1), edge(Z1, X), and show the wrong result without renaming.

## Medium

### 3. 2.1 Terms: "A compound term is not a function call"
- Category, severity: across chapters, medium (lines 12 to 19)
- What happened to me as a reader: I was told what a compound term is not, but not whether it is a fact. flight(zurich, oslo, ...) looks exactly like edge(a,b), and in Chapter 1 the name in front was a relation and "every fact is a piece of text". In 2.2 the example p(X, Y) "describes pairs", so I was unsure whether p was a relation or a functor. Not until line 294 are goals and heads treated as terms, and nobody says so.
- Smallest fix that would have helped: One sentence after line 19: a fact, a rule's head and each condition in a body are written in the same form, and from here on the engine stores them as terms too; what makes edge(a,b) a fact is where it stands, as a clause of a program.

### 4. 2.1 Terms: "With lists, a route can be an argument"
- Category, severity: missing example, medium (lines 10 and 32)
- What happened to me as a reader: The section opens with a good question: which route leads from a to d? I waited for the rule that answers it, and it never comes, here or later. No clause in the chapter contains a list or any other compound term except same(X, X) goals. So I accept that rules now have infinitely many instances, but I have not seen a program that needs one, and I could not write it.
- Smallest fix that would have helped: Show the two clauses, for example route(X,Y,[X,Y]) :- edge(X,Y). and route(X,Y,[X|R]) :- edge(X,Z), route(Z,Y,R)., with one instance of the second. The cycle a, b, c then gives longer and longer routes, a better reason for "infinitely many" than f/2. The same rule could return as the example for finding 2.

### 5. 2.3 Making two terms equal, by hand: "There are only six kinds of step."
- Category, severity: missing example, medium (lines 79 to 92)
- What happened to me as a reader: The next thing is the puzzle, and the steps exist only as six labels beside its buttons. The text never names them, never shows a list of equations changing, and never says when to stop or how to read off the answer; that is in the figure's instruction line. The first worked list is the answer to Exercise 2.1. Chapter 1 did a run by hand in the text before it asked me to do one.
- Smallest fix that would have helped: Before the figure, write out pair 2 as a list after each step (split: X = a, g(X) = Y; substitute: g(a) = Y; swap: Y = g(a)), naming each step, and finish with "every left side is now a variable that occurs nowhere else, so the list is the unifier".

### 6. 2.6 The algorithm in full: "of two variables, bind the younger"
- Category, severity: confusing or contradictory, medium (lines 134, 151 to 155, 174 to 175, 264)
- What happened to me as a reader: In the code I met a dense line about v, t and swap whose only explanation is this comment. The reason comes two sections later in 2.8. Worse, what I had just practised is the opposite. Figure 2.2 binds X to Y, and Exercise 2.2 binds A to B and C to D and tells me to "bind B to D". With the variables created in the order A, B, C, D, the printed unify binds D to B, and deref(A) then follows two references, not three. I thought I had misread the condition.
- Smallest fix that would have helped: Either reverse the arrows in Figure 2.2 and Exercise 2.2 so that they follow the rule, or say in 2.5 "for now we choose the direction ourselves". Beside the listing add "either direction is correct; Section 2.8 says why this one".

### 7. 2.4 The most general unifier: "Robinson (1965) proved it, by giving an algorithm that finds it."
- Category, severity: missing step, medium (lines 79, 102, 211)
- What happened to me as a reader: I expected the promised link: the six steps give the most general unifier because no step gains or loses a solution. In 2.3 "without changing its solutions" is only claimed. In 2.4 the result is handed to a paper. In 2.6 the correctness argument is "exactly as when working by hand", which points back to the claim. Nor does anyone ask whether the steps, or the loop in unify, always end, a question Chapter 1 asked and answered for its own loop. The description of the test also puzzled me: with the check off, as in the listing, a random pair such as X and f(X) succeeds, and "the two terms print the same" could then never finish, by 2.7.
- Smallest fix that would have helped: One short paragraph in 2.4: Split, Swap, Drop and Substitute keep exactly the same unifiers; the solved list commits to nothing that the equations did not demand; so it is most general. One sentence on why it ends (each Substitute solves one more variable for good). At line 211, say that the tests run with the occurs check on.

### 8. 2.6 The algorithm in full: "some variables have been bound that should not have been"
- Category, severity: missing example, medium (lines 189 to 191, 291)
- What happened to me as a reader: The chapter never calls unify. I did not see how to build two terms that share a variable, how to switch the check on (opts.occursCheck appears only inside the function), or what is left after a failure. trail and opts are new in the listing although the text says "All parts are ready". I had to invent the failing case: f(X, b) with f(a, X) returns false and leaves X bound to a. The API table says only "false if that is impossible", so I would have walked into this.
- Smallest fix that would have helped: Four lines after the listing, as in Section 1.5: make X once, unify f(X, b) with f(a, X) with an empty trail, and show false, deref(X) is a, and trail holds X. Add "bindings made before the failure remain" to the table.

### 9. 2.6 The algorithm in full: "Do these two terms unify? Decide by looking, then check."
- Category, severity: exercise problem, medium (lines 217 to 220)
- What happened to me as a reader: The first pair is p(f(g(X), g(a)), a, Z) and p(X, a, a). By hand the first argument is a Cycle. But I had just read a function whose check is "switched off by default", and that function returns true for this pair. I did not know whether I was asked about the definition or the code. The caption sends me to step through the pair in the playground if I am wrong, and I cannot tell which answer I would find there. The section that settles this, 2.7, comes next.
- Smallest fix that would have helped: Start the drill with a pair that unifies or clashes, and add to the caption "Judge by the definition of Section 2.3: a variable inside its own value means no". Or move the drill to the end of 2.7.

### 10. 2.7 A variable inside its own value: "in ordinary programs a head's variables are new and the check could not succeed"
- Category, severity: order, medium (lines 245, 252, 256)
- What happened to me as a reader: Until here nothing has said that heads and goals are unified, or what a new variable would be, so the main defence of leaving out the check went past me. "The check could not succeed" can be read two ways: it never finds the variable, or it always says no. Exercise 2.3 follows at once and seems to refute the reason, since the variables of same(X, X) are new too and three of five goals build a cyclic term. The danger is also only stated ("can be unsound"), with no wrong answer shown.
- Smallest fix that would have helped: Put the section asked for in finding 2 before 2.7. Then write "a head variable that occurs once is still unbound and occurs nowhere else, so the check never finds anything; trouble needs a repeated variable, as in same(X, X)". Add one line of unsoundness: with the fact same(X, X)., the engine says yes to ?- same(A, f(A)), and no instance of the fact has that form.

### 11. 2.1 Terms: "the method of Chapter 1 breaks down"
- Category, severity: across chapters, medium (lines 6 and 32)
- What happened to me as a reader: Chapter 1 told me that the least model is "this book's definition of the right answer" for every engine up to Chapter 20, and that check compares an engine with bottomUp. If the instances cannot be listed, bottomUp cannot run and check cannot either. I did not know whether I had lost only the method or the definition too, or what a variable may now be replaced by in that definition.
- Smallest fix that would have helped: Two sentences after line 32: the definition stays, with instances now taken over all variable-free terms, so that the least model may be infinite; only the plan of listing the instances is lost, and tests have to stay with small terms.

## Low

### 12. 2.8 Variables that stand for each other: "compare the three rules for the direction of a binding"
- Category, severity: unexplained figure, low (lines 268 to 275)
- What happened to me as a reader: The text had named one rule, younger to older. The other two, "worst order" and "shorten chains when following them" were unknown when I reached the figure, and it says "classes" where the text said "groups". The paragraph after it explains most of this. "How long can a chain get under each?" is never answered. I got seven bindings for younger to older with eight variables, by always joining the two youngest groups, and could not check it.
- Smallest fix that would have helped: Move the union-find paragraph in front of the figure, name the three rules, and give the answers in the caption or in the figure.

### 13. 2.4 The most general unifier: "unique up to the names of the variables that remain"
- Category, severity: missing example, low (lines 98 and 102)
- What happened to me as a reader: By hand, f(X, Y) and f(Y, Z) gave X = Z, Y = Z. The printed code gives Y = X, Z = X. For Check 2.2 the code gives X = g(Y), Z = Y, which is not among the options. I took that for an error before I connected it with this phrase. Also, applying a substitution was defined for terms, and here it is applied to a unifier.
- Smallest fix that would have helped: Add "X = Z, Y = Z and Y = X, Z = X are both most general; they differ only in which name is left", and say that the further substitution is applied to the right-hand sides.

### 14. 2.2 Substitutions and instances: "one of those terms is above all the others"
- Category, severity: confusing or contradictory, low (line 59)
- What happened to me as a reader: I took p(X, Y) and p(X, X). Below both lie p(a, a), p(b, b) and p(f(Z), f(Z)), and none of these is above the others. The answer should be p(X, X) itself, which is one of the two terms and not below both.
- Smallest fix that would have helped: Say in the caption that a term counts as an instance of itself, so if one of the two terms lies below the other, it is the answer.

### 15. 2.1 Terms: "This subterm is a list."
- Category, severity: order, low (lines 23 to 30)
- What happened to me as a reader: The first figure opens on [oslo|Rest], drawn as '.' with a box called Rest, and a control "draw lists as pairs". Lists, the bar and '.' are explained two paragraphs below it, so my first example of "a term is a tree" was the hardest term in the section.
- Smallest fix that would have helped: Open with date(24, december, 2026) from the text selected, and offer the list as the second example.

### 16. 2.1 Terms: "as the older Prolog systems do"
- Category, severity: across chapters, low (lines 30, 243, 252, 275)
- What happened to me as a reader: Chapter 1 never mentions Prolog in its text. Here it appears as if I knew it, then "the ISO standard's ordinary unification", SWI-Prolog and unify_with_occurs_check/2. Much of 2.7 and 2.8 is about what Prolog systems do.
- Smallest fix that would have helped: At line 30: "Prolog, the best-known logic programming language, whose engines work top-down; its syntax is the one we use." At line 243: "the ISO standard for Prolog".

### 17. 2.7 A variable inside its own value: "Joining a list to another by unifying its open end"
- Category, severity: order, low (line 245)
- What happened to me as a reader: This is the main example of the check's cost, and I have not seen a list with an open end used for joining. I had to work out that a list ending in a variable T becomes longer when T is bound.
- Smallest fix that would have helped: Write it out small: in [1, 2|T], binding T to [3, 4] joins the two lists with one assignment, however long the second is.

## What worked

- The table of six pairs with "Cover the right-hand column", and the paragraph after it that says what each pair is there to show.
- Figure 2.2 and "The term is never touched": I understood binding in place at once, and Exercise 2.2 made me dereference before I was told to.
- The comparison of the six hand steps with the lines of code (line 189), above all that Substitute has become one assignment.
- Section 2.4's reason for insisting on the most general unifier: a guess might have to be repeated forever.
- Interactive 2.6 beside Interactive 2.7: first a loop in memory, then a small structure that is huge on paper. Check 2.3 also tests the younger-to-older rule well.

## The one structural change I would make

Move the use of a rule by unification out of the last paragraph of 2.9 and make it a section between 2.6 and 2.7: rename the rule's variables, unify its head with the goal, read off the body, first with path and then with a route rule that carries a list. It delivers what the opening promises, answers the question that opens 2.1, shows why "share the variable" matters, and gives 2.7 the heads, goals and new variables that its argument and Exercise 2.3 already assume.

## Can I now...

- **...unify any two terms by hand? Yes.** r(X, s(X, Y), Y) with r(t(Z), W, k). Split: X = t(Z), s(X, Y) = W, Y = k. Substitute X and Y: s(t(Z), k) = W. Swap. Result: X = t(Z), Y = k, W = s(t(Z), k), and both terms are r(t(Z), s(t(Z), k), k). The code agrees. I can say that this is most general because Z stays free, but not prove it (finding 7).
- **...explain each line of a working unify function? Mostly.** On q(X, b, X) with q(a, Y, Y), created in the order X, Y: split; bind X to a; Y is on the right, so the roles are swapped and Y is bound to b; the last pair is X and Y, dereferenced to a and b, two different constants, so false, and the trail holds X and Y, both still bound. I can explain every line except why the younger variable is bound (only after 2.8) and why opts is handed on to occurs, which never reads it.
- **...say what it does with a variable that would have to contain itself? Yes.** r(X, s(X)) with r(s(Y), Y): X is bound to s(Y), then s(X) meets Y. With the check: X inside s(X) leads to s(Y), Y is found, false. Without it: Y is bound to s(X), true, and printing X never ends.
- **...use a rule without the list of its instances (the opening's "makes the list unnecessary")? Not reliably.** For path(a, Q) I can repeat the text. For my own goal path(b, X) I got the body edge(b, b), which is wrong, because nothing told me to rename the rule's variables (finding 2).
