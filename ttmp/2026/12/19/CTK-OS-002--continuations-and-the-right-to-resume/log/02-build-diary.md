---
Title: Build diary
Ticket: CTK-OS-002
Status: active
Topics:
    - backend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The study of alternatives and the build of os/courier, step by step, with failures and measurements."
LastUpdated: 2026-12-19T17:37:02.49724902-05:00
WhatFor: "Follow why the design and code are as they are, and repeat the measurements."
WhenToUse: "When reviewing or continuing os/courier."
---

# Build diary

The [design diary](01-design-diary.md) records how document 01 was written, by another author. This one covers the study in [document 02](../design-doc/02-choosing-how-to-stop-compiled-code-and-how-to-hand-it-over.md) and the build. Entries are in the order the work happened.

## Step 1: Study the alternatives before building

A review of document 01 had ended with four suggested changes. Two rested on a small probe and two on reading. This step tested all four against their alternatives. Three held. The fourth, committing captured images, was replaced by a simpler argument, and the first changed in a detail that matters: the status word belongs in a global.

### Prompt Context

**User prompt (verbatim):** "ok, epand the scope to study your suggestions and alternatives. \n\nThen, implement, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)"

**Assistant interpretation:** Widen the ticket from a design for a colleague to a study of the suggestions against their alternatives, then build the result, with focused commits and this diary.

**Inferred user intent:** See portable continuations working, with choices that rest on evidence.

**Commit (docs):** 68d66f3, "docs(os): import the CTK-OS-002 design for portable continuations as handed over"

### What I did

- Made the worktree `compiler-toolkit-wt/courier` on branch `ctk-os-002/courier` from `b09a630`, and committed the ticket as it was handed over, so that later changes show as diffs.
- `scripts/01-probe-status-lowering.mjs`: the live sets of document 01's example, and a hand-written status lowering.
- `scripts/02-lowering-costs.mjs`: five lowerings of one kernel. `check` compares results on this laptop, `time` runs on uu through a `timing` request, with `gate/75-lowering-costs.ts` linked for this worktree. Request r11656, job j11657.
- `scripts/03-handoff-model.mjs`: every schedule of one hand-off under document 01's rules and under a one-decision variant.
- Wrote document 02 and marked the sections of document 01 it supersedes, leaving their text unchanged.

### Why

A lowering decides the cost of every call in every guest, and a protocol decides which failures lose a process. Both are expensive to change after the code around them exists.

### What worked

- The liveness analysis keeps `multiplier` and `n, i, s1`, as document 01 derived by hand. With `n` used after the call, `n` joins the outer frame.
- The search found both strands the review had predicted, and none under one decision.

### What didn't work

- The first run of `02-lowering-costs.mjs check` failed with `CompileError: WebAssembly.Module(): Compiling function #0:"leaf" failed: immutable global #0 cannot be assigned @+79`. A Mid `GlobalType` says `mutable`, and the script said `mut`.
- `gate wait r11656` reported PASS without copying the results. They were on uu under `~/ctk-uu/results/` and came back with `scp`.
- The first probe gave a void call the type `'void'`. Mid's is `''`. Nothing had verified that function.

### What I learned

- **A second result is not free natively.** Status as a result took 3.32 ns per call against 1.58 for a plain call. Status in a global took 1.58. I had expected the opposite.
- A driver transition costs 342 ns in process and 12.2 µs through `nativeInstance`. A measurement of document 01's design through that API would have measured the pipe.

### What was tricky to build

The search needs a definition of a stranded process. "No schedule continues to a run" also counts a winner that crashed after starting, which no hand-off rule can prevent. Excluding the states where the admitted worker is dead leaves exactly the losses the rules cause.

### What warrants a second pair of eyes

- My reading of document 01's rules in `03-handoff-model.mjs`. It takes "reading a past decision never produces another start" literally.
- The kernel in `02-lowering-costs.mjs` has a well-predicted branch and one cached global. It is close to the best case for a status check.

### What should be done in the future

Measure the generated lowering on a real program, where cold code and frame writes compete for space. Step 11.5 of document 02 plans it.

### Code review instructions

Start with document 02 §1. Run `node --conditions=ctk-source SCRIPT check` for script 02 and `node SCRIPT` for script 03, from the repository root.

### Technical details

Timing ran on uu's CPU 15 at 3,797 MHz with no other work in its cache group ([state](../sources/os002-lowering.state.txt)).

## Step 2: Continue a function from any block, in Mid

The lowering needs the code after a call as a function of its own. This step added that operation to Mid with the two others a finished module needs, and moved the collector's use repair to where both can share it. The property test is stronger than the examples in the design: it continues random programs from every block their runs enter.

