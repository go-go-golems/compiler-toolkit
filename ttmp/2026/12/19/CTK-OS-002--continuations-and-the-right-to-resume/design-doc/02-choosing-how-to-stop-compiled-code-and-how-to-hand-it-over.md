---
Title: Choosing how to stop compiled code and how to hand it over
Ticket: CTK-OS-002
Status: active
Topics:
    - backend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://os/courier/src/home.ts
      Note: one admission, numbered requests, recovery
    - Path: repo://os/courier/src/lower.ts
      Note: makes a compiled program able to stop and continue
    - Path: repo://os/courier/src/plan.ts
      Note: finds the sites and what each keeps
    - Path: repo://packages/mid/src/opt/continue.ts
      Note: the rest of a function from any block
ExternalSources: []
Summary: Alternatives for stopping compiled code and for handing a process over, measured and model-checked, and the design built from them.
LastUpdated: 2026-12-19T17:37:00.964511824-05:00
WhatFor: The specification of os/courier and of Mid's continuation operations.
WhenToUse: Before changing the lowering, the image, the hand-off protocol or their tests.
---

# Choosing how to stop compiled code and how to hand it over

[Document 01](01-moving-a-running-computation-and-deciding-who-may-resume-it.md) explains what a suspended computation is and proposes a first experiment. This document studies the choices that proposal left open, records the evidence, and specifies what is built. Where the two differ, this one holds. Sections 1 to 4 are the study. Sections 5 to 9 are the design. Section 10 lists the properties to test, each at the cheapest level that can show it.

Terms are those of document 01: a **frame** records one unfinished call, a **site** is a place where a program can stop, the **driver** is the host code around the compiled program, and a program **parks** when it stops with work left.

## 1. What changes, in one table

| Document 01 | Here | Why |
|---|---|---|
| §6: the driver runs between every pair of calls that might stop | Calls stay native calls. Frames are written only when a stop happens | 342 ns per driver transition against nothing measurable (§2) |
| §6: entries return a tagged packet | A callee's signature does not change. A global says whether it parked | A status *result* doubles the cost of a native call, a global adds nothing (§2) |
| §6: one designated void marker | Every imported function is a site. Its arguments leave with the image and its results come back | The imports are a process's only contact with the world, so one mechanism covers `suspend`, `read` and a pending reply (§5) |
| §6: the fixture stops once, at `i == 5` | Programs stop many times and change engine at every stop | A resumed program that cannot stop again would pass every check in §10B (§4) |
| §7: FROZEN, then READY, then RUNNING | PARKED, then RUNNING. One decision | The middle state adds two ways to lose a process and no guarantee (§3) |
| §7: a start permission is sent once | The worker that won may ask again and gets the same answer | One lost reply otherwise strands the process (§3) |
| §8: a record per logical request | The requests of a process are numbered, and the home keeps the replies since the last image | A process has one request outstanding, so the number is enough. The kept replies also recover a crashed worker (§8) |
| §10D: one job captures, another restores | Each host compares its native image with the one WebAssembly produces | Two hosts that agree with the same reference agree with each other, and no data crosses jobs (§9) |

## 2. How should compiled code stop?

Native code keeps a caller's values in registers and stack slots that no other machine understands. Something must turn them into fields with names. Six ways exist.

1. **Split at every call** (document 01 §6). A function ends at each call that might stop. The driver keeps the frame, runs the callee, and starts the caller's next piece. Frames are always explicit, so stopping is free and running is not.
2. **The same, with the driver compiled.** A dispatch loop in Mid replaces the JavaScript driver, with the frames in linear memory.
3. **Return on stop.** Calls are ordinary. When a callee parks, it writes its frame and returns. Each caller notices, writes its own frame, and returns too. Running is nearly free, and stopping costs one frame per active call. To resume, the driver enters the innermost frame alone. When that frame returns, the driver enters the next one with the result.
4. **Return on stop, rewind to resume** (Asyncify). Stopping is as in 3. Resuming calls the outermost function again, and each function skips forward to the call it was in, until the native stack is as it was.
5. **Stack maps.** The backend records where each value lives at each site, and a walker reads the native stack. Running is free. Every backend, its register allocator and its inliner must keep the maps exact, and something must also build a native frame at the destination.
6. **Interpret.** The teaching machine's way. Every instruction is a stop, at an interpreter's speed.

