# Report of the student reader, Chapters 14 to 20 (first drafts)

Read in order, first line to last, with every figure except the frames of the walkthroughs, of which I looked at two or more
each. Notes were written after each chapter (`NOTES.md`). Numbering: `14-1` is the first finding of Chapter 14, `W` is a finding
about the seven chapters together.

**Findings: 4 high, 25 medium, 10 low.**

Earlier sections I had to open: §8.6 (the word *recipe*), §9.4 and §9.7 (blocks u, v, x, z; the border), §5.7 and §5.8 (what an
order is), §6.4 (jj and j), §7.4 (cycle), §4.5 and §4.7 (wrong rule, canonical form), §12.2 (scale). All of them helped. Within the
new chapters I had to go back to §17.1 twice while reading Chapter 19.

Exercises with a number, all worked, all agree with the text: §14.4 (10, bound 8; beginning with the 3 and then the largest first
gives 8), §15.2, §15.5, §16.8 (1.4), §17.8 (2.4), §20.3 (8). I also ran the list of 19 exchanges of §18.7 on all 512 cases: right,
and none can be left out.

---

## Findings

### Chapter 14

**14-1. §14.6 — confusing or contradictory — medium**
> "`y[n,p,q,d] = max(e[0,p,q,d] + …, 0)`" … "every read of `e` has the same indices as the result"

Student: I took the third condition and checked it on the formula above it. The result has the indices n, p, q, d and `e` has 0, p, q,
d. They are not the same, so by the rule this kernel may not work in place. The text says it may. I guessed that n only takes the
value 0 because there is one picture. That is true, but nothing here says so, and `elementwise(c, e)` is not shown.
Fix: write `e[n,p,q,d]`, or add "(n is always 0 here, so `e[0,…]` is the same place)".

**14-2. §14.7 — structure — medium**
> "In our network there is no choice, since every kernel needs the result of the one before."

Student: After §14.6 I wanted to know whether all this is right. Instead came 430 words and a 25-line listing with bit sets for a
problem that our network does not have. The section ends without a result for our engine, and §14.8 then goes back to the plan of
§14.6. The toy graph is needed again only in §16.4.
Fix: put §14.8 directly behind §14.6. Keep Figure 14.3, the sketch and one paragraph as a short section after it, and move
`bestOrder` to the bench.

**14-3. Figures 14.1 and 14.2 — figure or code — low**
> "Black and red: results. Grey: workspaces." … "Dark: workspaces."

Student: In the first figure the dark blocks are results. In the next the dark ones are workspaces and the results are nearly white.
I read Figure 14.2 the wrong way round until I saw the letters. The letters u, v, x, z are not explained either. They come from the
recipe of Chapter 9.
Fix: one colour per kind in both figures, and "u, v, x, z: the four workspaces of Winograd's method (§9.4)" in the first caption.

**14-4. §14.8 — figure or code — low**
> "`return (t, when, memory) => { if (when === 'after') return;`"

Student: Who calls this function, and what else can `when` be? The runner that calls it has never been shown. The answer is a comment
in the API list of §14.10 (`runner(…, { watch })`).
Fix: one sentence before the listing: "The runner calls a watcher before and after every call."

### Chapter 15

**15-1. §15.1 — confusing or contradictory — medium**
> "There are 27 kernels, together 16,438 bytes. Some of them are used by more than one call."

Student: Chapter 14 said "11 kernels and 27 calls". If some kernels serve several calls, 27 calls need fewer than 27 kernels. I
counted again and did not find my mistake. The legend of sketch 15.1 ("kernels for the weights") shows the reason: the 27 include the
kernels that prepare weights, which §15.2 has not introduced yet. Besides, *kernel* now means one compiled part of a recipe, while
`minirt time` still prints 11.
Fix: "The 27 calls need only … different pieces of code, and … more prepare the weights (§15.2)", and one name for the pieces.

**15-2. §15.2, §15.4, §15.7, §15.8 — figure or code — medium**
> "`place` refuses addresses outside of weights and arena. Does this protect the arena of context 2 …?"

