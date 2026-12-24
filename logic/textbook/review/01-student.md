# Student report, Chapter 1: What a logic engine computes

Findings: 3 high, 8 medium, 5 low. Listed in reading order.

I read the chapter once, in order. Interactives were seen only in their starting state. Where I say "I checked", I worked the example again with a small script of my own; I did not look at the book's code.

### 1. 1.1 A program is facts and rules: "d is reachable from everywhere except from d."
- Category, severity: confusing, low
- In Figure 1.1 the cells a-to-a, b-to-b and c-to-c are dark and d-to-d is not. In everyday speech I am already at d, so I thought the table had a mistake. I had to work out that `path(X,X)` needs at least one edge, so a node reaches itself only round a cycle. This matters again in Exercise 1.4, where engine D fails on exactly these facts.
- Smallest fix: one sentence under the figure: "A path has at least one edge, so a node has a path to itself only if it lies on a cycle."

### 2. 1.2 A rule with variables: "All three are true statements."
- Category, severity: missing step, low
- I stopped at `path(d,d) :- path(d,d), edge(d,d)`. Neither condition holds and the head is false, yet I am told it is true. The text explains why it is useless, not why it is true. 1.3 depends on this ("no instance is violated"), and so does Check 1.2.
- Smallest fix: "A rule is a promise about what happens if its body holds. It is broken only when the body holds and the head does not, and here the body does not hold."

### 3. 1.2, Interactive 1.2: "With the facts known after round 2, 4 of the 64 instances have a body that holds."
- Category, severity: order, medium
- The only control is a slider labelled "facts known after round". Nothing has said what a round is, that anything happens in rounds, or why it starts at 2. "Round" is defined two sections later. I guessed "paths of at most 2 edges", which is wrong: after round 2 only the one-edge paths are known.
- Smallest fix: either label the slider with something I know ("path facts known: none, paths of 1 edge, up to 2, up to 3"), or introduce rounds before the figure (see the structural change).

### 4. 1.2, first listing: "function instances(clauses, constants = constantsOf(clauses)) {"
- Category, severity: unexplained code, medium
- This is the first code in the book, and I could not read it. `varsOf`, `atomText`, `con`, `constantsOf` and `n` are never explained, `ref` is put off to Chapter 2, and the language is not named. The nested `choose` that sets and unsets a field is a harder idea than the one it illustrates ("try every combination"). I also never saw what comes out, and all later listings use it (`r.head`, `r.body`, `known.has(b)`).
- Smallest fix: show the output for one instance under the listing, `{ head: "path(a,c)", body: ["path(a,b)", "edge(b,c)"] }`, say that facts are compared as strings, and name the language. Then either explain the helpers in a line each or replace the listing with three nested loops for X, Y and Z.

### 5. 1.2, Exercise 1.1 answer: "The edge from c to d contributes nothing, because no edge leaves d."
- Category, severity: contradictory, medium
- The sentence before lists "b to a and b to d through c". The pair b to d uses the edge from c to d. It contributes nothing only as the *first* edge. I had the four right pairs and then doubted my answer.
- Smallest fix: "No pair starts with the edge from c to d, because no edge leaves d."

### 6. 1.3 The least closed set: "Now we can say exactly which facts a program implies."
- Category, severity: missing motivation, low
- After 1.2 the obvious idea was "start with the facts and keep adding heads", and Interactive 1.2 had just shown facts growing. The section goes instead to a set property and a proof. The reason, that the definition must not depend on any engine, comes only after the proof ("That is its purpose").
- Smallest fix: move that reason to the top of 1.3: "We could say: the answer is whatever this procedure produces. But then we could never say that a procedure is wrong. So we define the answer without a procedure."

### 7. 1.3, Interactive 1.3: "Keep removing until you cannot remove anything more without violating an instance."
- Category, severity: exercise problem, high
- On the default graph ("cycle") these instructions lead to the wrong answer. After "Put everything in", no single path fact can be removed: I checked all sixteen. The four facts in row d hold each other up. `path(d,a)` is demanded by `path(d,c)`, that by `path(d,b)`, that by `path(d,a)`, and `path(d,d)` by `path(d,c)`. Following the caption, I would stop at once with all 16 facts and take that for the smallest set, although Figure 1.1 shows 12. The text then says "you will find that the end result does not depend on the order", but on this graph what I find is 16. It works on a chain, a diamond and two separate edges.
- This is also the best lesson in the section: facts can support each other in a circle although nothing starts them. Check 1.2 makes the same point with one fact.
- Smallest fix: let the reader remove several cells before the set is judged, or add a "remove a whole row" control, and say: "On this graph no single fact can go. Take out all of row d at once. What was keeping those facts in?" Then limit the claim about order: adding what is demanded, starting from the empty set, always ends in the same set; removing one fact at a time can get stuck.

