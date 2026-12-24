# Student review: preface and Chapters 1 to 3

How I read: the four files in order, each figure and sketch picture where the text places it, frames 1, 3 and 6 of Walkthrough 2.1 and frames 1, 4 and 6 of Walkthrough 3.1. I saw the sketches as pictures, so I could not move a slider or run your code. Where I say I checked a number, I recomputed it from the text.

## A. Structure and progression

### A.1 The pattern behind most of the problems

The preface says how a chapter is built: "Sections that define terms come first, then the sections that use them". That is the reverse of what a newcomer needs, and the chapters suffer where they follow it (§1.1, §2.2, §3.2 and §3.3). The best sections ignore it: §1.4, §2.7, §3.1, §3.5 and §3.7 each start from something that is slow, missing or wrong.

### A.2 Chapter by chapter

**Chapter 1.** §1.1 to §1.4 need each other in that order. §1.5 does not belong to the chain: §1.6 needs only the idea of vector instructions from it. The pace breaks twice, in §1.3 (eight bold terms, 13 measured quantities) and in §1.5 (six bold terms, four one-letter symbols, 19 measured quantities). The chapter's subject, the inference compiler, is defined at line 301 of 378.

| section | what I would do |
|---|---|
| §1.1 | shorten: keep the table of five operators, move the FLOP formula to §1.5, where the count is first used |
| §1.3 | split: "how to time one thing" stays, and batch and throughput open §1.4, which is built on them |
| §1.5 | keep the vector paragraph and the comparison with P (half a page); move bandwidth, caches, intensity and the roofline to the first chapter with a memory-bound kernel |
| §1.6 | move directly after §1.4 |

**Chapter 2.** The order follows the data through the file, so the reader meets bytes first and an answer last. §2.2 is hardly needed by §2.4 to §2.8, which start from the graph that `inspect` prints (§2.6 uses only the fact that W1 begins at byte 302). §2.4 is not needed by the example, whose file is already in order. §2.5 and §2.7 belong together and are separated by the file format.

| section | what I would do |
|---|---|
| §2.2 | move after the first run, or to an appendix |
| §2.4 | move after the first run, and open it with a shuffled file that gives wrong scores |
| §2.5 | open with the finished plan as data, then the function that makes it |
| §2.7 | split: run the plan in memory straight after §2.5, then add the file |

**Chapter 3.** §3.1 asks "how do I notice a wrong engine?". §3.2 answers a different question, "what form is convenient to change?", and nothing is changed until Chapter 4. The line from §3.1 resumes in §3.5. §3.2 and §3.3 carry the most new ideas per page in the book. From §3.5 to §3.8 the order is right and each section needs the one before.

| section | what I would do |
|---|---|
| §3.2 | keep the printed form and the two rules; move use–def chains and the rewriting argument to Chapter 4 |
| §3.3 | put before `importGraph`, which uses what it defines |
| §3.9 | add the five mistakes of §3.1 against the checks that catch them |

### A.3 Between chapters

- **Preface to 1.** Small step. The preface uses six terms it does not explain (M1).
- **1 to 2.** The start of Chapter 2 is easier than §1.5, so the difficulty goes up and then down. Chapter 2 assumes the `add` and `relu` kernels, which Chapter 1 never shows (M5). It also drops batches without saying so: `minirt` accepts only `f32[1, 64]`, after a chapter that measured batches at length.
- **2 to 3.** The opening of Chapter 3 is the best of the three and an easy step. The jump is inside the chapter, from §3.1 to §3.2 and §3.3: a new library, a new notation, SSA and broadcasting in about four pages.
- **Explained again.** Why two engines differ in the last bits is touched in §1.6, half explained in §2.8 and fully explained in §3.7. §2.8 should state the fact and point ahead.
- **Do the openings make me want the chapter?** Chapter 3 yes. Chapter 2 partly, because its program cannot be seen failing. Chapter 1 not much: "can spend most of its time on something else" has no number, and "PyTorch spends 99 % of this request on something other than arithmetic" would.

## B. High findings