### Prompt Context

**User prompt (verbatim):** see Step 1

**Assistant interpretation:** Build what document 02 §6 asks of Mid before anything depends on it.

**Inferred user intent:** Shared compiler operations in the shared package, with their own tests.

**Commit (docs):** 960dfa6, "docs(os): measure and model-check the alternatives, and specify portable continuations"

**Commit (code):** 3bdd203, "feat(mid): continue a function from any block, and extend a finished module"

### What I did

- `packages/mid/src/opt/continue.ts`: `continueAt`. `program.ts`: `appendFunction`. `opt/dead.ts`: `removeUnusedImports`. `ssa.ts`: `repairUses`, moved from `opt/gcroots.ts` unchanged but for its name and types. `functions.ts`: `internType`, which `addFunctionImport` now uses too.
- `packages/mid/test/continue.test.ts`: 60 random programs with branches, counted loops and early returns. At every block entry of two runs, the continuation from the values live there must give the run's result.
- Ran Mid's 116 tests with `TK_CHECKS` off and on.

### Why

A value kept across a stop inside a loop has two definitions in the continuation: the parameter it arrives in and the loop's own. The precise collector solves the same problem for reloaded roots.

### What worked

The test fails without the repair (`run rest2: out of fuel (ctx.fuel) in block end9`), so it does check it.

### What didn't work

- `TypeError: Cannot read properties of undefined (reading '0')` in `repairUses`. A parameter's type is read from the function's `meta.params`, which `appendFunction` sets after the body is built. The repair now runs after `appendFunction` returns.
- The test first called `v.op.eval` (it is `v.spec.eval`) and compared a result list with a single value.

### What I learned

Every use of a kept value can read the parameter first, with copied definitions added afterwards. That needs no order between copying a definition and copying its uses, which a loop does not give.

### What was tricky to build

Deciding what `keep` must contain. It is not "values defined outside the copy", because a loop can define a value after a use that the parameter feeds. It is the values live into the block, constants aside. An omission is an error that names the value.

### What warrants a second pair of eyes

- `repairUses` with the parameter as the primary value and the copied definitions as the others. The collector uses it the other way round.

### What should be done in the future

N/A

### Code review instructions

Read `continue.ts` from its header. Run `node --conditions=ctk-source --test test/continue.test.ts` in `packages/mid`.

### Technical details

`continueAt` copies blocks in reverse postorder from the given block. Constants defined outside the copy are made again in the new entry.

## Step 3: Stop, freeze and thaw compiled programs

Courier's core works. Compiled programs stop under nested, recursive, indirect and tail calls, and continue on another engine at every stop. At each of those stops the native image and the WebAssembly image are equal.

### Prompt Context

**User prompt (verbatim):** see Step 1

**Assistant interpretation:** Build document 02 §§5 to 7.

**Inferred user intent:** A real continuation, not a program written to be stopped.

### What I did

- `os/courier/src/`: `plan.ts`, `lower.ts`, `engine.ts`, `image.ts`, `process.ts`.
- `examples/programs.ts`: document 01's sum with several stops, a binary tree that asks at every node, all numeric types with two results from one request, table and tail calls. `examples/wc.wat` is the textbook's Chapter 18 program, copied from what `programs-16.js` generates.
- Three test files, 57 tests, checks off and on. The expected results come from the original programs on Mid's interpreter, whose imports answer directly.

### Why

`wc` tests the claim that matters most. It was written with no thought of being stopped, its requests read and write its memory, and the book already states its output.

### What worked

- The first complete run of the process tests passed on all six programs.
- `wc` prints `........\n12 244\n` after moving at all of its requests.

### What didn't work

- `calls:8:28: error: opcode not allowed: return_call`. wabt needs `{ tail_call: true }`. The message was hard to find: wabt is one minified line, and Node prints the throwing line first.
- `TypeError: v.replace is not a function`. Mid values have `replaceUses` and `erase`.
- The reference run failed inside `invoke` because I had passed a plain object where the interpreter wants a `FuncInst`.
- Two wrong tests. The sum computed `i + 1` before its stop, because JavaScript evaluates arguments in order. The forged-image test looked for the line count in a frame that keeps only the byte count.

### What I learned

- **Every import as a request** removed an option from the API and a class of errors. There is no import that runs natively and might hold state.
- Encoding a decoded image again and comparing the bytes rejects unknown fields, repeated fields and unchanged memory with one check.

### What was tricky to build

**Values that are replaced while sites are lowered.** Ending a block at a call turns its result into a block parameter. A later site may keep that result. `lower` records what replaced each value and looks it up when it writes a frame and when it makes the entry.

