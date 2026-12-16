# Part V newcomer review: Chapters 21, 22, 23

Reader: a JavaScript web programmer with no OS or compiler courses. I had heard of WebAssembly but never used it. For Chapters 0–6, 8–12, 14–17, 19 and 20 I used only the skim the brief allows: the opening paragraph, the headings, every sentence with a bold term, and the Key points. Chapters 7, 13 and 18 do not exist for me. I then read 21, 22 and 23 straight through and looked at every figure PNG and sketch frame where the text sends me to it.

**Findings: 1 high, 14 medium, 10 low** (the ten lows are the ten most useful across the whole part).

---

## Chapter 21

### 21-1 · §21 opening, §21.1 · undefined-term · **medium**
> "An edge or serverless platform runs thousands of short-lived programs" … "On a public edge platform any company or individual can become a tenant"

**Student:** "Edge" is in the title and the first sentence, and nothing defines it. §21.1 defines *serverless* and *tenant* and moves on. From deploying "edge functions" I guessed it means machines near the user, as in a CDN, but the chapter never confirms that or says what "edge" adds to "serverless". The constraint that drives the whole cold-start discussion ("in less time than the request itself is allowed to take") only makes sense if edge means tight latency budgets and few machines per site. The text never says so, so I could not tell why 39,000 steps of `init` is a disaster and not just a cost.
**Fix:** one sentence in §21.1: "An *edge* platform is a serverless platform whose machines sit in many places close to users, so a request's whole budget is a few milliseconds and each place has only a few machines. That is why the cost of starting dominates." Otherwise, drop "edge" from the title.

### 21-2 · §21.1 · undefined-term · **medium**
> "Container platforms start a process in a container for each function, and that costs seconds."

**Student:** The chapter's first number (Faasm's 2.8 s Docker baseline) and its last comparison table both assume I know what a container is and why one is slow. The only gloss comes 300 lines later, in a table cell in §21.7: "a process in namespaces | the host kernel | a process and its file system: seconds". I know Docker as a tool, not as an OS mechanism, and at first I guessed "a container is a small VM". That table cell then contradicts me ("a process"). "Namespaces" there is not Chapter 9's *name space*, which maps paths to files; Linux namespaces also cover process ids, the network and more. A newcomer who remembers Chapter 9 gets only half the meaning.
**Fix:** define at first use. "A *container* is an ordinary process that the host kernel shows its own file tree, process list and network (Linux *namespaces*, a broader form of Chapter 9's per-process name spaces), with limits on what it may use. Starting one means preparing a file system and starting a process, which takes seconds."

### 21-3 · §21.2 table, Figure 21.1 · confusing or contradictory · **medium**
> "| cold | instantiate the module (copy its 16-byte data segment), call `init` | 39,654 | 17 | 16 |" … "The right column is the bytes copied into the new instance's linear memory."

**Student:** Chapter 3 defined the third cost unit as bytes moved by copy-in or copy-out during a system call. It also said explicitly: "The loader's copy of data segments is not counted: it is the same for every run, and it happens before `_start`". This table counts exactly that copy (16). The snapshot row counts 1,036 bytes of data segments, and §21.4 adds the reset copies. At first I thought the table was wrong. Then I guessed the unit had been redefined for platforms, but the chapter never says so. Chapter 23's atlas later runs into the consequence (see 23-1).
**Fix:** before the table: "On a platform an instance is created for every request, so OS-12 counts the copy of data segments into each new instance, and the resets of §21.4, as bytes copied. Chapter 3 counted only the copies a system call makes." A separate column name ("bytes restored") would be better still.

### 21-4 · §21.3, §21.8 · confusing or contradictory · **medium**
> "The snapshot is a module, so it runs anywhere a module runs." … "A *Proto-Faaslet* is a snapshot of a Faaslet taken after the function's initialization code has run: its stack, heap, function table and data." … "a running instance that has paused at a safe point can be snapshotted on one machine and resumed on another" … "A Wasm snapshot is memory and globals"

**Student:** "Snapshot" is the chapter's central word and it is never defined. Chapters 14 and 15 taught me `m.snapshot()`: frames, pcs, operand stack and memory, a suspended computation. OS-12's snapshot is something else: memory and globals after `init` has *returned*, with no stack, written out as a module. Faasm's includes a stack. §21.8's is taken in the middle of a run. §21.8 then says "A Wasm snapshot is memory and globals", which fits OS-12's kind and not the mid-run kind. I could not tell which kinds can resume a call that is in progress and which can only start a fresh `handle`.
**Fix:** in §21.3: "Here a *snapshot* is an instance's memory and globals at a moment when no call is in progress, so it has no stack and can be written out as a module. Chapter 15's `m.snapshot()` also holds frames, and so must any snapshot taken mid-run (§21.8)."

### 21-5 · §21.3, §21.4 · confusing or contradictory (assumes Chapter 7) · **medium**
> "a cold start restores it with copy-on-write mappings (Chapter 7)" … "It tracks writes by page, with the memory-management hardware, and restores whole pages … On a 65,536-byte page, that makes the reset of a three-byte change cost a page."

**Student:** Chapter 7 is not written, so "copy-on-write" is only a name to me. The only page size the book has given me is WebAssembly's 65,536 bytes (Chapter 1), so I read this as "the MMU tracks 64 KiB pages". As far as I know, hardware pages are usually 4 KiB, which would make the reset of a three-byte change cost 4,096 bytes, not 65,536. The sentence merges the WebAssembly page (the unit of linear memory) with the hardware page (the unit the MMU protects). This was the first wrong model the chapter gave me.
**Fix:** "The hardware tracks writes in its own pages, typically 4,096 bytes, much smaller than a WebAssembly page, so a three-byte change costs one 4 KiB page." Until Chapter 7 exists, gloss copy-on-write in a clause: map the snapshot's pages read-only, and the first write to a page copies it.