**H1. Chapter 1, §1.5.** "A kernel for which P is the smaller limit is **compute-bound**, and one for which I · B is smaller is **memory-bound**."
- difficulty jump | high
- Student: Until here everything was about calls and clocks. Now I got processors, caches, bandwidth, intensity, two kinds of bound and a log-log chart, for a 64 MB matrix that is not our network. The section then says our network is not limited this way. I looked for these words in Chapters 2 and 3, and none of bandwidth, intensity, roofline or memory-bound occurs there.
- Fix: Move everything from "The second limit" on to the chapter that first has such a kernel. Leave one sentence: "for large networks, memory is a third limit; Chapter N measures it."

**H2. Chapter 1, §1.5.** "Find the R at which memory stops being the limit."
- confusing or contradictory | high
- Student: I computed it: 29.9 = R/2 · 25.9 gives R = 2.3. So from R = 3 on, more rows should not help. But the table goes from 7.6 at R = 4 to 12.7 at R = 8, although the limit is 29.9 for both. At R = 1 the measured speed is 4.0 and the limit is 13.0, so the point is not near the line either. I concluded that I had misunderstood the roofline. The caption's "the line leaves out everything else a kernel does" does not explain why R still helps.
- Fix: Say what else R improves in this kernel, or use an example whose points lie near the line. State the answer (between 2 and 3) after the Try it.

**H3. Chapter 1, §1.5 against §1.4.** "The first is the rate at which the processor can do arithmetic at all."
- confusing or contradictory | high
- Student: §1.4 says PyTorch needs 0.055 µs of arithmetic per picture. 4,810 FLOP in 55 ns is 87 GFLOP/s, three times P. The formula says no kernel can exceed P. I found the reason only in §1.6 (PyTorch uses vectors of sixteen, WebAssembly four), and nothing there says that P was therefore the limit of WebAssembly and not of the processor.
- Fix: Define P as "the most a WebAssembly program reaches on this processor" and mention PyTorch's 87 as the reason the wording matters.

**H4. Chapter 1, §1.6.** "An **inference compiler** is a program that takes a trained network and the facts in the table and produces a specialized program for answering requests."
- structure | high
- Student: The chapter is called "What an inference compiler does". I read four fifths of it before the word was explained, so I did not know what the measurements were for. The table of what is known in advance is the idea of the whole book, and it comes when I am tired from the roofline.
- Fix: Put §1.6 directly after §1.4: "steps 1 to 4 cost this much; here is why they need not happen on every request".

**H5. Chapter 2, §2.6 and §2.7.** "The plan could be run immediately, in the program that made it."
- structure | high
- Student: Yes, please. I had read a decoder, a sorter and a planner, and nothing had produced an answer yet. The first code that runs a network is in §2.7, after the file format. With `load` in front of me I could see that running the plan takes three lines, so I could have had "answer 4" at the end of §2.5 and then understood what the file is for.
- Fix: End §2.5 with a short in-memory `runPlan(plan, x)` and its output. Then ask what is wrong with it (the reader and planner must be present for every start) and introduce the file.

**H6. Chapter 2, §2.2.** "The tag packs two numbers into one: the field number times 8, plus a *wire type* from 0 to 5 that says how the value is stored."
- structure | high
- Student: Seven new words (serialization, protocol buffers, message, field, tag, wire type, varint) in the second section, before I know what the compiler will do with the result. I followed the arithmetic and checked it (29 + 78 · 128 = 10,013), but I could not say why I was learning it. The rule for a tag is stated two paragraphs before its first example, which is in a figure caption after two listings. Nothing after §2.3 uses any of it.
- Fix: Go from the `inspect` listing straight to the graph and treat `readModel` as given; put the bytes in a later section or an appendix. If it stays here, decode the first two bytes, `08 08`, before stating the rule.

**H7. Chapter 3, §3.2.** "Nearly every rewriting step in this book relies on that."
- motivation | high
- Student: §3.1 convinced me that I need a test. §3.2 gives me SSA and use–def chains because they help rewriting, and there is no rewriting in this chapter. I looked for a use of the lists of uses: `inferTypes`, `verify`, `interpret` and `planOf` only follow arguments. SSA is described without an example of a program that is not SSA, so "a name has one meaning everywhere" stayed a slogan. I also did not see why a relu can be merged "Only if nothing else uses the addition's result". I guessed that the result would disappear, and the text does not confirm it.
- Fix: Justify the IR here only by what §3.1 needs: a place where each operation states its shape rule and its meaning. Move use–def chains, Figure 3.1 and the rewriting argument to the start of Chapter 4. Show three lines of JavaScript that assign `h` twice beside the same lines in SSA form.

