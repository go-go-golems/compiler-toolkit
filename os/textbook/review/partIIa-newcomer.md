# Newcomer review, Part II first half: Chapters 4 to 7

Reviewer: a JavaScript web programmer with a few years of shipping. I know functions, arrays, bytes, indices, hex and roughly what a compiler does. I have never studied operating systems or compilers. To refresh Part I, I skimmed Chapters 0 to 3 as the brief says: for each one, its opening paragraph, its headings, every sentence with a bold term, and its Key points. Then I read Chapters 4, 5, 6 and 7 straight through. I looked at every figure PNG, every walkthrough frame and every listed sketch frame at the point where the text sends me to it.

Method notes:
- I checked every count and claim I could against the chapter's own listings, tables and frames. The results are in a "Counts and claims checked" list for each chapter. A disagreement that would block or mislead a newcomer is also a finding.
- Low findings are capped at ten for the whole part, as the brief says. Smaller nits appear only in the count logs and the term inventory.
- **Totals: 2 high, 13 medium, 10 low.**

---

## Chapter 4: Processes and isolation without an MMU

### 4-1. §4.3: guard pages depend on virtual memory, which the book has not taught yet
- **Quote:** "a page of virtual address space that is reserved but not accessible"; "the operating system delivers the fault to the engine as a signal"; "having used 114 MB of real memory: the address space ran out".
- **Category:** order (used before it is explained) / assumes-background. **Severity: high.**
- **Student:** All Part I gave me about the MMU is one sentence: it "translates every address a program uses through tables that only the kernel can change". Nothing told me that an address can exist with no memory behind it, that permissions are set page by page, or that *reserving* address space is not the same as *using* memory. So I could not follow how every instance can "reserve" 8 GiB while the whole experiment used 114 MB, or why it was address space, not memory, that stopped V8 at 13,053 instances. My first guess was "reserve = allocate", which gives 13,053 × 8 GiB ≈ 100 TiB of memory, an impossible figure next to 114 MB. "Signal", `SIGSEGV`, `mmap`, `mprotect`, `PROT_NONE` and `8ull << 30` are never glossed. The concepts I was missing (page table, permission flags, page fault) are defined in §7.5. §7.6 even points back here ("for the guard regions of §4.3"), three chapters after I needed them. This section delivers one of the chapter's Key points ("pay in address space instead: V8 runs out after about 13,000 memories"), and I could not explain that point to someone else.
- **Fix:** Before the guard-page definition, add three or four sentences:
  - A 64-bit process has far more addresses (2^47) than the machine has memory.
  - The kernel can reserve a range of addresses with no memory and no permission behind it. Memory is attached only to the pages that are made accessible (`mmap` reserves a range, `mprotect` changes a page's permissions).
  - Touching an inaccessible page makes the processor fault, Linux hands that fault to the program as a signal (`SIGSEGV`), and the engine catches it.

  Then add "(page tables and faults in full: §7.5)".

### 4-2. §4.2: software fault isolation is explained without one worked address
- **Quote:** "it extracts the high bits of the target address, compares them with the region's"; "it clears the high bits of the address and sets them to the region's".
- **Category:** difficulty-jump / figure-or-code. **Severity: medium.**
- **Student:** "The region's high bits" only makes sense if a region is an aligned block whose size is a power of two, so that all its addresses share their top bits. The text never says this. I pictured a region like §4.6's [272, 527], and that region has no "high bits" of its own. Then comes "Both leave loads alone by default, so a module can read but not write outside its region", and I wondered why that is acceptable. The text doesn't say until §4.5 raises secrets, and even there it doesn't connect back.
- **Fix:** Add one example. The region 0x2000_0000 to 0x2FFF_FFFF: every address in it starts with hex 2. A wild store to 0x3ABC_1234: segment matching sees 3 ≠ 2 and traps; sandboxing replaces the 3 with a 2 and writes 0x2ABC_1234, inside the region. Then add a clause: "loads were left alone because the goal was to keep the host from being corrupted, not to keep its data secret (§4.5)."

### 4-3. §4.2: Native Client, and WebAssembly's checked "table"
- **Quote:** "used the x86 segment registers to confine every load and store"; "every indirect jump to be preceded by an `and`"; "indirect calls through a table that the engine checks".
- **Category:** assumes-background / undefined-term. **Severity: medium.**
- **Student:**
  - I don't know what a segment register is or what makes a jump "indirect".
  - I don't see why landing "in the middle of an instruction" is dangerous. That x86 instructions vary in length is never stated.
  - The WebAssembly column says "indirect calls checked against a table". Part I's subset was "32-bit integers, one memory and functions", so I have never seen a table or `call_indirect`, and I cannot tell what is being checked against what.
  - SPEC2000 and SPEC CPU (§4.3) are unexplained names.
- **Fix:** Add a gloss for each term:
  - Indirect jump: a jump whose target is computed at run time, like calling a function pointer.
  - Mid-instruction jumps: one clause saying x86 instructions are 1 to 15 bytes long, so a jump into the middle of one decodes different instructions.
  - Tables: one sentence, such as "A WebAssembly table is a list of functions; `call_indirect` calls entry *i* after the engine checks that *i* is in range and that the function's type matches."
  - SPEC: "SPEC, a standard suite of CPU benchmarks".

### 4-4. §4.4: the `oob` row breaks the relation the text says every row obeys
- **Quote:** "Every row obeys the same relation, checked = unchecked + 5 loads + 7 stores"; the row "oob | none | 0 | 0 | 4, trapped | 8, trapped | 8, done".
- **Category:** confusing or contradictory / number-noise. **Severity: medium.**
- **Student:** I checked the rows:
  - hello: 80 + 5·7 = 115 and 80 + 2·7 = 94. ✓
  - total: 58 → 73 and 64. ✓
  - sort: 534 + 170 + 147 = 851 and 534 + 68 + 84 = 686. ✓
  - oob: it lists 0 loads, so the relation predicts 4 and 4. The table has 8 and 8. If I count the one attempted load, I get 9 and 6, still not 8.

  The text also says `oob` "loads from address 65,536", so "loads 0" looked like a typo. I worked out the cause from the walkthrough of behaviours. Checked, the program traps at `unreachable` before its load. Masked, it runs the load, `putc` and `end`.
- **Fix:** Write "every row that ends normally obeys …" and print `oob`'s loads as "1 (traps)". Or add one sentence: "oob is the exception: its one load never completes, so the extra steps are the check's four instructions and `unreachable` (checked), or the masked load, its `putc` and the final `end` (masked)."

### 4-5. §4.5: the Spectre attack needs caches, cache lines and timing, and none is explained
- **Quote:** "data the wrong path loaded stays in the cache"; "uses it to choose which line of `array2` to load"; "The architectural result is discarded"; "the attacker finds which by timing loads of every line".
- **Category:** assumes-background / undefined-term. **Severity: medium.**
- **Student:**
  - To me "cache" means a memo table in JavaScript, not a small, fast processor memory divided into lines.
  - I did not know that a load from a cached line is measurably faster. That fact is the whole attack, and only the word "timing" hints at it.
  - "Architectural", as opposed to speculative, is never defined. Neither is "predict the branch as taken": is "taken" the if-body running, or the jump over it?
  - I guessed that `* 4096` gives each byte value its own line, but the text doesn't say so.
  - The attack is never called Spectre in the body. Only the Further reading uses the name, and the name is what I would search for.
- **Fix:** Before the attack, add: "A processor keeps recently used memory in a cache, a small fast memory divided into lines of 64 bytes. A load from a cached line takes nanoseconds, a load from memory about a hundred times longer, so a program can tell which lines are cached by timing its loads." Then add three short pieces: "architectural: what the instruction set says happened, as opposed to what the processor did on a guess"; "multiplying by 4096 puts each possible byte value on a different line"; and "This is Spectre, variant 1."

### 4-6. §4.6: zombie and status 255 appear before §4.7 defines them
- **Quote:** the Try it's "it is a zombie with status 255"; the table's "trapped, status 255".
- **Category:** order. **Severity: medium.**
- **Student:** At §4.6 I had not yet met exit statuses, zombies or a process table, so 255 looked like a trap code. All three are explained a section later: "one that traps or runs out of fuel with 255", and "An ended process becomes a *zombie*".
- **Fix:** In the table add "(a process that traps ends with status 255, §4.7)". In the Try it, either drop "zombie" or move the Try it after §4.7.

### 4-7. §4.7: bytes copied now include data segments, which Chapter 3 excluded
- **Quote:** "bytes copied in: the name, then the data segment `child `"; "copies 27 bytes: the parent's own five-byte data segment, then 11 for each child".
- **Category:** confusing or contradictory. **Severity: medium.**
- **Student:** Chapter 3's bold definition says a byte copied moves by copy-in or copy-out "while the kernel carries out a system call", and that "The loader's copy of data segments is not counted". Here the data segments are counted. That includes the parent's, which is written before its `_start` runs, and the same 6 bytes appear in the instance layout, where instantiation writes them, not a system call. I could not tell whether the unit had changed or whether `proc4` is a special case.
- **Fix:** Either drop data segments from the count (27 becomes 10), or say it outright: "Unlike Chapter 3, this kernel counts the data segments it writes into a new process, because building the child is part of the cost of spawn."

### 4-8. §4.1 and §4.4: WAT and the listing vocabulary are never glossed (low)
- **Quote:** "It works on the book's WAT, in the flat form of one instruction per line"; `add('local.tee $sfi_a');`.
- **Category:** undefined-term. **Severity: low.**
- **Student:** WAT is never expanded. I guessed "WebAssembly Text" from `lib/wat.js`. None of these is glossed, and my Part I skim taught only `local.get` and `local.set`:
  - `local.tee`
  - `global.get` and `global.set`
  - `(mut i32)`
  - `i32.gt_u`
  - `memarg`, in `pad + op + memarg + close`

  I guessed that `tee` means "set the local and keep the value" from the Unix command of the same name, which I happen to know.
- **Fix:** Add three glosses:
  - "WAT, WebAssembly's text format, which `lib/wat.js` assembles".
  - "`local.tee` sets a local and leaves the value on the stack; `global.get`/`set` read and write a global, and `(mut i32)` declares a writable one".
  - "`memarg` is the offset written in the instruction".

### 4-9. §4.2: one technique, three names, and a fourth meaning for "sandbox" (low)
- **Quote:** "*Sandboxing* inserts two"; "A **sandbox** is the region a piece of untrusted code is confined to".
- **Category:** confusing or contradictory. **Severity: low.**
- **Student:** "Sandboxing" names Wahbe's masking technique. "Sandbox" names the confined region together with whatever confines it, which can be checking instead. The same technique is then "masking" in the Careful and the Key points, and "mask mode" in §4.4. And §4.1's console input is the string `'sandbox'`. I stopped to work out whether a region guarded by checks is a sandbox (yes) even though it does no sandboxing (no).
- **Fix:** After the Wahbe paragraph, add: "Wahbe calls the masking technique *sandboxing*; this book calls it masking and keeps *sandbox* for the confined region."

### Counts and claims checked (Chapter 4)
- **§4.1:** "abdnosx" and "ceoprss" are the sorted letters of "sandbox" and "process". ✓
- **§4.2:** 205 µs / 1.1 µs = 186. "Two hundred times" is generous, but acceptable.
- **§4.3 arithmetic:** (2^32−1) + (2^32−1) = 8,589,934,590 ✓. One page is 1/131,072 of 8 GiB ✓. 2^47 / 2^33 = 16,384 ✓. 128 TiB / 13,053 ≈ 10.04 GiB per memory ✓.
- **§4.3, "whatever the program computes, the address lands somewhere in the reservation":** this holds for the *first* byte of an access only. A 4-byte load at the largest effective address ends at 2^33 + 1, two bytes past the 8 GiB. The ~10 GiB that V8 actually reserves suggests engines leave extra room, so the text should say so.
- **Figure 4.2:** seven inserted lines ✓. Instructions per byte go from 12 to 17 ✓ (I counted lines 2 to 13 of the input and the five that execute in a passing check). 12n + 8 + 5(n + 1) = 17n + 13 ✓. 14n + 10 masked ✓. The limit of 65,535 = 65,536 − 1 ✓.
- **§4.4 table:** the hello, total and sort rows obey the relation, and the percentages 44, 26 and 59 are right. The `oob` row does not obey it (finding 4-4).
- **§4.4, "the same eight lines":** the `boundsChecks` listing has nine lines. It is eight only if the `export const …` line is not counted.
- **§4.6:** regions start at 272 and 544 ✓. In mode base, 512 stores, 256 of them outside the region ✓. In mode check, the trap is at the 257th store ✓. Per-access costs are 7/9, 4/6 and 2/4 ✓. ⌊1,048,576 / 272⌋ = 3,855 ✓. 2^32 / 272 ≈ 15.8 million ✓.
- **§4.7 log against the `parent` listing:**
  - The spawns at clock 2 and 6 and the waits at 9 and 99 match the listing ✓.
  - 25 parent steps + 2 × 87 child steps = 199 ✓. The console's "32" ✓.
  - 27 bytes = 5 + 2 × 11 ✓ (but see 4-7).
  - The per-process crossings sum: 8 + 12 + 12 = 32 ✓. The parent's 8 = `_start` + 2 spawns + 2 waits + 3 `putc` ✓.
  - **The child's 12 I could not reconstruct:** `_start`, `getpid`, 8 `putc` for "child 3\n" and `exit` make 11. The child's source is not shown.
- **"pid 1 … has no parent, so the kernel collects it":** the process-table sketch shows its PARENT as `kernel`.
- **Sketch frames:**
  - At step 19, the bounds sketch sits at line 2 of the second trip ✓ (2 + 17). Its listing stops at line 21 and cuts off the two final `end`s that Figure 4.2 shows.
  - The process-table sketch counts "event 0 of 13" against the text's 8-row log. The log is condensed, but the text doesn't say so.

---

## Chapter 5: Control as data: threads, coroutines and continuations

### 5-1. §5.1: "thread" and "thread of control" are defined by the same three things
- **Quote:** §5.1 "A **thread** is a thread of control together with that state, kept so that it can be stopped and continued: a stack of frames, the position of the next instruction, and the values in use". §4.1 "A **thread of control** is one sequence of instruction executions: at each moment a position in the code, the chain of calls that led there, and the values those calls are working on."
- **Category:** confusing or contradictory. **Severity: medium.**
- **Student:**
  - The "state" a thread adds (frames, next instruction, values) is exactly what Chapter 4 already put inside "thread of control".
  - §5.1 then says "Chapter 4 called the sequence of instructions … its thread of control", which narrows Chapter 4's definition after the fact.
  - Chapter 4's table says a Unix process has "one [thread of control]; more with threads (Chapter 5)". So is a Unix thread a *thread* or a *thread of control*?
  - The Key point "A thread is a thread of control kept as data" doesn't settle it, because §4.1 already showed `m.frames` and `m.stack` as data.
- **Fix:** Make the difference explicit in §5.1: "A thread of control is the execution itself. A thread is the record of it that a kernel or runtime keeps (frames, position, values) so that it can stop the execution and continue it later. A page's JavaScript has a thread of control, but no thread in this sense, because nothing can save it." Then edit §4.1's table to match.

### 5-2. §5.5: half of Figure 5.1 shows Asyncify, which only §5.7 explains, and the saved words are never decoded
- **Quote:** "what Binaryen's Asyncify (§5.7) saved for the same suspension in the program's own linear memory, 8 bytes per frame from address 24, and the two-word header at address 16".
- **Category:** figure-or-code / order. **Severity: medium.**
- **Student:** At §5.5 I don't know what Asyncify is, so the right half of the figure is noise. I came back to it after §5.7, and it still didn't add up:
  - §5.7 says each function writes "its locals and which call it was in".
  - `$f1` to `$f3` have "no locals", so I expected 4 bytes each, for the call index.
  - The figure shows two words for each (0, 0), and the formula is bytes = 8 + 8d.
  - Which word is the call index? What is the second word in a function with no locals? For `_start` I guessed (call index 0, `$c` = 72).

  The header I could check: 24 + 4 × 8 = 56 ✓ is "end of the saved data", and 1024 is the end of the area.
- **Fix:** Move the right panel to §5.7, or split the figure in two. Label the two words of each record ("call site", "saved value"). Add one sentence saying why a frame with no locals still costs 8 bytes.

### 5-3. §5.8: stack switching and its listing use handlers, effects and tags before §5.9 defines them
- **Quote:** "`suspend $tag` suspends the current computation up to the nearest enclosing handler for the tag"; the listing's "(block $wait (result (ref $k))".
- **Category:** order / difficulty-jump. **Severity: medium.**
- **Student:** A single sentence introduces seven things: `cont`, `cont.new`, `suspend`, tags, handlers, `resume … (on $tag $label)` and `switch`. The listing then adds `ref` types, `$k`, `$ct` and `$guest`. "Handler", and "effect" (in the listing's first comment), are defined in §5.9, after this. Part I's subset had only `i32`, so "reference type" is new too. I could not read the listing. What is `$k` as opposed to `$ct`, and why does a block have a continuation as its result?
- **Fix:** Move the stack-switching paragraph and its listing into §5.9, after the effect-handler definition, and annotate the listing: "`$ct`: the type of the guest's continuation; `on $getc $wait`: if the guest suspends with `$getc`, leave block `$wait` carrying the guest's continuation, of type `$k`."

### 5-4. §5.7: the Asyncify walk-through leaves out one of its own counted calls (low)
- **Quote:** "skips forward, without executing anything, to the call it was in"; "the four control calls (start and stop unwinding, start and stop rewinding)".
- **Category:** confusing or contradictory. **Severity: low.**
- **Student:** The mechanism paragraph never mentions `asyncify_stop_unwind`, but the crossing count includes it. I guessed that the host calls it after `_start` returns. "Without executing anything" contradicts the table's 65 extra steps per frame. I take it to mean "without re-executing the program's own code".
- **Fix:** Add "When `_start` returns, the host calls `asyncify_stop_unwind` and keeps the save area." Replace "without executing anything" with "running only the code the pass added".

### 5-5. §5.5: a 65,536-byte page becomes a 131,340-byte snapshot (low)
- **Quote:** "is 131,340 bytes, because it includes the program's page of linear memory".
- **Category:** number-noise. **Severity: low.**
- **Student:** I expected about 65,800 bytes. 131,340 = 2 × 65,536 + 268, because JSON writes each zero byte as `0,`, two characters. I had to work that out myself.
- **Fix:** Add "(two characters per byte: JSON writes the page as a list of numbers)".

### Counts and claims checked (Chapter 5)
- **§5.5:** 104 = 'h' and 72 = 'H' ✓. The second `resume` fails ✓, as one-shot requires.
- **Two tickers:** 14 crossings = 2 × (`_start` + 3 `putc` + 3 `yield`) ✓. 7 switches = 8 runs ✓.
- **Mix table:**
  - I reproduced the console "azaaaazHzI!" by hand from the arrival times and the sleep lengths ✓ (5 a's, 3 z's).
  - 619 = 173 + 446 ✓. 1,183 = 173 + 1,010 ✓.
  - 9 switches ✓, by listing the runs: upper, ticker, dozer, ticker, dozer, upper, dozer, upper, dozer, upper. The blocking policy's 2 switches ✓.
- **greedy:** 16,010 = 8 × 2,000 + 10 (the same 8n + 10 as Chapter 6's job) ✓. 16,029 − 100 = 15,929 ✓.
- **§5.7 costs:**
  - 108 + 65d at d = 1, 2, 4, 8 gives 173, 238, 368, 628 ✓. Bytes = 8 + 8d ✓.
  - Figure 5.1's 32 bytes = 8 + 8 × 3 ✓, and its header value 56 ✓.
  - The six extra crossings = 4 control calls + the second `_start` + the second import call ✓.
  - 505 / 104 ≈ 4.9, matching "five times larger" ✓.
- **Cross-chapter:** plain `upper` taking 60 steps on "hi!" agrees with Chapter 4's 149 steps on "Hi, os-0!", if each byte costs 14 steps, each lowercase letter 5 more, plus 8 overall ✓.

---

## Chapter 6: Preemption and scheduling

### 6-1. §6.8: "add to the workload" changes the workload
- **Quote:** "Add to the workload a process H that never ends, give it the highest weight, 300"; "A, of weight 100, and C, of weight 200, are runnable from step 0".
- **Category:** confusing or contradictory. **Severity: medium.**
- **Student:** "The workload" was defined in §6.4: A and B weigh 100, C (interactive, sleeping) weighs 300, and D weighs 200 and arrives at step 400. Adding H at weight 300 to *that* workload ties H with C. The priority module takes "the first entry with the largest weight", and equal weights take turns, so it would alternate H and C, and C would not starve. Then the text gives C a weight of 200, makes it runnable from step 0, and drops B and D. The sketch confirms that this is a different, three-process workload (A w100, H w300, C w200). Its name, "hogged", appears only in the Try it URL and the Exercise.
- **Fix:** Write "A second workload, *hogged*: two jobs, A (weight 100) and C (weight 200), runnable from step 0, and H, of weight 300, which never ends."

### 6-2. §6.2 and §6.6: "pass" and "fuel" each mean two things in this chapter (low)
- **Quote:** §6.6 "Each process has a stride, a large constant divided by its weight, and a pass"; §6.2 "The unit is one check, which counts a loop iteration or a call".
- **Category:** confusing or contradictory. **Severity: low.**
- **Student:** Earlier in this chapter "the pass" means `meter`, the compiler pass, as in Chapters 2 and 4. Stride's "pass" is a per-process counter. "Fuel" means steps in §6.1 (`m.refuel`), checks in §6.2 (`$fuel`, "a slice of 1,000 checks"), and steps again for a policy's fuel in §6.7. Each time I had to reread to see which unit a number was in.
- **Fix:** In §6.6, write "a *pass* (Waldspurger's name; nothing to do with a compiler pass)". In §6.2, write "`$fuel` counts checks, not steps; the teaching machine's fuel counts steps."

### 6-3. §6.6 and §6.7: the Linux aside is full of unexplained jargon (low)
- **Quote:** "keeps runnable threads in a red-black tree, so that finding the smallest costs O(log n)"; "runs the one with the earliest virtual deadline"; "a scheduler class whose decisions are made by BPF programs".
- **Category:** undefined-term / assumes-background. **Severity: low.**
- **Student:** I half know red-black trees and O(log n). I don't know "lag", "virtual deadline", "scheduler class", "dispatch queues" or "SysRq-S". "Task" appears here for the first time and seems to mean a thread. Chapter 2 said eBPF; this chapter says BPF. These paragraphs are skippable, but nothing tells me that, so I read them as required.
- **Fix:** Add one-clause glosses ("task, Linux's word for a thread"; "BPF, the eBPF of §2.2"; "a scheduler class, one of Linux's pluggable schedulers"; "virtual deadline, when the task would next get the processor if every task were served exactly fairly"), or mark the paragraph as an aside.

### Counts and claims checked (Chapter 6)
- **Figure 6.1:** A gets six full 50-step slices by step 600, then 30 more steps: 330 = 8 × 40 + 10 ✓. It finishes at step 680 ✓.
- **§6.2 listing:** 10 instructions ✓. A check that doesn't fire runs 7 of them ✓. A check that fires adds `call`, `global.set` and `end`: 3 more ✓.
- **Figure 6.2's caption, "19 lines in, 41 out":** the figure draws 20 input lines, because `(param …)` sits on a line of its own. 41 = 19 + 20 + 2 only if `(func …)` and `(param …)` count as one line.
- **Overhead table:** every row obeys after = before + 7 × checks ✓ (136, 226, 1,921, 93, 1,524, 3,182). `fib(10)` makes 177 calls ✓. The percentages are right, and so is the Key point's 52% to 88% ✓.
- **§6.3:** `sum(100)` with a slice of 10 checks makes 102 checks, so 10 calls of `os.preempt` and 11 slices ✓.
- **§6.4:** A = 1,210 and B = 810 ✓. C's work = 2,472 − 2,350 = 122 steps ≈ six answers of "about 20" ✓.
- **Figure 6.3 means:**
  - Round-robin: 1,931 ✓. Priority: 1,568 ✓. MLFQ: 1,727 ✓.
  - Lottery: 1,693.5, printed as 1,694 ✓. Stride: 1,580.5, printed as 1,581 ✓.
  - D's 368 = 330 + 38 ✓.
- **Figure 6.4:** √(n/4) is the binomial standard deviation at p = ½ ✓.
- **Priority policy, 19n − 9:** I derived it from the listing: 4 setup steps, 19 per entry from 1 to n − 1, a final test of 4, then `local.get` and `end` ✓. The hogged sketch's "answered 2 in 54 steps", for weights 100, 200, 300, equals 48 plus 3 for each of the two `if`s that are taken ✓. Stride at n = 3 costs 87 ✓.
- **§6.8 table:** on every row, finishing step = 2,472 + steps spent choosing ✓, and the per-decision averages are right ✓.
- **§6.7's "exactly the 57 decisions" against §6.8's 61 and 62:** the clause "With the policy's steps not charged to the clock" explains the difference, but the reader has to connect the two.
- **"unloads it at step 1,297, when A has waited 1,010 steps behind two long slices and the decisions between them":** two 200-step slices plus three stride decisions (about 87 steps each) make about 660 steps. I can't reach 1,010 from what is shown.
- **Hogged sketch:** unloaded at step 1,091 = 591 policy steps + 500 steps of H ✓.

---

## Chapter 7: Memory management

### 7-1. §7.7: Figure 7.4, the only drawing of a translation, contradicts its caption and its own arithmetic
- **Quote:** in the figure, "255 0x00000000 not present" and "0x000000 | 0x0010 = 0x020010". The caption: "Entry 255 of the process's table, in frame 0, holds 0x00020003: frame 2, present and writable."
- **Category:** figure-or-code / confusing or contradictory. **Severity: high.**
- **Student:** This was my first look at a page-table translation, and I studied it closely:
  - The entry the arrow goes through reads 0x00000000, not present, yet the arrow continues on to frame 2.
  - The result box says 0x000000 OR 0x0010 = 0x020010, which is false: the result is 0x000010.
  - The caption says the entry holds 0x00020003.

  I could not tell whether the figure shows the entry before or after the fault, or whether a not-present entry still translates. The sketch frame (`mmu`, step 2) is correct: "page fault: the kernel fixed the entry … physical 0x020010 (frame 2)". The figure's ellipsis also says "252 entries" between entries 2 and 254. There are 251.
- **Fix:** Redraw entry 255 as 0x00020003, "frame 2, present, writable" (or show both states, 0 before the fault and 0x00020003 after it). Make the box read "0x020000 | 0x0010 = 0x020010", and the ellipsis "251 entries".

### 7-2. §7.5: the first page table in the book is a three-level hardware tree, with no figure
- **Quote:** "On RISC-V's Sv39, which xv6 uses, a virtual address has 39 bits: three 9-bit indices, one for each level of a tree of tables of 512 entries".
- **Category:** difficulty-jump / assumes-background. **Severity: medium.**
- **Student:** This is where the book defines a page table. The very next sentence is a three-level tree with 44-bit page numbers and a `satp` register, and there is no figure. RISC-V and xv6 are never introduced; I guessed that xv6 is a teaching OS. I couldn't picture "a tree of tables", and "The tree saves space" is asserted, never shown. The chapter's own MMU (§7.7) has one level, so nothing later needs the tree. And the only drawn translation, Figure 7.4, is wrong (7-1).
- **Fix:** Open with a one-level table in the book's own numbers (the corrected Figure 7.4, or a small version of it). Then give Sv39 as the hardware's refinement, with numbers: "a process with two pages far apart needs a root and two tables at each lower level, five tables of 4 KiB, where one flat table for 2^27 pages would take 1 GiB." Add "xv6, a small teaching version of Unix for RISC-V".

### 7-3. §7.8: Walkthrough 7.1 leaves out the parent's exit, and the text gives the writes in the wrong order
- **Quote:** the fourth frame's "the child's write to page 2 faulted too, but frame 3 had one reference left"; the text's "The child then writes `x` into page 2, the parent writes `y` into page 3".
- **Category:** figure-or-code. **Severity: medium.**
- **Student:** The text lists the child's write first, but the walkthrough shows the parent's first (frame 3). Between frames 3 and 4, three things change and no frame shows or explains them:
  - the parent's table becomes all "not present";
  - frame 5, holding 'y', becomes free;
  - frames 1 to 3 drop to one reference.

  So "one reference left" looked like a bug to me. Only the Exercise, three paragraphs later, explains it: "by the time it writes, the parent has ended". This is the one case where copy-on-write does not copy, so it matters.
- **Fix:** Insert a frame: "the parent prints ABCy and ends: its pages are released, frame 5 is freed, and frames 1 to 4 drop to one reference." Rewrite the sentence in run order: "The parent writes `y` into page 3, prints and ends; then the child writes `x` into page 2."

### 7-4. §7.10: the garbage-collector roots paragraph is built from undefined terms
- **Quote:** "into a slot area of the caller's frame on the shadow stack in linear memory"; "Its precise mode serves a moving collector, the Cheney collector of compiled JavaScript".
- **Category:** undefined-term / difficulty-jump. **Severity: medium.**
- **Student:** The problem itself came through: values in locals are invisible to a scan of linear memory. The solution did not, because none of these is defined:
  - shadow stack (I guessed: a stack the compiled program keeps in linear memory);
  - "precise mode" (as opposed to what? "conservative" appears only in the Further reading);
  - moving collector;
  - Cheney collector;
  - root stack "between two globals".

  Boehm and MicroPython are unexplained names.
- **Fix:** Add: "A *conservative* collector treats any word that looks like a pointer as one, and never moves objects. A *precise* collector knows exactly which words are pointers, so it may move objects and update the pointers. A *shadow stack* is a stack the compiled program keeps in its own linear memory." Either drop "Cheney" or gloss it ("which copies the live objects into a fresh half of the heap").

### 7-5. §7.4 to §7.10: "frame" and "cache" each change meaning (low)
- **Quote:** "Each frame shows the page tables of parent and child, pages 0 to 3, the frames they point to".
- **Category:** confusing or contradictory. **Severity: low.**
- **Student:** After Chapter 5, "frame" meant a call frame to me (`m.snapshot().frames`). §7.5 makes it a frame of physical memory, and §7.10 uses it for a call frame again ("the caller's frame on the shadow stack"). The walkthrough caption uses it for a walkthrough frame and a memory frame in one sentence. "Cache" is a processor cache in §4.5, a slab allocator's pool of objects in §7.4, and the TLB ("a small cache") in §7.5.
- **Fix:** Call the walkthrough's frames "steps", and say "physical frame" when the term first appears in §7.7 and §7.8. In §7.4, write "an object cache (a pool of free objects, not a processor cache)".

### 7-6. §7.4: "power-of-two address" is wrong if read literally, and there is no buddy example (low)
- **Quote:** "keeps every block at a power-of-two size and a power-of-two address".
- **Category:** confusing or contradictory. **Severity: low.**
- **Student:** I read "power-of-two address" literally: 64, 128, 256. Then a ⊕ s with a = 64 and s = 32 gives 96, which is not a power of two. The phrase must mean "an address that is a multiple of its size". There is no worked split or merge.
- **Fix:** Write "at an address that is a multiple of its size", and add "e.g., the 32-byte buddies at 64 and 96: 64 ⊕ 32 = 96 and 96 ⊕ 32 = 64; merged, they are the 64-byte block at 64."

### 7-7. §7.3 and §7.4: in the allocator sketch a step is not an operation (low)
- **Quote:** "allocators&allocator=firstfit&step=173) at operation 692"; the earlier Try it's "step to operation 600".
- **Category:** figure-or-code. **Severity: low.**
- **Student:** The first Try it says "step to operation 600", so I assumed a step is an operation. The second link uses step=173 and lands on operation 692, so I don't know how to reach operation 600. The sketch's colour key ("mid-grey: freed, light: rounding") also differs from Figure 7.2's ("grey the bytes an allocator added by rounding up") for what looks like the same heap map.
- **Fix:** Say what one step of this sketch is, or make a step one operation. Use one colour key for both the figure and the sketch.

### 7-8. §7.1, §7.7 and §7.9: who runs the allocator, and `os.alloc` used before it is defined (low)
- **Quote:** §7.1 "the guest's own allocator, compiled into the module, carves the pages into blocks", followed by "They run in the kernel, over a region of a guest's memory"; §7.7 "`list` builds a linked list of 100 nodes from `os.alloc`".
- **Category:** motivation / order. **Severity: low.**
- **Student:** In JavaScript the engine allocates. §7.1 first tells me that the guest's allocator is compiled into the module, then that this chapter's allocators run in the kernel. Why would a kernel allocate inside a guest's memory? The answer, the `os.alloc` and `os.free` system calls over a virtual heap at 0x800000, arrives in §7.9. By then `os.alloc` has already been used in §7.7.
- **Fix:** Add one sentence to §7.1: "So that the kernel can measure them, and later place their blocks in pages, this chapter's allocators run in the kernel, behind two system calls, `os.alloc(n)` and `os.free(a)` (§7.9)."

### Counts and claims checked (Chapter 7)
- **§7.3 and §7.4 tables:**
  - bump: 144,920 / 61,232 = 2.37, so 137% over ✓.
  - first fit: 62,976, 2.8% over ✓. Best fit: 62,680, 2.4% over ✓.
  - size classes: 104,096, 70% over ✓. Buddy system: 90,112, 47% over ✓.
  - slabs: 94,208 (= 23 × 4,096), 54% over ✓.
  - Page counts ✓.
- **Fragmentation examples:** 1,500 → 2,048 wastes 548 ✓. 100 × 24 = 2,400 ✓. The workload has eleven distinct sizes ✓ (24, 32, 48, 72, 96, 136, 264, 520, 1,500, 2,900, 4,096).
- **Slabs:** the tail wastes at most 1/n, and 12.5% = 1/8 ✓.
- **Sv39 and `sparse`:** 3 × 9 + 12 = 39 ✓. 0xFF0010 lies in page 255, so the memory needs 256 pages = 16,777,216 bytes ✓. The 1 KiB table = 256 × 4 ✓.
- **MMU listing:** 27 instructions ✓, matching Figure 7.3. But "first ten … next nine … last seven" adds up to 26: the `end` (instruction 20) isn't counted, so the "nine" should be ten.
- **Translation costs:**
  - A one-byte load costs `call` + 15 + 7 + `end` = 24 ✓.
  - hello: 80 + 7 × 24 = 248 ✓. total: 58 + 3 × 30 = 148 ✓.
  - sparse: 15 + 2 × 27 + 2 × 24 + 2 × 5 = 127 ✓.
  - list: 3,213 → 16,218 is consistent with 200 four-byte loads, 200 four-byte stores, their offsets and one fault ✓. 16,218 / 3,213 ≈ 5.05, matching "five times slower" ✓.
- **TLB columns:** hello: 248 − 6 × 10 + 14 = 202 ✓. sparse: 127 + 4 × 14 = 183 ✓.
- **Copy-on-write:** 65,536 bytes copied with 5 frames at most, against 262,144 and 8 frames for the eager fork ✓. `forker` makes 14 accesses (9 by the parent, 5 by the child), and access 10 is the child's write ✓. `touch(8, 2)`: 131,072 bytes and 10 frames = 8 + k ✓.
- **Units:** §7.6 says "16 GB" for memory64 on the web, where the book uses GiB everywhere else.
- **Key point "24 to 33 steps per access":** this leaves out the +2 for a static offset (up to 35).

---

## Progression across Part IIa (and what it assumes from Part I)

### Chapter 4, against Part I
- **What it assumes that Part I did not establish:**
  - **Virtual memory:** pages with permissions, reserving addresses without memory, faults delivered as signals (§4.3). First defined in §7.5 (finding 4-1).
  - **Processor caches and speculation** (§4.5). Never defined (finding 4-5).
  - **WebAssembly beyond the subset Part I announced.** Part I said its programs use "32-bit integers, one memory and functions", and that "In Part I imports are always functions". Chapter 4 goes beyond that without announcing it:
    - mutable globals with `global.get`/`global.set` (§4.4);
    - offsets written in instructions (§4.3);
    - tables and indirect calls (§4.2);
    - a memory imported and shared by several instances (§4.6).
  - **WAT and `local.tee`** (finding 4-8).
  - **Fuel.** It is used ("runs out of fuel with 255") with only Chapter 1's Key-point mention behind it. The bold definition comes in §6.1, and the glossary has no entry for "fuel" at all.
  - **A step-counting rule.** A false `if` with no `else` skips its `end` (Figure 4.2: "a check that passes skips the `unreachable` and its `end`"; §6.2: "the `if` jumps past its `end`"). Chapter 1's definition of a step, as I remember it, counts every executed marker but doesn't say whether that `end` executes. I needed the rule to verify 17n + 13 and Chapter 6's "7 steps".
- **What it re-explains or contradicts:**
  - It refines Chapter 1's process, as Chapter 1 promised ✓.
  - It contradicts Chapter 3's byte copied (finding 4-7).
  - Chapter 1's Key point says "the MMU's job is done by bounds checks (Chapter 4)". Chapter 4 shows that bounds checks do the *protection* part. Chapter 7 §7.6 shows that *translation* is what is still missing. One sentence in §4.1 or §7.6 should reconcile the two.
- **Difficulty jump:** Chapter 3 ends on the Component Model and PatchOS's broker, and Chapter 4 opens gently, with two concrete `Machine`s. The jump is inside the chapter: §4.2 and §4.3 (SFI's history, x86 details, Unix APIs) are the steepest stretch of Part IIa.
- **What belongs elsewhere:** a short virtual-memory primer belongs before §4.3. Alternatively, the 13,053-instance experiment could move to §7.6, which already points back to it.

### Chapter 5, against Chapter 4
- **What it assumes:** JavaScript's async functions, promises, generators and closures, which is fine for this reader and the chapter's best asset. Also, unexplained: stack pointer, Mach, kernel stack, Binaryen, `-O1`, reference types, and the "phases" of WebAssembly standardization.
- **What it re-explains or contradicts:**
  - "Thread" against "thread of control" (finding 5-1).
  - It delivers on Chapter 4's closing promise. The flaw that "a child runs inside its parent's call of wait" is fixed by suspension, and Exercise 4.8's "the subject of Chapter 5" is honoured ✓.
- **Difficulty jump:** Chapter 4 ends on Workers and memory-safety research. §5.1 to §5.3 are easier than the middle of Chapter 4. The jump is §5.8 (finding 5-3).
- **What belongs elsewhere:** the stack-switching syntax, after §5.9's effect-handler definition.

### Chapter 6, against Chapter 5
- **What it assumes:**
  - Chapter 2's eBPF, here called BPF without comment.
  - "Task".
  - Big-O and red-black trees, and a standard deviation in Figure 6.4.
- **What it re-explains or contradicts:**
  - Chapter 1 named preemption in italics; Chapter 6 defines it in bold, consistently ✓.
  - Fuel is re-defined in bold here, though it is missing from `glossary/06-scheduling.js`.
  - §6.1 reuses §5.5's one-shot continuation for a new purpose, and §6.3 recaps §5.7 and §5.8. Both are good re-explanations.
- **Difficulty jump:** none. Chapter 5 ends on `greedy` starving `upper`, and Chapter 6 opens by fixing that.
- **What belongs elsewhere:** §6.5's response-time bound depends on "A slice also ends when another process arrives or wakes up", which is stated only in §6.8. That sentence belongs in §6.1 or §6.5.

### Chapter 7, against Chapter 6
- **What it assumes:** Chapter 4's one-sentence fork/exec ✓, and Chapter 1's point that a fault can be resumed ✓ (§7.5's page fault is consistent with it). New and unexplained: xv6, RISC-V, the shadow stack, and conservative, precise and moving collectors.
- **What it re-explains or contradicts:**
  - **"Bytes copied" gains a third meaning.** Chapter 3 counts only system-call copy-in and copy-out. Chapter 4 adds data segments. Chapter 7 adds pages copied by the fault handler (65,536 per copy-on-write fault). The book should say once that the unit now covers any byte the kernel copies on a process's behalf.
  - **"Page" has two sizes:** 4,096 bytes in §7.5 (RISC-V) and 65,536 bytes in §7.7 ("the book's page size"), two sections apart.
  - **"Frame"** changes meaning between Chapters 5 and 7 (finding 7-5).
  - **§7.6 points back to §4.3's guard regions.** That is the explanation Chapter 4 needed.
- **Difficulty jump:** Chapter 6 ends at its frontiers (Rocq, cgroups, Shenango). Chapter 7 restarts gently, with allocators. The jumps are §7.5 and §7.10.
- **What belongs elsewhere:**
  - A primer on page tables and permissions belongs before §4.3.
  - The details of `keepGcRoots` belong in Chapter 13 (language), or after a definition of the shadow stack.
  - §4.9's memory tagging and §7.11's repeat each other; the repetition is harmless, because §7.11 points back.

---

## Term inventory

"Defined" names the place a newcomer is actually told what the term means. "Never" means no such place in Chapters 0 to 7 as I read them, with Part I as I skimmed it. "Inline" means explained in passing, not in bold.

### Chapter 4
| term or notation | first used | defined |
|---|---|---|
| MMU, address space | Ch4 opening | Ch1 §1.2 (one sentence) |
| isolation domain | Ch4 opening | §4.1 (bold) |
| thread of control | Ch4 opening | §4.1 (bold); overlaps with §5.1 |
| `m.frames`, `m.stack`, `Machine`, `decode`, `wat`, `makeConsole`, `P4.*` | §4.1 code | `m` never named as a `Machine`; `P4` only in the §4.10 listing |
| OSTEP | §4.1 | never expanded (authors given in Further reading) |
| Unix pipe | §4.2 | never |
| software fault isolation (SFI) | §4.2 | §4.2 (bold) |
| segment matching, sandboxing (technique), masking | §4.2 | §4.2 (italic); three names for one technique |
| sandbox | §4.1 (as a string); §4.2 | §4.2 (bold) |
| high bits of an address | §4.2 | never (no example) |
| segment registers | §4.2 | never |
| 32-byte bundle | §4.2 | inline |
| indirect jump, indirect call, table | §4.2 | never |
| SPEC2000, SPEC CPU | §4.2, §4.3 | never |
| wild address | §4.2 table | never (guessable) |
| bounds check | Ch4 opening | §4.3 (bold) |
| guard page | Ch4 opening | §4.3 (bold), but relies on §7.5 concepts |
| guard region | §4.3 ("V8's guard regions") | never said to be the same as guard page |
| effective address; offset in the instruction | §4.3 | inline |
| virtual address space, reserved, accessible | §4.3 | never in Ch4; §7.5 |
| signal, signal handler, `SIGSEGV` | §4.3 | never |
| `mmap`, `mprotect`, `PROT_NONE`, `8ull << 30` | §4.3 | never |
| RV32, microcontroller, register allocation | §4.3 | never |
| GiB, KiB, TiB, MB, µs | §4.2, §4.3 | assumed; MB and GiB mixed |
| WAT, flat form | §4.1 code, §4.4 | never / inline |
| E (offset plus width) | §4.4 | §4.4 (inline) |
| `local.tee`, `global.get`, `global.set`, `(mut i32)`, `i32.gt_u`, `memarg` | §4.4 | never |
| modes `check` / `mask` / `base` | §4.4, §4.6 | inline |
| `mem.check`, `tk.pass`, lifted | §4.3, §4.4 | Ch2 (Mid, passes) |
| differential testing | §4.4 | Ch2 (bold) |
| versioning a loop | §4.4 exercise | inline |
| word (4 bytes) | §4.4 exercise | never |
| speculative execution, branch prediction | §4.5 | inline (one sentence) |
| cache, cache line, "taken" | §4.5 | never |
| architectural | §4.5 | never |
| Spectre | Further reading only | never named in the body |
| site isolation (one process per site) | §4.5 | inline |
| Lunatic, Erlang, heap | §4.6 | inline / never / assumed |
| region R, `$sfi_base`, R − E, R − 1, gap | §4.6 | inline (that R must be a power of two is not stated) |
| data segment | §4.6 | Ch1 ("initial contents"), Ch3 |
| zombie | §4.6 Try it | §4.7 (italic) |
| exit status, status 255 | §4.6 table | §4.7 |
| process table | §4.6 Try it | never (implied in §4.7) |
| spawn | Ch4 opening | §4.7 (bold) |
| fork, exec | §4.7 | inline |
| pid, parent, child, states ready/waiting/reaped | §4.7 | inline, in code |
| EFAULT, ENOENT, ENOMEM, EINVAL | §4.7 | Ch3 (errors); inline in the table |
| fuel | §4.7 | Ch1 Key points; §6.1 (bold); missing from the glossary |
| Worker | §4.1 table | §4.8 (bold) |
| structured clone, transfer, `ArrayBuffer`, `SharedArrayBuffer`, `terminate()`, `worker_threads`, event loop | §4.8 | inline / assumed JavaScript |
| memory safety, buffer overflow, use of freed memory | §4.9 | never (assumed) |
| spatial / full memory safety, formal semantics, well-typed, PolyBench/C | §4.9 | never |
| memory tagging (MTE), pointer authentication | §4.9 | inline |
| verified compiler | §4.9 | never |

### Chapter 5
| term or notation | first used | defined |
|---|---|---|
| thread | §4.1 table ("more with threads") | §5.1 (bold) |
| context switch | Ch5 opening | §5.1 (bold) |
| continuation | Ch5 opening | §5.4 (bold) |
| Binaryen | Ch5 opening | never ("the Binaryen toolkit" only) |
| Asyncify | Ch5 opening, Figure 5.1 | §5.7 (bold) |
| `m.snapshot()`, labels, pc | §5.1 | Ch1 (pc); §5.5 |
| stack pointer | §5.1 | never |
| kernel thread | §5.2 | §5.2 (inline, not bold) |
| green thread | §5.2 | §5.2 (bold) |
| schedule, scheduling | §5.2 | Ch6 |
| async, `await`, promise, event loop | §5.2 | assumed JavaScript |
| task management, stack management | §5.3 | §5.3 (italic) |
| preemption | §5.3 | Ch1 (italic), §6.1 (bold) |
| callback, closure, event handler | §5.3 | assumed JavaScript |
| stack ripping | §5.3 | §5.3 (bold) |
| `(c - 97) >>> 0 < 26` | §5.3 | never explained (an unsigned range trick) |
| continuation-passing style (CPS) | §5.4 | §5.4 (bold) |
| Standard ML | §5.4 | never |
| one-shot continuation; multi-shot continuation | §5.4 | §5.4 (bold); inline |
| Mach, kernel stack | §5.4 | never |
| `Machine.SUSPEND`, `m.resume`, `Machine.restore` | §5.5 | §5.5 |
| coroutine | §5.5 | §5.5 (bold) |
| generator, `yield`, `next(v)` | §5.5 | JavaScript |
| save area, two-word header | Figure 5.1 | §5.7 (partly); the header and per-word meaning never |
| OS-2 "Fibers", fiber | §5.6 | never ("fibers" appears in Further reading only) |
| run queue | §5.6 | §5.6 (bold) |
| cooperative scheduling | Ch5 opening | §5.6 (bold) |
| tick, idle ticks, busy ticks | §5.6 | inline |
| policies `fibers` / `blocking` | §5.6 | inline |
| unwind, rewind | §5.7 | inline |
| `asyncify_start_unwind`, `asyncify_start_rewind`, `asyncify_stop_rewind` | §5.7 | inline |
| `asyncify_stop_unwind` | §5.7 (counted) | never described |
| `-O1`, optimize level | §5.7 | never |
| JSPI | §5.8 | inline |
| phase 3, phase 5 | §5.8 | never |
| reference type, `(cont $ft)`, `(ref $k)`, `$ct` | §5.8 | partly inline; `$k` and `$ct` never |
| tag, `suspend`, `resume … (on …)`, `switch` | §5.8 | inline, in one sentence |
| handler, effect | §5.8 | §5.9 |
| WasmFX, Wizard | §5.8 | inline / never |
| effect handler | §5.8 ("handler") | §5.9 (bold) |
| exception handler | §5.9 | assumed |
| effect signature (a type listing effects) | §5.9 | inline |

### Chapter 6
| term or notation | first used | defined |
|---|---|---|
| timer interrupt | Ch6 opening | Ch1 |
| fuel | Ch6 opening (and Ch1, Ch4) | §6.1 (bold); not in the glossary |
| time slice | Ch6 opening | §6.1 (bold) |
| preemption, preemptible | Ch6 opening | §6.1 (bold) |
| scheduling policy | Ch6 opening | §6.4 (bold) |
| turnaround time, response time | Ch6 opening | §6.4 (bold) |
| watchdog | Ch6 opening | §6.7 (bold) |
| sched_ext | Ch6 opening | §6.7 (inline) |
| `m.refuel` | §6.1 | inline |
| metered, `os.preempt`, `$fuel`, check, loop head | §6.2 | inline (`$fuel` counts checks, not steps) |
| epoch interruption, reduction counters | §6.2 | inline |
| mechanism vs policy | §6.4 | inline |
| fairness, weight | §6.4 | bold / inline |
| starve, starvation | §6.4 | §6.5 (inline) |
| batch job, interactive | §6.4 | assumed |
| round-robin, quantum | §6.5 | §6.5 (bold) |
| priority scheduling | §6.5 | §6.5 (bold) |
| MLFQ, level, allotment, move to the top | §6.5 | bold / inline |
| CTSS; OSTEP's five rules | §6.5 | never; the rules are never listed |
| proportional share | §6.6 | inline |
| lottery scheduling, tickets, seeded generator | §6.6 | bold / inline / assumed |
| ticket currencies, transfers | §6.6 | never (the exercise explains transfers) |
| stride scheduling, stride, pass | §6.6 | bold / inline ("pass" collides with compiler pass) |
| CFS, virtual runtime | §6.6 | inline |
| red-black tree, O(log n) | §6.6 | never |
| EEVDF, lag, virtual deadline | §6.6 | inline / inline / never |
| entitlement, standard deviation, √(n/4) | Figure 6.4 | inline / never / caption |
| BPF | §6.7 | Ch2 ("eBPF") |
| scheduler class, dispatch queue, `enqueue`/`dispatch` callbacks, SysRq-S | §6.7 | never / inline |
| task | §6.7 | never |
| ghOSt, agent | §6.7 | inline |
| FIFO | §6.7 | never (familiar to a programmer) |
| range of an expression (interval analysis) | §6.7 | inline |
| `pick(n, r)`, `slice(weight)`, 16-byte record, `offset=4` | §6.7 | inline; offset from §4.3 |
| hardware watchdog timer | §6.7 | inline |
| aging | §6.8 exercise | inline |
| multicore, core, hyperthreads, memory bandwidth | §6.9 | never |
| Ipanema, Rocq prover, machine-checked proof, cgroup | §6.9 | never |

### Chapter 7
| term or notation | first used | defined |
|---|---|---|
| allocator | Ch7 opening | §7.1 (bold) |
| bump allocator, extent, search cost (`probes` in the code) | Ch7 opening / §7.1 | §7.1 (italic) |
| free list | Ch7 opening | §7.2 (bold) |
| split, coalesce, first fit, best fit | §7.2 | §7.2 (italic) |
| fragmentation; internal and external | Ch7 opening | §7.3 (bold / italic) |
| ramp, plateau, peak; seeded generator; logarithmic scale | §7.3 | italic / assumed / assumed |
| exponential lifetimes | §7.3 Careful | never |
| size class | Ch7 opening | §7.4 (bold) |
| buddy system, buddies, a ⊕ s | Ch7 opening | §7.4 (bold / italic / inline) |
| power-of-two address | §7.4 | never (it means aligned to the block's size) |
| slab, object cache, constructed state | Ch7 opening | §7.4 (bold / inline) |
| SunOS | §7.4 | never |
| unmapped, remapped | Ch7 opening | never ("map" is only implicit in §7.5) |
| virtual address, physical memory, frame | §7.5 | inline; "frame" collides with call frames |
| page table; present / readable / writable / executable / user flags | Ch7 opening | §7.5 (bold / inline) |
| Sv39, RISC-V, xv6 | §7.5 | never |
| `satp` | §7.5 | inline |
| page fault | §7.5 | §7.5 (bold) |
| swapping | §7.5 | never |
| TLB | §7.5 | §7.5 (bold) |
| `sfence.vma` | §7.5 | inline |
| copy-on-write | Ch7 opening (described) | §7.5 (bold) |
| `memory.size`, `memory.grow` | §7.1 / §7.6 | §7.6 |
| Memory64, multiple memories | §7.6 | inline |
| software MMU | Ch7 opening | §7.7 (bold) |
| translation function, `$mmu_r1`, `$mmu_w4`, scratch local | §7.7 | §7.7 (italic / inline) |
| `os.fault`, `$mmu_pt` | §7.7 | inline |
| `i32.shr_u`, `i32.shl`, `i32.or`, `i32.const -65536` | §7.7 listing | never (guessable from JavaScript's `>>>`, `<<`, `\|`) |
| `os.alloc`, `os.free` | §7.7 | §7.9 |
| software TLB, hit, miss, hit rate | §7.7 | inline |
| reference count, eager copy | §7.8 | inline |
| `flushTlb`, stale entry | §7.8 Careful | inline |
| heap at 0x800000 | §7.9 | inline |
| garbage collection, roots | Ch7 opening | §7.10 (bold / inline) |
| Boehm's collector, MicroPython | §7.10 | never |
| scanning for "words that look like pointers" (conservative collection) | §7.10 | inline; the word "conservative" only in Further reading |
| shadow stack, slot area, precise mode, moving collector, Cheney collector, root stack | §7.10 | never |
| struct and array types (WasmGC), object graph | §7.10 | inline / assumed |
| LegoOS, CXL, memory tier, hot and cold objects, JVM | §7.11 | inline / never (JVM) |

---

## What worked (keep it in the revision)

- **Every claim is checkable, and nearly all check out.** Each chapter gives me a relation and the rows to test it on:
  - checked = unchecked + 5 loads + 7 stores;
  - after = before + 7 × checks;
  - finishing step = 2,472 + steps spent choosing;
  - steps under the MMU = steps before + the cost of each access + 5 per fault.

  I tested about sixty numbers, and apart from the few listed above they hold. The baseline numbers recur across chapters and agree everywhere: hello 80, upper 149, total 58, `8n + 10`. For a newcomer, that consistency builds a lot of trust.
- **§4.1's `sort` run twice.** Two `Machine`s over one decoded module make "domain without a thread of control" concrete, and the table of five systems is a good map.
- **§4.4's three behaviours of `oob`,** ending "only the first two are WebAssembly". Memorable, and it teaches the difference between masking and checking better than the comparison table does.
- **§4.6's `stray`/`neighbors` experiment and Figure 4.4.** The addresses (272, 544) and the count of stores outside the region (256) let me predict the figure before I looked at it.
- **§4.7's kernel log and Figure 4.5,** with the clock against the listing.
- **§4.8's Worker code in plain JavaScript.** It made me feel at home.
- **§5.2's table with the column "an async function in JavaScript".** This is exactly the bridge a web programmer needs. Keep it.
- **§5.3 `upperBlocking` against `upperRipped`, and §5.4's "The callback passed to `getc` … has a name."** This is the clearest explanation of a continuation I have read.
- **§5.5's six-line `Machine.SUSPEND` demo,** where the second `resume` fails. It makes "one-shot" tangible.
- **§5.6's mix table and Figure 5.2.** Every number in them can be reproduced by hand.
- **§5.9's table, Unix against OS-2 against WasmFX.** After it, "a kernel is the handler of its programs' system calls" clicked for me.
- **In Chapter 6:**
  - §6.1's `spin` and A, and §6.2's ten-instruction check with its Careful about where to place it.
  - The workload with an explicit `8n + 10`.
  - The priority-policy listing, from which I derived 19n − 9 myself.
- **§6.7's narrow policy interface** (a table, `pick(n, r)`, no imports), with "it can compute and nothing else".
- **In Chapter 7:**
  - §7.3's allocator tables and the Careful about synthetic workloads.
  - §7.6's table of what paging hardware can do and what a linear memory cannot.
  - §7.7's translation listing, read in three parts.
  - §7.8's copy-on-write walkthrough (frames 1 to 3), and the Careful where a missing TLB flush makes the child print `ABxy`.
- **"Toward a reusable API" and the Key points.** They are accurate summaries of each chapter.

---

## Top issues, ranked by harm to a newcomer

1. **§4.3, guard pages without virtual memory (4-1, high).** One of the chapter's headline results cannot be understood until Chapter 7.
2. **Figure 7.4 is wrong (7-1, high).** It is the only drawn page-table translation, and it shows a not-present entry translating, with false arithmetic.
3. **§4.5, Spectre without caches or timing (4-5).** The section's conclusion ("protecting secrets needs masking or a separate process") depends on a mechanism the reader never sees.
4. **§5.1, thread against thread of control (5-1).** These are two core terms defined by the same three things, and Part II goes on to use both.
5. **§5.8, stack switching before effect handlers (5-3).** The densest sentence and listing in Part IIa, placed ahead of their definitions.
6. **§4.2, SFI and Native Client (4-2, 4-3).** Masking is never shown on a real address, and x86 segment registers and WebAssembly tables are assumed.
7. **§7.5, the Sv39 tree as the first page table, and §7.10's GC jargon (7-2, 7-4).** The two steepest paragraphs in Chapter 7.
8. **"Bytes copied" drifts in meaning across Chapters 3, 4 and 7 (4-7 and the progression section).** The book's own cost unit stops meaning one thing.
9. **Walkthrough 7.1 leaves out the parent's exit (7-3).** It hides the one case where copy-on-write does not copy.
10. **§4.4's `oob` row against "every row obeys" (4-4), §6.8's "add to the workload" (6-1), and Figure 5.1's undecoded save area (5-2).** In each, a careful reader checks the book against itself and finds a contradiction.
11. **§4.6, zombie and status 255 before §4.7 (4-6).**