### 21-6 · §21.7 · undefined-term · **medium**
> "which runs in a single address space directly on a hypervisor" … "boot in about 1 ms plus the time the virtual machine monitor takes" … table: "a VM boot: about a millisecond plus the monitor"

**Student:** The unikernel definition rests on "hypervisor", and no chapter has defined it. "Virtual machine monitor" and "the monitor" clash with Chapter 1, where a **monitor** is OS-0, the system that "loads one program … and runs it until it ends". I first read the table's "plus the monitor" as OS-0. Chapter 1 also distinguished *system* virtual machines from *process* virtual machines. "A virtual machine per application" in this section means the system kind, while the book's own WebAssembly is the process kind. Nothing says which is meant.
**Fix:** before the unikernel definition: "A *hypervisor*, or virtual machine monitor (not Chapter 1's monitor), is the small program that runs directly on the hardware and gives each guest operating system its own system virtual machine (§1.3)." In the table, write "plus the hypervisor's start-up".

### 21-7 · §21.7 · motivation / number-noise · **medium**
> "The same library idea also serves the opposite goal, raw speed for long-running servers, in the systems called dataplane operating systems."

**Student:** By its own words this paragraph is off the chapter's subject. In nine sentences it names Arrakis, IX, Demikernel, PDPIX and Redis, and uses *control plane*, *data plane*, *kernel-bypass device*, *run to completion* and *queue descriptor*, none of them defined. It also gives *token* a second meaning: in §21.5 a token was a unit of fuel budget, and here it is an I/O completion handle. On top of that come four numbers (163 µs, 31 µs, 3.6 times, under a microsecond). None of it reappears in the comparison table, the Key points or the exercises. I read it twice and kept nothing.
**Fix:** cut it to one sentence with a pointer ("library OSes also serve long-running servers that bypass the kernel for speed; see Arrakis and Demikernel"). Or move it to Chapter 9 (Demikernel's interface is completion I/O) or Chapter 11 (the exokernel), where it connects to something.

### 21-8 · §21.2 · number-noise · **low**
> "feeds each byte of the request through the table, 19 steps per byte, and prints eight hex digits" (table: 16 crossings for `hello`)

**Student:** I counted the crossings for the body `hello`: the host's call of `handle`, six `getc` (five bytes and the end of input) and eight `putc` make 15, not 16. Figure 21.3's greeting responses end in `\n`, so I guess the checksum prints a newline too, but the text says only "eight hex digits".
**Fix:** "prints eight hex digits and a newline: 1 + (n + 1) + 9 crossings, 16 for `hello`".

### 21-9 · §21.3–§21.5 Try its · order · **low**
> "Then set `reset` to `on`: a thin red mark between the requests in the strip at the bottom is the reset" (comes before "The repair the platform can make, without trusting the function, is to reset the instance to its snapshot after every request.")

**Student:** This Try it has me use *reset* before the paragraph that explains it. The §21.3 instance-viewer frame already shows "reset on" in its title. The §21.5 dashboard frame shows "keep-alive 20,000", and keep-alive is defined only in §21.6 ("An idle instance is reclaimed after `keepAlive` steps without a request"). I kept stopping to wonder what controls I was ignoring.
**Fix:** move the reset Try it after the `release` listing. In the §21.3 and §21.5 Try its, add "ignore `reset` and `keep-alive` for now (§21.4, §21.6)".

### 21-10 · §21.5 · figure-or-code · **low**
> "// tokens += rate × (now − last), at most burst" (text: "The budget refills at a fixed rate up to a ceiling")

**Student:** The prose says *budget* and *ceiling*. The code says `tokens` and `burst`, and `deploy` takes `{ rate, burst, cap }`. I had to work out that ceiling = burst and budget = tokens. The mechanism is a token bucket, but the chapter never names it.
**Fix:** "This is a *token bucket*: `tokens` is the budget and `burst` its ceiling."

### 21-11 · §21.5 Try it, Figure 21.5 · figure-or-code · **low**
> "Eve's lane shows the three red bars of her stopped jobs"

**Student:** In Figure 21.5 and in the dashboard frame I see *two* red bars in eve's lane, from about 137,000 to 160,000 and from about 163,000 to 205,000. The SVG has three bars, but the second and third jobs overlap in time, so they merge. I counted two and thought one job had escaped its cap.
**Fix:** draw stopped jobs that run at the same time on separate sub-rows, or add "(the second and third overlap)".

### Counts I checked in Chapter 21
- **`init` = 39,427 steps: agrees.** I counted the listing. Each table entry costs 4 + 1 (`loop $bit`) + 8 × 17 + 1 (`end`) + 12 = 154 steps. 256 × 154 = 39,424, plus `loop $entry`, its `end` and the function's `end` gives 39,427.
- 19n + 132 at n = 5 is 227. 39,427 + 227 = 39,654. 39,427 / 39,654 = 99.4%. All agree.
- 1,036 = 16 + 1,020 (table entry 0 is zero). 65,536 − 1,036 = 64,500. Rows 16–31 at 64 bytes per row are addresses 1,024–2,047. All agree.
- `alice@example.com` is 17 bytes, `bob` overwrites 3 and leaves 14, and Figure 21.3 has 14 red cells. Agrees.
- eve's string has 19 characters, F at positions 7–9 and six R. Figure 21.5 shows six crosses in the same pattern. Agrees.
- 69 requests = 30 + 20 + 19. Agrees.
- Row A: 6 × 39,427 = 236,562. New instances 39 = 6 (ada admitted) + 20 (bob) + 13 (eve admitted). Bytes 236 = 6 × 16 + 20 × 7, taking bob's `hello, ` as 7 bytes from the sketch frame. All agree.
- Row B: 63 = 30 + 20 + 13 and 31,220 = 30 × 1,036 + 20 × 7. Row C: 24 + 15 = 39, and 166 = 96 + 70 (10 new bob instances, consistent with 8 leaks among 10 warm starts). Row D: 20 + 43 = 63 and 4,144 = 4 × 1,036. All agree.
- Figure 21.6: 63 → 20 is "two thirds", and ≈1,460k against 632,260 is "more than twice". Agrees.
- The instance-viewer frame's "steps 0 of 39,881" = 39,427 + 227 + 227. Agrees.
- **Disagree:** 16 crossings (21-8), three red bars (21-11).
- **Not stated:** §21.5's table never says which start policy it used. Its 923 only later turns out to equal rows B and D.

---

## Chapter 22

### 22-1 · §22.1, §22.3, §22.4 · assumes-background · **medium**
> "by induction over the system's steps, written as a script that a proof assistant such as Isabelle or Coq checks line by line" … "a proof obligation you cannot discharge, often a bug" … "Then by induction every execution of the implementation, mapped through $\alpha$, is an execution of the specification" … Exercise: "Write the inductive argument for the correct kernel by hand"

**Student:** The chapter takes proof by induction for granted, and I have never written one. "Proof obligation" and "discharge" are never explained. By analogy with a loop invariant in code, I followed the shape of §22.3 (show it for one step, then it holds for every run). I could not do the §22.4 exercise, because I don't know what an "inductive argument" has to contain.
**Fix:** right after the invariant definition, a three-line worked example on the run queue. *Base:* initially the queue holds each runnable process once. *Step:* assume it is a permutation, then show that dispatch, requeue or block, and one wake-up keep it one. *So:* it holds in every reachable state. Gloss "proof obligation" as "a lemma the proof assistant demands, which you must prove".

### 22-2 · §22.3, Figure 22.1 · order / figure-or-code · **medium**
> "Refinement as a square, drawn from real states of the checker's model with three processes." … "Right: the step that the kernel bug of §22.4 makes; its image is not a valid specification state (red)"

**Student:** Figure 22.1 sits in §22.3, but its right half shows a "buggy kernel, one process" with the queue `[1, 1]`, and I don't meet that bug until §22.4. The caption says the figure uses three processes, but the right half uses one. In §22.4 the trace ends at `queue [1,1]` after "timer wakes 1", so I looked for that step in the figure and couldn't find it. The figure shows the *next* step ("run 1; block"), the one after the bug, where the refinement check finally notices. The caption calls it the step "the kernel bug … makes".
**Fix:** show only the left half in §22.3. Place the right half in §22.4 after "one step later, process 1 runs and blocks", captioned "the step after the bug, where the refinement check first notices".

### 22-3 · §22.2 against §22.6 · confusing or contradictory · **medium**
> §22.2: "Freedom from starvation is a separate property, stated over executions rather than single steps" … §22.6: "are checked against both invariants with $k = 8$" … §22.7 table: "two invariants of scheduling policies, up to four processes"

**Student:** "Both invariants": which two? §22.4 gave me one, the run-queue permutation. I guessed the second is bounded waiting, but §22.2 told me that is a property of *executions*, and §22.4 told me an invariant is a property that "holds in every reachable state". Only from §22.5's model description ("how many scheduling decisions each runnable process has waited") could I work out the trick. Because the waiting count is stored in the state, the execution property becomes a state invariant. The chapter never says this, and it is the most transferable idea in the section. I also couldn't tell whether the refinement step check (`steps` in `check`) counts as one of the two. The Key point "found no violation for round-robin or aging" leaves me unsure *of what*.
**Fix:** in §22.5: "Bounded waiting is about executions, but each state records how long every process has waited, so it becomes a state invariant: no waiting count exceeds k. The checker checks two invariants, (1) the queue is a permutation of the runnable processes and (2) no waiting count exceeds k, and with `refinement` it also checks each step against the specification."

### 22-4 · §22.6, the two Try its · confusing or contradictory · **medium**
> "Then set `policy` to `aging`: the search runs out of new states without a violation." … then: "aging with weights 100, 200 and 300 and $k = 2$ fails"

**Student:** Both Try its use k = 2. The first says aging passes and the second says it fails. I thought one of them was wrong until I noticed that the first keeps the priority example's two weights (100, 200), where the table gives aging's worst wait as 2 = k, while the second uses three weights. I checked the second by hand and it holds. Scores 100/200/300 pick process 3. Waits 1, 1, 0 then give 200/300/300, and the tie goes to process 2, which is earlier in the queue. Then 300/200/400 picks 3, and process 1 has waited 3 > 2. The first Try it never says the weights stay at two.
**Fix:** first Try it: "Then set `policy` to `aging`, still with two processes: no violation, because aging's worst wait for two processes is 2 (table)." The second can then open with "with a third process the worst wait becomes 3".

### 22-5 · §22.7 · undefined-term / difficulty-jump · **medium**
> "Serval turns the interpreter into a verifier by running it on symbolic inputs instead of concrete ones"

**Student:** That clause is Serval's whole mechanism, and "symbolic inputs" is never explained. The nearest thing I know is Chapter 12's abstract interpretation (running on intervals instead of values), so I guessed Serval runs on intervals. That is wrong: it keeps exact formulas and hands them to the SMT solver. "Rosette, a language for building solver-aided tools" didn't help me either.
**Fix:** two sentences. "A symbolic input is a variable, not a number. Running the interpreter on it produces, for each result, a formula in terms of the inputs, which the SMT solver checks against the specification. Unlike Chapter 12's intervals nothing is approximated, which is why the code must be finite."

### 22-6 · §22.5 · undefined-term · **low**
> "a WebAssembly module that exports `pick(n, r)`"

**Student:** I don't remember from Chapter 6 what `n` and `r` are, and this chapter doesn't say. The API in §22.10 shows `pick(table)`. I guessed `n` = the number of queued processes and `r` = a random number for lottery.
**Fix:** "`pick(n, r)`, given the number n of queued processes (whose table is in its memory) and a random number r, returns the index of the one to run".

### 22-7 · §22.5 listing · figure-or-code · **low**
> "if (why !== true) return { ok: false, invariant: name, why }; }"

**Student:** When an invariant fails, or the policy makes an invalid choice, the listing returns a `trace`. When a step relation fails, which is how the refinement check reports, it returns none. Yet the section says "When the property fails, the model checker returns a *counterexample*", and §22.4 discusses what "the refinement check alone" reports. I couldn't tell whether a refinement failure gives me a run to look at.
**Fix:** add `trace: trace(seen, k)` (and the failing successor) to that return, or say why it is left out.

### 22-8 · §22.5–22.6 explorer frames · figure-or-code · **low**
> "After 65 states nothing new is reachable, and the search ends with no violation."

**Student:** At step 0 the explorer frame says "0 states expanded", and under it "policy called 64 times · 128 steps of policy code" (7 calls for priority, 9 for aging). Those are the totals for the whole search, shown before the search begins, so I couldn't use them to follow the search. The totals themselves are consistent: 65 states with one empty-queue state means 64 calls of 2 steps each for round-robin.
**Fix:** advance the counters with the timeline, or label them "for the whole search".

### 22-9 · §22.7 (and §23.4, §23.7) · undefined-term · **low**
> "are part of every BPF program's trusted base" … "small enough to sit in the kernel's trusted base" … "it is part of the trusted base of every migration"

**Student:** "Trusted base" comes up three times in Part V and is never defined. Chapter 11 talked about what a kernel "trusts", so I guessed "the code whose bugs break the guarantee".
**Fix:** define it once, here or in Chapter 11: "The *trusted (computing) base* of a guarantee is all the code that must be correct for the guarantee to hold. Verification aims to make it small, or to prove it."

### Counts I checked in Chapter 22
- 3 + 9 + 27 = 39 models. Agrees.
- The table's state counts are 81 = 9 × 9, 1,755 = 27 × 65 and 51,192 = 81 × 632. Round-robin's count doesn't depend on the weights and matches Figure 22.2's 9, 65 and 632. Agrees.
- Failing assignments 6, 24, 78 = 3ⁿ − 3, every assignment except the three where all weights are equal. Agrees with "fails for every weight assignment in which the weights are not all equal".
- Figure 22.2: 9/2 = 4.5 and 122,228/7,935 = 15.4. Agrees.
- Try it depth columns: 1 + 2 + 6 + 22 + 24 + 10 = 65. Agrees.
- Figure 22.5: 1 + 2 + 5 + 3 = 11 states, 8 expanded. The priority frame's 7 policy calls fit, because one expanded state has an empty queue. Likewise `pick` calls 54,299 = 54,380 − 81. Agrees.
- Figure 22.4: the right panel rises 2 states per step of k (11 → 39 over 14 steps). "Falls by about half with every two or three steps" roughly holds from k = 6 (710, 449, 240, 132). Agrees.
- The aging counterexample 3, 2, 3 (computed above). Agrees.
- The `$score` listing shifts by 4 (×16) and loads at offsets 4 and 12, matching "byte $16i$, its weight at offset 4 and its waiting count at offset 12" and Chapter 6's "wait field at offset 12". Agrees.
- The §22.4 trace matches Figure 22.3 bottom, and Figure 22.1's right half is the step after it (see 22-2).
- **Minor:** §22.5 says the states grow "exponentially", but the growth factor itself rises from 4.5 to 15 (the n! queue orders), which is faster than exponential.

---

## Chapter 23

### 23-1 · §23.1 table, Figure 23.2, Key points · confusing or contradictory · **high**
> "so that the cost of each idea can be read in the same units" … "| OS-0 | `os.putc`, six calls | 80 | 7 | 0 |" against "| OS-12 | `os.putc`, from a cold start | 80 | 7 | 6 |" … "OS-12 copied the function's 6-byte data segment into a new instance." … "it moves the same six bytes by copying them out of the guest's memory (Chapter 3)" … Figure 23.2: "write copies the buffer out" … Key point: "one system call that copies six bytes replaces six calls that copy none"

**Student:** The chapter promises one set of units, but the bytes-copied column follows two rules.
- OS-0 to OS-11 each instantiate a module with the same 6-byte `hello\n` data segment and report 0. That follows Chapter 3: "The loader's copy of data segments is not counted".
- OS-12 reports 6 for the same copy, following Chapter 21 (see 21-3).
- The Key point says six `putc` calls copy nothing, yet the OS-12 row makes six `putc` calls and copies 6.
- The prose has `write` "copying them out of the guest's memory", and Figure 23.2 labels it "write copies the buffer out". Chapter 3 calls that direction **copy-in**: "the kernel copying bytes from a guest's linear memory into its own memory, as … `write` [does] with the bytes to write".

With the book's own words reversed and two counting rules in one column, by the last chapter I can no longer say what a byte copied is, and that unit is the one the atlas exists to compare.
**Fix:** either count the instantiation copy for every system (then OS-0 and the rest show 6, and the four bullets change), or keep Chapter 3's rule and move OS-12's 6 to "also counted" as "6 bytes instantiated". Change "copying them out" and the figure label to "copy-in".

### 23-2 · §23.2, §23.3, §23.7, open-problems table · assumes-background (unwritten Chapter 18) · **medium**
> "Chapters 18 and 20 built migration and persistence on exactly that" … "(the point Chapter 18 made about received snapshots)" … "A solution needs a rule for who may resume a serialized continuation (Chapter 18)" … "Chapter 18 rebinds a moved process's open resources through a table on arrival." … "Chapter 18's migration between engines, compiler-toolkit's backends"

**Student:** Three of the six open problems are stated against Chapter 18, which I don't have. I don't know what it showed about received snapshots, what rule it gave for resuming a serialized continuation, or what migration between engines did, so I can't tell which part is solved and which part is open. Much of it is covered by chapters I do have: Chapter 16 (process migration), Chapter 17 ("on a portable instruction set its state is a snapshot of the teaching machine") and Chapter 20's Careful ("A handle in a snapshot is only a number"). The chapter cites 18 where those would do.
**Fix:** until Chapter 18 exists, restate each borrowed result in one clause (for example "a received snapshot must be checked before it is resumed, because its sender may be hostile"), and cite Chapters 16, 17 and 20 for what they established.

### 23-3 · §23.7 · undefined-term / difficulty-jump · **medium**
> "registers and stack slots that the register allocator chose; compiled for RV32, legalization first rewrites the operations the target lacks" … "in the way debuggers' stack maps and the deoptimization metadata of JIT compilers record it for one machine" … "could then be lifted to its Mid state, sent, and lowered into the state of the RV32 code"

**Student:** The book's last open problem is stated in compiler back-end vocabulary that no chapter taught: *register allocator*, *legalization*, *stack slots*, *stack maps*, *deoptimization metadata*, *lift*, *lower*, *backend*, *GNU assembly*, *AArch64*, *RV32*. Chapter 2 gave me Mid and passes, but no back end. I followed the gist (the same value lives in different places on different machines). I couldn't judge "There is no function from one of those states to another", or why stack maps would solve half of it.
**Fix:** a four-line worked example. Take one Mid value `%4` at one point and show where it lives on the teaching machine (an operand-stack slot), on x86-64 (a register the allocator chose) and on RV32 (two registers, if legalization split a 64-bit value). Then: "a stack map is a table saying where each Mid value is at that point; lifting reads values through it, lowering writes them".

### 23-4 · §23.1 · number-noise · **low**
> "Six calls of `putc` are six crossings; one `write` or one `emit` is one"

**Student:** The table just above says 7 and 2. I checked against Chapter 1 (n + 1 crossings for n bytes). The difference is the host's call of `_start`, and the sentence drops it without saying so.
**Fix:** "six calls of `putc` are six crossings, plus the host's call of `_start`".

### 23-5 · §23.1 · number-noise · **low**
> "Under OS-11 with a checkpoint every 10 ticks, the run takes one checkpoint"

**Student:** hello runs for 80 steps, so with a checkpoint every 10 ticks I expected about eight. Chapter 20's Key point ("$s(I-1)/2$ steps … for an interval of $I$ ticks") implies a tick is *s* steps, but nothing I have gives *s* for OS-11. I can't check "one checkpoint" or the 2,784 bytes.
**Fix:** "(a tick of OS-11 is N steps, so the 80-step run spans fewer than 10 ticks)".

### Counts I checked in Chapter 23
- 80 = 12 · 6 + 8 and 7 = 6 + 1, Chapter 1's formulas. Agrees.
- OS-8: 13 = 1 + 2 × 6. Agrees.
- OS-4: 36 = the 10-byte request (4-byte tag + 6 bytes) and the 8-byte reply, each copied in and out. Agrees with Chapter 8's message format.
- OS-3: 80 steps in 50-step slices is 2 slices. Agrees.
- 13 systems. OS-12's 219 lines against Chapter 21's "about 220". Agrees.
- The atlas sketch's bars are proportional within each metric. Agrees.
- **Disagree:** 23-1, 23-4, 23-5. **Trivial:** "its rows stay empty here", but the table has no OS-7 row at all.

---

## Progression across Part V, and what it assumes from Parts I–IV

### Assumed, but established by no chapter I have
- **Infrastructure vocabulary (Ch 21):** container, Linux namespaces, hypervisor and virtual machine monitor, machine image, working set, kernel module (21-2, 21-6).
- **Hardware page size and how writes are tracked (§21.4)** (21-5).
- **Signals** (§21.1's "timer signals"; Chapter 4 mentions signals only in passing).
- **Concurrency:** "interleaving" (Ch 22 opening); "fine-grained locks", "multicore", "concurrent kernel" (§22.3, CertiKOS). The book has never covered more than one processor.
- **Proof background:** mathematical induction, proof obligations (22-1).
- **SMT solving and symbolic execution** (§22.7; SMT is never expanded, and Z3 is never identified as a solver) (22-5).
- **Compiler back ends** (§23.7) (23-3).
- **Trusted computing base** (Ch 22–23) (22-9).

### Leans on the unwritten chapters
- **Chapter 7 (memory):** copy-on-write mappings (§21.3, explicit "(Chapter 7)"; §21.4); page tables (§21.7 sealing, §21.8 Spice's "page-table entries"); "pooling allocator" (§21.1); page-granular write tracking (§21.4).
- **Chapter 13 (language):** "with a language boundary between them" (§21.7); the V8 isolate row "the language runtime"; rWasm "moves the trust to Rust's type system" (§22.8); OS-7 "not measured" (§23.1). Chapter 11's Careful promised that Chapter 13 would measure how much compiler code a language-based kernel trusts. Part V uses that idea without it.
- **Chapter 18 (migration):** resource rebinding and checkpoint/restore (§21.8, CRIU); serialized continuations and who may resume them, and received snapshots (§23.2); the rebinding table (§23.3); migration between engines (§23.1 table, §23.7). Chapter 20's Careful also points to "Chapter 18's resource rebinding". This is the heaviest dependency in Part V (23-2).

### Re-explained or contradicted
- **Wizer is re-explained** in §21.3 almost as in §20.6: the same README speed-ups (1.35 to 6 times), the same rule that imports trap unless WASI calls are allowed, the same move into Wasmtime as `wasmtime wizer`. One clause and a pointer to §20.6 would do.
- **§22.9 and §23.4 say the same thing twice:** sched_ext's verifier proves memory safety and not fairness, then the Rocq preprint on six policies, then Keel. Keep it in one place, preferably Chapter 23.
- **Bytes copied:** Chapter 3's rule against Chapters 21 and 23, and "copies out" for what Chapter 3 calls copy-in (21-3, 23-1).
- **Word collisions** a newcomer will trip on:
  - *monitor*: Chapter 1's OS-0; §21.7's virtual machine monitor; §22.7's "security monitors"; §23.6's "the trusted runner is a monitor (Chapter 1) that mediates every operation". Chapter 1's monitor runs one program at a time; mediating every operation is the separate *reference-monitor* sense.
  - *barrier*: Chapter 9's disk-write barrier, then §21.8's synchronization point of a parallel program.
  - *dup*: OS-5's `dup(h, rights)` (Chapter 10, attenuation), then §22.7's POSIX `dup(oldfd)` (copy a file descriptor).
  - *store*: Chapter 20's single-level store, then §23.2's "the engine's own store".
  - *name space*: Chapter 9's per-process path mapping, then §21.7's Linux "namespaces".
  - *token*: §21.5's fuel tokens, then §21.7's Demikernel completion tokens.
  - *snapshot*: Chapters 14 and 15's frames-included `m.snapshot()`, then §21.3's stackless module (21-4).
  - *virtual machine*: Chapter 1's process VM (WebAssembly), then §21.7's system VM.
- **Consistent with earlier chapters, and good:** fuel, quantum and round-robin (Chapter 6); exokernel → library OS (Chapter 11's forward pointer "library operating systems (Chapter 21)" is kept); seL4 (Chapter 8); the BPF verifier and sched_ext's watchdog (Chapters 6 and 12); PCC (Chapter 11, which §22.9 links to Keel); differential testing (Chapter 2, which §22.8 admits is all the book's own engine has).

### Difficulty jumps
- **20 → 21:** smooth, because pre-initialization carries straight over. The jump comes *inside* the chapter, at §21.7, which leaves WebAssembly for hypervisors and system VMs without the vocabulary.
- **21 → 22:** a jump in kind, from measuring to proving. §22.1–22.2 are gentle: the callback to the validator as a proof, and a specification written in JavaScript. §22.3 needs induction and §22.7 needs SMT and symbolic execution. The only earlier precedent for this register is Chapter 12's lattice.
- **22 → 23:** §23.1 is the easiest section in Part V. §23.2–23.7 are dense surveys whose difficulty depends on Chapter 18 and on back-end knowledge, and §23.7 is the steepest page of the part.

### Ideas that belong elsewhere
- Dataplane OSes (§21.7) → Chapter 9 (completion I/O) or Chapter 11 (exokernel).
- Hardware pages and copy-on-write → Chapter 7, keeping a one-clause gloss in Chapter 21.
- Containers and Linux namespaces → Chapter 4 (isolation domains) or Chapter 9 (name spaces), so that Chapter 21 can compare against them.
- Naming the hypervisor → Chapter 1 §1.3, which already introduces system VMs.
- Trusted computing base → Chapter 11 or 12, whose theme is "what the kernel trusts".
- Induction → Chapter 12's soundness argument could introduce it, so that Chapter 22 can use it.
- Wizer's details → Chapter 20 only. The sched_ext/Keel paragraph → Chapter 23 only.

### Promises
§21.8 ends "Chapter 23 returns to these questions". Chapter 23 does return to what a moved snapshot means (§23.2), to rebinding (§23.3) and to consistency (§23.5). It never returns to "where a request's budget lives when the request may finish on a machine other than the one that admitted it".

---

## Term inventory

"never" = used but defined nowhere I can see. A chapter number = defined there. "(unwritten)" = assigned to Chapter 7, 13 or 18.

### Chapter 21
| term / notation | first used | defined |
|---|---|---|
| edge (platform) | title, opening | never |
| serverless | opening | §21.1 (bold) |
| tenant, multi-tenant | title | §21.1 (bold) |
| container, Docker container | §21.1 | never (§21.7 table cell only) |
| V8 isolate | §21.1 | glossed, same sentence |
| Faaslet, Proto-Faaslet | §21.1 table, §21.3 | glossed |
| sandbox | §21.1 table | Chapter 4 |
| native shared object, object file | §21.1, §21.2 | never |
| work-stealing queue, user-level context | §21.1 | never |
| timer signals | §21.1 | never |
| ahead-of-time compilation | §21.1 | never (contrast with JIT, Chapter 12) |
| pooling allocator | §21.1 | never (allocator: Chapter 7, unwritten) |
| WebAssembly component, `wasi:http` | §21.1 | Chapter 3; `wasi:http` never |
| cold start, warm start | §21.2 | §21.2 (bold) |
| `init` / `handle` convention | §21.2 | §21.2 |
| CRC-32; "the polynomial `0xedb88320`" | §21.2 | CRC glossed; polynomial never |
| data segment | §21.2 table | never bold (Chapter 3 in passing) |
| snapshot, snapshot start | §21.1 table ("restored from a snapshot") | never; meaning shifts (21-4) |
| pre-initialization, Wizer | §21.3 | Chapter 20 |
| copy-on-write mapping | §21.3 | Chapter 7 (unwritten) |
| function table | §21.3 | never |
| reset | §21.2 Careful | §21.4 |
| dirty addresses | §21.4 | in context |
| page (hardware) | §21.4 | never; merged with the WebAssembly page |
| admission control | §21.5 | §21.5 (bold) |
| fuel budget, cap, rate, ceiling/`burst`, `tokens` | §21.5 | prose; "token bucket" never named |
| `.` `F` `R` request string | §21.5 | same paragraph |
| latency (in steps) | §21.5 table | never said to run from arrival to response |
| keep-alive, `keepAlive` | §21.4 code, §21.5 sketch | §21.6 |
| dispatcher, pool, capacity, evicted | §21.6 | §21.6 |
| instance-steps | §21.6 | §21.6 |
| library operating system | opening (and a Chapter 11 pointer) | §21.7 (bold) |
| unikernel | opening | §21.7 (bold) |
| hypervisor | §21.7 | never |
| virtual machine monitor, "the monitor" | §21.7 | never; clashes with Chapter 1 |
| machine image, Xen, working set | §21.7 | never |
| seal (no page both writable and executable) | §21.7 | glossed |
| page tables | §21.7 | Chapter 7 (unwritten) |
| dataplane OS, control plane, data plane | §21.7 | never |
| kernel-bypass device, run to completion, queue descriptor, token (Demikernel) | §21.7 | never |
| namespaces (Linux) | §21.7 table | never; not Chapter 9's sense |
| safe point | §21.8 | never |
| OpenMP, MPI, barrier, Granule | §21.8 | barrier from context (clashes with Chapter 9); Granule glossed |
| kernel module, prefetch working set, page-table entries | §21.8 | never |
| checkpoint/restore, CRIU | §21.8 | glossed; term assigned to Chapter 18 (unwritten) |
| resource rebinding | §21.8 | Chapter 18 (unwritten) |
| $19n + 132$, µs, ms, kB, MB | §21.1–21.2 | units, fine |

### Chapter 22
| term / notation | first used | defined |
|---|---|---|
| formal verification | opening | §22.1 (bold) |
| interleaving | opening | never |
| proof assistant | opening | glossed §22.1 |
| solver, SMT solver | opening | §22.7 (gloss; "SMT" never expanded) |
| model checker, model checking | opening | §22.5 (bold) |
| exhaustive checking | §22.1 | §22.1 (italic) |
| model, finite model | §22.1 | never |
| induction | §22.1 | never |
| proof obligation, discharge | §22.1 table | never |
| Isabelle/HOL, Coq/Rocq, Haskell | §22.1, §22.3 | named only |
| formal specification | §22.2 | §22.2 (bold) |
| state machine, relation | §22.2 | glossed |
| starvation, bounded waiting, $k$ | §22.2 | Chapter 6 (starvation); §22.2 |
| abstraction function, $\alpha$ | §22.3 | §22.3 (italic) |
| refinement | opening | §22.3 (bold) |
| executable specification, transitivity | §22.3 | glossed |
| contextual refinement | §22.3 | glossed |
| concurrent kernel, fine-grained locks, multicore | §22.3 | never |
| functional correctness | §22.3 | never |
| invariant | opening | §22.4 (bold) |
| arm / disarm a timer | §22.4 | context |
| counterexample | §22.5 | §22.5 (italic) |
| explicit-state | §22.5 | never |
| breadth first, frontier | §22.5 | breadth first by consequence; frontier only in code and sketch |
| `pick(n, r)` | §22.5 | never |
| state explosion, $n!$ | Figure 22.2 caption | caption |
| partial-order reduction, symbolic model checking, symmetry | §22.5 | glossed |
| aging | §22.6 | glossed (Chapter 6 exercise) |
| push-button verification | §22.7 | §22.7 (bold) |
| bit vectors | §22.7 | never |
| trap handler | §22.7 | Chapter 1 (trap) |
| `dup(oldfd)`, `mmap` | §22.7 | never; `dup` clashes with OS-5 |
| Z3 | §22.7 | never identified as an SMT solver |
| declarative specification, crosscutting properties | §22.7 | never |
| Rosette, solver-aided, symbolic inputs | §22.7 | never |
| RISC-V, x86-32, LLVM, Komodo, security monitor | §22.7 | never |
| trusted base | §22.7 | never |
| type soundness, formal semantics, mechanised, "stuck" | §22.8 | type soundness italic; the rest never |
| F\*, safe Rust, Prusti, symbolic links | §22.8 | named only |
| work-conserving | §22.9 | never |
| FIFO, shortest-job-first, CFS | §22.9 | never in what I have |
| proof certificate, Lean | §22.9 | glossed |

### Chapter 23
| term / notation | first used | defined |
|---|---|---|
| example operating system; Bare, Fibers, Tenant | §23.1 | Preface; "Fibers" and "Tenant" never used in Chapters 5 and 21 |
| atlas | §23.1 | the module |
| continuation, one-shot | §23.2 | Chapter 5 |
| stack-switching proposal, WasmFX, `(cont $ft)` | §23.2 | notation explained |
| reference type | §23.2 | never |
| engine's store | §23.2 | never; clashes with Chapter 20 |
| serialized continuation | §23.2 | Chapter 18 (unwritten) |
| capability graph | §23.3 | context |
| signed certificates, network partition | §23.3 | never |
| work conservation | §23.4 | never |
| trusted base | §23.4 | never |
| Wasm-R3, deterministic replay | §23.5 | Chapter 15 |
| language-model agent | §23.6 | §23.6 (bold) |
| tool call | §23.6 | never |
| WebAssembly-based containers | §23.6 | container never |
| monitor "that mediates every operation" | §23.6 | cites Chapter 1, which means something else |
| backend, GNU assembly, AArch64, RV32, emulator | §23.7 | never |
| register allocator, legalization, stack slots | §23.7 | never |
| stack maps, deoptimization metadata, lift, lower | §23.7 | never |

---

## What worked (keep it)

**Chapter 21**
- The CRC `init` listing with an exact step count that I could reproduce by hand, and the cold/snapshot/warm table that converts steps into bytes.
- Bob's leak: `hello, bobce@example.com` with Figure 21.3. It is the most memorable demonstration in Part V, and the Careful that warns about it comes *before* the demonstration.
- Eve's `......FFFRRRR.R...R` string: compact, and checkable against Figure 21.5.
- The four-configuration table with "Each row teaches one thing". Every count I tried agreed (new instances, init steps, bytes copied).
- "Isolation of memory … does not give isolation of performance; only the budget did," shown by the tenant whose own admission control rejected her requests.
- "A Wasm runtime together with its system interface is itself a library operating system for its guests", which ties back to Chapters 3 and 11.

**Chapter 22**
- Opening on "Chapter 1 already contained a proof": the validator as a proof is the right bridge.
- The testing / exhaustive checking / proof table.
- A specification in ten lines of JavaScript, an abstraction function in one line, and the refinement square.
- "The refinement check reports the symptom; the invariant reports the cause." This is the best sentence in the part.
- Real OS-3 policy modules running inside the checker, numbers that cross-check (81, 1,755, 51,192; 6, 24, 78), and an aging counterexample I could verify by computing scores.
- Figure 22.4's honest comparison of testing and checking.
- §22.7's point that the model checker works for the same reason Hyperkernel's proofs do (a finite interface), with the watchdog as the run-time answer.
- "The book's own boundary is not verified."
- The lottery exercise (an adversarial draw against a probabilistic guarantee).

**Chapter 23**
- One workload on every system, measured by each system's own counters. Most rows land on Chapter 1's 80 steps and 7 crossings, which makes "a mechanism the workload does not use costs nothing" visible.
- OS-4's 36 and OS-8's 13 can be derived from earlier chapters.
- The open-problems table, which says where in the book each problem was reached.
- Each problem states "what a solution would have to establish". §23.2's statement (a byte format and a validator such that every accepted string is a well-typed suspended state) is precise enough to work on.
- The exercise to validate `m.snapshot()` against `validate(…, { trace: true })`, which ties back to Figure 1.4.
- §23.6's reduction of an agent OS to the book's terms: "a process whose system-call table has one entry, and that entry's argument is a program."

---

## Top issues, ranked by harm to a newcomer

1. **The byte-copied unit comes apart at the end of the book** (23-1, root cause 21-3). Two counting rules sit in one column of the atlas whose purpose is common units, and "copies out" is used for what Chapter 3 calls copy-in.
2. **What the model checker checks is never stated** (22-3). Starvation is "over executions" in §22.2 and one of "both invariants" in §22.6, and the move that turns one into the other (a waiting count in the state) is never shown.
3. **"Snapshot" means four different things in Chapter 21** (21-4). It is the chapter's central mechanism and it is never defined.
4. **Infrastructure vocabulary is missing in Chapter 21:** container (21-2), edge (21-1), hypervisor and VMM, with the clash against "monitor" (21-6).
5. **Leaning on unwritten chapters:** Chapter 18 under three of Chapter 23's six open problems (23-2), and Chapter 7 under Chapter 21's resets and snapshots (21-5).
6. **The paired Try its that look contradictory** (22-4): aging passes at k = 2, then aging fails at k = 2.
7. **Proof background assumed** (22-1, 22-5): induction, proof obligations, symbolic execution.
8. **Back-end vocabulary in the final open problem** (23-3).
9. **Figure 22.1 previews the bug before §22.4, and its caption mislabels the step** (22-2).
10. **The WebAssembly page and the hardware page are merged** (21-5), which gives a wrong model of write tracking.
11. **The dataplane paragraph** (21-7): seven undefined terms and four numbers on a topic the chapter calls "the opposite goal".
