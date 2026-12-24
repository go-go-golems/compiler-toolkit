# Student report, Chapter 5: The language surface

I read before.txt and Chapter 4, then Chapter 5 in order. I typed in the printed tokenizer, `expr`, `primary`, `add`, `compare` and `outcome`, filled in the helpers that are not printed by guessing, and ran all exercises and self-checks. Where I write "I ran it", it is that copy, not the book's library. I saw the interactives only in their starting state.

All printed answers were right, except that the one to Exercise 5.4 is incomplete (finding 2). In my text of Checks 5.1 and 5.2 the feedback shows `&gt;` and `&quot;` in place of the signs. I cannot tell whether the page does too.

## Findings

### 1. §5.11 and §5.12: "The parameter ask is all that an engine has to provide"
- missing step / contradictory, high
- The opening promises that I will be able to test an engine against a table. I could not do it from the text, because no `ask` is ever shown. I tried to build one from §5.12 and the two descriptions of a run do not fit. `outcome(r)` joins `r.answers` as texts and prints `r.error` as text. In §5.12 the answers need `system.text(a)` first, and `run.error` is a term. Putting a run of the §5.12 kind into `outcome` gave me `[object Object] ; [object Object]`. It is also not said that `ask` calls `outcome`.
- Fix: print the missing four lines after `conform`: make a system, load the program, ask the goal, turn answers and error into texts, call `outcome`. Then show one row going through it.

### 2. Exercise 5.4: "Type xfx and a priority from 501 to 699."
- exercise problem, medium
- The question is which priority and type `to` can have. I answered `yfx` with 500, since `1 + 2` may stand on the left of a `yfx` 500 and `5 * 3` on its right. I ran every combination of the three infix types with the priorities 300 to 800: both texts are read as wanted with `xfx` 501 to 699, `xfy` 501 to 699 and `yfx` 500 to 699. The answer tells a reader with a correct solution that it is wrong.
- Fix: either add to the question that `1 to 2 to 3` must be a syntax error, or give all three ranges and say why `xfx` is the best choice.

### 3. §5.2: "Nothing stands to the left of the minus sign, so it is the prefix operator, with type fy and priority 200."
- contradictory, medium
- This is the first worked example with a prefix operator, `- 1 + 2`. I learned from it that the minus sign is joined as an operator of priority 200. §5.4 then says that in `- 1` the sign is no operator at all, and the term is a number with priority 0. So the example is not what the parser of this chapter does. The last sentence of the paragraph leaves the question open, but the derivation before it is still wrong. It matters: with a number, `- 1 ^ 2` is `(-1)^2`, while Exercise 5.1 (d) taught me that `- a ^ 2` is `-(a^2)`. I met that difference only by running it.
- Fix: use `- a + b` here, and put the pair `- a ^ 2` and `- 1 ^ 2` into the table or the drill of §5.4.

### 4. §5.4: "If there is a complete term to the left, the sign is the infix operator."
- confusing, medium
- What is a "complete term" when the thing on the left is itself an operator name? §5.6 tells the story of `foo-5`, where `foo` is a prefix operator. `foo` is an atom, so by rule 1 the sign is infix, and the reader that "took it for a subtraction" obeyed the rule. Then the text says that the reader was wrong and had to be corrected, without saying how. I do not know what the right rule is.
- Rule 4 has a similar gap. "In all other cases the sign is the prefix operator" makes the sign in `[-]` or `X = -` an operator, while §5.3 has just said that it is an ordinary atom there.
- Fix: say in rule 1 that a prefix operator still waiting for its argument is not a complete term, add to rule 4 "if a term follows, and otherwise an atom", and say in §5.6 which reading of `foo-5` is now used and why.