### What warrants a second pair of eyes

- The frame area lies just past the guest's memory. A guest access there, which would have trapped, reads or writes the area instead.
- `analyse`: the functions an indirect call can reach are those with the same type whose address is taken anywhere.

### What should be done in the future

Growing memories are the first refusal a C program will meet.

### Code review instructions

Start with `plan.ts`, then the header of `lower.ts`. Run `npm test -w os/courier`.

### Technical details

`wc` grows from 124 to 266 Mid values when it can stop at its ten sites, both counted after optimization.

## Step 4: One owner, and each request once

The home decides who runs a process and performs its requests. The tests run the real `Home` through every order of events in a small hand-off, and cut its journal around every line. Whole programs then run over channels that lose, repeat and delay messages, and through a worker killed at every message it sends.

### Prompt Context

**User prompt (verbatim):** see Step 1

**Assistant interpretation:** Build document 02 §8, and check the code itself where Step 1 checked a model.

**Inferred user intent:** A move that is safe when things fail, not only in the demonstration.

**Commit (code):** 4500211, "feat(os): courier stops compiled programs at their requests and continues them elsewhere" (Step 3)

**Commit (code):** ed519ef, "feat(os): a home that admits one worker and performs each request once"

### What I did

- `home.ts`, `services.ts`, `journal.ts`, `wire.ts`, `node.ts`.
- `test/home.test.ts`: every schedule with two crashes (2,138 states), one loss and one repetition (3,003), one loss and one crash (3,258), and a live worker given up by mistake (1,278). No state writes twice, and from every state the process can finish.
- `test/node.test.ts`: two programs on three nodes with seeded faults; a worker killed at each message, once before and once after the home hears it, with and without saved images.

### Why

In Step 1 the model showed document 01's rules stranding processes. Only the real class can show that the code follows the new rules.

### What worked

Recovery by repeating requests needed no code in the node. A recovered process asks as usual and hears recorded answers until it passes the point where the dead worker stopped.

### What didn't work

- `90 !== 0` stuck states with one mistake. The test's model retired a refused worker. The real node goes back to asking for work, and the model now does too.
- The node tests hung for 115 seconds: `'Promise resolution is still pending but the event loop has already resolved'`. `persistent` left its timer running when `send` rejected, so it went on sending into a broken channel for ever. The timer is now cleared either way, and a test covers it.
- `19 moves, generation 5`, only with `TK_CHECKS=1`. The home said "move" only in the first answer to a request. When that answer was lost, the repetition omitted it and the move never happened. The output was right, so only the count of moves showed it. Placement is now computed for every answer.

### What I learned

A repeated answer must be the whole answer. Leaving out the part that seemed optional was a silent loss.

### What was tricky to build

**When a late `park` is a repetition.** At first I recognised it by the generation of the stored image. Saving an image while running stores the same generation, so a real `park` after a `save` would have been ignored. The record now has `left`, the last generation that gave the process up.

### What warrants a second pair of eyes

- `Home.apply` is the only place state changes, and `commit` journals first. A failed append throws before anything changes.
- `offer` can be called by the node that parked the process or the one it waits for.

### What should be done in the future

- One home is one point of failure.
- The journal only grows.

### Code review instructions

Read the header of `home.ts`, then `request` and `park`. Run `npm test -w os/courier`.

### Technical details

`wc` makes 27 requests: one open, nine reads, eight dots, one close, and eight characters of the last two lines.

## Step 5: A process that moves between uu and bling

`wc` ran natively on uu (x86-64) and bling (AArch64) in turn, with the home on the laptop. With a move at every third request it crossed nine times in 238 to 270 bytes and printed the right counts. With bling's node killed, uu finished the run with the same output.

### Prompt Context

**User prompt (verbatim):** see Step 1

**Assistant interpretation:** Show the claim on two real machines.

**Inferred user intent:** Evidence that the idea in `os/IDEAS.md` works on hardware.

**Commit (code):** 794c2a5, "feat(os): run courier from the command line, with nodes on any machine"

### What I did

- `channel.ts` and `cli.ts`. A node is any command that talks on its standard input and output.
- `scripts/04-live-move.sh` copies the sources to both machines, runs, and removes the copies. Transcripts: `sources/04-live-move.txt` and `sources/04-live-move-bling-killed.txt`.
- `test/cli.test.ts`: nodes as processes, one that dies, and a journal cut twice in the middle of a line.

### Why

The gate compares each machine with WebAssembly. A live move also exercises compiling from the program's text on the other machine.

### What worked

The first run between the machines succeeded.

