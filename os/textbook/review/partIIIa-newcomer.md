# Newcomer review: Part III, first half (Chapters 11 to 13)

Reviewer: a JavaScript web programmer with no OS or compiler training. I skimmed Chapters 0 to 10 as the brief asked (opening paragraph, headings, every sentence with a bold term, Key points) and treated that as all I remember. I read 11, 12 and 13 in order, looked at every figure PNG and walkthrough frame where the text puts it, and every sketch frame where a Try it sends me. I could not run the sketches, so everything below about them comes from the rendered frames.

Severity: **high** means I could not go on without guessing wrong; **medium** means I got stuck or had to go back and rebuild something myself; **low** means it slowed me down. All high and medium findings are listed. Low findings are capped at ten for the whole part, so I kept the ten that would help most. Smaller undefined terms are in the term inventory instead.

---

## Chapter 11

### F11.1 "Tap", "subscriber" and "OS-4's message bus" are never defined
- **Location:** lead, "It builds an event filter for OS-4's message bus"; §11.3, "`$name` is a parameter whose value the subscriber supplies when it installs the filter"; §11.8, "runs each installed tap's filter".
- **Category:** undefined-term. **Severity:** medium.
- **Student:** All I remember of Chapter 8 is endpoints, servers, synchronous and asynchronous IPC, and a ring buffer. It had no bus, no subscribing and no taps. My guess from the `Tapped` code is that a tap is a pair (filter, endpoint) that some process registers, and that the "subscriber" is the watcher that owns the endpoint. I could not confirm either guess until the API list in §11.10 (`kernel.tap({ filter, ep })`). The word "tap" then becomes Sieve's hook in Chapter 12 (Figure 12.1, "the tap on OS-4's message path"), and `emit` "copies n bytes to the subscriber". So the undefined word carries over into the next chapter.
- **Fix:** In §11.1, after the definition of extension, add two sentences: "We call the set of OS-4's endpoints, through which every message passes in `lift`, the message bus. A *tap* is a filter together with an endpoint: the kernel runs the filter on every message on the bus and copies the ones it accepts to that endpoint. The process that installs a tap is its *subscriber*."

### F11.2 Proof-carrying code arrives as pure vocabulary
- **Location:** §11.7, "a logical formula (a *verification condition*) true only if the code is safe" … "written in the Edinburgh Logical Framework, where checking a proof is type checking".
- **Category:** difficulty-jump / assumes-background. **Severity:** medium.
- **Student:** Up to this point every idea in the chapter came with a concrete program and a step count. This paragraph brings in safety policy, verification condition, axioms, calling convention, a logical framework and "checking a proof is type checking", and gives no example of any of them. I took away that "the producer sends a proof and the kernel checks it once", and nothing about what the proof says. I could not picture a verification condition for even the four-instruction "every IP packet" filter of §11.3.
- **Fix:** Add a three-line worked example on one load of a filter. For example: "a load of 2 bytes at offset 12 requires `12 + 2 ≤ len`; the policy turns each load into such an inequality; the VC for the filter is the conjunction of these inequalities under the tests that guard them; the proof shows each one follows from the earlier `len` test." Then say in one sentence what "proof checking is type checking" buys: the checker is small and does not have to trust the producer.

### F11.3 Nobody asks who may install a tap, one chapter after Chapter 10
- **Location:** §11.8, "with a watcher process serving a `tap` endpoint"; the table row "in the watcher | 32".
- **Category:** confusing or contradictory. **Severity:** medium.
- **Student:** Chapter 10 has just taught me ambient authority, POLA and keys. In §11.8 a watcher receives copies of all 32 messages of every process, file contents included, or installs a filter that reads every message. The chapter never says what authority installing a tap requires. I assumed any process could watch everything, which looks like exactly the mistake Chapter 10 warned about. Chapter 12 makes the question urgent ("the kernel's ring is unprotected") and still does not answer it.
- **Fix:** One paragraph in §11.8: what `kernel.tap` should require (for example a key to the bus with a `watch` right, attenuated to certain endpoints), and why the book leaves it out. Or say plainly that taps are a privileged operation in this toy kernel.

### F11.4 (low) "The argument of 1993 reverses"
- **Location:** §11.3, "On a WebAssembly host the argument of 1993 reverses: the machine underneath is itself a stack machine".
- **Category:** confusing. **Severity:** low.
- **Student:** The previous paragraph said register machines beat stack machines by 1.5 to 20 times. I read "reverses" as "stack machines are now faster". Then the interpreter spends one step in twelve on useful work. What actually reverses is that postfix bytecode compiles one to one onto WebAssembly's operand stack (§11.4), and the engine then maps that onto registers. I only understood this two pages later.
- **Fix:** "The interpreter is still slow, but compiling becomes trivial: postfix bytecode maps instruction for instruction onto WebAssembly's operand stack, and the engine, not the filter, turns that stack into registers (§11.4)."

### F11.5 (low) Fetch is "eleven steps", but the listing has ten
- **Location:** §11.3, "Fetching an instruction costs eleven steps."
- **Category:** number-noise. **Severity:** low.
- **Student:** I counted the fetch listing: `local.get $pc` through `local.set $pc` is ten instructions. Figure 11.1 agrees with eleven for 14 instructions and ten for `RET` (fetch total 14 × 11 + 10 = 164). So the eleventh step must be the `br $next` that ends each instruction, which `RET` never executes. The text does not say this.
- **Fix:** "eleven steps: these ten and the `br $next` that brings control back (`RET` has no `br`, so its fetch is ten)."

