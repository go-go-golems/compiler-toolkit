# Student report on Chapter 18, "Specialisation: other machines and native code"

Read after the digest of Chapters 1, 2, 3, 6, 7, 12 and 14, and after Chapters 8 and 13 in full. All eleven pictures were opened at their places, in their starting state. I typed in `value`, `run`, `compile`, `follow` and `codeFor` and ran them. The 62 and 79 steps, the 107 tokens, 2n + 10, 5n + 26, 3n + 13, and the factors 18 and 35 all come out as printed. All printed exercise answers agree with mine, except where a finding says otherwise.

### 1. 18.10: "A step is a lookup, a row taken in hand, or a row handed to add"
- Confusing or contradictory, high
- In 18.1 "A step is a call, a test, the reading of a field, or an operation on two values", and specialising takes `value` from 62 steps to 3. In 18.10 the same word means only the work that stays, and what specialising removes is called a question. Then 18.11 says "Specialising removes questions about steps", and an index "removes steps". With the definition from 18.1 in my head this is false: I had just seen specialising remove 59 of 62 steps. This is the main conclusion of the chapter, and I had to go back three times to see that the word had changed. Between the two definitions, 18.4 to 18.6 count a third thing, dispatches, and nobody says that a dispatch is a question too.
- Smallest fix: use two words from the start. In 18.1, split the 62 into 3 steps of work and 59 questions about the expression. In 18.4 add "a dispatch is such a question". Then 18.10 and 18.11 need no new definition.

### 2. 18.7: "seven of the eight questions are answered"
- Confusing or contradictory, high
- One of the seven is "Is it older than the newest choice point, so that the binding goes on the trail?" The declaration says that A3 is an unbound variable. It does not say how old it is. By §6.8, in `?- member(X, [1,2]), append([1], [2], Z).` the Z of the query is older than the choice point of `member` and must go on the trail; with no choice point it need not. Interactive 18.5 gives the test "A question is answered if the declaration alone says what the answer is, for every goal of this kind". By that test I select this question as open, and by the text that is wrong. So careful use of Chapter 6 leads to the wrong answer.
- Smallest fix: one sentence on why the question disappears. For example: in such a language an output is not a variable that waits to be bound but a place that is written before anybody reads it, so there is nothing to undo. Otherwise count two open questions, in the text and in the interactive.

### 3. 18.2: "env gives each parameter its value or its code"
- Confusing or contradictory, medium
- Section 18.1 has just taught me that `env` is the late input. A page later `env` is a parameter of `partial`, and it is what the partial evaluator has in hand now. The example to be specialised is `value(e, env)`, so both are present at once: `partial`'s `env` maps the parameter `env` to code. The same happens with `value`, which is the function, and also the field that means "known now". I read `if (x.is === 'name') return env[x.name]` as the late lookup `env[e.name]`, and thought the code was wrong.
- Smallest fix: call the parameter of `partial` something else, such as `now` or `given`, and show it once for `power` with n = 3: `{ x: { code: x }, n: { value: 3 } }`.

### 4. 18.2: "A call is replaced by the body of the function (partialCall, not shown)"
- Missing step or example, medium
- The first two cases are easy, and this third one is the hard one. All of Exercise 18.1, the Careful box and Interactive 18.2 depend on it, but it is the part that is not shown. The prose rule is also not complete. In 18.3 `run` leaves two functions, although the rule gives one, `(a) => a + 3 < 10 ? run_1(a + 3) : a + 3`. The parenthesis there ("It gets a function of its own") is a new rule. If I try my own function in Interactive 18.2, I cannot tell when a second function will appear.
- Smallest fix: print `partialCall`, or carry out one call in four lines for `power` with x = 2: known arguments {x: 2}, not seen before, so new name; body; the inner call has {x: 2} again, so write a call. Put the rule about a late argument that is used twice into the list in 18.2.

### 5. 18.3: "a program that turns any interpreter into a compiler"
- Difficulty jump, medium
- I can follow the first line of the table because I have done it. The second and third lines come with one sentence of explanation ("it can be specialised too"). I had to write down for myself which input is early in each, and I needed several tries for "the partial evaluator, for the partial evaluator". The next paragraph then does not use the third line at all.
- Smallest fix: write the three lines as calls, with a name for the partial evaluator: `pe(value, e)` is a function of env; `pe(pe, value)` still waits for an e, so it is a compiler; `pe(pe, pe)` still waits for an interpreter. Or say that the third line is only for the curious.

