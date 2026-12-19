# Newcomer review: Chapters 2 and 3 ("The compiler toolkit" and "Loading, linking and the system-call boundary")

Reader: a JavaScript web programmer who has never studied operating systems or compilers. To refresh the Preface and Chapter 1 I read only their opening paragraphs, section headings, every sentence with a **bold** term, and Chapter 1's Key points (the Preface has none). That is all I remember of them. In particular I remember *step*, *crossing*, `br`/`br_if`, the WebAssembly trap, and that OS-0 "runs it until it returns, traps or exhausts its fuel", with a Try it that moves `fuel` to stop `spin`. Then I read `chapters/02-bench.md` and `chapters/03-loading.md` line by line, in order. I looked at each figure preview where the text places it (`harness/_figs/02-bench-1..4.png`, `03-loading-1..6.png`; neither chapter has walkthrough frames), and at the sketch frames where a Try it callout sends me (`translate-s6/s7/s14`, `inspector-t0-programtotal-instrumenttrue`, `inspector-t0-programsum-a10`, `stepper-s2/s3/s346-…cat…`, `stepper-s3-…badptr`, `authority-t0-…`). I used the glossary only to see which chapter is supposed to define a term. I edited no chapter file.

**Counts: 1 high, 15 medium, 10 low (26 findings).** Chapter 2: 1 high, 7 medium, 5 low. Chapter 3: 0 high, 8 medium, 5 low. The ten lows are the ten across both chapters that would help most. Other small slips appear only in the "Counts and claims checked" lists and in the term inventory.

---

## Chapter 2

### Findings

**C2.1 (§2.6, §2.7, Figure 2.3; first shown in the §2.9 sketch): `total` carries two sections and an exercise, but its code and its data are never shown**
- Quote: "it finds every memory load in `total`, which sums `n` 32-bit words starting at address `p`"; "`// → [21]: 5 + 7 + 9, as before the pass`"; Exercise: "Then predict how many additions `total(16, 3)` executes".
- Category: figure-or-code / order. Severity: **high**.
- Student: I have the WAT and the Mid of `priority`, `clamp` and `sum`. For `total` I get one clause. I guessed the signature `total(p, n)`, so `total(16, 3)` sums three words at 16. But nothing says that memory at 16 holds 5, 7 and 9, or how a module puts bytes there (I have never seen a data segment). Without the program I could not check any of the following:
  - the Exercise ("a static count per block, times how often each block runs");
  - "The instrumented function has 40 values instead of 15";
  - the readout `blocks: entry 1, loop1 4, next2 3, end3 1`;
  - "the loop's first instruction, `local.get $n` at the top of the loop", from a program whose locals I have not seen.

  The code finally appears in the inspector frame that the §2.9 Try it opens, two sections later, and only on the bench. From that frame I could check the claims: `next2` has two `i32.add`, so `total(16, 3)` executes 6 additions. The Mid has 15 lines. 58 teaching-machine steps = 17 × 3 + 7. The frame starts at byte 0x35, so the data is still never shown.
- Fix: at the start of §2.6, print `total`'s WAT, including its `(memory …)` and the `(data (i32.const 16) …)` holding 5, 7 and 9, and its Mid, as was done for `sum`. Say "`total(p, n)`" once.

**C2.2 (§2.6): the `countLoads` snippet runs on the wrong program as written**
- Quote: "`c.ir.apply(countLoads);          // loads: ['%6 = i32.load %5 align=4']`"
- Category: figure-or-code. Severity: **medium**.
- Student: the only `c` I have seen is `const c = lift(wat(sum))` in §2.5. `sum` has no load, so I expected `[]`. The line `const c = lift(wat(total))` comes only in §2.7. The output is `total`'s: the inspector frame shows exactly `%6 = i32.load %5 align=4`. `align=4` is not explained anywhere.
- Fix: begin the snippet with `const c = lift(wat(total));`. Gloss `align=4` in one clause (an alignment hint the module gives the engine).

**C2.3 (§2.1, first paragraph; §2.1 table; §2.7): Chapter 1's OS-0 stopped loops with fuel, and this chapter says it cannot**
- Quote: "OS-0 cannot stop a loop that never calls an import"; table: "fuel ([Wasmtime]) | a counter decremented at function entries and loop headers, and a check | Chapter 6"; §2.7: "Chapter 6 builds fuel the same way".
- Category: confusing or contradictory. Severity: **medium**.
- Student: what I remember of Chapter 1 is "runs it until it returns, traps or exhausts its fuel", and a Try it in which moving `fuel` stops `spin`. Now OS-0 cannot stop a loop, and fuel becomes a Chapter 6 mechanism built by inserting code. My guess is that OS-0's fuel was the teaching machine counting its own steps, which the browser's engine cannot do. The second half of the sentence hints at that ("on the browser's engine"), but only for counting work, not for stopping. I had to make this guess before reading any further.
- Fix: "OS-0's fuel works only on the teaching machine, which counts every instruction itself. On the browser's engine, which runs the program at full speed, OS-0 cannot stop a loop that never calls an import, cannot count…"

**C2.4 (§2.1 table): the motivating table is mostly forward references I cannot read**
- Quote: "compiles them from JavaScript and checks every returned time slice (Chapter 6)"; "or none at all where the engine relies on guard pages (Chapter 4)"; "a counter decremented at function entries and loop headers".
- Category: motivation / undefined-term. Severity: **medium**.
- Student: the table has six rows. I could read one ("save points that copy the stack into memory") and half of two (software fault isolation, fuel). *eBPF*, *verifier*, *sched_ext*, *apps/scx*, *scheduling policies*, *time slice*, *guard pages* and *loop headers* are all undefined. The six rows carry seven chapter pointers, and the bounds-check row points to Chapter 4 twice. The sentence just before the table ("Each of these needs the guest's code to contain something its author did not write") had already convinced me. The table took that conviction back, because it made the subject look like a list of things I would not understand for ten chapters.
- Fix: keep three rows a newcomer can read now (bounds check, fuel, save point), each with one plain clause. Move sched_ext to Chapter 6 and the eBPF verifier to Chapter 12, or gloss eBPF here (C2.5).