### F11.6 (low) "Each clause is four bytecode instructions … and AND" does not describe the first clause
- **Location:** §11.4, "each clause is four bytecode instructions, `FIELD`, `PUSH`, `EQ` and `AND`, costing 32, 35, 45 and 49 steps".
- **Category:** number-noise. **Severity:** low.
- **Student:** For k = 1 there is no `AND`. I checked 156 = 5 (setup) + 32 + 35 + 45 + 39 (`RET`), and each further clause adds 32 + 35 + 45 + 49 = 161. So 161k − 5 is correct, but the "− 5" (RET 39 + setup 5 − AND 49) is never explained, and the sentence as written made me expect 161k.
- **Fix:** Add: "The first clause has no `AND`; `RET` and the 5 setup steps cost 5 less than an `AND`, hence the −5."

### F11.7 (low) The value of `ANY` is never given
- **Location:** §11.3, "with `ANY` for a field it does not care about"; Walkthrough 11.1, frame 1, "($from == -1 || …)".
- **Category:** figure-or-code. **Severity:** low.
- **Student:** The text always writes `ANY`, and the walkthrough suddenly shows −1. Comparisons were declared unsigned, so −1 is 0xFFFFFFFF. I had to work out for myself that this was chosen because it is no real endpoint id.
- **Fix:** In §11.3: "`ANY` is −1 (0xFFFFFFFF as an unsigned number), a value no field holds."

### F11.8 (low) `local.tee` and `offset=` are used without a reminder
- **Location:** §11.3 listing, "i32.load offset=4"; Figure 11.2 and §11.4 listing, "local.tee $i" … "i32.load8_u offset=16".
- **Category:** assumes-background. **Severity:** low.
- **Student:** All I remember of Chapter 1's stack-machine definition is `local.get` and `local.set`. I guessed that `local.tee` is "set and keep it on the stack" and that `offset=16` adds 16 to the address. The BYTE bounds check, which Chapter 12 analyses closely, depends on both guesses. Chapter 12 (§12.5) and Chapter 13 (§13.7) use `local.tee` again without a gloss.
- **Fix:** One parenthesis at the first use in Chapter 11: "(`local.tee` stores the top of the stack in a local and leaves it on the stack; `offset=16` is added to the address before the load)."

### Counts and claims I checked in Chapter 11
- Console-write bytecode: 15 instructions. Agrees.
- Figure 11.1: the bars add up to 648, plus 5 setup = 653. Work is 52 (FIELD 3×3, PUSH 4×2, EQ 3×4, AND 2×4, SUB 4, BYTE 9, RET 2). Fetch 164, and 52 + 164 + 250 + 182 + 5 = 653. Compiled column sums to 25. All agree. One figure problem: the fetch and dispatch shades are nearly the same grey in the PNG.
- Figure 11.2: the output has 27 instructions (2+1+1+2+1+1+1+2+1+1+10+1+1+1+1). Agrees.
- Template: 23 nodes (3 × 7 + 2), 24 bytecode instructions (3 × 7 + 2 AND + RET), 17 nodes after fold (23 − 3 × 2), 7 after the rules, residual 8 bytecode, 317 = 161·2 − 5, compiled 10. All agree. Walkthrough 11.1 has no frame for `dce`, although the text lists three passes and the API says "then dce".
- Fourth filter, "`get` requests whose name starts `no`": its source is never shown. I reconstructed it as `to == files && op == get && byte[0] == 'n' && byte[1] == 'o'`, which gives 18 bytecode, 5 + 112 + 161 + 223 + 223 + 39 = 763 interpreted and 34 compiled. Agrees, but the reader should not have to reconstruct it.
- Try it at step 80: 5 + 32 + 35 = 72 ≤ 80 < 117, so step 80 is inside `EQ`. The sketch frame shows the fetch of `EQ` (`$pc` = 272 = 256 + 2 × 8). Agrees.
- "32 messages": 2 good `cat`s × 4 + the missing `cat` × 2 + 11 writes × 2 = 32. Agrees under my reading of "writes ten lines and `hello`".
- Figure 11.4: `get "nothing"` is 4 + 7 = 11 B, its view 16 + 7 = 23 B, the error 8 B and its view 20 B. 892 = 1,908 − 1,016, and 32 × 16 = 512 header bytes leave 380 payload bytes, consistent with 1,016 = 2 × (380 + 32 × 4). 872 of 892, 19 of 20, and steps falling by 310 all agree.
- Crossings: "32 such calls replace the watcher's 31 extra receives". The watcher was sent 32 messages, so "31" surprised me. The arithmetic (332 − 300 = 32 = 31 + 1, 333 − 300 = 33 = 32 + 1) only works if both runs share one extra crossing, and the text never names it. Name it.

---

## Chapter 12

### F12.1 The subtraction example gives a witness that does not force ⊤
- **Location:** §12.3, "no interval smaller than ⊤ contains both $0$ and $2^{32} - 4$".
- **Category:** confusing or contradictory. **Severity:** medium.
- **Student:** This is the sentence that teaches why `wrap` is dangerous, so I checked it. [0, 2^32 − 4] is smaller than ⊤ and contains both 0 and 2^32 − 4. The statement as written is false. ⊤ is forced by the result −1, which wraps to 2^32 − 1 (len = 3). So the conclusion is right but the reason given is wrong, and I spent time doubting my own reading of the ⊑ order.
- **Fix:** "the results include both 0 (len = 4) and 2^32 − 1 (len = 3, since 3 − 4 wraps), and the only interval containing both is ⊤."