### What running costs

[scripts/02-lowering-costs.mjs](../scripts/02-lowering-costs.mjs) writes one kernel by hand in each style. A loop calls a small function 20 million times. The function can stop and never does. Each version goes through the standard Mid optimizer and then to x86-64 code or WebAssembly. Medians of nine rounds on uu's timing CPU ([r11656](../sources/os002-lowering.tsv)):

| Lowering | Native, ns per call | WebAssembly, ns per call |
|---|---:|---:|
| ordinary calls that cannot stop | 1.58 | 1.32 |
| 3, status in a global | 1.58 | 1.32 |
| 3, status as a second result | 3.32 | 1.32 |
| 2, compiled dispatch loop | 5.23 | 5.16 |

A transition to a JavaScript driver costs 342 ns through `nativeWindow`, which runs in the Node process. It costs 12.2 µs through `nativeInstance`, which writes a line of text to another process. Style 1 makes two transitions for each call in this loop.

The status was expected to be cheapest as a result, because testing a register needs no load. The measurement says otherwise: the native backends return several results through memory. The global also leaves every signature alone, so tail calls and calls through a table need no change. **The status is a global.**

### What stopping and resuming costs

Let a program stop *s* times with the same *d* callers waiting. Style 3 writes *d* + 1 frames at the first stop. Afterwards the driver holds the *d* callers. They are not on the native stack, so a later stop writes only the frames made since. The total is *d* + *s*. Style 4 rebuilds and saves the whole stack every time, about 2*ds* frame copies. Style 3 pays in another place: each of the *d* callers is entered by the driver once when its callee returns.

Style 3 needs an entry for each site, which is a copy of the code that can run after it. Style 4 needs no copies. The code growth is reported by `describe()` and measured in the diary.

**Choice: 3, return on stop, resume one frame at a time.** Stack maps stay the route to consider if a program's copies grow too large, or if stops are wanted where no call is.

## 3. How many decisions does a hand-off need?

Document 01 separates deciding the new owner (READY) from permission to start (RUNNING), and sends that permission once. [scripts/03-handoff-model.mjs](../scripts/03-handoff-model.mjs) runs every schedule of one hand-off. Alpha has parked the process and may take it back. Two workers on beta race for it. The network may lose and duplicate messages, and workers may crash.

| Rules | World | States | Guest ran twice | Stranded states |
|---|---|---:|---:|---:|
| document 01 | no faults | 200 | 0 | 0 |
| document 01 | one lost message | 583 | 0 | 153 |
| document 01 | both beta workers gone | 716 | 0 | 45 |
| document 01 | two losses, a duplicate, a crash | 15,351 | 0 | 3,222 |
| one decision | the same four worlds | 89 to 6,228 | 0 | 0 |

A state is *stranded* when no continuation of the schedule ever runs the guest, although no worker that was running it crashed. Both sets of rules are safe. The first set loses processes in two ways.

- **The start permission is lost.** The authority has recorded RUNNING and will not repeat itself. The winner waits forever.
- **Beta disappears after accepting.** READY belongs to beta and alpha may no longer cancel, although no guest instruction has run.

Both have the same cure. Nothing irreversible happens before the guest can run, so nothing needs deciding before then. A parked process has a *destination*, which may change freely. Admission is the single decision. The worker that won may ask again and hears the same answer. That is safe because a worker has a fresh identity and starts a given admission at most once.

```text
            admit(worker)                      offer(node)
   PARKED ----------------> RUNNING           +---------+
     ^   for: node            | generation g  |  PARKED |<-+
     |                        | worker w      +---------+--+
     +------------------------+                  any time before admission
       park(image, for)       |
                              +--> DONE   finish(results)
```

The **generation** grows by one at every admission. It names the current owner, and a request carrying an older one is refused.

## 4. What would a weak test miss?

A program that stops once leaves one path untested: parking again from code entered by a resume. In document 01's example that path cannot even run, because `i` is already past 5. The test programs therefore stop at many points, and the main test changes engine at **every** stop. Each stop is then a park and a resume in generated code, under two code generators.

