# Student review of Chapters 4 to 13 (first drafts)

I read the preface and Chapters 1 to 3 quickly, then 4 to 13 in order and completely. I looked at every numbered figure, at some frames of each walkthrough and at the picture of every sketch in these chapters. I worked the exercises with a number as answer and recomputed the small sums. Where I say "I checked", the arithmetic is from the text's own tables.

The arc is good and I could follow it: clean the graph, generate loops, merge, make products fast, make convolutions fast, try everything, choose for the whole graph, use fewer bits. The two main problems are these. First, the numbers that are supposed to carry the argument from one chapter to the next contradict each other or the sentence beside them, in Chapters 6, 7, 8, 9, 10, 11 and 13. Second, the program I was building disappears after Chapter 3.

---

## Findings

### Whole book

**G1. Preface P.1; Chapters 4 to 13** | structure | high
"The program runs from end to end after every chapter, so an improvement can always be measured on a real request."
- Student: The word `minirt` does not occur once in Chapters 4 to 13. "Engine file" occurs once, in §10.7. The caption of Figure 1.5 says "This map returns at the start of the next chapters with the finished boxes filled in"; it returns in 2 and 3 and never again. I no longer knew where I was in the compiler, or whether generated Wasm kernels, packed weights, workspaces and 8-bit tables still fit into the engine file of Chapter 2. I guessed yes. Nothing confirms it. Chapter 9 ends without a time for a request.
- Fix: Put the map at the start of every chapter with this chapter's box in red. End every chapter with the same three lines: the `minirt build` and `run` output, and the time of a request before and after.

**G2. Chapters 4, 5, 7, 8** | motivation | medium
"The network is hardly faster." (§4.9)
- Student: Chapter 4 changes 17.03 ms to 16.92 ms. Chapter 5 measures nothing. Chapter 7 goes from 481 to 498 µs. Chapter 8 changes nothing in our network. Each says so honestly, but I met "it does not help here" in three of five chapters and an unmeasured machine in the fourth. The payoffs are "for a GPU" (predicted by a model) and "for a language model" (asserted).
- Fix: One running table of all engines, with a column "pays when …". For Chapters 7 and 8, one measured case where it does pay. §7.2 (4.1 times for large tensors) and §8.4 (10.3 to 25.3 for n = 1,024) already have one; say in the chapter's result section that this is the payoff.

### Chapter 4

**4a. §4.1** | difficulty jump | high
"After each comes a **batch normalization** … Such an addition is called a **residual connection**"
- Student: I came for "small rules that replace one piece of the graph by another". Before the first rule I had to learn convolution, filter, padding (defined only in a caption), channel, stride, batch normalization, residual connection, tensors with four dimensions, and attributes. Figure 4.1 shows one channel and stride 1. Channels and stride exist only in one dense paragraph and in a formula with seven indices.
- Fix: Split it. One section on convolution, with a second small picture for two input channels and two filters. Leave batch normalization to §4.6, where it is explained anyway, and the residual connection to §4.2, where Figure 4.2 shows it.

**4b. §4.1** | structure | medium
"The network has six convolutions."
- Student: Their sizes come five chapters later, in §9.1. Without them I could not check "6.5 million additions and multiplications" (§5.8). §6.1 talks of a 3 × 3 filter, and §7.5 surprised me with "a filter of 5 × 5 in eight channels". I had to work out that 5.8 is only right if the first filter is 5 × 5.
- Fix: Move the table of §9.1 here, with the three matrix products added.

**4c. §4.1, Exercise** | order | medium
"What is the shape of the result, and how many multiplications does it take?"
- Student: No rule for the size of a result is given, only "with stride 2 the result has half as many rows and columns". Figure 4.1 turns 3 × 3 into 4 × 4 without saying why. My own formula gave (32 + 2 − 3) / 2 + 1 = 16.5, and I guessed that one rounds down.
- Fix: One line: rows = floor((rows + 2 · pad − filter) / stride) + 1, with Figure 4.1 as the example.

**4d. §4.2** | order | medium
"%64 = matmul %63, weight : f32[1, 16, 16, 32]"
- Student: The type rule of §3.6 refuses a matmul unless both shapes have two dimensions. Here one has four. The only hint is "two matrix products applied at each pixel" a page earlier.
- Fix: One sentence: the last dimension is multiplied, the others are only repeated. This also explains why the channels must stand last, which is the reason for all the transposes.

**4e. §4.3 to §4.5** | order | medium
"The first version of a rule in §4.6 moved a factor into the weights"
- Student: §4.4 discusses a bug in a rule that I had not seen. The wrong rule before it puts `b.mul(b.weight(…), c)` into the graph, which only makes sense after constant folding (§4.5). Folding is the easiest idea of the chapter and the first row of the table in §4.2, and it comes third.
- Fix: Move folding, with `exp weight` as its example, before the transposes. Move the story of network 189 into §4.6.

**4f. §4.8** | motivation | medium
"but here an addition stands in between"
- Student: I asked at once: why not move the addition past the convolution? The answer is the padding of §4.4, four sections back. The text does not say so. Without it the example looks like a clumsy choice and not like a real conflict between rules.
- Fix: Add "and it cannot be moved behind the convolution, because of the padding (§4.4)".

**4g. §4.9** | confusing or contradictory | medium
"every convolution is now followed by one addition of constants and a relu, with nothing in between"
- Student: I counted in Figure 4.3. The third and the sixth convolution are followed by add, add, relu, because of the shortcut. The claim holds for four of six.
- Fix: "… by one addition of constants, in two cases by the addition of the shortcut, and by a relu."

