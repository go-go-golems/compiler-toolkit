# Review notes: Chapter 4 (from review/partIIa-newcomer.md: 1 high, 6 medium, 2 low, the count log and the progression section)

I'm fixing every finding. Nothing is declined, except one alternative the reviewer offered, under 4-1, which I note
there. One progression item needs a change in Chapter 7 or Chapter 6; it is listed at the end for the coordinator.

## High

- **4-1, §4.3: guard pages need virtual memory, which the book has not taught yet.** Fix. A new paragraph comes
  before the definition of a guard page. It says:
  - A 64-bit process has far more addresses (2^47) than the machine has memory.
  - The kernel attaches memory to addresses a page at a time, and each page carries permissions.
  - Reserving a range gives addresses with no memory and no permission behind them. `mmap` reserves; `mprotect` sets a
    range's permissions; `PROT_NONE` means no access.
  - Touching an inaccessible page makes the processor fault. Linux hands that fault to the program as a signal, a
    call of a handler the program registered (`SIGSEGV`). The engine's handler turns the signal into a trap.
  - So reserving 8 GiB costs addresses, not memory. That explains 13,053 instances using only 114 MB.
  - A pointer says "(page tables and faults in full: §7.5)".

  `8ull << 30` gets glossed as 8 × 2^30 bytes. I decline the alternative of moving the 13,053-instance experiment to
  §7.6: with the primer in place it explains the chapter's own point (guard pages trade address space for speed), and
  §7.6 already points back to it.
- **The count-log point about "whatever the program computes, the address lands in the reservation".** Fix. The
  sentence now says that this holds for an access's first byte. A wide access at the very top can end a few bytes
  past 8 GiB, so those bytes must also be kept inaccessible. V8 reserves about 10 GiB per memory.

## Medium

- **4-2, §4.2: SFI without a worked address.** Fix. There is now one example: a region 0x2000_0000 to
  0x2FFF_FFFF, which is aligned and 2^28 bytes, so every address in it starts with hex 2. A wild store to
  0x3ABC_1234 traps under segment matching (3 ≠ 2). Under sandboxing it is rewritten to 0x2ABC_1234, inside the
  region. A clause says why loads were left alone: the goal was to keep the host from being corrupted, not to keep
  its data secret (§4.5).
- **4-3, §4.2: Native Client and WebAssembly's checked table.** Fix. The new glosses are:
  - x86 segment registers: registers that give a base and a limit for memory accesses, so the processor confines
    every address itself.
  - Indirect jump: a jump whose target is computed at run time, like calling a function pointer.
  - x86 instructions are 1 to 15 bytes long, so a jump into the middle of one decodes instructions the validator
    never checked.
  - A WebAssembly table is a list of functions. `call_indirect` calls entry i after the engine checks that i is in
    range and that the function's type matches. Both are outside the book's subset.
  - SPEC: a standard suite of CPU benchmarks.
- **4-4, §4.4: the oob row breaks "every row obeys".** Fix. The text now says "every row that ends normally
  obeys". The oob row's loads read "1, traps". One sentence explains its 8 and 8: checked, the check's four
  instructions and `unreachable` run in place of the load; masked, the mask, the load, the `putc` and the final
  `end` run. The rule for a false `if` without an `else` (it jumps past its `end`, so the `end` is not a step) is
  now stated where Figure 4.2 relies on it. This also answers the progression note on step counting.
- **4-5, §4.5: Spectre without caches or timing.** Fix. Before the attack the text now says:
  - The processor keeps recently used memory in a cache, divided into lines (64 bytes on current x86 processors).
  - A load from a cached line is much faster than one from memory, so timing loads tells a program which lines are
    cached.
  - "Taken" means the branch goes the way that runs the if's body.
  - "Architectural" means what the instruction set says happened, as opposed to what the processor did on a guess.
  - Multiplying by 4096 puts each byte value on its own line.

  The attack is now named in the body: "This is Spectre's first variant."
- **4-6, §4.6: zombie and status 255 before §4.7.** Fix. The table says "trapped (status 255, how §4.7's kernel
  reports a trap)". The Try it drops "zombie" and points to §4.7.