Document 01's mutation is kept. If `outer` also uses `n` after the call, `n` must appear in its frame. The probe confirmed both save sets with the existing analysis ([scripts/01](../scripts/01-probe-status-lowering.mjs)).

## 5. The programs this accepts

A **guest** is a Mid program in which every imported function is a request to the outside. Calling one parks the process. Its arguments are the request, and its results are the reply. Nothing else reaches the world, so a guest is deterministic between requests. That fact carries the recovery of §8.

| Accepted | Refused, with a message naming the function and the reason |
|---|---|
| `i32`, `i64`, `f32`, `f64` values in frames | `v128`, references and `ptr` live across a site (legalize `ptr` first) |
| direct, recursive, indirect and tail calls | a tail call to an import, an import in a table |
| one memory of fixed size, mutable numeric globals | `memory.grow`, imported memories, globals or tables |
| tables that never change | instructions that write tables or drop segments, passive segments |
| any control flow | pending exceptions, a start function |

Each refusal is state the image would not carry. Adding one later means adding its state to the image, not changing the mechanism.

## 6. From a program to a guest

```text
  Mid program ──planStops──> StopPlan ──lower──> Guest
                  │ sites, fields, expected types    │ the same program with parking calls,
                  │ describe(): passive              │ an entry per site, word-level exports
                  └ program identity: a hash         └ the manifest the image is checked against
```

**Plan.** A function can stop if it calls an import, or calls a function that can stop, or makes an indirect call while such a function is in the table. A site is any such call. `tk.std.liveness(fn).across(sites)` gives the values each site keeps. Constants are rebuilt instead of saved. Sites are numbered in the original program, before anything is copied or optimized, so both hosts give a site the same number.

**Lower**, for each site, in place:

```text
before                           after
                                 r = call g(x)
  r = call g(x)                  br parked, unwind, rest(r)
  ...uses r, v                 unwind (cold):
                                 frame {site, v} at area + parked
                                 parked += frame size
                                 ret 0
                               rest(r):
                                 ...uses r, v
```

`parked` is the status global: the bytes of frames written so far. Zero means running. A call to an import becomes an unconditional park whose frame also holds the arguments. The frames go to pages added after the guest's memory, as Mid's profiler does for its counters. A chain that does not fit traps.

**Resume entries.** For each site, a new function holds the code reachable from `rest`. Its parameters are the kept values and then the results. A value defined inside a loop now has two definitions, the parameter and the loop's own, so its uses are repaired. The precise collector already solves that problem for reloaded roots, and its repair is reused.

**Exports.** The driver sees words only: an `i32` or an `i64`, floats as their bits. Each guest export gets `start:NAME`, and each site gets `resume:SITE`. Both return the status and the results. `globals.get`, `globals.set` and `memory.set` restore state. These are generated functions, so any engine that can call exports can host a guest, and packages/run needs no change.

### What Mid gains

Three operations, each with a test of its own, because rebuilding a finished module is Mid's job.

| Operation | What it does | First users |
|---|---|---|
| `appendFunction(module, ir, name, type, body)` | adds a function after the defined ones, so that no index moves | Courier |
| `continueAt(module, ir, block, keep, name)` | the function that computes what is left from a block on | Courier; a deoptimizer could use it |
| `removeUnusedImports(module, ir)` | drops function imports nothing names, and renumbers | Courier |

`repairUses` moves from the collector's file to `ssa.ts` and is exported, now that it has two clients.

## 7. Running, freezing and thawing

```ts
const guest = planStops(program).lower();

// the smallest caller
const p = Process.start(guest, nativeInstance, '_start');
while (p.request) p.reply(serve(p.request));
p.results;

// composed: move at every request
const q = Process.thaw(guest, web, p.freeze());

// passive: nothing runs
planStops(program).describe();
```

An `Engine` is what `nativeInstance` already returns: `invoke`, `snapshot` and `close`. `web` adapts a WebAssembly instance. A `Process` owns the chain of waiting frames and one engine. `freeze()` returns the image, closes the engine and ends the object: every later method throws. This is the local half of the rule that a process runs once. `image()` copies without ending anything, for checkpoints and inspection.