**4h. §4.1** | confusing or contradictory | low
"A tensor of pictures has the shape [pictures, channels, rows, columns]."
- Student: The input was just given as [1, 32, 32, 1]. By this rule that is 32 channels of 32 × 1 pixels. It is resolved in §4.3.
- Fix: "The file has the channels last for the input; §4.3 deals with it."

**4i. §4.8** | difficulty jump | low
"This is **equality saturation**."
- Student: Equality saturation, e-graph, egg, TASO and AITemplate in two paragraphs, followed by "This book keeps to ordinary rules". I could not tell what I was supposed to remember.
- Fix: Move the paragraph into a box or into Further reading. The sketch can stay.

### Chapter 5

**5a. Opening and §5.1** | motivation | high
"The machine that measured the numbers in this book has no GPU."
- Student: Chapter 4 ended with "The products are slow because of their kernels, and Part II makes them many times faster". I wanted that. Instead I got a machine that the book cannot run, a model of it "on paper", and no change to my compiler. P.3 promises that each chapter opens with something the previous program cannot do; this one does not. I believed until §6.9 that the rest of the book would be about GPUs.
- Fix: Three sentences at the start: kernels are generated for two targets; everything is measured on the CPU; this chapter is here because lines, groups and tiles are easier to see on a GPU and return for the CPU in Chapters 6 and 8. Then open with our slow matrix product on both machines.

**5b. §5.2** | undefined term | medium
"This book says thread, workgroup, group for a subgroup, and launch."
- Student: The code uses "group" for other things: `launch(device, kernel, buffers, groups)` counts workgroups, `let i = group.x * 256 + t` is the number of a workgroup, and `@group(0)` and `createBindGroup` are about buffers. In §5.6 `group.x` reads like the group of 16 that §5.4 has just introduced, and it is the workgroup.
- Fix: Choose another word for the subgroup, or rename the variables to `workgroups` and `wg`. Say once that `@group(0)` has nothing to do with either.

**5c. §5.3** | order | medium
"The host cannot call a GPU kernel as it calls a function."
- Student: The first kernel (5.2) and the groups in which its threads move (5.4) belong together. Between them stand the host's API, the queue and waiting. I had to go back to 5.2 to read 5.4. The parameter `times` of `launch` makes sense only in 5.8.
- Fix: Move §5.3 directly before §5.8 (what a launch costs).

**5d. §5.4** | figure or code | medium
"Here is the core of the model, which is short"
- Student: `runGroup` comes before the example of the cheap and the costly branch. `wants`, `n`, `at`, `of` and `advance` are not explained. The four rules in words were enough, and I skipped the code.
- Fix: Put the example first. Drop the listing or leave it to the sketch.

**5e. §5.5** | order | medium
"16 × 16, through the workgroup's memory"
- Student: The best row of the table uses shared memory and "wait for each other". Both are explained in §5.6. There is no code and no picture for it, although the idea "returns in Chapter 8".
- Fix: Move this row and its paragraph to the end of §5.6, with a small picture of one tile.

**5f. §5.8** | figure or code | medium
"what the machine can do: { launch µs, bandwidth GB/s, peak GFLOP/s }"
- Student: The listing of `profile` stops after its inner function. The outer brace never closes, `timed` is not shown, and none of the three numbers is measured. The device profile is needed again in §7.6.
- Fix: Show only `slope`, with one call for one of the three numbers.

**5g. §5.5** | confusing or contradictory | low
"as the memory of an ordinary processor does (§1.6)"
- Student: §1.6 says nothing about lines. The sentence I needed is in §2.5: "a cache moves data in blocks of 64 bytes".
- Fix: Correct the reference and repeat the sentence, because Chapters 6 to 8 depend on it.

**5h. §5.4** | number noise | low
"the same numbers, sorted first | 3,278"
- Student: By the four rules a costly group takes 23 steps, a cheap one 4, a mixed one 24. The random row fits exactly (256 · 24 = 6,144). For the sorted row no split into costly and cheap groups with at most one mixed group gives 3,278; the nearest I found is 3,267.
- Fix: Say what else is counted, or give the number of groups of each kind.

### Chapter 6

**6a. §6.9** | confusing or contradictory | high
"The convolutions take 775 µs of the last row, the matrix products 42 µs, and all other steps together 43 µs."
- Student: The last row is 0.48 ms. 775 + 42 + 43 = 860 µs. The parts are nearly twice the whole. This is the sentence that motivates the next chapter, and I could not tell which number to believe.
- Fix: Measure the parts and the whole in the same run, or say how they were measured and why they do not add up. See also 9a, 10a and 11b: the same gap runs through the book.

**6b. §6.4, §7.3, §8.3** | undefined term | high
"The eight vectors of sums stay in registers while k runs"
- Student: "Register" is used from here on and is never defined; Chapters 1 to 5 do not contain the word. I guessed "a local variable inside the processor". Chapter 8 then builds its central idea, the register tile, on it. "Clock cycle" in §8.3 is not defined either.
- Fix: Define it here: a processor computes only with numbers in registers; there are 16 for vectors; everything else is loaded from the cache or from memory.

**6c. §6.2** | figure or code | medium
"The result is a tree."
- Student: No tree is printed or drawn. I see `simpleNest` with the unexplained helpers `N.parse`, `extents`, `N.map`, `num` and `d.sum.over`, and then the output of a different generator. So I never saw the thing that every later section changes. (The comment in the listing says `a[24*i + k]`, the text has 64 columns.)
- Fix: Draw the tree for a 2 × 3 by 3 × 2 product, before the code.

