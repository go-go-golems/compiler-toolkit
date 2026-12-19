# Language-based operating systems

Every process in OS-1 is its own instance with its own linear memory, and when such processes exchange messages, as OS-4's do, every message passes through the kernel: one crossing to send it and another to receive it. Chapters 11 and 12 moved code into the kernel to escape that cost, one extension at a time. This chapter takes the idea to its limit: if every program on the machine is written in one safe language and compiled by a compiler the system trusts, then the programs can share one address space, and the types and checks the compiler emits are the only walls between them. It follows the idea from Oberon and Inferno through Singularity's software-isolated processes to the Rust kernels of the last decade, Tock, RedLeaf, Theseus and Asterinas, and it defines the measure that decides whether the trade is worth making: the trusted computing base. It builds OS-7 Monolingual, which compiles several processes into one WebAssembly module and one memory, measures its crossings, steps and trusted code against an instance per process, and then breaks one line of its compiler to show what that costs. Afterwards you will be able to say, for any system, which code keeps its programs apart and what a bug in that code would let one program do to another.

## 13.1 The language as the protection boundary

Chapter 1 noted that a WebAssembly module cannot touch anything outside its instance except through its imports, because no instruction can name anything else. That is protection by language at the scale of an instance. This chapter asks for it at a finer scale: inside one module, between programs that share one memory.

A **language-based operating system** is an operating system in which the protection between programs comes from the language they are written in, enforced by its compiler, its loader and its run-time system, instead of from hardware address spaces. Its programs usually share one address space, because hardware separation is what the language is replacing. A **single address space operating system** is one in which all programs and the kernel use the same addresses for the same memory, so that a pointer means the same thing in every program.

For a language to keep programs apart in one address space, three things must hold, and each is somebody's job.

- *No forged references.* A program can reach memory only through references it was given or created, never by turning a number into a pointer. The language's type system forbids it, and the compiler must not emit code that does it anyway.
- *No reference escapes its object.* Indexing an array must stay inside the array, so every index the compiler cannot prove in range must be checked when the program runs.
- *No names in common.* A program cannot name another program's variables. The compiler resolves every name within the program that declares it.

The first and third are checked when a program is compiled; the second costs something every time an index is used. OS-7 (§13.7) has all three. A WebAssembly kernel can take the same position one level down: [Nebulet](lab:demo?id=nebulet) runs WebAssembly modules in ring 0, the processor's kernel mode (§1.2), in a single address space, compiled by Cranelift, so that a system call is a plain function call, and relies on validation and the compiler's bounds checks where a conventional kernel relies on page tables. There are three places isolation can come from, and this chapter compares the last two. *Isolation by hardware*: the MMU checks every access against page tables (§1.2). *Isolation by the engine*: each program is its own instance, and the engine checks every access against that instance's memory (§1.4, Chapter 4). *Isolation by language*: the programs share one module and one memory, and only the compiler's checks keep them apart. The first two need none of the three requirements above. What isolation by language saves is what the other two cost at the boundary: the switch of address space or the crossing, and the copy.

## 13.2 Oberon and Inferno

Project Oberon, built by Niklaus Wirth and Jürg Gutknecht at ETH Zürich from 1986 to 1989, is a complete workstation system written in one language, also called Oberon ([Wirth and Gutknecht](lab:demo?id=oberon)). Its modules are loaded on demand and linked with the modules they import at load time; there is no separate linker, and each module exists once in memory, shared by everyone who imports it. A command is an exported procedure without parameters, named by its module and procedure, `M.P`, and the system is a single process: a central loop waits for input and runs one command at a time, with background tasks between commands. The authors write that hiding memory behind a supervisor mode, the kernel mode of §1.2, plays an almost negligible role in their system. A module uses another only through what that module exports, and the compiler generates index checks and nil-pointer checks automatically. The core of the system is 4,615 lines of Oberon; the compiler is under 2,900.

Inferno, from the Bell Labs group that built Unix and Plan 9, made the same choice for networked devices ([Dorward et al., 1997](lab:demo?id=inferno97)). Applications are written in Limbo, a type-safe language with garbage collection whose pointers are checked before they are used, and compiled to the instructions of Dis, a virtual machine whose code can be compiled to native code on the fly. Inferno ran as the operating system of a device, with its own drivers, or as an ordinary set of processes on Unix, Windows or Plan 9, with the same applications. The paper says Limbo programs run safely on a machine without memory-protection hardware, in as little as 1 MB. Authority in Inferno comes from the namespace (Chapter 9): a resource exists for an application only if it appears in that application's namespace, served over Styx, a file protocol in the style of Plan 9's 9P.

Both systems kept protection out of the hardware for the same reason: their machines were small, and their single language made the hardware's protection redundant. Neither had to keep apart programs written by people who wanted to attack each other.

## 13.3 Singularity: software-isolated processes

The Singularity of §8.4, Microsoft Research's microkernel whose servers are processes talking over typed channels, asked the question again for a system that must survive hostile programs ([Hunt and Larus, 2007](lab:demo?id=hunt07)). Its answer is the **software-isolated process** (SIP): a process whose isolation from every other process comes from verification of its code, not from hardware, and which shares no writable memory with any other process. A SIP is *sealed*: once it starts, it cannot load or generate code into itself, so the code that was verified is the only code it will ever run, and an extension to a program runs as a separate process. Programs are delivered as type-safe intermediate code (Microsoft's MSIL), which a verifier checks and the Bartok compiler compiles to native code when the program is installed.