- **4-7, §4.7: bytes copied now include data segments, which Chapter 3 excluded.** Fix, by following Chapter 3.
  `lib/proc4.js` now counts only the name's copy-in as bytes copied. The data segments it writes into a new process
  get their own counter, `dataBytes`, which is reported beside bytes copied but not added to it. The parent's run
  copies 10 bytes, not 27, and writes 17 bytes of data segments. The spawn-cost table lists the two separately. The
  sketch footer and the check script follow.

## Low

- **4-8: WAT and the listing vocabulary.** Fix. The glosses are:
  - WAT: WebAssembly's text format, which `lib/wat.js` assembles.
  - `local.tee` sets a local and leaves the value on the stack.
  - `global.get` and `global.set` read and write a global, and `(mut i32)` declares a writable one. Globals and the
    offset field are named as going beyond Part I's subset, which answers the progression note.
  - `i32.gt_u` is an unsigned comparison.
  - `memarg` is the offset and alignment written in the instruction.
- **4-9: one technique, three names.** Fix, with one sentence: "Wahbe calls the masking technique sandboxing; this
  book calls it masking and keeps *sandbox* for the confined region."

## Count log

- **"two hundred times":** now "almost two hundred times" (205 / 1.1 = 186).
- **"the same eight lines":** now "the same pass". The listing has nine lines with its `export` line.
- **The child's 12 crossings:** the text now lists them: `_start`, six `putc` for `child `, `getpid`, two `putc`,
  `getpid` again, `exit`.
- **"pid 1 has no parent":** now "its parent is the kernel, which collects it", matching the sketch.
- **The bounds sketch cut off the last two `end`s:** the canvas is taller and the line height smaller, so all 24
  lines show.
- **The process-table sketch counts 14 events against the text's 8-row log:** the text now says the table is
  condensed from the kernel's 14 events.

## Progression

- **Virtual memory:** fixed by 4-1.
- **Caches and speculation:** fixed by 4-5.
- **WebAssembly beyond Part I's subset:** fixed. Each extension is named where it first appears: globals (§4.4),
  offsets (§4.3), tables (§4.2) and a memory imported by several instances (§4.6).
- **WAT and `local.tee`:** fixed by 4-8.
- **Fuel used before Chapter 6 defines it in bold:** fix. "runs out of fuel" in §4.7 becomes "runs out of fuel
  (Chapter 6)". Chapter 1 mentions fuel in italics.
- **The step-counting rule:** fixed under 4-4.
- **Bytes copied against Chapter 3:** fixed by 4-7.
- **Chapter 1's "the MMU's job is done by bounds checks":** fix. One sentence at the end of §4.3 says that bounds
  checks do the MMU's protection job but not its translation job. Every instance still sees addresses from 0, and
  what translation buys is the subject of Chapter 7 (§7.6).
- **For Chapter 7 (coordinator, please pass on):** §7.6 points back to §4.3's guard regions. §4.3 now has the short
  primer, with a pointer forward to §7.5. §7.6's pointer can stay as it is, but it may want to say "the reservation
  of §4.3" now that §4.3 explains reserving. The review also suggests that the book say once, perhaps in Chapter 7
  where copy-on-write pages are counted, that "bytes copied" covers any byte the kernel copies on a process's
  behalf. Chapter 4 now keeps Chapter 3's meaning and counts data segments separately, so it no longer drifts.
- **For Chapter 6 (coordinator, please pass on):** §4.4 now states the step rule for a false `if` without an
  `else`. §6.2's "the `if` jumps past its `end`" could point to it ("(§4.4)").

## Length

The fixes added about 5,000 characters. To make room I tightened §4.1's OSTEP sentence, the compiler-toolkit and
Jangda paragraphs of §4.3, the Mid paragraph of §4.4, §4.5's Careful, §4.6 and §4.7's closing paragraphs, §4.8 (the
outer sandbox and transferred `ArrayBuffer` asides went), §4.9, §4.10 and one Key point. No fact a check asserts was
removed. Prose without code and tables is 39,500 characters; with tables it is 43,700.