### 6. 18.4: "We count for each pair how often the second instruction was carried out right after the first"
- Confusing or contradictory, medium
- By this definition the table is wrong. The listing just above shows `get_constant` directly after `try` and `trust` directly after `get_constant` in every round. For 30 items there are 465 calls of append and 31 of reverse, so `try`, `get_constant` occurs 496 times, more than the 465 at the top of the table. I looked for it for a while. Then I understood that pairs that may not be merged are left out. The 31 for `allocate`, `get_list`, with 30 items, also puzzled me: it seems the run is continued until no answer is left, which is not said.
- Smallest fix: "We count, among the pairs that may be merged, ...", and "until there are no more answers".

### 7. 18.6: "goes on in the same way inside the methods"
- Missing step or example, medium
- The section and the chapter are named after native code, but there is no example of it, not even in JavaScript. The function that is shown still calls `m.get_list(1)`, so it is a chain of calls. It also contains the mode tests that 18.5 had just removed. So I know that native code removes operands and dispatch, and I could not write the next stage for one instruction. (Also, `m.execute(append/3)` is printed as JavaScript, where it is a division.)
- Smallest fix: take one method further, for instance `get_list(1)` and `unify_variable(4)` in read mode with the methods written out: the dereferencing loop, the test for a pair, and `x[4] = cells[s]`. Mark what is known (1, 4) and what depends on the goal. This would also prepare the eight questions of 18.7.

### 8. 18.6: "The price is what it costs to compile one instruction, in dispatches"
- Order, missing step or example, medium
- The cost model of Interactive 18.4 appears for the first time in its caption, and the question is "When should a predicate be compiled?" The text only says that compiling must "come back". I could try all ten bars, but I could not predict one. The method for such a question, comparing the cost of building with the saving in each run, comes four sections later with the break-even point. The paragraph after the figure then states the result.
- Smallest fix: before the figure, one predicate worked out: it has so many instructions, so compiling costs 20 times as many; a call saves so many dispatches; so it pays after so many calls. Then 18.10 can refer back to it.

### 9. 18.7, Exercise 18.3: "What changes for len(out, in)?"
- Exercise problem, medium
- The text above has just said that "the goals of the body are put in an order in which each variable gets its value before it is used". I tried this for `len(T, M), N is M + 1` with N given. `is` needs M, and the recursive call in the mode (out, in) needs M as well. No order works, so this predicate cannot be compiled in that mode. The printed answer speaks only about the head and the choice point. I thought I had made a mistake.
- Smallest fix: ask about the head only and say that the body would need another goal in place of `is`. Or make it a question: "Can the body be ordered?"

### 10. 18.9: "find lists the columns to look up and check those to compare"
- Missing step or example, medium
- The plan is first a table with a[0], a[1] and words such as "all rows". Then `follow` reads a different object, with `steps`, `find`, `check` and `row`, and places written [0, 1]. This object is never printed. To run the code by hand I had to invent `find: [[0, [0, 1]]], check: []` from `find.map(([c]) => c)`. In the only example `check` is empty, so I do not see what it is for. (Interactive 18.6 asks about exactly these cases, a constant and a variable that occurs twice.)
- Smallest fix: print the plan object for the path rule under the table, and one step with a check, such as `loop(X) :- edge(X,X)`, with its line of code.

### 11. 18.10: "5n + 26"
- Missing step or example, medium
- The opening promises that I can work out when building pays. Here all formulas are given, and Exercise 18.5 only asks me to solve inequalities with them. "One look at a part of the rule or the plan" did not tell me how to count. By trying I found a rule that gives the printed numbers: for the join, one question for a goal and one for each argument whenever a goal is begun, one for each argument for every row, and three for the head, which makes 5 for each of the n + 2 matches. The 7 and 14 questions for building I could only guess. The equal weight of a step and a question is not discussed either, except in brackets in the caption of Interactive 18.7. It matters: if a step costs as much as 10 questions, generated code costs 80 percent of the rule and not "about a third" (18.11).
- Smallest fix: count one small case in the text, goal by goal, for n = 5 (20 steps, 51 questions), and print the generated code with the 107 tokens. Then add an exercise that asks for the count of a new rule. Move the remark on the weight from the caption to the text of 18.11.

### 12. 18.3: "If you have not read Part II, go on with Section 18.9 now."
- Across chapters, medium
- The route is good, but the rest of the chapter does not hold for this reader. 18.10 says that merged instructions "removed 22 percent of the dispatches", 18.12 has rows for merged instructions, compiling during the run, and modes, and Interactive 18.9 offers these as three of its six answers. Dispatch, merged instruction, profile, guard and mode are all defined in the part that was skipped.
- Smallest fix: a line at the start of 18.9 for those who come from 18.3, with the three ideas in a sentence each. Or send them back to 18.5 and 18.6 before 18.12.