Student: I have never seen this `place`. In §14.4 `place` was the planner's function that gives every block a position. Here it turns
"a0" into a number. `bind`, `up`, `header` and `refuse` are also used and not shown, and the exercise can only be answered by somebody who
knows `place`. The listing `HOW` in §15.2 is the hardest of the chapter: `C` is a module (`C.WINOGRAD`) and, three lines above, the
width of a tile, and `order.slice(4)`, `literal(G)`, `wt` and `gw` are unexplained.
Fix: show the four lines of the address function under another name (`address`), next to the header of §15.1. In §15.2 print only the
index-notation lines for the three kinds of weights.

**15-3. Whole chapter — structure — medium**
> "It has to do more than read. It must notice a file that it does not understand, or that is damaged. It must be able to answer several requests … And it should take new weights …"

Student: This is a list, and the chapter is a list too: format, prepared weights, loading, contexts, threads, versions, new weights,
damage, attack, failure. Up to §15.5 each section needs the one before. From §15.6 on the sections could stand in any order, and I
stopped expecting anything. New weights (§15.7) follow directly from §15.2, but four sections lie between them.
Fix: order by question. What is in the file (15.1, 15.2, 15.7), who may use it at the same time (15.3 to 15.5), what can go wrong with
it (15.6, 15.8, 15.9 as one section with three short parts).

**15-4. §15.5 — number noise — low**
> "| one context | 5,238 |"

Student: 5,238 requests per second are 191 µs for each. Two pages earlier a later request took 154 µs, which would be about 6,500. I
looked for a cost of shared memory or of workers and found nothing.
Fix: say in half a sentence what the other 37 µs are, or that this was another run.

**15-5. §15.7 — number noise — low**
> "The engine then gave the scores of the new network, and 352 right answers."

Student: 352 is also the score of the old weights. So was anything replaced? Chapter 3 taught me not to trust this number. Chapter 18
then has a third network, on noisy pictures, that also gets 352 of 360.
Fix: "by chance the same number as before; the scores differ by up to …".

### Chapter 16

**16-1. §16.8, §16.9 against §16.2 — confusing or contradictory — high**
> "For our network that is 2.5 µs instead of 33." … "| large GPU, picture network, on paper | 33 µs | 0.26 µs |"

Student: The first half teaches how to get rid of the 33 µs, and Figure 16.1 shows one request with 2.8 µs. The second half takes 33 µs
as the fixed cost of a batch, as if nothing had happened, and never says so. I calculated with a = 2.5: one at a time then reaches
about 362,000 requests per second, not 27,956. The 200,000 per second that the table calls "too much" is only about half load. Batches of 64
bring a factor of 9, not "over forty". So the promise of the opening ("forty times as many requests as before") and the main table
depend on forgetting the first half. I no longer knew whether a server needs recording, batches or both.
Fix: add rows with a = 2.5 to the tables of §16.8 and §16.9 and say what batches still bring after recording. Then the two halves
become one argument.

**16-2. Whole chapter — structure — medium**
> "There are two kinds of waiting, and this chapter is about both."

Student: Chapter 15 ended with "what if there are twenty, and only two cores? The next chapter is about that". It is about that from
§16.7 on, after 2,000 words on orders, streams and events. The first half needs GPU knowledge from Chapter 5, the second needs only a
queue. They are two chapters.
Fix: begin with §16.7 to §16.9 (arrivals, load, batches: "where does the fixed cost a come from?"). Then §16.1 to §16.3 make a smaller.

**16-3. §16.4 to §16.6 — motivation — medium**
> "Our picture network has none: every kernel needs the result of the one before." … "Often they are not."

