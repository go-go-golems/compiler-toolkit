# Newcomer review: Preface and Chapter 1 ("What is an operating system when the machine is virtual?")

Reader: a JavaScript web programmer who has never studied operating systems or compilers. I read `chapters/00-preface.md` and then `chapters/01-virtual.md` in order, from first line to last. I looked at each figure preview where the text places it (`harness/_figs/01-virtual-1..5.png`, `01-virtual-walk-crossing-1..4.png`) and at the sketch frames (`harness/_sketches/stepper-*.png`, `validator-*.png`) where a Try it callout sends me. I edited no chapter file.

**Counts: 2 high, 16 medium, 10 low (28 findings).**

---

## 1. Findings

### Preface

**P.1 (Preface, P.1 and P.2): the promise "every term is defined before it is used" is broken on the preface's first page**
- Quote: "every term is defined before it is used, and Part I uses no mathematics beyond arithmetic"; also "every operation of a program's intermediate form can be executed".
- Category: undefined-term. Severity: **medium**.
- Student: two paragraphs before that promise I had already read *kernel*, *verifier*, *process*, *processor privilege levels*, *runtime*, *scheduling policies* and *packet filters*. Then *intermediate form*, which is the one phrase that is supposed to tell me what the second tool (compiler-toolkit) is. The P.2 table then adds *system calls*, *continuations*, *yield*, *microkernel*, *drivers*, *typed messages*, *unforgeable handles* and *attenuated and revoked*. I took the promise literally and went looking for the definitions. When I found none, I stopped trusting it, and the promise is exactly what makes a newcomer willing to keep going. I came away from P.1 with no idea what compiler-toolkit does. "Intermediate form" meant nothing to me, so "every operation ... can be executed" told me nothing.
- Fix: add one sentence after the promise: "The preface and its table use terms as previews; each is defined in the chapter the table names." Gloss *intermediate form* in place: "the simplified version of a program that a compiler works on between reading the source and writing the output."

**P.2 (Preface, P.2 and P.6): the book's Parts are referred to but never listed**
- Quote: "Part I builds the first two."; "organized the same way as Part II of this book".
- Category: order. Severity: low.
- Student: the table is there "so that you can see where Part I is heading", but nothing says which chapters make up Part I. I guessed Chapters 1 to 3, because OS-1 is in Chapter 3. Then §1.1 says "Chapter 4 refines this definition, but it is enough for Part I", and §1.4 says "Part III of this book returns to that line of work". I still cannot say where Part II or Part III begins.
- Fix: add a "part" column to the P.2 table, or one line: "Part I: Chapters 1–3; Part II: 4–…; Part III: …".

### Chapter 1

**C.1 (§1.2): "register" is never defined, but the system-call listing and the stack-machine definition depend on it**
- Quote: "add two numbers held in registers"; "The program puts the number of the service in one register and its arguments in others"; and in §1.3, "instead of naming registers".
- Category: undefined-term. Severity: **medium**.
- Student: from the listing I guessed that a register is a variable inside the CPU. I could not tell whether there are a few or thousands, or why `rax`, `rdi`, `rsi` and `rdx` have those names. `lea` and `[msg]` are also unexplained: where is `msg`? *File descriptor* is used without definition ("file descriptor 1, standard output"). In §1.3 the defining contrast of a stack machine is "instead of naming registers", so the guess I made here carries the definition there.
- Fix: one sentence: "A register is one of a small, fixed set of named storage slots inside the processor, each holding one number. `rax`, `rdi`, `rsi` and `rdx` are four of the sixteen general-purpose registers of x86-64." Gloss `lea rsi, [msg]` as "put the address of the label `msg`, where the six bytes are stored, into `rsi`". Gloss a file descriptor as "a small number the kernel gave the program to name an open file or stream".

**C.2 (§1.2, last paragraph): the Popek–Goldberg paragraph is a difficulty jump, and as written it reads like a tautology**
- Quote: "a machine can run a kernel underneath another kernel, by letting the inner one's sensitive instructions trap and emulating them, exactly when every sensitive instruction is privileged".
- Category: difficulty-jump / confusing. Severity: **medium**.
- Student: (1) I could not tell which kernel is the "inner" one. One kernel runs "underneath", so is the inner one the lower one or the upper one? (2) Nobody has told me why anyone would run a kernel under another kernel. That motivation ("what a cloud provider rents out") comes a section later, in §1.3. (3) A privileged instruction was defined as one that "change[s] how memory addresses are translated, talk[s] to devices, or switch[es] off interrupts". A sensitive instruction is one that "reads or changes machine state that the kernel must control". By those definitions every sensitive instruction looks privileged already, so the theorem seemed to say nothing. (4) "Emulating" is undefined. I understood the takeaway sentence ("the kernel's authority is a property of the hardware") but not the theorem it is drawn from.
- Fix: name the two layers ("the lower one, often called a hypervisor; the upper one, the guest kernel"). Move the cloud motivation here. Give one example of an instruction that is sensitive but not privileged: an instruction that, in user mode, quietly gives a different answer instead of trapping, so the lower kernel never sees it. Otherwise move the theorem to Further reading and keep only the takeaway.