**H8. Chapter 3, §3.2 and §3.3.** "The IR is built with compiler-toolkit, a library for exactly this purpose."
- assumed background | high
- Student: The preface promised a compiler "from an empty directory". The central piece now comes from a library I have never seen, and most of the new listings call it: `Net.module().fn`, `b.weight({ value: t }).named(name)`, `tk.frag.cfg`, `tk.std.verifySSA`, `v.spec`, `fn.entry.terminator.arg(0)`. Of these only `tk.frag.cfg` gets a sentence. `importGraph` uses `Net` a section before `Net` is defined. I could not tell what is the book's idea and what is the library's way of writing it. I could read `eval` and `type`, and guessed the rest.
- Fix: Show first what one operation is as plain data, for example `{ kind: 'matmul', args: [image, W1], attrs: {} }`, and write `inferTypes` and `interpret` over a list of these. Then say "compiler-toolkit stores the same thing", with a five-line table of the calls used. Put §3.3 before `importGraph`.

**H9. Chapter 3, §3.8.** "The test itself is a loop. It makes a network, runs the interpreter and the engine on it, and stops at the first disagreement:"
- figure or code | high
- Student: The listing after this sentence shows the loop and hides the test. Running both sides and comparing them happens in `agrees(fn, x, broken)`, which is never shown or described. It is the one function that joins §3.6, §3.7 and the engine of Chapter 2. I also do not know what `broken` contains until the last exercise, which passes an object with a `table`.
- Fix: Print `agrees` (interpret, build and load, `distance(...) <= 1`) before `search`, and cut the generator listing to its `matmul` and `add` cases if space is short.

**H10. Chapter 3, §3.1 and §3.8.** "Seven planted bugs against three tests."
- structure | high
- Student: The chapter opens with five wrong engines, and I waited to see each one caught. Instead §3.8 has another list of seven. Three of my five are in it under other names ("relu(a + b) is computed as relu(a) + b" becomes "relu before add"). The other two, the missing relu and the missing last add, are accepted by the verifier and invisible to random networks. Only the comparison with ONNX Runtime finds them, which §3.6 says in half a paragraph about import mistakes. I had to assemble this myself.
- Fix: Close the chapter with the table of §3.1 again, one column per check (verifier, interpreter on random networks, ONNX Runtime), and use the same name for a bug everywhere.

## C. Medium findings

**M1. Preface, P.1 and P.2.** "Each term is defined before it is used, and printed in **bold** where it is defined."
- undefined term | medium
- Student: On the same page I met engine file, kernel, GPU, runtime, `digits.onnx` and "memory planning" with no explanation. I took "engine" for a physical metaphor and "kernels" for something in an operating system.
- Fix: One gloss each in P.1, or a parts table that says what each part does in ordinary words.

**M2. Preface, P.3.** "Sections that define terms come first, then the sections that use them, then the piece of `minirt` that the chapter adds."
- structure | medium
- Student: This is the order I found hardest to read. It is also not what Chapter 1 does, which adds no piece of `minirt`.
- Fix: Change the rule to: problem, small example, name for it, code.

**M3. Chapter 1, §1.1.** "gives a 1 × 3 row whose first element is 1 · 1 + 2 · 3 = 7"
- structure | medium
- Student: The matrix product is the only hard operation in the book so far, and it gets one element of one example. I worked out the others (7, 2, 2) and had nothing to check them against. In the same section I also met request, tensor, shape, weights, training, inference, relu, operator and FLOP.
- Fix: Give all three elements, or make the other two an exercise with the answer. Name FLOP in §1.5, where the count is first used.

**M4. Chapter 1, §1.5 and §1.6.** "sum = f(sum + f(x[i * K + k] * w[k * N + j]));"
- undefined term | medium
- Student: What is `f`? It is in both of the chapter's main listings. I guessed an activation function, because the network has relu, and that made the kernel wrong. It is explained in §3.7, two chapters later: `const f = Math.fround;`.
- Fix: Put that line with its comment at the top of the first listing.