**6d. §6.4, Tiles** | confusing or contradictory | medium
"In `i jj:8 k j`, the sums of eight columns are collected at the same time, in eight local variables, while k runs."
- Student: Frame 3 of Walkthrough 6.1 shows `i jj:4 k j` with "576 numbers loaded in all", the same as `i k j`. With local variables it would be 4 · 8 · 6 · 2 = 384. The local variables seem to appear only with `:unroll`, which is explained one paragraph later. No code of a tiled loop without unrolling is shown.
- Fix: Print the tiled loop alone. Say "once the loop over j is unrolled".

**6e. §6.4** | confusing or contradictory | medium
"The exchange of loops alone gains nothing for matrices as small as these"
- Student: It loses: 267 µs instead of 152 µs. I had just learned that `i k j` reads b well. The reason given (b fits into the cache) explains no gain, but not a loss. The reason can be read from the walkthrough: y is loaded and stored in every step, 576 loads against 384.
- Fix: Say that it is slower, and why.

**6f. §6.4** | difficulty jump | medium
"The best schedule in the table below goes one step further and unrolls two rows as well, with 16 columns each."
- Student: This section has order, tiling, unrolling, vectors, and a small language of words (`ii:2 jj:16 k i:unroll j:vector`). The schedule that wins, and that Chapters 7 to 10 start from, gets one sentence and no listing.
- Fix: Make unrolling and vectors a section of their own. End it with the generated code of the best schedule for a tile of 2 × 4.

**6g. §6.7** | difficulty jump | medium
"The solution is to treat the loop as a function that calls itself"
- Student: A new language (Mid), SSA with loops, and a listing with `c.label`, `c.goto`, `c.bind`, `c.branchOut` and `sure`, none of it explained. I understood the sentence and not one line of the code. Nothing up to Chapter 13 needs it.
- Fix: Show a loop that adds 1 to 3, written as a function with parameters, and drop the listing. The GPU half of the section is fine.

**6h. §6.3** | assumed background | low
"This line is equal to the one in the handwritten kernel of Chapter 4, where it took thought to get right."
- Student: Chapter 4 prints only the meaning of conv, which uses `cell`. I have never seen that kernel.
- Fix: Drop the reference or print the two lines there.

### Chapter 7

**7a. §7.6 and §7.7** | confusing or contradictory | high
"It does not have to predict a time exactly. It has to say which of two ways is faster"
- Student: For the core the model predicts 281 µs without fusion and 242 µs with it, 14 % less. §7.7 measures 481 µs and 498 µs. On the only machine that was measured, the model says "faster" and the clock says "no faster". That is the one job it had. The text never puts the two tables together; §7.7 even explains why no gain was to be expected. I stopped trusting the H100 column, which is the only argument for the chapter's effort.
- Fix: One table with predicted and measured time side by side, and a sentence on what the model leaves out (the arithmetic does not run at its peak, the tensors come from the cache). Then say why the H100 prediction is safer: 3 µs times the number of kernels is most of it.

**7b. §7.2** | order | medium
"Here is the function that merges a producer `p` into a consumer `c`, for all cases of this chapter"
- Student: It handles sums, borders, repeated dimensions and "heavy" kernels before I know that a sum is a problem (§7.3). `readsOf`, `padded`, `lined`, `ranged`, `to`, `table` and `value` are unexplained. The substitution just before it was so clear that the listing took something away.
- Fix: Print a four-line version here for producers without a sum. Put the branch `if (p.d.sum)` into §7.3.

**7c. §7.3, again in §7.5 and §13.2** | confusing or contradictory | medium
"y[n,d,p,q] = max(sum(c,i,j) a[n,c,p+i-1,q+j-1] * b[d,c,i,j] + c[d,0,0], 0)"
- Student: `c` is an index of the sum and also a tensor. Two formulas later `d[d,0,0]` does the same with `d`. And where does the sum end? In §6.1 `sum(k)` reached to the end of the line. Read like that, the constant is added in every term. I needed the English text to know which is meant.
- Fix: Name constants `bias[d]`, `skip[…]`, `scale[d]`. Use brackets around the sum, as the formula in §13.2 does.

**7d. Opening** | confusing or contradictory | low
"where §1.3 did it by hand for three operations"
- Student: §1.3 is about measuring. The merged loop is in §1.5.
- Fix: Correct the reference.

### Chapter 8

**8a. §8.1 and §8.2** | confusing or contradictory | high
"Why is the second schedule so much faster than the first, although both use the same vector instructions?"
- Student: §8.2 answers with the roofline, but only for numbers from main memory. The table asks the question already for n = 64: 8.8 against 20.8. A 64 × 64 matrix has 16 KB and the core's cache 48 KB (§8.4). From the cache the first schedule may reach min(30, ½ · 66) = 30 GFLOP/s; the dashed line in Figure 8.1 says the same. Even if the loads of y are counted, the limit is 16.5. It reaches 8.8. So the theory does not explain the example it was introduced for.
- Fix: Ask the question for n = 1,024 only, or give the missing reason for small matrices: y is loaded and stored for every term, and each addition waits for the one before, which is §8.3. The text also has to decide whether the intensity of the first schedule counts y.