SIPs communicate only by messages over channels whose contracts (Chapter 8) the compiler checks. The data a message carries lives in an *exchange heap*, outside every SIP, and each block of it has at most one owner. Sending a block in a message transfers ownership, and the sender's code is checked statically never to touch the block again. So a message moves a pointer, not the data, and no two SIPs can ever see the same block at the same time. The paper's measurements on a 1.8 GHz AMD Athlon 64 show what removing the hardware boundary buys:

| CPU cycles | Singularity | Linux | Windows | FreeBSD |
|---|---:|---:|---:|---:|
| a call into the kernel | 80 | 437 | 627 | 878 |
| a message to another process and back | 1,040 | 5,800 | 6,340 | 13,300 |
| creating a process | 388,000 | 719,000 | 5,380,000 | 1,030,000 |

The paper also turned hardware protection back on to measure it. On a web-file benchmark with three processes, removing the safe code's run-time checks made it 4.7% faster, so they cost about that much. Running the client process in its own address space at kernel privilege made the benchmark 18.9% slower, and running every process in its own user-mode address space made it 37.7% slower. The run-time checks are the price of the language; the address spaces would be the price of the hardware.

The authors are as clear about what Singularity trusts. Bartok is a large optimizing compiler, and a bug in it could turn safe intermediate code into unsafe native code; the garbage collectors were written in an unsafe dialect of the system's language. Over 90% of the kernel was written in Sing#, the system's safe language, but a significant part of that was the unsafe variant, about half of it the collectors. Singularity's successor, Midori, carried the design further at Microsoft until the early 2010s, with a safe language, objects as capabilities (Chapter 10) and asynchrony everywhere; Joe Duffy's series of posts is the record ([Duffy, 2015](lab:demo?id=midori)).

## 13.4 The trusted computing base

Every system in this chapter trusts some code to keep programs apart, and the question for each is how much.

The **trusted computing base** (TCB) of a system is the set of hardware and software whose correct operation the system's protection depends on: a bug in the TCB can let one program reach what it should not, while code outside the TCB can be arbitrarily wrong without breaking protection. Code is outside the TCB not because it is correct but because the system does not depend on it. In OS-1, a guest program's own bugs corrupt only its own memory, so the guest is outside the TCB; the engine that bounds-checks its accesses is inside.

The TCB is usually measured in lines of code, which is a crude measure, because a line of a compiler's address arithmetic matters more than a line of its error messages. It is still the measure the field uses, and two conventions make it honest. Count everything a bug could exploit, including the compilers and libraries that produce the trusted code. And count separately what can be checked by machine and what can only be trusted.

Tock, an operating system for microcontrollers with 64 kB of memory, shows a TCB drawn carefully ([Levy et al., 2017](lab:demo?id=tock17)). Its kernel is written in Rust, and most of its components, called *capsules*, are untrusted: Rust's type and module system keeps a capsule from reaching other capsules' data or any process's memory. A small trusted core may use Rust's `unsafe` operations, for instance to cast a hardware register's address to a reference; it is 3,554 lines of Rust, with 6,824 more lines that adapt it to particular chips and 295 lines, mostly assembly, for switching between processes. Applications are a different matter: they may be written in any language, so Tock isolates them with the memory protection unit, a microcontroller's simple form of an MMU: the hardware. One system, two kinds of isolation, chosen by whether the code's language can be trusted.

## 13.5 Rust kernels: Tock's grants, RedLeaf and Theseus

Rust made language-based kernels practical again, because its type system checks ownership: every value has one owner, and the compiler tracks when it is moved to a new owner or borrowed, lent for a limited time. That is the guarantee Singularity's exchange heap needed a special checker for, available in an ordinary systems language.

RedLeaf ([Narayanan et al., 2020](lab:demo?id=redleaf20)) is an operating system written from scratch in Rust in which the unit of isolation is a *domain*, a language-level isolation domain (Chapter 4) instead of a hardware address space. Domains are loaded and terminated independently, and an error in one does not affect the execution of the others: a crashed device driver is restarted while its clients continue. RedLeaf's network and storage drivers matched the throughput of DPDK and SPDK, the user-space driver frameworks built for speed.