**The image** is JSON: the format, the program's identity, the number of the pending request, the frames outermost first, the mutable globals, and the runs of memory that differ from the program's initial memory. An `i64` is a decimal string.

`thaw` trusts nothing. It checks, in order: the size, the format and identity; the types and ranges of every field; that the innermost frame waits at an import and every other frame waits at a call; that each frame's function can be what the frame outside it called; the globals; and the memory runs. Each failure names its place. A well-formed image that never happened still passes, as document 01 §3 explains. Only the authority that stored the exact bytes can exclude that.

## 8. The home: one owner, and each effect once

The **home** holds the record of every process and performs its requests. Nodes reach it over channels whose identity it knows. It does not read a node's name from a message.

| Call | Accepted when | Effect |
|---|---|---|
| `admit(process, worker)` | PARKED for this node, or RUNNING by this same worker | RUNNING, next generation; returns the image |
| `request(process, generation, n, op, args, data)` | RUNNING at this generation | performs request *n*, or repeats its recorded reply |
| `park(process, generation, image, to)` | RUNNING at this generation, or already parked from it | PARKED for `to`; forgets replies before the image |
| `offer(process, to)` | PARKED, asked by the node that parked it or the one it is for | changes the destination |
| `finish(process, generation, results)` | RUNNING at this generation, or already finished from it | DONE |
| `recover(process)` | RUNNING; asked by the operator only | PARKED with the last image |

**Request numbers.** A process has at most one request outstanding, so its requests are numbered 1, 2, 3 and the number travels in the image. If request *n* has a recorded reply, the home returns it. If *n* is the next number, the home performs it and records the reply in the same transaction. Anything else is an error. A process that moves with a request pending sends it again from the new machine and gets the first reply.

**Recovery.** Document 01 leaves a worker that dies after admission to a later protocol. Determinism makes it small. The home keeps the last image and every reply since. A recovered process starts from that image and repeats its requests. It hears the recorded replies, so the world sees no effect twice, until it passes the point where the dead worker stopped. If a repeated request differs from the recorded one, the home refuses it, because the program or the image is not what it was. The old worker may still be alive. Its generation is stale, so its requests are refused.

**Durability.** Every accepted change is one line appended to a journal and synced before the answer leaves. Opening the journal replays it. An incomplete last line was never answered and is dropped. An in-memory journal serves tests.

The console and files live at the home in this version. A handle is an entry in the process's table there, so a move does not touch it. Local replicas (document 01 §8) would change where a request is served, not its number.

## 9. Showing that two architectures agree

Document 01 wants one gate job to capture and another to restore. Committing a captured image from each host would also do it. The first needs a data path between jobs that the gate does not offer. The second ties a test to the exact frames today's translator produces, so an unrelated compiler improvement would break it.

There is a simpler argument. At every stop, the test compares the native image with the one the WebAssembly engine produces on the same host. If x86-64 agrees with WebAssembly and AArch64 agrees with WebAssembly, the images of the two agree. The images compared are program state, not generated code, so this does not freeze any compiler output. One live move between uu and bling is recorded in the diary as a demonstration.

The argument assumes that WebAssembly is deterministic for the test programs. It is not for the bits of a NaN, which the programs avoid.

## 10. What to show, and where

| Property | Level |
|---|---|
| `continueAt` computes what the original computes from that block | Mid's interpreter, every block of small functions |
| the collector still repairs uses | its existing tests |
| sites, save sets, the mutation of §4, each refusal | the plan alone, nothing runs |
| a program that moves at every request prints what it prints unmoved | native and WebAssembly alternating |
| native and WebAssembly images are equal at every stop | both architectures |
| a later stop writes only new frames | counters, a recursive program |
| each malformed image is refused, naming its place | the decoder |
| no schedule runs a guest twice or strands it | the real `Home`, every schedule, as in §3 |
| a crash between any two journal lines loses nothing answered | the journal, cut at every line |
| messages lost, repeated and delayed change no output | two nodes, seeded faults |
| a killed worker's process finishes with each effect once | two nodes, killed at every request |