**M5. Chapter 1, §1.2, used in §2.5 and §3.3.** "Chapter 1's kernel for `add` was written with that rule in mind: it repeats b from left to right as it walks through a."
- order | medium
- Student: I turned back to look at it. Chapter 1 shows only the `matmul` kernel. The bug followed through all of Chapter 3 depends on the inner loop of `add`, which I have never seen.
- Fix: Print the three-line `add` kernel in §1.2, where "kernel" is defined and no kernel is shown. It is also a gentler first kernel than `matmul`.

**M6. Chapter 1, §1.3.** "The first takes 1.58 ms, and requests settle near 11.5 µs only after a thousand or so."
- confusing or contradictory | medium
- Student: In Figure 1.2 the curve is still near 15 µs at its right end, at request 5,000. I measured it against the grid. The harness on the same page has `warmup = 500`, which by this sentence stops too early.
- Fix: Say why the figure ends higher than the median, and make the default warm-up agree with the text.

**M7. Chapter 1, §1.3 against §1.4.** "The upper version allocates its five results on every request, and the lower one allocates nothing. Their medians differ by 1.7 µs."
- confusing or contradictory | medium
- Student: I concluded that allocation costs 1.7 µs. The table in §1.4 says 1.23 µs. The lower version is `byhand.js`, which also has no lookups, checks or calls (1.23 + 0.46 + 0.03 = 1.72).
- Fix: Compare with the version that only removes allocation, or say in the caption that the other steps are gone too.

**M8. Chapter 1, §1.4.** "If they took no time at all, a single picture would still take 6.5 µs"
- confusing or contradictory | medium
- Student: §1.3 and §1.6 say that a whole PyTorch request takes 6.2 µs. The overhead cannot be larger than the total. I think the line misses the first point a little, which Figure 1.4 shows, but nobody says so, and this is the first time I use a fitted line.
- Fix: One sentence: the fitted a is an estimate from all batch sizes and is 0.3 µs above the measured value at B = 1.

**M9. Chapter 1, §1.3.** "A request may hold several pictures. A **batch** of B pictures is a tensor of shape [B, 64]"
- structure | medium
- Student: Batches arrive after four warnings about clocks, in a section on measuring. The whole of §1.4 rests on them. I had to come back.
- Fix: Move this paragraph to the start of §1.4.

**M10. Chapter 1, §1.3 and §1.4.** "Over 200,000 requests to the framework, V8 stopped the program 510 times to reclaim memory, once in about 390 requests, for about 0.19 ms each time."
- number noise | medium
- Student: Four numbers for one fact, and the next sentence adds a fifth, the only one I kept: a hit request takes 17 times as long. §1.3 has 13 measured quantities, §1.4 has 16 and §1.5 has 19, and I could not tell which I would need. (I needed 6.2, 11.6 and 0.26 again.)
- Fix: One number per claim in the text; leave the rest in the figure or table.

**M11. Chapter 1, §1.4 and §1.5.** "it cannot do more than I · B FLOP per second"
- confusing or contradictory | medium
- Student: B was the number of pictures four paragraphs earlier, and there "b · B" was a time. b is also the slope, b1 and b2 are weights, and `b` is the second argument of the kernel.
- Fix: Use another letter for bandwidth and s for the slope.

**M12. Chapter 1, §1.3.** "Then set `engine` to `byhand.js` and look at the right end of the histogram."
- figure or code | medium
- Student: The picture says "clock step 100 µs", "requests per sample 256" and "each is the mean of 256 requests, which hides single slow ones". So the slow requests I am sent to look for cannot appear. The box does not say what I should see either, which P.2 promises for every Try it.
- Fix: Say that the tail is visible only with the fine clock, and what to look for in each case.

**M13. Chapter 1, Figure 1.2, §1.5 and §1.6.** "WebAssembly's hold four 32-bit numbers."
- undefined term | medium
- Student: WebAssembly appears in a caption, then as a possessive, then as the format of the generated engine, and is never defined. ONNX Runtime is a row in the results of §1.6 and is introduced in §2.8.
- Fix: One sentence at the first use of each: a low-level instruction format that browsers run; an existing engine for ONNX files.

