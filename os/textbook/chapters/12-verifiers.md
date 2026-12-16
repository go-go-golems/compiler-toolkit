# Verified in-kernel virtual machines

Chapter 11 ended with four ways to make an extension safe and a price list for each. Linux chose a combination: a small virtual instruction set, a checker that proves each program safe before the kernel accepts it, and a compiler that turns the accepted program into machine code. That combination, eBPF, now runs packet processing, tracing, security policy and scheduling inside the kernel of most of the world's servers. This chapter explains what eBPF's checker proves and how: it runs the program not on values but on descriptions of sets of values, intervals among them, and it must decide what to do where paths meet and where loops go round. It then builds OS-6 Sieve, a kernel whose verifier does the same for the book's WebAssembly and admits extensions into OS-4's message path, and shows a safe program that the verifier wrongly rejects and the change that admits it. Afterwards you will be able to read a verifier's rejection and say whether the program was unsafe or the verifier was imprecise, and which of the two to change.

## 12.1 eBPF: a virtual machine inside the kernel

eBPF (§2.2), "extended BPF", is the virtual machine inside the Linux kernel that runs programs loaded by users at points the kernel defines; its instruction set is an IETF standard ([RFC 9669](lab:demo?id=rfc9669), October 2024). It grew from the BSD Packet Filter of Chapter 11 but is a different machine. Chapter 2 showed its eleven 64-bit registers, `r0` to `r10`. An instruction is 64 bits: an 8-bit opcode, two 4-bit register numbers, a 16-bit offset and a 32-bit immediate. Its call instruction names a kernel function by a fixed number, a function of the program itself, or a kernel function by its identifier in the kernel's type information (BTF).

A program reaches the kernel through four parts, and the rest of this chapter is about the second.

- A user process *loads* the program with the `bpf` system call, together with the maps it will use.
- The kernel's **verifier** checks it. A verifier is a program that proves, before the kernel admits a piece of code, that the code satisfies the kernel's safety policy on every input, by analysing the code without running it. A program the verifier rejects never runs, and the process gets the verifier's log instead.
- A **JIT compiler** ("just in time") translates the accepted program into the processor's own machine code at load time, so that it runs at the speed of compiled kernel code. Linux has one for each major architecture.
- The kernel *attaches* the program to a hook: the network driver's receive path (XDP), a function or tracepoint the program observes, a security check, or a scheduler's decision.

A **helper function** is one of the kernel functions an eBPF program is allowed to call, each with a declared type for every argument that the verifier checks at every call: look up a key, read the clock, send a packet. Helpers are the whole interface between a program and the kernel, so the verifier needs to understand each helper's contract, not the kernel. Newer functions offered the same way are called kfuncs.

An **eBPF map** is a kernel data structure, such as an array or a hash table, that eBPF programs read and write through helpers and that user processes read and write through the `bpf` system call. A program runs to completion on one event and keeps nothing between runs, so maps hold its state and carry its results to user space.

<!-- fig:12-verifiers/arch -->
```svg
<svg viewBox="0 0 680 378" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="150" y="18" class="lbl mut">Linux</text><text x="430" y="18" class="lbl mut">OS-6 Sieve</text><text x="16" y="68" class="b">loader</text><rect x="150" y="44" width="236" height="40" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="158" y="61">a user program calls</text><text x="158" y="75">bpf(BPF_PROG_LOAD)</text><rect x="430" y="44" width="236" height="40" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="438" y="68">Sieve.load(src)</text><line x1="268" y1="84" x2="268" y2="106" class="ink" stroke-width="1.2" marker-end="url(#ar)"/><line x1="548" y1="84" x2="548" y2="106" class="ink" stroke-width="1.2" marker-end="url(#ar)"/><text x="16" y="130" class="b acc">verifier</text><rect x="150" y="106" width="236" height="40" class="f-sel acc" stroke-width="1"/><text x="158" y="123" class="acc">CFG check, then every path; per</text><text x="158" y="137" class="acc">register: type, bounds, known bits</text><rect x="430" y="106" width="236" height="40" class="f-sel acc" stroke-width="1"/><text x="438" y="123" class="acc">verify(): an interval for every</text><text x="438" y="137" class="acc">local and operand-stack slot</text><line x1="268" y1="146" x2="268" y2="168" class="ink" stroke-width="1.2" marker-end="url(#ar)"/><line x1="548" y1="146" x2="548" y2="168" class="ink" stroke-width="1.2" marker-end="url(#ar)"/><text x="260" y="161" class="mut" text-anchor="end">rejected: a log; nothing runs</text><text x="16" y="192" class="b">JIT compiler</text><rect x="150" y="168" width="236" height="40" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="158" y="185">eBPF to x86-64, ARM64,</text><text x="158" y="199">RISC-V and others</text><rect x="430" y="168" width="236" height="40" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="438" y="185">the browser’s engine</text><text x="438" y="199">compiles the module</text><line x1="268" y1="208" x2="268" y2="230" class="ink" stroke-width="1.2" marker-end="url(#ar)"/><line x1="548" y1="208" x2="548" y2="230" class="ink" stroke-width="1.2" marker-end="url(#ar)"/><text x="16" y="254" class="b">hook</text><rect x="150" y="230" width="236" height="40" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="158" y="247">XDP in the driver, kprobes,</text><text x="158" y="261">tracepoints, LSM, sched_ext</text><rect x="430" y="230" width="236" height="40" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="438" y="247">the tap on OS-4’s message path</text><text x="438" y="261">(Chapter 11)</text><text x="16" y="316" class="b">state and services</text><rect x="150" y="296" width="114" height="46" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="158" y="314" class="b">helpers, kfuncs</text><text x="158" y="330" class="mut">by number or BTF id</text><rect x="272" y="296" width="114" height="46" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="280" y="314" class="b">maps</text><text x="280" y="330" class="mut">arrays, hash tables</text><rect x="430" y="296" width="114" height="46" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="438" y="314" class="b">helpers</text><text x="438" y="330" class="mut" font-size="9.5">map_get, map_add, emit</text><rect x="552" y="296" width="114" height="46" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="560" y="314" class="b">map</text><text x="560" y="330" class="mut">16 counters</text><line x1="268" y1="278" x2="268" y2="296" class="mut dash" stroke-width="1"/><line x1="548" y1="278" x2="548" y2="296" class="mut dash" stroke-width="1"/><text x="16" y="366" class="mut">A program reaches the kernel only through helpers and maps; user space reads the maps.</text></svg>
```

**Figure 12.1.** The parts of eBPF in Linux (left) and their counterparts in OS-6 Sieve, the system this chapter builds (right). A program goes from the loader through the verifier (red) and the JIT compiler to a hook; once attached it reaches the kernel only through helpers and maps. Sieve's JIT is the browser's engine, and its hook is the tap on OS-4's message path from Chapter 11.

Linux has hooks throughout. XDP programs drop or redirect packets in the driver before the kernel has allocated anything for them. Programs attached to kernel functions count events in maps that a user tool reads. sched_ext ([Linux documentation](lab:demo?id=schedext)) loads whole scheduling policies (Chapter 6), which compiler-toolkit's [apps/scx](lab:demo?id=ctkscx) compiles from JavaScript, and Xkernel (Chapter 11) writes its tuning policies in eBPF.

## 12.2 What a verifier must prove

The kernel cannot run an eBPF program to see whether it is safe; that would be running it. It must prove, from the program text alone, that no input makes the program misbehave. Linux's verifier works in two stages ([Linux documentation](lab:demo?id=kverifier)). The first checks the control-flow graph (Chapter 2): every instruction must be reachable, and every jump must land on an instruction. The second starts at the first instruction and simulates the program along every possible path, keeping for each register a description of what it may hold:

- a *type*: an ordinary number (`SCALAR_VALUE`), a pointer to the program's context, to its stack, to a packet, to a value in a map, or a pointer that may be null and must be tested before use;
- for numbers, *bounds*: the least and greatest value as an unsigned and as a signed number, for the full 64 bits and for the low 32;
- *known bits*: a pair of words, a value and a mask, in which a mask bit of 1 means the bit is unknown. A byte loaded from memory has 56 known zero bits.

A conditional jump teaches the verifier something on each path. After `if r1 > 8`, the register's unsigned minimum is 9 on the path where the test held, and its maximum is 8 on the other. This is how a program earns the right to use a value. The documentation's example adds 14 to a copy of a packet pointer, `r5 = r3 + 14`, and jumps out if `r5 > r4`, where `r4` holds the packet's end; on the path that continues, the verifier records that `r3` has 14 readable bytes ahead of it. It also refuses to let a program read a stack slot it has not written or a register it has not set, since either would leak what the kernel left there. The stack is 512 bytes, and `r10`, the frame pointer, cannot be written.

Simulating every path is exponential: 20 independent `if`s make a million paths. Linux *prunes*: it remembers states from which it has already verified the rest of the program, and stops following a new path whose state is contained in one of those, since whatever is safe from the larger state is safe from the smaller. It still gives up after analysing a million instructions ([Gershuni et al., 2019](lab:demo?id=prevail19)), rejecting the program as too complex however safe it is.

Sieve, this chapter's kernel, asks the same questions of a smaller machine. An extension is a WebAssembly module in a restricted dialect of the book's subset: one exported function, `run(len) → i32`, called once per message with the payload's length, whose result is the verdict, as in Chapter 11 (nonzero passes the message to the subscriber); imports only from Sieve's helpers; no globals, no `memory.grow`, no `unreachable` and no calls between functions. Every extension's memory is laid out the same way, and the kernel keeps its own data in it, as Linux keeps its data in the address space eBPF programs run in:

| region | addresses | what it holds | the extension may |
|---|---:|---|---|
| view | 0 … 127 | the current message, as Chapter 11's filters see it, zero-filled after the payload | read |
| kernel | 128 … 1023 | the views of the last seven messages, the kernel's ring | nothing |
| scratch | 1024 … 1535 | working memory, cleared before each run | read and write |

| helper | the verifier requires | effect |
|---|---|---|
| `map_get(key) → value` | nothing | the extension's map has 16 counters; a key outside 0…15 reads 0 |
| `map_add(key, delta)` | nothing | adds to a counter; a key outside 0…15 is ignored |
| `emit(ptr, n)` | `ptr … ptr + n − 1` inside scratch | copies `n` bytes to the subscriber |

The engine's bounds check protects the host from an extension, but not the kernel's ring: address 200 is inside the extension's memory, so the engine allows it. Sieve's verifier must therefore prove that every load reads the view or the scratch area and every store writes the scratch area; that every helper receives arguments it accepts; that every loop ends; and that nothing traps, so it rejects a division whose divisor may be zero.

## 12.3 Abstract interpretation

How can a program be run on every input at once? Not by enumerating inputs: a single 32-bit argument has four billion values. The answer is to run it on *descriptions* of values. A description such as "some number between 0 and 112" stands for many values at once, and an instruction applied to descriptions produces a description of every result it could have produced on the values described.

**Abstract interpretation** is the method of analysing a program by executing it on descriptions of sets of values, so that one abstract run accounts for every concrete run ([Møller and Schwartzbach](lab:demo?id=spa) give the theory). It rests on four definitions.

An **abstract domain** is a set of descriptions, each standing for a set of concrete values, with the operations below. Sieve's domain is the *intervals* $[lo, hi]$ of unsigned 32-bit numbers, $0 \le lo \le hi \le 2^{32} - 1$, plus a description ⊥ ("bottom") that stands for no value at all, the description of code that cannot be reached. Linux's verifier uses five domains at once for each register: four kinds of bounds, signed and unsigned for 64 and 32 bits, and the known bits.

Descriptions can be compared. $a \sqsubseteq b$, read "$a$ is contained in $b$", means that every value $a$ allows, $b$ allows too. ⊥ is contained in everything, and ⊤ ("top"), the interval $[0, 2^{32} - 1]$, contains everything and says nothing. A description lower in this order says more about the value.

Where two paths of a program meet, the analysis needs one description that covers whatever either path brought. **The join** of two descriptions, written ⊔, is the smallest description that covers both. For intervals, $[a, b] \sqcup [c, d] = [\min(a, c), \max(b, d)]$. *Smallest* is the point: ⊤ also covers both, but says nothing.

A **lattice** is a set of descriptions ordered by ⊑ in which every two elements have a join. Figure 12.2 draws the interval lattice for the values 0 to 3. An abstract domain is chosen to be a lattice so that the analysis can join at every meeting point.

<!-- fig:12-verifiers/lattice -->
```svg
<svg viewBox="0 0 680 310" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="16" y="18" class="lbl mut">intervals over 0…3, ordered by containment</text><line x1="112" y1="226" x2="158" y2="194" class="acc" stroke-width="1.6"/><line x1="158" y1="174" x2="204" y2="142" class="acc" stroke-width="1.6"/><line x1="204" y1="122" x2="250" y2="90" class="acc" stroke-width="1.6"/><line x1="204" y1="226" x2="158" y2="194" class="mut" stroke-width="0.8"/><line x1="204" y1="226" x2="250" y2="194" class="mut" stroke-width="0.8"/><line x1="250" y1="174" x2="204" y2="142" class="mut" stroke-width="0.8"/><line x1="250" y1="174" x2="296" y2="142" class="mut" stroke-width="0.8"/><line x1="296" y1="122" x2="250" y2="90" class="acc" stroke-width="1.6"/><line x1="296" y1="226" x2="250" y2="194" class="mut" stroke-width="0.8"/><line x1="296" y1="226" x2="342" y2="194" class="mut" stroke-width="0.8"/><line x1="342" y1="174" x2="296" y2="142" class="acc" stroke-width="1.6"/><line x1="388" y1="226" x2="342" y2="194" class="mut" stroke-width="0.8"/><line x1="250" y1="278" x2="112" y2="246" class="hair" stroke-width="0.8"/><line x1="250" y1="278" x2="204" y2="246" class="hair" stroke-width="0.8"/><line x1="250" y1="278" x2="296" y2="246" class="hair" stroke-width="0.8"/><line x1="250" y1="278" x2="388" y2="246" class="hair" stroke-width="0.8"/><rect x="86" y="226" width="52" height="20" class="f-sel acc" stroke-width="1"/><text x="112" y="240" class="acc" text-anchor="middle" font-family="ui-monospace, Menlo, Consolas, monospace">[0, 0]</text><rect x="178" y="226" width="52" height="20" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="204" y="240" text-anchor="middle" font-family="ui-monospace, Menlo, Consolas, monospace">[1, 1]</text><rect x="270" y="226" width="52" height="20" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="296" y="240" text-anchor="middle" font-family="ui-monospace, Menlo, Consolas, monospace">[2, 2]</text><rect x="362" y="226" width="52" height="20" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="388" y="240" text-anchor="middle" font-family="ui-monospace, Menlo, Consolas, monospace">[3, 3]</text><rect x="132" y="174" width="52" height="20" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="158" y="188" text-anchor="middle" font-family="ui-monospace, Menlo, Consolas, monospace">[0, 1]</text><rect x="224" y="174" width="52" height="20" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="250" y="188" text-anchor="middle" font-family="ui-monospace, Menlo, Consolas, monospace">[1, 2]</text><rect x="316" y="174" width="52" height="20" class="f-sel acc" stroke-width="1"/><text x="342" y="188" class="acc" text-anchor="middle" font-family="ui-monospace, Menlo, Consolas, monospace">[2, 3]</text><rect x="178" y="122" width="52" height="20" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="204" y="136" text-anchor="middle" font-family="ui-monospace, Menlo, Consolas, monospace">[0, 2]</text><rect x="270" y="122" width="52" height="20" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="296" y="136" text-anchor="middle" font-family="ui-monospace, Menlo, Consolas, monospace">[1, 3]</text><rect x="224" y="70" width="52" height="20" class="f-sel acc" stroke-width="1"/><text x="250" y="84" class="acc" text-anchor="middle" font-family="ui-monospace, Menlo, Consolas, monospace">[0, 3]</text><rect x="224" y="278" width="52" height="20" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="250" y="292" text-anchor="middle">⊥</text><text x="284" y="84" class="mut">top: any value</text><text x="284" y="292" class="mut">bottom: no value, unreachable</text><text x="470" y="50">a ⊑ b: a is contained in b</text><text x="470" y="72">join a ⊔ b: the smallest interval</text><text x="470" y="88">that covers both</text><text x="470" y="116" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace">[0, 0] ⊔ [2, 3] = [0, 3]</text><text x="470" y="136" class="mut">it also contains 1, which</text><text x="470" y="152" class="mut">neither input does</text><text x="470" y="186" class="mut">over 32-bit values the same</text><text x="470" y="202" class="mut">picture has 2³² rows</text></svg>
```