**C.3 (§1.3, vocabulary list; §1.9): "module" is used in three senses, and the §1.9 count is wrong**
- Quote: "It is named by two strings, a module name and a field name, such as `os` and `putc`."; "The chapter added four modules to the book's library."
- Category: confusing or contradictory. Severity: **medium**.
- Student: one bullet earlier a module was defined as "a binary file that contains functions". So I went looking for the `os` module's binary file. There is none: `os` is a key of the JavaScript `imports` object in §1.7. In §1.9 "modules" are JavaScript files, and the listing names only three: `lib/wat.js`, `lib/machine.js` and `lib/os0.js`. I counted three, not four. I guessed the fourth is `lib/programs.js`, but the text does not say.
- Fix: in the import bullet, write "a module name (here `os`, which names a group of host functions, not a WebAssembly module)". In §1.9 write "library files" and either list the fourth one or say "three".

**C.4 (§1.3, stack-machine paragraph): `br_if`'s condition is never stated**
- Quote: "A branch, `br` or `br_if`, does not name an address."
- Category: undefined-term. Severity: low.
- Student: I had to work backwards from "i32.eqz pushes 1 if it was ... If it was zero, br_if $done leaves the block" to conclude that `br_if` branches when the top value is not zero. I only confirmed that it pops that value from Figure 1.4, where the type stack is empty after `br_if`.
- Fix: "`br_if` pops one value and branches only if it is not zero; otherwise execution continues with the next instruction."

**C.5 (§1.3, Figure 1.2): decimal byte ranges on a hexadecimal grid, plus unglossed "opcode", "function index" and "version 1"**
- Quote: "call $putc: 10 00, bytes 75–76"; "The header says this is version 1 of the binary format."; and §1.3, "The current standard is the WebAssembly 3.0 specification".
- Category: figure-or-code. Severity: low.
- Student: the rows are labelled `0x00`, `0x10` and so on and the columns `0` to `f`, but the legend ranges are decimal. I found byte 75 only after working out 75 = 0x4b, which is row 0x40, column b. The convention in P.5 makes this technically correct, but it was a trap. All the ranges are right; I checked every one (see §2). Other things I did not understand: why `putc` is "function index 0" and `_start` is function 1 (the export section ends `00 01`); what an "opcode" is; and why the specification is 3.0 while the binary says version 1. The header and import shades look the same in the PNG.
- Fix: give each range in hex too (for example "0x4b–0x4c"). Add one clause: "functions are numbered with imports first, so `putc` is 0 and `_start` is 1; an opcode is the byte that says which instruction this is." Add one sentence: "the binary format's version number has stayed 1 through specification 3.0."

**C.6 (§1.4, Figure 1.3): the layering contradicts the definition of host, and the host's call into the guest is missing**
- Quote: the figure's labels "engine: validates and runs modules (V8, Wasmtime, the teaching machine)" and "boundary: imports and exports"; and §1.3, "The host is the program that embeds the engine".
- Category: figure-or-code. Severity: **medium**.
- Student: (a) The figure stacks guest instances on top of the kernel, and the kernel on top of the engine, the same way Figure 1.1 stacks programs over the kernel over the CPU. But §1.3 says the host *embeds* the engine, and the guest's instructions are executed by the engine, not by the host. I could not reconcile "the engine replaces the processor" with a picture in which the guests sit on the kernel rather than on the engine. (b) The boundary is labelled "imports and exports", but no arrow shows the host calling an export (`_start`). §1.6 counts that call as a crossing, so it is half of what the boundary carries. (c) The "return" arrow goes to instance C, which never called anything. An import call returns to the instance that made it. Figure 1.1 does the same thing, returning to the shell after program A's system call, and nothing explains it.
- Fix: draw the engine as the box that contains the instances, with the host beside or around it. Add a host-to-instance arrow labelled "call an export (`_start`)". Draw "return" back to the caller A, or explain in the caption that a scheduler may return to someone else (Figure 1.1 only).

**C.7 (§1.4, Careful callout): it contradicts §1.2 about where a program resumes after a trap**
- Quote: in §1.2, "the kernel can return to the program at the instruction after the one that trapped"; in the Careful callout, "resume the program at the faulting instruction".
- Category: confusing or contradictory. Severity: **medium**.
- Student: §1.2 told me the kernel resumes *after* the trapping instruction. The Careful callout, which exists to stop me getting traps backwards, says it resumes *at* the faulting instruction. I could not tell which one is true, or whether it depends on the kind of trap.
- Fix: say both in §1.2: "after a system call the kernel returns to the next instruction; after a fault it has fixed (for example by mapping the missing memory) it runs the faulting instruction again."

**C.8 (§1.4, Careful callout): "the stack" here is not the stack I was taught, and `unreachable` is never introduced**
- Quote: "unwinds every guest function on the stack"; "An out-of-bounds load, `unreachable`, or a division by zero".
- Category: undefined-term. Severity: low.
- Student: the only stack defined so far is the operand stack, which holds values, not functions. I guessed this means a JavaScript-style call stack, but the chapter never introduces one. `unreachable` looks like an instruction, yet §1.3 never lists it.
- Fix: write "the call stack (the guest functions that have been called and have not yet returned)", and "`unreachable` (an instruction that always traps)".