**C2.5 (§2.2): eBPF is one of the three "shapes" of the chapter's core comparison, but it is never said what eBPF is**
- Quote: "compiled by Clang 18 (`clang -O2 -target bpf -mcpu=v3`) for the processor-independent machine of Linux's eBPF"; then "The register form maps directly onto a processor."
- Category: undefined-term. Severity: **medium**.
- Student: I guessed "a virtual instruction set inside Linux, like WebAssembly". Then it "maps directly onto a processor", so is it processor-independent or not? Why is an OS book showing me a Linux compiler target in Chapter 2? The only gloss is in the comparison table, "a format a kernel verifier can check and a JIT can compile", and *verifier* is undefined there too. The Clang flags mean nothing to me.
- Fix: one sentence. "eBPF is the instruction set of the small programs that Linux lets users load into its kernel. The kernel checks each one with a verifier before running it (Chapter 12). Its registers are virtual, but each maps onto a real processor register when the kernel compiles it." Drop the Clang flags.

**C2.6 (§2.2, §2.3, §2.7, Figure 2.3): "value" means two different things, and the counts 15 and 40 use the second meaning**
- Quote: "Each line after `entry:` defines one new value"; "every value is defined by exactly one instruction in the program text"; "Each counter is five Mid values at the start of its block: the counter's address, a load, the constant 1, an add and a store"; "The instrumented function has 40 values instead of 15".
- Category: confusing or contradictory. Severity: **medium**.
- Student: from §2.2–2.3 I learned that a value is a named result such as `%3`. But `ret %3`, a line after `entry:`, defines nothing, and a store produces nothing. In the inspector frame I counted `total`'s Mid. It has 11 named results in its body plus 2 parameters, but 15 *lines*: three `= arg`, two `jump`, one `br` and one `ret` among them. Each counter is four named results plus one unnamed `i64.store`. 15 + 5 × 5 = 40 holds only if "value" means "line of Mid". Under the definition I was given, the answer would have been 11 → 31.
- Fix: say once that the toolkit calls every operation a value, including stores and terminators that produce nothing. Otherwise write "operations" in §2.7, Figure 2.3 and the Key points. Change §2.2's sentence to "Each line before `ret` defines one new value".

**C2.7 (§2.3, again in §2.4 and the Figure 2.4 caption): where `%7` and the order `%1, %3, %2` come from is asserted three times and never explained**
- Quote: "`%7`, the constant, was created last, when the translator reached the branch back to the loop and needed the value `$acc` had on entry."; §2.4: "So the toolkit gives the loop's block a parameter for each local the loop body may change"; §2.3: "`entry` makes the constant 0, the starting value of `$acc`".
- Category: confusing. Severity: **medium**.
- Student: (1) The branch back passes the *new* value (`%4`), so why does reaching it need the value `$acc` had *on entry*? (2) Why 0? Nothing in `sum`'s WAT sets `$acc`. I guessed that WebAssembly locals start at zero, but nobody has said so. (3) The numbering says `%2` (the `eqz`) was created before `%3`, the `$acc` parameter. So parameters appear one at a time as the body first reads each local. But §2.4 reads as if the parameters were decided up front, "for each local the loop body may change". I could not replay the translator by hand, which is the thing §2.4 had just taught me to do for straight-line code.
- Fix: list the events in order. `%1` is created at the first `local.get $n` inside the loop, `%2` at `i32.eqz`, `%3` at the first `local.get $acc`, and so on. At `br $top` the translator knows what to pass back, and only then fills in the entry jump, with `$n`'s entry value `%0` and `$acc`'s entry value 0 (new, so `%7`). Add one sentence: "WebAssembly locals start at zero."

**C2.8 (§2.6): the toolkit's "smallest example" uses an API nobody has introduced**
- Quote: "here is the toolkit's smallest example, a two-operation IR built from nothing"; "`.use(tk.frag.cfg, tk.frag.ssa)`"; "`.op('const', { attrs: { value: 'i32' }, eval: (_, { value }) => value })`".
- Category: difficulty-jump / figure-or-code. Severity: **medium**.
- Student: `tk` was never required; the only import shown is `{ lift }` from `book:lib/ctk`. What is a `frag`? What do the `cfg` and `ssa` fragments add? What is the ignored first argument of `eval`, and where does `b` come from? Why build a new IR called `calc` in a chapter about Mid: is Mid made the same way? I followed the before-and-after listing (40 + 2 folded to 42) and the prose on `fold` and `dce`, but not the code above them. (`(a + b) | 0` I do know.)
- Fix: say where `tk` comes from, then one clause per call. `tk.ir(name)` starts an IR. `.use(frag.cfg, frag.ssa)` gives it blocks and SSA names. `.op(name, { args, attrs, eval })` adds an operation whose `eval(args, attrs)` computes its result. `mod.fn(name, params, body)` builds a function through a builder `b`. Add "Mid is an IR built this way, with many more operations."

**C2.9 (§2.3): Mid's `br` is conditional, and WebAssembly's `br` is not**
- Quote: "`br %2, end3(), next2()` branches to `end3` if `%2` is not zero".
- Category: confusing or contradictory. Severity: low.
- Student: Chapter 1 taught me "`br` always branches; `br_if` pops one value and branches only if it is not zero". So at first I read `br %2, …` as an unconditional branch. In Figure 2.4, WebAssembly's `br_if` maps to Mid's `br`, and WebAssembly's `br` maps to Mid's `jump`. Same word, opposite meaning, and nothing warns me.
- Fix: a one-line Careful: "Mid's `br` is WebAssembly's `br_if` with two targets; Mid's `jump` is WebAssembly's `br`."

**C2.10 (§2.7 and the inspector frame): 64-bit counters, `offset=` and `align=` in a part of the book that uses only 32-bit integers**
- Quote: "it adds a 64-bit counter for every basic block"; frame: "`%30 = i64.load %29 offset=16 align=8`".
- Category: assumes-background / contradictory. Severity: low.
- Student: Chapter 1 said "Part I uses a small subset of it: 32-bit integers, one memory and functions". Here `i64` appears, along with `offset=16 align=8`, and neither is explained. I guessed that `offset` is added to the address (the counters sit at 65,536 + 16, + 24, …, so the pass must have added a page). I also guessed that 64 bits is there so the counters cannot overflow. Neither guess is confirmed.
- Fix: one sentence. "The pass uses `i64`, which is outside the book's subset, so that a counter cannot overflow. `offset=16` is added to the address. `align=8` is an alignment hint. The region is a page added at 65,536."