**Figure 12.2.** The interval lattice for the values 0 to 3: every interval, ordered by containment from ⊥ at the bottom to $[0, 3]$ at the top, with an edge from each interval to those just above it. In red, the join of $[0, 0]$ and $[2, 3]$: the smallest interval that covers both is $[0, 3]$, which also contains 1, a value neither input had. A join is where an analysis loses information.

A **transfer function** is the abstract counterpart of one instruction: it maps the descriptions of the instruction's inputs to a description of its results, and it must cover every result the instruction can produce on any values the inputs describe. Here are three of Sieve's, from `lib/os6.js`, written for unsigned 32-bit values, which wrap around at $2^{32}$:

```js
case 'i32.add': { const lo = a.lo + b.lo, hi = a.hi + b.hi;          // W = 2^32, U = 2^32 − 1
  return hi <= U ? iv(lo, hi) : lo > U ? iv(lo - W, hi - W) : TOP; }  // every sum wraps, or none, or some: then any value
case 'i32.sub': { const lo = a.lo - b.hi, hi = a.hi - b.lo;
  return lo >= 0 ? iv(lo, hi) : hi < 0 ? iv(lo + W, hi + W) : TOP; }
case 'i32.and': return both ? K(a.lo & b.lo) : iv(0, Math.min(a.hi, b.hi));   // x & y is at most min(x, y)
```

The subtraction is where intuition fails. Subtract $[4, 4]$ from $[0, 112]$: when the first value is 4 the result is 0, and when it is 3 the result is $3 - 4$, which in 32-bit unsigned arithmetic wraps around to $2^{32} - 1$. The only interval containing both 0 and $2^{32} - 1$ is ⊤, so the transfer function returns ⊤. §12.5 shows the program this protects against.

Comparisons follow the same pattern: `i32.lt_u` of $[0, 3]$ and $[4, 4]$ is certainly 1, and of $[0, 9]$ and $[4, 4]$ it is $[0, 1]$. A signed comparison such as `i32.lt_s` reads the same bits as signed numbers, so Sieve evaluates and narrows it only when both intervals lie below $2^{31}$, where signed and unsigned order agree; otherwise its result is $[0, 1]$ and it narrows nothing.

**Interval analysis** is abstract interpretation in the interval domain. Sieve's verifier walks the extension's code once from the start, the way validation does (§1.5), carrying for every local and every operand-stack slot an interval, and applying the transfer function of each instruction. Here is the simplest extension, `count`, which counts messages by sender in the map:

```wat
i32.const 0
i32.load
i32.const 15
i32.and
i32.const 1
call $map_add
i32.const 1
```

The verifier starts with `$len` in $[0, 112]$, the range the kernel promises. `i32.const 0` pushes the interval $[0, 0]$. `i32.load` takes it as an address and checks the access: four bytes at $0 \ldots 3$ lie in the view, so the load is allowed, and the loaded value is ⊤, because the verifier does not track memory contents. `i32.and` with $[15, 15]$ gives $[0, 15]$. The call of `map_add` needs nothing of its arguments, and the function returns $[1, 1]$. Eight instructions analysed, counting the function's final `end`: accepted.

A branch is where the analysis does two things. At an `if` or a `br_if`, the condition is usually the result of a comparison computed just before, and on each of the two paths the comparison's outcome is known, so the verifier narrows the intervals of the locals the comparison read, as Linux narrows a register's bounds. At the end of a `block` or an `if`, where paths meet again, the verifier joins the states that arrive, local by local and slot by slot. Sieve joins at every meeting point and keeps one state per instruction; Linux keeps the paths apart and prunes. Joining is cheaper, and it loses facts: after `if c then x := 0 else x := 8`, Sieve knows only that `x` is in $[0, 8]$, not that it is 0 or 8 according to `c`.

> **Try it.** Open [the verifier](lab:sketch?id=12-verifiers/verifier&program=count&step=2). It is paused before `i32.load`, with $[0, 0]$ on the stack. Step once and watch the loaded value become ⊤; step twice more and see `i32.and` turn it into $[0, 15]$. Then set `program` to `echo` and step to the end: every store goes to $1024 \ldots 1031$, inside the scratch area, and `emit(1024, 8)` is accepted.

## 12.4 Loops: following each iteration, or widening

A loop is a meeting point of a special kind: the start of the loop body is reached from before the loop and from the end of every iteration. The verifier needs a description of the state there that holds on every iteration, and that is circular, because the state at the end of an iteration depends on the state at its start. There are two ways out.

The first is to stop treating the loop specially and follow it one iteration at a time, as Linux has since kernel 5.3 ([eBPF Docs](lab:demo?id=ebpfloops)). Sieve does this by default. It analyses the body with the state on entry, takes the state that the back edge carries to the loop's start, and analyses the body again with that state, as many times as some path still goes round. The loop is proven to end when no path goes round: the state carried by the back edge is ⊥. Here is `sum`, which adds up the payload's bytes:

```wat
block $done
  loop $next
    local.get $i
    local.get $len
    i32.ge_u
    br_if $done
    local.get $s
    local.get $i
    i32.load8_u offset=16
    i32.add
    local.set $s
    local.get $i
    i32.const 1
    i32.add
    local.set $i
    br $next
  end
end
i32.const 0
local.get $s
call $map_add
i32.const 1
```