**M14. Chapter 1, §1.4 and §1.6.** "The program that carries them out can spend most of its time on something else."
- motivation | medium
- Student: True for PyTorch, which the book does not improve. The book's own framework spends 86 % on arithmetic. Building in every fact by hand takes it from 11.6 to 9.9 µs, and the Chapter 2 engine reaches 10.2. So the thing Chapters 1 and 2 are about gains 15 %, and the factor of about 40 comes from kernels in Part II. I was not told to expect this, and in §2.8 I felt that I had built the wrong thing.
- Fix: Say after the first table of §1.4: "for our program the decisions are the small part. We remove them first because the fast kernels need an engine to live in."

**M15. Chapter 1, §1.7, Figure 1.6.** "What `minirt` will do, with the chapters that build each part."
- confusing or contradictory | medium
- Student: The map has a box "graph, Chapter 3", but §2.3 ends with "The result is a graph" and Chapter 3 calls its form an IR. The execution plan, the main object of Chapter 2, is not on the map, and neither are the topological order and the checks of Chapter 3.
- Fix: Name the box "IR", add "execution plan" and "checks", and repeat the map at the start of each chapter with the finished boxes filled.

**M16. Chapter 2, §2.4.** "ONNX requires that files store their nodes in such an order already."
- motivation | medium
- Student: Then I do not need this section yet. Its two reasons are a faulty exporter and Chapter 4. The walkthrough sorts a chain, where "exactly one node can run" at each step, so I never saw a choice, which is the point of the idea. The branching graph is only in the sketch.
- Fix: Start with a shuffled file and the wrong numbers it produces, and use the two-branch graph of the sketch in the walkthrough.

**M17. Chapter 2, §2.5.** "Read it from the bottom of the loop upwards."
- figure or code | medium
- Student: A listing that has to be read backwards needs its result first. I wanted to see one step as data, `{ kernel: 'matmul', args: [0, 1], out: 5 }`, before the code that makes it. The plan is never printed, although §2.6 says the header is text because "you will want to look at it". The helper is called `add` and stands beside the operator Add and the kernel `add`; I first read `add(node.outputs[0], ...)` as an addition.
- Fix: Print the 444-byte header, or two buffers and two steps of it, at the start of §2.5. Rename the helper `addBuffer`.

**M18. Chapter 2, §2.5.** "The order, the shapes, the element types and the choice of kernels are all in it."
- confusing or contradictory | medium
- Student: I looked for the element type. A buffer is `{ name, shape, data }` and a step is `{ kernel, args, out }`. It is not there.
- Fix: Drop "the element types", or say that everything is f32 and the plan does not record it.

**M19. Chapter 2, §2.3, and Chapter 3, §3.2.** "else if (field === 5) n.attributes++;"
- undefined term | medium
- Student: Attributes are counted in Chapter 2 and refused in Chapter 3 (`if (!operation || node.attributes)`), and nobody says what one is. In §3.3 `attrs` holds a weight's value, which seems to be something else.
- Fix: One sentence in §2.3: some operators carry settings, such as which dimensions to exchange; our operators have none, so any attribute is refused.

**M20. All chapters.** "An **operation** is one step that takes values as *arguments* and defines one new value."
- confusing or contradictory | medium
- Student: Operator (1), node (2), step of the plan (2), operation (3), and the kernel that does it. Likewise tensor, buffer and value. Each is defined, but I kept asking whether two of them were the same thing, and this definition uses "step", which Chapter 2 already used for something else.
- Fix: One table in §3.2 with a row per stage (ONNX graph, IR, plan, runtime) that shows the first matmul and its result in each.

**M21. Chapter 3, §3.3 against §3.9.** "The file format has not changed, and neither has the runtime."
- confusing or contradictory | medium
- Student: But the kernels did. `add` in `lib/kernels3.js` follows a wider rule, and transpose needs a kernel that Chapter 2 did not have, while `load` in §2.7 uses `table = kernels`. Does the new `minirt run` pass another table? If I run a new engine file with the Chapter 2 runtime, I get the "old add kernel" bug, and the file still says `minirt02`.
- Fix: Say in §3.9 that `load` now receives the table from `kernels3.js`, and that this is the one change on the run side.