**C2.11 (§2.7): the counters live in memory the guest can write**
- Quote: "in a region it adds at the end of the program's own linear memory … The program itself never looks at the counters."; "Chapter 6 builds fuel the same way".
- Category: motivation. Severity: low.
- Student: §2.1's Careful taught me that a transformation is only as trustworthy as the transformation. If the counters are in the guest's linear memory, a hostile guest can store to 65,552 and reset its own count. "Never looks" is true of `total`, not of an adversary. If fuel is built "the same way", can a guest refill its fuel?
- Fix: one sentence: "A hostile program could overwrite these counters. That is harmless for a profile; Chapter 6 shows where a fuel counter has to live instead."

**C2.12 (§2.8, last paragraph): "the front end calls" contradicts the code, and PatchOS appears from nowhere**
- Quote: "because the profiler is a function the front end calls rather than a pass registered under a name"; "PatchOS uses the same records in its compiler explorer: clicking an instruction of a running window's code selects the IR value".
- Category: confusing / undefined-term. Severity: low.
- Student: in §2.7 *my* code calls `profileMid(c.ir, c.module, …)`, and the front end (`lift`) does not. I fell back on §2.8's first paragraph: `user` means code outside any named pass. *PatchOS*, *compiler explorer* and *running window* are never introduced in this chapter. Chapter 3 §3.11 finally says PatchOS is "a programmable desktop in one HTML file".
- Fix: "because `profileMid` is ordinary code you call, not a pass registered under a name". Gloss PatchOS here in one clause, or move the sentence to §3.11.

**C2.13 (§2.5, §2.7, §2.9): function names and engines in the code samples are never explained**
- Quote: "`c.ir.run('f0', [10]);`"; "`const inst = instantiate(c, () => undefined);`"; "`inst.invoke('total', [16, 3]);`".
- Category: figure-or-code. Severity: low.
- Student: `run` takes `'f0'` but `invoke` takes `'total'`. I guessed that f0 means function 0, from Chapter 1's numbering, but that is never said. Which engine runs `instantiate`: V8 or Mid's interpreter? Only the variable name `mid` in §2.9, and §2.10's comment that `ir.run` is "for functions without memory or imports", let me guess that it is Mid's interpreter with a memory attached. `() => undefined` is unexplained; I took it to be an import resolver. The inspector Try it says "move `a`" without saying that `a` is `sum`'s argument.
- Fix: "Mid names functions by index: f0 is function 0. `ir.run` cannot give a function a memory, so for `total` use `instantiate(c, resolve)`, which runs Mid's interpreter with the module's memory; `resolve` supplies imports (none here)." In the Try it, say "move `a`, the argument `n`".

### Counts and claims checked (Chapter 2)

- `r0` to `r10` are eleven registers. ✓
- `priority` and `clamp`: I translated both by hand with the stack-of-names rule and got exactly the printed Mid. ✓ `clamp` has 13 listed instructions plus the final `end` = 14. ✓ It has eight `local.get`s ✓ and four SSA values and a `ret`. ✓
- `sum(10)` = 55. ✓ The inspector frame shows 127 teaching-machine steps = 12n + 7 for n = 10. ✓ `total(16, 3)` shows 58 = 17n + 7 for n = 3. ✓ Both fit Chapter 1's rule that a branch to a `block` skips its `end`.
- 13 boundary values listed. ✓ 13² + 2,000 = 2,169. ✓
- First failing pair for `lt_s` is w = 0, c = 2³¹. ✓ Every smaller c agrees.
- "1,068 of the 2,169": the boundary pairs alone give 72 failures (pairs where exactly one value has its top bit set: 2 × 4 × 9). That leaves 996 failures among the 2,000 random pairs, about half, which is plausible. I cannot check it exactly.
- Figure 2.3: `loop1` = n + 1 and `next2` = n agree with the teaching machine's 4 for n = 3. ✓ 15 → 40 holds only if "value" means "Mid line" (C2.6).
- Figure 2.4: the byte offsets agree with the instruction sizes (two bytes for `block`, `loop`, local ops, `br`, `br_if` and `i32.const 1`; one byte for `eqz`, `add`, `sub` and `end`). ✓ The caption does not mention that `ret %3` (and `block $done`, and both `end`s) also have no partner.
- "`lib/ssa.js` … in thirty lines": the file has 42 lines, 31 of them non-blank and non-comment. ✓
- "This is `lib/inspect.js`, in full": the file has 15 lines (13 non-blank, non-comment). The listing has 9. ✗ (minor)
- Translate sketch: the header reads "instruction 6 of 14" while row 5 is highlighted, so the header counts from 1 and the rows from 0. The text's "row 5" is right. The column heading "LOCALS NAME" reads like a typo. Figure 2.2's `$t` column says "0 (not yet set)", but 0 is not a name.
- §2.6 Exercise, answered from the §2.9 frame: 2 static `i32.add` in `next2` × 3 runs = 6. This can only be done after §2.9.

---

## Chapter 3

### Findings

**C3.1 (§3.1, third paragraph): the ELF paragraph is the chapter's entry cost, and almost none of it is used later**
- Quote: "the kernel maps each segment of type `PT_LOAD` listed in the file's *program header table* into a fresh address space; where a segment is larger in memory than in the file, the rest is zeros. If the file has a `PT_INTERP` segment…"
- Category: difficulty-jump / number-noise. Severity: **medium**.
- Student: one paragraph introduces *execve*, *segment*, *PT_LOAD*, *program header table*, *map*, *PT_INTERP* and *shared libraries*, on the first page after a compiler chapter. Only *shared libraries* is glossed. The only "map" I remember is Chapter 1's "mapping the memory that was missing". I took away "the kernel copies parts of the file into memory, and a helper program does the linking". That was enough: the two details that matter come next, and they are clear.
- Fix: "When a program is started (the `execve` system call), the kernel copies the file's code and data into a fresh address space. If the file names a dynamic linker, the kernel starts that instead, and the dynamic linker loads the shared libraries…" Move `PT_LOAD`, `PT_INTERP` and the program header table to Further reading.

**C3.2 (§3.3, §3.6, Key points): "Authority equals the import list" contradicts the chapter's own preopens**
- Quote: "Authority equals the import list, and a kernel can use that twice." (§3.3, repeated in Key points); "Preopens are a process's initial authority: everything it can reach, it reaches through them." (§3.6).
- Category: confusing or contradictory. Severity: **medium**.
- Student: under the handle personality, `cat` run for Ada and `cat` run for Bob have identical import lists and reach different files. Under POSIX, `cat` and `snoop` have identical import lists. So whatever authority is, the import list does not equal it. §3.3's own last paragraph is right ("The list bounds the kinds of request, not their arguments"), but the slogan, which the Key points repeat, says "equals". I did not know which statement to keep.
- Fix: "The import list bounds which kinds of request a program can make. What each request can reach is set separately: by the shared tree (POSIX) or by the preopens (handles)." Use that sentence in the Key points.