The programs: document 01's sum with several stops; a recursive one; one with `i64` and floating-point frames; one that calls through a table and makes tail calls; and the textbook's `wc`, whose reads and writes are real requests and whose output Chapter 18 already states.

## 11. Order of work

1. Mid's operations and their tests.
2. Plan and lowering, then the process and its image.
3. The home, its journal and the exhaustive schedules.
4. Nodes, the command line, a live move between uu and bling.
5. The workspace's guide and gate suite, one checkpoint, and a measured comparison with §2.

## 12. Not in this version

- **More state in the image:** growing memories, SIMD, references, exceptions, C's `ptr` frames. §5 says where each would be added.
- **Stops without a call,** such as a long loop. A compiler can insert a request there, and preemption needs one.
- **Resources that move,** such as a local replica of a file. §8 keeps them at the home.
- **A replicated home.** One home is one point of failure, and its journal only survives a restart.
- **Textbook chapters.** Document 01 §10 sketches the demonstration. The material is ready once the observations here exist.

## 13. As built, 2026-12-19

`os/courier` follows this document. Its [guide](../../../../../../os/courier/README.md) describes the result. These points differ or were settled while building.

- **§2, costs.** The hand-written kernel put the price of a call that can stop at nothing. The generated code agrees where calls are inlined. A recursive Fibonacci is about 40% slower: 1.00 to 1.38 ns per call natively, 1.15 to 1.62 ns as WebAssembly ([r11658](../sources/os002-courier.tsv)). The choice stands: the alternatives measured in §2 cost more on every call.
- **§6, the frame area** is 16 pages, and it lies *below* the guest's memory. §14 says why.
- **§7, `decode`** encodes what it has read and compares the bytes. That refuses unknown fields, repeated fields and memory runs that change nothing, without a rule for each.
- **§8, `admit` is called `work`.** A node asks for any process that waits for it and does not need to know names.
- **§8, `save`** stores an image of a running process. Recovery then repeats fewer requests, and the home can forget older answers.
- **§8, a new process has no image.** It starts at its entry, so the home never runs guest code.
- **§8, a change of node travels with the answer** to a request, and with every repetition of that answer. Sending it once lost moves.

## 14. Corrections after review, 2026-12-19

Another agent reviewed `c22d462` and found five defects (`02-courier-implementation-review.md` and `06-courier-review.test.mjs`, in the copy of this ticket in the main checkout). The checkpoint had passed with all of them. Each changed a rule of this design.

- **Frames go below the guest.** In pages after the guest's memory they were in its reach: an access just past the end, which must trap, read a frame. Now the frames have the lowest megabyte and the guest starts above it. Every load and store has its constant offset raised by that much. An address is unsigned and the sum does not wrap, so no guest access can reach below its own address 0, and the end of the guest's memory is the end of memory again. On WebAssembly and x86-64 that changes a constant and adds no instruction. AArch64 may need one, because a constant this large does not fit in its loads. A loop of nothing but loads and stores ran no slower natively on uu and 6% slower as WebAssembly ([r11921](../sources/os002-courier-2.tsv)). `memory.fill` and `memory.copy` have no offset, so each address they use is first probed by a load of the byte before it, which traps exactly when the operation should. Checking every access against the old layout would have cost a comparison each time. A second memory would be cleaner, but Mid has one.
- **`memory.size` is a constant before the plan is made,** since a guest's memory keeps its size. Replacing it later left a plan that kept an erased value.
- **An image may wait for any request the home can still answer, or for the next.** Demanding the newest one refused a recovered process that was repeating old requests when it was told to move or save. Forgetting the answers before an image is still safe, because images only move forward.
- **Only losing ownership is `Refused`.** A worker that hears it drops the process and asks for work. Any other error from the home ends the process with its reason. Before, a worker that still owned its process dropped it, got it back and repeated the same mistake for ever.
- **A record is written whole or the journal is finished.** A short write is continued. After a failed write or sync the journal accepts nothing more, because what its end holds is unknown.
- **`relocate(alive)` can be asked at any time.** A node can die after the home has named it as a destination and before the process gets there. Reacting once to its exit missed that.