**8b. §8.3 and §8.4** | difficulty jump | medium
"The address decides on a set of 12 places, and there are 64 such sets on our machine."
- Student: In a page and a half: registers, clock cycles, additions that take four cycles, two units, sums that spill to memory, the size of the cache, sets, conflicts between addresses, tiles of k, packing, and hardware that fetches ahead. I had two sentences about caches from Chapters 1 and 2. For the sets there is a sketch and no figure in the text. This is one of the two steepest places in the ten chapters.
- Fix: A short section before 8.2, "What is inside a core": registers, one addition with its delay, a small cache with 4 sets, each with a picture. Then 8.3 and 8.4 only have to use them.

**8c. §8.1** | confusing or contradictory | medium
"The best schedule of Chapter 6 reached the limit of our processor core, P = 30 GFLOP/s, for matrices of 64 × 64."
- Student: The table directly below says 20.8 for 64 × 64, and 23.9 for the larger 512. Chapter 6 had 28.3. The intended story, "fast when small, slow when large", is visible only in the last row.
- Fix: Use one measurement for the sentence and the table. If n = 64 really is slower than n = 512, say why.

**8d. §8.3, Figure 8.2** | figure or code | medium
"the units are idle seven eighths of the time"
- Student: Then one sum should give 30 / 8 = 3.75 GFLOP/s. The figure shows 12. Four sums (1 × 16) should give half, and give 27. The tile of 8 × 4 has the ideal 8 sums and gives 18. "In general and not in the details" did not help me: the rule "8 sums" cannot be seen in the figure.
- Fix: Name two or three tiles where the rule works and one where it fails, with the reason. Or replace "about 8 are needed" by what the figure shows: from 4 to 9 sums nearly every tile with at least 8 columns is good.

**8e. §8.4** | confusing or contradictory | medium
"It helps with the first problem and not with the second."
- Student: If all lines of a tile still compete for 12 places, a tile of 256 rows does not stay in the cache either. But the speed for 1,024 goes from 10.3 to 18.8. Where does that come from? I guessed the larger cache of the table in §8.2. The text does not say.
- Fix: One sentence that names the second cache.

**8f. §8.5 and §8.8** | order | medium
"a recipe, understood by build() of lib/engine7.js"
- Student: `template` already returns `{ consts, parts }`. The word "recipe" and the field `temps` appear only in the API box, without an explanation. Chapters 9, 10, 11 and 13 are built on recipes.
- Fix: Introduce it in the text of §8.5: a recipe is a list of kernels that run one after another, with prepared constants and temporary memory between them. Give a two-line example.

**8g. §8.6** | confusing or contradictory | medium
"its intensity must rise by a factor of 80"
- Student: The new kernel uses each number 16 times. The text goes on as if the goal had been reached. In the model all steps fall only from 49,408 to 35,072. Is 16 enough? Is a tile of 80 needed?
- Fix: "This gives a factor of 16 of the 80. Larger tiles and more results per thread give the rest."

### Chapter 9

**9a. Opening** | confusing or contradictory | medium
"Under the schedule of Chapter 6 they need 772 µs together."
- Student: With that schedule the whole request takes 481 to 498 µs (§6.9, §7.7; 486 in §10.6). Six of its kernels cannot take 772. The table in §9.6 does add up to 772, so it is not a slip. After "In the end the six take 286 µs" I expected the time of a request, and it is not given.
- Fix: As in 6a. End the chapter with the time of a request.

**9b. §9.4** | difficulty jump | high
"For a picture the trick is applied twice, first along the columns and then along the rows."
- Student: Four pixels and three weights: very clear, I checked 7 and 11. Then one sentence takes me to two dimensions. Then come matrices for two sizes, then many channels and many tiles, then a recipe of five parts with `v`, `u`, `x`, `z`, `at`, `gw`, `TP`, `TQ`, `T` and `q%m`. The key idea, "At one place of all tiles, the sum over the channels is an ordinary matrix product", has one line. No other page asks for so much at once. Figure 9.2 made it clear to me, not the text.
- Fix: One step in between: a 4 × 4 picture, one channel, with numbers: B on the columns, B on the rows, 16 products, A twice. Then one sentence for "many channels" with Figure 9.2. Print only one part of the recipe and leave the rest in the library.

**9c. §9.5 and §9.6** | confusing or contradictory | medium
"Without the conversions it would be the fastest."
- Student: Said about the fourth convolution. In the table of §9.6 it is the fastest with the conversions, 41 µs against 49 for im2col. In the same section the example of a rule is "im2col for a step of two", and the table says channels last.
- Fix: Correct both. The better point is: "it is already the fastest, and 7 of its 41 µs are conversions".

**9d. §9.6** | motivation | medium
"No column wins everywhere."
- Student: But the table has a very simple rule: Winograd 4 × 4 wins wherever it applies, channels last wins the other two. I would write that line and skip Chapter 10. The reasons why this is not enough (other sizes, other machines) are asserted.
- Fix: Add a column for a second machine or browser, or two more shapes where the order changes. One counterexample is enough to make me want the tuner.

**9e. §9.7** | confusing or contradictory | medium
"Winograd's method is the first change in this book after which the results are not equal to the last bit."
- Student: §4.9: after the rules "the scores … differ by at most 0.00002". §6.8: "In four of five, the result agreed … to the last bit", so in one of five it did not.
- Fix: "the first change that computes other intermediate numbers", without "the first … not equal to the last bit".

