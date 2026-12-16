# Review notes: Chapter 17 (from review/partIVa-newcomer.md: 3 medium, 10 low, and the progression items for Chapter 17)

## Medium
- 17-M1 (fix): the sentence on OS-9's time model moves from §17.7 to §17.1: every message is an event at its arrival time, processes run in between, and messages in flight overlap. After the reply exchange's 2,539 µs, §17.2 says why it is less than three round trips: the server sends its answer while the acknowledgement of the letter is still on the link.
- 17-M2 (fix): §17.4 explains 5,332 µs: the wanderer calls `go(1)` as soon as its fifth value arrives (4,565 µs), while that value's acknowledgement is still on the link; the 267-byte MOVE arrives at 4,565 + 767 = 5,332 µs, and the WHERE overlaps it.
- 17-M3 (fix): §17.5 gives the image as 65,880 bytes (the page plus code, registers and handles), from which $k \ge 130$ and 1,117 follow. "130 times the breakeven" is replaced by "the breakeven grows in proportion to the image".

## Low
- 17-L1 (fix): §17.1 says OS-9 binds no console handles; `putc` is a call of its own and writes to the console of the node the process is on at that moment.
- 17-L2 (fix): the system-call table gives the results: `send`, `give`, `chan`, `close` return 0; `go(n) → n`; a sentence lists the errors (−9 `EBADF`, −22 `EINVAL`, −14 `EFAULT`). `go` to the node a process is already on used to return 0; `lib/os9.js` now returns `n` there too, so the table has no exception (no API change; `checks/23-frontiers.js` rerun: ok).
- 17-L3 (fix): a table of OS-9's message formats in §17.1: VAL, ACK, END, WHERE, REQ, MOVE, field by field; the same layout is now a comment beside `SIZE` in `lib/os9.js`, and the check asserts every row.
- 17-L4 (fix): "a *calculus* here is a small formal language with rules for how its terms take steps"; `|` is read "in parallel with".
- 17-L5 (fix): the walkthrough caption says that the kernel numbers ends (end 0 to end 3) and that handles are each process's own indices.
- 17-L6 (fix): "activation records (entries of the call stack, Chapter 1)": Chapter 1 is where the call stack is defined.
- 17-L7 (fix): §17.4 states the rule: the old node sends the WHERE, unless it is itself the node that holds the output end. The §17.7 code is labelled as condensed, and its helper names are explained in a sentence.
- 17-L8 (fix): one sentence: at $k$ = 130 the constant in the agent's code needs one more byte, so each image is 349 bytes.
- 17-L9 (fix): Obliq's free identifiers become "the variables a procedure uses but does not define (its free variables, §18.2)"; "execution engines" become "servers Obliq calls execution engines, which run procedures sent to them".
- 17-L10 (fix): "When two Erlang processes are *linked* (each has asked to be told if the other dies) and the machine running one of them dies, …".

## Progression items for Chapter 17
- §17.9 claimed that Chapter 18 extends OS-9. It does not build on the channel kernel: OS-9b is the second half of Courier on OS-1-style kernels. §17.9 now says that, and §18.7 says why channels are absent.
- "The processes of Part II" becomes "The processes of Chapters 4 to 10".
- Hoare's "ports" get a gloss ("named connection points").

## Declined
None.