### 5. §5.3: "What remains is the function that reads a term from its first token"
- difficulty jump / unexplained code, medium
- `expr` came with a slow explanation and a full run, and I could follow every line. `primary` is longer and brings ten cases at once, with no run. Some are explained later (the minus sign in §5.4, quoted text in §5.7) and some never: `{...}` and the term `'{}'`, `[]`, `this.near(t)`, `t.open`, `startsTerm`. `near` misled me: it sounds like "directly behind", but §5.4 says that `- 1` with a space is a number too.
- The line `if (op.priority > max) this.fail(...)` is not mentioned. It makes `X = \+ a` a syntax error, which surprised me when I ran it.
- The listing also does not fit §5.1: `KINDS` gives every bracket the kind `mark`, and `primary` compares `t.kind` with `'('`. Typed in as printed, it rejects `(a, b)`.
- Fix: a second small run with a prefix operator and brackets, such as `\+ (a, b)`, one sentence each for `{...}`, `near` and the `fail` line, and one sentence that a mark has its own character as its kind.

### 6. §5.9: "Three more built-ins, to practise on."
- exercise problem, medium
- Interactive 5.8 asks for the errors of these goals, but the text says only which arguments must be known. It does not say which types and values are expected. May the N of `functor(T, N, A)` be a number or a compound term? What must T be in `arg(I, T, X)`? Is a negative I an error or just "no"? Is `compare(foo, 1, 2)` a type error or a domain error? I could only guess. The control also says "these five predicates", and I count four (`atom_length`, `functor`, `arg`, `compare`).
- This is one of the four promises of the chapter, and it has no exercise with a printed answer.
- Fix: a table with one row per built-in giving type and allowed values of each argument, the name of the fifth, and a short exercise with four calls and their answers.