**C3.3 (§3.4, "Why copy"): the only reason given for copying needs guest threads, which nothing in the book has**
- Quote: "If the kernel read a path twice, once to check it and once to use it, a second guest thread sharing the memory could change it in between"; "For the same reason OS-1's table of open files holds paths as kernel strings, never as guest addresses."
- Category: motivation / assumes-background. Severity: **medium**.
- Student: Chapter 1 told me that a guest reaches the host by calling an import, and "the call returns to the guest that made it". While the kernel runs, the guest is stopped. Part I's subset is "32-bit integers, one memory and functions", with no threads. So in OS-1 nobody can change the bytes mid-call, and I concluded the copy was unnecessary. The second sentence holds the reason that actually applies: after the call returns, the guest runs again and can overwrite its memory. But it is presented as "the same reason". *Table of open files* is also used before §3.5 defines the descriptor table.
- Fix: lead with the reason that holds now. "Anything the kernel keeps after the call returns, such as the path of an open file, must be a copy, because the guest runs again and can overwrite its memory." Then add, with a pointer to whichever later chapter introduces shared-memory threads: "Once guests have threads that share memory, even a check made during the call is unsafe without a copy."

**C3.4 (§3.5): ambient authority is "who the program is", but OS-1 has no users**
- Quote: "Run by Ada, it prints Bob's diary"; "the request succeeds or fails according to who the program is, not according to anything it presents"; "With permission bits OS-1 could refuse `snoop` with −13 EACCES, since Bob's diary is not Ada's".
- Category: assumes-background / confusing. Severity: **medium**.
- Student: the file table has a "whose" column, but nothing says that OS-1 has users, how a process comes to belong to one, or what permission bits are. In §3.8 I eventually see that `spawn` takes only `home = '/home/ada'` and sets `cwd: home`, so "run by Ada" seems to mean "started with home /home/ada". In OS-1's POSIX personality every `open` succeeds whoever runs it, so the "who the program is" in Miller's definition has nothing in OS-1 to point to. I rebuilt the idea from vague memories of Unix `chmod`, which the book does not give me.
- Fix: a short paragraph before `snoop`. "Each process runs for a user. In OS-1 that means only its home directory: Ada's processes start in `/home/ada`. A Unix kernel also records the user's identity and checks it on each `open` against the file's permission bits (for example, the owner may read and others may not). OS-1's POSIX personality checks nothing."

**C3.5 (§3.7, last paragraph): the reason given for WALI's "no copy" applies to OS-1 too**
- Quote: "WALI makes a different trade: its guest's memory lies inside the host process, so it translates a guest pointer to a host address and passes it to the Linux system call with no copy of its own (§3.9). OS-1's kernel is the host, and copies once each way."
- Category: confusing. Severity: **medium**.
- Student: OS-1's guest memory also lies inside the host process (this page), so that cannot be the difference. Does WALI lose the safety that §3.4 said copying buys? Is WALI's bytes copied 0? My guess is that Linux itself does the one copy and the range check, so both designs copy each byte once each way and the difference is only who does it. If that guess is right, the paragraph is not a cost trade-off, although it sits in the section about cost.
- Fix: "In WALI the kernel is Linux, outside the host. The host passes the guest's pointer on, and Linux does the copy and the check. In OS-1 the kernel is the host's own JavaScript, so the host does them. Either way each byte crosses once." Say whether this changes the bytes-copied count.