Student: Three sections and four functions are about streams inside a network. At the start I learn that our network cannot use them, and
at the end that most networks should not. I kept asking why I was learning it. The part worth having, happens-before and the race in
the arena, is very good, and it is already needed for the three requests of Figure 16.2 ("a new picture must not overwrite the one
that is in use").
Fix: explain happens-before and `clash` on the copy/compute/copy streams of §16.3, where they are useful. Shrink streams inside a
network to one section that begins with the content of §16.6.

**16-4. §16.9 — figure or code — low**
> "`times = arrivals(rate, n, random())`"

Student: Everywhere else `random` is passed. Here it is called and the result is passed. I took it for a mistake. It is right only if
`random` here makes a new generator. `facts` is also not introduced, and in Chapter 9 `facts` was something else.
Fix: name the parameter `newRandom`, and explain `facts(…).p99` in the comment.

### Chapter 17

**17-1. §17.1 — difficulty jump — high**
> "Three matrix products turn each row into three others, which are called q, k and v. To find the new row for place i, the network multiplies q of place i with k of every place j, number by number, and adds up the products."

Student: This is the first time in the book that attention is mentioned, and it gets one paragraph without a number in it. In 600 words
I meet the table of characters, the table of places, q, k, v, fit, share, attention, head, normalized rows and transformer, and at
once the kernel of the finished thing with `e[0]` and `f[l-j+127]`. Convolution had a whole section with a 3 × 3 picture. I understood the
sentence "every place decides which other places it takes something from" and could not have calculated one row. The rest of the
chapter works without attention. Chapter 19 depends on it completely, and there I had to come back twice.
Fix: a small example with three places and two numbers per row: q · k, the exponential, the shares, the new row, as a walkthrough of
five frames. Then heads and the mask as two separate steps. Or see 17-3: begin the chapter without attention.

**17-2. §17.1 — confusing or contradictory — medium**
> "a division by their sum turns them into shares, which add up to 1." … "The shares of later places are set to 0."

Student: If shares are set to 0 after the division, the rest no longer adds up to 1. I guessed that this did not matter. The formula at
the end of the section shows that the 0 comes before the sum. Also: "There are two additions" stands next to a figure with two plus
signs, which are something else (the shortcuts) and are never mentioned.
Fix: "Before the sum is formed, the numbers of later places are set to 0." And: "Two things were left out so far."

**17-3. End of Chapter 16 and opening of 17 — motivation — medium**
> "Our engine has been built for exactly one shape. Must we build 64 of them?"

Student: This was the best question at the end of any chapter. Chapter 17 repeats it in one sentence and then turns to texts. The
batch of pictures never comes back. After the chapter I do not know whether the picture engine can take 7 pictures.
Fix: open the first dimension of the picture network first. It is the easiest case (one open index, no T · T, a network I know) and it
answers the question. Then the text network as the harder case.

**17-4. §17.6 — confusing or contradictory — medium**
> "If T is smaller than a tile, the work falls to the loops for the rest, and these are what a kernel for short texts would look like anyway."

Student: The first table says that at T = 1 the kernel with the copy takes three times as long (0.47 against 0.15 µs), and at T = 8
twice as long. The second says that the engine with this kernel loses nothing at T = 1. The reason given would make both kernels equal
in the first table too, and they are not. The real reason seems to be that the difference, 0.3 µs, disappears in 13 µs.
Fix: say that, and add a row for T = 8 to the second table, where it should be visible if anywhere.

**17-5. §17.4 — figure or code — low**
> "`const v = s.v in ends ? s.v : s.v.slice(s.v.length / 2);`"

Student: Half of a name? After looking at §6.4 I understood: the loop over tiles of `j` is called `jj`.
Fix: a comment: "// the loop over tiles of j is called jj".

**17-6. §17.9, "Where the compiler stands" — confusing or contradictory — low**
> "There are now two networks, and one compiler for both."

Student: The chapter began with "The third network of this book". And the text engine is built by `lib/openengine.js`, not by
`lib/compile.js`, so it is not one compiler either.
Fix: "three networks", and see W-1.

### Chapter 18

**18-1. §18.5 — confusing or contradictory — medium**
> "| nothing | 1 | 100 % | 202 µs |"

Student: Every chapter since 11 has told me that this network takes 151 to 154 µs. Here nothing is missing, one part, 100 % compiled, and it
takes a third more. All other rows are compared with this one. I guessed that the runtime with the table of values costs 50 µs, which
would be a cost of dividing. But Chapters 10 and 11 have 199 to 204 µs for the network without the common layouts, so probably this
`build` does not use Chapter 11.
Fix: one sentence under the table with the reason.

**18-2. §18.6 — figure or code — medium**
> "For 16 × 16 × 16 numbers the tuner measures 0.9 µs for it, 1.4 µs for the best generated kernel"

Student: The listing `poolRows` has shuffles of bytes, `lanes`, nested `loop` with carried pointers and `E.module`, none of it
explained. It is the hardest code of the chapter and saves 0.5 µs of 930. Two paragraphs earlier the text said that fusion puts hardswish into
the first max-pooling, and this kernel is "only if nothing was fused", so that one cannot even use it. §18.7 then has two
far better examples of the same idea (44 against 330 µs, 11 against 451 µs).
Fix: drop the listing. Keep the plugin with its line of index notation and say that a tactic with a finished kernel can be added.

**18-3. §18.8 — structure — medium**
> "So far, a network was a file. Somebody made this file from a program."

Student: The longest section of the chapter (1,000 words) begins a new subject after the story of `mine.onnx` is over, and §18.9
returns to that story. It has its own network, its own table and four new terms. It is told very well (the table with 347 and 1 is the
best moment of the chapter), but I read it tired. It belongs to the question "where does the graph come from", which Chapter 2 opened.
Fix: put §18.9 before it and make it a chapter of its own, or at least a second half with its own opening.

**18-4. §18.2 — undefined term — low**
> "Once softmax has become an exponential function, a sum and a division"

Student: *Softmax* appears here for the first time, as if known. §17.1 describes it without giving its name.
Fix: give the name in §17.1.

**18-5. §18.7 — confusing or contradictory — low**
> "There are four ways to deal with an operator that is not supported, then"

Student: Leave it, take it apart, plugin, change the network. But the largest step of the end, from 590 to 143 µs, came from a
fifth: writing the library's function anew.
Fix: name it in the list.

### Chapter 19

**19-1. §19.2 — difficulty jump — high**
> "The pattern is long because attention is." … "The kernel is written by hand"

Student: Here I got stuck for longest. First a pattern of nested strings with three `@` and a row of closing brackets, then thirty lines with
`X.D`, `H`, `S`, `W`, `dots`, `share`, `lane`, `across`, `vector`, and a loop that carries seven values. Of these only two are explained.
The idea before it is simple and well said (two sums, one pass, one division). I could check nothing in the code against it, and I
could not tell which of the two `loop` calls inside is over heads. The gain that follows is 1.51 to 1.47 ms.
Fix: show the kernel as plain JavaScript for one row and one head. Ten lines are enough: `total += e; mixed[c] += e * v[…]`. Put the
vector version and the pattern on the bench.

**19-2. §19.2 before §19.3 — structure — medium**
> "Before we change the loop, let us look at attention once more."

Student: §19.1 gave me a problem, 96 ms, and I wanted it solved. The observation that solves it (nothing changes in the old rows) is one
page long and needs only Figure 19.2. It has to wait behind the hardest section of the book, which improves the time by 3 %.
Fix: §19.1, §19.3, then §19.2 with the reason "now that keys and values are kept, attention is one row against many, and that is a kernel
of its own".

**19-3. §19.2, §19.3 — undefined term — medium**
> "down to the scale and the mask" … "This follows from the mask."

Student: The word *mask* occurs nowhere before this chapter and is not defined in it. I guessed that it means setting later places to 0. The whole argument of
§19.3 rests on it. The `/ 4` in `exp(q · k_j / 4)` is not explained here, and neither was the `e[0]` of §17.1. That q, k and v mean
questions, keys and values is said in passing, although *key–value cache* is the main term of the chapter.
Fix: define mask in §17.1, with the reason for the division, and give the three names there.

**19-4. §19.4 — confusing or contradictory — medium**
> "It knows two kinds of memory." … "We call this third kind *state*."

Student: §14.9 listed four kinds and called the fourth "**Persistent memory** … (Chapter 19)", and §15.9 used that name. I had
remembered it because the text said it would be needed. Now there are two kinds, a third one, and another name, and *state* already
means something else since §11.4.
Fix: "This is the persistent memory of §14.9", and keep that name.

**19-5. §19.4 — confusing or contradictory — medium**
> "While text 1 is waiting for its next turn, text 2 can use the arena. Only the state has to stay."

Student: In §15.4 what a request needs for itself was a context, "the arena, and nothing else", and the rule was one context for each
thread. Now two texts share one arena and own something else, called a session. May two threads continue two texts? I believe not. The
word *context* does not occur in the section. The listing is the third version of the same function (after §15.4 and §17.7), and I had
to compare them line by line to find what is new.
Fix: one sentence on session against context, and show only the lines that differ (where a block with a name is looked up in `state`).

**19-6. §19.6 — undefined term — medium**
> "Chapter 12 rounded weights and activations to 8 bits" … "| bits for each weight | steps |"

Student: Chapter 12 never uses the word *activations*, and §19.6 does not define it. In the table "steps: one for each column" made no sense at
first, because on the same page a step is the writing of one token. Chapter 12 called this number a **scale**.
Fix: "scale" in the table and the sentence below it, and "the numbers between the kernels" for activations.

**19-7. §19.6 to §19.9 — structure — medium**
> "For the GPU above I assume 4.8 ms for a step, plus 0.1 ms for each text"

Student: Up to §19.5 everything was built and measured. After that nothing is added to the engine. `steps` is a simulation, `Pages` is a
class that no kernel reads, and several devices are only described. The text does not say that the ground has changed. In 2,000 words
came tokens, weight-only quantization, AWQ, continuous batching, pages, sharing, three ways to divide a network, and guessing with a
small network, which stands under "More than one device" although it uses the idle arithmetic of §19.6.
Fix: one sentence at §19.6: "From here on we calculate, we do not build." Move the guessing to §19.6, and shorten §19.9 to its table.

**19-8. §19.7, table — number noise — medium**
> "| | refilled | 1,039 | 100 % | 15 ms |"

Student: One request every 200 ms, 200 tokens each, 32 seats. I calculated how many seats are occupied: about five or six, 17 %. The
table says that 100 % of the seats write. It can only mean "of the seats that are taken", and then it does not show what the text
concludes ("three quarters of the seats are idle").
Fix: name the column "of the occupied seats, writing", and add how many are occupied.

### Chapter 20

**20-1. §20.3, §20.4 — order (used before explained) — medium**
> "The rule needs a certain pattern, and without one of these four it does not apply" (below it a graph of `sub`, `div`, `transpose`, `conv`)

Student: The rule matches `conv(reshape(add(x, c)))`. The small graph contains no `add` and no `reshape`. So how can the rule apply to
it? I found the answer in Chapter 4: other rules first turn `sub` and `div` into a product and an addition, and the transpose into
a reshape. For the mistake itself I was also sent away: "Chapter 4 explains what is wrong with it", without a section number. The
detective story ends without the culprit's motive.
Fix: two sentences: "The other rules first rewrite these into add and reshape. The rule then adds c also in the border, where the
padding is 0 (§4.5)."

**20-2. Figure 20.3 — figure or code — medium**
> "After the third build there are two suspects."

Student: I did it by hand. Build 3 has Q=6 D=8, Q=2 D=16, R=2 C=16 packed and R=3 C=16 packed. The first three also occur in the right
builds 1 and 2. One suspect is left, not two. I ran `suspects` on the columns shown and got one as well. The second must be in a
column that the figure leaves out, and so the point of build 11 cannot be followed.
Fix: show the column with the second suspect in place of convolution 4, which never changes.

**20-3. §20.11 — structure — medium**
> "Everything after that was the attempt to know it before. The digit network now takes 0.3 µs."

Student: The last paragraph returns to the first question of the book, and I liked it. But it stands behind a list of seven projects,
under "What to build next", and an API list follows. And "now" is not true for me: the table of §1.6 already had 0.26 µs for the generated
engine. After twenty chapters the number is the same.
Fix: a section of its own at the very end. And use the number: "Chapter 1 could only show you this engine. Now you have built the
program that makes it."

**20-4. §20.7 — confusing or contradictory — low**
> "The first run of our own engine is about 4 times as slow as the later ones."

Student: §15.3 gave 1.3 ms against 154 µs, which is eight times.
Fix: one of the two, or say what is different.

### The seven chapters together

**W-1. Chapters 15 to 20 — structure — high**
> "The engine is finished. It reads networks, cleans them up, fuses, tunes, plans, and writes a file."

Student: Which engine? I went through the API lists. There are four builders: `compile` (Chapter 15), `build(fn, { profiles })` (17),
`build(fn, { compiled, … })` (18), `build({ read, add })` (19). Only the first two write a file. The divided network of Chapter 18 is a
JavaScript function, and nothing is said about its file, its contexts or one arena for all parts. The text network is never read from
an ONNX file in Chapters 17 and 19. Batches are computed for a GPU on paper, and our engine never answers two pictures at once. The
final report measures one request at a time on one core. So the way from a network to a server with many clients is described
piece by piece, and nobody ever walks it. Part IV promised to "serve many requests at once".
Fix: a table in §20.10 or before: which chapter works on which network, what has a file, contexts, open sizes, state. And one
section in Chapter 20 in which one engine file is loaded by a small server, with two contexts and random arrivals, and gets one number
(requests per second within a limit, §16.9).

**W-2. Figures 14.0 to 20.0 — figure or code — medium**
> "**Figure 17.0.** The map. The boxes in red have to learn something."

Student: In Figure 17.0 three boxes are red. The table of §17.2 and the sections 17.6 and 17.7 also change the choice of kernels,
the file and the runtime. Until the last chapter the map says `pictures.onnx`, `x [1, 32, 32, 1]` and `y [1, 10]`, also for texts. The
library of Chapter 18, the state and the loop of Chapter 19, and the queue of Chapter 16 have no place on it. From Chapter 16 on it no
longer told me where I was.
Fix: extend the lower half once, in Chapter 16: clients, queue, contexts. Add the library beside the runtime in 18 and the state in 19.

**W-3. All exercises — structure — medium**
> "**Exercise.** … How long does its block live? To the end, since the client looks at it only after the last call."

Student: The preface says that an exercise "gives the shape of its answer", and in the earlier chapters it did ("You should get 6").
Now question, answer and reason stand in one line in nearly all of the 13 exercises, and I had read the answer before I could think. There
are also few of them: one each in Chapters 19 and 20.
Fix: give only the result, and put the reason in a fold-out. In Chapter 19 add the obvious ones: memory for the keys and values of a given
network, and the greatest number of tokens per second for a given memory.

---

## 1. My ten sentences, and how they held up

Written from memory after Chapter 20, before looking back.

1. A trained network arrives as an ONNX file, which says what to compute but not how.
2. The compiler turns it into its own IR, with one definition per value, a meaning that can be executed, and inferred shapes, so that
   every later step can be checked against an interpreter.
3. Rules rewrite it, folding constants and moving normalization into the filters, because networks are written for training and not for speed.
4. What the compiler does not know is taken apart, added as a plugin or left to a library, so that every network runs.
5. Fusion puts the small operations into the large kernels, so that memory is walked through once and a GPU gets fewer orders.
6. For each kernel many candidates are generated and timed on the target machine, and the choice is made for the whole graph because
   kernels must agree on the layout.
7. A plan packs all temporary blocks into one arena, whose size is known before the first request.
8. Kernels, weights and calls go into an engine file, so that the server needs only a small runtime that checks before it runs.
9. The engine is shared, every request has a context of its own, and the server collects waiting requests into batches and is measured
   by the requests per second that it answers within a limit.
10. Sizes that vary keep a name up to a maximum, and texts are written in a loop with kept keys and values, where the batch is formed
    anew at every step.

**How they held up.** Sentences 1 to 3 and 5 to 8 are right, and I could give the reason for each stage without looking. That is the
great success of the book. Sentence 4 is right, but I cannot say how it connects to 7 and 8: a divided network gets no file.
Sentence 9 I believed and found not to hold for our engine. It never forms a batch, and no server is ever built (W-1, 17-3). I had also
forgotten recorded orders, and I think 16-1 is the reason: the chapter forgets them too. Sentence 10 joins two halves of which the second
(new batches at every step) was only simulated.

**Is the end an end?** Half. Chapter 20 is the right last chapter. §20.8 to §20.10 are honest in a way that made me trust the rest, and
the last paragraph closes the circle to Chapter 1. But it is hidden behind a project list, its number was already in Chapter 1 (20-3),
and the server with many clients is missing from it.

## 2. What carried each chapter

| chapter | ideas that carried it | sections with more than three new terms |
|---|---|---|
| 14 | lifetime; the most alive at once as a bound; largest first, then change the order | none |
| 15 | calls with relative addresses; weights prepared while loading; engine against context | 15.8 (checksum, CRC-32, trust boundary, signature) |
| 16 | recorded orders; happens-before; load and batches that form by themselves | none, but seven bold terms in nine sections |
| 17 | a dimension with a name; distances of the largest size; pieces for the rest | **17.1** (table of places, q/k/v, share, attention, head, normalized row, transformer) |
| 18 | fallback and levels; decomposition and plugin; capture with guards | 18.6 (Amdahl's law, plugin, shuffle, opaque), 18.8 (graph capture, guard, version, graph break, and three names from PyTorch) |
| 19 | nothing old changes, so keep it; one token is limited by reading the weights; a new batch at every step | 19.4 (prefill, decode, append, state, session), 19.6 (token, activations, weight-only quantization, AWQ) |
| 20 | own inputs against right inputs; halving and cutting down; compare something with itself | none |

## 3. What worked and must be kept

- The openings of 14, 15, 18 and 20. Each names something that is wrong with what I have ("948 KB … that nobody will ever look at",
  18 seconds, one unknown operator, "the scores are not the same as in PyTorch").
- §14.2 to §14.4: problem, bound, picture, method, and a second picture where the method fails. Walkthrough 14.1 is the best in the seven chapters.
- §14.8: a check that relies on the lifetimes, then the question what happens if they are wrong, then NaN.
- §15.4: two requests in one arena, both answers nonsense, then the word *context*.
- §16.7: the model says 1.8 ms and the machine 220 ms, and the text explains why the best time was the wrong number.
- §16.8: the walkthrough of batches that form by themselves, and the table with its last column.
- §17.2: the table of what every part has assumed. It is a review of the whole compiler and a plan for the chapter. Other chapters could use it.
- §18.3: a cycle, levels, and the short proof that no division has fewer parts. §18.7: why 512 cases are enough.
- §18.8: the table with 347 and 1.
- §19.3 and §19.5: one observation and a factor of 51. §19.10: the book asks whether it is still needed, and answers.
- §20.2: the two columns and the small table of what they mean. I will use this for my own programs. §20.7 and the self-criticism of §20.8.

## 4. The fifteen most harmful problems for a newcomer

1. 17-1 Attention, heads and transformer in one section without a number (high)
2. 19-1 The attention kernel and its pattern, unreadable (high)
3. 16-1 Batches computed as if orders had never been recorded; "forty times" becomes nine (high)
4. W-1 Four builders, no server: the pieces of Chapters 14 to 19 never meet (high)
5. 17-3 "Must we build 64 of them?" is never answered, and the easy example is missed
6. 19-3 *Mask* and the division by 4 are never explained, although the cache rests on the mask
7. 19-4 Persistent memory is renamed *state*, and the count of kinds of memory changes
8. 19-2 The cure for the 96 ms waits behind the hardest section
9. 19-5 Session and context: who owns the arena now?
10. 16-3 Three sections on streams inside a network that our network cannot use
11. 19-7 From building to calculating without a word, and too many topics
12. 15-1 11 kernels, 27 calls, 27 kernels
13. 20-1 The smallest graph does not contain what the rule matches, and the reason for the mistake is left to Chapter 4
14. 17-4 Two tables that disagree about short texts, with a reason that does not fit
15. 18-1 The same network takes 202 µs instead of 151, without a word

## 5. If you could do only one thing to each chapter

- **14:** Move the two checks (§14.8) directly behind §14.6 and reduce the order of the calls (§14.7) to its figure and one paragraph.
- **15:** Bring the refit (§15.7) up to the prepared weights (§15.2), and fold §15.6, §15.8 and §15.9 into one section on what can go wrong.
- **16:** Start with the queue and the batches, and let recorded orders and streams answer "how do we make the fixed cost smaller?".
- **17:** Open the batch of the picture network first, and give attention a section of its own with a worked example of three places.
- **18:** End with `mine.onnx`, and make graph capture a chapter of its own.
- **19:** Tell the key–value cache before the attention kernel, and mark where building ends and calculating begins.
- **20:** Add one section in which one engine file serves many clients, and put the last paragraph at the very end.

## 6. The two places where the difficulty jumps most

**§17.1, from Chapter 16.** Until then every new operation came with a tiny example, and the networks were made of parts I knew. Here a new
kind of network arrives complete, in the same breath as the subject of the chapter. Missing before it: attention calculated once by hand
for three places (fit, exponential, zero for later places, sum, share, new row), the words mask, question, key, value and softmax, and an
easier first case for a dimension with a name.

**§19.2, from §19.1.** From drawing a character by lot to a pattern of 16 nested operations and thirty lines of vector code in one step.
Missing before it: the same kernel in plain JavaScript for one row and one head, a reminder of the shapes ([T, 64] cut into 4 × 16), and a
reason to want it at this point. After §19.3 there would be one.