### 7. §5.9: "need is called for A before allow is called for N, so the unbound A is reported."
- missing example / contradictory, medium
- The section states one order: unbound arguments, then types, then values. But `need` does the first two checks for one argument before the next argument is looked at. With `atom_length` this makes no difference, since only one argument must be known. I then wrote `arg/3` in the same pattern, with `need` for I and `need` for T. For `arg(x, T, A)` it reports `type_error(integer, x)`, while the stated order asks for `instantiation_error`.
- Fix: show a built-in with two arguments that must be known, and say that the test for unbound arguments has to be made for all of them first (or that the list of the built-in decides, if that is what the book's `arg/3` does).

### 8. §5.6: "leftOf(op, a) is op.left, except in a rare case"
- missing example, medium
- I read this sentence four times. Two operators with equal priority and different types have not been mixed before, so I had no picture of the case. I had to find one: with `foo` declared `xfy` 500, the term `(a foo b) + c` would be written `a foo b + c`, which reads as `a foo (b + c)`. After that it was easy. The same example would also explain why the random test makes equal priorities frequent.
- The paragraph also explains `operatorOf`, which is not in the listing, so I went back to look for it.
- Fix: give this example, and drop `operatorOf` or print it.

### 9. §5.11: "call((fail, 1)) | error type_error(callable,(fail,1))"
- across chapters, medium
- From §4.6 I predicted another outcome. `asGoal` goes into both sides of the comma and throws `typeError('callable', t)` with t = 1. So by the printed code the culprit is 1. The text says later that in two rows of Chapter 4 "an error names the wrong culprit", but not which rows, nor that the code I learned is what is wrong.
- Fix: one sentence after the table: this row corrects `asGoal` of §4.6, and the culprit is the whole body.

### 10. §5.1: ":- op(700, xfx, reaches)."
- order, low
- The first line of the first program is not explained, neither the `:-` without a head nor the three arguments. "The new word `reaches`" did not tell me that this line makes it one. The answer comes in §5.5, after three sections on operators.
- Fix: "The first line declares `reaches` as a word that may stand between its two arguments; §5.2 explains the numbers and §5.5 the form."

### 11. §5.2: "Each operator has a priority, a number from 1 to 1200."
- confusing, low
- I took high priority to mean "comes first", as in the title of the section. Here it is the reverse. I noticed it in the third example, and the text says it only at the end of the examples. Postfix operators are introduced as well, but none of their types (`xf`, `yf`) nor an example ever appears.
- Fix: say at the definition that a low number binds tightly and is joined first. Name the postfix types or say that the standard table has none.

### 12. §5.10 and §5.11: "one for the goals inside \+, findall/3 and other constructs"
- order, low
- `findall/3` is mentioned in §5.10 and counted among the missed rows in §5.11, but defined only in §5.12, in half a sentence between two others and without an example. It is a new construct that collects all answers, and I would have missed it.
- Fix: introduce it with one query and its result before §5.10, for instance with the built-ins of §5.9.

### 13. §5.10: "In map(start, [X]) the atom start is an argument."
- across chapters, low
- The `map` of §4.5 has three arguments. Here it has two, and I looked for a definition that is not there. In the same section, `'user'` in `fullName` is the name of the main program, which is said nowhere.
- Fix: write `map(start, [X], [Y])` with a `start/2`, or `call(start, X)`. Add "the main program is the module `user`".

### 14. Interactive 5.7: "Select the term that comes first, then the next one"
- exercise problem, low
- The first set contains `[a]`. To place it between `g(a)` and `e(c,a)` one must remember from §2.1 that a list is the functor `'.'/2` and also know that the full stop comes before the letters. Neither is mentioned in §5.8.
- Fix: put a list into the `sort/2` example, with one sentence on why it stands where it does.

### 15. Exercise 5.6 (a): "mod gives a result with the sign of its left argument."
- exercise problem, low
- The exercise presumes that I know which sign is right. The book has never said what `mod` does with a negative number, and in my language `-7 % 2` is -1, so I would have called the faulty system correct.
- Fix: one sentence in §5.8 beside `/` and `//`: the result of `mod` has the sign of the right argument.

## What worked

- The opening list in §5.1 of what two systems must agree on. I always knew why the next section was there.
- §5.2: joining by hand, with "dead end" as the reason. Together with Figure 5.1 and Interactive 5.2 it made the priorities clear.
- The run of `expr` for `a :- b, c`, and Exercise 5.2 with the two wrong parsers.
- The table of the careless writer in §5.6, with the failed random test told honestly.
- §5.11: the counts for Chapter 4 against this chapter, the two Careful boxes, and the puzzle of the eight faulty systems.

## The one structural change I would make

Move §5.4 (One sign, three meanings) in front of §5.3 (The parser). It needs only §5.2. Reading by hand would then be complete before any code comes: operators first, then the minus sign, with `- 1 + 2` settled where it is met. §5.1, §5.2 and §5.3 now all point forward to §5.4, and `primary` contains a line that I had to skip. After the move, its lines are the four rules in the same order, and the section can spend its room on a run of `primary`.

## Can I now...

- **Work out which term a text stands for: yes.** `- a * b ^ 2 - 3 = X :- c -> \+ d ; e`. By hand: `^` 200, prefix `-` 200, `*` 400, infix `-` 500, `=` 700, `\+` 900, `->` 1050, `;` 1100, `:-` 1200. The term is `:-(=(-(*(-(a), ^(b,2)), 3), X), ;(->(c, \+(d)), e))`. My copy of the parser gives the same. I am not sure of texts where an operator name stands alone or before a minus sign (finding 4).
- **Write a term so that it reads in again unchanged: yes.** `-(-(1), ^(a, :-(b, c)))` becomes `- (1)-a^(b:-c)`. The 1 needs brackets, or it would be the number −1. The clause needs brackets because `^` allows 200 on its right. Read again, it gives the same term. Without the second pair of brackets it becomes a clause with the head `- (1)-a^b`.
- **Predict which error a wrong call raises: partly.** `atom_length(f(X), -1)` has two mistakes. Types come before values, so it is `type_error(atom, f(X))`. For `arg(a, foo, X)` I can say "a type error" but not which culprit from the text alone, and for `compare(foo, 1, 2)` I would guess (findings 6 and 7).
- **Test an engine against a table: partly.** I can write a row, for example `X = "a", atom(X)` with the outcome `no` for the flag `chars`, which fails on a system that starts with `atom`. I cannot connect an engine to `conform` without inventing the missing piece (finding 1).