### What didn't work

With `BLING_LIFE=1.3` the run finished before the kill mattered. The kept transcript is from 1.1 seconds, where bling died holding generation 14 and uu continued as generation 15.

### What I learned

Sending the program as Mid text makes its hash enough for two machines to agree on every site. Each compiles for itself.

### What was tricky to build

A node's exit can be noticed before its last message is read. The command line then sends the parked process elsewhere, and the late question gets no work.

### What warrants a second pair of eyes

The command line takes a node's exit for its death. A node that hangs is never given up.

### What should be done in the future

N/A

### Code review instructions

`bash scripts/04-live-move.sh --every 3` from the repository root, with ssh to both machines.

### Technical details

The staged copies were in `~/ctk-uu/courier-demo` and `~/ctk-arm64/courier-demo`. Both are gone.

## Step 6: Costs, the guide and the gate

The generated lowering is measured, the workspace has its guide, and the gate runs its tests on both architectures. Being able to stop cost a program that only calls about 40% of its speed, which the hand-written study had not shown.

### Prompt Context

**User prompt (verbatim):** see Step 1

**Assistant interpretation:** Finish document 02 §11: guide, gate suite, measurement, checkpoint.

**Inferred user intent:** Work that others can use and that stays correct.

**Commit (code):** 8daa9b2, "docs(os): courier's guide, its gate suite on both architectures, and its costs"

**Commit (code):** 0cdfb4d, "fix(os): let thousands of waiting calls stop, and look files up by their own names"

### What I did

- `scripts/05-courier-costs.mjs`: results, code size and frames with `check`, times with `time`. Timing request r11658 passed on uu with no other work there: `sources/os002-courier.tsv`.
- `os/courier/README.md`, a line in `os/README.md`, `test/os/courier` in `.gate.d/10-suites-packages.ts`, and the planner's fixtures.
- Read the plan and the lowering again and fixed what I found.

Medians of nine rounds, ns per call:

| Kernel | Engine | No request | Same branch, to a trap | Able to stop |
|---|---|---:|---:|---:|
| loop | native | 1.323 | 1.320 | 1.320 |
| loop | WebAssembly | 1.318 | 1.318 | 1.317 |
| fib | native | 1.002 | 0.928 | 1.375 |
| fib | WebAssembly | 1.151 | 1.239 | 1.615 |

### Why

The study measured a lowering written by hand for one loop.

### What worked

Frames written follow document 02's estimate. The tree of depth 10 stops 2,047 times and writes 4,093 frames. Saving the whole stack each time would write 20,481.

### What didn't work

- `npm run plans:update` first removed 8,529 lines from the planner's fixtures. My ticket's `.local` gate script was linked and replaced the timing suite. After `npm run gate -- unlink` the change was 339 added lines.
- **The loop row does not measure calls.** The optimizer inlined the leaf in every build. It shows that inlining still works. `fib` and the study's kernel, which forbids inlining, measure calls.

### What I learned

The study's "global" kernel cost nothing because one loop's test is perfectly predicted beside a multiplication. `fib` has little else to do.

### What was tricky to build

Two defects that no test had shown:

- The frame area was one page, so a program a few thousand calls deep trapped when it stopped. It is now 1 MB. A test fills it exactly and then asks for one more frame.
- A guest that opened the path `constructor` found a property every JavaScript object has. The home now looks only at its own files.

### What warrants a second pair of eyes

Whether the 40% matters. It falls on calls that can reach a request and are not inlined.

### What should be done in the future

Measure a real program. Both kernels are small.

### Code review instructions

`node --conditions=ctk-source scripts/05-courier-costs.mjs check` prints sizes and frames. `npm run gate -- timing --label os002-courier`, with the ticket's gate folder linked, repeats the timing.

### Technical details

On uu, a stop with its reply took 8.9 µs on WebAssembly and 172 µs natively, where each step is a message to another process. A move to a fresh WebAssembly instance took 1.9 ms (medians, the tree of depth 7). These are from r11658, before the frame area grew to 1 MB.

## Step 7: Correct what a review found

Checkpoint r11660 passed on `0cdfb4d`: 2,964 items on uu and bling. Another agent's review of the same code then showed five defects, four with failing tests. All five were real. They are fixed, and the tests that missed them are stronger.

### Prompt Context

**User prompt (verbatim):** see Step 1. The review was asked of another agent. I found it in the main checkout's copy of this ticket while comparing the two folders: `log/02-courier-implementation-review.md` and `scripts/06-courier-review.test.mjs`.

**Assistant interpretation:** Treat the review as bug reports on my own work, check each one, and fix what is wrong.

