# Newcomer review: Part III, second half (Chapters 14 and 15)

Reader: a JavaScript web developer with no OS or compiler background. I skimmed Chapters 0 to 13 as the brief says (opening paragraph, headings, sentences with bold terms, Key points) and read Chapters 14 and 15 straight through, looking at each figure, walkthrough frame and Try-it sketch frame where the text sends me. I counted everything I could count myself.

Severity scale: **high** means I could not follow a core idea of the chapter; **medium** means I got stuck or came away with a wrong picture until something later, or nothing, fixed it; **low** means friction. The brief caps low findings at ten. I read that as ten in total for the review and chose the ten that would help most. Lesser problems are left out or appear only in the term inventories.

---

## Chapter 14

### Findings

**14-M1. §14.2: "version" and the client letters mean different things in different sections**
- Quotes: "OS-8 (§14.6) loads client programs the way Erlang loads modules."; table row "killed, its queued call dropped"; §14.5 "Client A was linked against version 1's functions"; §14.5 "Version 3 of the meter renames `count` to `samples`".
- Category: confusing or contradictory. Severity: **medium**.
- Student: The chapter's example is the meter, so I read the §14.2 table as hot code loading *of the meter*. Figure 14.1 even has a "meter (service)" row that its caption never mentions. Only the word "client programs" says otherwise. Nothing says what the client programs do, why the meter is not hot-loaded too, or what A's "queued call" was and what happened to the caller. In §14.5 "Client A was linked against version 1's functions": I took that to be the A that was killed at tick 120 and wondered why it was still calling. In §14.6 the clients are A, B and C, and A and B are alive through the whole run. So the same letters name processes of a different run. "Version 1/2/3" names client-program generations in §14.2 and meter versions from §14.3 on, and "version 3" is a client program that runs in §14.2 but a meter the kernel refuses in §14.5. The §14.8 API keeps both: `k.load`/`k.launch` against `k.service`/`k.update`. I worked out the split only when I reached that API.
- Fix: Give the §14.2 processes other names (P, Q, R) and call the client versions "generations", the word `k.load` already returns. Add one sentence: "OS-8 hot-loads client programs, whose state lives in their own processes. It does not hot-load the meter, which keeps state for others; that needs §14.3 and §14.4." Say that A's queued call was a call to the meter, and that it is dropped with A.

**14-M2. §14.2 and §14.5: the PatchOS passages are a source-file tour in terms the book never defined**
- Quotes: "Each window is bound, when it mounts, to a digest of the code it runs"; "`install({ simulation, previous })` in `workbench/workstation/programs.ts` fails with "Select the current installation"".
- Category: assumes-background / number-noise. Severity: **medium**.
- Student: All I remember of PatchOS is a broker that checks and revokes grants (Chapters 3 and 10). Here it suddenly has packages, generation numbers, windows that "mount", a "digest", "executables" and a `simulation` argument, plus six file and function names. "Mount" means something else in Chapter 9, where a file server's tree is mounted. I guessed it is React's "a component mounts". I also guessed that a digest is a hash of the code bytes. The §14.5 paragraph is about two installers racing to replace the same version (a compare-and-swap guard), not about versioned interfaces, and I could not see what it adds to the three rules just stated.
- Fix: Add one sentence on what PatchOS is: a browser desktop whose apps are WebAssembly packages shown in windows. Gloss "digest" as "a hash of the code's bytes" and say "opens" for "mounts". Move the file and function names to Further reading, which already lists them. In §14.5, say plainly that `previous` is a guard against two concurrent updates, or cut the paragraph.

**14-M3. §14.3, Figure 14.2: the figure's claim needs a state transfer the figure does not draw**
- Quotes: caption, "Resumed in version 2, the call adds 2 to the peak and never touches the total."; figure panels "memory (version 1 layout)" with "total @4: not yet + 2" = 33, and in red "stores at address 4: peak 0 → 2".
- Category: figure-or-code / confusing. Severity: **medium**.
- Student: I resumed the frame by hand. Version 2's instruction 8 is `i32.load` with the stack `[4, 4]`. Against the memory the figure draws, which is version 1's layout with 33 at address 4, the load reads 33, adds 2 and stores 35 at address 4. The peak is not 0 → 2. The red line holds only if the memory had already been converted to version 2's layout (count 7 @0, peak 0 @4, total 33 @8). That is a state transfer, which the chapter introduces only in §14.4. The next paragraph's "addresses computed for the old layout" assumes the same unstated conversion. I also could not tell why there are two 4s. Both are labelled "address of total". I had to work out that the lower one is the store address pushed by instruction 6 and the upper one the load address pushed by instruction 7, the same pattern as instructions 0 and 1. The chapter never says that a store takes its address first and its value on top.
- Fix: Start the caption with "Suppose the kernel converted the memory to version 2's layout (§14.4) and moved the frame", and draw that converted memory next to the version 1 memory. Label the stack entries "store address (from 6)" and "load address (from 7)". In §14.1, add one clause: "`i32.store` takes the address pushed first and the value on top, so each sequence pushes its address twice."