### F12.2 The lattice paragraph is a jump in notation and puts the order backwards
- **Location:** §12.3, "A **lattice** is a set ordered by a relation ⊑ in which any two elements have a least upper bound."; Figure 12.2, "chains of length 2³²: loops need widening".
- **Category:** difficulty-jump. **Severity:** medium.
- **Student:** In one page I get ⊑, ⊥, ⊤, ⊔ and "least upper bound". The lattice is defined using "least upper bound" one paragraph before the join explains what that is. Figure 12.2 then mentions "chains" (never defined) and widening (defined in §12.4). What saved me was the figure itself and "Being lower in the lattice means knowing more". My first reading of "least upper bound" was "the biggest value", which is the opposite of what is meant.
- **Fix:** Reorder. First say what the join does, in words and on Figure 12.2: "the smallest interval that covers both". Then define ⊑ as "is contained in". Then name the structure a lattice. Drop "chains of length 2³²" from the figure, or move it to §12.4 with a one-line definition of a chain.

### F12.3 The loop behind "7n + 4" is never shown
- **Location:** §12.4, "A loop that counts to $n$ costs exactly $7n + 4$ instructions to analyse"; "25 instructions for any $n$ of 10 or more"; table row "`long` | counts to 100,000".
- **Category:** figure-or-code. **Severity:** medium.
- **Student:** The budget numbers (n = 14,286), Figure 12.3 and the `long` row all rest on a program I never see. I could check that the figure's table follows 7n + 4 (14,285 → 99,999). I could not check why it is 7 per iteration, or why widening costs 25 "for every n ≥ 10" but 11 at n = 1. Why should the cost of widening depend on n at all below 10?
- **Fix:** Show the five-line counting loop next to `sum`, mark the 7 instructions of one iteration and the 4 outside the loop, and add one sentence explaining the n ≥ 10 threshold.

### F12.4 The loader sketch runs 34 messages, the chapter's table 32
- **Location:** §12.8, "Run on the 32 messages of Chapter 11's OS-4 workload"; sketch frame `loader-t0-linksoff-loopsunroll-bugnone`, "34 messages, 272 steps, 34 accepted".
- **Category:** figure-or-code. **Severity:** medium.
- **Student:** The table says `count` 256 steps, `echo` 416 steps and 256 bytes, `sum` 5,672. The Try it frame says 34 messages, 272 steps (8 × 34), 442 steps (13 × 34), 272 bytes emitted and 5,778 steps. The extra 106 steps of `sum` are 2 × 11 + 14 × 6, which looks like two more messages with 6 payload bytes between them, presumably the attacker's 2-byte write and its 4-byte reply. The `count` map in the sketch also has a bar for an eighth process. Nothing in the text says the loader includes the attacker, so I thought one of the two was wrong.
- **Fix:** Add to the Try it: "The loader's run includes `attacker` (34 messages), so its counts are larger than the table's." Or run the sketch without the attacker by default.

### F12.5 (low) The links rule is stated in a confusing phrase, and its "four lines" are not shown
- **Location:** §12.5, "it narrows every linked local by the same amount, minus $d$" and "The fix itself is four lines".
- **Category:** confusing. **Severity:** low.
- **Student:** "By the same amount, minus d" made me think of shifting both bounds by some amount. Figure 12.4 shows the real rule: a bound of 112 on `$off + 4` becomes a bound of 112 − 4 = 108 on `$off`. Saying "four lines" and not showing them, in a chapter that shows the other transfer functions, felt like a gap.
- **Fix:** "If the value is local x plus d and the branch learns value ≤ c, it learns x ≤ c − d." Then show the four lines next to the three transfer functions.

### F12.6 (low) What `run`'s i32 result means is explained only in §12.8
- **Location:** §12.2, "one exported function, `run(len) → i32`"; §12.3, "the function returns $[1, 1]$".
- **Category:** order. **Severity:** low.
- **Student:** I did not know whether 1 meant success, accept or a count. Only in §12.8 ("the tap interface … `{ verdict, steps }`", and "`word` … accepts none") did I learn that it is the filter verdict, so `count` and `sum` also accept every message.
- **Fix:** In §12.2: "Its result is the verdict, as in Chapter 11: nonzero accepts the message for the subscriber."

### F12.7 (low) The `sum` listing in the text is not the program that was counted
- **Location:** §12.4, "Here is `sum`, which adds up the payload's bytes:". The listing ends at `end end`.
- **Category:** figure-or-code. **Severity:** low.
- **Student:** Counting from the text listing, I could not get 1,580. Walkthrough 12.1 shows five more instructions (18 to 22: `i32.const 0`, `local.get $s`, `call $map_add`, `i32.const 1`, `end`). With them, 1 + 1 + 112 × 14 + 4 + 1 + 5 = 1,580 agrees. The same thing happens with `count`: "Eight instructions analysed" for a 7-line listing, which agrees only if the final `end` counts. Chapter 1 said so explicitly ("the 16 listed lines and the final end"); this chapter does not. A related detail: the `sum` sketch frame says "step 0 of 1693" next to "1,580 instructions analysed" without explaining the difference of 113.
- **Fix:** Print the whole function, or end the listing with "… then `map_add(0, $s)` and return 1 (5 more instructions)". Add "(including the final `end`)" to the instruction counts.