**9f. §9.1 to §9.5, from §6.1 on** | undefined term | low
"The fourth moves its filter in steps of two."
- Student: §4.1 taught me "stride" and "padding". The text now says "step" and "border", while the code keeps `stride` and `pad`. I wondered whether a border was something else than padding.
- Fix: Keep the words of §4.1.

### Chapter 10

**10a. §10.6** | confusing or contradictory | high
"A kernel that is timed alone finds its inputs in the cache, since it has just used them. In the engine, other kernels have run in between"
- Student: This would make the engine slower than the sum of the table. I added the table: 21 + 64 + 73 + 31 + 28 + 52 + 16 + 29 + 1.1 = 315 µs. The engine takes 230 µs. It is faster than the sum, although two of the 11 kernels are missing from the table. The explanation points in the wrong direction, in the chapter whose subject is measuring fairly.
- Fix: Find the real reason (the single timings are too high by about the same factor in §6.9, §9 and §11.6) and give it here. State the sum in the text.

**10b. §10.3** | confusing or contradictory | medium
"The choice changes all the time, and it hardly matters."
- Student: The table beside it gives a worst loss of 15 % for one sample and 9 % for more samples. That is more than several of the improvements in this book. The cells ("matmul R=3 C=16 packed=false (4), …") are hard to read, and I had to guess that "(20)" means 20 of 20.
- Fix: Give the typical loss next to the worst one. Replace the lists by "different winners in 20 tries".

**10c. §10.4** | confusing or contradictory | medium
"If Winograd's method has already been measured with 27 µs, there is no need to build the direct kernel."
- Student: `tune` goes through the list in order, and `TACTICS` has direct and im2col before winograd. So the direct kernels are always measured first, and this case cannot occur. The bound skips 10 of 167 candidates; the second observation, which has three lines of text, saves nearly everything.
- Fix: Sort the candidates by their bound before the loop, or use an example that happens. Shorten the part about the bound.

**10d. §10.4** | confusing or contradictory | medium
"With 30, the fastest kernel for the average would seem to break the limit."
- Student: P = 30 was the limit in Chapters 1 and 8. "It is a safe argument" has just been said, provided that the peak rate is right. Now a kernel beats it. Is the 30 wrong, or does the average do something else than additions and multiplications?
- Fix: One sentence with the reason.

**10e. §10.2, Figure 10.1** | figure or code | medium
"the fastest took 24.4 µs, the median is 43.4 µs"
- Student: In the figure nearly all of the 600 runs are in the first two bars at 24 µs, and the axis ends at "53 µs and more". A median of 43 is impossible there. The text says that the first run took 125 µs, the figure 91. On the right only the first two runs are slow, and a run near the end is slower than the first; I do not see code that "improves while the kernel is already running".
- Fix: Make text and figure from the same run. For the warm-up show about the first 20 ms, as Figure 1.2 did.

**10f. §10.6** | confusing or contradictory | medium
"convolution 2 | im2col D=2 Q=16 | 64 µs | winograd m=4, 72 µs"
- Student: In §9.6 the same convolution took 111 µs with im2col and 67 with Winograd's method, and the text said that counting operations "would have been right" wherever that method applies. Now im2col wins. Convolution 3 is "the same" and has another winner. The text comments on the average and not on this. I also expected 2 and 3 to share one entry of the timing cache.
- Fix: Use it. It is the best example of "too close to call" in the chapter. Say that 2 and 3 have different epilogues and therefore different keys.

**10g. §10.8** | number noise | low
"stopped at 2 × 16, which reaches 100 % of the speed of the best tile"
- Student: The picture of the sketch says that only 14 of the 30 starts reach 98 % of the best. The text reports one start that worked.
- Fix: Give both numbers.

### Chapter 11

**11a. Opening and §11.6** | motivation | high
"It would be natural to think that the fastest kernels make the fastest engine. They do not"
- Student: In the table of §11.6 "every kernel alone" is predicted at 207 µs and "solved" at 207 µs. I recomputed it from the numbers of the network sketch: 207.3 and 206.7, a gain of 0.6 µs. Measured it is 184 and 178, a difference that §11.7 itself does not trust. The opening compares 178 with 221 µs (channels first everywhere) and does not mention the greedy row. So the claim is shown for three invented kernels and not for our network, and the text does not say so. The gain comes from having variants for both layouts (§11.1).
- Fix: Say openly that greedy is almost optimal here because reformats cost only 1.0 and 2.4 µs. Then show when it is not: the same table with a reformat ten times as expensive, which the sketch already offers. Change the opening to match.

**11b. §11.6** | confusing or contradictory | high
"That is a **lower bound**: with these kernels, no combination can be faster."
- Student: The bound is 202 µs. The next column of the same table has engines that were measured at 178, 184 and 186 µs. All three beat the bound. It is a bound for the prediction, and the predictions are 12 to 26 % too high, always on the same side. "Whoever wants a faster engine now needs a new kernel" does not follow for me.
- Fix: "A lower bound for the predicted time". Deal with the constant gap in §11.7, where "They agree roughly" hides it.

**11c. §11.1** | confusing or contradictory | medium
"convolution 5 … 57 µs | direct, last Q=2 D=16"
- Student: Convolutions 5 and 6 have the same shape (§9.1). For 6, Winograd's method with channels last takes 21 µs. For 5 the best with channels last is a direct kernel at 57, just after the text says "Winograd's method gains most". Did it not apply, or was the time disturbed? The only real conflict between the layouts in the network hangs on this cell.
- Fix: Explain it or measure again. If it was a disturbance, the solution becomes channels last from convolution 2 on, and 11a gets worse.

