# Processes and isolation without an MMU

On a conventional machine the memory management unit keeps each process inside its own address space, and the kernel never has to read a program's code to protect the others from it. A WebAssembly host has no MMU to program (§1.4), yet a browser runs code from thousands of sites side by side, and a server runtime runs programs from many owners inside one operating-system process. This chapter takes the process apart into the two things it bundles, an isolation domain and a thread of control, and shows how the first is built in software: by rewriting or checking code so that every memory access stays inside the program's own memory. It builds that check as a compiler pass, measures what it costs in steps, shows how engines avoid the cost with guard pages and when they cannot, and names the one thing a software check does not stop. It ends with a process layer, `lib/proc4.js`, that spawns processes, ends them and waits for them, and measures what a process costs in steps and bytes and how many fit.

## 4.1 A process is two things

Chapter 1 defined a process as a running program together with everything the operating system keeps for it. That definition bundles two things that are worth separating, because real systems combine them in different numbers.

An **isolation domain** is a set of state that some code can reach, together with a guarantee that the code can reach nothing else except by asking the kernel. On Unix the domain of a process is its address space and its file descriptors (Chapter 3). For a WebAssembly instance it is the instance's linear memory, its globals and the imports it was given, because no instruction names anything else (§1.4).

A **thread of control** is one sequence of instruction executions: at each moment a position in the code, the chain of calls that led there, and the values those calls are working on. It is the execution itself. On the teaching machine its state at any moment is visible as data. `m.frames` is the chain of calls, each with its function, the index `pc` of its next instruction and its locals, and `m.stack` is the operand stack. Kept so that the execution can be stopped and continued, that state is a thread (Chapter 5), and Chapter 5 builds a kernel on it.

A classical Unix process is exactly one domain with one thread of control. The two come apart as soon as you look at a WebAssembly host. One module can be instantiated twice, and the two instances share code and nothing else. Here is `sort`, a program of this chapter that reads the console into memory, sorts the bytes and writes them back, run twice on the teaching machine. As in Part I, `wat` assembles WAT, WebAssembly's text format, and `decode` reads the binary:

```js
const io = (s) => { const c = makeConsole(s); return { os: { getc: () => c.getc(), putc: (x) => c.putc(x) } }; };
const mod = decode(wat(P4.sort));                  // decoded and validated once
const a = new Machine(mod, io('sandbox'));         // two instances: two memories, two threads of control
const b = new Machine(mod, io('process'));
a.call('_start').run(); b.call('_start').run();
a.memory.subarray(0, 7)                            // the bytes of "abdnosx"
b.memory.subarray(0, 7)                            // the bytes of "ceoprss"
```

The decoded module, which holds the code, is one object. Each `Machine` has its own `memory`, its own globals and its own frames, so `a` is one domain with one thread of control, and so is `b`. On the browser's engine the split is sharper still. A `WebAssembly.Instance` is a domain and nothing more: it has no thread of control of its own, and its code runs on the thread of control of the JavaScript that called one of its exports, for as long as that call lasts. The teaching machine bundles the two in one object only because it keeps the frames itself.

| system | its isolation domain | threads of control in one domain | what enforces the domain |
|---|---|---|---|
| Unix process | an address space and its file descriptors | one; more with threads (Chapter 5) | the MMU and the kernel |
| WebAssembly instance | its linear memory, globals and imports | none of its own: it runs on its caller's | validation and a check of every access |
| teaching machine (`Machine`) | as an instance | one: its `frames` and `stack` | the machine's own checks |
| Worker (§4.8) | its own JavaScript heap and the instances it creates | one, its own | the engine and the browser |
| a process of `lib/proc4.js` (§4.7) | one instance, or one region of a shared memory (§4.6) | one | the engine, or a compiler pass (§4.4) |

The rest of the chapter is about the third column. The classical answer, hardware, is in chapters 4 to 6 of [OSTEP](lab:demo?id=ostep). The WebAssembly answer is software, and it is older than WebAssembly.

## 4.2 Isolation in software

Why enforce isolation in software when the processor offers address spaces? Because crossing between address spaces is expensive. Wahbe, Lucco, Anderson and Graham wanted an application to load untrusted modules into itself and call them often. On their DEC workstations, passing a request to another address space through a Unix pipe and getting the answer back took about 205 µs; a call between two domains inside one address space, protected by their technique, took about 1.1 µs ([Wahbe et al., 1993](lab:demo?id=wahbe93)). A boundary that costs almost two hundred times less can be crossed that much more often.

**Software fault isolation** (SFI) confines untrusted code to a region of an address space that it shares with trusted code, by rewriting the untrusted code, or checking code a compiler has rewritten, so that every instruction able to reach outside the region is preceded by instructions that keep its address inside. Wahbe and colleagues gave two ways to do it, both for a region that is an aligned block whose size is a power of two, so that all its addresses share their high bits. *Segment matching* inserts about four instructions before each unsafe store or jump: it extracts the high bits of the target address, compares them with the region's, and traps if they differ, so it reports the exact faulting instruction. *Sandboxing* inserts two: it clears the high bits of the address and sets them to the region's, so that any address, however wrong, becomes an address inside the region. It detects nothing; it only contains.

Take the region from 0x2000_0000 to 0x2FFF_FFFF, $2^{28}$ bytes, in which every address starts with the hex digit 2. A wild store to 0x3ABC_1234 traps under segment matching, because 3 is not 2; under sandboxing the 3 is replaced by a 2, and the store writes 0x2ABC_1234, inside the region. Both leave loads alone by default, so a module can read but not write outside its region: the goal was to keep the host from being corrupted, not to keep its data secret (§4.5). The paper measures about 4% overhead for sandboxing on its benchmarks.

A **sandbox** is the region a piece of untrusted code is confined to, together with whatever confines it: inserted instructions, a validator that checks them, or both. Wahbe calls the masking technique sandboxing; this book calls it masking, and keeps *sandbox* for the confined region, whether checks or masks confine it.

The idea came back fifteen years later for code delivered over the web. Native Client ran x86 machine code from web pages inside the browser ([Yee et al., 2009](lab:demo?id=nacl09)). Its inner sandbox used the x86 segment registers, which give a base and a limit that the processor applies to memory accesses, to confine every load and store to one range of addresses, so data accesses needed no inserted instructions at all. Control flow is harder, because x86 instructions are 1 to 15 bytes long: a jump into the middle of one decodes a different sequence of instructions, which the validator never checked. Native Client therefore required code to be laid out in 32-byte bundles that no instruction may cross, and every indirect jump (one whose target is computed at run time, like a call through a function pointer) to be preceded by an `and` that rounds its target down to a bundle boundary. A validator of fewer than 600 C statements checked all of this before the code ran, and forbade the instructions that could escape, such as `syscall`. The overhead on SPEC2000, a standard suite of CPU benchmarks, was under 5% on average. The trusted part was the validator, not the compiler that produced the code.

WebAssembly takes the last step: the confinement is part of the instruction set. There is no instruction that names memory outside the instance's linear memory, an access past its end traps instead of reaching anything, and there are no jumps to addresses at all, only structured branches and indirect calls through a table. A table, which lies outside the book's subset, is a list of functions; `call_indirect` calls entry $i$ after the engine has checked that $i$ is in range and that the function's type is the one the call expects. Every conforming engine is therefore a software fault isolation system. RLBox shows what that is worth in practice: it moves libraries of the Firefox renderer, such as image and font decoders, into sandboxes, compiles them to WebAssembly for the purpose, and uses C++ types to mark every value that comes back out of a sandbox, so that the browser's code cannot use it before checking it; Firefox ships the font shaper libGraphite this way ([Narayan et al., 2020](lab:demo?id=rlbox20)). The types matter as much as the sandbox, for the reason Chapter 3 gave: a pointer or a length that crosses the boundary must be checked by the side that receives it.

