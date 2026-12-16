# Review notes: Chapter 5 (from review/partIIa-newcomer.md: 3 medium, 2 low, the count log and the progression section)

I'm fixing every finding. For 5-3, I keep the section numbers so that Chapter 6's pointer, "the three mechanisms
of §5.7 and §5.8", stays right; that finding's entry gives the details.

## Medium

- **5-1, §5.1: "thread" and "thread of control" defined by the same three things.** Fix. The two terms now differ
  as the reviewer proposes:
  - A thread of control (§4.1) is the execution itself.
  - A **thread** is the record of it that a kernel or a runtime keeps (frames, next instruction, values in use) so
    that it can stop the execution and continue it later.
  - A page's JavaScript has a thread of control but, in this sense, no thread: nothing can save it and continue it
    later.

  §4.1 changes to match. It no longer says the thread of control "is data"; it says the teaching machine shows its
  state as data, which Chapter 5 calls a thread. The §4.1 table row "one; more with threads (Chapter 5)" stays and
  now reads correctly. The Key point is rewritten to the same distinction.
- **5-2, §5.5: Figure 5.1's Asyncify half comes before §5.7, and its words are not decoded.** Fix, by splitting the
  figure.
  - Figure 5.1 in §5.5 now shows only the teaching machine's frames.
  - A new Figure 5.4 in §5.7, after Asyncify is explained, shows Asyncify's save area for the same suspension. Each
    8-byte record is labelled: the first word is the call site (which call the function was in, 0 here), and the
    second is a local.
  - For `_start` that local is `$c` = 72. For `$f1` to `$f3` it is a local the pass itself added to hold the call's
    result. That is why a function with no locals of its own still costs 8 bytes. I confirmed this by reading the
    instrumented code (Binaryen's text output of `deep1`).
  - The header (56, 1024) is explained: where the saved data ends, and where the save area ends.
- **5-3, §5.8: stack switching uses handlers, effects and tags before §5.9 defines them.** Fix, by moving the
  definition forward rather than the listing back.
  - §5.8 becomes "Suspending in the engine: effect handlers, JSPI and stack switching". It defines effect handler
    first, with the OS-2 correspondence in two sentences, then describes JSPI, then the stack-switching
    instructions in terms of effects and handlers.
  - The listing is annotated: `$ct` is the type of the guest's continuation; `(on $getc $wait)` means "if the guest
    suspends with `$getc`, leave block `$wait` carrying the guest's continuation, of type `$k`".
  - The other new terms are glossed: reference type (a value that refers to something the engine holds, outside
    the book's i32 subset), tag, and the standards phases (phase 3: implementations under way; phase 5:
    standardized).
  - §5.9 becomes "The kernel as the handler": the Unix, OS-2 and WasmFX table, the sequence figure, the WasmFX paper
    and the frontier.
  - This keeps Chapter 6's pointer to "the three mechanisms of §5.7 and §5.8" correct.

## Low

- **5-4, §5.7: the walk-through leaves out `asyncify_stop_unwind`.** Fix. The walk-through now says: "When
  `_start` returns, the host calls `asyncify_stop_unwind` and keeps the save area." The phrase "without executing
  anything" becomes "running only the code the pass added".
- **5-5, §5.5: a 65,536-byte page as a 131,340-byte snapshot.** Fix. The text now adds "(about two characters per
  byte: JSON writes the page as a list of numbers)".

## Progression and term inventory (items for Chapter 5)

- **Unexplained: stack pointer, Mach, kernel stack, Binaryen, `-O1`, reference types and phases.** Fix, with a gloss
  for each where it is first used:
  - stack pointer: the register that holds the address of the top of the stack in memory;
  - Mach: an operating-system kernel from Carnegie Mellon;
  - kernel stack: the stack a thread uses while the kernel runs on its behalf;
  - Binaryen: a compiler and optimizer for WebAssembly;
  - `-O1`: its basic optimization level;
  - reference types and phases: under 5-3.
- **"Fiber" never defined:** fix. One sentence in §5.6 says that a fiber is Adya's (and Windows's) name for a thread
  that is scheduled cooperatively inside one process, and that OS-2's processes are fibers in that sense.
- **`(c - 97) >>> 0 < 26`:** fix. A comment in the listing says it compares as unsigned and holds exactly for `a`
  to `z`, the same trick as `upper`'s `i32.sub` and `i32.lt_u`.

There are no requests for other chapters.

## Figures after the revision

Chapter 5 now has five figures: 5.1 frames (§5.5), 5.2 the OS-2 run (§5.6), 5.3 Asyncify's save area (§5.7, new,
`figs/05-continuations/savearea.js`), 5.4 Asyncify's cost (§5.7) and 5.5 the system call as an effect (§5.9). The
check script asserts the save area word by word: (0, 0) for each `$f`, then (0, 72) for `_start`, and the header
(56, 1024).