**11d. §11.4** | figure or code | medium
"The idea survives if we look at it in the right way."
- Student: The chain has an invented table, a figure, a walkthrough and an exercise. The branch, which is the harder half, has one paragraph and thirty lines of code. I could not say what the "4 at most" states of our network look like.
- Fix: A table of the states for one residual block, kernel by kernel, with the rows that fall together.

**11e. §11.4, Exercise** | confusing or contradictory | medium
"So there are at most 6. (Our kernels read and write in the same layout. … 4 states can really occur.)"
- Student: I got 6, was glad, and was then told 4 in brackets. Which one is the answer?
- Fix: Ask for the 6. Make the 4 a second question.

### Chapter 12

**12a. §12.5** | confusing or contradictory | medium
"The test uses the 360 pictures and the same moved by one pixel in four directions, 1,800 in all. With 32 bits, 1,762 are right."
- Student: §4.1 has the same test in a table: 352 + 345 + 348 + 351 + 352 = 1,748. That is 14 fewer. Perhaps one of 32 pixels is meant here and one of eight there. I could not find out.
- Fix: Say which pixel, or use the same test.

**12b. §12.5** | structure | medium
"8 | least error | per channel" and "8 | largest | one"
- Student: §12.3 and §12.4 taught me two choices. The table always changes both together. With 4 bits it is 1,728 against 1,604, and I cannot tell which of the two did it.
- Fix: For 4 bits, add the two mixed rows.

**12c. §12.5 and §12.7** | order | medium
"These are the results for the weights and the inputs of all nine convolutions and matrix products."
- Student: How was the network quantized for this? The two operations that do it come two sections later. There, the printed graph comes after 25 lines of `insert`, although it explains them.
- Fix: Show the five lines of IR with quantize and dequantize before §12.5, with their one-line meanings. Leave `insert` and `verifyElements` in §12.7.

### Chapter 13

**13a. §13.5** | confusing or contradictory | high
"On this machine, a quarter of the multiplications is worth more than two at a time."
- Student: The table half a page later compares exactly these two: dot 41, 42, 35, 36 µs against Winograd's method 51, 57, 37, 49. Dot wins all four rows. "The two are close together" is not true for three of them; Chapter 10 called two percent close. So the sentence cannot be the reason why the 32-bit engine is faster. I think the reason is Winograd's method with channels last (27, 32 and 21 µs in §11.1), which the 8-bit engine does not have.
- Fix: Compare with the kernels of Chapter 11, and name the layout as the difference.

**13b. §13.5** | motivation | high
"The tuner of Chapter 10 may choose, for each kernel"
- Student: And then? There is no time for the 8-bit engine after the tuner has chosen. This is the last chapter of the part. After two chapters about fewer bits, the fastest engine is still the one of Chapter 11, and I learned it from one table row. I do not know whether quantized kernels take part in the choice of layouts.
- Fix: Add the row "8 bits, tuned". Close Part III with one table of all engines since Chapter 4: time, memory, right answers. If 8 bits lose on this machine, say so in the opening and give the reason to read on: memory, and machines with ratio 4 or 30.

**13c. §13.4** | motivation | medium
"It takes two vectors of eight 16-bit numbers"
- Student: The numbers are widened to 16 bits before the multiplication, and the weights are kept with 16 bits. Then why quantize to 8 bits and not to 16, with a much smaller error? I guessed that sums of 16-bit products would not fit into 32 bits. The text does not say it.
- Fix: One sentence with the overflow: two products of 16-bit numbers already fill 32 bits.

**13d. §13.4** | figure or code | medium
"The inner part of the kernel then looks like this."
- Student: `place`, `load`, `tp`, `wp`, `vec`, `v128.load_splat`, and then `facts` (another one than in Chapter 9), `pairsOf`, `packPlanes`, `dotPlanes`, `byWasm`, `rowsRecipe`. Figure 13.1 told me everything; the two listings told me nothing. `dotSum` also refuses sizes that are not multiples of 4 and 8, and the text does not mention it.
- Fix: Replace both by six lines of plain JavaScript that do what Figure 13.1 shows. Mention the restriction in words.

**13e. §13.5** | confusing or contradictory | medium
"32 bits, plain loops (Chapter 7) | 506 µs"
- Student: "Plain loops" in §6.9 is the engine that takes 2.51 ms. The 506 µs belong to the engine with vectors and tiles. The text repeats it: "2.1 times as fast as with 32 bits and plain loops".
- Fix: "32 bits, direct kernels with the schedule of Chapter 6".

**13f. §13.6** | confusing or contradictory | medium
"one tensor breaks the second half of the first rule"
- Student: The first rule is "Quantize both inputs of every convolution and matrix product". It has no half about results, and the reader of the tensor is an average. I read the list three times.
- Fix: Add the missing rule ("and quantize what a kernel hands to the next one") or drop the reference.

**13g. §13.1** | undefined term | low
"After the bias and relu, the result is quantized for the next one"
- Student: "Bias" is never defined. The only earlier use is a variable for exponents in §12.1.
- Fix: "the added constants, usually called the bias".

**13h. §13.2, Walkthrough 13.1** | figure or code | low
"Constants into tables: m[d] = s · t[d] / u"
- Student: In frames 4 and 5 the formula runs out of its box, and the end of the last one is cut off.
- Fix: Break the line.

### Checked and found right