**C3.6 (§3.9): "the same argument, three times" is never named, and the WASI 0.3 paragraph is off-topic for this chapter**
- Quote: "its history repeats this chapter's argument three times"; "It moves asynchronous calls into the component model (§3.10) itself: functions can be `async`, and `stream<T>` and `future<T>` are types, so the runtime schedules waiting calls and wakes them across components."
- Category: motivation / undefined-term. Severity: **medium**.
- Student: I looked for three repetitions of one argument. Preview 1 took the handle side (§3.6: yes). 0.2 is typed, generated boundaries (that is §3.10's point). 0.3 is asynchronous calls, which this chapter never argues about. Or are the three WASI, WALI and the Component Model? I could not tell. The 0.3 paragraph uses *runtime*, *components*, *schedules*, *wakes* and *wasi:io*, none of them defined. I came away with a release date and nothing about loading or authority.
- Fix: name the argument, for example "how much of the boundary should be typed, handle-based interface", and name its three appearances. Cut 0.3 to one sentence pointing to Chapter 9 (asynchronous I/O).

**C3.7 (§3.10): "component" is never defined, and the canonical-ABI paragraph is a jump**
- Quote: "The **component model** is a layer over WebAssembly modules in which imports and exports have rich types"; "the address of a *return area* in the caller's memory, because its result, a tag and then a handle or an error, needs two values and at most one comes back directly. When `read` returns a `list<u8>`, the host calls a `realloc` function exported by the guest".
- Category: undefined-term / difficulty-jump. Severity: **medium**.
- Student: is a component a module, or a module plus a WIT world? Are the "two sides" host and guest, or two guests? These are undefined: *core function*, *tag*, *realloc* (I know C's `malloc` only by name), `result<file, open-error>`, and "an `own` handle carries ownership, and its holder must eventually drop it". That last sentence is Rust-style ownership, which I do not have, and "drop" was a WAT instruction two sections ago. I followed the bullet list, the WIT listing and the "three things are gone" paragraph, which are good. I lost the thread at the return-area paragraph.
- Fix: define a component: "one or more modules packaged with a WIT world that describes, in rich types, what they import and export; tools generate the glue code". Gloss `result<T, E>` ("either a T or an E, with a tag saying which"), `realloc` ("a function the guest exports that reserves n bytes of its memory and returns their address") and *core* ("plain WebAssembly"). Consider moving the return-area detail to Further reading.

**C3.8 (§3.11): PatchOS's broker code is the densest block in either chapter**
- Quote: "a *grant* records that one owner's program `from` may call some methods of service `to`"; "`// pulse-ir: workbench/os/kernel.ts (PatchOS), condensed`"; "`return job.end('Authority denied')`".
- Category: undefined-term / difficulty-jump. Severity: **medium**.
- Student: these are never defined: *owner* (a user? a window? something that can be "destroyed", says the table), *service*, *method*, *endpoint*, *broker*, *dispatch*, *pending*, *job* and *pulse-ir*. `job` is not even declared in the condensed code. Two `…` elisions hide the condition I most wanted to see. PatchOS itself was name-dropped in Chapter 2 and is glossed here in seven words. I recovered through the paragraph "Four things here correspond to this chapter", which is clear, and the closing three-design table, which is the best summary in the chapter.
- Fix: replace the code with eight lines of pseudocode for `grant`, `valid`, `revoke` and `send`, without owners or jobs. Otherwise define *owner*, *service* and *endpoint* in one sentence each. Drop "pulse-ir". See also Progression: the section belongs in a later chapter.

**C3.9 (§3.5): the `cat` listing uses five WAT constructs Chapter 1 did not show**
- Quote: "`local.tee $fd`", "`drop`", "`return`", "`(memory (export "memory") 1)`", "`(data (i32.const 0) "/home/ada/notes.txt")`".
- Category: figure-or-code. Severity: low.
- Student: these are my guesses. `local.tee` is a `local.set` that leaves the value on the stack, which the `i32.lt_s` after it needs. `drop` discards `write`'s result. `1` is one page. `data` puts initial bytes at an address, and is what §3.2 meant by "data segment". All are guessable, none is stated, and §3.7's step counts depend on them.
- Fix: a three-line gloss under the listing.

**C3.10 (§3.7): "the seven instructions before `block`" are seven only under an unstated rule**
- Quote: "the 21 is the seven instructions before `block`, the `block` and `loop`, the eight of the last pass and the four after it".
- Category: number-noise / confusing. Severity: low.
- Student: I counted the listing: 14 instruction lines come before `block`, from `i32.const 0` to the `if`'s `end`. When `open` succeeds, 7 of them execute: the `if` is counted, its body is skipped, and so, apparently, is its `end`. Chapter 1 said every executed `end` counts, but never said whether a false `if` executes its `end`. Counting the `end`, I got 22 and 64 steps. The stepper frame confirms the book's 7: "steps 13" at the first `read` = 3 + 4 + 2 + 4.
- Fix: "the seven executed before `block` (when `open` succeeds, the `if`'s body and its `end` are skipped)".

**C3.11 (§3.5 and §3.7 Try it): the stepper's "step" is a crossing**
- Quote: "`…&program=cat&step=2`). It shows `cat` after its second crossing, the `open`".
- Category: confusing. Severity: low.
- Student: Chapter 1's bold definition says "A step is one instruction executed by the teaching machine". The frame for `step=2` shows "steps 3" in its footer. The frame for `step=346` shows "steps 2413" and, at the same moment, "done: 2415 steps in all". That is three meanings of "step" on one screen.
- Fix: call the timeline position "crossing" in the sketch and its URL, and label the footer "steps so far".

**C3.12 (§3.6, Figure 3.4): POSIX relative paths rest on a working directory the text never mentions**
- Quote: "each is labelled with the shortest path that opened it from Ada's working directory"; figure: "`../bob/diary.txt  →  opens /home/bob/diary.txt`".
- Category: undefined-term. Severity: low.
- Student: §3.5 used absolute paths only ("any path names a file in the one tree"). Under POSIX a relative path also works, but relative to what? The only prose mention is this caption. `cwd: home` appears later, in `spawn` (§3.8), and `posixLookup(cwd, …)` in §3.13. I guessed from Node's `process.cwd()`.
- Fix: in §3.5, "A POSIX process also has a working directory, here its user's home; a path without a leading `/` is looked up from there."

**C3.13 (§3.2 table): byte 0x29 in a 40-byte file**
- Quote: "`truncated`: the first 40 bytes of `cat`" and "`unexpected end (byte 0x29)`".
- Category: number-noise / contradictory. Severity: low.
- Student: 40 bytes occupy offsets 0x00 to 0x27, so the end is at 0x28. 0x29 is 41. I could not find an offset convention that gives 0x29 for a 40-byte file.
- Fix: check the number. Either report 0x28, or say what position the message counts (for example, "after the failed read").

### Counts and claims checked (Chapter 3)

- `huge`: 300 × 65,536 = 19,660,800. ✓
- Figure 3.2: the path `/home/ada/notes.txt` is 19 bytes ✓, the message `"cat: cannot open\n"` 17 ✓, 1024 + 64 = 1088 ✓, and 19 in + 64 out = 83 ✓.
- `cat`: 10 crossings = 1 + 1 + 4 + 3 + 1 ✓. 64 + 64 + 43 = 171 ✓. 361 = 19 + 171 + 171 ✓.
- 63 steps: counted from the listing as 7 + 2 + 3 × 14 + 8 + 4 ✓ (but see C3.10). The stepper's "steps 3" at `open` and "steps 13" at the first `read` agree ✓.
- Figure 3.3's running totals 0, 19, 83, 147, 211, 275, 318, 361 ✓.
- The 14-instruction loop body ✓. The eight of the last pass and the four after it ✓.
- `snoop` (POSIX): `/home/bob/diary.txt` is 19 bytes ✓. 6 crossings ✓. 107 = 19 + 44 + 44 ✓. 35 steps = 14 + 21 ✓.
- Handle `cat`: `notes.txt` is 9 bytes ✓. 64 steps ✓. 351 bytes ✓. Handle 2 ✓.
- §3.8 row 4 (`snoop`, handles): 3 crossings, 14 steps and 35 bytes are consistent only if `snoop` used `../bob/diary.txt` (16 bytes) plus `"snoop: cannot open\n"` (19). With `/home/bob/diary.txt` it would be 38. The text never says which name this run used.
- Row 5 (`cat` for Bob): 9 + 44 + 44 = 97 ✓. 36 = 35 + 1 ✓.
- `badptr`: 65,500 + 64 = 65,564 > 65,536 ✓. 21 steps = 7 + 2 + 8 + 4 ✓. 4 crossings ✓. 19 bytes ✓. The frame agrees ✓.
- 22,220 paths = 2 × (10 + 10² + 10³ + 10⁴), with 8 names in the tree plus `.` and `..` ✓.
- Formulas: B = 64 gives 10 / 361 / 63 ✓. B = 1 gives 346 crossings and 14 × 171 + 21 = 2,415 steps, which the frame's "2415 steps in all" confirms ✓. B ≥ 171 gives 6 ✓.
- Bytes per crossing: 361 / 346 = 1.04 ✓ and 361 / 6 = 60.2 ✓.
- B = 1 → 8 removes 298 (B = 8 gives 2 × 22 + 4 = 48) ✓. B = 64 → 256 removes 4 ✓.
- Sixteen programs = 16 rows ✓. Figure 3.1 shows nine programs, eight refused ✓. But §3.2's table lists only seven failures: `nomemory` is missing there, and §3.5 explains it.
- The underflow message is "…than the stack holds" in the table and "…than the stack holds: it holds 1" in the figure (minor).
- The `size=1` frame shows "steps 2413" and "2415 steps in all" side by side: the two instructions after `close` (C3.11).
- `truncated` 0x29 ✗ (C3.13).

---

## Progression (Chapter 1 → Chapter 2 → Chapter 3)

**What Chapter 2 assumes that no earlier chapter established.**
- *eBPF*, *verifier* and *JIT*. The Preface mentions a verifier, but not in a bold sentence, so I did not retain it.
- WebAssembly instructions that Chapter 1 never showed me: `select`, signed versus unsigned comparison (`lt_u`, `lt_s`, `gt_s`, with two's complement assumed in the Careful), `i32.eqz`, `i32.load … align=4`, and `i64` with `offset=`.
- That WebAssembly locals start at zero.
- The teaching machine's JavaScript API (`Machine`, `decode`, `m.call`, `m.run`, `step()` returning events) and `lib/wat.js`'s `wat()` and `wat.withMap`. Chapter 1 named both files but, as far as I retained, not their APIs.
- What fuel is. Chapter 1's Key points used the word without defining it.

**What Chapter 2 re-explains or contradicts.**
- Callbacks done well: the stack machine (§2.2), the validator's single pass, reused for translation (§2.4), registers (§2.2 points to §1.2), and the teaching machine as an interpreter (§2.5).
- Contradiction: OS-0 and fuel (C2.3).
- Contradiction: Mid's `br` versus Chapter 1's `br` (C2.9).
- Contradiction: `i64` versus "Part I uses … 32-bit integers" (C2.10).
- "Engine" is stretched to cover Mid's interpreter ("three engines"), although Chapter 1 defined an engine as the program that "checks, compiles and runs modules".

**Jump from the end of Chapter 1 to the start of Chapter 2.** Chapter 1 ends with a fifteen-line monitor and its limits. Chapter 2's first paragraph promises "an intermediate representation in static single assignment, as compiler-toolkit's Mid writes it". Then §2.1's table has eight undefined terms and seven forward pointers, and §2.2 brings in eBPF and a Clang command line. The switch from OS to compilers is well motivated by §2.1's first paragraph. The table and the eBPF digression make the entry cost high. From §2.3 to §2.5 the pace is the best in either chapter. It jumps again at §2.6, with the `tk` API and the unseen `total`. Chapter 2 carries at least 22 forward pointers of the form "Chapter N": Chapter 4 ×8, Chapter 6 ×6, Chapter 12 ×6, Chapters 15 and 22 once each, plus "Chapters 5 and 18" in the table.

**What Chapter 3 assumes that no earlier chapter established.**
- Unix vocabulary: paths, directory trees, `..`, the working directory (C3.12), users and file permissions (C3.4), standard input/output/error, `errno` and the C library, `printf`, environment variables, shared libraries, `execve`.
- Threads (C3.3).
- WebAssembly data segments, the memory export, and `local.tee`, `drop` and `return` (C3.9).
- The rule that a false `if` does not count its `end` (C3.10).
- Rust-style ownership (`own`/`borrow`/drop) and C's `realloc` (C3.7).
- TypeScript conventions in PatchOS's code (C3.8).
- The JavaScript (typed arrays, `>>> 0`, `structuredClone`, promises) is fine for this reader.

**What Chapter 3 re-explains or contradicts.**
- Good callbacks: "A guest can affect the world outside its instance only by calling its imports (§1.4)", "system calls are not linked at all … (§1.2)", and the third cost unit added to steps and crossings. §3.4 repeats Chapter 1's x86-64 system-call registers in more detail, which is redundant but harmless.
- The stepper's "step" contradicts Chapter 1's definition (C3.11).
- Inside the chapter: §3.8 says "A bad pointer in a system call is an error the program sees, not a trap", and §3.10 then approves of "EFAULT has become a trap". The text never says which design the book prefers.

**Jump from the end of Chapter 2 to the start of Chapter 3.** Chapter 3 uses nothing from Chapter 2. I searched it for Mid, SSA, the inspector, passes, provenance and "Chapter 2"/"§2.x", and found no matches. Its first sentence picks up from OS-0 as if Chapter 2 did not exist. Chapter 2 says "The pieces of this chapter combine into the tool the rest of the book uses", and the very next chapter does not use them. So there are two jumps at the boundary: a topic jump back from compilers to OS, and a vocabulary jump into ELF and Unix (C3.1). After §3.2 the pace is good again until §3.9. §3.9 to §3.11 then introduce WASI's history, the Component Model's canonical ABI and PatchOS's broker in quick succession. That is the steepest stretch in either chapter.

**Ideas that belong in an earlier or a later chapter.**
- *Chapter 2 as a whole*: its first user is Chapter 4 (bounds checks), by its own pointers. Placing it after Chapter 3 would let Chapter 3 follow straight on from OS-0 and bring the toolkit in when it is first needed. The alternative is to have Chapter 3 use the inspector once, for example to lift `cat` and show the provenance of `call $read`.
- §2.1's sched_ext row → Chapter 6. The eBPF verifier → Chapter 12.
- §2.8's PatchOS compiler explorer → wherever PatchOS is introduced.
- §3.1's ELF segment detail → Further reading.
- §3.4's thread argument → the first chapter in which guests can share memory.
- §3.9's WASI 0.3 async → Chapter 9 (asynchronous I/O) or Chapter 5.
- §3.10's return area and `realloc` → a later chapter or Further reading.
- §3.11's PatchOS broker (revocation, dispatch, owners) → the IPC chapter (Chapter 8) or the capability chapter (Chapter 10), where grants and revocation are the subject. The three-design table at the end of §3.11 could stay as the bridge.

---

## Term inventory

"Never" means: not defined anywhere in Chapters 2–3, and not in what I retained of the Preface and Chapter 1.

### Chapter 2

| term / notation | first used | defined |
|---|---|---|
| intermediate representation (IR) | opening ¶ | §2.1, bold |
| static single assignment (SSA) | opening ¶ | §2.3, bold |
| Mid | opening ¶ | §2.1 ("Its shared IR is called Mid") |
| compiler-toolkit | Preface (link) | §2.1, "a TypeScript library for building compilers" |
| compiler pass | opening ¶ | §2.6, bold |
| lift / lifts | opening ¶ | never (code comment in §2.5) |
| instrumentation / instruments | opening ¶ | §2.7, bold |
| provenance | opening ¶ | §2.8, bold |
| kernel inspector | opening ¶ | §2.9, by its five steps |
| bounds check | §2.1 table | never (Chapter 4) |
| software fault isolation | §2.1 table | glossed in its table cell |
| guard pages | §2.1 table | never (Chapter 4) |
| fuel | Chapter 1 Key points | §2.1 table cell; built in Chapter 6 |
| loop header | §2.1 table | never ("the loop's head", Fig 2.3, comes closest) |
| eBPF | §2.1 table | never (partial gloss in §2.2) |
| verifier | §2.1 table | glossed in the eBPF cell |
| sched_ext, apps/scx | §2.1 table | never |
| scheduling policy, time slice | §2.1 table | never (Chapter 6) |
| checkpointing, save point | opening ¶ | §2.1 table cell |
| front end, backend | §2.1 | by context |
| AArch64, RV32 | §2.1 | never |
| `select` | §2.2 | §2.2 |
| `lt_u` / `lt_s` / `gt_s`, signed vs unsigned | §2.2, §2.4 | in passing; two's complement assumed |
| Clang, `-target bpf -mcpu=v3` | §2.2 | never |
| register machine | §2.2 | §2.2, bold |
| `r0`–`r10`, `w0`–`w10` | §2.2 | §2.2 |
| JIT | §2.2 table | never |
| `%n` names | §2.2 | §2.2 |
| `fn f0` | §2.2 | never |
| `entry:` (block label) | §2.2 | implicitly, §2.3 |
| basic block | §2.3 | §2.3, bold |
| terminator | §2.3 | §2.3, italic |
| control-flow graph (CFG), edge | §2.3 | §2.3, bold |
| φ (phi) | §2.3 | §2.3, one clause |
| MLIR, Cranelift | §2.3 | never |
| block parameter, `= arg` | §2.3 | §2.3, bold |
| Mid `jump`, Mid `br` | §2.3 listing | §2.3 prose |
| back edge | Fig 2.1 caption | never (inferable) |
| stack of names | §2.4 | §2.4 |
| `fresh()`, `emit()`, `BIN`, `ins.imm` | §2.4 code | never (`imm` not inferable) |
| interpreter | §2.5 | §2.5, bold |
| `eval` | §2.5 | §2.5 |
| differential testing | §2.5 | §2.5, bold |
| boundary values, seeded random pairs | §2.5 | assumed |
| `tk`, `tk.ir`, `frag.cfg`, `frag.ssa`, `.op`, `attrs`, builder `b` | §2.6 | never |
| constant folding (`fold`), dead-code elimination (`dce`), `tk.seq` | §2.6 | §2.6 prose |
| `align=4` | §2.6 | never |
| `total` | §2.6 | one clause; code never in the text |
| profiler, tracer, probe | §2.7 | assumed |
| `profileMid`, blocks mode, `readProfile`, layout | §2.7 | §2.7 |
| `i64`, `offset=`, 64-bit counter | §2.7 / sketch | never |
| `instantiate(c, resolve)`, `invoke`, `export('memory').value.u8` | §2.7 | never (signature only in §2.10) |
| actor, `user` actor | §2.8 | §2.8 |
| rewrite rule | §2.8 | never |
| `v.history()`, `v.loc`, `v.trace()` | §2.8 | §2.8 |
| `v.loc.where` | Fig 2.4 header | never |
| PatchOS, compiler explorer, running window | §2.8 | never in Chapter 2 (PatchOS glossed in §3.11) |
| audit trail | §2.9 | by context |
| `wat()`, `wat.withMap`, `Machine`, `decode`, `m.counters` | §2.5 / §2.9 code | never in Chapter 2 |
| `toSSA`, `midText`, `differential`, `pairs` | §2.10 | named only |
| dominance frontiers, Bril | Further reading | never |

### Chapter 3

| term / notation | first used | defined |
|---|---|---|
| loader | opening ¶ | §3.1, bold |
| linking; linker, dynamic linker | opening ¶ | §3.1, bold / italic |
| POSIX | opening ¶ | §3.5, "the interface of Unix" |
| handle | opening ¶ | §3.6, bold |
| byte copied | opening ¶ | §3.4, bold |
| program loading, relocation, symbol resolution, symbol | §3.1 | §3.1, italic |
| `printf`, C library | §3.1 | assumed |
| ELF | §3.1 | name expanded only |
| `execve` | §3.1 | never |
| segment, `PT_LOAD`, program header table, `PT_INTERP` | §3.1 | never (`PT_INTERP` described by its function) |
| map (verb) | §3.1 | never |
| shared library | §3.1 | §3.1, in passing |
| environment variable, `LD_BIND_NOW`, lazy binding | §3.1 | lazy binding explained |
| decode / validate / link / allocate / start | §3.2 | §3.2 |
| data segment | §3.2 | never |
| start function | §3.2 | §3.2, italic |
| `LinkError`, `CompileError`, `RuntimeError` | §3.2 | §3.2 |
| personality | Fig 3.1 caption | §3.5, italic |
| system-call table | §3.3 | §3.3, italic |
| authority | opening ¶, §3.3 | never as a term |
| WALI | §3.3 | §3.3 one clause; §3.9 |
| application binary interface (ABI) | §3.4 | §3.4, bold |
| `errno`, negated error code | §3.4 | in passing |
| copy-in, copy-out | §3.4 | §3.4, bold |
| thread | §3.4 | never |
| table of open files | §3.4 | §3.5 (descriptor table) |
| EFAULT −14 | §3.4 | §3.4 |
| file descriptor | §3.5 | §3.5, bold |
| stdin / stdout / stderr | §3.5 | assumed |
| ENOENT −2, EBADF −9, EINVAL −22, EACCES −13 | §3.5 | numbers only; meanings never (EINVAL "(a directory)") |
| file position (`@64`) | Fig 3.2 | never in prose |
| `local.tee`, `drop`, `return`, `(memory …)`, `(data …)` | §3.5 listing | never |
| ambient authority | §3.5 | §3.5, bold |
| user ("Run by Ada"), permission bits | §3.5 | never |
| confused deputy | §3.5 | by Hardy's story |
| capability | §3.5 | §3.5, bold |
| preopen | §3.6 | §3.6, bold |
| `open_at`, directory handle, path component | §3.6 | §3.6 |
| Capsicum, capability mode, `openat` | §3.6 | named only |
| working directory / `cwd` | Fig 3.4 caption; §3.8 code | never |
| attenuate | §3.6 Exercise | §3.11 ("attenuation") |
| ⌈ ⌉ | §3.7 | never (standard notation) |
| asynchronous I/O | §3.7 Exercise | Chapter 9 |
| `spawn`; `pid` | §3.8 | `spawn` by its code; `pid` never |
| WASI; Preview 1; rights | §3.9 | §3.9 (rights italic) |
| `path_open`, `fd_prestat_get`, `wasi_snapshot_preview1` | §3.9 | named only |
| Component Model | §3.9 (→ §3.10) | §3.10, bold |
| WIT | §3.9 (→ §3.10) | §3.10, bold |
| records, variants, lists | §3.9 | never |
| `async`, `stream<T>`, `future<T>`, runtime, `wasi:io` | §3.9 | never |
| libuvwasi, WAZI, Zephyr, real-time OS | §3.9 | named only |
| microkernel | §3.9 | Chapter 8 |
| component | §3.9 | never |
| canonical ABI | §3.10 | §3.10, italic |
| interface, world, resource | §3.10 | §3.10, italic |
| `own` / `borrow` handle, drop (of a handle) | §3.10 | one sentence |
| `enum`, `u32`, `list<u8>`, `string`, `result<T, E>` | §3.10 WIT | never |
| core function | §3.10 | never |
| return area | §3.10 | §3.10, italic |
| tag | §3.10 | never |
| `realloc` | §3.10 | never |
| PatchOS | Chapter 2 §2.8 | §3.11, "a programmable desktop in one HTML file" |
| broker, service, method, endpoint | §3.11 | never |
| grant | §3.11 | §3.11, italic |
| owner | §3.11 | never |
| `pulse-ir` | §3.11 code | never |
| dispatch, pending, `job` | §3.11 | never |
| revoke, retire | §3.11 | §3.11 |
| `structuredClone` | §3.11 | glossed as copy-in |
| Lind-Wasm, cage | §3.12 | cage italic |
| trusted runtime | §3.12 | never |

---

## What worked (keep it)

### Chapter 2
- §2.1's first paragraph. "Each of these needs the guest's code to contain something its author did not write" made me want a compiler before I knew what one was for.
- §2.2's three shapes of one function side by side, with the three-row comparison table. It is the clearest statement of why an IR exists that I have read.
- §2.3's SSA definition: "'Static' refers to the text. A definition inside a loop runs many times, but it is still written once", with the eBPF `w0` as the counterexample.
- "Read it block by block", and Figure 2.1 with arguments written on every edge. I could follow `sum` without any knowledge of φ.
- §2.4, the best part of either chapter. The rule (a stack of names, not values) is stated in three sentences. The real code is six lines. Figure 2.2 lays it out row by row, and the translate stepper lets me watch `local.set` emit nothing. I translated `priority` and `clamp` by hand and matched the toolkit.
- §2.5's Careful. Changing `lt_u` to `lt_s` makes three engines agree on a wrong program, and the first failing input is given. It taught me the limit of differential testing in one example.
- The 40 + 2 folding example with its before-and-after listing, and "It needs no table of how to add, because the IR already says what `add` means."
- Figure 2.3's explanation of n + 1 versus n, cross-checked against the teaching machine. Every check the chapter claims is one I could repeat (once I had `total`).

### Chapter 3
- §3.2's phase table: one failing program per phase, with the browser engine's verdict and OS-1's side by side, and Figure 3.1. The two disagreements (`huge` and `wrongtype`) teach more than the agreements.
- §3.3's "imports are the whole system-call table", with the real `WebAssembly.Module.imports(cat)` output, and the contrast with Linux's `syscall` with any number.
- §3.4's code for `range`, `copyIn` and `copyOut`, and the typed-array Careful (`subarray(-4)`, 0xFFFFFFF0 → −16). I would have written exactly that bug.
- Figure 3.2, which shows the real bytes of the path and the buffer, and the arithmetic of the range check.
- The `cat` run. Every number in the text, in Figure 3.3, in the run table and in the stepper frames agrees, and I could re-derive all of them from the listing.
- `snoop` as the turn into ambient authority, followed by Hardy's confused deputy. A story I will remember.
- `reachable` over 22,220 paths. A claim about authority made checkable by brute force. I re-derived 22,220.
- §3.7's formulas, with every constant traced back to the listing ("The 14 is the loop body…"), and "The bytes copied do not depend on B".
- The §3.8 run table, and "A bad pointer in a system call is an error the program sees, not a trap."
- Figure 3.6's two layerings ("the policy is part of the trusted host" versus "the policy is a module"). §3.10's "Compare the WIT with OS-1's calls and three things are gone". §3.11's closing three-design table.

---

## Top issues ranked by harm to a newcomer

1. **C2.1** `total` is never shown, so §2.6–2.7's claims, Figure 2.3 and an Exercise cannot be checked until a sketch in §2.9 (high).
2. **C3.8** PatchOS's broker code introduces about nine undefined concepts in the chapter's steepest stretch, and belongs in a later chapter.
3. **C2.6** "Value" changes meaning, so the counts 15 and 40 contradict the definition just taught.
4. **C3.2** "Authority equals the import list" is contradicted by the chapter's own preopens, and it is the slogan the Key points repeat.
5. **C2.3** OS-0 "cannot stop a loop" contradicts the Chapter 1 fuel I remember, on the chapter's first page.
6. **C3.3** The only reason given for copying needs guest threads, which do not exist yet. The reason that does hold is presented as an afterthought.
7. **C3.7** "Component" is never defined, and the canonical-ABI paragraph assumes C and Rust background.
8. **C2.5 / C2.4** eBPF, one of the three shapes, is never explained, and the motivating table is mostly forward references.
9. **C3.4** Ambient authority is defined by "who the program is", in a kernel that has no users.
10. **C2.8 / C2.2** The toolkit's API appears without introduction, and one snippet runs on the wrong program.
11. **C2.7** The translator's creation of `%1`, `%3` and `%7` is asserted three times and never explained, and locals starting at zero is never said.
12. **C3.6 / C3.5** "The same argument, three times" is never named, and the WALI no-copy reasoning applies equally to OS-1.
13. **C3.1** The ELF paragraph is the entry cost of Chapter 3.
14. **Progression**: Chapter 3 uses nothing from Chapter 2, so Chapter 2 reads as a detour. Either move it to just before Chapter 4, or make Chapter 3 use the inspector once.