| | Wahbe et al. (1993) | Native Client (2009) | WebAssembly |
|---|---|---|---|
| the untrusted code | object code of a module | x86 machine code | a module in a virtual instruction set |
| stores | masked or checked by inserted instructions | confined by segment registers | checked; out of bounds traps |
| loads | not confined (optionally masked) | confined by segment registers | checked; out of bounds traps |
| jumps | masked or checked | masked to 32-byte bundles | none to addresses; indirect calls checked against a table |
| what is trusted | the tool that rewrote the code | a validator | validation (§1.5) and the engine |
| a wild address | lands in the module's own region (masking) | faults | traps |

> **Careful.** Masking and checking give different programs. A masked store to a wild address succeeds, somewhere in the module's own memory, and the bug that computed the address goes unnoticed. A checked store traps. WebAssembly specifies the trap, so an engine may not implement its bounds by masking alone. §4.4 builds both and runs them on the same programs.

## 4.3 Checking every access: compare or fault

The specification says an access out of bounds traps. It does not say how an engine notices. There are two ways, and production engines use both.

A **bounds check** is an explicit comparison, before an access, of the access's last byte address with the size of the memory, followed by a branch to a trap if the address is past the end. Compiled to machine code it is a compare and a conditional branch, plus a register or a memory slot that holds the current size.

The other way needs two facts about the MMU of §1.2 that Part I did not use. First, the kernel attaches memory to an address space a page at a time (a hardware page, much smaller than WebAssembly's), and gives each page its own permissions: readable, writable, or neither. So an address can exist with nothing behind it. A 64-bit x86 process running Linux has $2^{47}$ bytes, 128 TiB, of addresses, far more than any machine has memory. The system call `mmap` can *reserve* a range of them with no permission at all (`PROT_NONE`), and `mprotect` later changes a range's permissions; real memory is supplied only for pages that are made accessible and then used. Second, an access to a page whose permissions forbid it makes the processor fault, and Linux passes the fault to the process as a *signal*: it calls a function the process registered in advance for that kind of event, here `SIGSEGV`, the signal for a bad memory access. Chapter 7 treats the tables that hold these permissions, page tables (§7.5), in full.

A **guard page** is a page of address space that is reserved but not accessible, placed after a region so that an access running past the region's end lands on it. The processor faults, Linux delivers `SIGSEGV`, and the engine's handler turns the signal into a WebAssembly trap. With enough guard pages, no access needs a check at all.

How many guard pages are enough? The effective address of a WebAssembly access is an unsigned 32-bit address from the operand stack plus a 32-bit unsigned offset written in the instruction (`offset=` in WAT, which Part I's programs leave at 0), and both are below $2^{32}$, so their sum is below $2^{33}$ bytes, which is 8 GiB. An engine that reserves 8 GiB of address space for each memory, and makes only the memory's current size accessible, can let every access go unchecked: whatever the program computes, the access starts somewhere in the reservation, either in the memory or on a guard page. Strictly, that covers its first byte. A four-byte load that starts at the very top ends two bytes past 8 GiB, so those bytes must be kept inaccessible too; V8, measured below, reserves about 10 GiB per memory.

<!-- fig:04-processes/guard -->
```svg
<svg viewBox="0 0 680 258" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="40" y="20" class="lbl mut">one linear memory: 8 GiB of address space reserved (PROT_NONE)</text><rect x="40" y="56" width="60" height="34" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="100" y="56" width="540" height="34" class="f-paper" stroke="currentColor" stroke-width="0.8" stroke-dasharray="4 3"/><text x="70" y="71" class="b" text-anchor="middle">1 page</text><text x="70" y="84" class="mut" text-anchor="middle">read-write</text><text x="235" y="77" class="mut" text-anchor="middle">no access: a load or store here faults</text><text x="505" y="77" class="mut" text-anchor="middle">and the signal handler makes it a trap</text><line x1="40" y1="50" x2="40" y2="96" class="ink" stroke-width="1"/><text x="40" y="46" class="mut">0</text><line x1="100" y1="50" x2="100" y2="96" class="ink" stroke-width="1"/><text x="100" y="46" class="mut" text-anchor="middle">64 KiB</text><line x1="370" y1="50" x2="370" y2="96" class="ink" stroke-width="1"/><text x="370" y="46" class="mut" text-anchor="middle">4 GiB</text><line x1="640" y1="50" x2="640" y2="96" class="ink" stroke-width="1"/><text x="640" y="46" class="mut" text-anchor="end">8 GiB</text><line x1="40" y1="116" x2="368" y2="116" class="ink" stroke-width="1"/><line x1="40" y1="112" x2="40" y2="120" class="ink" stroke-width="1"/><line x1="368" y1="112" x2="368" y2="120" class="ink" stroke-width="1"/><text x="205" y="132" text-anchor="middle">the address on the stack: an i32, read unsigned, below 2³²</text><line x1="372" y1="116" x2="638" y2="116" class="ink" stroke-width="1"/><line x1="372" y1="112" x2="372" y2="120" class="ink" stroke-width="1"/><line x1="638" y1="112" x2="638" y2="120" class="ink" stroke-width="1"/><text x="505" y="132" text-anchor="middle">plus the offset in the instruction: below 2³²</text><path d="M40,160 L637,160 L637,94" class="acc" stroke-width="1.6" fill="none" marker-end="url(#ara)"/><text x="40" y="176" class="acc">the largest effective address: (2³² − 1) + (2³² − 1) = 8,589,934,590, below 8 GiB = 8,589,934,592</text><text x="40" y="208" class="b">default build</text><text x="144" y="208">loads and stores compiled with no check; an access past the current size faults in the reservation</text><text x="40" y="226" class="b">--checked build</text><text x="144" y="226">mem.check before every access: a compare and a branch to a trap; what a 32-bit target must do</text><text x="40" y="244" class="b">memory.grow</text><text x="144" y="244">mprotect: more of the reservation becomes read-write; nothing moves</text></svg>
```

**Figure 4.1.** One linear memory under compiler-toolkit's x86-64 runtime. The runtime reserves 8 GiB of address space with no access permission and makes the memory's current size, here one page, readable and writable (grey). The largest address an access can compute, $(2^{32} - 1) + (2^{32} - 1)$, still falls inside the reservation (red arrow), so the default build compiles loads and stores with no check; the checked build instead puts `mem.check` before each one. Not to scale: the accessible page is one 131,072th of the reservation.

compiler-toolkit's native runtime does exactly this ([compiler-toolkit's apps/wasm README](lab:demo?id=ctkwasm)). In `packages/run/src/native/runtime.c` the reservation is a constant, `#define RESERVE (8ull << 30)`, that is $8 \times 2^{30}$ bytes; a memory is reserved with `mmap(0, RESERVE, PROT_NONE, …)`, its current size is made accessible with `mprotect`, growing it is another `mprotect`, and a `SIGSEGV` handler makes the trap. The `--checked` build instead runs a pass over Mid, `boundsChecks` in `packages/mid/src/legalize.ts`, that puts `mem.check` before every load and store. The RV32 backend always checks: a 32-bit processor has only 4 GiB of addresses in all.

Guard pages are not free, and the price is address space: a process's $2^{47}$ bytes of addresses are room for 16,384 reservations of 8 GiB and nothing else. In the original measurement, this chapter's check script created instances of the hello module, each with one page of memory, in node 22 (V8 12.4) on x86-64 Linux, until the engine refused. It refused after 13,053 instances, having used 114 MB of real memory: the addresses ran out, about 10 GiB per memory, not the memory. With V8's guard regions switched off (`node --disable-wasm-trap-handler`, which makes V8 insert explicit checks), the same script created 30,000 instances without failing. The check now reports the guarded count up to that same workload. Your engine and available address space can change the result. Guard pages trade address space for speed, and a system that wants hundreds of thousands of small processes has to buy them back with checks or put several processes in one memory (§4.6).

How much of WebAssembly's cost do checks account for? Jangda and colleagues ran the SPEC CPU benchmarks compiled to WebAssembly in Firefox and Chrome and found them slower than native code by 45% and 55% on average, with peaks of 2.08 and 2.5 times ([Jangda et al., 2019](lab:demo?id=jangda19)). They trace it to extra loads, stores and branches: registers the engines keep for themselves, a check of the stack at every function entry, a check before every indirect call. Memory bounds checks are not on the list, because on a 64-bit host the engine has a guard region for every memory.