- Chapter 4: 38 and 33 operations in Figure 4.3; 294,912 multiplications.
- Chapter 5: 157 workgroups; 219 idle threads; relu, transpose and product tables (except 3,278); 80 operations per number.
- Chapter 6: the GFLOP/s column; bounds of the loops; 7 pieces of code.
- Chapter 7: 200 repetitions; 409,600 operations; 13 µs.
- Chapter 8: intensities 0.9 and 1.3; 33,024, 49,408 and 2,304.
- Chapter 9: operations of all six convolutions; 772 and 286 as sums of the table; the formulas of the 1-D method.
- Chapter 10: 167 candidates; 9 % and 1 %; 12 tiles timed.
- Chapter 11: 73, 70 and 68; 50 and 46, then 67 and 67; 3 and 4 reformats.
- Chapter 12: all exercises. Chapter 13: −360 and 85.6; 77 KB; 2.3 million; 133,000.

### Between the chapters

| step | size | does the opening make me want it? |
|---|---|---|
| 3 → 4 | large: a new network and seven terms before the topic | yes for the rules; the detour in 4.1 delays them |
| 4 → 5 | very large: other machine, language and measuring method | no (5a) |
| 5 → 6 | medium: back to the processor, and nobody says so | yes, the best opening: "writes the program that writes them", 17.2 to 0.48 ms |
| 6 → 7 | small | yes: "one case in which merging two innocent operations makes a network impossible to run" |
| 7 → 8 | medium; large inside the chapter | yes, two good questions |
| 8 → 9 | small at the start, large at 9.4 | yes, six results in five ways |
| 9 → 10 | small | half: the table before it has too simple a rule (9d) |
| 10 → 11 | small | yes, but the promise is not kept (11a) |
| 11 → 12 | new subject, small step | yes: "it hardly needs seven decimal places" |
| 12 → 13 | medium | yes: slower than before, now make it pay |

Explained twice: running rules until nothing changes (§4.3, then named in §4.7), the cost of a launch (§5.8, §7.6), one kernel's time against its time in the engine (§10.6, §11.7, with different directions). "Cache" has three meanings: memory, `KernelCache`, `TimingCache`.

---

## 1. Ten sentences from memory, and how they held up

1. A network arrives as an ONNX file that says what is computed and not how, and `minirt` reads its nodes and weights.
2. They become an IR in which every value is defined once and every operation has a meaning and a type, so shapes can be checked, a slow interpreter says what the right answer is, and random networks compare every later stage with it.
3. Rewrite rules clean the graph (constants computed, transposes cancelled, normalization moved into the filters) until nothing changes; this makes it regular, hardly faster.
4. Every operation is written as one line of index notation, loops are generated from it, and a schedule decides how fast they are but not what they compute: 17 ms to 0.5 ms.
5. Fusion puts the small operations into the kernel of the convolution or product before them, 32 kernels to 11, which saves walks over memory and, on a GPU, launches.
6. A fast product uses each loaded number many times: tiles in registers, tiles in the cache, packed weights.
7. A convolution can be computed directly, as a matrix product, with Winograd's method or with channels last, with different amounts of arithmetic, memory and preparation.
8. A tuner builds all candidates for each kernel, times them on this machine, keeps the fastest and remembers the times: 0.49 to 0.23 ms.
9. Because kernels like different layouts and converting costs time, the last choice is made for the whole graph with dynamic programming: 0.18 ms.
10. If the network contains quantize and dequantize, the scales leave the sums, the sums run in whole numbers with a special instruction, and memory shrinks to about a third, but the fastest engine here is still the one with 32 bits.

**How they held up.** 1 to 4, 7 and 8 are right. 5 is right about memory; I had not kept in mind that the measured time went up slightly (481 to 498 µs). 6 describes a chapter that changed nothing measurable in our engine. 8 and 9 are one stage and not two: §11.1 runs the tuner again for both layouts. In 9 the reason I gave is the book's claim, but for this network choosing alone gives the same predicted time. In 10 I could not say *why* 8 bits lose, and the book's sentence about it is contradicted by its own table.

**What I could not place in any sentence:** Chapter 5. What the engine file contains now. Whether a quantized network also goes through Chapters 9 to 11. In which order quantize, fusion and tuning happen (I found it in the code of `integerKernels`, not in the text).

## 2. What carried each chapter, and sections with more than three new terms

| chapter | ideas that carried it | sections with more than three new terms |
|---|---|---|
| 4 | a rule is a pattern and a replacement; legal and profitable are two questions; constant folding turns rules into algebra | 4.1 (convolution, filter, padding, channel, stride, batch normalization, residual connection); 4.8 (phase ordering, equality saturation, e-graph, three systems) |
| 5 | threads in groups touch lines; a missing barrier is a race; a launch costs more than our whole network | 5.2 (thread, workgroup, group, launch, bindings); 5.6 (workgroup memory, barrier, race, local index) |
| 6 | one line of index notation; the schedule changes speed and not result; loops are cut at borders | 6.4 (schedule, tile, unroll, vector loop, register, the words of the language); 6.7 (Mid, loop as a function, label, carried values) |
| 7 | merging is substitution; the epilogue; count how often a value is computed again | none |
| 8 | arithmetic per byte; the register tile; packing | 8.2 (arithmetic intensity, compute-bound, memory-bound, roofline); 8.3 (register tile, cycles, two units, spilling); 8.4 (set, conflict, cache tile, packing) |
| 9 | a convolution is a matrix product; fewer multiplications; the layout decides what can be a vector | 9.4 (Winograd, tile of pixels, B, G and A, literal); 9.5 (memory layout, NCHW, NHWC, channels last) |
| 10 | a list of ways; the smallest time after a warm-up; the key of the timing cache | none |
| 11 | a fast kernel can be a bad neighbour; the state is what the rest can still notice | none |
| 12 | q · s; where the range should end; precision is said in the graph | 12.1 (exponent, fraction, fp16, bf16); 12.2 (scale, quantization, clipping, zero point) |
| 13 | constants leave the sum; the kernel follows from fusion; pairs for one instruction | none, but 13.4 is close |