**M22. Chapter 3, §3.3.** "Its purpose is to be so close to the definition that you can see that it is right."
- figure or code | medium
- Student: For `matmul` I can see it. For `add` I cannot. `at(b, i, j)` is called with b of shape [32] or [2, 1], where row i or column j does not exist, and the text says only that `at` "reads one element". The repetition, the whole difficulty of broadcasting, must be hidden inside `at`.
- Fix: Print `at` with its rule: an index into a dimension of length 1, or a missing one, is taken as 0.

**M23. Chapter 3, §3.8, Figure 3.4.** "Comparing scores rather than digits finds *relu before add* on every single picture, although not one answer changes."
- figure or code | medium
- Student: The middle column of the figure is headed "DIGITS COMPARED with the reference", so I read it as the comparison that the text says is too weak. The figure also lists *relu misses the last* and *matmul in place*, which the text never explains.
- Fix: Head the column "SCORES COMPARED", and give each bug one line: what the kernel does wrong and what kind of network reveals it.

**M24. Chapters 1 to 3, exercises.** "Overhead and arithmetic are equal when a = b · B, so B = a / b."
- structure | medium
- Student: There are five exercises in three chapters. Three are one line of arithmetic with the method given, one is a measurement, and only the last (an eighth bug) makes me think. None asks me to multiply two small matrices, order a graph with two branches, or infer the shapes of a small network by hand, which are the skills the next section needs each time.
- Fix: One short exercise with an answer at the end of §1.1, §2.4, §2.5, §3.3 and §3.4.

## D. Low findings (ten)

**L1. Preface, P.1.** "minirt run   digits.engine --image 7"
- confusing or contradictory | low. Student: I expected a picture of a 7. Chapter 2 prints "image 7, labelled 4". Fix: "test picture number 7, which shows a 4", or another number.

**L2. Preface, P.1, against §2.1.** "it has two commands"
- confusing or contradictory | low. Student: §2.1 has three (`inspect`), and Chapter 3 adds `print` and `test`. Fix: "two main commands".

**L3. Chapter 2, §2.1.** "$ node bin/minirt.js inspect data/digits.onnx"
- confusing or contradictory | low. Student: The command is `node`, and five lines of its output start with `node`. Fix: Say once that the first is the program Node and the others are nodes of the graph.

**L4. Chapter 1, §1.3.** "the **percentile** p is the smallest time that a fraction p of the requests do not exceed"
- confusing or contradictory | low. Student: Then the median is percentile 0.5, but the next sentence says 50, and the code takes 0.5. Fix: "that p per cent of the requests".

**L5. Chapter 2, §2.6.** "Then do the same for the gap after b1, which has 32 elements of 4 bytes."
- figure or code | low. Student: b1 ends at 8,832, which is a multiple of 64, so there is no gap and I thought I had made a mistake. The only other gap is after b2, 24 bytes, and Figure 2.5 leaves it out: its boxes end at 10,152 and the file has 10,176. Fix: Ask about b2 and draw its padding.

**L6. Chapter 1, §1.5.** "stay in the cache, so its arithmetic is compute-bound"
- confusing or contradictory | low. Student: One picture has intensity 1/2, and 1/2 · 66 is 33, only just above P = 29.9. "So" hides a close call. Fix: Show the multiplication.

**L7. Chapter 3, §3.5.** "The result has the type that the network's file declares."
- motivation | low. Student: None of the seven mistakes in the table is caught by this invariant, so I do not know what it is for. Fix: Add one, for example the last two operations left out.

**L8. Chapter 3, §3.5.** "`%6 (add) in entry uses %7, which does not dominate it`"
- undefined term | low. Student: "dominate" is explained after the table and "entry" never. Fix: Explain both before the table or simplify the message.

**L9. Chapter 3, §3.7.** "The mistake in the figure exceeds it by a factor of a hundred or more almost everywhere."
- figure or code | low. Student: Two red points lie below the allowed line among the black ones. That is a wrong engine being accepted, and it deserves a sentence. Fix: Say that a mistake can leave a score unchanged, which is why many inputs are compared.