Chapter 1 said that on a WebAssembly host the MMU's job is done by bounds checks. That is true of its protection job, whichever of the two ways implements the checks. The MMU also translates addresses, and a linear memory cannot do what translation does on a real machine, such as sharing a page between two processes or filling a page only when it is first touched. That is Chapter 7's subject (§7.6).

## 4.4 The bounds check as a compiler pass

What does an explicit check cost? Measuring it needs code with the checks in it, and that is a compiler pass (Chapter 2): a function from a program to a program. `lib/sfi.js` is one. It works on the book's WAT, in the flat form of one instruction per line, and for every load and store it emits instructions that make the program check its own address before the access. The engine's check stays underneath; after the pass, the program would be safe on an engine that checked nothing.

For each access the pass needs the number $E$, the offset written in the instruction plus the width of the access in bytes. An access is in bounds exactly when its address $a$ satisfies $a \le \text{size} - E$, compared as unsigned numbers. The pass keeps that limit, one global per distinct $E$, so that a passing check costs one comparison. The code it emits uses instructions Part I did not: `local.tee` sets a local and leaves the value on the stack, `global.get` pushes the value of a global, and `i32.gt_u` compares two values as unsigned numbers. Globals themselves are new to the subset: a module declares one with `(global $name (mut i32) (i32.const v))`, where `mut` makes it writable by `global.set`. In the JavaScript, `op`, `memarg` and `close` are the parts of the original line: the instruction, its `offset=` and `align=` fields, and any closing parentheses.

```js
// lib/sfi.js, condensed: what the pass emits for one access in mode 'check'
if (store) add('local.set $sfi_v');                // a store's value waits in a local
add('local.tee $sfi_a');                           // keep the address
add(`global.get $sfi_lim${E}`);                    // the last address this access may use
['i32.gt_u', 'if', '  unreachable', 'end', 'local.get $sfi_a'].forEach(add);   // past it: trap
if (store) add('local.get $sfi_v');
out.push(pad + op + memarg + close);               // the access itself, unchanged
```

The pass also adds the locals `$sfi_a` and `$sfi_v` to every function that needs them, declares the limit globals with their initial values (65,535 for a one-byte access in a one-page memory), and after every `memory.grow` recomputes them from the new size. Figure 4.2 shows its input and its output for the loop of hello.

<!-- fig:04-processes/pass -->
```svg
<svg viewBox="0 0 680 389.6" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="24" y="18" class="lbl mut">input: hello's _start, 17 lines</text><text x="24" y="46" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10"> 0</text><text x="46" y="46" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">block $done</text><text x="24" y="59.4" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10"> 1</text><text x="46" y="59.4" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">loop $next</text><text x="24" y="72.8" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10"> 2</text><text x="46" y="72.8" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">local.get $p</text><text x="24" y="86.2" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10"> 3</text><text x="46" y="86.2" class="b" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">i32.load8_u</text><text x="24" y="99.6" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10"> 4</text><text x="46" y="99.6" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">local.tee $c</text><text x="24" y="113" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10"> 5</text><text x="46" y="113" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">i32.eqz</text><text x="24" y="126.4" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10"> 6</text><text x="46" y="126.4" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">br_if $done</text><text x="24" y="139.8" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10"> 7</text><text x="46" y="139.8" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">local.get $c</text><text x="24" y="153.2" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10"> 8</text><text x="46" y="153.2" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">call $putc</text><text x="24" y="166.6" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10"> 9</text><text x="46" y="166.6" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">local.get $p</text><text x="24" y="180" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">10</text><text x="46" y="180" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">i32.const 1</text><text x="24" y="193.4" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">11</text><text x="46" y="193.4" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">i32.add</text><text x="24" y="206.8" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">12</text><text x="46" y="206.8" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">local.set $p</text><text x="24" y="220.2" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">13</text><text x="46" y="220.2" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">br $next</text><text x="24" y="233.6" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">14</text><text x="46" y="233.6" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">end</text><text x="24" y="247" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">15</text><text x="46" y="247" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">end</text><text x="24" y="260.4" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">16</text><text x="46" y="260.4" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">end (function)</text><text x="370" y="18" class="lbl mut">output of sfi(hello, { mode: 'check' }), 24 lines</text><text x="370" y="46" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10"> 0</text><text x="392" y="46" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">block $done</text><text x="370" y="59.4" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10"> 1</text><text x="392" y="59.4" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">loop $next</text><text x="370" y="72.8" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10"> 2</text><text x="392" y="72.8" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">local.get $p</text><rect x="368" y="76.2" width="268" height="13.4" class="f-sel" stroke="none"/><text x="370" y="86.2" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10"> 3</text><text x="392" y="86.2" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">local.tee $sfi_a</text><rect x="368" y="89.6" width="268" height="13.4" class="f-sel" stroke="none"/><text x="370" y="99.6" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10"> 4</text><text x="392" y="99.6" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">global.get $sfi_lim1</text><rect x="368" y="103" width="268" height="13.4" class="f-sel" stroke="none"/><text x="370" y="113" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10"> 5</text><text x="392" y="113" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">i32.gt_u</text><rect x="368" y="116.4" width="268" height="13.4" class="f-sel" stroke="none"/><text x="370" y="126.4" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10"> 6</text><text x="392" y="126.4" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">if</text><rect x="368" y="129.8" width="268" height="13.4" class="f-sel" stroke="none"/><text x="370" y="139.8" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10"> 7</text><text x="392" y="139.8" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">unreachable</text><rect x="368" y="143.2" width="268" height="13.4" class="f-sel" stroke="none"/><text x="370" y="153.2" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10"> 8</text><text x="392" y="153.2" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">end</text><rect x="368" y="156.6" width="268" height="13.4" class="f-sel" stroke="none"/><text x="370" y="166.6" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10"> 9</text><text x="392" y="166.6" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">local.get $sfi_a</text><text x="370" y="180" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">10</text><text x="392" y="180" class="b" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">i32.load8_u</text><text x="370" y="193.4" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">11</text><text x="392" y="193.4" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">local.tee $c</text><text x="370" y="206.8" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">12</text><text x="392" y="206.8" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">i32.eqz</text><text x="370" y="220.2" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">13</text><text x="392" y="220.2" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">br_if $done</text><text x="370" y="233.6" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">14</text><text x="392" y="233.6" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">local.get $c</text><text x="370" y="247" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">15</text><text x="392" y="247" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">call $putc</text><text x="370" y="260.4" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">16</text><text x="392" y="260.4" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">local.get $p</text><text x="370" y="273.8" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">17</text><text x="392" y="273.8" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">i32.const 1</text><text x="370" y="287.2" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">18</text><text x="392" y="287.2" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">i32.add</text><text x="370" y="300.6" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">19</text><text x="392" y="300.6" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">local.set $p</text><text x="370" y="314" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">20</text><text x="392" y="314" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">br $next</text><text x="370" y="327.4" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">21</text><text x="392" y="327.4" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">end</text><text x="370" y="340.8" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">22</text><text x="392" y="340.8" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">end</text><text x="370" y="354.2" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">23</text><text x="392" y="354.2" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">end (function)</text><line x1="150" y1="82.2" x2="362" y2="176" class="mut" stroke-width="1" marker-end="url(#ar)"/><text x="24" y="285.8">per byte: 12 instructions; 12n + 8 steps</text><text x="24" y="315.8" class="mut">the pass also declares</text><text x="24" y="331.8" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">(local $sfi_a i32)</text><text x="24" y="345.8" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">(global $sfi_lim1 (mut i32) (i32.const 65535))</text><text x="374" y="379.6" class="acc">per byte: 17 instructions; 17n + 13 steps</text></svg>
```