## 3. What worked and must be kept

- **Failures as teachers.** The wrong rule with the padding (4.4), `1 / c` that matches itself (4.7), the sum without barriers that is right in the other order (5.6), the workspace that is zero only the first time (9.7). I remember these best.
- **Small examples by hand.** Mean 3 and variance 4 (4.6), `t` put into `u` (7.2), 1, 2, 3, 4 with 2, 1, 1 (9.4), 20 / 30 / 20 against 22 / 25 / 21 (11.2), scale 0.02 (12.2), −360 to 85.6 (13.1).
- **Legal and profitable** as two separate questions, and "count how often it would be computed" (7.5).
- **The derivation in 13.2** with its walkthrough: four small steps instead of a pattern. The best use in the book of something built earlier.
- **Figures** 5.3, 6.1, 6.2, 7.2, 8.3, 9.1, 11.1, 12.1 and 13.1. Each shows one thing.
- **The cycle in 7.4.** Problem, picture, name, test, in one page.
- **Chapters 10 and 12 as chapters.** Each section needs the one before it, and I always knew why the next one came.
- **Honesty.** "Remember this table when somebody praises a compiler", the PyTorch column in 8.4, "two builds, two engines". Keep it, and extend it to 7.7, 11.6 and 13.5.
- **The transpose** that is left over in 4.3, becomes a way to read in 7.2 and a layout in 11.6.

## 4. The fifteen most harmful problems for a newcomer

1. **G1**: the program, its engine file and the map disappear after Chapter 3.
2. **11a**: the chapter's claim is not true for the chapter's network, and the text does not say it.
3. **6a, 9a, 10a** together: the parts are longer than the whole (860 of 480, 772 of 486, 315 of 230 µs), and the only explanation given points the wrong way.
4. **13a**: the reason why 8 bits lose is contradicted by the next table.
5. **13b**: Part III ends without its final engine.
6. **9b**: from four pixels to a five-part recipe in one sentence.
7. **8a**: the roofline does not explain the example it is introduced for.
8. **5a**: a chapter for a machine I do not have, just when I wanted my kernels to become fast.
9. **6b**: "register" is never defined and carries Chapters 6 to 8.
10. **4a**: seven new terms before the topic of the chapter.
11. **7a**: the cost model predicts a gain that the measurement does not show, without a comment.
12. **11b**: a lower bound that three measured engines beat.
13. **8b**: registers, delays and cache sets in a page and a half, without a picture of a cache.
14. **6f** with **6c** and **6d**: the central section of the generator shows neither the tree, nor a tiled loop, nor the best kernel.
15. **7c**: `c` and `d` are an index and a tensor in the same formula, and the end of the sum is not marked.

## 5. One change to the structure of each chapter

- **4.** Take batch normalization and the residual connection out of §4.1, put the table of the layers in, and let constant folding be the first rule.
- **5.** Move §5.3 to §5.8, so that the chapter has two halves: how one kernel behaves (5.2, 5.4 to 5.7) and what it costs to start one.
- **6.** Split §6.4 after "Tiles", and give unrolling and vectors a section that ends with the printed best kernel.
- **7.** Put the measured times of §7.7 into the table of §7.6, so that the model is tested where it is introduced.
- **8.** Begin with a section "Inside a core" (registers, delay, a small cache), and move those explanations out of 8.3 and 8.4.
- **9.** Insert a two-dimensional example with one channel between the four products and the matrices. End with the time of a request.
- **10.** Move the result (§10.6) to directly after §10.1, and let 10.2 to 10.5 explain why it can be trusted. Make §10.8 a box.
- **11.** Put the four-row table of §11.6 next to the invented example in §11.2, and show at which cost of a reformat the greedy choice starts to lose.
- **12.** Show quantize and dequantize in the graph before the results of §12.5.
- **13.** End §13.5 with the tuned 8-bit engine, and close the part with one table of all engines.

## 6. The two places where the difficulty jumps most

1. **§9.4, from "For a picture the trick is applied twice" to the end of the recipe.** Before it I have one row of pixels, one filter of three numbers and one channel. After it I need two dimensions, two sizes, three matrices, all channels, all tiles, and an order of loops for each of five parts. Missing before it: a worked tile of 4 × 4 pixels with one channel; one sentence and one small table for "the same place in all tiles, over all channels, is a matrix product"; and a definition of "recipe", which so far stands only in an API box (8f).

2. **§8.3 and §8.4.** Before them I know that a cache is a small fast memory and that vectors hold four numbers. After them I am expected to count registers, balance the delay of additions against two units, and find address conflicts modulo 4,096. Missing before them: what a register and a clock cycle are; a picture of additions that wait for each other; and a picture of a cache with a few sets, with two or three addresses placed by hand. The sketches 8.2 and 8.3 have exactly these pictures. They belong in the text, before the reasoning.

Close behind: §4.1 (seven terms), and the loop listing in §6.7, which I could skip without harm.