On the first pass `$i` is $[0, 0]$ and `$len` is $[0, 112]$. The `br_if` leaves the loop on the path where $i \ge len$, which narrows `$len` to $[0, 0]$ there; on the path that stays, $i < len$, so `$len` becomes $[1, 112]$. The load reads $16 + 0$: in the view. The back edge carries `$i` = $[1, 1]$ and `$len` = $[1, 112]$. On the second pass the path that stays has `$len` in $[2, 112]$, and so on. On the 113th pass `$i` is $[112, 112]$, the test $i \ge len$ is certainly true, no path goes round, and the analysis ends: 113 iterations followed, 1,580 instructions analysed (counting the five after the loop and the function's end), the loop proven to end after at most 112 iterations, and every load proven to lie in $16 \ldots 127$.

This works because the bound is in the facts. A loop whose state at the start of an iteration is contained in its state at the start of an earlier one would repeat forever in the analysis, so Sieve rejects it as possibly endless; the one-instruction loop `spin` is rejected after 2 instructions. The cost is that the analysis is as long as the loop. Here is `count-to-n`, the body of `long` with $n = 100{,}000$:

```wat
loop $next
  local.get $i
  i32.const 1
  i32.add
  local.tee $i
  i32.const 100000
  i32.lt_u
  br_if $next
end
local.get $i
```

Each iteration analyses the seven instructions from `local.get $i` to `br_if $next`; outside them are the `loop`, its `end`, the final `local.get $i` and the function's `end`. So the loop costs exactly $7n + 4$ instructions to analyse, and Sieve's budget of 100,000, a tenth of Linux's million, rejects it from $n = 14{,}286$. Linux added `bpf_loop` in 5.17, a helper that runs a callback up to $2^{23}$ times so that the verifier checks the callback once, and in 6.4 iterators whose loops the verifier checks with two states instead of one per iteration.

The second way out is the textbook one: join the state from the back edge into the state at the loop's start, analyse the body again with the joined state, and repeat until nothing changes. The result is a *fixpoint*: a description that the body maps into itself, so it holds on every iteration however many there are. Over intervals the repetition may take very long: for `sum`, `$i` at the loop's start goes $[0, 0]$, $[0, 1]$, $[0, 2]$, and so on, one value per pass, and over 32-bit values nothing but the program bounds the number of passes below $2^{32}$.

**Widening**, written ∇, is an operator that replaces the join at a loop's start after a few passes, guaranteeing that the repetition stops, by moving any bound that is still changing straight to its limit. Sieve joins once and widens on the next pass: a lower bound that fell goes to 0, an upper bound that rose goes to $2^{32} - 1$. For `sum`, `$i` and `$s` become ⊤ at the loop's start. That looks like a disaster, but the guard repairs it: inside the body `$i` is again narrowed by $i < len \le 112$ to $[0, 111]$, so the load still reads $16 \ldots 127$, and the next pass changes nothing.

<!-- walk:12-verifiers/widen -->

**Walkthrough 12.1.** The loop of `sum` analysed with joins and widening, from `lib/os6.js` with `loops: 'widen'`. Each frame shows the facts before the marked instruction; red marks a fact a join or the widening just changed.

Three passes and 50 instructions analysed, against 113 iterations and 1,580. For the counting loop the difference is everything: 25 instructions for any $n$ of 3 or more, against $7n + 4$. Below 3 it is less: for $n = 1$ the loop never goes round, one pass of 11, and for $n = 2$ the first join is already a fixpoint, two passes of 18; from $n = 3$ it is always a join, a widening and the pass that confirms the fixpoint.

<!-- fig:12-verifiers/loops -->
```svg
<svg viewBox="0 0 680 252" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="76" y="18" class="lbl mut">instructions analysed, against the loop bound n</text><line x1="72" y1="210" x2="456" y2="210" class="hair" stroke-width="1"/><text x="68" y="214" class="mut" text-anchor="end">0</text><line x1="72" y1="150" x2="456" y2="150" class="hair" stroke-width="1"/><text x="68" y="154" class="mut" text-anchor="end">40,000</text><line x1="72" y1="90" x2="456" y2="90" class="hair" stroke-width="1"/><text x="68" y="94" class="mut" text-anchor="end">80,000</text><line x1="72" y1="30" x2="456" y2="30" class="hair" stroke-width="1"/><text x="68" y="34" class="mut" text-anchor="end">120,000</text><line x1="76" y1="60" x2="456" y2="60" class="acc dash" stroke-width="1"/><text x="82" y="54" class="acc">budget: 100,000 instructions</text><line x1="415.3" y1="30" x2="415.3" y2="210" class="mut dot" stroke-width="1"/><text x="411.3" y="32" class="mut" text-anchor="end">n = 14,286: rejected</text><polyline points="76,210 76.2,209.9 78.4,208.9 99.8,199.5 123.5,189 171,168 218.5,147 266,126 313.5,105 361,84 408.5,63 415.3,60" fill="none" class="ink" stroke-width="1.2"/><circle cx="76" cy="210" r="2.6" class="f-ink"/><circle cx="76" cy="210" r="2.6" class="f-acc"/><circle cx="76.2" cy="209.9" r="2.6" class="f-ink"/><circle cx="76.2" cy="210" r="2.6" class="f-acc"/><circle cx="78.4" cy="208.9" r="2.6" class="f-ink"/><circle cx="78.4" cy="210" r="2.6" class="f-acc"/><circle cx="99.8" cy="199.5" r="2.6" class="f-ink"/><circle cx="99.8" cy="210" r="2.6" class="f-acc"/><circle cx="123.5" cy="189" r="2.6" class="f-ink"/><circle cx="123.5" cy="210" r="2.6" class="f-acc"/><circle cx="171" cy="168" r="2.6" class="f-ink"/><circle cx="171" cy="210" r="2.6" class="f-acc"/><circle cx="218.5" cy="147" r="2.6" class="f-ink"/><circle cx="218.5" cy="210" r="2.6" class="f-acc"/><circle cx="266" cy="126" r="2.6" class="f-ink"/><circle cx="266" cy="210" r="2.6" class="f-acc"/><circle cx="313.5" cy="105" r="2.6" class="f-ink"/><circle cx="313.5" cy="210" r="2.6" class="f-acc"/><circle cx="361" cy="84" r="2.6" class="f-ink"/><circle cx="361" cy="210" r="2.6" class="f-acc"/><circle cx="408.5" cy="63" r="2.6" class="f-ink"/><circle cx="408.5" cy="210" r="2.6" class="f-acc"/><circle cx="415.3" cy="60" r="2.6" class="f-ink"/><circle cx="415.3" cy="210" r="2.6" class="f-acc"/><text x="76" y="226" class="mut" text-anchor="middle">0</text><text x="171" y="226" class="mut" text-anchor="middle">4,000</text><text x="266" y="226" class="mut" text-anchor="middle">8,000</text><text x="361" y="226" class="mut" text-anchor="middle">12,000</text><text x="456" y="226" class="mut" text-anchor="middle">16,000</text><text x="456" y="242" class="mut" text-anchor="end">n, the loop’s bound</text><text x="185.3" y="132">unroll: 7n + 4</text><text x="185.3" y="196.5" class="acc">widen: 25 for every n ≥ 3</text><text x="540" y="46" class="mut" text-anchor="end">n</text><text x="610" y="46" class="mut" text-anchor="end">unroll</text><text x="660" y="46" class="mut" text-anchor="end">widen</text><text x="540" y="64" text-anchor="end">1</text><text x="610" y="64" text-anchor="end">11</text><text x="660" y="64" class="acc" text-anchor="end">11</text><text x="540" y="81" text-anchor="end">10</text><text x="610" y="81" text-anchor="end">74</text><text x="660" y="81" class="acc" text-anchor="end">25</text><text x="540" y="98" text-anchor="end">100</text><text x="610" y="98" text-anchor="end">704</text><text x="660" y="98" class="acc" text-anchor="end">25</text><text x="540" y="115" text-anchor="end">1,000</text><text x="610" y="115" text-anchor="end">7,004</text><text x="660" y="115" class="acc" text-anchor="end">25</text><text x="540" y="132" text-anchor="end">10,000</text><text x="610" y="132" text-anchor="end">70,004</text><text x="660" y="132" class="acc" text-anchor="end">25</text><text x="540" y="149" text-anchor="end">14,285</text><text x="610" y="149" text-anchor="end">99,999</text><text x="660" y="149" class="acc" text-anchor="end">25</text></svg>
```

**Figure 12.3.** The verifier's work on a loop that counts to $n$, against $n$: following each iteration (black) costs $7n + 4$ instructions and meets the budget of 100,000 at $n = 14{,}286$; joining and widening (red) costs 25 for every $n \ge 3$.

What widening does not give is a proof that the loop ends. The fixpoint says what holds on every iteration; it says nothing about how many there are. `spin` passes the widening analysis, because its one instruction is harmless however often it runs. This is a known limitation of the approach, not of Sieve: PREVAIL, the abstract interpreter for eBPF that §12.6 describes, verifies the safety of programs with loops but not their termination. A kernel that analyses loops this way must bound them some other way. When Sieve runs with `loops: 'widen'`, it admits an extension whose loops it could not bound only with a run-time limit, fuel (Chapter 6): after 100,000 steps on one message the kernel cancels the extension.

> **Try it.** Open [the verifier on sum](lab:sketch?id=12-verifiers/verifier&program=sum&links=on&loops=unroll&rate=30) and play it: the loop's head comes round 113 times, each time with `$len` one larger at its lower end. Switch `loops` to `widen` and step through the three passes, watching `$i` at the head go to ⊤ and come back to $[0, 111]$ inside the body. Then choose `spin` under each strategy.

## 12.5 Soundness and precision

Two properties describe how good a verifier is, and they pull in opposite directions.

**Soundness** is the property that a verifier accepts no program that can violate the policy on some input. For an abstract interpreter it follows from one requirement on every transfer function: for all values in the input descriptions, the concrete result lies in the output description. A transfer function that misses one result can let a program through whose actual values escape the verifier's intervals, and with them its memory accesses. An unsound verifier is worse than none, because the kernel trusts what it accepts.

**Precision** is the extent to which a verifier accepts the safe programs: a more precise verifier rejects fewer programs that could never violate the policy. Precision costs work and code. Joining loses it, as §12.3 showed; intervals lose it whenever safety depends on a relation between two values; widening loses it at every loop. Every verifier rejects some safe programs, because deciding exactly which programs are safe is impossible in general, so the question is only which ones.

Two programs from `lib/programs-12.js` make the distinction concrete. Both read a 4-byte word from the payload at an offset given by the payload's first byte, and both test first that the word fits.

```wat
;; word: test off + 4 <= 112           ;; wrap: test off <= len − 4
i32.const 16                           i32.const 16
i32.load8_u                            i32.load8_u
local.set $off                         local.set $off
local.get $off                         local.get $off
i32.const 4                            local.get $len
i32.add                                i32.const 4
i32.const 112                          i32.sub
i32.le_u                               i32.le_u
if (result i32)                        if
  local.get $off                         i32.const 0
  i32.load offset=16                     local.get $off
  …                                      i32.load offset=16
                                         call $map_add
```

`wrap` is unsafe. When the payload is shorter than 4 bytes, $len - 4$ wraps around to a number above four billion, the test passes for every offset, and the load reads beyond the view. The verifier sees this without running anything: the subtraction's transfer function returns ⊤, the comparison narrows nothing, `$off` stays $[0, 255]$, and the load at $16 + [0, 255]$ may touch $16 \ldots 274$, outside the view. Rejected. To see what the verifier prevented, Sieve can load an extension unchecked. Run that way on OS-4's bus, `wrap` meets one crafted message, a two-byte console write from a client named `attacker` whose first byte is 128, and it reads the four bytes at 144: the start of the payload of the oldest message in the kernel's ring, `cat motd`'s request for the file `motd`. It adds them to its map as the number 1,685,352,301, `motd` in little-endian bytes. One process has read another's message.

`word` is safe: $off + 4 \le 112$ means the load reads at most $16 + 108 + 3 = 127$. Sieve as described so far rejects it anyway, at the same load. The comparison's left operand is $off + 4$, a value on the stack, not the local `$off`, and the verifier narrows only the locals that a comparison reads directly. It learns that $off + 4 \le 112$ and forgets it at once. The program is fine; the verifier is imprecise.

<!-- fig:12-verifiers/word -->
```svg
<svg viewBox="0 0 680 359" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="16" y="18" class="lbl mut">word: before each instruction</text><text x="250" y="18" class="lbl mut">without links</text><text x="250" y="34" class="mut">$off</text><text x="350" y="34" class="mut">top of stack</text><text x="470" y="18" class="lbl mut">with links (the fix)</text><text x="470" y="34" class="mut">$off</text><text x="570" y="34" class="mut">top of stack</text><text x="16" y="50" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace"> 0</text><text x="40" y="50" font-family="ui-monospace, Menlo, Consolas, monospace">i32.const 16</text><text x="250" y="50" font-family="ui-monospace, Menlo, Consolas, monospace">0</text><text x="470" y="50" font-family="ui-monospace, Menlo, Consolas, monospace">0</text><text x="16" y="67" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace"> 1</text><text x="40" y="67" font-family="ui-monospace, Menlo, Consolas, monospace">i32.load8_u</text><text x="250" y="67" font-family="ui-monospace, Menlo, Consolas, monospace">0</text><text x="350" y="67" font-family="ui-monospace, Menlo, Consolas, monospace">16</text><text x="470" y="67" font-family="ui-monospace, Menlo, Consolas, monospace">0</text><text x="570" y="67" font-family="ui-monospace, Menlo, Consolas, monospace">16</text><text x="16" y="84" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace"> 2</text><text x="40" y="84" font-family="ui-monospace, Menlo, Consolas, monospace">local.set $off</text><text x="250" y="84" font-family="ui-monospace, Menlo, Consolas, monospace">0</text><text x="350" y="84" font-family="ui-monospace, Menlo, Consolas, monospace">[0, 255]</text><text x="470" y="84" font-family="ui-monospace, Menlo, Consolas, monospace">0</text><text x="570" y="84" font-family="ui-monospace, Menlo, Consolas, monospace">[0, 255]</text><text x="16" y="101" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace"> 3</text><text x="40" y="101" font-family="ui-monospace, Menlo, Consolas, monospace">local.get $off</text><text x="250" y="101" font-family="ui-monospace, Menlo, Consolas, monospace">[0, 255]</text><text x="470" y="101" font-family="ui-monospace, Menlo, Consolas, monospace">[0, 255]</text><text x="16" y="118" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace"> 4</text><text x="40" y="118" font-family="ui-monospace, Menlo, Consolas, monospace">i32.const 4</text><text x="250" y="118" font-family="ui-monospace, Menlo, Consolas, monospace">[0, 255]</text><text x="350" y="118" font-family="ui-monospace, Menlo, Consolas, monospace">[0, 255] = $off</text><text x="470" y="118" font-family="ui-monospace, Menlo, Consolas, monospace">[0, 255]</text><text x="570" y="118" font-family="ui-monospace, Menlo, Consolas, monospace">[0, 255] = $off</text><text x="16" y="135" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace"> 5</text><text x="40" y="135" font-family="ui-monospace, Menlo, Consolas, monospace">i32.add</text><text x="250" y="135" font-family="ui-monospace, Menlo, Consolas, monospace">[0, 255]</text><text x="350" y="135" font-family="ui-monospace, Menlo, Consolas, monospace">4</text><text x="470" y="135" font-family="ui-monospace, Menlo, Consolas, monospace">[0, 255]</text><text x="570" y="135" font-family="ui-monospace, Menlo, Consolas, monospace">4</text><text x="16" y="152" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace"> 6</text><text x="40" y="152" font-family="ui-monospace, Menlo, Consolas, monospace">i32.const 112</text><text x="250" y="152" font-family="ui-monospace, Menlo, Consolas, monospace">[0, 255]</text><text x="350" y="152" font-family="ui-monospace, Menlo, Consolas, monospace">[4, 259]</text><text x="470" y="152" font-family="ui-monospace, Menlo, Consolas, monospace">[0, 255]</text><text x="570" y="152" font-family="ui-monospace, Menlo, Consolas, monospace">[4, 259] = $off + 4</text><text x="16" y="169" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace"> 7</text><text x="40" y="169" font-family="ui-monospace, Menlo, Consolas, monospace">i32.le_u</text><text x="250" y="169" font-family="ui-monospace, Menlo, Consolas, monospace">[0, 255]</text><text x="350" y="169" font-family="ui-monospace, Menlo, Consolas, monospace">112</text><text x="470" y="169" font-family="ui-monospace, Menlo, Consolas, monospace">[0, 255]</text><text x="570" y="169" font-family="ui-monospace, Menlo, Consolas, monospace">112</text><text x="16" y="186" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace"> 8</text><text x="40" y="186" font-family="ui-monospace, Menlo, Consolas, monospace">if (result i32)</text><text x="250" y="186" font-family="ui-monospace, Menlo, Consolas, monospace">[0, 255]</text><text x="350" y="186" font-family="ui-monospace, Menlo, Consolas, monospace">[0, 1]</text><text x="470" y="186" font-family="ui-monospace, Menlo, Consolas, monospace">[0, 255]</text><text x="570" y="186" font-family="ui-monospace, Menlo, Consolas, monospace">[0, 1]</text><text x="16" y="203" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace"> 9</text><text x="40" y="203" font-family="ui-monospace, Menlo, Consolas, monospace">local.get $off</text><text x="250" y="203" font-family="ui-monospace, Menlo, Consolas, monospace">[0, 255]</text><text x="470" y="203" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace">[0, 108]</text><text x="16" y="220" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">10</text><text x="40" y="220" font-family="ui-monospace, Menlo, Consolas, monospace">i32.load offset=16</text><rect x="244" y="208" width="210" height="17" class="f-sel acc" stroke-width="1"/><text x="250" y="220" class="acc">rejected: load at 16…274</text><text x="470" y="220" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace">[0, 108]</text><text x="570" y="220" font-family="ui-monospace, Menlo, Consolas, monospace">[0, 108] = $off</text><text x="16" y="237" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">11</text><text x="40" y="237" font-family="ui-monospace, Menlo, Consolas, monospace">i32.const 0</text><text x="250" y="237" class="mut"></text><text x="470" y="237" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace">[0, 108]</text><text x="570" y="237" font-family="ui-monospace, Menlo, Consolas, monospace">⊤</text><text x="16" y="254" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">12</text><text x="40" y="254" font-family="ui-monospace, Menlo, Consolas, monospace">i32.ne</text><text x="250" y="254" class="mut"></text><text x="470" y="254" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace">[0, 108]</text><text x="570" y="254" font-family="ui-monospace, Menlo, Consolas, monospace">0</text><text x="16" y="271" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">13</text><text x="40" y="271" font-family="ui-monospace, Menlo, Consolas, monospace">else</text><text x="250" y="271" class="mut"></text><text x="470" y="271" font-family="ui-monospace, Menlo, Consolas, monospace">[0, 108]</text><text x="570" y="271" font-family="ui-monospace, Menlo, Consolas, monospace">[0, 1]</text><text x="16" y="288" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">14</text><text x="40" y="288" font-family="ui-monospace, Menlo, Consolas, monospace">i32.const 0</text><text x="250" y="288" class="mut"></text><text x="470" y="288" font-family="ui-monospace, Menlo, Consolas, monospace">[109, 255]</text><text x="16" y="305" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">15</text><text x="40" y="305" font-family="ui-monospace, Menlo, Consolas, monospace">end</text><text x="250" y="305" class="mut"></text><text x="470" y="305" font-family="ui-monospace, Menlo, Consolas, monospace">[0, 255]</text><text x="570" y="305" font-family="ui-monospace, Menlo, Consolas, monospace">[0, 1]</text><text x="16" y="322" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">16</text><text x="40" y="322" font-family="ui-monospace, Menlo, Consolas, monospace">end (function)</text><text x="250" y="322" class="mut"></text><text x="470" y="322" font-family="ui-monospace, Menlo, Consolas, monospace">[0, 255]</text><text x="570" y="322" font-family="ui-monospace, Menlo, Consolas, monospace">[0, 1]</text><text x="16" y="347" class="mut">without links: rejected at pc 10 after 11 instructions; with links: accepted after 17, result [0, 1]</text></svg>
```

**Figure 12.4.** The verifier on `word`, before each instruction: the interval of `$off` and the top of the operand stack. Left: without links, the comparison at 7 narrows nothing, and the load at 10 is rejected (red). Right: with links, the value $off + 4$ remembers that it is `$off` plus 4, so the comparison narrows `$off` itself to $[0, 108]$ (red), and the load reads at most byte 127.

The fix is to remember a relation the interval domain cannot express. Each value on the stack carries *links*: "this value equals local $x$ plus $d$." `local.get` creates a link with $d = 0$, `local.tee` adds one, and writing a local deletes every link to it. Adding or subtracting a constant keeps the links, with $d$ adjusted, provided no value in the interval can wrap around; these are the lines in `lib/os6.js`:

```js
if (links && (op === 'i32.add' || op === 'i32.sub')) {
  const [x, c, sign] = isConst(b.v) ? [a, b.v.lo, op === 'i32.add' ? 1 : -1] : op === 'i32.add' && isConst(a.v) ? [b, a.v.lo, 1] : [null];
  if (x && v !== TOP && (sign > 0 ? x.v.hi + c <= U : x.v.lo - c >= 0)) lk = x.links.map(({ l, d }) => ({ l, d: d + sign * c }));
}
```

At a branch the rule runs backwards: if the value is local $x$ plus $d$ and the branch learns that the value is at most $c$, it learns that $x$ is at most $c - d$. Here $off + 4 \le 112$ gives $off \le 108$. This is the relation Linux records for packet pointers, `r5 = r3 + 14`, and for the same reason: programs compute an end and test the end, then use the start. With links, `word` is accepted, after 17 instructions instead of 11. `wrap` is still rejected, because $len - 4$ can wrap, so it gets no link.

| extension | what it does | without links | with links | widening |
|---|---|---|---|---|
| `count` | counts messages by sender | accepted, 8 | accepted, 8 | accepted, 8 |
| `sum` | adds up the payload | accepted, 1,580 | accepted, 1,580 | accepted, 50; termination not proven |
| `word` | reads a word if it fits | **rejected**, 11 | accepted, 17 | accepted, 17 |
| `wrap` | the same, tested unsafely | rejected, 12 | rejected, 12 | rejected, 12 |
| `spin` | loops forever | rejected, 2 | rejected, 2 | accepted, 2; termination not proven |
| `long` | counts to 100,000 | rejected, 100,001 | rejected, 100,001 | accepted, 25; termination not proven |
| `echo` | emits 8 payload bytes | accepted, 13 | accepted, 13 | accepted, 13 |
| `flood` | emits $8 \cdot len$ bytes | rejected, 5 | rejected, 5 | rejected, 5 |

The numbers are instructions analysed. `flood` shows a helper's contract at work: `emit(1024, 8·len)` may copy up to 896 bytes from an area of 512, so the verifier refuses it at the call.

> **Careful.** A rejection is not always the program's fault, and the fix is not always in the verifier. Chapter 11's compiled filter for `byte[len - 1] == 10` is safe by construction, yet Sieve rejects it: its bounds check compares the index with the `len` field it loads from the view, and the verifier does not track memory contents, so the bound is ⊤. Changing the filter compiler to compare with the parameter `$len`, whose range the kernel promises, makes the same filter verifiable in 26 instructions. Rex's authors call the general problem the language-verifier gap (§12.7): code that is safe in the programmer's language but not in the verifier's terms.

> **Exercise.** Write an extension that is safe but that Sieve rejects even with links, because of a join: two paths that set `$off` to 0 and to 100 and later read at `$off` only on the path where it is 0. What does Sieve report, and why would Linux's verifier, which keeps paths apart, accept it? (The answer is the interval after the join, and the cost of not joining.)

## 12.6 Checking the checker

A kernel that trusts its verifier makes the verifier its most important code, and it has not always been right. Each transfer function that misses some results is a way for an unprivileged user to reach kernel memory.

The bug is easy to make. Replace Sieve's subtraction with one that subtracts the bounds pairwise and clamps at zero, $[\max(0, a.lo - b.lo), \max(0, a.hi - b.hi)]$, which is right whenever nothing wraps and looks right on paper. With it, $len - 4$ becomes $[0, 108]$, the comparison narrows `$off` to $[0, 108]$, and `wrap` is accepted after 16 instructions. On OS-4's bus it leaks `motd` exactly as the unchecked run did.

Hao Sun and Zhendong Su found a way to detect such bugs by testing ([Sun and Su, 2024](lab:demo?id=stateemb24)). Their observation is that a verifier's abstract state at each instruction is a claim about every execution, and an execution can contradict it. For a program the verifier accepts, they obtain concrete states and embed them into the program as checks that the verifier itself must then pass; a failure means the verifier's approximation missed a real state, a logic bug. In one month of testing Linux's verifier they found 15 previously unknown bugs, two of them exploitable by an ordinary user to gain the kernel's authority, a local privilege escalation. Sieve's check, `audit` in `lib/os6.js`, asks the same question directly, because the book owns both sides: it runs an accepted extension on the teaching machine and requires every value of every local and stack slot, before every instruction, to lie in the verifier's interval for that instruction, and every memory access to lie in an allowed region. On the 32 messages of the run, it makes 25,368 such comparisons for `count`, `sum`, `word` and `echo` and finds no violation. Against the broken subtraction, the attacker's message is enough: before instruction 7 the stack holds 4,294,967,294, which is $2 - 4$ wrapped around, and the verifier's interval for it is $[0, 108]$.

Testing finds bugs; it does not show their absence. Agni ([Vishwanathan et al., 2023](lab:demo?id=agni23)) checks the soundness of Linux's transfer functions for all inputs: it translates each function's C source into formulas for an SMT solver, a program that decides logical formulas over numbers and bits, and checks the definition of §12.5 in all five of the verifier's domains at once. Over 16 kernel versions, 4.14 to 5.19, it found every version unsound under the general specification and 27 previously unknown bugs, most demonstrated by a synthesised program of at most three instructions. This chapter's check script does a sampled version for Sieve: for every binary operation, thousands of random pairs of intervals and random values in them, requiring each concrete result to lie in the abstract one. It finds the broken subtraction at once.

The verifier is not the only part to trust. A JIT compiler that translates a verified program wrongly undoes the verification. Jitterbug ([Nelson et al., 2020](lab:demo?id=jitterbug20)) wrote a precise specification of what it means for a BPF JIT to be correct and verified JITs against it automatically, which found and fixed 16 previously unknown bugs in five deployed JITs and produced a new, verified JIT for 32-bit RISC-V that is now part of Linux.

Precision has its own research line. PREVAIL ([Gershuni et al., 2019](lab:demo?id=prevail19)) replaced path enumeration with abstract interpretation over *zones*, a relational domain that records facts of the form $x - y \le c$ for every pair of variables: the relation `word` needed, without links. On 192 programs from six projects, plain intervals failed to verify 64; zones failed on one. On a synthetic program PREVAIL's time grew linearly with the loop's iterations while Linux's verifier hit its complexity limit at 69.

## 12.7 Moving safety elsewhere

A verifier that rejects safe programs makes its users rewrite them. Rex ([Jia et al., 2025](lab:demo?id=rex25)) names this the language-verifier gap and closes it by not verifying: extensions are written in safe Rust against a safe kernel interface, so the Rust compiler establishes memory safety, and a small run-time mechanism handles what static analysis does badly, such as termination, stack depth and recovery from errors. The trust moves from the verifier to the Rust compiler, the position Chapter 11 found SPIN in.

KFlex ([Dwivedi, Iyer and Kashyap, 2024](lab:demo?id=kflex24)) splits the problem. The eBPF verifier still checks *kernel-interface compliance*: that the extension uses kernel objects only as permitted. The extension's own memory safety and termination are enforced at run time, with software fault isolation (Chapter 4) on accesses to an extension-owned heap and cancellation points that let the kernel stop a long-running extension. The verifier's range analysis removes about 76% of the inserted guards, the bounds checks it can prove unnecessary. Memcached offloaded this way reached 1.23 to 2.83 times the throughput of BMC, an earlier eBPF cache for it.

VEP ([Wu et al., 2025](lab:demo?id=vep25)) moves the proving out of the kernel: a verifier in user space checks annotated C, a compiler emits annotated bytecode, and a small checker in the kernel validates it, which is proof-carrying code (Chapter 11) for eBPF. bpftime ([Zheng et al., 2025](lab:demo?id=bpftime25)) moves the model into user programs, under a specification of the resources each extension may use.

The smallest move is to choose a language the verifier cannot fail on. compiler-toolkit's `apps/scx` accepts scheduling policies written in a JavaScript subset with no loops, no calls and no mutation, and it carries an interval through its own compiler: `compilePolicy` in `apps/scx/src/policy.ts` keeps `{ value, lo, hi }` for every number, gives a conditional expression the join of its two arms, and refuses a policy unless every returned time slice is provably in 1 to 20,000,000 ns. Its README states its imprecision plainly: guards do not refine the input range. This policy is safe, since the second return is reached only when `weight` is at least 1000:

```js
function sliceNs(weight) {
  if (weight < 1000) return 1000;
  return weight < 20000000 ? weight : 20000000;
}
```

The compiler rejects it with `slice must be provably in 1..20000000 ns` at the second return, because after the guard `weight` is still $[0, 2^{32} - 1]$ as far as it knows, and so is the join of the conditional's arms: below 1 at one end and above 20,000,000 at the other. The checker is a few lines because the language is small; the price is the programs it cannot express.

## 12.8 OS-6 Sieve

OS-6 is `lib/os6.js`, about 400 lines. Its kernel, `Sieve`, has one public operation, `load`, which verifies an extension and, if the verifier accepts it, instantiates it twice: on the teaching machine, which counts its steps, and on the browser's engine, whose compiler is Sieve's JIT. A rejected extension raises an error carrying the verifier's report and never runs.

```js
load(src, { name = 'ext', unchecked = false } = {}) {
  const bytes = typeof src === 'string' ? wat(src) : src;
  const report = unchecked ? { ok: true, work: 0, loops: {}, unchecked: true } : verify(bytes, this.opts);
  if (!report.ok) { this.refused.push({ name, report }); const e = new Reject(`${name}: rejected: ${report.error}`, report.pc); e.report = report; throw e; }
  const ext = new Extension(this, name, bytes, report, src);
  this.extensions.push(ext); return ext;
}
```

An accepted extension has the tap interface of Chapter 11, `match(view) → { verdict, steps }`, so Sieve installs its extensions into OS-4's message path with Chapter 11's `Tapped` kernel, unchanged, plus one last tap that copies each message into the kernel's ring. The verifier and its domain are about 250 of those lines: the transfer functions take about 40, the narrowing at branches 36, and the walk over structured control flow, with its joins and its two treatments of loops, about 55. It is a compiler pass in the sense of Chapter 2: it reads the program, computes facts for every instruction, and changes nothing.

Run on the 32 messages of Chapter 11's OS-4 workload, the four extensions that the default verifier (links on, each loop followed) accepts produce:

| extension | steps on the run | steps per message | result after the run |
|---|---:|---:|---|
| `count` | 256 | 8 | map: 13, 3, 2, 2, 1, 10, 1 messages from processes 0 to 6 |
| `sum` | 5,672 | 67 to 487 | map[0]: 32,400, the sum of every payload byte |
| `word` | 468 | 12 to 15 | accepts none of these messages |
| `echo` | 416 | 13 | 256 bytes emitted, the first 8 of each payload |

Every extension computes the same map and verdicts on the browser's engine, and the audit of §12.6 finds every concrete value inside the verifier's intervals. Nothing in Sieve checks an access at run time; the kernel's ring is unprotected. That is what eBPF buys and what it risks: programs at the speed of compiled code, with no checks beyond their own, exactly as safe as the verifier.

> **Try it.** Open [the loader](lab:sketch?id=12-verifiers/loader&links=off&loops=unroll&bug=none). With links off, `word` is rejected. Turn `links` on and it is admitted and runs on the bus. Then set `bug` to `sub`: `wrap` is admitted, and its map holds the leaked bytes after the attacker's message. Finally set `loops` to `widen` and watch the kernel cancel `spin` on its first message. The loader runs the table's 32 messages plus the attacker's write and its reply, 34 in all, so its counts are a little larger than the table's.

> **Exercise.** Sieve rejects `long`, which counts to 100,000, when it follows each iteration, and accepts it with a run-time limit when it widens. Write the version of `long` that a verifier which follows iterations can accept within Sieve's budget, by splitting the count between a loop and a helper. What helper would you add to Sieve, and what must the verifier know about it? (Compare `bpf_loop`.)

## 12.9 Frontier: proved operations and generated programs

The JIT is still trusted code, and the instructions it may emit are limited to what the verifier understands. Kops, a 2026 preprint ([Zheng et al., 2026](lab:demo?id=kops26)), lets kernel modules add native operations to the eBPF pipeline, such as a rotate, a conditional select or a byte swap, each in two forms: a sequence of ordinary eBPF instructions that the existing verifier checks, and the machine instructions the JIT emits instead. A proof in Lean 4 shows that the two have the same effect visible to eBPF, so the verifier reasons about the first and the processor runs the second. Seven such operations gave a geometric mean speed-up of 1.24 on x86-64 microbenchmarks and about 1.07 on production network programs.

The verifier's other future is as a judge of code nobody wrote by hand. KEN ([Zheng et al., 2023](lab:demo?id=ken23)) generates eBPF programs from English with a language model, symbolic execution and feedback loops, and produced correct programs for 80% of its prompts; a verifier's reasoned rejections are natural feedback for such a generator. What it cannot do is say whether the accepted program does what the English said: soundness is about safety, not intent. Closing that gap, by checking generated extensions against a specification of their purpose and not only of their safety, is open.

## 12.10 Toward a reusable API

The chapter added OS-6 (`lib/os6.js`) and its extensions (`lib/programs-12.js`). Chapter 13 compares this way of isolating code with another.

```js
verify(bytes, { links, loops: 'unroll' | 'widen', trace, bug }) → { ok, error, pc, work, states, trace, loops, result }
new Sieve({ links, loops, fuel }) → kernel; kernel.load(src, { name, unchecked }) → extension, or throws Rejected
extension.match(view) → { verdict, steps }   extension.native(view) → verdict   extension.map, extension.out
kernel.tapInto(postbox)                      // every extension as a tap of Chapter 11's Tapped OS-4 kernel
onBus(kernel, { attacker }) → { run, views, taps }   // Chapter 8's OS-4 system with the extensions installed
audit(extension, views) → { checked, violations }   // concrete values against the verifier's intervals
iv, ijoin, iwiden, binop, refine, show        // the interval domain and its transfer functions
```

Two properties hold, and the check script tests both: the verifier's verdict on every program of `lib/programs-12.js` is the one the chapter's table states, for each setting; and every accepted extension passes the audit on every message of the run, on both engines.

## Key points

- eBPF is Linux's in-kernel virtual machine: a loader, a verifier that must accept a program before it runs, a JIT compiler, hooks, and helpers and maps as the program's only interface to the kernel.
- A verifier proves properties of every execution without running the program, and the kernel then trusts the program completely; Linux's verifier simulates every path, tracking for each register a type, bounds and known bits, and stops after a million instructions.
- Abstract interpretation runs a program on descriptions of sets of values; it needs an abstract domain ordered as a lattice, a join for meeting points and a transfer function for each instruction.
- Interval analysis narrows intervals at branches and joins them where paths meet; joining is cheaper than keeping paths apart and loses facts that relate paths.
- A verifier can prove a loop ends by following each iteration, at a cost proportional to its bound, or reach a fixpoint quickly by widening, which proves safety but not termination.
- Soundness means that nothing unsafe is accepted, and it rests on every transfer function covering every concrete result; precision means that little that is safe is rejected.
- Sieve rejected the safe `word` because its check was on $off + 4$, and links that remember "a local plus a constant" admitted it without admitting the unsafe `wrap`.
- A one-line mistake in a transfer function let `wrap` read another process's message; checking concrete runs against the verifier's states, as state embedding does, caught it, and Agni checks such functions for all inputs.

## Further reading

- [Linux documentation: the eBPF verifier](lab:demo?id=kverifier): register states, bounds, known bits, packet access and pruning, with the verifier's own messages.
- [RFC 9669](lab:demo?id=rfc9669): the instruction set, standardised.
- [Møller and Schwartzbach, Static Program Analysis](lab:demo?id=spa): lattices, dataflow analysis, widening and abstract interpretation, free online.
- [Gershuni et al., 2019](lab:demo?id=prevail19): PREVAIL; why intervals are too imprecise for real eBPF programs and what zones buy.
- [Sun and Su, 2024](lab:demo?id=stateemb24): state embedding, and 15 bugs in a verifier the world relies on.
- [Vishwanathan et al., 2023](lab:demo?id=agni23): Agni; soundness of the verifier's transfer functions checked with an SMT solver.
- [Nelson et al., 2020](lab:demo?id=jitterbug20): Jitterbug; specifying and verifying the JITs.
- [Jia et al., 2025](lab:demo?id=rex25): Rex; the language-verifier gap and safe Rust extensions instead of verification.
- [Dwivedi, Iyer and Kashyap, 2024](lab:demo?id=kflex24): KFlex; which safety properties belong to the verifier and which to the run time.
- [eBPF Docs: loops](lab:demo?id=ebpfloops): bounded loops, `bpf_loop` and iterators, with the kernel versions.