**Inferred user intent:** An implementation that holds, not one that passes its author's tests.

**Commit (code):** 71132e0, "fix(os): keep courier's frames out of the guest's reach, and recover while moving"

**Commit (docs):** 7e4fd69, "docs(os): the costs after the frames moved, with a kernel of loads and stores"

### What I did

- Ran the reviewer's file against `c22d462`: 1 passed, 4 failed, as reported. After the fixes all 5 pass.
- Wrote the new rules into document 02 §14.
- **Frames below the guest.** `raise` in `lower.ts` adds 1 MB to the constant offset of every access. Eight kinds of access are tested at the end of memory, past it and at addresses that wrap, on both engines.
- **`memory.size`** becomes a constant before planning.
- **The home** accepts an image at any request it can still answer. Only lost ownership is `Refused`. `relocate` replaces the single reaction to a node's exit.
- **The journal** finishes short writes and takes nothing after a failure.
- `schedules.test.ts` replaces the old exploration. `node.test.ts` restarts a home after every journal record, with moves and saves both on.
- Timed again (r11921) and repeated both live moves from `7e4fd69`. The script now refuses uncommitted sources.

### Why

The old tests covered moves, recovery and saves separately. The defect in recovery needed two of them together.

### What worked

The new exploration finds the recovery defect. With the old rule and one live worker given up by mistake, 162 of its 2,038 states can never finish. With the new rule none can be stuck.

### What didn't work

- **Two claims in earlier steps were wrong.** Step 3 says the native and WebAssembly images are equal at each stop. The test passed the native process to WebAssembly at every other stop, so half of those comparisons were WebAssembly with itself. Two processes that never move are now compared at every stop, and they do agree. Step 4 says no schedule strands a process. That held for a process that made one request and never moved twice.
- The first version of the new exploration did not end. A process could be handed back for ever, and each round raised its generation. Hand-backs now have a budget.
- The first kill run proved nothing: bling died before it was given the process. `BLING_LIFE=1.55` has it die holding generation 10.

### What I learned

- An area the guest should not see needs a test that tries to see it. I had written the defect into the guide as a limitation, when moving the frames removed it.
- `Refused` meant both "not yours" and "not valid". The worker could act on only one of them.

### What was tricky to build

`memory.fill` and `memory.copy` take addresses without an offset, and adding 1 MB to an address near 4 GB wraps into the frames. Each is preceded by a volatile load of the byte before the address. It traps exactly when the address is past the guest's end, also for a fill of no bytes.

### What warrants a second pair of eyes

- `raise` relies on `accessWidth` to name every operation that reads or writes memory. An operation added to Mid without it would keep its old address.
- The journal's behavior after a failed `fsync`. The record may be on the disk although nobody was told. Opening the journal again then shows a request that was performed and never answered, and the process hears its answer.

### What should be done in the future

The 6% on WebAssembly is measured and not explained. Frames in a second memory would avoid it, once Mid has one.

### Code review instructions

Read document 02 §14, then `raise` in `lower.ts` and `waiting` and `relocate` in `home.ts`. Run `npm test -w os/courier`.

### Technical details

Medians of nine rounds, ns per step, r11921. uu had ten cores of other work during the run, none on the timing CPUs.

| Kernel | Engine | No request | Able to stop |
|---|---|---:|---:|
| loads and stores | native | 2.999 | 2.884 |
| loads and stores | WebAssembly | 3.099 | 3.284 |
| fib | native | 1.010 | 1.390 |
| fib | WebAssembly | 1.172 | 1.616 |

A stop with its reply took 17.6 µs on WebAssembly and 260 µs natively, and a move 3.9 ms. All are higher than in r11658. The load on uu and the larger memory both changed between the runs, so these runs do not say which is the cause.

## Step 8: The checkpoint on the corrected code

Checkpoint r11923 passed on `9a57d9f`, on uu and bling. It has 2,968 items, of which 59 ran and 2,909 were proven by earlier runs on the same inputs. Courier's 99 tests passed in both checks modes on both architectures.

- **Prompt:** see Step 1.
- **Evidence:** `sources/r11923-checkpoint.txt`. The first checkpoint, on `0cdfb4d`, is `sources/r11660-checkpoint.txt`.
- **Delivery:** the study and the guide went to the reMarkable before the review, as "CTK-OS-002 Courier - Stopping and Handing Over Compiled Code". The corrected version goes there under its own name.
- **Not done:** nothing is pushed, there is no pull request, and GitHub's CI has not run. No large program has been measured.
- **Review first:** document 02 §14, then `os/courier/src/home.ts` and `lower.ts`.
