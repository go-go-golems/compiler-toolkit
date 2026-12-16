# Review notes: Chapter 13 (from review/partIIIa-newcomer.md)

| finding | severity | decision | change |
|---|---|---|---|
| F13.1 "OS-1's arrangement" gives OS-4's messages to OS-1 | high | fix | The baseline is now "an instance per process", introduced once as "OS-1's isolation (Chapter 3) with OS-4's messages through the host (Chapter 8)", in the text, the tables, every figure and the sketch. The lead now says what §13.7 measures: one crossing for each send and one for each receive. |
| F13.2 the exercise relies on a §12.3 rule that does not exist | medium | fix | The rule is now in §12.3 (see 12-notes); the exercise's hint points to it. |
| F13.3 five or six steps per check | medium | fix | §13.7 shows the unchecked read next to the checked one; the five extra instructions are marked, and the text says why `local.tee` is in both and why `unreachable` and `end` are skipped. |
| F13.4 run-to-completion only in an exercise | medium | fix | §13.7, after the pipeline, says how OS-7 runs processes and that `recv` on an empty queue returns 0; the exercise in §13.8 removes the restriction. |
| F13.5 "either compiler" conflicts with the checked build | medium | fix | Figure 13.5's third row is the instance-per-process build without bounds checks, its default, and the caption and text say so; the text adds that with checks compiled in, the broken check reads snoop's own address too. |
| F13.6 the output format of Figure 13.1 | low | fix | Caption: each line is client.number, then the line's text; client 1 is `a`, client 2 is `b`. |
| F13.7 engine isolation called hardware | low | fix | §13.1 names three positions: hardware (MMU), engine (an instance per program, §1.4 and Chapter 4) and language; the baseline is "isolation by the engine". Chapter 11's §11.2 row is changed to match. |
| counts: "a crossing for about 38 steps" | (count note) | fix | The 1,520 steps are split: 400 are the price of sharing memory (checks), and an in-module message costs (1,100 + 20) / 40 = 28 steps. |
| progression: Singularity introduced twice | (progression) | fix | §13.3 starts from "the Singularity of §8.4", and the source card is Chapter 8's `hunt07` (the duplicate `singularity07` card is removed). |
| progression: ring 0, supervisor mode | (inventory) | fix | Both glossed as kernel mode (§1.2) at first use. |
| term inventory: crate, borrowed, port I/O, microcontroller, memory protection unit, containers | (inventory) | fix where one phrase does it | Glosses for crate (a Rust library), borrowed, memory protection unit (a microcontroller's simple form of an MMU) and containers; port I/O is cut. |