Theseus ([Boos et al., 2020](lab:demo?id=theseus20)) asks what the language should change about the structure of the system, not just about its protection. It is built of many small *cells*, each a Rust crate (a library, Rust's unit of compilation) when it is built and a set of loaded memory regions with known bounds when it runs, all in a single address space at a single privilege level. Its authors name the principle **intralingual design**: matching the operating system's execution environment to the run-time model of the language it is written in, so that the compiler checks what an operating system would otherwise check at run time. Their main example is memory mappings. Instead of a kernel table of mappings that clients refer to by number, a client owns a `MappedPages` object, and Rust's ownership rules make the mapping disappear exactly when the object does.

Theseus's second idea is about what makes a component replaceable. **State spill** is the condition in which one component holds state that changed as a result of handling a request from another component. A server that remembers something on a client's behalf ties the client to that server: if the server crashes, is restarted or is replaced by a new version, the client's state goes with it. Theseus is designed so that clients own their own state, and it measures the result. Of 800,000 faults injected into a running system, 665 caused a failure anyone could observe, and Theseus recovered from 461 of them (69%), by restarting a task or reloading a cell. Replacing its IPC implementation while the system ran cost a median of 385 µs of downtime. Theseus trusts the Rust compiler and its core libraries, and has 72 blocks of unsafe code in 21 crates, mostly to reach devices and special registers.

OS-7 can show state spill in a few lines (§13.7 describes the system). Two clients send lines to a logger, which numbers each client's lines in an array of its own, `lines[c]`. The kernel restarts the logger between two rounds, clearing its region as it would after a crash.

<!-- fig:13-language/spill -->
```svg
<svg viewBox="0 0 680 192" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="16" y="18" class="lbl mut">state spill: the logger counts</text><text x="16" y="38" class="b">round 1</text><text x="86" y="38" font-family="ui-monospace, Menlo, Consolas, monospace">1.1 11</text><text x="86" y="53" font-family="ui-monospace, Menlo, Consolas, monospace">1.2 12</text><text x="86" y="68" font-family="ui-monospace, Menlo, Consolas, monospace">2.1 21</text><line x1="16" y1="91" x2="316" y2="91" class="acc dash" stroke-width="1"/><text x="16" y="105" class="acc">restart: the logger held 8 bytes of its clients’ state</text><text x="16" y="125" class="b">round 2</text><text x="86" y="125" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace">1.1 11</text><text x="86" y="140" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace">1.2 12</text><text x="86" y="155" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace">2.1 21</text><text x="16" y="180" class="acc">line numbers start again: a’s third line is 1.1</text><text x="356" y="18" class="lbl mut">no state spill: each client counts</text><text x="356" y="38" class="b">round 1</text><text x="426" y="38" font-family="ui-monospace, Menlo, Consolas, monospace">1.1 11</text><text x="426" y="53" font-family="ui-monospace, Menlo, Consolas, monospace">1.2 12</text><text x="426" y="68" font-family="ui-monospace, Menlo, Consolas, monospace">2.1 21</text><line x1="356" y1="91" x2="656" y2="91" class="acc dash" stroke-width="1"/><text x="356" y="105" class="mut">restart: the logger held 0 bytes of its clients’ state</text><text x="356" y="125" class="b">round 2</text><text x="426" y="125" font-family="ui-monospace, Menlo, Consolas, monospace">1.3 11</text><text x="426" y="140" font-family="ui-monospace, Menlo, Consolas, monospace">1.4 12</text><text x="426" y="155" font-family="ui-monospace, Menlo, Consolas, monospace">2.2 21</text><text x="356" y="180" class="mut">a’s third line is 1.3, as it should be</text><line x1="346" y1="8" x2="346" y2="186" class="hair" stroke-width="1"/></svg>
```

**Figure 13.1.** State spill in OS-7, from two runs of `lib/programs-13.js`. Each output line is the client's number and the line's number, then the line's text; client 1 is `a`, client 2 is `b`. Left: the logger counts each client's lines itself, so at the restart it holds 8 bytes of its clients' state, and in the second round client `a`'s third line is numbered 1.1 again (red). Right: each client keeps its own count and sends it with the line; the logger holds nothing, and the restart changes nothing.

> **Try it.** Open [the memory map on the logger](lab:sketch?id=13-language/memory&system=spill). Play it through the restart (the red line): the logger's accesses to its own region before the restart hold the counts it keeps for `a` and `b`, and after it the same addresses start again from zero, as the output on the right shows.

Tock's *grants* are a structural answer to the same problem. When a capsule needs memory for a process, say a timer the process set, it allocates it in a grant: a part of that process's own memory region that only the kernel can touch. One process cannot exhaust a shared kernel heap, and when a process dies or is replaced, every resource the kernel held for it is freed at once, because it was all in the process's region. The state still lives with the client.

## 13.6 Asterinas: the framekernel

Linux's kernel is a single program in which any line can corrupt any memory. A microkernel (Chapter 8) shrinks the code with that power by moving services into processes, and pays for it with a crossing per request. Asterinas finds a third position ([Peng et al., 2025](lab:demo?id=asterinas25)).

A **framekernel** is a kernel that runs in one address space, like a monolithic kernel, but separates privilege inside it with the language: a small framework is the only code allowed to use the language's unsafe operations, and every other part of the kernel, its file systems, network stack and process management, is written in the safe language on top of the framework's interfaces. In Asterinas the framework is OSTD, and the kernel above it is written entirely in safe Rust. A bug in a safe service can make that service wrong; only a bug in OSTD or in the compiler can corrupt memory. The paper reports that this memory-safety TCB is about 14% of the code base, in a kernel that implements over 210 Linux system calls with performance on par with Linux.

The framekernel is Tock's capsule boundary applied to a general-purpose kernel, and Singularity's argument applied inside the kernel instead of between processes. It keeps the microkernel's small TCB and drops its crossings, at the price of trusting the Rust compiler.

## 13.7 OS-7 Monolingual

OS-7 is `lib/os7.js`. Its processes are written in a small language, the book's process language: integer variables, fixed-size arrays, `while` and `if`, `send` and `recv` for messages, `print` and `putc` for the console. It has no pointers, no casts and no way to name memory except through a process's own arrays. Here is the system this section measures, a pipeline:

```text
process gen {
  var i = 0;
  array sq[20];
  while (i < 20) {
    sq[i] = i * i;
    i = i + 1;
  }
  i = 0;
  while (i < 20) {
    send(sum, sq[i]);
    i = i + 1;
  }
}
process sum {
  var i = 0;
  var t = 0;
  array got[20];
  while (i < 20) {
    got[i] = recv();
    t = t + got[i];
    i = i + 1;
  }
  print(t);
  putc(10);
}
```

OS-7 calls each process once, in the order of a schedule, and runs it to completion: here `gen` sends all 20 values before `sum` starts, and `recv` on an empty queue returns 0 instead of waiting (an exercise in §13.8 removes this restriction).

The kernel's compiler parses the processes, checks that every name a process uses is declared in that process, gives each process a 4,096-byte region of memory for its arrays, and generates one WebAssembly function per process. All of them go into one module, with one linear memory, together with the kernel's message queues and the three kernel functions `k_send`, `k_recv` and `k_pending`. Variables become the function's locals, which no other function can name. Arrays are the only memory a process can reach, and the compiler emits a bounds check before every access. Reading `got[i]` compiles to the following, where the lines marked `check` are the bounds check:

```wat
local.get $i
local.tee $ix
i32.const 20        ;; check
i32.lt_u            ;; check
i32.eqz             ;; check
if                  ;; check
  unreachable
end
local.get $ix       ;; check
i32.const 2
i32.shl
i32.const 12288
i32.add
i32.load
```

Without the check the compiler emits the same code minus the five marked lines: the index, saved by `local.tee`, times 4, plus 12288, the start of `sum`'s region. When the check passes, `if` finds 0 and jumps past its `end`, so `unreachable` and `end` never execute, and a checked access costs exactly five steps more. The comparison `i32.lt_u` is unsigned, so a negative index, which is a huge unsigned number, fails it as surely as 20 does. These five instructions are the whole wall between `sum` and every other process. A message is a call: `send(sum, sq[i])` pushes `sum`'s process number and the value and calls `k_send`, which appends the value to `sum`'s queue in the kernel's part of the memory. Nothing crosses to the host but the console's `putc` and the kernel's call of each process.

For comparison, the same compiler can emit an *instance per process*: OS-1's isolation by the engine (Chapter 3) with OS-4's messages through the host (Chapter 8). Each process is its own module and instance, the queues are in the host, and `send`, `recv` and `pending` are imports. There the compiler need not emit bounds checks at all, since an index out of range can corrupt only the process's own memory, which the engine already confines; that is this arrangement's default.

<!-- fig:13-language/layout -->
```svg
<svg viewBox="0 0 680 236" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="16" y="18" class="lbl mut">OS-7: one module, one memory</text><text x="356" y="18" class="lbl mut">an instance per process</text><rect x="16" y="30" width="316" height="92" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="24" y="46" class="b">one module</text><rect x="24" y="54" width="70" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="59" y="68" text-anchor="middle" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="9.5">p_gen</text><text x="59" y="80" class="mut" text-anchor="middle" font-size="9.5">gen</text><rect x="100" y="54" width="70" height="30" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="135" y="68" text-anchor="middle" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="9.5">k_send, k_recv</text><text x="135" y="80" class="mut" text-anchor="middle" font-size="9.5">kernel</text><rect x="176" y="54" width="70" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="211" y="68" text-anchor="middle" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="9.5">p_sum</text><text x="211" y="80" class="mut" text-anchor="middle" font-size="9.5">sum</text><rect x="252" y="54" width="70" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="287" y="68" text-anchor="middle" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="9.5">print</text><text x="287" y="80" class="mut" text-anchor="middle" font-size="9.5">library</text><line x1="64" y1="96" x2="126" y2="96" class="ink" stroke-width="1.2" marker-end="url(#ar)"/><text x="95" y="112" class="mut" text-anchor="middle">send: a call</text><line x1="146" y1="96" x2="206" y2="96" class="ink" stroke-width="1.2" marker-end="url(#ar)"/><text x="176" y="112" class="mut" text-anchor="middle"></text><text x="206" y="112" class="mut" text-anchor="middle">recv: a call</text><text x="16" y="142" class="mut">its linear memory, 0 … 65,535</text><rect x="16" y="150" width="39.5" height="26" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="35.8" y="167" text-anchor="middle" font-size="9.5">queues</text><rect x="55.5" y="150" width="19.8" height="26" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="65.4" y="167" text-anchor="middle" font-size="9.5">gen</text><rect x="75.3" y="150" width="19.8" height="26" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="85.1" y="167" text-anchor="middle" font-size="9.5">sum</text><rect x="95" y="150" width="237" height="26" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="213.5" y="167" text-anchor="middle" font-size="9.5">unused</text><text x="16" y="194">7 crossings: two calls of a process,</text><text x="16" y="208" class="mut">five of putc; messages cross nothing</text><text x="16" y="226">2,964 steps, every array access checked</text><rect x="356" y="30" width="150" height="76" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="364" y="46" class="b">instance: gen</text><rect x="364" y="54" width="134" height="18" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="431" y="67" text-anchor="middle" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="9.5">p_gen, print</text><rect x="364" y="78" width="134" height="20" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="380.8" y="78" width="8.4" height="20" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="494" y="92" class="mut" text-anchor="end" font-size="9.5">its own memory</text><rect x="518" y="30" width="150" height="76" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="526" y="46" class="b">instance: sum</text><rect x="526" y="54" width="134" height="18" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="593" y="67" text-anchor="middle" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="9.5">p_sum, print</text><rect x="526" y="78" width="134" height="20" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="551.1" y="78" width="8.4" height="20" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="656" y="92" class="mut" text-anchor="end" font-size="9.5">its own memory</text><rect x="356" y="150" width="312" height="30" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="512" y="169" text-anchor="middle">host kernel: the queues, in JavaScript</text><line x1="431" y1="106" x2="431" y2="150" class="acc" stroke-width="1.4" marker-end="url(#ara)"/><text x="437" y="132" class="acc">send</text><line x1="593" y1="150" x2="593" y2="106" class="acc" stroke-width="1.4" marker-end="url(#ara)"/><text x="599" y="132" class="acc">recv</text><text x="356" y="194">47 crossings: the same seven, and 40</text><text x="356" y="208" class="acc">for the 20 sends and 20 receives</text><text x="356" y="226">1,444 steps, no array access checked</text><line x1="344" y1="10" x2="344" y2="232" class="hair" stroke-width="1"/></svg>
```

**Figure 13.2.** The pipeline in both arrangements, from `lib/os7.js`. Left, OS-7: one module and one memory, holding the kernel's queues and each process's region; `send` and `recv` are calls inside the module. Right, an instance per process: an instance and a memory for each, the queues in the host kernel, and every `send` and `recv` a crossing (red). The counts are from a run of each.

| n = 20 messages | steps | crossings | output |
|---|---:|---:|---|
| an instance per process, no bounds checks (its default) | 1,444 | 47 | `2470` |
| an instance per process, with bounds checks | 1,844 | 47 | `2470` |
| OS-7: one module, one memory | 2,964 | 7 | `2470` |

The 40 crossings that OS-7 removes are the 20 sends and 20 receives; the 7 that remain are the kernel's two calls of a process and five calls of `putc` for `2470\n`. In general an instance per process makes $2n$ more crossings than OS-7 for $n$ messages, which the check script confirms for $n$ from 5 to 80. OS-7 pays for them in steps. Its 1,520 extra steps are 400 for bounds checks, five for each of 80 array accesses; 1,100 in the kernel functions, 29 for each `send` and 26 for each `recv`; and 20 to push `sum`'s number for each `recv`. Of these, the 400 for checks are the price of sharing memory, not of messaging; a message inside the module costs $(1{,}100 + 20) / 40 = 28$ steps where it would otherwise cost a crossing. Which is cheaper depends on the engine: Singularity's ratio of 1,040 cycles per message against Linux's 5,800 is what a crossing cost on 2007 hardware, and on a WebAssembly engine a crossing costs a call through an import and back.

<!-- fig:13-language/cost -->
```svg
<svg viewBox="0 0 680 222" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="44" y="18" class="lbl mut">steps</text><line x1="40" y1="180" x2="284" y2="180" class="hair" stroke-width="1"/><text x="36" y="184" class="mut" text-anchor="end">0</text><line x1="40" y1="130" x2="284" y2="130" class="hair" stroke-width="1"/><text x="36" y="134" class="mut" text-anchor="end">4,000</text><line x1="40" y1="80" x2="284" y2="80" class="hair" stroke-width="1"/><text x="36" y="84" class="mut" text-anchor="end">8,000</text><line x1="40" y1="30" x2="284" y2="30" class="hair" stroke-width="1"/><text x="36" y="34" class="mut" text-anchor="end">12,000</text><polyline points="59,170.3 74,161.1 104,143 164,107 284,35.2" fill="none" class="acc" stroke-width="1.2"/><circle cx="59" cy="170.3" r="2.6" class="f-acc"/><circle cx="74" cy="161.1" r="2.6" class="f-acc"/><circle cx="104" cy="143" r="2.6" class="f-acc"/><circle cx="164" cy="107" r="2.6" class="f-acc"/><circle cx="284" cy="35.2" r="2.6" class="f-acc"/><polyline points="59,175 74,170.6 104,162 164,145 284,111.2" fill="none" class="ink" stroke-width="1.2"/><circle cx="59" cy="175" r="2.6" class="f-ink"/><circle cx="74" cy="170.6" r="2.6" class="f-ink"/><circle cx="104" cy="162" r="2.6" class="f-ink"/><circle cx="164" cy="145" r="2.6" class="f-ink"/><circle cx="284" cy="111.2" r="2.6" class="f-ink"/><text x="44" y="196" class="mut" text-anchor="middle">0</text><text x="104" y="196" class="mut" text-anchor="middle">20</text><text x="164" y="196" class="mut" text-anchor="middle">40</text><text x="284" y="196" class="mut" text-anchor="middle">80</text><text x="284" y="210" class="mut" text-anchor="end">n, messages</text><text x="384" y="18" class="lbl mut">crossings</text><line x1="380" y1="180" x2="624" y2="180" class="hair" stroke-width="1"/><text x="376" y="184" class="mut" text-anchor="end">0</text><line x1="380" y1="130" x2="624" y2="130" class="hair" stroke-width="1"/><text x="376" y="134" class="mut" text-anchor="end">60</text><line x1="380" y1="80" x2="624" y2="80" class="hair" stroke-width="1"/><text x="376" y="84" class="mut" text-anchor="end">120</text><line x1="380" y1="30" x2="624" y2="30" class="hair" stroke-width="1"/><text x="376" y="34" class="mut" text-anchor="end">180</text><polyline points="399,175.8 414,175 444,174.2 504,173.3 624,172.5" fill="none" class="acc" stroke-width="1.2"/><circle cx="399" cy="175.8" r="2.6" class="f-acc"/><circle cx="414" cy="175" r="2.6" class="f-acc"/><circle cx="444" cy="174.2" r="2.6" class="f-acc"/><circle cx="504" cy="173.3" r="2.6" class="f-acc"/><circle cx="624" cy="172.5" r="2.6" class="f-acc"/><polyline points="399,167.5 414,158.3 444,140.8 504,106.7 624,39.2" fill="none" class="ink" stroke-width="1.2"/><circle cx="399" cy="167.5" r="2.6" class="f-ink"/><circle cx="414" cy="158.3" r="2.6" class="f-ink"/><circle cx="444" cy="140.8" r="2.6" class="f-ink"/><circle cx="504" cy="106.7" r="2.6" class="f-ink"/><circle cx="624" cy="39.2" r="2.6" class="f-ink"/><text x="384" y="196" class="mut" text-anchor="middle">0</text><text x="444" y="196" class="mut" text-anchor="middle">20</text><text x="504" y="196" class="mut" text-anchor="middle">40</text><text x="624" y="196" class="mut" text-anchor="middle">80</text><text x="624" y="210" class="mut" text-anchor="end">n, messages</text><text x="50" y="42.5" class="acc">OS-7: 11,584 at n = 80</text><text x="50" y="56.3">an instance per process: 5,504</text><text x="390" y="42.5">an instance per process: 169 at n = 80,</text><text x="390" y="55">OS-7’s count + 2n</text><text x="390" y="71.7" class="acc">OS-7: 9</text></svg>
```

**Figure 13.3.** The pipeline for 5 to 80 messages, measured on the teaching machine. Left: steps; OS-7 (red) does about twice the work of an instance per process (black), in its checks and its in-module kernel. Right: crossings; an instance per process makes $2n$ more, one per send and one per receive, and OS-7 makes only those of the console.

What OS-7 trusts is the other half of the comparison. The function `tcb` in `lib/os7.js` counts the non-blank, non-comment lines of each part that could, through a bug, let one process reach another's memory, reading the source files themselves.

<!-- fig:13-language/tcb -->
```svg
<svg viewBox="0 0 680 220" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="16" y="18" class="lbl mut">trusted lines of code</text><text x="16" y="60" class="b">an instance per process</text><rect x="150" y="40" width="171.9" height="30" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="236" y="59" text-anchor="middle">307</text><text x="152" y="84" class="mut" font-size="9.5">engine</text><rect x="321.9" y="40" width="26.3" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="335.1" y="59" text-anchor="middle">47</text><text x="323.9" y="84" class="mut" font-size="9.5">host kernel</text><text x="356.2" y="59" class="b">354 lines</text><text x="16" y="130" class="b">OS-7</text><rect x="150" y="110" width="171.9" height="30" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="236" y="129" text-anchor="middle">307</text><text x="152" y="154" class="mut" font-size="9.5">engine</text><rect x="321.9" y="110" width="26.3" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="335.1" y="129" text-anchor="middle">47</text><text x="323.9" y="154" class="mut" font-size="9.5">host kernel</text><rect x="348.2" y="110" width="39.8" height="30" class="f-sel acc" stroke-width="1"/><text x="368.1" y="129" class="acc" text-anchor="middle">71</text><text x="350.2" y="168" class="acc" font-size="9.5">kernel in module</text><rect x="388" y="110" width="77.3" height="30" class="f-sel acc" stroke-width="1"/><text x="426.6" y="129" class="acc" text-anchor="middle">138</text><text x="390" y="154" class="acc" font-size="9.5">compiler</text><rect x="465.3" y="110" width="113.7" height="30" class="f-sel acc" stroke-width="1"/><text x="522.1" y="129" class="acc" text-anchor="middle">203</text><text x="467.3" y="168" class="acc" font-size="9.5">assembler</text><text x="587" y="129" class="b">766 lines</text><text x="16" y="196" class="mut">Both trust the engine and the host kernel. OS-7 also trusts the code that makes isolation: its compiler, the assembler</text><text x="16" y="210" class="mut">that turns the compiler’s text into bytes, and the kernel functions compiled into the module.</text></svg>
```

**Figure 13.4.** The trusted computing base of each arrangement, in lines of the book's own code. Both trust the teaching machine (307 lines) and the kernel in the host (47). OS-7 also trusts the kernel functions compiled into the module (71), its compiler (138) and the assembler that turns the compiler's text into bytes (203): 766 lines against 354 (red: the difference).

The assembler is in OS-7's TCB because the compiler emits text, and a mistake in assembling `i32.lt_u` would be as fatal as a mistake in choosing it. With an instance per process neither is trusted: a module that the engine accepts is confined to its instance however it was produced. Both arrangements also trust the browser's own engine, whose compiler is larger than all of this book's code together; §13.8 shows that this is not a formality.

> **Try it.** Open [the memory map](lab:sketch?id=13-language/memory&system=pipeline&arrangement=one). Every dot is one load or store, at its address, in step order: `gen` writes its region, the kernel fills `sum`'s queue, and `sum` reads the queue and its own region. Switch `arrangement` to `many` and watch the queue accesses disappear into the host, and the crossings counter climb to 47.

## 13.8 When the compiler is wrong

OS-7's protection is the compiler's correctness, so the experiment that matters is a wrong compiler. The system is two processes. `vault` holds a secret in its array, and `snoop` reads its own four-element array at index −1024:

```text
process vault {
  array secret[4] = { 4242, 1, 2, 3 };
}
process snoop {
  array a[4];
  print(a[0 - 1024]);
  putc(10);
}
```

`snoop`'s array starts at 12288 and `vault`'s at 8192, exactly 1,024 words lower, so the address computed for `a[-1024]` is `vault`'s secret. With the correct compiler, the unsigned comparison sees −1024 as 4,294,966,272, which is not below 4; the check fails, `unreachable` traps, and the kernel reports that `snoop` stopped. Nothing is printed, and `vault` is untouched.

Now break one token of the compiler: emit `i32.lt_s`, a signed comparison, instead of `i32.lt_u`. The module is still valid WebAssembly, and the engine's validation accepts it, because a comparison of the wrong signedness is not a type error. To the signed comparison −1024 is less than 4, so the check passes, the load reads address 8192, and `snoop` prints `4242`. With an instance per process, in its default build without bounds checks, the same access prints `0`: the address 8192 exists in `snoop`'s own memory too, and holds nothing, because `vault` lives in a different instance. Compiling the broken check into that build changes nothing either, for the same reason; only `snoop`'s own memory is ever at risk.

<!-- fig:13-language/bug -->
```svg
<svg viewBox="0 0 680 262" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="16" y="18" class="lbl mut">snoop: print(a[0 − 1024])</text><text x="16" y="44" class="b">OS-7, correct compiler</text><rect x="120" y="52" width="208" height="22" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="224" y="67" class="mut" text-anchor="middle" font-size="9.5">queues</text><rect x="328" y="52" width="104" height="22" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="380" y="67" class="b" text-anchor="middle" font-size="9.5">vault</text><rect x="432" y="52" width="104" height="22" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="484" y="67" class="mut" text-anchor="middle" font-size="9.5">snoop</text><text x="120" y="88" class="mut" text-anchor="middle" font-size="9.5">0</text><text x="328" y="88" class="mut" text-anchor="middle" font-size="9.5">8192</text><text x="432" y="88" class="mut" text-anchor="middle" font-size="9.5">12288</text><text x="664" y="44" text-anchor="end">the check fails: unreachable executed; nothing printed</text><text x="16" y="118" class="b">OS-7, signed-comparison bug</text><rect x="120" y="126" width="208" height="22" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="224" y="141" class="mut" text-anchor="middle" font-size="9.5">queues</text><rect x="328" y="126" width="104" height="22" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="380" y="141" class="b" text-anchor="middle" font-size="9.5">vault</text><rect x="432" y="126" width="104" height="22" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="484" y="141" class="mut" text-anchor="middle" font-size="9.5">snoop</text><text x="120" y="162" class="mut" text-anchor="middle" font-size="9.5">0</text><text x="328" y="162" class="mut" text-anchor="middle" font-size="9.5">8192</text><text x="432" y="162" class="mut" text-anchor="middle" font-size="9.5">12288</text><path d="M442,126 C402,108 358,108 330,124" class="acc" stroke-width="1.4" fill="none" marker-end="url(#ara)"/><text x="664" y="118" class="acc" text-anchor="end">load at 8192: prints 4242</text><text x="16" y="192" class="b">an instance per process, no bounds checks (its default)</text><rect x="120" y="200" width="208" height="22" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="224" y="215" class="mut" text-anchor="middle" font-size="9.5">queues</text><rect x="328" y="200" width="104" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="380" y="215" class="mut" text-anchor="middle" font-size="9.5">(vault is not here)</text><rect x="432" y="200" width="104" height="22" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="484" y="215" class="mut" text-anchor="middle" font-size="9.5">snoop</text><text x="120" y="236" class="mut" text-anchor="middle" font-size="9.5">0</text><text x="328" y="236" class="mut" text-anchor="middle" font-size="9.5">8192</text><text x="432" y="236" class="mut" text-anchor="middle" font-size="9.5">12288</text><path d="M442,200 C402,182 358,182 330,198" class="ink" stroke-width="1.4" fill="none" marker-end="url(#ar)"/><text x="664" y="192" class="mut" text-anchor="end">load at 8192: prints 0</text></svg>
```

**Figure 13.5.** `snoop` reading index −1024, from traced runs of `lib/os7.js`. Top: OS-7 with the correct compiler; the bounds check traps before any load. Middle: OS-7 with the signed comparison; the load lands at 8192, in `vault`'s region, and prints its secret (red). Bottom: an instance per process, in its default build without bounds checks; the load lands at 8192 of `snoop`'s own memory and prints 0.

> **Try it.** Open [the memory map on snoop](lab:sketch?id=13-language/memory&system=snoop&arrangement=one&bug=none). It ends at once: the check traps. Set `bug` to `signed` and play it again: one red dot appears at 8192, inside `vault`'s region, and the output is `4242`. Then set `arrangement` to `many`, an instance per process: the same broken compiler, the same address, and the output is `0`.

This is not a hypothetical class of bug. In 2023 Wasmtime's code generator for x86-64 was found to fold a shifted WebAssembly address into a machine addressing mode with 64-bit arithmetic, so that a guest could compute a 35-bit effective address instead of the 33 bits WebAssembly allows, and read and write memory gigabytes outside its linear memory, which with Wasmtime's pooling allocator could belong to other instances ([CVE-2023-26489](lab:demo?id=cve202326489)). That compiler is in the TCB of every arrangement in this book that runs on Wasmtime, an instance per process included. A language-based system adds a second compiler to the list, its own, and makes the isolation of every process depend on it.

> **Careful.** "Memory-safe language" describes what a correct compiler guarantees about programs that do not use the language's escape hatches. It says nothing about the compiler, the run-time system or the unsafe code in libraries. Singularity's authors named Bartok and the garbage collector; Theseus's name the Rust compiler and its core libraries; Atmosphere (§13.9) lists Rust's compiler, Verus and Z3. A language-based system's TCB is its language's implementation.

The defence that the earlier chapters suggest is to stop trusting the compiler and check its output instead, as typed assembly language does (Chapter 11) and as Sieve's verifier does for extensions (Chapter 12).

> **Exercise.** Sketch how Sieve's interval analysis would catch the signed-comparison bug in OS-7's output. Which intervals would it compute for `$ix` after `i32.lt_s` with a constant 4 on one side, and why does the signed comparison narrow nothing that matters? What would the verifier have to know about OS-7's regions? (The answer turns on §12.3's rule that a signed comparison narrows only when both intervals lie below $2^{31}$.)