**L10. Chapter 3, §3.8.** "The way out is to let the types guide the choice."
- figure or code | low. Student: I looked for the type rules in `randomGraph`. The shapes are worked out by hand in each branch, and `inferTypes` is called only at the end. Fix: "keep the shapes beside the values", or call the type rule.

## E. The exercises, worked

| exercise | my answer | agrees with the text? |
|---|---|---|
| §1.4, half on arithmetic | 6.5 / 0.055 = 118 pictures | yes, the sketch shows 118; at 256 pictures overhead is 32 %, "about a third" |
| §1.6, repay 40 ms | from the two pictures, 16.02 − 0.45 = 15.6 µs, so about 2,600 requests | yes, "a few thousand" |
| §2.6, padding | header ends at 456, next multiple 512, 56 bytes; after b1, 0 bytes | yes, but see L5 |
| §3.7, relative tolerance only | 10⁻⁵ · 0.000241 = 2.4 · 10⁻⁹; the differences are about 100 times larger, so the engine fails | yes |
| §3.8, an eighth bug | I could not run the bench, so I wrote my own copy of the generator with other random numbers. `relu` as absolute value: median 2 networks, never more than 14 in 200 searches. A matmul wrong only for inner lengths above 5: never found in 500 | yes; the text two paragraphs earlier gives the second answer away. My "old add kernel" took a median of 13, as in Figure 3.4 |

Also checked and correct: 2,410 weights and 9.4 KB, 4,810 FLOP, 63 %, one stop in 390 requests, 17 times, 45 times and 24 times, 6,800 requests to repay, the varint, every position in Figure 2.5, the four broadcast rows, both `fround` lines, and network 19,785 having four operations. Not in agreement: H2, H3, M6, M7, M8.

## F. Closing parts

### (1) My five sentences

Written after the last page, before going back to the files:

1. `minirt build` reads a trained network from an ONNX file and writes an engine file, and `minirt run` loads that file and turns a picture into ten scores.
2. The work is split because everything except the picture is known beforehand, so finding operators, checking shapes, choosing kernels and reserving memory can happen once and not on every request.
3. Inside the build, the reader turns bytes into a graph of nodes, and the importer turns that into the compiler's own form, where each value is defined once and each operation has a shape rule and a meaning.
4. The planner turns that form into a list of steps, each with a kernel and numbered buffers; the list and the aligned weights go into the file, and the runtime only follows the list.
5. The checks exist because a wrong engine looks right: the verifier finds networks that do not fit together, and random networks compared with a slow interpreter find wrong kernels, within a tolerance for rounding.

How they held up: all five agree with the text. What is missing is more telling.

- I could not say why the IR is needed besides the graph. The text's reason is rewriting, which I had not seen (H7).
- I forgot that mistakes in the import are found only by comparison with ONNX Runtime (H10).
- Nothing from §1.5, the hardest section, came back (H1).
- I could not write "and it is faster" with conviction: 11.7 µs became 10.2 µs (M14).

### (2) New terms per section

Bold terms first, then terms used as new without bold. Sections with more than three are marked.