**14-M4. §14.2 and §14.3: calls are queued and held before the chapter says what a call to a service is**
- Quotes: "killed, its queued call dropped" (§14.2); "When an update is due, the kernel holds the service: calls that arrive are queued and not started." (§14.3).
- Category: order. Severity: **medium**.
- Student: In Chapter 8 a client called a server by sending a message to a process that runs a receive loop. Here the meter is a module of exported functions, and a WebAssembly call is synchronous, so I could not see how a call could wait in a queue. The §14.3 Careful callout then says a server with a receive loop can never be updated, so OS-4's servers from Chapter 8 are exactly the wrong kind. The mechanism arrives only in §14.6, a hundred lines later: the client's import queues the request and suspends the client with `Machine.SUSPEND`, the kernel calls the export, and the kernel resumes the client with the result. Until then I was guessing.
- Fix: Move the §14.6 paragraph "A call from a client to a service is synchronous message passing (Chapter 8) built on the teaching machine's suspension (Chapter 5)…", and Figure 14.4 with it, to the end of §14.1 where the meter is introduced. Add "so a call can wait in the kernel's queue while its client is suspended". Say there, too, that OS-8's services are not Chapter 8's loop servers.

**14-L1. §14.3, §14.6 and the Try it: tick arithmetic and the tick convention**
- Quote: "The call returns at tick 201 with the correct count, 7, and the kernel swaps then, 11 ticks after the update fell due."
- Category: order / number-noise. Severity: low.
- Student: At tick 190 the call has 7 instructions left (8 to 14), and Chapter 5 told me a tick is one instruction, so I expected 197. Only §14.6 says the clients run three steps each between the meter's three-step quanta. There are also two conventions: Figure 14.2's "snapshot at tick 190" shows "next instruction 8", while Walkthrough frame 1's "after tick 190" shows "next instruction 9". The Try it says "the count becomes 7 at tick 185", but Figure 14.5 marks the count store at tick 184. All of these fit once "at tick t" means "before tick t executes", but the chapter never says so.
- Fix: In §14.3, add "(the clients run between the meter's steps; §14.6)". State the convention once: "at tick t" means the state before tick t executes.

**14-L2. §14.6 condensed code: a discarded argument and an undefined variable**
- Quotes: "`args.pop();`"; "`due(u) {` … `svc.provides.flatMap(…)`".
- Category: figure-or-code. Severity: low.
- Student: `args.pop()` throws away the last argument of every client import, and nothing says what that argument is. I guessed that the teaching machine passes itself as an extra last argument, and Chapter 15's `takeMachine(a)` later suggests the same. `svc` is used in `due(u)` but is not its parameter, and `'done'` in `this.reply(…)` is unexplained.
- Fix: Add a comment such as `// the teaching machine passes itself last; the kernel does not need it here`. Write `due(svc, u)`.

**14-L3. §14.6: the reference meter cannot answer C**
- Quotes: "compares every reply with the reply of a meter that was never updated"; row "none … C cannot link".
- Category: confusing or contradictory. Severity: low.
- Student: A meter that was never updated cannot serve C at all, yet the last row counts "C's peak, 6 instead of 9" as wrong. So the reference is a correct meter that kept every sample, not an un-updated one. With that reference all five rows check out (see below), but I needed it to make the 9, 3 and 4 come out right.
- Fix: Say "compares every reply with a correct meter (for C's peak, 9, the largest sample ever sent)". Rename the sketch heading "WHAT AN UN-UPDATED METER SAYS" to match.

**14-L4. §14.2 and §14.3: terms in the Erlang, K42 and Theseus examples that are never glossed**
- Quotes: "as long as it makes local calls"; "with their qualified tail call"; "tagged with a generation number"; "loads the new cells into an empty namespace".
- Category: undefined-term. Severity: low.
- Student: I guessed that a "local call" is a call without the module prefix. I don't know what a tail call is. I could not see how counting threads per generation detects quiescence. "Namespace" is not Chapter 9's name space. "Inter-task messages" uses "task", which the book never defines.
- Fix: Add a few words each. A local call is `loop(State)` without `m:`. A tail call is a call that is the last thing a function does. K42 says that once no thread of the old generation is alive, no call is inside the object. Theseus's namespace is its set of loaded cells and their symbols.