> **Exercise.** OS-7 runs each process to completion, one after another (§13.7), so `recv` on an empty queue returns 0 instead of waiting. Using Chapter 5's continuations, describe how OS-7 could let a process wait in `recv` without a crossing, and what would then have to live in the kernel's part of the shared memory. (One answer: the waiting process's saved stack, which is now state the kernel holds for it.)

## 13.9 Frontier: verified Rust kernels and safe extensions

If the language's implementation is the TCB, the next step is to make less of it a matter of trust. Atmosphere ([Chen et al., 2025](lab:demo?id=atmosphere25)) is a microkernel written in Rust and proved correct with Verus, a tool that checks proofs written alongside Rust code (Chapter 22 returns to such proofs). It proves that the kernel implements a high-level description of its behaviour, and that two untrusted containers, groups of processes isolated from each other, can communicate only through a third, proved container. The kernel is about 6,000 lines of code with 20,100 lines of specifications and proofs, built in under two and a half person-years, and its IPC costs 1,058 cycles against seL4's 1,026. Its TCB still includes the Verus front end, the Z3 solver, the Rust compiler and a subset of its core library, about 3,000 lines of trusted Rust and 172 lines of assembly.

The extensions of Chapter 12 are moving in the same direction. Rex (Chapter 12) writes kernel extensions in safe Rust instead of verified eBPF. Heimdall, a 2026 preprint ([Dasu et al., 2026](lab:demo?id=heimdall26)), translates existing eBPF programs written in C into Rust with a language model, rejects translations that use unsafe escapes, and proves each translation equivalent to the original; it managed 109 of 115 production programs and found nine bugs that the eBPF verifier had accepted, two of which leaked kernel addresses. What is open is how a kernel whose own isolation is a language should accept code from outside: by verifying it, as Sieve does, by compiling it, as Rex does, or by both, and what the TCB of each choice is.

## 13.10 Toward a reusable API

The chapter added OS-7 (`lib/os7.js`) and its systems (`lib/programs-13.js`). Chapter 14 replaces running components, and state spill decides how hard that is.

```js
parse(src) → [process]; check(processes)              // the process language, and its name check
compile(src, { arrangement: 'one' | 'many', checks, bug }) → { procs, modules: [{ names, text }] }
new Monolingual(src, { arrangement, checks, bug, engine })   // OS-7 ('one'), or an instance per process ('many')
kernel.run(schedule, { trace }) → { output, counters: { steps, crossings }, failures }
kernel.restart(name)                                   // clear a process's region, as after a crash
tcb(arrangement, files) → [{ part, lines }]            // the trusted lines of code, counted from the sources
regionOf(pid), KERNEL, REGION                          // the layout of the one memory
```

Two properties hold, and the check script tests both: every system prints the same output in both arrangements and on both engines, apart from what the compiler bug changes; and an instance per process makes exactly $2n$ more crossings than OS-7 for $n$ messages.

## Key points

- A language-based operating system protects programs from each other with the language they are written in, enforced by its compiler, loader and run-time system, and its programs usually share a single address space.
- Type-based isolation needs no forged references, bounds checks on every index the compiler cannot prove in range, and names resolved only within the program that declares them.
- Oberon and Inferno ran without hardware protection because one safe language made it redundant; Singularity's software-isolated processes made the same choice for hostile programs, with sealed processes, no shared writable memory and ownership transfer of message data.
- The trusted computing base is the code whose bugs can break protection; a language-based system adds its compiler and run-time system to it.
- Rust kernels made the approach practical: Tock separates trusted and untrusted kernel components by language, RedLeaf isolates domains without address spaces, Theseus structures a kernel around intralingual design and avoiding state spill, and Asterinas's framekernel confines unsafe code to a small framework.
- State spill, one component holding state on another's behalf, is what makes a component impossible to restart or replace without its clients noticing.
- OS-7 replaced 40 of the pipeline's 47 crossings with about 1,500 steps of bounds checks and in-module kernel code, and more than doubled its trusted code, from 354 to 766 lines.
- One wrong comparison in OS-7's compiler let one process read another's secret, while with an instance per process the same compiler could harm only the process it compiled.

## Further reading

- [Hunt and Larus, 2007](lab:demo?id=hunt07): Singularity; software-isolated processes, the exchange heap, and the measured cost of hardware isolation.
- [Wirth and Gutknecht, Project Oberon](lab:demo?id=oberon): a whole system and its compiler in one language, small enough to read in full.
- [Dorward et al., 1997](lab:demo?id=inferno97): Inferno; a portable, language-based system built around namespaces.
- [Levy et al., 2017](lab:demo?id=tock17): Tock; language isolation for the kernel's components and hardware isolation for applications, with grants.
- [Boos et al., 2020](lab:demo?id=theseus20): Theseus; intralingual design and state spill, with fault-recovery measurements.
- [Narayanan et al., 2020](lab:demo?id=redleaf20): RedLeaf; isolation domains in Rust and their recovery.
- [Peng et al., 2025](lab:demo?id=asterinas25): Asterinas; the framekernel and a 14% memory-safety TCB.
- [Duffy, 2015](lab:demo?id=midori): the Midori series; what a decade of building on a safe language taught.
- [Chen et al., 2025](lab:demo?id=atmosphere25): Atmosphere; a Rust microkernel proved with Verus, and an honest list of what it still trusts.