### Counts and claims I checked in Chapter 12
- Instruction format 8 + 4 + 4 + 16 + 32 = 64. 56 known zero bits. 2^20 ≈ a million paths. All agree.
- Memory map: 896 / 7 = 128 bytes per view, a 512-byte scratch area, len ≤ 112 = 128 − 16. Agrees.
- Subtraction witness: does not agree (F12.1).
- `count`: 8 instructions (with `end`). `sum`: 1,580 unrolled (with the omitted tail, F12.7) and 50 widened (1 + 1 + 3 × 14 + 6). Agree.
- 7n + 4: the figure's values agree with the formula. The program is not shown (F12.3).
- `word`: 16 + 108 + 3 = 127, rejected at pc 10 after 11 instructions, accepted after 17, `$off` ∈ [109, 255] on the else path. Agrees with Figure 12.4.
- `wrap`: 16 + 255 + 3 = 274, 12 instructions to the load, 16 + 128 = 144. "motd" as little-endian is 0x64746F6D = 1,685,352,301. 2 − 4 wrapped = 4,294,967,294, at instruction 7 (`i32.le_u`). All agree.
- `flood`: 8 × 112 = 896 > 512. Agrees.
- §12.8 table: `count` 8 × 32 = 256 and 13+3+2+2+1+10+1 = 32 messages. `echo` 13 × 32 = 416 and 8 × 32 = 256 bytes. `sum` 5,672 = 14 × 380 + 11 × 32, which implies 380 payload bytes, the same total I derived from Chapter 11's Figure 11.4. All agree, except the sketch (F12.4).
- "It needs three things, and each has a name": four bold terms follow (abstract domain, lattice, join, transfer function).
- apps/scx: "the join of the conditional's arms starts at 0" explains only the lower bound. If guards refine nothing, the `weight` arm is [0, 2^32 − 1] and the upper bound fails too. If the ternary does refine, the README sentence "guards do not refine" needs a qualifier.

---

## Chapter 13

### F13.1 "OS-1's arrangement" attributes OS-4's messaging to OS-1
- **Location:** lead, "Every process in OS-1 is its own instance with its own linear memory, and every word it sends to another process passes through the kernel"; §13.7, "the same compiler can emit OS-1's arrangement (Chapter 3): one module and one instance per process, the queues in the host, and `send`, `recv` and `pending` as imports".
- **Category:** confusing or contradictory. **Severity:** high.
- **Student:** All I remember of OS-1 is a loader that runs "several programs, one after another" behind a POSIX and a handle personality. It has no messages, queues, `send` or `recv`. Messages through the kernel are OS-4 (Chapter 8), whose Key points say a message costs copies in proportion to its length, whereas this chapter says "a copy". I went back to my Chapter 3 notes looking for IPC that is not there. The name is used 19 times in this chapter: in the lead, the §13.7 table, Figures 13.2 to 13.5, the TCB comparison, the Key points and the API (`OS-1's arrangement of the same processes`). OS-4 is never mentioned. Every comparison in the chapter rests on a baseline whose name points to the wrong chapter.
- **Fix:** Call it "an instance per process" and say once: "OS-1's isolation (Chapter 3) with OS-4's messages through the host (Chapter 8)". Replace "two crossings and a copy" in the lead with what the §13.7 table actually measures: one crossing per send and one per receive.

### F13.2 An exercise relies on a §12.3 rule that does not exist
- **Location:** §13.8, Exercise, "The answer turns on §12.3's rule that a signed comparison narrows only when both sides are known non-negative."
- **Category:** order / contradictory. **Severity:** medium.
- **Student:** I went back to §12.3. Sieve's domain is unsigned intervals only, and the chapter never says how a signed comparison such as `i32.lt_s` is treated. The words "non-negative" do not appear in Chapter 12. I could not start the exercise.
- **Fix:** Add the rule to §12.3, one sentence next to the transfer functions: "`i32.lt_s` narrows only when both intervals lie below 2^31, where signed and unsigned order agree." Or rewrite the hint.

### F13.3 The bounds check is said to cost five steps, but the listing shows six
- **Location:** §13.7, "These five lines and one constant are the whole wall between `sum` and every other process"; "400 for bounds checks, five for each of 80 array accesses".
- **Category:** figure-or-code / number-noise. **Severity:** medium.
- **Student:** The listing for `got[i]` has 14 instructions. An unchecked read would be `local.get $i; i32.const 2; i32.shl; i32.const 12288; i32.add; i32.load` (6). On a passing check, the listing executes `local.tee $ix`, `i32.const 20`, `i32.lt_u`, `i32.eqz`, `if` and later `local.get $ix` as well. That is 6 extra, since Chapter 4 taught me that a passing check skips `unreachable` and its `end`. The table's 1,844 − 1,444 = 400 says 5. I also could not tell which five lines "these five lines" are: the check has seven lines (`local.tee` to `end`).
- **Fix:** Print the unchecked version next to the checked one, mark the five instructions the 400 steps count, and say which instruction of the listing is not part of the cost.

