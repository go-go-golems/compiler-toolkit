# Review notes: Chapter 15 (from review/partIIIb-newcomer.md: 0 high, 5 medium, 5 low, plus the progression section)

Every medium and every low finding is fixed. Some progression items concern Chapter 15: the rr and DTrace paragraphs
are the steepest point of the part, the machine is passed as an argument, and "profile" has two meanings. Those are
fixed as well. One source is added: the WebAssembly 3.0 release notes, opened to answer 15-L3.

## Medium findings

- **15-M1, "swapping instances, as OS-8 swapped services" contradicts Chapter 14.** Fix. The sentence now says when
  such a swap is possible. A host can recompile the module with the probe and use the new instance from the guest's
  next call of an export, when no frame of the old code is on the stack (Chapter 14's quiescence). `race` spends its
  whole run inside one call of `_start`, so enabling a probe in the middle of it would mean moving a frame to code
  whose instructions have shifted. Chapter 14 showed that the teaching machine cannot do that in general. DTrace can,
  because it patches one instruction in place and shifts nothing.
- **15-M2, PatchOS's "statement checkpoints" are not checkpoints.** Fix. §15.2 now reads: "What PatchOS calls
  statement checkpoints are, in this chapter's terms, guarded probes, not checkpoints (§15.6)". §15.6 calls them
  "statement probes". One number is kept, the 2,048-row limit. The policy names, the byte limit, the 180-character
  request detail and the file names move to Further reading, which lists the files. The point stays: the debugger
  travels through a trace and cannot replay.
- **15-M3, the rr paragraph needs processor background.** Fix. Each term gets one clause:
  - A *signal* is the Unix kernel interrupting a process at an arbitrary instruction to run a handler, the user-level
    counterpart of an interrupt (§1.2).
  - A *performance counter* is a processor register that counts events such as completed ("retired") branches.
  - The *time-stamp counter* is a cycle clock that any instruction can read without asking the kernel. That makes it
    an input that bypasses the system-call boundary, a hidden import.

  The Key point is rephrased in those terms.
- **15-M4, the recorder code uses unexplained names.** Fix. A sentence before the listing says that on the teaching
  machine every host function receives the machine as an extra last argument, which `takeMachine` removes. The
  browser's engine passes nothing, so the recorder cannot see memory there, and recording is done on the teaching
  machine; replay works on both. The listing has comments for `i` (the import's index in the log's list of names) and
  `diff` (the ranges of bytes that changed).
- **15-M5, the "changed program" of Walkthrough 15.1 is not shown.** Fix. The last frame now draws the changed
  program's listing with the changed line in red: `i32.const 32` becomes `i32.const 0` before the `i32.sub` that makes
  a letter uppercase. The caption and §15.7 name the change and say why the divergence is still at step 34: the change
  keeps every instruction, so the steps line up until the second `putc`.

## Low findings

- **15-L1, `$print` in Figure 15.1.** Fix: the caption says `$print`, not shown, writes n in decimal through `putc`.
- **15-L2, the text says 9 and the figure 99.** Fix: the text gives the figure's case first (every 99 steps: 40 of 42
  samples on `br_if`), notes that 99 = 11 × 9, and keeps every 9 steps (445 of 456) as the same effect with more samples.
- **15-L3, the deterministic profile and threads.** Fix. Threads are not among the features WebAssembly 3.0 adds, so
  the profile does not address them. The release notes give replayable systems as one use of the profile; that is now
  cited ([WebAssembly 3.0](lab:demo?id=wasm3news)).
- **15-L4, why only Part I kernels?** Fix: §15.5's sentence points forward to §15.7. Those kernels' imports neither
  suspend nor write into the guest outside a call, unlike OS-2's waits (Chapter 5), OS-4's shared rings (Chapter 8) or
  Chapter 9's completion queue. §15.7's bullets name the same three chapters.
- **15-L5, "run of written bytes".** Fix: "contiguous range of written bytes", and "ranges" in the table and the text.

## Progression

- **The DTrace and rr paragraphs are a difficulty jump.** Fix. The DTrace paragraph keeps providers, enabling by
  rewriting, D's safety and aggregations, and drops the detail of the function-boundary provider's two mechanisms.
  The rr paragraph is restructured around its one idea, that every input must be logged, with the glosses of 15-M3.
- **"profile" has two meanings a page apart.** Fix: §15.4 says a profile of the specification is a named subset of it.
- **The name `race` suggests a data race.** Fix, one clause: it races a clock.
- **The machine as last argument.** Fixed by 15-M4.
- **The exercise on replaying OS-8.** Kept, as the review suggests.
