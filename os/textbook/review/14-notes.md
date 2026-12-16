# Review notes: Chapter 14 (from review/partIIIb-newcomer.md: 0 high, 4 medium, 5 low, plus the progression section)

Every medium and every low finding is fixed. The progression items that concern Chapter 14 are fixed too. One part
of a suggestion is declined: the review proposes describing PatchOS's applications as "WebAssembly packages". The
README says they are packages compiled to the compiler toolkit's bytecode, so the new sentence says "packages of
compiled code". The coordinator's ruling on source ids is applied: Chapter 13 defines `theseus20`, so Chapter 14's
duplicate card is dropped and the chapter keeps linking `theseus20`.

## Medium findings

- **14-M1, "version" and the client letters mean different things in §14.2.** Fix. The §14.2 processes are now P, Q
  and R, and their program versions are *generations*, the word `k.load` returns. Figure 14.2 (formerly 14.1) and its
  generator, `hotLoading()` in `lib/liveupdate14.js`, use the same names. Its caption now explains the meter row. A new
  sentence says why OS-8 hot-loads client programs but not the meter: a client's state lives in its own process, while
  the meter keeps state for others, which needs §14.3 and §14.4. The table row says P's queued call was a call to the
  meter, dropped with P, and that P's caller is the process itself, which no longer exists.
- **14-M2, the PatchOS passages are a source-file tour.** Fix. One sentence now says what PatchOS is: a desktop that runs
  in one browser page, whose applications are packages of compiled code shown in windows, with a broker between them
  and their services. "Digest" is glossed as a hash of the code. "Mounts" becomes "opens". The file and function names
  move to Further reading, which already lists them. In §14.5 the `previous` paragraph now says plainly what it is: a
  guard against two updates racing to replace the same version, the "version management" requirement that K42's paper
  lists. It stays because it is the one place where the chapter shows a version check made at update time by a
  production system.
- **14-M3, Figure 14.2's claim needs a state transfer the figure does not draw.** Fix. The figure (now 14.3) draws the
  memory twice: version 1's layout as the snapshot holds it, and the same state converted by `meter1to2`. The red
  result is computed against the converted memory, and the caption begins with "Suppose the kernel converts the memory
  to version 2's layout (§14.4) and moves the frame". The two stack entries are labelled "load address (from 7)" and
  "store address (from 6)". §14.1 adds the operand order: `i32.store` takes the address pushed first and the value
  on top, so each read-modify-write pushes its address twice. The paragraph after the figure says "even with the memory
  converted".
- **14-M4, calls are queued and held before the chapter says what a call to a service is.** Fix. The paragraph on how
  a client calls a service (the import queues the request and suspends the client, the kernel calls the export, the
  kernel resumes the client with the result), with its condensed code, moves to the end of §14.1. A new Figure 14.1
  goes with it: OS-8's call path, drawn from the kernel while a call is inside the meter and another waits. The
  update-related parts of the old architecture figure are already covered by the walkthrough and the transfer figure.
  The paragraph also says that OS-8's services are exports called once per request, not Chapter 8's servers that loop
  receiving messages, and points to the Careful callout of §14.3 for why that matters.

## Low findings

- **14-L1, tick arithmetic and the tick convention.** Fix. §14.1 states the scheduler (round-robin, three steps per
  turn), so §14.3's 11 ticks follow from it, and it states the convention once: something that happens "during tick
  t" is the t-th step; the state "at tick t" is the state before that step, after any kernel work for tick t. The
  walkthrough now draws states at ticks 190, 198, 201, 205 and 300 under that convention, and the first frame agrees
  with the figure's "next instruction 8". The Try it now says the count store executes during tick 184, so the meter
  shows 7 from tick 185.
- **14-L2, the condensed code.** Fix. `args.pop()` has a comment: the teaching machine passes itself as the last
  argument of every host function, and this import does not need it. `due(u)` shows the line that finds `svc`. The
  `'done'` argument has a comment.
- **14-L3, the reference meter cannot answer C.** Fix. The text says replies are compared with a correct meter that
  kept every sample, for which C's peak is 9. The sketch's heading now says the same.
- **14-L4, unglossed terms in the examples.** Fix, a few words each: a local call is `loop(State)` without the module's
  name; a tail call is a call that is the last thing a function does; K42 knows that no call is inside the object once
  no thread of the old generation is alive; Theseus's namespace is its set of loaded cells and their symbols; "inter-task
  messages" becomes "message passing between tasks (its threads)".
- **14-L5, "component" in a new, generic sense.** Fix. Before the definition of quiescence: "Here a component means any
  unit that is replaced as a whole: a service, an object, a cell." §14.7 says "a component of the component model
  (Chapter 3)" where it means that.

## Progression

- **State spill (Chapter 13).** Fix. §14.1 now says the meter is a component with state spill: it holds its clients'
  counts, which is why it cannot be restarted without its clients noticing, and this chapter is about replacing such a
  component anyway.
- **Theseus re-introduced.** Fix. §14.3 refers to Chapter 13 for Theseus and its 385 µs replacement and adds only what
  Chapter 14 needs, the swapping procedure.
- **Xkernel (Chapter 11).** Fix. One line in §14.3's list: Xkernel switches a running Linux kernel to a new constant only
  when no thread is inside code that uses the old value, which is detected quiescence.
- **OS-4's servers.** Fix. The new §14.1 paragraph says Chapter 8's servers, which loop receiving messages, are exactly
  the kind §14.3's Careful callout says cannot be updated by holding calls.
- **Machine as last argument.** Fix in this chapter: the comment in the condensed code, and one sentence before it.
- **§14.2's hot code loading of clients is never used again.** Declined in part. The section stays, because it is the
  chapter's only runnable example of two versions coexisting, which Erlang and PatchOS's windows rely on. The renaming
  (14-M1) and the new sentence on why the meter is not hot-loaded tie it to the rest.