### F13.4 How OS-7 runs its processes appears only in an exercise
- **Location:** §13.8, Exercise, "OS-7 runs each process to completion, one after another, so `recv` on an empty queue returns 0 instead of waiting."; §13.7 says only "the kernel's call of each process".
- **Category:** order. **Severity:** medium.
- **Student:** Reading the pipeline in §13.7, my first question was what `sum`'s `recv()` does if `gen` has not sent yet. I guessed that the kernel runs `gen` first and does not interleave them, but nothing said so, and "the kernel's two calls of a process" did not settle it. The answer, and the surprising "returns 0" semantics, come two sections later as a premise of an exercise.
- **Fix:** In §13.7, after the pipeline: "OS-7 calls each process once, in order, and runs it to completion; `gen` therefore sends all 20 values before `sum` starts, and `recv` on an empty queue returns 0 instead of waiting (an exercise in §13.8 removes this restriction)."

### F13.5 "OS-1's arrangement, either compiler" conflicts with the "with bounds checks" row
- **Location:** Figure 13.5, "OS-1's arrangement, either compiler … load at 8192: prints 0"; §13.7 table, "OS-1's arrangement, with bounds checks | 1,844".
- **Category:** confusing or contradictory. **Severity:** medium.
- **Student:** The table offers the instance-per-process build both with and without bounds checks. With checks and the correct compiler, `snoop`'s `a[-1024]` would trap, as it does in OS-7, and print nothing, not 0. "Either compiler" is true only for the build without checks, where the buggy check is never emitted, so both compilers produce the same code. It took me a while to see that this is the intended reading.
- **Fix:** Label the bottom row "instance per process, no bounds checks (its default): the bug has nothing to break, and the load reads snoop's own 8192".

### F13.6 (low) The output format in Figure 13.1 is never explained
- **Location:** Figure 13.1, "1.1 11", "1.2 12", "2.1 21".
- **Category:** figure-or-code. **Severity:** low.
- **Student:** I had to infer that this is "client.line-number payload", that client 1 is `a` and client 2 is `b`, and that "11", "12" and "21" are the lines' contents, sent again unchanged in round 2. The caption names `a` but the output shows 1. The Try it frame (`memory-t0-systemspill`) is empty at step 0 and does not help.
- **Fix:** One phrase in the caption: "each output line is client.number, then the line's text; client 1 is `a`, client 2 is `b`."