**Figure 4.2.** The bounds-check pass on hello's `_start`, input on the left, output on the right, both as `lib/sfi.js` reads and writes them. The seven red lines are inserted before the one load, `i32.load8_u`; everything else is copied, and the pass declares the local `$sfi_a` and the global `$sfi_lim1`, which starts at 65,535. Each trip around the loop now executes 17 instructions instead of 12, because a check that passes skips the `unreachable` and its `end`.

A passing check on a load executes five instructions: `local.tee`, `global.get`, `i32.gt_u`, `if`, `local.get`. The `unreachable` and the `end` are not among them: on the teaching machine an `if` whose condition is false and that has no `else` jumps past its `end`, so the `end` is not a step. A store executes seven, the two extra ones moving its value out of the way and back. The mask mode of the pass implements Wahbe's sandboxing instead: `i32.const 65535` and `i32.and` before a load, so that the address keeps only its low 16 bits, two steps; four for a store. Here are Part I's programs and `sort`, run on the teaching machine before and after the pass:

| program | input | loads | stores | steps unchecked | checked | masked | checked, extra |
|---|---|---:|---:|---:|---:|---:|---:|
| hello | none | 7 | 0 | 80 | 115 | 94 | 44% |
| upper | `Hi, os-0!` | 0 | 0 | 149 | 149 | 149 | 0% |
| total(16, 3) | none | 3 | 0 | 58 | 73 | 64 | 26% |
| sort | `sandbox` | 34 | 21 | 534 | 851 | 686 | 59% |
| oob | none | 1, traps | 0 | 4, trapped | 8, trapped | 8, done | |

Every row that ends normally obeys the same relation, checked $=$ unchecked $+ 5\,\text{loads} + 7\,\text{stores}$, and masked $=$ unchecked $+ 2\,\text{loads} + 4\,\text{stores}$, where the loads and stores are the accesses executed, not the ones written. `upper` touches no memory and pays nothing. `sort` is all memory traffic, and pays most. For hello with an $n$-byte string the loop makes $n + 1$ loads, so its 12 instructions per byte become 17:

$$ \text{steps}_{\text{checked}} = 17n + 13, \qquad \text{steps}_{\text{masked}} = 14n + 10 . $$

<!-- fig:04-processes/cost -->
```svg
<svg viewBox="0 0 680 228" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="50" y="16" class="lbl mut">hello: steps against string length n</text><line x1="46" y1="180" x2="350" y2="180" class="hair" stroke-width="1"/><text x="42" y="184" class="mut" text-anchor="end">0</text><line x1="46" y1="130" x2="350" y2="130" class="hair" stroke-width="1"/><text x="42" y="134" class="mut" text-anchor="end">80</text><line x1="46" y1="80" x2="350" y2="80" class="hair" stroke-width="1"/><text x="42" y="84" class="mut" text-anchor="end">160</text><line x1="46" y1="30" x2="350" y2="30" class="hair" stroke-width="1"/><text x="42" y="34" class="mut" text-anchor="end">240</text><line x1="50" y1="175" x2="350" y2="85" class="ink" stroke-width="1"/><circle cx="50" cy="175" r="2.4" class="f-ink"/><circle cx="75" cy="167.5" r="2.4" class="f-ink"/><circle cx="100" cy="160" r="2.4" class="f-ink"/><circle cx="125" cy="152.5" r="2.4" class="f-ink"/><circle cx="150" cy="145" r="2.4" class="f-ink"/><circle cx="175" cy="137.5" r="2.4" class="f-ink"/><circle cx="200" cy="130" r="2.4" class="f-ink"/><circle cx="225" cy="122.5" r="2.4" class="f-ink"/><circle cx="250" cy="115" r="2.4" class="f-ink"/><circle cx="275" cy="107.5" r="2.4" class="f-ink"/><circle cx="300" cy="100" r="2.4" class="f-ink"/><circle cx="325" cy="92.5" r="2.4" class="f-ink"/><circle cx="350" cy="85" r="2.4" class="f-ink"/><line x1="50" y1="173.8" x2="350" y2="68.8" class="mut dash" stroke-width="1"/><circle cx="50" cy="173.8" r="2.4" class="f-mut"/><circle cx="75" cy="165" r="2.4" class="f-mut"/><circle cx="100" cy="156.3" r="2.4" class="f-mut"/><circle cx="125" cy="147.5" r="2.4" class="f-mut"/><circle cx="150" cy="138.8" r="2.4" class="f-mut"/><circle cx="175" cy="130" r="2.4" class="f-mut"/><circle cx="200" cy="121.3" r="2.4" class="f-mut"/><circle cx="225" cy="112.5" r="2.4" class="f-mut"/><circle cx="250" cy="103.8" r="2.4" class="f-mut"/><circle cx="275" cy="95" r="2.4" class="f-mut"/><circle cx="300" cy="86.3" r="2.4" class="f-mut"/><circle cx="325" cy="77.5" r="2.4" class="f-mut"/><circle cx="350" cy="68.8" r="2.4" class="f-mut"/><line x1="50" y1="171.9" x2="350" y2="44.4" class="acc" stroke-width="1"/><circle cx="50" cy="171.9" r="2.4" class="f-acc"/><circle cx="75" cy="161.3" r="2.4" class="f-acc"/><circle cx="100" cy="150.6" r="2.4" class="f-acc"/><circle cx="125" cy="140" r="2.4" class="f-acc"/><circle cx="150" cy="129.4" r="2.4" class="f-acc"/><circle cx="175" cy="118.8" r="2.4" class="f-acc"/><circle cx="200" cy="108.1" r="2.4" class="f-acc"/><circle cx="225" cy="97.5" r="2.4" class="f-acc"/><circle cx="250" cy="86.9" r="2.4" class="f-acc"/><circle cx="275" cy="76.3" r="2.4" class="f-acc"/><circle cx="300" cy="65.6" r="2.4" class="f-acc"/><circle cx="325" cy="55" r="2.4" class="f-acc"/><circle cx="350" cy="44.4" r="2.4" class="f-acc"/><text x="354" y="48.4" class="acc">17n + 13, checked</text><text x="354" y="78.8" class="mut">14n + 10, masked</text><text x="354" y="99">12n + 8, unchecked</text><text x="50" y="196" class="mut" text-anchor="middle">0</text><text x="200" y="196" class="mut" text-anchor="middle">6</text><text x="350" y="196" class="mut" text-anchor="middle">12</text><text x="350" y="210" class="mut" text-anchor="end">n, bytes before the 0</text><text x="460" y="16" class="lbl mut">extra steps over unchecked</text><line x1="490" y1="180" x2="654" y2="180" class="hair" stroke-width="1"/><text x="486" y="184" class="mut" text-anchor="end">0%</text><line x1="490" y1="130" x2="654" y2="130" class="hair" stroke-width="1"/><text x="486" y="134" class="mut" text-anchor="end">20%</text><line x1="490" y1="80" x2="654" y2="80" class="hair" stroke-width="1"/><text x="486" y="84" class="mut" text-anchor="end">40%</text><line x1="490" y1="30" x2="654" y2="30" class="hair" stroke-width="1"/><text x="486" y="34" class="mut" text-anchor="end">60%</text><rect x="500" y="136.3" width="14" height="43.8" class="f-mut" stroke="none"/><rect x="514" y="70.6" width="14" height="109.4" class="f-acc" stroke="none"/><text x="514" y="196" text-anchor="middle">hello</text><text x="514" y="66.6" class="acc" text-anchor="middle" font-size="10">44%</text><rect x="540" y="180" width="14" height="0" class="f-mut" stroke="none"/><rect x="554" y="180" width="14" height="0" class="f-acc" stroke="none"/><text x="554" y="196" text-anchor="middle">upper</text><text x="554" y="176" class="acc" text-anchor="middle" font-size="10">0%</text><rect x="580" y="154.1" width="14" height="25.9" class="f-mut" stroke="none"/><rect x="594" y="115.3" width="14" height="64.7" class="f-acc" stroke="none"/><text x="594" y="196" text-anchor="middle">total</text><text x="594" y="111.3" class="acc" text-anchor="middle" font-size="10">26%</text><rect x="620" y="108.8" width="14" height="71.2" class="f-mut" stroke="none"/><rect x="634" y="31.6" width="14" height="148.4" class="f-acc" stroke="none"/><text x="634" y="196" text-anchor="middle">sort</text><text x="634" y="27.6" class="acc" text-anchor="middle" font-size="10">59%</text><rect x="470" y="208" width="10" height="10" class="f-mut" stroke="none"/><text x="484" y="217" class="mut">masked</text><rect x="544" y="208" width="10" height="10" class="f-acc" stroke="none"/><text x="558" y="217" class="acc">checked</text></svg>
```