### 8. 1.3, why there is a smallest one: "So whatever closed sets there are, we can keep only what they all have in common"
- Category, severity: difficulty jump, low
- The proof takes two sets, A and B. The conclusion is about all closed sets at once. I could follow the first and was unsure that I was allowed the second.
- Smallest fix: "Nothing in the argument depended on there being two sets: replace 'A and B' by 'every closed set'."

### 9. 1.4 Bottom-up: "function round(rules, known, log) {  // apply every rule once"
- Category, severity: unexplained code, medium
- In 1.2 I learned that a rule and its instances are different things. Here the parameter `rules` holds the *instances*. I first read the loop as going over two rules, and `known.has(b)` made no sense for `path(X,Z)`. No line shows how the pieces connect, that is `bottomUp(instances(program))`. The same name returns in `prove(rules, ...)` and in the 1.8 table. `log` is passed everywhere and never mentioned.
- Smallest fix: rename the parameter `instances`, drop `log` from the printed listings, and add one line after the listing that calls `bottomUp` on our program and shows part of the result.

### 10. 1.4, exercises: "What changes in the result of bottomUp, and what changes in the number of rounds?"
- Category, severity: exercise problem, medium
- The opening promises that I can "compute the answer to a small logic program by hand". No exercise asks for it. 1.1 counts instances, 1.2 asks about order, 1.3 which engine to choose, 1.4 about a harness. In every interactive the machine does the rounds. Every program is `edge`/`path`, except the one-line `happy(kim)`, so I could not tell whether I had learned the method or only this graph.
- Smallest fix: one exercise at the end of 1.4 with a different three-constant program (for example `likes` and a symmetric `friend`): list the new facts of each round, give the least model, and name the round that ends the run.

### 11. 1.5 Top-down: "The second engine starts from the question."
- Category, severity: missing step, medium
- The only question I have been shown is `?- path(a,Y).` in 1.1. `prove` takes only a goal without variables, such as `path(a,d)`, and nothing says so. I kept waiting to see how Y gets its values. It also makes top-down look cheap in 1.6, where one yes/no question is set against the full table. "Query", "question" and "goal" seem to mean the same thing, but I am not sure that they do.
- Smallest fix: "This engine answers only questions without variables. For `?- path(a,Y)` we can ask it four times, once for each constant. Chapter 2 or 3 removes the restriction." (Name the right chapter.)

### 12. 1.5 to 1.6: "it proves that again from nothing each time some other goal asks for it"
- Category, severity: missing step, medium
- I could not see why this happens on a chain. In Figure 1.4 the proof tree has no repeats, and on a chain each node has one way in. When I played the engine in Interactive 1.5 I looked at the edge first and chose well. The real cause is not in the text: `prove` tries the instances for every Z in turn, and for each one it proves the whole of `path(X,Z)` *before* it looks at `edge(Z,Y)`, which usually fails. The only trace, `path(c,b)`, succeeds on its second instance and shows no repetition, no use of `open` and no wasted proof. So 33, 273 and 16,703 were just numbers to me.
- On our own graph, `prove` starts `path(a,b)` five times for the one goal `path(a,d)`; on the six-node chain it starts it 36 times.
- Smallest fix: show the first dozen lines of the trace for `path(a,d)`, with the instance through b marked: "`path(a,b)` is proved, then `edge(b,d)` fails, and the proof is thrown away." Then: "This is where the cost in 1.6 comes from."

### 13. 1.6 Same answers, different work: "Bottom-up evaluation proves every fact once"
- Category, severity: contradictory, high
- The code in 1.4 does not do this. Each round goes over every instance, and an instance whose body held before holds again, so its head is derived again and thrown away by the set. On our graph I count 44 re-derivations of known facts beside the 16 new ones. The second half of the same sentence says as much ("including those that cannot have changed"), but then the text states "the other never works out a fact twice", and Key points repeats "It proves each fact once". I left the section believing something false about the engine I had just read, and Chapter 12 is then hard to motivate.
- Smallest fix: say what is really different: "Bottom-up evaluation *remembers* every fact it has proved, so it never needs a second proof before it can use one. But it repeats old rule checks in every round." Use the same wording in all three places.