| section | terms | count | more than 3 |
|---|---|---:|---|
| P.1, P.2 | bench, sketch; engine file, kernel, GPU, runtime, ONNX | 7 | **yes** |
| §1.1 | request, tensor, shape, weights, inference, operator, FLOP; training, matrix product, relu | 10 | **yes** |
| §1.2 | framework, eager execution, kernel, dispatch; dispatcher key, tracing | 6 | **yes** |
| §1.3 | latency, clock step, warm-up, percentile, median, tail latency, batch, throughput; V8, WebAssembly | 10 | **yes** |
| §1.4 | overhead; profiler, line fit | 3 | |
| §1.5 | vector instructions, bandwidth, caches, arithmetic intensity, compute-bound, memory-bound; P, roofline, page | 9 | **yes** |
| §1.6 | fusion, inference compiler, build phase, run phase, engine, engine file, runtime; registers, ONNX Runtime | 9 | **yes** |
| §1.7 | rewriting, memory plan, tactics, execution context | 4 | **yes** |
| §2.1 | ONNX, initializer, node, operator set | 4 | **yes** |
| §2.2 | serialization, varint; protocol buffers, message, field, tag, wire type | 7 | **yes** |
| §2.3 | graph; attribute (unexplained) | 2 | |
| §2.4 | topological order; cycle | 2 | |
| §2.5 | buffer, execution plan; step | 3 | |
| §2.6 | aligned, alignment; header, padding, safetensors | 5 | **yes** |
| §2.7 | none | 0 | |
| §2.8 | tolerance | 1 | |
| §3.1 | none | 0 | |
| §3.2 | intermediate representation, value, operation, static single assignment, use–def chains; compiler-toolkit, MLIR, transpose | 8 | **yes** |
| §3.3 | broadcasting; type rule, meaning, `attrs` | 4 | **yes** |
| §3.4 | tensor type, shape inference; layout | 3 | |
| §3.5 | invariant, verifier; dominate, well formed | 4 | **yes** |
| §3.6 | reference interpreter, semantically equivalent; interpreter | 3 | |
| §3.7 | rounding error, relative tolerance, absolute tolerance | 3 | |
| §3.8 | differential testing; seed, pool | 3 | |
| §3.9 | none | 0 | |

### (3) What worked and must be kept

- One small network through all three chapters, with real numbers, and the operator table of §1.1 as its fixed reference.
- `call` in §1.2 with its five numbered steps. Every later part can be explained as "step 3 no longer happens".
- The line fit in §1.4: one experiment, two programs, opposite conclusions.
- The table of facts in §1.6 and the hand-written `specialize` beside it. Together they explain the book.
- The terminal session at the start of Chapter 2, and "An ONNX file says *what* the network computes".
- Figure 2.4 and the complete runtime in §2.7. The reward is large, which is why it should come sooner.
- The table of limitations in §2.8 and the "checked by" table in §3.9.
- The opening of Chapter 3: a wrong engine that scores 348. It is the best page of the draft.
- The verifier table in §3.5 with its two "nothing" rows, and the explanation that no verifier could catch them.
- The cancelling sum in §3.7, and its exercise, which has a surprising answer.
- Planting bugs to test the test (§3.8), and network 19,785, which returns as a failure after I had already followed its shapes in the walkthrough.

### (4) The ten most harmful problems, ranked

1. **§1.5 is too hard, too early and not used** in the next two chapters (H1).
2. **Chapter 3 introduces the IR for rewriting, which the chapter does not do**, after an opening that asked for a test (H7).
3. **§3.2 and §3.3 are written in the calls of an unexplained library**, and `importGraph` uses `Net` before it is defined (H8).
4. **Nothing runs in Chapter 2 until §2.7**, although the plan could run at the end of §2.5 (H5).
5. **The roofline measurements do not follow the roofline**: speed still rises from R = 4 to R = 8, where the model says memory is no longer the limit (H2).
6. **The inference compiler is defined at four fifths of the chapter named after it**, after the roofline (H4).
7. **The five wrong engines that open Chapter 3 are never matched with the checks that catch them**; a different list of seven replaces them (H10).
8. **P is called the limit of the processor, and PyTorch's own figure in §1.4 is three times higher** (H3).
9. **`agrees`, the function that is the test, is not shown** (H9).
10. **§2.2 decodes bytes with seven new terms** before the reader knows what the result is for, and nothing after §2.3 uses them (H6).

### (5) One structural change per chapter

- **Preface:** Replace the rule in P.3 that definitions come first by the order problem, small example, name, code, and hold every chapter to it.
- **Chapter 1:** Move bandwidth, intensity and the roofline out to the first chapter with a memory-bound kernel, so that §1.6, what is known in advance and what a compiler is, follows directly on the overhead measured in §1.4.
- **Chapter 2:** Run the plan in memory and print the answer in the first half, then add the ordering, the byte decoding and the engine file as repairs to a program that already works.
- **Chapter 3:** Go straight from the wrong engines to definitions and the interpreter, move use–def chains and the rewriting argument to Chapter 4, and end with the five opening mistakes against the checks that catch each.