**Figure 4.3.** The cost of the pass. Left: steps of hello for strings of 0 to 12 bytes, measured on the teaching machine unchecked (black), masked (grey) and checked (red), with the lines $12n + 8$, $14n + 10$ and $17n + 13$; every dot lies on its line. Right: the extra steps of the masked (grey) and checked (red) builds as a share of the unchecked run, for the four programs of the table that end normally. The more of a program's work is memory traffic, the more it pays.

Look at the last row. `oob` writes `H` and loads from address 65,536. Unchecked, the engine's own check traps at step 4. Checked, the program's check traps first, at step 8, with `unreachable`: the access never executes. Masked, the address 65,536 becomes 0, the load reads the zero at address 0, and the program writes it and ends normally. Same program, three behaviours, and only the first two are WebAssembly. The relation does not apply to `oob`, because its one load never completes unchecked: the checked build's 8 steps run the check's four instructions and `unreachable` where the trapping load was, and the masked build's 8 run the mask, the load, the second `putc` and the final `end`.

The same pass exists one level down, on Mid. compiler-toolkit's own version is a few lines in `packages/mid/src/legalize.ts`:

```js
export const boundsChecks = tk.pass('bounds-checks')
  .run(fn => {
    if (fn.module) fn.module.meta.boundsChecked = true;
    for (const v of fn.values()) {
      const bytes = accessWidth(v);
      if (bytes === undefined) continue;
      fn.builder(v)['mem.check'](v.args[0], { offset: v.attrs.offset, bytes });
    }
  });
```

On Mid the address is already a named value, `v.args[0]`, so no scratch locals are needed. The book's bundle does not export this pass, so `lib/sfi.js` repeats it as `midBoundsChecks(tk)`. On hello, sort and oob it inserts 1, 7 and 1 checks, and the checked Mid agrees with the checked WAT on the toolkit's interpreter: the same output, and a trap for oob. The mark `boundsChecked` makes the interpreter strict: delete the `mem.check` from the checked oob, and instead of trapping it reports `out-of-bounds access at 65536 (1 bytes) that no mem.check covered`, an error in the pass. That is differential testing (Chapter 2) of the pass by its own interpreter.

> **Try it.** Open [the bounds-check pass](lab:sketch?id=04-processes/bounds&program=hello&mode=check&step=19). The listing is hello's `_start` after the pass, with the inserted lines in red, paused just before the check of the second byte. Step through one trip around the loop and count: 17 steps, 5 of them the check. Then set `mode` to `mask` and `program` to `oob`, and play to the end: the load reads address 0, and the run ends normally.

> **Exercise.** In `total`, the loop reads $n$ consecutive words starting at $p$, and $n$ is known before the loop starts. Rewrite the checked `total` so that one check before the loop, of $p + 4n$ against the memory's size, replaces the $n$ checks inside it. How many steps does it save for $n = 3$, and for large $n$? (Shape of the answer: the saving grows as $5n$ minus the cost of the one check. Be careful with $p + 4n$ wrapping around $2^{32}$. compiler-toolkit's `checks` optimization does this transformation, and calls it versioning a loop.)

## 4.5 What a bounds check does not stop

Two facts about processors are needed here, and Part I used neither. First, a processor keeps recently used memory in a *cache*, a small, fast memory divided into lines (64 bytes each on current x86 processors). A load from a line that is in the cache is many times faster than a load that must go to memory, so a program can tell which lines are cached by timing its own loads. Second, a bounds check is a branch, and a modern processor guesses which way a branch will go before it knows. It runs ahead along the guessed path, speculatively, and when the guess was wrong it throws the results away. What the instruction set says happened, the *architectural* result, is then as if the guess had never been made. The cache is not part of it: lines the wrong path loaded stay loaded.

Kocher and colleagues turned this into an attack ([Kocher et al., 2019](lab:demo?id=spectre19)). The attack is called Spectre, and its first variant attacks exactly the code a bounds check produces. In C it is `if (x < array1_size) y = array2[array1[x] * 4096];`. Multiplying by 4096 puts each possible value of the byte `array1[x]` on a line of its own in `array2`. The attacker runs the code many times with valid values of `x`, so that the processor learns to predict that the check passes and the body runs, then supplies an `x` far out of bounds. The processor predicts the check passes, loads the secret byte `array1[x]` from outside the array, and uses it to choose which line of `array2` to load, before the comparison finishes and the guess is undone. The architectural result is discarded, but one line of `array2` is now in the cache, and the attacker finds which by timing loads of every line. The byte's value is the line's number. They demonstrated the attack in JavaScript in Chrome, reading memory of the browser process the page ran in.

The checked load of Figure 4.2 has the same shape: compare, branch, load. A software bounds check confines what a program does architecturally, not what the processor does speculatively underneath, so it does not stop a program from reading, and leaking, memory outside its sandbox. The paper describes two defences browsers adopted. WebKit masks indexes instead of only checking them, which is the mask mode of §4.4: the address is computed with `and`, the processor has no branch to guess, and even a speculative access stays inside the mask. Chrome put each site into its own operating-system process, so that a page can reach by speculation only what its process holds. The second defence gives up on software isolation between sites and goes back to the MMU.

> **Careful.** "The engine checks every access" is a statement about architectural behaviour. Software isolation protects the integrity of the host and of other instances; it protects their secrets only together with a defence against speculation: masking, or a separate operating-system process.

## 4.6 Several processes in one memory

An instance per process is the simplest design, and server runtimes use it: Lunatic, a runtime in the style of Erlang, gives each of its processes its own stack, heap and system calls, sandboxed as WebAssembly instances are ([Lunatic](lab:demo?id=lunatic)). It costs at least one page of memory per process, 65,536 bytes, and on a 64-bit engine about 10 GiB of address space. Wahbe's design put all modules in one address space, each confined to its own segment, and it works inside one WebAssembly memory too: give each process a region of it, and rewrite each program so that its addresses are relative to its region and confined to it.

`lib/sfi.js` does this with the option `region: R`. The pass reads the region's base from a global, `$sfi_base`, which the kernel sets when it creates the process, adds it to every address, and confines the address first: in mode `check` by comparing it with $R - E$, in mode `mask` by an `and` with $R - 1$. Mode `base` adds the base and confines nothing; it is the unsafe baseline. The pass declares the module's memory empty and hands its data segments to the kernel to copy into the region. On the teaching machine each process keeps its own `Machine`, with its own globals and base, and every `Machine` uses the same memory. On the browser's engine the equivalent is one instance per process, all importing one shared memory, which is outside the book's subset. A masked access of four bytes at address $R - 1$ would spill three bytes past the region, so the kernel leaves a gap of 16 bytes after each region, the same role Wahbe's guard zones played.

The experiment is a program with a bug. `stray` means to clear a 256-byte buffer and clears 512 bytes, then writes `!`. A parent, `neighbors`, creates `stray` and then `hello`, in regions of 256 bytes with gaps of 16, so `stray`'s region starts at 272 and `hello`'s at 544, and lets `stray` run first.