### F13.7 (low) Engine-enforced instance isolation is called "hardware isolation"
- **Location:** §13.1, "Hardware isolation needs none of them, because the processor checks every access against the page tables, and on a WebAssembly host the engine checks every access against the instance's memory (§1.4)". Also Chapter 11, §11.2 table, "hardware | every access, by the MMU | … | a server in its own address space (Chapter 8)".
- **Category:** confusing or contradictory. **Severity:** low.
- **Student:** Chapter 4's title and its SFI section taught me that a WebAssembly instance is isolated in software, with bounds checks or guard pages. Here the same mechanism is grouped with page tables as "hardware isolation", and in §11.2 OS-4's servers, which are instances, are the example of the MMU row. I no longer knew which side of the chapter's comparison OS-7's baseline sits on.
- **Fix:** Name three positions once, in §13.1: hardware (MMU), engine (one instance per program, §1.4 and Chapter 4) and language (one module, the compiler's checks). Then use "isolation by the engine" for the baseline here and in §11.2.

### Counts and claims I checked in Chapter 13
- Σ i² for i = 0 to 19 = 2,470. Agrees with the output.
- 12288 = 3 × 4096, consistent with Figure 13.2's layout (queues, `gen` at 8192, `sum` at 12288). −1024 as unsigned = 4,294,966,272. 12288 − 4 × 1024 = 8192. All agree.
- Crossings: 47 = 7 + 40, and 7 = 2 process calls + 5 `putc` for "2470\n". At n = 80, Σ i² = 167,480 gives 7 `putc` + 2 = 9, and 9 + 160 = 169. All agree.
- Steps: 1,520 = 2,964 − 1,444 = 400 + 20 × 29 + 20 × 26 + 20. 80 array accesses (20 + 20 + 20 + 20). 1,844 = 1,444 + 400. All agree, except the per-access cost (F13.3).
- "A crossing for about 38 steps" = 1,520 / 40, but 400 of those steps are bounds checks, which are the price of sharing memory, not of the messages. An in-module message costs (1,100 + 20) / 40 = 28.
- TCB: 307 + 47 = 354, and 354 + 71 + 138 + 203 = 766. Agrees with Figure 13.4. Theseus 461 / 665 = 69%. Agrees.

---

## Progression across Part III (first half), and what it assumes from Parts I and II

**What these chapters assume that no earlier chapter established (as far as a skimming reader remembers):**
- Ch 11: networking ("the 16-bit field at byte 12 of the packet, compare it with the IP type", "TCP port filter", "a busy Ethernet"); "page replacement", "buffer cache", "a cache managed for recency", "loadable kernel module", "virtual memory", "native code", "immediates", "object file … signed"; a message bus with subscribers and taps (F11.1); WAT details `local.tee`, `offset=` and `i32.load8_u` (F11.8); constant folding and dead-code elimination. Chapter 2 may mention them, but they are not among its defined terms, and the chapter uses "constant folding" in its lead and in §11.4's Synthesis list before glossing it in the specialiser's step 2.
- Ch 12: "user space", "the program's context", "the frame pointer", "IETF", "type-information identifier/BTF"; partial orders and least upper bounds (F12.2); Rust; SMT solvers; "local privilege escalation".
- Ch 13: "ring 0" and "supervisor mode" as synonyms for Chapter 1's kernel mode; Rust ownership, "borrowed" and "crate"; "microcontroller" and "memory protection unit"; "port I/O"; "containers"; and an OS-1 that sends messages, which never existed (F13.1).

**What they re-explain or contradict:**
- Ch 13 contradicts Ch 3 by giving OS-1 queues and `send`/`recv` (F13.1).
- Ch 11 §11.2 and Ch 13 §13.1 call engine-enforced instance isolation "hardware", while Ch 4 called it isolation in software (F13.7).
- Ch 13 introduces Singularity from scratch. Ch 8 had already introduced it, as "a microkernel whose drivers, file systems and network stack all run as processes", with Sing# and channel contracts. A newcomer meets two descriptions with no bridge. Add "the Singularity of §8.4".
- Ch 12 re-explains eBPF's registers (Ch 2) and BPF's lineage (Ch 11), briefly and with pointers. This is fine.
- Name collisions that cost me time: `bind` (Plan 9's operation in Ch 9, a specialisation pass in §11.4); `lift` (Ch 2's front end into Mid, Ch 8/11's copy-in in `Postbox.lift`); "guard" (SPIN's predicate in §11.5, a loop test in §12.4, KFlex's inserted bounds checks in §12.7); "domain" (Ch 4's isolation domain, §12.3's abstract domain, RedLeaf's domain in §13.5).

**Jumps in difficulty:**
- Ch 10 → Ch 11: a gentle start (motivation, a table, BPF's two rules). The jump is inside the chapter, at §11.7 (PCC, F11.2).
- Ch 11 → Ch 12: §12.1 and §12.2 are a gentle overview. §12.3 is the biggest jump in this half of Part III: order theory notation with no warm-up (F12.2). Chapter 11 never needed a single mathematical symbol beyond p_s(d) = p(s, d).
- Ch 12 → Ch 13: difficulty drops back to history and prose. §13.7 is easy to follow. The only backward pull is the exercise that relies on a §12.3 rule that is not there (F13.2).

**Ideas that belong in an earlier or later chapter:**
- *Trusted computing base* is defined in Ch 13 but used in substance in §11.2 (the "what must be trusted" column and "read it as 'trusts its compiler instead'") and in §12.6 ("The verifier is not the only part to trust"). Define it in §11.2, and let §13.4 measure it.
- Who may install a tap (F11.3) is Chapter 10's question applied to Chapter 11's build. It belongs in §11.8, before Chapter 12's unprotected ring.
- OS-7's run-to-completion scheduling (F13.4) belongs in §13.7, not in an exercise.
- The signed-comparison narrowing rule (F13.2) belongs in §12.3 if Chapter 13 is going to rely on it.
- OS numbering: OS-6 builds on OS-4 plus Chapter 11's `Tapped`, and OS-7's baseline is named after OS-1. Neither builds on OS-5 Keys from the chapter just before. One sentence on why Chapter 10's keys are set aside would stop me wondering whether I missed something.

---

## Term inventory

"never" means not defined in these chapters and not in what I remember of Chapters 0 to 10.

### Chapter 11
| term / notation | first used | defined |
|---|---|---|
| extensible kernel | lead | §11.1 (bold) |
| extension | §11.1 | §11.1 (bold) |
| Synthesis, BPF, SPIN | lead | §11.4, §11.3, §11.5 (described) |
| exokernel | lead | §11.6 (bold) |
| proof-carrying code (PCC) | lead | §11.7 (bold) |
| message bus (OS-4's) | lead | never |
| constant folding | lead, §11.4 Synthesis list | §11.4 specialiser step 2 (gloss) |
| page replacement, buffer cache, "managed for recency" | §11.1 | never |
| DPF | §11.1 table | §11.6 ("the exokernel's filter engine"); the name is never expanded |
| loadable kernel module | §11.2 table | never |
| proof checker, safety policy | §11.2 table | §11.7 |
| language-based kernel | §11.2 Careful | Ch 13 §13.1 |
| packet filter | §11.3 | §11.3 (bold) |
| accumulator, index register, scratch memory | §11.3 | never |
| IP packet, IP type, "byte 12" | §11.3 | never |
| directed acyclic graph | §11.3 | never |
| CSPF, expression tree | §11.3 | named in place |
| view (of a message) | §11.3 | §11.3 table |
| subscriber | §11.3 | never |
| `$name` parameter | §11.3 | §11.3 |
| `ANY` | §11.3 | never given a value (−1 in Walkthrough 11.1) |
| template | §11.3 | by example |
| expression graph | §11.3 | never (drawn as a tree in Walkthrough 11.1) |
| postfix, *bytecode* | §11.3 | §11.3 (gloss) |
| `offset=` on a load | §11.3 listing | never |
| jump table | §11.3 | never |
| fetch / dispatch / stack / work / setup | §11.3, Fig 11.1 | Fig 11.1 caption |
| system-call vector | §11.4 | never |
| factoring invariants, collapsing layers, executable data structures | §11.4 | §11.4 (gloss) |
| runtime code generation | §11.4 | §11.4 (bold) |
| `local.tee`, `i32.load8_u` | Fig 11.2 | never (as I remember) |
| partial evaluation / specialisation | §11.4 | §11.4 (bold) |
| *static*, *dynamic*, *residual*, p_s(d) = p(s, d) | §11.4 | §11.4 |
| first Futamura projection | §11.4 | by example |
| bind (pass) | §11.4 | §11.4 (clashes with Ch 9's bind) |
| `tk.std.fold`, `logic`, rewrite rule | §11.4 | gloss; "rewrite rule" never |
| `tk.std.dce` | §11.4 | by effect; "DCE" never expanded |
| Modula-3, type-safe | §11.5 | loose gloss |
| *events*, *handler*, *guard*, dispatcher | §11.5 | §11.5 |
| object file, "signed by … compiler" | §11.5 | never |
| library operating system | §11.6 | Ch 21 (forward) |
| virtual memory | §11.6 | never |
| *secure binding*, *application-specific safe handlers* | §11.6 | §11.6 |
| immediate | §11.6 | never |
| trie, longest common prefix | §11.6 | never |
| native code, axioms, calling convention | §11.7 | never |
| *verification condition* | §11.7 | abstract gloss only (F11.2) |
| Edinburgh Logical Framework, POPL | §11.7 | never |
| TCP port filter | §11.7 | never |
| typed assembly language (TAL), code type | §11.7 | §11.7 (bold) |
| tap | §11.8 | never |
| `Postbox.lift`, `Tapped`, `SNAP` | §11.8 | Ch 8 / §11.8 / never |
| symbolic execution, kprobes, RocksDB | §11.9 | never |

### Chapter 12
| term / notation | first used | defined |
|---|---|---|
| verifier | lead | §12.1 (bold) |
| "imprecise" | lead | §12.5 (precision) |
| IETF, RFC 9669 | §12.1 | never |
| immediate | §12.1 | never |
| type-information identifier / BTF id | §12.1, Fig 12.1 | never |
| maps | §12.1 (bullet 1) | §12.1 (bold, after first use) |
| JIT compiler | §12.1 | §12.1 (bold) |
| *hook*, XDP | §12.1 | by examples; XDP glossed later in §12.1 |
| tracepoint, LSM | §12.1, Fig 12.1 | never |
| helper function, kfuncs | §12.1 | §12.1 (bold) |
| user space | §12.1 | never |
| `SCALAR_VALUE`, *bounds*, *known bits* (value, mask) | §12.2 | §12.2 |
| the program's context | §12.2 | never |
| frame pointer | §12.2 | never |
| *prunes* | §12.2 | §12.2 |
| `run(len) → i32` | §12.2 | §12.2; the result's meaning only in §12.8 (F12.6) |
| view / kernel ring / scratch | §12.2 | §12.2 table |
| abstract interpretation | §12.3 | §12.3 (bold) |
| abstract domain | §12.3 | §12.3 (bold) |
| intervals [lo, hi], ⊥, ⊤ | §12.3 | §12.3 |
| lattice, ⊑ | §12.3 | §12.3 (bold) |
| least upper bound | §12.3 (lattice definition) | §12.3 next paragraph (join) |
| join, ⊔ | §12.3 | §12.3 (bold) |
| chains | Fig 12.2 | never |
| widening, ∇ | Fig 12.2 | §12.4 (bold) |
| transfer function | §12.3 | §12.3 (bold) |
| `iv`, `TOP`, `W`, `U` | §12.3 code | code comments |
| `K`, `both` | §12.3 code | never |
| interval analysis | §12.3 | §12.3 (bold) |
| narrowing at branches | §12.3 | prose, §12.3 |
| "links off · loops unroll" (sketch header) | §12.3 Try it | §12.5 / §12.4 |
| back edge | §12.4 | Ch 2 (figure caption) |
| *fixpoint* | §12.4 | §12.4 |
| guard (loop test) | §12.4 | never in this sense |
| `bpf_loop`, iterators | §12.4 | §12.4 |
| PREVAIL | §12.2 (citation) | §12.6 |
| soundness, precision | §12.5 | §12.5 (bold) |
| *links* | §12.5 | §12.5 |
| language-verifier gap | §12.5 Careful | §12.7 |
| state embedding | Key points | §12.6 describes it without the name |
| local privilege escalation | §12.6 | never |
| SMT solver | §12.6 | never |
| *zones*, relational domain | §12.6 | §12.6 (gloss) |
| safe Rust | §12.7 | never |
| *kernel-interface compliance*, cancellation points | §12.7 | §12.7 |
| annotated bytecode, binary rewriting | §12.7 | never |
| refine (apps/scx) | §12.7 | never (= narrow) |
| Lean 4, geometric mean | §12.9 | never |

### Chapter 13
| term / notation | first used | defined |
|---|---|---|
| language-based operating system | title, lead | §13.1 (bold) |
| trusted computing base (TCB) | lead | §13.4 (bold) |
| single address space operating system | §13.1 | §13.1 (bold) |
| ring 0 | §13.1 | never (as I remember) |
| Cranelift | §13.1 | Ch 2 (named) |
| supervisor mode | §13.2 | never |
| Limbo, Dis, Styx | §13.2 | §13.2 (gloss) |
| software-isolated process (SIP), *sealed* | §13.3 | §13.3 (bold) |
| MSIL, Bartok | §13.3 | §13.3 (gloss) |
| *exchange heap*, ownership transfer | §13.3 | §13.3 |
| Sing# | §13.3 | Ch 8 (named) |
| *capsules*, `unsafe` | §13.4 | §13.4 |
| microcontroller, memory protection unit | §13.4 | never |
| ownership, moved, borrowed | §13.5 | "borrowed" never |
| *domain* (RedLeaf) | §13.5 | via Ch 4 |
| DPDK, SPDK | §13.5 | gloss |
| *cells*, crate | §13.5 | "crate" never |
| intralingual design | §13.5 | §13.5 (bold) |
| `MappedPages` | §13.5 | by example |
| state spill | §13.5 | §13.5 (bold) |
| port I/O | §13.5 | never |
| *grants* | §13.5 | §13.5 |
| framekernel, OSTD | §13.6 | §13.6 (bold) |
| process language | §13.7 | §13.7 |
| `k_send`, `k_recv` | §13.7 | §13.7 |
| `k_pending` | §13.7 | never |
| region | §13.7 | §13.7 |
| "OS-1's arrangement" | lead, §13.7 | §13.7, in conflict with Ch 3 (F13.1) |
| addressing mode, effective address, pooling allocator, CVE | §13.8 | never |
| escape hatches | §13.8 Careful | gloss |
| Verus, Z3 | §13.8 Careful | §13.9 (Verus glossed; Z3 never) |
| containers | §13.9 | never |

---

## What worked (keep it)

- **One filter followed all the way through Chapter 11.** The console-write filter goes from interpreted to compiled to specialised, with step counts I could check to the last step (Figure 11.1 adds up to 653, and Figure 11.2 has the stated 27 instructions). This was the most convincing teaching in the part.
- **"The bytecode's stack and WebAssembly's operand stack are the same stack."** Together with Figure 11.2, this is what made compilation click for me.
- **The Futamura projection explained with the chapter's own interpreter**, ending in "Compiling is specialising an interpreter to a program."
- **The §11.2 table of four ways**, with the "what must be trusted" column, and the Careful "read it as 'trusts its compiler instead'".
- **Figure 11.4 and its table.** The byte counts on every arrow agree with the totals, and the text says honestly that it does not count the view copy.
- **§11.7's link from TAL to WebAssembly validation.** "What it leaves to run time … an address computed from data" is a sentence I could explain to someone else.
- **Chapter 12's two concrete walks.** `count` is analysed one instruction at a time, and `sum` is unrolled with exact intervals for passes 1, 2 and 113. Walkthrough 12.1's five frames make widening plain.
- **The `word`/`wrap` pair.** One program is safe but rejected, the other unsafe and rejected. Figure 12.4's two columns show precisely what links add.
- **The leak made concrete.** `motd` read back as 1,685,352,301, which I checked, and the broken subtraction is "one line that looks right on paper". This is the best argument for checking the checker that I have seen.
- **apps/scx's `sliceNs` in JavaScript.** It is the one verifier example a web programmer can read without translating.
- **Consistency across chapters.** Chapter 12's `sum` steps (5,672 = 14 × 380 + 11 × 32) imply the same 380 payload bytes as Chapter 11's 892-byte copy. The book's numbers hold together.
- **Chapter 13's three requirements** ("No forged references", "No reference escapes its object", "No names in common"), and then the actual WAT of one array read.
- **The 1,520-step breakdown** (400 + 1,100 + 20) and the TCB bar chart, both of which add up.
- **`snoop`/`vault`.** One token changed, −1024 → 8192 checkable by hand, and the contrast "prints 0" when each process has its own instance. Reusing `snoop` from Chapter 3 is a good touch, and the real CVE grounds it.

---

## Top issues, ranked by harm to a newcomer

1. **F13.1 (high).** "OS-1's arrangement" gives OS-4's messages to OS-1. It is the baseline of every comparison in Chapter 13 and sends the reader back to a chapter that has no IPC.
2. **F11.1 (medium).** "Tap", "subscriber" and "message bus" are never defined, yet they are the core of Chapter 11's build and Sieve's hook in Chapter 12.
3. **F12.2 (medium).** The lattice notation arrives with no warm-up, and "least upper bound" is used before the join explains it. It is the steepest step in the part.
4. **F12.1 (medium).** The sentence that explains why subtraction must return ⊤ gives a false witness.
5. **F11.2 (medium).** Proof-carrying code is all vocabulary and no example.
6. **F13.4 (medium).** OS-7's run-to-completion scheduling and "recv returns 0" are hidden in an exercise.
7. **F11.3 (medium).** Nobody asks who may install a tap, right after Chapter 10's POLA.
8. **F12.3 (medium).** The loop behind 7n + 4, the 14,286 budget, `long` and "25 for n ≥ 10" is never shown.
9. **F13.3 (medium).** The bounds check is "five", but the listing executes six extra instructions.
10. **F12.4 (medium).** The loader sketch runs 34 messages against the text's 32, and every count differs.
11. **F13.2 (medium).** An exercise relies on a §12.3 rule that does not exist.
12. **F13.5 (medium).** "Either compiler" conflicts with the "with bounds checks" build.

---

## Finding counts

| chapter | high | medium | low |
|---|---:|---:|---:|
| 11 | 0 | 3 | 5 |
| 12 | 0 | 4 | 3 |
| 13 | 1 | 4 | 2 |
| **total** | **1** | **11** | **10** |