**C.9 (§1.5, second paragraph): the claim that one pass needs structured control flow is asserted, not shown**
- Quote: "Validation needs only one pass over each function, front to back, and that is the reason for WebAssembly's structured control flow."
- Category: motivation. Severity: **medium**.
- Student: I know `goto` only as "considered harmful". I could not see why a validator could not handle an arbitrary jump in one pass. My guess was that a jump backwards to an earlier instruction means the validator has already checked that instruction without knowing about the second way in. Nothing in the chapter confirms or refutes that. Key points repeats the claim ("structured control flow is what makes one pass enough"), so it is meant to be learned, and it is not taught.
- Fix: add a four-line contrast. With a jump to an arbitrary instruction, the validator can reach a target from two places with different stacks, or reach it before it has seen the jumps into it, so it must go back and check again. With `block` and `loop`, every target is opened, with its types, before any branch to it.

**C.10 (§1.5, Figure 1.4 caption; §1.3 listing; §1.6 formula): the function's own `end` is counted everywhere but appears nowhere in the listing**
- Quote: "the type stack after each of the 17 instructions of hello's `_start`"; "it is empty at both `end`s"; in §1.6, "The `block` and `loop` at the start and the function's `end` cost one each."
- Category: figure-or-code / number-noise. Severity: **high**.
- Student: I counted the §1.3 listing: block, loop, twelve instructions from `local.get $p` to `br $next`, then `end`, `end`. That is 16 instructions and two `end`s. Figure 1.4 says 17 and draws three `end`s, then its caption says "both `end`s". In §1.6 I tried to rederive the book's cost formula from the listing. I got 2 + 12n + 5 = 12n + 7, and the "+1 for the function's `end`" points at nothing I can see. I first guessed that "the function's end" was the second listed `end`. But `br_if $done` "jumps forward past its end", so that `end` is never executed, and the sum did not work. I learned the truth only from the sketches, which print `16 end (function)`, and from the three `0b` bytes at offsets 86–88 in Figure 1.2, which nothing in the text points out. This is the headline formula of the book's cost model, and it cannot be reproduced from the listing it is about.
- Fix: one sentence after the listing: "The text format closes the function with `)`. The binary ends every function body with an explicit `end` (the last `0b`, at offset 88 in Figure 1.2), so `_start` has 17 instructions." In Figure 1.4, label the last column "end (function)" and change "both `end`s" to "all three `end`s".

**C.11 (§1.5 table; §1.6; §1.7 Try it): `if`, `else` and region results are used without ever being introduced**
- Quote: "an `if` that promises a result and has no `else`"; "It also knows how many values each region was entered with and how many it must end with."; "including the structured markers `block`, `loop`, `if`, `else` and `end`"; "Step forward through the `if`".
- Category: undefined-term / order. Severity: **medium**.
- Student: §1.3 introduced only `block` and `loop`, and neither of them has a result. I do not know what `if` pops, where it branches when false, or what it means for a region to "promise a result". All of hello's regions end empty. So the `ifresult` error is a message about two things I have never seen, and the Try it in §1.7 asks me to step through an `if` in a program whose source the chapter never prints (C.23).
- Fix: add two sentences to the control-flow paragraph of §1.3. "`if … else … end` pops a value and runs the first part if it is not zero, otherwise the `else` part (or nothing). A region may declare a result, as in `if (result i32)`, and must then leave exactly that value on the stack." Show the five-line `ifresult` module in §1.5.

**C.12 (§1.5, `depth` row and the paragraph after the table): numeric branch depths are never defined**
- Quote: "`br 2` inside a single `block`"; "`br 0` would leave the block, and `br 1` would return from the function."
- Category: undefined-term / order. Severity: **medium**.
- Student: in §1.3 branches named regions (`$done`, `$next`). Now they take numbers. I had to infer the rule: count outward from the innermost open region, starting at 0, with the function body as the outermost. To check it on hello, inside the loop I expected `$next` = 0, `$done` = 1 and the function = 2. The validator sketch at pc 7 (`validator-s8.png`) shows `0: loop $next` and `1: block $done`, and no 2 (see C.13).
- Fix: state the rule in §1.3 with hello's three numbers: "A label name is shorthand for a depth: inside the loop, `$next` is 0, `$done` is 1, and the function body itself is 2."

**C.13 (§1.5, Try it): the labels column shows one label where the text promises two**
- Quote: "The validator stops at the `br 2`, and the labels column shows why: only two labels are in scope."
- Category: figure-or-code / confusing or contradictory. Severity: **high**.
- Student: the rejected frame (`validator-s3-programdepth.png`) lists exactly one entry under LABELS IN SCOPE, `0: block`, while its own message says "only 2 enclosing labels". In the hello run the first frame says "the function as the only label". At pc 7, though, the column lists only `0: loop $next` and `1: block $done`. The function label disappears whenever a block is open. Going by the sketch, I would conclude that `br 1` is also out of range in `depth`, which contradicts the sentence right above the Try it ("`br 1` would return from the function"). This is the one place where the chapter shows me what "enclosing labels" means, and it shows the wrong thing. Figure 1.4's "labels" rows also draw only `block $done` and `loop $next`, with no bar for the function.
- Fix: the validator sketch must always list the function as the outermost label (`1: function` in `depth`; `2: function` in hello inside the loop). Add a third bar, "function", under Figure 1.4.