| layout | how `stray`'s stores are confined | `stray` ends | output | what happened |
|---|---|---|---|---|
| one memory, mode `base` | not at all | normally | `!` | the stores ran on into `hello`'s region and erased its string |
| one memory, mode `check` | trap past $R - E$ | trapped (status 255, how §4.7's kernel reports a trap) | `hello\n` | the first store past the region trapped; nothing outside was touched |
| one memory, mode `mask` | `and` with $R - 1$ | normally | `!hello\n` | the stores wrapped around and cleared `stray`'s own region twice |
| an instance each | the engine's check, at 65,536 | normally | `!hello\n` | 512 bytes is far inside `stray`'s own page, and nothing noticed the bug |

<!-- fig:04-processes/regions -->
```svg
<svg viewBox="0 0 680 328" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="40" y="16" class="lbl mut">the first 816 bytes of the shared memory, when hello starts</text><text x="40" y="34" class="b">mode base: the base added, nothing confined</text><text x="652" y="34" class="acc" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace">output "!"</text><rect x="40" y="40" width="192" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="232" y="40" width="12" height="22" class="f-fill" stroke="none"/><rect x="244" y="40" width="192" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="436" y="40" width="12" height="22" class="f-fill" stroke="none"/><rect x="448" y="40" width="192" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="640" y="40" width="12" height="22" class="f-fill" stroke="none"/><rect x="40" y="45" width="7.5" height="12" class="f-ink" stroke="none"/><rect x="244" y="42" width="192" height="18" class="f-fill2" stroke="none"/><rect x="436" y="42" width="192" height="18" class="f-acc" stroke="none"/><text x="42" y="76" class="mut" font-size="10">neighbors 0–255</text><text x="246" y="76" class="mut" font-size="10">stray 272–527</text><text x="450" y="76" class="mut" font-size="10">hello 544–799</text><text x="40" y="92" class="acc" font-size="10">stray made 512 stores to 512 different bytes, 256 of them outside its region, and ended with status 0</text><text x="40" y="130" class="b">mode check: trap unless the address is at most R − E</text><text x="652" y="130" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace">output "hello\n"</text><rect x="40" y="136" width="192" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="232" y="136" width="12" height="22" class="f-fill" stroke="none"/><rect x="244" y="136" width="192" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="436" y="136" width="12" height="22" class="f-fill" stroke="none"/><rect x="448" y="136" width="192" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="640" y="136" width="12" height="22" class="f-fill" stroke="none"/><rect x="40" y="141" width="7.5" height="12" class="f-ink" stroke="none"/><rect x="244" y="138" width="192" height="18" class="f-fill2" stroke="none"/><rect x="448" y="141" width="4.5" height="12" class="f-ink" stroke="none"/><text x="42" y="172" class="mut" font-size="10">neighbors 0–255</text><text x="246" y="172" class="mut" font-size="10">stray 272–527</text><text x="450" y="172" class="mut" font-size="10">hello 544–799</text><text x="40" y="188" class="mut" font-size="10">stray made 256 stores to 256 different bytes, 0 of them outside its region, and trapped</text><text x="40" y="226" class="b">mode mask: the address and R − 1, then the base added</text><text x="652" y="226" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace">output "!hello\n"</text><rect x="40" y="232" width="192" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="232" y="232" width="12" height="22" class="f-fill" stroke="none"/><rect x="244" y="232" width="192" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="436" y="232" width="12" height="22" class="f-fill" stroke="none"/><rect x="448" y="232" width="192" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="640" y="232" width="12" height="22" class="f-fill" stroke="none"/><rect x="40" y="237" width="7.5" height="12" class="f-ink" stroke="none"/><rect x="244" y="234" width="192" height="18" class="f-fill2" stroke="none"/><rect x="448" y="237" width="4.5" height="12" class="f-ink" stroke="none"/><text x="42" y="268" class="mut" font-size="10">neighbors 0–255</text><text x="246" y="268" class="mut" font-size="10">stray 272–527</text><text x="450" y="268" class="mut" font-size="10">hello 544–799</text><text x="40" y="284" class="mut" font-size="10">stray made 512 stores to 256 different bytes, 0 of them outside its region, and ended with status 0</text><rect x="40" y="310" width="10" height="10" class="f-ink" stroke="none"/><text x="54" y="319" class="mut">data</text><rect x="100" y="310" width="10" height="10" class="f-fill2" stroke="none"/><text x="114" y="319" class="mut">cleared by stray, inside its region</text><rect x="310" y="310" width="10" height="10" class="f-acc" stroke="none"/><text x="324" y="319" class="acc">cleared by stray, outside its region</text><rect x="530" y="310" width="10" height="10" class="f-fill" stroke="none"/><text x="544" y="319" class="mut">16-byte gap</text></svg>
```

**Figure 4.4.** One linear memory holding three processes, after `stray` has run, in each of the three modes of the pass. Each row is the first 816 bytes of the shared memory: the regions of `neighbors`, `stray` and `hello` with the 16-byte gaps between them. Black marks bytes that hold data, grey the bytes `stray` cleared, red the bytes it cleared outside its own region. Only mode `base` reaches `hello`'s string.

> **Try it.** Open [the process table](lab:sketch?id=04-processes/proctable&scenario=neighbors-check&step=6) for the same three processes in mode `check`. `stray` has just trapped at its 257th store and ended with status 255 (§4.7), and the memory strip still shows `hello`'s string, the black mark at 544. Set `scenario` to `neighbors-mask` and step to the same point: `stray` ended normally, and the string is there too. In `neighbors-base` it is gone.

With an instance per process the bug is invisible, because `stray`'s sandbox is a whole page and the bug stays inside it. An isolation mechanism protects the other processes; it says nothing about whether a program is correct inside its own domain (§4.9).

The confinement costs steps, two more per access than in §4.4 because of the added base: a passing check is 7 steps for a load and 9 for a store, a mask 4 and 6, the bare base 2 and 4. In exchange, processes become small. The program `spawner` creates copies of `nop`, a program that does nothing, until the kernel refuses. With 16 pages (1 MiB) of memory for processes:

| layout | memory per process | processes in 16 pages |
|---|---:|---:|
| an instance each, one page | 65,536 bytes | 16 |
| regions of 256 bytes and a 16-byte gap | 272 bytes | 3,855 |

The second number is $\lfloor 1{,}048{,}576 / 272 \rfloor$. With regions, the number of processes is set by the memory they actually need. With an instance each it is set by the page, and on a real engine by the address space as well: 13,053 instances exhausted V8's address space in §4.3, while one 4 GiB memory cut into 272-byte regions would hold more than fifteen million.

## 4.7 A process layer: spawn, exit and wait

§4.6 needed a kernel that creates processes and waits for them. `lib/proc4.js` is that kernel, and later chapters copy it. Its system calls follow Unix, simplified.

To **spawn** is to create a process: a new isolation domain initialized from a program, and a new thread of control that will start at the program's entry point. Unix does this in two calls, `fork`, which copies the calling process, and `exec`, which replaces the copy's program (OSTEP's chapter 5 explains why). `proc4` does it in one, which is simpler when every process is a fresh instance anyway: there is nothing to copy.

| import | arguments | result |
|---|---|---|
| `proc.spawn` | the address and length of a program's name | the new process's id, or −14 EFAULT if the name is outside the caller's memory, −2 ENOENT if no program has that name, −12 ENOMEM if no memory is left for it |
| `proc.exit` | an exit status, 0 to 255 | does not return |
| `proc.wait` | a child's process id | the child's exit status, once it has ended; −22 EINVAL if the id is not a child of the caller still to be collected |
| `proc.getpid` | none | the caller's process id |
| `os.putc`, `os.getc` | as in OS-0 | one console for all processes |

The name is a (pointer, length) pair in the caller's memory, so `spawn` begins with Chapter 3's copy-in: the kernel checks that the bytes lie inside the caller's sandbox before it reads them. A process that returns from `_start` ends with status 0, one that calls `exit` with the status it gives, and one that traps or runs out of fuel (Chapter 6) with 255. An ended process becomes a *zombie*: its memory is freed at once, but its entry in the process table stays until its parent collects the status with `wait`. Here is the heart of the kernel, condensed:

```js
spawn(ptr, len) {                                     // p is the calling process
  const { mem, base, size } = k.view(p);              // its sandbox
  if (ptr >>> 0 > size || len >>> 0 > size - (ptr >>> 0)) return EFAULT;
  const name = String.fromCharCode(...mem.subarray(base + ptr, base + ptr + len));
  const c = k.spawn(name, p.pid);                     // a new instance (or region), state 'ready'
  return typeof c === 'number' ? c : c.pid;           // a negative number is an error
},
wait(pid) {
  const c = k.table.get(pid);
  if (!c || c.ppid !== p.pid || c.state === 'reaped') return EINVAL;
  if (c.state === 'ready') { p.state = 'waiting'; k.runProcess(c); p.state = 'running'; }
  c.state = 'reaped';                                 // the zombie's entry is gone
  return c.status;
},
```

The policy is the simplest one that works without interrupting anyone. A spawned child is *ready* and does not run until someone needs it: when its parent waits for it, the kernel runs it to completion inside the parent's call of `wait`; if nobody waits, the kernel runs it after its parent has ended. The parent below spawns two children and waits for the second one first:

```wat
  (func $start (export "_start") (local $a i32) (local $b i32)
    i32.const 0
    i32.const 5
    call $spawn
    local.set $a
    i32.const 0
    i32.const 5
    call $spawn
    local.set $b
    local.get $b
    call $wait
    local.set $b
    local.get $a
    call $wait
    local.set $a
    local.get $b
    i32.const 48
    i32.add
    call $putc
    local.get $a
    i32.const 48
    i32.add
    call $putc
    i32.const 10
    call $putc))
```

The five bytes at address 0 are `child`. Each child writes `child` and its process id, and exits with its id as its status. The kernel's log of the run, condensed from its 14 events, with the clock counting steps executed by all processes together:

| clock | event |
|---:|---|
| 0 | the kernel spawns pid 1 (parent) and starts it |
| 2 | pid 1 spawns pid 2 (child) |
| 6 | pid 1 spawns pid 3 (child) |
| 9 | pid 1 waits for pid 3, which runs now |
| 96 | pid 3 ends with status 3, and pid 1 collects it |
| 99 | pid 1 waits for pid 2, which runs now |
| 186 | pid 2 ends with status 2, and pid 1 collects it |
| 199 | pid 1 ends with status 0; its parent is the kernel, which collects it |

The console shows `child 3`, `child 2` and `32`: the children ran in the order they were waited for, not the order they were created.

<!-- fig:04-processes/timeline -->
```svg
<svg viewBox="0 0 680 200" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="110" y="16" class="lbl mut">parent under lib/proc4.js: 199 steps</text><text x="16" y="44" class="b">pid 1 parent</text><line x1="110" y1="40" x2="630" y2="40" class="mut" stroke-width="1"/><rect x="110" y="33" width="23.5" height="14" class="f-ink" stroke="none"/><rect x="360.9" y="33" width="7.8" height="14" class="f-ink" stroke="none"/><rect x="596" y="33" width="34" height="14" class="f-ink" stroke="none"/><text x="16" y="90" class="b">pid 2 child</text><line x1="115.2" y1="86" x2="596" y2="86" class="mut" stroke-width="1"/><rect x="368.7" y="79" width="227.3" height="14" class="f-ink" stroke="none"/><text x="16" y="136" class="b">pid 3 child</text><line x1="125.7" y1="132" x2="360.9" y2="132" class="mut" stroke-width="1"/><rect x="133.5" y="125" width="227.3" height="14" class="f-ink" stroke="none"/><line x1="133.5" y1="40" x2="360.9" y2="40" class="acc" stroke-width="2.4"/><line x1="133.5" y1="49" x2="133.5" y2="123" class="acc dot" stroke-width="1"/><text x="136.5" y="28" class="acc">wait(3)</text><line x1="368.7" y1="40" x2="596" y2="40" class="acc" stroke-width="2.4"/><line x1="368.7" y1="49" x2="368.7" y2="77" class="acc dot" stroke-width="1"/><text x="371.7" y="28" class="acc">wait(2)</text><line x1="115.2" y1="48" x2="115.2" y2="52" class="ink" stroke-width="1"/><text x="115.2" y="64" class="mut" font-size="10">spawn → 2</text><line x1="125.7" y1="48" x2="125.7" y2="52" class="ink" stroke-width="1"/><text x="181.7" y="64" class="mut" font-size="10">spawn → 3</text><text x="360.9" y="120" class="mut" text-anchor="end" font-size="10">exit 3</text><text x="596" y="74" class="mut" text-anchor="end" font-size="10">exit 2</text><line x1="110" y1="162" x2="630" y2="162" class="ink" stroke-width="1"/><line x1="110" y1="162" x2="110" y2="166" class="ink" stroke-width="1"/><text x="110" y="178" class="mut" text-anchor="middle">0</text><line x1="240.7" y1="162" x2="240.7" y2="166" class="ink" stroke-width="1"/><text x="240.7" y="178" class="mut" text-anchor="middle">50</text><line x1="371.3" y1="162" x2="371.3" y2="166" class="ink" stroke-width="1"/><text x="371.3" y="178" class="mut" text-anchor="middle">100</text><line x1="502" y1="162" x2="502" y2="166" class="ink" stroke-width="1"/><text x="502" y="178" class="mut" text-anchor="middle">150</text><line x1="630" y1="162" x2="630" y2="166" class="ink" stroke-width="1"/><text x="630" y="178" class="mut" text-anchor="middle">199</text><text x="630" y="192" class="mut" text-anchor="end">clock: steps executed by all processes</text></svg>
```

**Figure 4.5.** The run of `parent` under `lib/proc4.js`, one lane per process, against the clock of 199 steps. A bar is a stretch in which that process executes instructions; thin lines are the time a process exists without running (ready, waiting or a zombie). Red marks the parent's two calls of `wait`, during which the child runs and the parent's thread of control is held inside the crossing.

> **Try it.** Open [the process table](lab:sketch?id=04-processes/proctable&scenario=parent&step=3). It shows the table just after pid 1 has spawned both children: two rows in state `ready`, holding 65,536 bytes each, neither run yet. Step forward to the first `wait` and watch pid 1 become `waiting` while pid 3 runs, then on to the end, where every row is `reaped`.

What does a process cost? The parent's `spawn` is four steps and one crossing on its side. The kernel's side is measured in bytes, the units of Chapter 3 and of memory:

| cost of one spawn of `child` | instance layout | region layout |
|---|---:|---:|
| guest steps for the call | 4 | 4 |
| crossings: the spawn, and later the kernel's call of `_start` | 2 | 2 |
| bytes copied: the name, copied in | 5 | 5 |
| bytes of the data segment `child `, written into the new memory | 6 | 6 |
| bytes of memory allocated and zeroed | 65,536 | 272 |

Following Chapter 3, only the name counts as bytes copied: the kernel copies it in while it carries out `spawn`. The data segment is the loader's kind of copy, which Chapter 3 leaves out of the unit, but it is part of what a spawn costs, so `lib/proc4.js` counts it separately. The run of `parent` takes 199 steps and 32 crossings in all, copies 10 bytes, the two names, and writes 17 bytes of data segments: the parent's own 5, then 6 for each child. The parent's 8 crossings are `_start`, two calls of `spawn`, two of `wait` and three of `putc`; each child's 12 are `_start`, six calls of `putc` for `child `, `getpid`, two more `putc`, `getpid` again and `exit`. On the browser's engine the same kernel, with `engine: 'native'`, produces the same console output, the same exit statuses and the same 8, 12 and 12 crossings for the three processes. There, `exit` cannot stop the guest from inside a host function, so it throws a JavaScript exception that unwinds the guest's frames back to the kernel's call of `_start`.

The policy has a flaw this kernel cannot fix. A parent that waits holds its thread of control inside the crossing of `wait`, and the child runs above it on the host's stack. A child that waited for input would stop everything, because a call of `getc` must return before anything else happens. Chapter 5 lets the kernel set a waiting process aside.

## 4.8 Workers: a second boundary

Everything so far runs on one thread of control of the host. A guest that loops forever stops the kernel and every other process with it, as `spin` did in Chapter 1, and on the browser's engine there is no fuel to stop it. The browser offers one more boundary that is a thread of control of its own.

A **Worker**, as this book uses the word, is a host thread of control with its own JavaScript heap, created by the page, that shares nothing with the page and communicates with it only by messages ([MDN, Using Web Workers](lab:demo?id=mdnworkers)). A message is copied: the browser serializes the value with the structured clone algorithm and the receiver gets a new copy. A `SharedArrayBuffer` is the one exception to sharing nothing. The page can end a Worker at any moment with `terminate()`, which stops it immediately, wherever it is.

A Worker is the browser's answer to Chapter 1's missing interrupt: the page cannot interrupt a guest, but it can run the guest in a Worker and kill the Worker. Node offers the same thing as `worker_threads`, and this chapter's check runs this:

```js
const src = `
const { parentPort } = require('worker_threads');
parentPort.on('message', ({ module }) => {
  const out = [];
  const inst = new WebAssembly.Instance(module, { os: { putc: (c) => out.push(c), getc: () => -1 } });
  inst.exports._start();
  parentPort.postMessage(String.fromCharCode(...out));
});`;
const run = (prog, ms) => new Promise((resolve) => {
  const w = new Worker(src, { eval: true });
  const timer = setTimeout(() => w.terminate().then(() => resolve('terminated')), ms);
  w.on('message', (out) => { clearTimeout(timer); w.terminate(); resolve(out); });
  w.postMessage({ module: new WebAssembly.Module(wat(prog)) });
});
```

`run(P.hello, 2000)` resolves to `hello\n`. `run(P.spin, 200)` resolves to `terminated` after 200 ms, and the kernel's own thread of control carries on. A compiled `WebAssembly.Module` can be posted to a Worker; the Worker instantiates it in its own heap, so the Worker holds the isolation domain and the thread of control together, like a Unix process. The price is that every crossing between kernel and process becomes a message, copied, and delivered only when the receiver's event loop gets to it.

> **Exercise.** Sketch a version of `lib/proc4.js` that runs each process in a Worker. Which system calls can the Worker answer by itself, and which need a message to the page and back? How would `wait` work, given that the page cannot block until a message arrives? (Shape of the answer: `getpid` locally, the rest by messages; `wait` becomes "send a request, continue when the reply arrives", the subject of Chapter 5.)

## 4.9 Memory safety inside the sandbox

A sandbox protects everyone else from the program. It does not protect the program from itself. `stray` with an instance of its own ran its bug to completion without a trap, because every byte it overwrote was its own. A C program compiled to WebAssembly keeps every buffer overflow and every use of freed memory it had: they corrupt its own linear memory, where its stack, its heap and its data all live, and an attacker who can feed it input can still take over what it does with its imports.

Two lines of research try to add memory safety inside the sandbox. MSWasm extends WebAssembly with abstractions for memory safety, proves that well-typed programs are memory safe, and compiles C to them; in software it costs 22% on the PolyBench/C benchmarks for bounds alone and up to 198% for full memory safety ([Michael et al., 2023](lab:demo?id=mswasm23)). Cage uses two features of recent Arm processors instead ([Fink et al., 2024](lab:demo?id=cage24)). Memory tagging (Arm's MTE) stores a small tag with every 16 bytes of memory and in the unused top bits of every pointer, and the processor compares them on each access, so a pointer can reach only memory with its own tag. Pointer authentication signs pointers so that one leaked from one instance cannot be used in another. Cage reports a runtime overhead below 5.8% and a memory overhead below 3.7%, and uses tagging to make the sandbox's own isolation cheaper, by about 5%.

What is open is the division of labour. Tagging moves checks back into the processor, at the granularity of objects rather than address spaces. Whether tags can replace guard regions, how many of a sandbox's checks a verified compiler can remove, and how to keep either kind of check from leaking through speculation are not settled.

## 4.10 Toward a reusable API

The chapter added three modules to the book's library:

```js
sfi(src, { mode: 'check' | 'mask' | 'base', region }) → { src, origin, accesses, cost, data, limits, baseGlobal }   // lib/sfi.js
midBoundsChecks(tk) → pass                    // the same check on Mid: mem.check before every load and store
new Proc4({ programs, input, fuel, layout: 'instance' | 'region', sfi, region, guard, pages, engine })   // lib/proc4.js
proc4.run(name) → { output, table, log, counters, sched }   // spawn the first process and run until all have ended
proc4.spawn(name, ppid) → process | error     // what the system call proc.spawn does, callable by a kernel
imports proc.spawn(ptr, len), proc.wait(pid), proc.exit(status), proc.getpid()   // the process system calls
P4.sort, P4.stray, P4.parent, P4.child, P4.spawner, P4.nop, P4.neighbors       // lib/programs-04.js
```

The check script tests three properties: the pass keeps the output and status of every program that stays in bounds, on both engines, at exactly 5 steps per load and 7 per store; the Mid pass agrees with it on the toolkit's interpreter; and `Proc4` gives the same output, statuses and crossings on both engines.

## Key points

- A process combines an isolation domain, the state its code can reach, with a thread of control, the sequence of instructions it executes. A WebAssembly instance is a domain without a thread of control of its own.
- Software fault isolation confines untrusted code to a region by inserting instructions before every access that could leave it. Masking makes a wild address land inside the region; checking traps. WebAssembly requires the trap.
- Engines implement the trap with an explicit bounds check or with guard pages. A reservation of 8 GiB of addresses, with no memory behind most of it, covers every address a 32-bit memory can compute, so 64-bit engines pay in address space instead of checks: V8 ran out after about 13,000 memories in the Node 22 experiment.
- As a compiler pass, the explicit check costs 5 steps per load and 7 per store executed on the teaching machine, between 0% and 59% on this chapter's programs, depending on how much of the work is memory traffic.
- A bounds check is a branch, and speculative execution runs past it. Software isolation protects integrity; protecting secrets needs masking or a separate operating-system process.
- Several processes can share one memory, each confined to a region by the pass. A process then costs the bytes it needs, 272 here instead of 65,536, at 2 more steps per access.
- `lib/proc4.js` creates processes with spawn, ends them with exit and collects them with wait. Without a way to set a process aside, a child runs inside its parent's call of wait.
- A Worker is a second boundary with a thread of control of its own. It is the only way a page can stop a guest that never returns, and every crossing to it is a message, which the browser copies.

## Further reading

- [Wahbe et al., 1993](lab:demo?id=wahbe93): the paper that defined software fault isolation; short, with the instruction sequences and the reasons for guard zones.
- [Yee et al., 2009](lab:demo?id=nacl09): Native Client, the same idea for x86 code from the web, and the clearest account of why the validator, not the compiler, is the trusted part.
- [Narayan et al., 2020](lab:demo?id=rlbox20): RLBox, sandboxing libraries inside Firefox with WebAssembly, and why the types at the boundary matter as much as the sandbox.
- [Jangda et al., 2019](lab:demo?id=jangda19): where WebAssembly's cost actually goes in two browsers, measured on SPEC CPU.
- [Kocher et al., 2019](lab:demo?id=spectre19): Spectre; the section on exploiting conditional branch misprediction is the bounds-check attack, and the section on mitigations describes what browsers did.
- [compiler-toolkit's apps/wasm README](lab:demo?id=ctkwasm): the 8 GiB reservation and the checked build, with the files that implement them.
- [Michael et al., 2023](lab:demo?id=mswasm23) and [Fink et al., 2024](lab:demo?id=cage24): memory safety inside the sandbox, in software and with Arm's tagging hardware.
- [Arpaci-Dusseau and Arpaci-Dusseau, OSTEP](lab:demo?id=ostep): chapters 4 to 6 for the classical process, fork, exec and wait, and limited direct execution.
- [Lunatic](lab:demo?id=lunatic): a runtime in the style of Erlang whose processes each have their own stack, heap and system calls, sandboxed as WebAssembly modules are.