### 13. 18.4: "3  trust 6"
- Confusing, low
- In Chapter 8 the numbers on the left were addresses, and `trust 6` led to the line with number 6. Here the left numbers count dispatches, but the operands are still the old addresses. Line 6 is `unify_variable A1`, so I followed the jump to the wrong place.
- Smallest fix: number the lines with the addresses of §8.8 (1, 3, 2, 6, 7, ...), or say what the left column counts.

### 14. 18.4, Exercise 18.2: "Which pairs may be merged?"
- Exercise problem, low
- It is a loop, so after the last B comes the first A, and by the definition of a profile the pair B A occurs 99 times. The answer explains why C A is excluded and does not mention B A.
- Smallest fix: add half a sentence: "nor B A, since the loop jumps back to the first A".

### 15. 18.8: "These clauses are ordinary Prolog and run on our machine."
- Missing step, low
- The clauses now have three arguments, but the comparison is made for `?- home(rex, C)`. With which third argument does the query start? I guessed `true`. There is also no exercise in which I turn a clause into its binary form, although 18.8 prints the function that does it.
- Smallest fix: write the query as `?- home(rex, C, true).`, and let Check 18.2 or a new exercise ask for the binary form of a clause with three goals.

### 16. 18.8: "the clause can be recovered from its code"
- Across chapters, low
- This is given as an advantage over the machine of Chapter 8. But Chapter 7 promised and taught that a disassembly can be read back into its clause head. I did not see what is different here.
- Smallest fix: say what the WAM loses, or leave the half sentence out.

### 17. 18.10: "With 40 pages it saves 226"
- Confusing, low
- n counts the pages besides the home page, so n = 40 is "41 pages" in 18.7, 18.8 and 18.11. Here it is "40 pages", and in Exercise 18.5 "the site has 400 pages" stands for n = 400. I first put in 399.
- Smallest fix: write "n = 40" and "n = 400".

### 18. 18.8: "The WAM is one answer to the question of what to work out early."
- Missing motivation, pacing, low
- After 18.7 I expected the Datalog engine or the cost. Instead there are three systems in a row, each with its own idea. For binary clauses I learned only from the table at the end which question is answered earlier. The opening of the chapter does not announce this section, and nothing after it uses it.
- Smallest fix: begin each of the three with what is decided earlier or later than in the WAM, in the words of the table. Name the comparison in the opening paragraph, if it is to stay in the main line.

## What worked
- 18.1: one expression, seven nodes, "can its value be computed now?", and three operations left. I understood the whole idea there.
- The recipe "take the interpreter, keep the questions about the program, and write code in the place of everything else", with `value` beside `compile`, and again `follow` beside `codeFor`.
- `power` with n known and with x known, and the Careful box: they show when knowing something early is worth nothing or does not end.
- The table of merges chosen for one program and used for another, and the honest "Do not read the counts as time".
- 18.11, where the same `near` as in Chapter 13 shows that the join order beats generated code; Check 18.3 tests exactly this.

## The one structural change I would make
Separate questions from steps of work in 18.1, and use this one measure through the whole chapter: 59 questions and 3 steps for `value`, a dispatch as a question in 18.4, the eight questions of 18.7, the questions of the join in 18.10. Introduce the cost of building and the break-even point with it, before Interactive 18.4 needs them. Then 18.10 only applies the measure to a rule, and the conclusion of 18.11 follows and does not contradict the beginning.

## Can I now...
- **Write down the program that remains for a small evaluator and one input?** Yes. My evaluator: `holds = (f, env) => f.op === 'var' ? env[f.name] : f.op === 'not' ? !holds(f.a, env) : holds(f.a, env) && holds(f.b, env)`. With f = and(x, not(y)) known, `holds_1 = (env) => env.x && !env.y` remains. I ran both on all four values of x and y, and they agree. With recursion I am sure only when at most one function remains (finding 4).
- **Choose from a count which instructions to merge?** Yes. A loop X Y X Y Z, 50 rounds, no jump into the middle: X Y occurs 100 times, Y X and Y Z 50 times each. Merging X Y leaves 150 of 250 dispatches. Then the pair of two merged instructions occurs 50 times, and merging it leaves 100.
- **Work out when building pays, and when an index or a better order helps more?** Half. My rule: `hit(X,Y) :- mark(Y), edge(X,Y)`, with 2 marks and 20 edges into each. With the counting rule that I had to find myself (finding 11), the join asks 2 + 4 · 2 + 5 · 40 = 210 questions. The code has 84 tokens, so at a price of 3 building costs about 262, and it pays from the second run on. From the text alone I could not have made this count. The second half I can do: if the rule began with edge and few rows fitted mark, I would first change the order, because this removes steps and grows with the data.
