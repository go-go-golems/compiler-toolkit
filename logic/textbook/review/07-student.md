# Chapter 7, student reader

I typed the chapter's functions into scratch files and ran every printed example and every exercise. All printed answers and all counts that I could reproduce are right (818 → 44 cells, 259 attempts and 12 answers, 49 and 38 accesses). The findings are about order, missing steps and missing sentences.

### 1. Opening paragraph: "read a printed list of them back into the clause it came from"
- Across the text, low
- I expected to read back a whole clause. The chapter only ever compiles and reads heads (and single goals); the body waits for Chapter 8. At the end I thought I had missed something.
- Fix: "back into the clause head it came from".

### 2. 7.2 to 7.4: "How many cells does each side write?" (Interactive 7.2)
- Confusing, low
- "Write" changes its meaning. In 7.2 and 7.3 it means new cells at the top ("The function writes two cells", although it also fills the cell of Z). In 7.8 every write counts. For the question in Interactive 7.2 I found 0 and 4 new cells, or 1 and 5 written cells (Y on the left and Z on the right are bound), and could not tell which was meant. "An attempt that fails no longer writes anything" has the same problem: next(A, green) against next(red, blue) binds A and then fails.
- Fix: say "new cells" in the question and in 7.3, and in 7.2 "no longer takes any new cell".

### 3. 7.4: "`get_structure(f, i)` { // argument i has to be a term with functor f"
- Order, low
- Figure 7.1 has just cut the [H|R] part of `appendHead` into pieces, and the first piece is get_list A3. The first listing after it is get_structure, for which there has been no example, with the extra step of writing a functor cell. I had to skip to the second listing to find the piece from the figure.
- Fix: print get_list first, then get_structure as "the same, with a functor cell".

### 4. 7.4: "} else return false;"
- Missing step, medium
- I followed the fact q(f(X), b) against the goal q(Z, c). get_structure binds Z to a new block, and then get_constant fails. Z is now f(_) although the head did not fit. In Chapter 6, `step` called `backtrack` at this point. Here `run` only returns false, and the chapter never says who takes the binding and the half-built block back. The snippet in 7.8 runs a head on a bare machine, where nobody does.
- Fix: one or two sentences after the listings of 7.4: a head that fails may leave bindings and new cells behind; bind has noted the old variables, and the choice point's trail length and heap mark (§6.8) undo everything, exactly as before.

### 5. 7.5: "heap: 0: INT 2 1: CON [] 2: INT 1 3: LIS 0"
- Across chapters, confusing, medium
- By the rule of §6.3, which I had practised in Interactive 6.2, [1, 2] lies as 0: INT 1, 1: LIS 2, 2: INT 2, 3: CON []. Here the inner end comes first. The text only says that the lists "are on the heap". I looked for my mistake, and in Interactive 7.3 I could not "say beforehand which cells change" for goals of my own, because I did not know the layout. The reason (the caller builds from the inside out) comes two sections later, and nothing there points back to this heap.
- Fix: a sentence here: "The caller has built the inner list first, so it lies lower than in §6.3; Section 7.7 says why." And a pointer back from 7.7.

### 6. 7.6 and 7.7: "Switch on the caller's code in Interactive 7.3 to see the whole run of Figure 7.2."
- Exercise problem, low
- The checkbox alone shows the caller's code for append. To see Figure 7.2 I also have to type the goal and the head of visit, which is not said. In 7.7, "Watch it with the goal trip(P, S, 24)" names no interactive at all.
- Fix: "In Interactive 7.3, enter this goal and this head and switch on …", and name the interactive in 7.7.

### 7. 7.7 and 7.8: "Then each line is translated by the table of Section 7.5."
- Missing step, medium
- The table in 7.5 leaves one field as "Section 7.7", and 7.7 begins "One field of our table is still open", but the finished table never appears. The put_ instructions are in no table, so for the caller "the table of Section 7.5" does not exist. I had to piece together the one real difference (an inner term is unify_variable in a head and unify_value for a caller) from two listings, and that is exactly what the line `family === 'get' ? 'unify_variable' : 'unify_value'` does.
- Fix: end 7.7 with the complete table: one row for an argument of a head, one for an argument of a goal, one for an argument inside a term, with the inner-term field split into head and caller. Let 7.8 refer to that one.

### 8. 7.8: "for ten words the code needs 49 accesses and copying 38"
- Missing step, medium
- Interactive 7.6 asks "From how many words on?", which I wanted to work out. Nothing shows how an access is counted, so I could only move the slider. With a program I found that in write mode the code needs 9 + 4n and copying 18 + 2n, so the code loses from five words on. The interesting part is the 4 against the 2, the detour itself, and the text gives the reason without those numbers.
- Fix: count one list item: the code writes the item, writes an unbound variable, reads it again and binds it, four accesses; the copy writes two cells. Then the question can be answered with a pencil.

### 9. 7.1 to 7.8: "we have removed only questions whose answer we knew"
- Across chapters, low
- Chapters 2, 3 and 6 each say what happens to the occurs check. This one is silent. I tried the head eq(X, f(X)) with the goal eq(Y, Y): get_structure binds Y without looking, and unify_value writes Y into its own value. That question was dropped although its answer was not known.
- Fix: one sentence in 7.4: these instructions build without the occurs check, like the listing of §6.6.