**C.14 (§1.5, Figure 1.4 caption and Exercise): "a stack that can supply any type" is introduced in one clause and then becomes the hint**
- Quote: "the validator would treat the stack there as able to supply any type"; "against a stack that can supply any type, so it must still make sense".
- Category: difficulty-jump. Severity: **medium**.
- Student: if the stack after a `br` can supply any type, then any `i32` code I put there should validate. Part I has only `i32`, so I could not build a type error in dead code, which is where the hint sends me. After a while I saw the easy answers: `br 5` after a `br`, or an `i32.load` in a module with no memory, placed where it is never reached. But the hint points me at the hardest mechanism in the chapter instead of at the six-row table I had just read.
- Fix: give one example in the caption: "after `br`, a lone `i32.add` is accepted (the stack supplies its two `i32`s), but `br 5` or an `i32.load` without a memory is still rejected". Change the hint to "put one of the table's six mistakes after a `br`".

**C.15 (Figure 1.4; validator sketch; Walkthrough 1.1; §1.9): "pc" is never defined**
- Quote: "pc 1: type mismatch"; "the guest is suspended at pc 9"; "`{ op, pc, crossing?, mem?, trap? }`".
- Category: undefined-term. Severity: low.
- Student: from the numbered listings I guessed it is the instruction's index in the function. I then confused it with the step count, because at step 9 the next pc is also 9 (`stepper-s9.png`), which is a coincidence.
- Fix: in §1.5: "the *pc* (program counter) is the index of an instruction in its function, counted from 0 as in the sketches."

**C.16 (§1.6): "five more" is followed by a list of four**
- Quote: "The zero at the end costs five more: the load, the copy, the test and the branch out."
- Category: number-noise. Severity: low.
- Student: I counted four items and thought one instruction was missing. It is `local.get $p`. The five itself is correct: local.get, load8_u, tee, eqz, br_if.
- Fix: "the `local.get`, the load, the copy, the test and the branch out."