**14-L5. §14.3: "component" is used in a new, generic sense**
- Quote: "A component is in quiescence, or quiescent, when no call is executing inside it".
- Category: undefined-term. Severity: low.
- Student: Chapter 3 defined a component as core modules packaged with a WIT description. Here "component" covers the meter (a plain module), K42's objects and Theseus's cells, and the chapter title uses it too. Then §14.7's "component state" goes back to the Chapter 3 meaning. I was unsure whether quiescence was a Component Model notion.
- Fix: Before the definition, add "Here a component means any unit that is replaced as a whole: a service, an object, a cell."

### Counts and claims checked (Chapter 14)

- `add`, version 1: 14 instructions (0 to 13) plus `end` = 15 steps. Agrees.
- `add`, version 2 (Figure 14.2, right): 24 instructions plus `end` = 25 steps. Agrees with §14.6's "25 steps instead of 15". Instructions 12 to 21 store max(x, peak). Checked with `select`.
- Figure 14.2 state: the stack `[4, 4]` at instruction 8 comes from 6 and 7. Count 7 and total 33 = 5 + 3 + 8 (A) + 7 + 1 + 9 (B), the first three samples of each client. Agrees. The figure's red claim does not follow from the memory it draws (14-M3).
- Figure 14.3: 0x23 = 35 = 33 + 2. "20 bytes" = 5 words × 4. Agrees.
- Walkthrough 14.1: call 7 = A.add(2) and call 8 = B.add(2), which agrees with the sample lists. After tick 300, count 10, peak 6, total 48 = 35 + 2 + 6 + 5. Agrees. Frame 1's "next instruction 9" against Figure 14.2's "8" is a convention mismatch (14-L1).
- §14.6 table, every row:
  - none: 12 calls and 28 + 27 = 55.
  - fresh: 6 calls after the swap, total 2+6+5+4+3+4 = 24, and 9 wrong replies (6 adds, 2 totals, C's peak).
  - old bytes: 13 and 24, a peak of 35, 3 wrong replies.
  - no quiescence: 13 and 33 + 24 = 57, 4 wrong replies (the −4, 2 totals, the peak).
  - quiescence: 13 and 59, 1 wrong reply.
  All agree, given the reference fix in 14-L3.
- Figure 14.5: I read the tick positions off the marks. Count store of call 7 at 184, total store at 196, B's call at 197, call 7's `end` at 200, swap at 201, call 8 from 204. In the bottom panel call 8 starts at 200. All agree with the text and the caption.
- Second Try it (update at tick 170): call 6's total store is at tick 168, so at 170 the call has done both stores and is about to return. Agrees.
- Sketch frame at tick 200: "next instruction 14" (the `end`) and B's call 8 queued. Agrees with Figure 14.5.

### Term inventory (Chapter 14)

| term / notation | first used | defined | note |
|---|---|---|---|
| service | opening para | §14.6 (italic: "a module with no `_start`") | used loosely for 170 lines before |
| live update | title, §14.2 | never | used as a synonym of DSU |
| hot code loading | title | §14.2 (bold) | |
| versioned interface | opening para | §14.5 (bold) | |
| OS-8, Patchwork | opening para | §14.6 | |
| server | §14.1 | Ch 8 | |
| PatchOS, grants | §14.1 | never in this chapter (Ch 3 broker, in passing) | 14-M2 |
| dynamic software update (DSU) | §14.1 | §14.1 (bold) | |
| patch | §14.1 | §14.1 (italic) | |
| proof-carrying code, typed assembly language | §14.1 | Ch 11 | |
| layout | §14.1 | informal, clear from the example | |
| read-modify-write | §14.1 | never | inferable |
| `i32.load`/`i32.store` operand order | §14.1 listing | never | 14-M3 |
| local call, fully qualified call, `m:loop(State)` | §14.2 | never / named in §14.3 | 14-L4 |
| `code_change`, `{ok, NewState}` | §14.2 | in passing | Erlang tuple notation never explained |
| generation number | §14.2 (PatchOS), §14.3 (K42) | never | 14-L4 |
| digest, window, mounts, executable | §14.2 | never | 14-M2; clashes with Ch 9's "mount" |
| tick | §14.2 table | Ch 5; restated §14.6 | 14-L1 |
| `k.load`, `k.launch` | §14.2 | §14.2, §14.8 | |
| quiescence, quiescent | §14.3 | §14.3 (bold) | |
| frame, program counter, operand stack, locals | §14.3 | Ch 1 | |
| snapshot, `m.snapshot()` | Figure 14.2 | §14.4 (described) | Ch 5 used it |
| component | §14.3 | Ch 3 (other sense) | 14-L5 |
| kernel thread | §14.3 | Ch 5 (heading only) | |
| mediator, interpose | §14.3 | in passing | |
| update point | §14.3 | §14.3 (italic) | |
| hold | §14.3 | §14.3 (italic) | |
| tail call | §14.3 Careful | never | 14-L4 |
| cells, Theseus | §14.3 | Ch 13 | re-introduced |
| namespace (Theseus) | §14.3 | never | not Ch 9's name space |
| relocations | §14.3 | Ch 3 | |
| task, inter-task messages | §14.3 | never | |
| state transfer | §14.4 | §14.4 (bold) | |
| state transfer function | §14.4 | §14.4 (bold) | |
| transfer function (verifier) | §14.4 | Ch 12 | the contrast is drawn explicitly; good |
| bytes copied | §14.4 | Ch 3 | widened here to snapshot reads; not said |
| state transformer | §14.4 (line before its gloss) | §14.4 (italic) | used one paragraph early |
| in place | §14.4 Careful | §14.4 | |
| WIT, component model | §14.5 | Ch 3 | |
| `pkg:name/iface@x.y.z`, `@since`, semantic versioning, package | §14.5 | partly; semver never | a JS developer knows semver from npm |
| composition, composition tools | §14.5 | never | |
| provides, links (rules) | §14.5 | §14.5 | |
| round-robin, quantum | §14.6 | Ch 6 | |
| synchronous message passing | §14.6 | Ch 8 | |
| `Machine.SUSPEND` | §14.6 code | Ch 5 | |
| crossing | §14.6 | Ch 1 | |
| EINTR | §14.6 | glossed ("interrupted") | |
| WebAssembly's garbage-collected structures | §14.7 | never | Ch 7 covers GC in general only |
| live migration | §14.7 title | Ch 16 to 18 | |
| fuel | §14.8 API | Ch 6 | |

### What worked (Chapter 14), keep it

- The table of three disagreements in §14.1 is the spine of the chapter: each section answers one row, and the Key points follow it.
- One small running example, the meter going from version 1 to version 2 with a field inserted in the middle, carries the whole chapter. Every number I could check agrees.
- Figure 14.3 shows the transfer at byte level, with the raw-copy failure drawn beneath it. I could check it to the byte.
- The five-row table in §14.6 can be reproduced by hand from the two sample lists. That is the best kind of evidence for a newcomer, and I reproduced all five rows.
- The two Careful callouts (a looping server is never quiescent; an in-place transfer must read before it writes) are exactly where I would have gone wrong.
- "What the update needed from the kernel was not speed but position" ties the chapter back to the kernel's interposition in Chapters 3 and 8.
- The explicit contrast between a state transfer function and Chapter 12's transfer function.
- The second Try it (update at tick 170) teaches that a lost call can still have done all its work.

---

## Chapter 15

### Findings

**15-M1. §15.2: the suggestion to swap instances contradicts Chapter 14's lesson**
- Quote: "by recompiling the module with the probe and swapping instances, as OS-8 swapped services in Chapter 14".
- Category: confusing or contradictory. Severity: **medium**.
- Student: Chapter 14 taught me two things. A function that loops is never quiescent, and moving a frame into new code breaks because the instruction positions and addresses mean something else there (Figure 14.2). `race` spends its whole run inside one call of `_start`. Inserting the probe's five instructions after `loop $work` shifts every instruction after it, so the frame's pc would point at the wrong instruction, exactly the "same pc" problem. OS-8 also swapped only between calls of exports. I could not see how a host would enable a probe in the middle of `race` this way.
- Fix: Say when the swap is possible. It works at the next call of an export, or only if the kernel maps every frame's pc from the old code to the new, which Chapter 14 showed the teaching machine cannot do in general. Or drop "as OS-8 swapped services".

**15-M2. §15.2 and §15.6: PatchOS's "statement checkpoints" are not checkpoints in this chapter's sense**
- Quotes: "What it calls statement checkpoints (§15.6) are guarded probes"; §15.6 "Each statement checkpoint of §15.2 appends a row".
- Category: confusing or contradictory / number-noise. Severity: **medium**.
- Student: The pointer "(§15.6)" made me expect §15.6's meaning. Then §15.6 defines a checkpoint as "a copy of a program's complete state", while PatchOS's "checkpoint" is a probe that appends a row of description. For a page I held two meanings of the one bold word. Around it sit `__patchTrace`, `.debug()`, builders, the broker, `holdDeadline`, `policy.history`, `policy.wire`, 2,048 rows, 131,072 bytes and 180 characters. The point, that PatchOS travels through a trace and cannot replay, is good but buried.
- Fix: Write "What PatchOS calls statement checkpoints are, in this chapter's terms, guarded probes, not checkpoints (§15.6)". Keep one number (the row limit) and move the file names, policy names and other limits to Further reading.

**15-M3. §15.5: the rr paragraph needs processor background the book never gave**
- Quotes: "A signal must be delivered at the same instruction on replay, so rr counts retired conditional branches with the processor's performance counters"; "It traps the instruction that reads the time-stamp counter".
- Category: assumes-background / difficulty-jump. Severity: **medium**.
- Student: "Signal" appeared once, in passing, in Chapter 4's guard-page sentence, and was never defined. I don't know what "retired" means, what a performance counter is, why branches are "the one count that is deterministic", or what a time-stamp counter is. I guessed that a signal is like Ctrl-C interrupting a process at some arbitrary instruction, and that the time-stamp counter is a clock any program can read without asking the kernel. The Key points repeat the jargon ("count branches to place signals").
- Fix: Add one clause each. A signal is the Unix kernel interrupting a process at an arbitrary instruction to run a handler, the user-level twin of an interrupt (§1.2). A performance counter is a processor register that counts events such as completed ("retired") branches. The time-stamp counter is a cycle clock any instruction can read, an input that bypasses the system-call boundary. That last point is the one that matters: it is a hidden import.

**15-M4. §15.5: the recorder code uses names it never explains**
- Quotes: "`const m = takeMachine(a), before = m ? m.memory.slice() : null;`"; "`const e = { i, args: a.map((x) => x | 0), step: m ? m.counters.steps : null };`".
- Category: figure-or-code. Severity: **medium**.
- Student: This is the chapter's central code and I could not read it line by line. I don't know what `takeMachine` takes out of `a`, why `m` can be null, what `i` is (the import's index? the entry's number?), or what `diff` returns. Chapter 14's `args.pop()` suggests that the teaching machine passes itself as an extra last argument, so I guessed that `m` is null on the browser's engine. But then the recorder cannot see memory writes there. Does recording only work on the teaching machine? The text never says.
- Fix: Add one sentence before the listing: "On the teaching machine each host function receives the machine as an extra last argument; `takeMachine` removes it. On the browser's engine there is none, so recording happens on the teaching machine." Add comments for `i` (which import) and for `diff` (a list of changed byte ranges).

**15-M5. §15.5 Walkthrough 15.1, last frame, and §15.7: the "changed program" is not shown, and the reported step depends on the change**
- Quotes: caption, "The last frame replays the same log against a changed program."; §15.7, "a version of the program that does not change the case of letters fails at the guest's second `putc`".
- Category: figure-or-code. Severity: **medium**.
- Student: I compared frame 5's listing with frame 4's line by line, and they are identical, `i32.const 32` and `i32.sub` at 14 and 15 included. So I could not see the change. I counted the steps. In the original, the second `putc` is step 34 (16 steps for `H` with `block` and `loop`, then 18 more for `i` including the 5 of the case conversion), which agrees with frame 3. If the change is the natural one, a range test that never succeeds or the `if` block removed, the second `putc` comes at step 29 or 17, not 34. The figure's "at step 34" therefore implies a change that keeps the step count, such as `i32.const 32` → `i32.const 0`, but nothing says so.
- Fix: Draw the changed program's listing in the last frame, with the changed line in red, and name the change in §15.7.

**15-L1. §15.1, Figure 15.1: `$print` is called but neither imported nor defined**
- Quote: "`call $print)`" in a module whose imports are only `os.time` and `os.putc`.
- Category: order / figure-or-code. Severity: low.
- Student: Chapter 1 taught me that validation rejects a module that names a function that does not exist, so Figure 15.1's module looked invalid. The explanation ("is in `lib/programs-15.js` and is not shown") comes only after the figure, in §15.2.
- Fix: Add to Figure 15.1's caption: "`$print`, not shown, writes n in decimal through `putc`."

**15-L2. §15.3: the sampling example in the text and in the figure use different intervals**
- Quote: "Sampling every 9 steps keeps 456 samples, and 445 of them are the same instruction, `br_if $done`."
- Category: confusing or contradictory. Severity: low.
- Student: The text gives every 9 steps (456 samples, 445 on `br_if`). The figure's right panel is every 99th step (42 samples, 40 on `br_if`). Both are correct, and I checked both, but for a moment I thought the figure contradicted the text.
- Fix: Use 99 in the text, or add "the figure uses 99 = 11 × 9, which locks step the same way with fewer samples".

**15-L3. §15.4: the deterministic profile's treatment of threads is left unsaid**
- Quote: "defines a deterministic profile that removes the first and the third".
- Category: confusing or contradictory. Severity: low.
- Student: The list has four items. The sentence covers the first (NaNs), the third (relaxed instructions) and the fourth (`memory.grow`, on purpose), and is silent on the second, threads. I could not tell whether the profile makes shared-memory threads deterministic.
- Fix: Add one clause on what the profile does about threads.

**15-L4. §15.5: why only Part I kernels? The answer comes two sections later**
- Quote: "`lib/replay15.js` does the same for any kernel of Part I".
- Category: order / motivation. Severity: low.
- Student: After seven chapters of OS-2 to OS-8 I wondered why the recorder goes back to OS-0 and OS-1. The reasons are §15.7's three bullets: effects arrive only through imports, they happen during the call, and imports do not suspend. Until then it looked arbitrary. The bullets also describe exactly OS-2's suspension (Chapter 5), OS-4's shared ring (Chapter 8) and Chapter 9's completion queue, where the kernel writes into guest memory outside a call, but none of those is named.
- Fix: At the end of the §15.5 sentence, add "(§15.7 says why: their imports neither suspend nor write outside a call, unlike OS-2's waits or Chapter 9's completion queue)".

**15-L5. §15.5: "run of written bytes" uses "run" in a second sense**
- Quote: "at four bytes per result and eight bytes per run of written bytes plus the bytes".
- Category: undefined-term. Severity: low.
- Student: Everywhere else in the chapter "run" means an execution ("a run of 4,103 steps"). Here it means a contiguous range of bytes, which matters for the `cat` row ("161 bytes written in 11 runs").
- Fix: Write "per contiguous range of written bytes".

### Counts and claims checked (Chapter 15)

- `race`'s loop body is 9 instructions. The probe adds 5. Disabled, it costs `global.get` and a false `if`, which skips its `end` as in Chapter 4, giving 11 steps. Enabled, 14. Agrees with Figure 15.1.
- 55, 45 and 35 at 5 ms: the clock is read at step 0, so `$end` = 5, and the loop's clock checks fall at 6 + 9k, 8 + 11k and 11 + 14k, which first reach 500 at k = 55, 45 and 35. Agrees. At 10 ms: 111, 91 and 71. Agrees with Figure 15.2.
- Crossings in the §15.2 table: 61 = 1 + 57 `time` + 3 `putc` ("55\n"); 97 = 1 + 47 + 46 hits + 3; 51 = 1 + 47 + 3; 77 = 1 + 37 + 36 hits + 3. Hits 46 and 36. All agree.
- Steps 575/577/577/575: consistent with `$print` costing 13 + 27 per digit, which I inferred from the 5 ms and 40 ms runs (67 steps for two digits, 94 for three). Agrees.
- Figure 15.3: the first four loop instructions run 445 times and the rest 444. At period 100, 40 of 42 samples fall in the loop. Agrees. The gcd rule holds for 100, 99 and the 14-step loop. The Try it's predictions all hold: 285 iterations, gcd(99,14) = gcd(27,14) = 1, gcd(100,14) = gcd(18,14) = 2, gcd(28,14) = gcd(98,14) = 14.
- Sketch at step 5000: 451 crossings = 1 + 446 + 4. Agrees.
- `upper` replay: 19 entries and 10 `getc` results = 40 bytes. My count is 149 steps = 2 + 6×14 + 3×19 + 5 + 1, and the second `putc` falls at step 34. Both agree with Walkthrough 15.1. Frame 5 does not show its change (15-M5).
- Log table: hello 80 = 12·6 + 8 with 7 crossings (Chapter 1's formula); echo 19 = 4 + 8 + 7; race 228 = 57 × 4 and 1,784 = 446 × 4; cat 285 = 9×4 + 11×8 + 161, with 161 = 171 − 10 (Chapter 3's 171-byte file). All agree.
- Checkpoint table: every count, byte total, mean and worst case agrees. For example 975.5 = (2·2000·999.5 + 104·51.5) / 4104, and 1,114,112 = 17 × 65,536.
- Scrubber frame at 2,600: n = 288, the last entry consumed is 289 (25 ms), and 291 crossings. Agrees.
- Exercise shape N(C − 1)/2: agrees.

### Term inventory (Chapter 15)

| term / notation | first used | defined | note |
|---|---|---|---|
| observability | title | never | |
| record/replay, record and replay | title | §15.5 (bold) | |
| determinism, deterministic execution | title | §15.4 (bold) | |
| probe | opening para | §15.1 (bold) | |
| tracing, trace | opening para | §15.1 (bold) | |
| probe effect | opening para | §15.2 (bold) | |
| sampling | opening para | §15.3 (bold) | |
| checkpoint | opening para; PatchOS sense in §15.2 | §15.6 (bold) | 15-M2: two meanings |
| debugger | opening para | never | assumed; fine for a programmer |
| enabled / disabled probe | §15.1 | §15.1 (italic) | |
| DTrace, provider, function-boundary provider, D, predicate, aggregation | §15.1 | in passing | dense, but glossed |
| kprobe, uprobe, tracepoint | §15.1 | glossed in passing | |
| USDT probe | §15.1 | never | |
| eBPF | §15.1 | Ch 2, Ch 12 | |
| instrumentation | §15.1 | Ch 2 (refined here, explicitly) | |
| global, `global.get`, `(mut i32)` | Figure 15.1 | instances have globals (Ch 1); `mut` never | |
| race (program) / race (between threads) | §15.1 / §15.2, §15.5 | never | the program's name suggests a data race, but it races a clock |
| budget, step clock | §15.2 | §15.2 | |
| `consoleClock`, `os.time`, `os.read` | §15.2 | §15.2 | |
| lockstep | §15.3 | §15.3 (italic) | |
| gcd | §15.3 | §15.3 | |
| hertz | §15.3 | never | assumed |
| profile (of samples) / profile (of the spec) | §15.3 / §15.4 | never / in passing | one word, two meanings, a page apart |
| NaN, floating point, canonical NaN | §15.4 | never | the book's subset has no floats; fine to skip |
| vector instructions, relaxed instructions | §15.4 | never | |
| resource exhaustion, `memory.grow` | §15.4 | Ch 7 | |
| replay log | §15.5 | §15.5 (bold) | |
| signal | §15.5 | never (Ch 4 in passing) | 15-M3 |
| retired branches, performance counters, time-stamp counter, core | §15.5 | never | 15-M3 |
| import object | §15.5 | never stated as such | JS API, Ch 1 exercise |
| divergence | §15.5 | §15.5 (italic) | |
| run (of written bytes) | §15.5 | never | 15-L5 |
| `takeMachine`, `diff`, `i` | §15.5 code | never | 15-M4 |
| time-travel debugging | §15.6 | §15.6 (bold) | |
| seek, restore, `Tape` | §15.6 | §15.6 | |
| transactional heaps, group of objects (Goblins) | §15.6 | never | |
| `os1Imports`, log header | §15.7 | §15.7 | |
| snapshot | §15.6 | Ch 14, Ch 5 | |
| migration | §15.8 | Ch 16 to 18 | |

### What worked (Chapter 15), keep it

- `race` is the right size. With the step clock, every count in §15.2 can be derived by hand, down to the crossings, which decompose exactly into `_start`, `time`, hits and `putc`.
- The chapter states plainly that Chapter 2's definition of instrumentation ("without changing what it computes") holds for arithmetic and not for timing, then proves it with three different outputs of one program.
- Sampling lockstep, with the gcd rule and a Try it whose predictions all hold. The remark that 99 Hz is safe only against periods that do not divide it is a real insight.
- The determinism list, and the `deep` experiment showing that engine limits are part of a run's inputs.
- The `echo` example shows why a log must hold the bytes as well as the result ("the guest would print seven zero bytes").
- "A trace records what someone decided to observe … A replay log records what the program could not compute": the best sentence of the part.
- The checkpoint table and Figure 15.5 make the space/time trade concrete, and every number checks.
- §15.7's list of what the recorder needs from a kernel turns the chapter's limits into design properties.

---

## Progression: Part III, second half, and what it assumes from earlier parts

**Assumed but never established**
- The teaching machine's calling convention for host functions: both chapters' central code relies on the machine being passed as an extra last argument (`args.pop()` in §14.6, `takeMachine(a)` in §15.5), and nothing I remember from Chapters 1 or 5 states it. If Chapter 5 does, a one-line reminder in each chapter is enough. If not, Chapter 5, where `Machine.SUSPEND` is introduced, is the place.
- Chapter 14 assumes Erlang notation (`m:loop(State)`, `{ok, NewState}`), semantic versioning, what PatchOS is beyond its broker, and the web-framework sense of "mount".
- Chapter 15 assumes Unix signals, processor performance counters and the time-stamp counter (the rr paragraph), threads that share memory (only Chapter 4's `SharedArrayBuffer` aside), NaN and vector instructions, and hertz.
- Store operand order (`i32.store` takes the address under the value) is needed to read Figure 14.2. Chapters 1 to 13 used stores, but nothing I remember states the order.

**Re-explained or contradicted**
- Chapter 14 re-introduces Theseus (cells, the 385 µs replacement of its messaging) as if it were new. That is consistent with Chapter 13 but repeats it. More important, Chapter 14 never connects the meter to Chapter 13's **state spill**. The meter is exactly a component holding its clients' state, which Chapter 13's Key points call "what makes a component impossible to restart or replace without its clients noticing". Chapter 14 is the answer to that sentence and should say so in §14.1.
- Chapter 11 §11.9 promised that Chapter 14 asks "a moment when nothing uses the old version" of whole components, and Xkernel "switches only when no thread is inside code that consumes the old value". That is detected quiescence, and §14.3's list of detecting systems could name it in one line.
- Chapter 14's Careful callout (a looping server is never quiescent) means OS-4's servers from Chapter 8 could not be updated by OS-8. That is a design consequence worth one explicit sentence, since Chapter 8 is where the reader learned what a server is.
- Chapter 15 §15.2 contradicts Chapter 14's quiescence lesson by suggesting a probe can be added by "swapping instances, as OS-8 swapped services" (15-M1).
- Chapter 15 refines Chapter 2's definition of instrumentation, explicitly and well.
- Chapter 15's "checkpoint" collides with PatchOS's "statement checkpoint" inside the same chapter (15-M2). Later chapters' glossary terms "checkpoint/restore" (Chapter 18) and "consistent checkpoint" (Chapter 20) build on §15.6's meaning, so §15.6's meaning should be the only one in use.

**Jumps in difficulty**
- Chapter 13 to Chapter 14: none to speak of. Chapter 14 opens on a concrete, small example after Chapter 13's TCB argument, and is the gentlest chapter of Part III.
- Chapter 14 to Chapter 15: a moderate jump in the first section. §15.1's DTrace paragraph packs providers, the D language, predicates, aggregations, kprobes, uprobes, tracepoints and USDT into one paragraph, and §15.5's rr paragraph (15-M3) is the steepest point of the part. Both are background rather than the chapter's mechanism, so they could be shortened without loss.
- Chapter 15 steps back from OS-8 to Part I's kernels. That is welcome for simplicity, but it needs the reason up front (15-L4).

**Ideas in the wrong place**
- §14.2's hot code loading of client programs (`k.load`, `k.launch`) is never used again in the chapter, and it is what causes 14-M1. Either cut it to a sentence or tie it to the meter.
- The PatchOS source-file references in §14.2, §14.5, §15.2 and §15.6 belong in Further reading, which already lists them.
- The client-to-service call mechanism (§14.6) belongs in §14.1 (14-M4).
- §15.7's three requirements would sit well as a forward pointer in §15.5 (15-L4), and they could name Chapter 5 (suspension), Chapter 8 (shared rings) and Chapter 9 (completion queues) as the kernels that break them.
- Chapter 15's exercise on replaying OS-8 is a good use of Chapter 14. Keep it.

---

## Top issues, ranked by harm to a newcomer

1. **14-M1**: Two meanings of "version" and reused client letters between §14.2 and the rest of Chapter 14. The reader's picture of the first OS-8 run is wrong from the start.
2. **14-M3**: Figure 14.2, the figure §14.3 rests on, claims a result that only follows from a state transfer it neither draws nor mentions.
3. **14-M4**: Calls are held and queued from §14.2 on, but what a call to a service is only arrives in §14.6.
4. **15-M5**: Walkthrough 15.1's "changed program" is not shown, and the reported divergence step depends on the change.
5. **15-M1**: "Swapping instances, as OS-8 swapped services" contradicts what Chapter 14 just taught about quiescence and moved frames.
6. **15-M4** (with 14-L2): The central code of both builds relies on an unexplained machine argument (`takeMachine`, `args.pop()`).
7. **15-M3**: The rr paragraph assumes signals, performance counters and the time-stamp counter.
8. **15-M2**: PatchOS's "statement checkpoints" clash with §15.6's checkpoint.
9. **14-M2**: The PatchOS source tour in Chapter 14 (windows, mounts, digests, file names).
10. **14-L1**: Tick arithmetic and the at/after-tick convention across Figure 14.2, Walkthrough 14.1, Figure 14.5 and the Try it.

## Totals

High 0, medium 9 (Chapter 14: 4, Chapter 15: 5), low 10 (Chapter 14: 5, Chapter 15: 5).