### 10. 7.9: "A register is free again after the last instruction that reads it."
- Contradictory for a reader of Chapters 3 to 6, high
- After the rule, trip's code puts the inner term into A1. But if this head then fails, or a later goal fails, the machine tries the next clause for the same goal, and that clause expects the goal's first argument in A1. I ran the tidied code for trip(anna, stay(oslo, date(3, may)), 3): it fails, and A1 now holds date(3, may). In 7.2 the goal was still on the heap and the registers were loaded again for every attempt. In 7.6 the caller loads them once. So the rule looked wrong to me, and I read the rest of the section with that doubt. Section 7.6 has the same hole ("the head may use all registers").
- Fix: say it where it arises: "What if another clause has to be tried? Then the arguments are needed again, so they must be saved with the choice point before the head begins. Chapter 8 does that. Within one head, the rule holds."

### 11. 7.9: "one register for each | registers used again"
- Unexplained figure, low
- The left column has one line more in the middle (get_variable X5, A3), so from the fifth line on the two sides are shifted, and the comments fit only the right side. I compared get_variable X5, A3 with get_structure date/2, A1 before I noticed.
- Fix: leave a gap on the right where the instruction has gone, so that equal steps stand side by side.

### 12. 7.9: "A variable whose value is no longer needed then is a temporary variable"
- Missing example, low
- I could not decide for append whether T, L and R are temporary: their values are needed by the next goal, but only as its arguments. The one example given (facts) is the case without a question.
- Fix: one line each: in append/3 all four are temporary, because the next goal takes T, L and R over in its argument registers; in reverse([H|T], R) :- reverse(T, S), append(S, [H], R) of §6.1, H and R are not.

### 13. 7.9, Interactive 7.7: "Find a choice that works without a single put_value or get_variable."
- Difficulty jump, medium
- Here a head and a body goal stand in one piece of code for the first time, and only the picture shows it. So far head and caller were two separate programs, and compileGoal starts with an empty table, so for append(T, L, R) it would give put_variable three times. I did not see why the puzzle has put_value X5, A1 until I worked out that the clause has now become the caller and goes on with the registers of its own head.
- Fix: before the interactive, print the ten instructions with the sentence "After its head, the clause is itself a caller. T, L and R already have registers, so for them put_value is used."

### 14. 7.10: "Here there is no inner term"
- Missing example, medium
- The method has three steps, and the third, putting inner terms back in the place of their registers, is the only hard one. The one worked example does not need it. It also has no unify_value, so it does not show how to see that two places are the same variable. Then nine cases follow in Interactive 7.8.
- Fix: work a second example with both, such as get_list A1, unify_variable X4, unify_variable X5, get_structure node/2, A2, unify_value X4, unify_variable X3, get_structure leaf/1, X3, unify_value X5, which is tops([A|B], node(A, leaf(B))).

### 15. 7.10: "Read A1, A2 and so on, and you have it."
- Contradictory, medium
- The section before has just taught registers that are used twice. For such code neither way of reading works as described. By hand, trip's tidied code gives two lines for A1 (anna and date(…)), and stay(oslo, A1) could mean either. By machine, I ran that code on three unbound variables and read A1: it held date(_, march), not anna. I had to keep the three cells from the beginning, as in the snippet of 7.8. unify_void is not mentioned in this section either.
- Fix: say that a register written by a later unify_variable means the new value from there on, and that headOf keeps the argument cells before it runs the code. Moving the section (see below) removes most of the problem.

## What worked
- Interactive 7.1 and "strike out what you know": specialisation was clear before it had a name.
- `appendHead` first, then Figure 7.1 cutting it across the branches. Read mode and write mode were obvious after that.
- The table 818 → 44, which pays back Exercise 6.5 at once.
- "A register must be filled before it is read" as the one rule for both orders, with Interactive 7.5 and Check 7.3.
- Exercise 7.6: a wrong instruction, a goal that shows it, and one that hides it.

## The one structural change I would make
Move 7.10, "Reading a disassembly", to directly after 7.7, before the compiler and before register allocation. Reading is the inverse of what I have just learned to do by hand, so it is the best practice at that moment, and at that point every register still has one meaning, so the method and the headOf trick are true as printed. headOf then prepares the question "Is the code right?" in 7.8. Register allocation becomes the last section, and its end (append's next goal is ready in A1 to A3, one instruction is missing) leads straight into Chapter 8.

## Can I now...
- **write these steps for any clause head**: yes. route(X, leg(from(X), [bus|K]), K): get_variable X6, A1; get_structure leg/2, A2; unify_variable X4; unify_variable X5; get_variable X7, A3; get_structure from/1, X4; unify_value X6; get_list X5; unify_constant bus; unify_value X7. My program gives the same.
- **and for any goal**: yes. The same term as a goal: put_list X5; unify_constant bus; unify_variable X6; put_structure from/1, X4; unify_variable X7; put_value X7, A1; put_structure leg/2, A2; unify_value X4; unify_value X5; put_value X6, A3.
- **say what each of them does to the memory**: yes for a head that fits, once I knew the caller's layout (finding 5). Goal route(home, Z, [tram]), heap before: 0: REF 0, 1: CON tram, 2: CON []. The head makes seven new cells, 3: FUN leg/2, 4: STR 6, 5: LIS 8, 6: FUN from/1, 7: CON home, 8: CON bus, 9: LIS 1, and cell 0 becomes STR 3. Checked by running it. For a head that fails halfway I could not say what happens next (findings 4 and 10).
- **read a printed list back into the clause it came from**: for a head with one register for each thing, yes: the code in finding 14 is tops([A|B], node(A, leaf(B))). For code with registers used again, only after working out the method myself (finding 15). For a whole clause, no; the chapter does not teach it (finding 1).