**C.17 (§1.6): two units are counted, with no exchange rate between them**
- Quote: "On real hardware a system call costs far more than an ordinary instruction"; "A call to an import is cheaper than that".
- Category: motivation. Severity: low.
- Student: "far more" and "cheaper" give me no scale. When a later mechanism trades ten steps for one crossing, I will not know whether that is a good deal. This is the "cost that changes a decision" that P.4 promises numbers for.
- Fix: give one order of magnitude, measured on the bench (for example the time per crossing against the time per step on the browser's engine), with the caveat that it varies.

**C.18 (§1.7, first paragraph): "entry point" is used in a new direction, and "only then gets control back" contradicts the crossings**
- Quote: "gives it a fixed set of entry points for devices, runs it until it ends, and only then gets control back"; P.5, "a function named `_start` that the kernel calls"; §1.7, "Each crossing is a moment when the host holds control while the guest waits."
- Category: confusing or contradictory. Severity: **medium**.
- Student: P.5 defined an entry point as the program's function that the *kernel* calls. §1.2 used it for the kernel's address that a trap enters. Here entry points are the *imports*, functions the program calls into the OS. That is three meanings, two of them opposite. "Only then gets control back" says the monitor is idle during the run, yet thirty lines later the host holds control at every crossing.
- Fix: call the imports "service functions" or "the monitor's entry points (the imports)". Replace "only then gets control back" with "and only then can it run anything else. It gets control at every crossing, but always hands it back to the same program."

**C.19 (§1.7, the OS-0 listing): the listing cannot do what the table says it did**
- Quote: "This is `lib/os0.js` without its tracing."; "run by the monitor on both engines".
- Category: figure-or-code. Severity: **medium**.
- Student: the listing always builds `new Machine(...)`, the teaching machine. There is no `engine` option, although §1.9's signature is `os0(bytes, { input, engine, fuel, trace })`. So I could not see how the "browser's engine" rows were produced, or where the crossing counter mentioned in §1.6 ("the host wraps each import in a function that adds one") lives. I checked `lib/os0.js` on the bench: it has an 11-line native path, `runNative`, that the listing leaves out without saying so.
- Fix: "This is `lib/os0.js` without its tracing and without its second path, which hands the same bytes and imports to the browser's engine, with each import wrapped to count crossings." Or show the 3-line wrapper.

**C.20 (§1.7, the fuel paragraph): OS-0 already has fuel, but the preface gives fuel to OS-3 in Chapter 6**
- Quote: "The monitor passes `fuel` to the teaching machine."; P.2, "OS-3 | Fuel | takes the processor back from a program that will not yield".
- Category: confusing or contradictory. Severity: low.
- Student: I wondered what Chapter 6 still has to build. The answer is scattered: §1.4 says that in compiled engines fuel is inserted "by the engine's compiler", and the §1.8 table says "on the browser's engine". Nothing here joins those pieces up.
- Fix: one sentence: "The teaching machine is an interpreter, so it can count steps for free. An engine that compiles the guest to machine code cannot, and Chapter 6 builds fuel for it by rewriting the guest's code."

**C.21 (§1.7, Walkthrough 1.1): the resume frame skips the instruction it says the guest resumes at**
- Quote: frame 2, "the guest is suspended at pc 9"; frame 3, "the guest continues where it stopped"; caption, "One call of `putc`".
- Category: figure-or-code. Severity: **medium**.
- Student: frame 3 marks line 10 (`i32.const 1`) as next, at steps 10, with `0` on the stack. `local.get $p` at pc 9 has already run. So "where it stopped" (pc 9) never appears, and I first thought the return from `putc` skips an instruction. Frame 4 then jumps 70 steps to the end of the run, which is not part of "one call of `putc`". The counts themselves are right: steps 8, 9, 10; crossings 1, 2, 2.
- Fix: make frame 3 the state just after the return (steps 9, next = 9 `local.get $p`, stack empty). Label frame 4 "later: the run ends" or drop it.

**C.22 (§1.7 table; §1.5; §1.6): contradictory claims about what `lib/programs.js` holds and what is checked**
- Quote: "Here are the four programs of `lib/programs.js`"; §1.5, "Here are six modules from `lib/programs.js`"; §1.6, "This chapter's check script runs every program in `lib/programs.js` on both and requires that they do."; §1.7, "the guest's call of `_start` fails".
- Category: confusing or contradictory. Severity: low.
- Student: the same file holds four programs and also six other modules. §1.6 says every program runs on both engines, but `spin` "would never return" on the browser's engine. §1.9 gets it right ("every program that ends"). And `_start` is called by the host, not the guest (§1.6: "the host's one call of `_start`").
- Fix: write "the four runnable programs", make §1.6 match §1.9, and write "the host's call of `_start` fails".

**C.23 (§1.7, Try it; table rows for `upper` and `oob`): `upper` and `oob` are run, counted and stepped through, but never printed**
- Quote: "It is paused at step 40 of `upper`, which has read `Hi,` and written back `HI`. Step forward through the `if`".
- Category: figure-or-code. Severity: **medium**.
- Student: I could check `upper`'s 20 crossings from the prose (1 + 10 + 9) and its output, but not its 149 steps or the state at step 40, because the chapter never shows the program. The sketch frames given for this review include no `upper`, `oob` or `spin` frame. `stepper-s40.png` shows *hello* at step 40 (console `hel`), so I cannot confirm that the link opens `upper` at all. I then read `lib/programs.js`. Its numbers hold: 2 + 6×14 + 3×19 + 5 + 1 = 149; step 40 falls after the third `getc` and the second `putc`; `oob` is 4 steps (`i32.const 72`, `call`, `i32.const 65536`, the trapping load). But `upper` uses `i32.lt_s`, `i32.sub`, `i32.lt_u` and `if`, none of which the chapter introduces, plus the trick of testing `c − 97 < 26` as an unsigned comparison to mean "is a lowercase letter". A newcomer stepping through it in the sketch will not understand that test.
- Fix: print `upper` (17 lines) and `oob` (6 lines) in §1.7, with two sentences on `lt_s`/`lt_u` and on the unsigned-range trick. Render the `program=upper&step=40`, `oob` and `spin` frames, and check that the link's `program` parameter is applied.

**C.24 (P.3, §1.5 and §1.7 sketches): defects in the sketch frames**
- Quote: n/a (frames).
- Category: figure-or-code. Severity: low.
- Student: `stepper-s80.png` (done) shows LOCALS `$p 0`, `$c 0`. But `$p` reached 6, and I briefly doubted my reading of the loop. In `validator-t0.png` and `validator-s0.png`, "before the first instruction: empty" is overprinted by "the function only" in the next column. In the rejected `depth` frame the column header silently switches from TYPE STACK AFTER IT to TYPE STACK BEFORE IT.
- Fix: show the final locals, or "(frame gone)", after `_start` returns. Wrap or shorten the empty-stack label. Keep one column header, or point out the switch.

**C.25 (§1.8 table): "Chapters 3 and 4" promise isolation that §1.4 says I already have**
- Quote: "keep programs from reading each other's data | there is only one program at a time | Chapters 3 and 4".
- Category: confusing / motivation. Severity: **medium**.
- Student: §1.4 and Figure 1.3 taught that each instance "owns a linear memory that no other instance can address". So I expected two instances to be isolated for free and could not see what Chapter 4 ("each process gets its own memory", §1.1 table) has left to build. I guessed it is about programs that must *share* some memory, or about protecting the kernel's own data, but that is a guess.
- Fix: one clause in the "why not" or "where" cell saying what instance isolation does *not* give (whatever Chapter 4 actually adds), so the promise does not read as a repeat of §1.4.

**C.26 (Key points, third bullet): it pairs the replacements differently from the §1.4 table**
- Quote: "A WebAssembly host has no privileged instructions, no interrupts and no MMU. Their places are taken by imports, by traps that end a call, and by bounds-checked linear memory, one per instance."
- Category: confusing or contradictory. Severity: **medium**.
- Student: I read the two lists in parallel: privileged instructions → imports, interrupts → traps, MMU → bounds checks. That contradicts the §1.4 table, where privileged instructions have no counterpart ("none exist"), imports replace *system calls*, traps replace *faults*, and the timer interrupt is replaced by "nothing". Also the *host* is an ordinary process on an OS with an MMU (the Figure 1.3 caption says so). It is the guest that lacks these things. This is the bullet I would memorise, and it would teach me the wrong pairing.
- Fix: "A guest has no privileged instructions and no interrupts. System calls become calls to imports, faults become traps that end the call, and the MMU's job is done by bounds checks on each instance's linear memory."

---

## 2. Counts and claims checked

| claim | where | result |
|---|---|---|
| hello's binary is 103 bytes | §1.3, Fig 1.2 | holds: rows 0x00–0x50 full (96) + 7 in row 0x60 |
| section ranges 0–7, 8–17, 18–30, 31–34, 35–39, 40–51, 52–88, 89–102 | Fig 1.2 | all hold (each is id + length byte + stated length: 8, 11, 2, 3, 10, 35, 12) |
| `call $putc` is `10 00` at bytes 75–76 | Fig 1.2 | holds (0x4b–0x4c) |
| 17 instructions in `_start` | Fig 1.4 | holds for the binary (three `0b` at 86–88), **not** for the §1.3 listing (16) |
| "empty at both `end`s" | Fig 1.4 | **does not hold**: the figure draws three `end`s (empty at all three) |
| type stack never exceeds 2 | Fig 1.4, Fig 1.5 | holds (only after `i32.const 1`) |
| 12 instructions per byte | §1.6 | holds |
| "five more" for the zero | §1.6 | count holds; the list that follows names only four |
| steps = 12n + 8; 80 steps, 7 crossings for n = 6 | §1.6 | holds, but only if you know about the hidden function `end` (C.10) |
| Fig 1.5 crossing ticks | Fig 1.5 | at steps 0, 9, 21, 33, 45, 57, 69: holds (12 apart) |
| Fig 1.5 right panel | Fig 1.5 | n = 0 → 8, n = 6 → 80, n = 12 → 152: dots on the line |
| "nine steps in, ... just after it has written its first character" | P.3 Try it | holds (`stepper-s9.png`: steps 9, crossings 2, console `h`) |
| hello at step 40 | `stepper-s40.png` | consistent: 2 + 12×3 = 38, then `local.get`, load; stack 108 'l', console `hel`, crossings 4 |
| upper: 9 input bytes, output `HI, OS-0!`, 20 crossings | §1.7 | holds from the prose |
| upper: 149 steps; step 40 has read `Hi,` and written `HI` | §1.7 | not checkable from the chapter; holds against `lib/programs.js` |
| oob: 4 steps, 2 crossings; 65,536 is one past the end | §1.7 | not checkable from the chapter; holds against `lib/programs.js` |
| spin: 1,000 steps at fuel 1,000, 1 crossing | §1.7 | consistent with the definitions |
| `depth`: "only 2 enclosing labels" | §1.5 | the message holds (block + function); the sketch shows **one** (C.13) |
| "four modules" added | §1.9 | **three** files listed |
| "the four programs of `lib/programs.js`" | §1.7 | contradicts "six modules from `lib/programs.js`" in §1.5 |
| OS-0 is "about forty lines" | lead | the chapter's listing is 15 lines; not checkable from the chapter (`lib/os0.js` is 55 lines with comments) |
| thirteen systems OS-0 to OS-12 | P.2 | holds (13 rows) |
| `hweolrllod` interleaves `hello` and `world` | §1.1 | holds |
| `mov rdx, 6` for six bytes | §1.2 | holds (`hello\n`) |
| subtract 32 to uppercase | §1.7 | holds ('a' 97 − 32 = 'A' 65) |
| walkthrough counts | Walkthrough 1.1 | steps 8/9/10/80 and crossings 1/2/2/7 hold; the resume frame skips pc 9 (C.21) |
| "fifteen years before the systems in §1.4" | Further reading | not checkable: §1.4 gives no dates |

---

## 3. Progression (Preface → Chapter 1; there is no earlier chapter)

**What Chapter 1 assumes that the preface did not establish.** The chapter takes several things as known, none stated in the brief's reader profile or the preface:
- registers and reading x86-64 assembly (`mov`, `lea`, `[msg]`);
- file descriptors;
- a call stack ("unwinds every guest function on the stack");
- threads (§1.4);
- LLVM and "a typed virtual instruction set" (§1.4);
- "ring 0" (§1.4 table);
- what an engine's compiler does to guest code (§1.4, "inserts checks");
- Rust and "the JavaScript API for WebAssembly" (§1.8 Exercise).

The preface's promise that "every term is defined before it is used" makes these gaps more visible, not less.

**What Chapter 1 re-explains or contradicts from the preface.**
- *Entry point.* P.5 fixes it as `_start`, which the kernel calls. §1.7 uses it for imports, which the program calls (C.18).
- *Size of OS-0.* P.2 says each example OS "is a few hundred lines of JavaScript". The lead says OS-0 is "about forty lines". The listing shows 15.
- *One idea per system.* P.2 says "each adds one idea to the ones before it" and gives *Fuel* to OS-3 (Chapter 6), yet OS-0 already has fuel (C.20).
- *Verifier vs. validation.* P.1 and P.2 talk about a *verifier* that "proves it safe" (OS-6, Chapter 12). Chapter 1 builds *validation* and a *validator*. I could not tell whether OS-0 already does what OS-6 does. One sentence in §1.5 saying what validation does *not* prove, which Chapter 12's verifier will, would separate them.
- *Memory page.* P.5 defines the memory page (65,536 bytes) and §1.3 repeats it. That repetition is harmless.

**Difficulty jump from the preface to Chapter 1.** The preface is gentle. §1.2 then packs about ten hardware terms and an assembly listing into one section and ends with a virtualization theorem (C.2). §1.3 then introduces eight WebAssembly terms, the stack machine, nine instructions, the text format and the binary format, followed by a full hex dump (Figure 1.2). Within the chapter the steepest steps are Figure 1.2, numeric branch depths (C.12) and the any-type stack after `br` (C.14).

**Ideas that belong elsewhere.**
- *Later, or in Further reading:*
  - the Popek–Goldberg theorem (only its takeaway sentence is used here);
  - the Secure Virtual Architecture paragraph;
  - the four-row "where the kernel is" table (k23, Nebulet, Wasmachine, Lind-Wasm, kSFS, WasmLinux, ring 0), better suited to Part III or the §1.8 outlook;
  - Wasmtime's deadline/epoch detail, better suited to Chapter 6.
- *Earlier, in §1.3:* `if`/`else`, region results and numeric branch depths, because §1.5–§1.7 use them.
- *Missing from §1.7:* the sources of `upper` and `oob`, which §1.7 counts and steps through.

---

## 4. Term inventory

"never" means not defined anywhere in the preface or Chapter 1.

| term / notation | first used | defined |
|---|---|---|
| operating system | Preface, opening | §1.1 |
| kernel | P.1 ("a verifier inside the kernel") | §1.1 |
| process | P.1 ("in one process") | §1.1 |
| verifier | P.1 | never (OS-6, Ch. 12) |
| scheduling policies / scheduler | P.1 / §1.1 table | glossed in the §1.1 table only |
| packet filters | P.1 | never |
| runtime | P.1 | never |
| processor privilege levels | P.1 | §1.2 (as "privilege mode") |
| WebAssembly (Wasm) | Preface, opening | §1.3 |
| interpreter | P.1 | never (the teaching machine is called an engine, §1.3) |
| assembler / assemble | P.3 | never (implied by §1.3) |
| intermediate form | P.1 | never |
| transformation (of a program) | P.1 | by example, P.1 |
| example operating system | P.2 | P.2 |
| system call | P.2 table | §1.2 |
| continuations | P.2 | never (Ch. 5) |
| yield | P.2 | never |
| microkernel | P.2 | glossed in the table cell; Ch. 8 |
| drivers | P.2, Fig 1.1 | never |
| typed messages | P.2 | never |
| unforgeable handles, attenuated, revoked | P.2 | never (Ch. 10) |
| Part I / II / III | P.1 / P.6 / §1.4 | never listed |
| bench, sketch, timeline | P.3 | P.3 |
| Try it / Exercise / Careful | P.3 | P.3 |
| walkthrough | P.4 | P.4 |
| check script | P.4 | P.4 (glossed) |
| `0x…`, "a byte is two hex digits" | P.5 | P.5 |
| little-endian | P.5 | P.5 (unused in Ch. 1) |
| memory page | P.5 | P.5, §1.3 |
| entry point | P.5 (`_start`) | P.5; used differently in §1.2 and §1.7 |
| `os.putc`, `os.getc` | P.5 | §1.7 |
| step | P.3 ("nine steps in") | §1.6 |
| crossing | P.5 | §1.6 |
| multiplex / abstract / protect | §1.1 | §1.1 |
| standard output | §1.1 | never (assumed) |
| device registers, disk blocks, signals | §1.1 | never |
| shell | §1.1 | never (assumed) |
| instruction | §1.2 | §1.2 |
| register | §1.2 | never |
| privilege mode, privileged instruction, user mode, kernel mode | §1.2 | §1.2 |
| interrupt | §1.2 ("defined below") | §1.2 |
| trap | §1.2 | §1.2; redefined for Wasm in §1.4 |
| fault | §1.2 | §1.2 |
| x86-64, `mov`, `syscall`, `rax`/`rdi`/`rsi`/`rdx` | §1.2 | comments only |
| `lea`, `[msg]` | §1.2 | never |
| file descriptor | §1.2 | never (only "1, standard output") |
| timer, preemption | §1.2 | §1.2 |
| address space, MMU | §1.2 | §1.2 |
| physical memory | §1.2 | never |
| page tables | Fig 1.1 | never |
| sensitive instruction | §1.2 | §1.2 |
| emulate / trap-and-emulate | §1.2 / Further reading | never |
| virtual machine (system, process) | §1.3 | §1.3 |
| instruction set, native code | §1.3 | never |
| binary format, text format | §1.3 | §1.3 (glossed) |
| module | §1.3 | §1.3; other senses in §1.3 (import module name) and §1.9 (JS file) |
| instance / instantiate | §1.3 | §1.3 |
| global variables | §1.3 | never (not used again) |
| engine; V8, Wasmtime, Node.js | §1.3 | §1.3 |
| teaching machine | §1.3 | §1.3 |
| host, guest | §1.3 (lead uses "host" first) | §1.3 |
| linear memory | §1.3 | §1.3 |
| load / store | §1.2 / §1.3 | load by example (§1.2); store never |
| import, export | §1.3 | §1.3 |
| stack machine, operand stack | §1.3 | §1.3 |
| `i32` | §1.3 listing | implicit only ("32-bit integers") |
| local variable, `local.get`, `local.set`, `local.tee` | §1.3 | §1.3 |
| `i32.const`, `i32.add`, `i32.eqz`, `i32.load8_u`, `call` | §1.3 | §1.3 |
| unsigned | §1.3 | never (assumed) |
| structured control flow, `block`, `loop`, `end`, `br` | §1.3 | §1.3 |
| `br_if` | §1.3 | partly; its condition never stated |
| label, `$name` | P.5 | never as a concept (the Fig 1.4 "labels" row) |
| section | §1.3 | §1.3 |
| magic | Fig 1.2 | never |
| signature, `(i32) → ()` | Fig 1.2 caption | by example |
| opcode, function index | Fig 1.2 caption | never |
| `unreachable` (instruction) | §1.4 Careful | never |
| unwind, call stack ("the stack") | §1.4 Careful | never |
| exception | §1.4 | assumed (JS) |
| fuel | §1.4 | glossed in §1.4; explained in §1.7 |
| deadline / epoch interruption | §1.4 / Further reading | never |
| thread | §1.4 | never |
| capabilities | §1.4 | never (Ch. 10) |
| LLVM, typed virtual instruction set, memory safety | §1.4 | never |
| bare hardware, ring 0 | §1.4 table | never |
| validation | Fig 1.3 ("validates") | §1.5 |
| validator | §1.5 | implied |
| type stack | §1.5 | §1.5 |
| unreachable code; "stack that can supply any type" | Fig 1.4 caption | one clause |
| pc | Fig 1.4 | never |
| `if`, `else`, region result, `(result i32)` | §1.5 table | never |
| branch depth, `br 2` | §1.5 | partly (§1.5, after the table) |
| `i32.load` | §1.5 table | never (by analogy) |
| `WebAssembly.validate` | §1.5 | §1.5 (glossed) |
| `$n$`, `12n + 8`, `n + 1` | §1.6 | §1.6 |
| monitor | lead | §1.7 |
| resident monitor, batch computer, CP/M, microcomputer | §1.7 | glossed |
| console | P.5 | §1.7 |
| link / link error | §1.7 code comment | glossed in the comment |
| `decode`, `Machine` | §1.7 | §1.9 (one line each) |
| `makeConsole` | §1.7 | never |
| statuses `done`, `trapped`, `out of fuel`, `rejected`, `link error` | §1.7 | §1.7 |
| WALI | §1.8 | glossed |
| JavaScript API for WebAssembly | §1.8 Exercise | never |
| wabt, "reference assembler" | §1.9 | never |
| `Uint8Array`, `?` (optional field), `→` | §1.9 | assumed (JS/TS) |

---

## 5. What worked (keep it)

- **§1.1's opening example.** `hello` and `world` interleaved as `hweolrllod` turns the three jobs into one concrete problem before naming them.
- **The system-call listing in §1.2.** Its line-by-line comments are clear, and so is the sentence "It must not trust that the address in `rsi` points into the program's own memory".
- **Figure 1.1 redrawn as Figure 1.3, plus the §1.4 correspondence table.** This is the chapter's central idea, and it lands. "The dotted arrow is the one that is missing: nothing interrupts a guest" is memorable.
- **"The authority of a WebAssembly program is exactly the list of functions it was given."** The `os.open` link-error example and "a request it does not provide cannot be expressed" are the clearest statements of protection in the chapter.
- **The hello listing and its reading paragraph.** Why both locals start at 0 and why the terminating zero exists ("because the rest of memory is") are exactly the details a newcomer needs.
- **Figure 1.2 is accurate to the byte.** Every section range and the `call` encoding checked out.
- **The type stack ("the types the operand stack will hold at that point on every execution").** It is well defined, and the top row of Figure 1.4 makes it visible.
- **The six-row validator table.** It gives real error messages, and the browser's `WebAssembly.validate` agrees with them.
- **The three "a module that validates can still …" bullets.** Precise, and they guard against over-reading validation.
- **The cost model.** The derivation can be checked once the hidden `end` is known. Figure 1.5's dots sit on the line, the crossing ticks are 12 steps apart, and the stepper frames at steps 9, 40 and 80 match the counts exactly.
- **OS-0 as 15 readable lines with three named phases.** Each way of failing has a status, and the four-row results table is a good summary.
- **The §1.8 table "OS-0 cannot … / why not / where it is built".** It is the best roadmap in the chapter.
- **The preface.** The chapter-shape list in P.4, the three callout kinds and the conventions table are useful. The P.3 Try it matches its frame exactly.

---

## 6. Top issues ranked by harm to a newcomer

1. **C.13**: the validator's labels column shows one label where the text says two, and it drops the function label entirely. The tool that is meant to teach "enclosing labels" teaches the wrong count.
2. **C.10**: the function's own `end` is hidden from the listing but counted in "17 instructions", in "both `end`s" (which is wrong) and in `12n + 8`. The book's cost formula cannot be rederived from the listing it describes.
3. **C.11 + C.23**: `if`/`else`/results are never introduced, yet they are used in the error table, the step definition and a Try it on a program (`upper`) whose source is never printed and whose frames are missing.
4. **C.12**: numeric branch depths (`br 2`, `br 1`) appear with no rule linking them to label names.
5. **C.26**: Key points pairs the WebAssembly replacements differently from the §1.4 table, so the summary bullet teaches the wrong mapping.
6. **C.6**: Figure 1.3 puts the engine under the host, omits the host's call of `_start`, and returns control to an instance that never called.
7. **C.7**: §1.2 and the Careful callout disagree about where a program resumes after a trap.
8. **C.2**: the Popek–Goldberg paragraph is unmotivated, and as defined, "sensitive" and "privileged" look identical.
9. **C.18**: "entry point" has three meanings, and "only then gets control back" contradicts the crossings.
10. **C.1**: registers are undefined, yet both the syscall listing and the definition of a stack machine rely on them.
11. **C.9 / C.14**: the one-pass claim is asserted without a counterexample, and the any-type stack is the only hint for an exercise that has easier answers.
12. **C.21**: the walkthrough's resume frame skips pc 9, the exact point it exists to show.
13. **P.1**: the preface promises definitions before use and breaks that promise on its first page, including on the one phrase that describes compiler-toolkit.