### 14. 1.6, Exercise 1.3 answer: "For one connection, top-down: it looks only at instances for goals that lead back from the target"
- Category, severity: exercise problem / contradictory, high
- The exercise is about "a network where every node has a single outgoing edge". The chain from the paragraph above is exactly that, except for its last node, and the text has just shown top-down losing on it at nine nodes, 16,703 against 8,180. I answered "bottom-up, once the network is large" and was told I was wrong. I closed the chain into a ring, so that every node has exactly one outgoing edge. The top-down count for first to last is the same 16,703, and bottom-up needs 9,009. At eleven nodes it is 678,031 against 19,019.
- The reason given does not hold either. The engine does not go only through goals that lead back from the target; it tries every Z (see finding 12).
- Smallest fix: change the second half to a case where top-down does win and the reason is visible in the code, for example asking whether there is a path between two nodes joined by one edge (2 checks at every size), or a small graph of up to about seven nodes. Or keep the network and make the surprise the point: "Why does top-down lose here, although there is only one route?"

### 15. 1.7 and 1.8: "computes the least model with bottomUp, and compares the two sets"
- Category, severity: missing step, medium
- Testing an engine is the second promise of the chapter, and the harness is one sentence, with no code. `prove` returns a tree or null, not a set, so I had to work out from Interactive 1.7 that one asks it about every pair. Then 1.8 presents `isClosed` as "a test", without its code and without saying that it is only half a test. A set can pass `isClosed` and still be wrong: the set of all facts passes. I would have used it as my harness.
- A small extra stumble: 1.8 announces "one data structure and four operations", then lists five operations and never names the data structure.
- Smallest fix: five lines of code for the harness (for each pair, compare `prove(...) !== null` with membership in the least model; report missing and wrong facts), and one sentence: "`isClosed` finds missing facts, but it cannot find facts that should not be there."

### 16. 1.5 and 1.6, Interactives 1.5 and 1.6: "RULE INSTANCES WITH HEAD PATH(A,D)"
- Category, severity: confusing, low
- 1.1 has just taught me that a capital first letter makes a variable. The headings in these two figures print `path(a,d)` and `path(a,f)` in capitals, so they read as questions with two variables.
- Smallest fix: keep program text in its own case inside headings.

## What worked
- One running graph from the first page to the last, and Figure 1.1, which shows the program and its whole answer side by side.
- Check 1.2 (`happy(kim) :- happy(kim)`): one line that settled what "least" means, with useful feedback on each wrong answer.
- Figure 1.3 with the argument below it (everything the loop adds is in every closed set): short, and I could repeat it.
- Figure 1.4 with the round numbers on the proof tree: it joins the two engines and makes the proof about repeated goals easy.
- Interactive 1.7 and Exercise 1.4: finding the bug myself, and learning that the test graphs must contain the awkward cases.

## The one structural change I would make
Put a short run by hand between 1.2 and 1.3: take the four edge facts, use the instances to grow them round by round to twelve path facts, and define "round" there. Then 1.3 can open with "How do we know that this is the right answer, whoever computes it?", Interactive 1.2 has a slider I understand, 1.4 only has to turn a known process into code, and an exercise with a second program can close it. This settles findings 3, 6 and 10 and helps with 9.

## Can I now...
- **...compute the answer to a small logic program by hand?** Yes, although nothing in the chapter made me practise it. My example: `likes(ann,bob). likes(bob,cat). friend(X,Y) :- likes(X,Y). friend(X,Y) :- friend(Y,X).` It has three constants and 2 + 9 + 9 = 20 instances. Round 1: `likes(ann,bob)`, `likes(bob,cat)`. Round 2: `friend(ann,bob)`, `friend(bob,cat)`. Round 3: `friend(bob,ann)`, `friend(cat,bob)`. Round 4: nothing new, stop. The least model has 6 facts, at a cost of 4 × 20 = 80 rule checks. I checked it afterwards and it is right.
- **...test whether an engine gets it right?** Partly. I can judge a given answer. Suppose an engine reports my six facts plus `friend(ann,cat)` and `friend(cat,ann)`. It is complete but unsound, because the two extra facts support only each other and no round adds them. If it leaves out `friend(cat,bob)` instead, it is incomplete. But the first set is closed, so `isClosed` from 1.8 would report no problem, and the chapter did not warn me (finding 15). I could write the harness only because Interactive 1.7 shows that it asks about every pair.
