# The compiler toolkit: IRs, passes, interpreters and provenance

Many operating-system mechanisms are changes to the code they control: a bounds check inserted before every memory access, a counter at the top of every loop so that the kernel can take the processor back, a point before every call where a running program can be saved. To build such mechanisms, a kernel needs a form of programs in which changes are easy to write and easy to check. This chapter introduces the form the book uses: an intermediate representation in static single assignment, as compiler-toolkit's Mid writes it. It shows how a WebAssembly function becomes one, how a compiler pass changes it, and how running the program before and after a pass checks the pass. It ends with a kernel inspector that lifts a guest program into Mid, instruments it, runs it on three engines and traces every value back to the byte it came from. Afterwards you will be able to read Mid, write a small pass with the toolkit, and check a transformation by running it.

## 2.1 Why an operating system needs a compiler

Chapter 1 ended with a kernel that trusts nothing about a guest except what validation proves and what the engine checks while it runs. That is enough to keep a guest inside its instance. It is not enough to make the guest do anything the kernel needs. OS-0's fuel works only on the teaching machine, which counts every instruction it executes. On the browser's engine, which runs the guest at full speed and hears from it only when it calls an import or returns, OS-0 cannot stop a loop that never calls an import, cannot count how much work the guest has done, and cannot save a running guest to resume it later. Each of these needs the guest's code to contain something its author did not write: a counter, a check, a save point. The kernel, or a tool it trusts, has to put it there.

This is not a quirk of WebAssembly. Operating systems have been changing the code they run for a long time:

| mechanism | what is added to the code, or checked in it | chapter |
|---|---|---|
| bounds checks (Chapter 4) | a comparison before each load and store, so that an address outside the program's memory stops the program | 4 |
| software fault isolation (Chapter 4; [Wahbe et al., 1993](lab:demo?id=wahbe93)) | the same idea for machine code: every store and jump rewritten so that it stays inside the program's region | 4 |
| fuel ([Wasmtime](lab:demo?id=wasmtimefuel)) | a counter, decreased at the start of every function and every loop iteration, that hands control to the kernel when it reaches zero | 6 |
| eBPF (§2.2) in Linux ([RFC 9669](lab:demo?id=rfc9669)) | a check, made before the kernel loads the code, that every memory access stays in bounds and every loop ends | 12 |
| save points | code before each call that can copy the program's stack into memory, so the program can be stopped and resumed | 5 and 18 |

Each row is the work of a program that reads code, decides something about it, and often writes changed code. That is what a compiler does, so the book needs one. Compilers do this work not on source text, and not on the bytes an engine runs, but on an **intermediate representation** (IR): a form of a program designed to be analysed and changed, between the language a person writes and the code a machine executes. An IR makes the facts a change needs easy to find: where each value comes from, where control can go next, which instructions touch memory.

The tool the book uses is [compiler-toolkit](lab:demo?id=ctk), a TypeScript library for building compilers. Its shared IR is called Mid. Three of its properties matter here. Every operation of Mid has an executable meaning, so any program in Mid can be run, before and after any change. Every change it makes records who made it and from what, so any value can be traced back to its source. And Mid translates to and from WebAssembly: the toolkit's WebAssembly front end validates a module and turns each function into Mid, and its backends turn Mid into WebAssembly, x86-64, AArch64 or RV32 code. The parts of the toolkit this chapter uses are bundled into this page as `lib/ctk.js`, so everything below runs on the bench.

> **Careful.** A mechanism that is a transformation of code is only as trustworthy as the transformation. A bounds-check pass that misses one store is a hole in the kernel, and nothing about the changed program looks wrong. The rest of the chapter is about tools for catching such mistakes: an IR in which the change is easy to see, an executable meaning for every operation, and a record of where every value came from.

## 2.2 Three shapes of one function

Start with a function small enough to see whole. A scheduler might give a waiting task a priority that grows with its waiting time up to a cap: $\text{priority}(w, c) = \min(w, c)$, with $w$ and $c$ unsigned 32-bit integers. Here it is in WebAssembly, the stack machine of Chapter 1:

```wat
(module
  (func $priority (export "priority") (param $wait i32) (param $cap i32) (result i32)
    local.get $wait
    local.get $cap
    local.get $wait
    local.get $cap
    i32.lt_u
    select))
```

`select` pops three values and pushes the first if the third is not zero, the second otherwise. So the function pushes $w$ and $c$ as the two candidates, compares $w < c$ as unsigned numbers, and selects. Every value lives on the operand stack, and instructions never say which value they mean. Each takes whatever is on top.

The same function written in C, `unsigned priority(unsigned w, unsigned c) { return w < c ? w : c; }`, and compiled by Clang 18 for **eBPF**, the instruction set in which user programs hand small programs to the Linux kernel, which checks them and then runs them inside itself ([RFC 9669](lab:demo?id=rfc9669)), looks different:

```text
w0 = w1               ; copy the first argument into the result register
if w0 < w2 goto L     ; unsigned compare of the 32-bit halves; jump if wait < cap
w0 = w2               ; otherwise the result is cap
L: exit               ; return w0
```

eBPF is a **register machine**: its instructions name their operands and results in registers (§1.2). There are eleven of them, `r0` to `r10`, each 64 bits wide, and `w0` to `w10` name their low 32 bits. By convention the arguments arrive in `r1` and `r2` and the result leaves in `r0`. The registers belong to no real processor, but each maps onto one of the real processor's registers when the kernel translates the program into machine code, which it does once, before the first run. Here a register is overwritten (`w0` is set twice), so to know what `w0` holds at the `exit` you have to know which path the program took.

The third shape is the one the toolkit produces from the WebAssembly above:

```text
fn f0(%0, %1) {
  entry:
    %2 = i32.lt_u %0, %1
    %3 = select %0, %1, %2
    ret %3
}
```

This is Mid, printed by the toolkit. `%0` and `%1` are the two parameters. Each line after `entry:`, up to `ret`, defines one new value, named by a number, from values defined before it, and no name is ever defined twice; `ret %3` returns the last one. Nothing is implicit: `select` names exactly the three values it uses, in order.

| | WebAssembly | eBPF | Mid |
|---|---|---|---|
| where operands live | an implicit operand stack | eleven named registers | named values |
| how an instruction names its inputs | it does not: it takes the top of the stack | by register, which may hold different values at different times | by the name of the value, defined once |
| what the shape is for | a compact format to ship and validate | a format the kernel can check before loading it (Chapter 12) and translate to processor instructions | analysing and changing programs |

Each shape suits its job. The stack form is compact and validates in one pass. The register form is close to what a processor runs, so a kernel can translate it quickly. The third form is the one in which it is easiest to answer the questions a transformation asks, and the next section says why.

## 2.3 SSA, basic blocks and block parameters

**Static single assignment** (SSA) is the property of the Mid listing above: every value is defined by exactly one instruction in the program text, and every use of a value names that definition. "Static" refers to the text. A definition inside a loop runs many times, but it is still written once. The consequence is that the question "where does this value come from?" always has exactly one answer, which you find by following a name to its definition. In the eBPF listing the same question about `w0` has two answers, depending on the path.

Straight-line code is easy to put in SSA. Branches and loops need two more ideas.

A **basic block** is a sequence of instructions that control enters only at the top and leaves only at the bottom. The last instruction of a block is a *terminator*: a jump to another block, a conditional branch to one of two blocks, or a return. Inside a block every instruction runs exactly once each time the block runs, in order.

A **control-flow graph** (CFG) is the graph whose nodes are a function's basic blocks and whose edges are the possible transfers of control between them.

Now take a function with a loop. `sum(n)` adds $n + (n - 1) + \dots + 1$:

```wat
(module
  (func $sum (export "sum") (param $n i32) (result i32) (local $acc i32)
    block $done
      loop $top
        local.get $n
        i32.eqz
        br_if $done
        local.get $acc
        local.get $n
        i32.add
        local.set $acc
        local.get $n
        i32.const 1
        i32.sub
        local.set $n
        br $top
      end
    end
    local.get $acc))
```

The locals `$n` and `$acc` change on every iteration, which seems to break SSA: the value `$acc` holds at the top of the loop is a different value each time round. The classic answer, from [Cytron et al. (1991)](lab:demo?id=cytron91), puts a φ ("phi") instruction at the top of the loop that chooses a value depending on which edge control arrived by. Mid, like [MLIR](lab:demo?id=mlirlangref) and the Cranelift compiler inside Wasmtime, uses an equivalent form that reads more like ordinary code. A **block parameter** is a named value that a basic block receives each time control enters it, and every jump to the block passes an argument for each parameter. Here is the toolkit's translation of `sum`:

```text
fn f0(%0) {
  entry:
    %7 = i32.const 0
    jump loop1(%0, %7)
  loop1:
    %1 = arg
    %3 = arg
    %2 = i32.eqz %1
    br %2, end3(), next2()
  next2:
    %4 = i32.add %3, %1
    %5 = i32.const 1
    %6 = i32.sub %1, %5
    jump loop1(%6, %4)
  end3:
    ret %3
}
```

Read it block by block. `entry` makes the constant 0, the starting value of `$acc`, and jumps to `loop1`, passing two arguments, `%0` (the parameter $n$) and `%7`. `loop1` has two parameters, written `%1 = arg` and `%3 = arg`: `%1` is the value of `$n` at the top of the loop, `%3` the value of `$acc`. `br %2, end3(), next2()` branches to `end3` if `%2` is not zero, that is if $n = 0$, and to `next2` otherwise. `next2` computes the new values, `%4` for $acc + n$ and `%6` for $n - 1$, and jumps back to `loop1`, passing them as the next `%1` and `%3`. `end3` returns `%3`. Every name is still defined exactly once. What changes from one iteration to the next is which argument a jump passes, not which instruction defines a name.

The numbers are identifiers in the order the toolkit created the values, not positions in the text, and the order shows how the translator works. It reads the WebAssembly once, top to bottom. Inside the loop, the first `local.get $n` asks for a value of `$n` that the loop has not defined, so the translator creates a parameter for it, `%1`. `i32.eqz` creates `%2`. In `next2`, the first `local.get $acc` creates the parameter `%3` in the same way, and the arithmetic creates `%4` to `%6`. Only at `br $top`, the last jump into the loop, does the translator know every edge that enters `loop1`, and only then does it fill in each edge's arguments: from `next2` the names the locals have there, `%6` and `%4`; from `entry` the values the locals had before the loop, `%0` for `$n` and, for `$acc`, zero, because WebAssembly locals start at zero. That zero is a new constant, created last: `%7`.

> **Careful.** Mid's `br` is conditional: it is WebAssembly's `br_if`, with a target for each outcome. Mid's `jump` is unconditional: it is WebAssembly's `br`. Figure 2.4 lines the two up byte by byte.

<!-- fig:02-bench/cfg -->
```svg
<svg viewBox="0 0 680 311" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<rect x="40" y="20" width="260" height="54" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="48" y="35" class="b" font-family="ui-monospace, Menlo, Consolas, monospace">entry</text><text x="54" y="52" font-family="ui-monospace, Menlo, Consolas, monospace">%7 = i32.const 0</text><text x="54" y="67" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace">jump loop1(%0, %7)</text><rect x="40" y="124" width="260" height="84" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="48" y="139" class="b" font-family="ui-monospace, Menlo, Consolas, monospace">loop1(%1, %3)</text><text x="54" y="156" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">%1 = arg</text><text x="54" y="171" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">%3 = arg</text><text x="54" y="186" font-family="ui-monospace, Menlo, Consolas, monospace">%2 = i32.eqz %1</text><text x="54" y="201" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace">br %2, end3(), next2()</text><rect x="380" y="124" width="260" height="84" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="388" y="139" class="b" font-family="ui-monospace, Menlo, Consolas, monospace">next2</text><text x="394" y="156" font-family="ui-monospace, Menlo, Consolas, monospace">%4 = i32.add %3, %1</text><text x="394" y="171" font-family="ui-monospace, Menlo, Consolas, monospace">%5 = i32.const 1</text><text x="394" y="186" font-family="ui-monospace, Menlo, Consolas, monospace">%6 = i32.sub %1, %5</text><text x="394" y="201" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace">jump loop1(%6, %4)</text><rect x="40" y="262" width="260" height="39" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="48" y="277" class="b" font-family="ui-monospace, Menlo, Consolas, monospace">end3</text><text x="54" y="294" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace">ret %3</text><line x1="100" y1="74" x2="100" y2="124" class="ink" stroke-width="1.4" marker-end="url(#ar)"/><text x="108" y="94" class="mut">(%0, %7): n = %0, acc = 0</text><line x1="300" y1="170" x2="380" y2="170" class="ink" stroke-width="1.4" marker-end="url(#ar)"/><text x="308" y="164" class="mut">n ≠ 0</text><line x1="100" y1="208" x2="100" y2="262" class="ink" stroke-width="1.4" marker-end="url(#ar)"/><text x="108" y="230" class="mut">n = 0</text><path d="M510,208 L510,226 L260,226 L260,208" class="acc" stroke-width="1.4" fill="none" marker-end="url(#ara)"/><text x="270" y="242" class="acc">back edge (%6, %4): n − 1 and acc + n become the new %1, %3</text></svg>
```

**Figure 2.1.** The control-flow graph of `sum`, read from the toolkit's IR: every block with its parameters and values, every edge with the arguments its jump passes. Terminators are red. The back edge from `next2` to `loop1` (red) carries the new values of $n$ and $acc$; the edge from `entry` carries their starting values. The conditional branch in `loop1` has two edges, to `next2` while $n \ne 0$ and to `end3` when $n = 0$.

> **Exercise.** In `loop1`, which block parameter is the running total? Follow `ret %3` in `end3` back to its definition, then find the two jumps that pass values for it. What do they pass? (The answer has two parts, one from `entry` and one from `next2`.)

## 2.4 From a stack to SSA

How does a translator turn stack code into SSA? It runs the function's instructions once, in order, as the validator of Chapter 1 does, but where the validator kept a stack of *types* the translator keeps a stack of *names*. Pushing a local pushes the name the local currently refers to. An operation pops the names of its operands, emits one SSA line that defines a fresh name from them, and pushes the fresh name. A `local.set` pops a name and records that the local now refers to it, and it emits nothing.

`lib/ssa.js` does exactly this for code without branches, in thirty lines, and prints Mid's notation. Its heart is one case per kind of instruction:

```js
if (op === 'local.get') stack.push(locals[ins.imm]);
else if (op === 'local.set') locals[ins.imm] = stack.pop();                 // rebinds a name; emits nothing
else if (op === 'i32.const') { const v = fresh(); emit(`${v} = i32.const ${ins.imm}`); stack.push(v); }
else if (BIN.has(op)) { const b = stack.pop(), a = stack.pop(), v = fresh(); emit(`${v} = ${op} ${a}, ${b}`); stack.push(v); }
else if (op === 'select') { const c = stack.pop(), b = stack.pop(), a = stack.pop(), v = fresh(); emit(`${v} = select ${a}, ${b}, ${c}`); stack.push(v); }
else if (op === 'end') emit(`ret ${stack.pop()}`);
```

Take `clamp(x, lo, hi)`, which limits $x$ to the range from $lo$ to $hi$: first $t = \max(x, lo)$, then $\min(t, hi)$, with signed comparisons. It uses a local, `$t`, to hold the intermediate result:

```wat
(module
  (func $clamp (export "clamp") (param $x i32) (param $lo i32) (param $hi i32) (result i32) (local $t i32)
    local.get $x
    local.get $lo
    local.get $x
    local.get $lo
    i32.gt_s
    select
    local.set $t
    local.get $t
    local.get $hi
    local.get $t
    local.get $hi
    i32.lt_s
    select))
```

<!-- fig:02-bench/stack2ssa -->
```svg
<svg viewBox="0 0 680 296" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="40" y="18" class="lbl mut">Wasm instruction</text><text x="190" y="18" class="lbl mut">stack of names after it</text><text x="360" y="18" class="lbl mut">$t names</text><text x="470" y="18" class="lbl mut">SSA line emitted</text><line x1="16" y1="26" x2="664" y2="26" class="ink" stroke-width="1"/><text x="16" y="40" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">0</text><text x="40" y="40" font-family="ui-monospace, Menlo, Consolas, monospace">local.get $x</text><text x="190" y="40" font-family="ui-monospace, Menlo, Consolas, monospace">%0</text><text x="360" y="40" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">no name yet (holds 0)</text><text x="16" y="57" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">1</text><text x="40" y="57" font-family="ui-monospace, Menlo, Consolas, monospace">local.get $lo</text><text x="190" y="57" font-family="ui-monospace, Menlo, Consolas, monospace">%0 %1</text><text x="360" y="57" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">no name yet (holds 0)</text><text x="16" y="74" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">2</text><text x="40" y="74" font-family="ui-monospace, Menlo, Consolas, monospace">local.get $x</text><text x="190" y="74" font-family="ui-monospace, Menlo, Consolas, monospace">%0 %1 %0</text><text x="360" y="74" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">no name yet (holds 0)</text><text x="16" y="91" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">3</text><text x="40" y="91" font-family="ui-monospace, Menlo, Consolas, monospace">local.get $lo</text><text x="190" y="91" font-family="ui-monospace, Menlo, Consolas, monospace">%0 %1 %0 %1</text><text x="360" y="91" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">no name yet (holds 0)</text><rect x="464" y="96" width="200" height="15" class="f-sel" stroke="none"/><text x="16" y="108" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">4</text><text x="40" y="108" font-family="ui-monospace, Menlo, Consolas, monospace">i32.gt_s</text><text x="190" y="108" font-family="ui-monospace, Menlo, Consolas, monospace">%0 %1 %3</text><text x="360" y="108" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">no name yet (holds 0)</text><text x="470" y="108" font-family="ui-monospace, Menlo, Consolas, monospace">%3 = i32.gt_s %0, %1</text><rect x="464" y="113" width="200" height="15" class="f-sel" stroke="none"/><text x="16" y="125" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">5</text><text x="40" y="125" font-family="ui-monospace, Menlo, Consolas, monospace">select</text><text x="190" y="125" font-family="ui-monospace, Menlo, Consolas, monospace">%4</text><text x="360" y="125" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">no name yet (holds 0)</text><text x="470" y="125" font-family="ui-monospace, Menlo, Consolas, monospace">%4 = select %0, %1, %3</text><text x="16" y="142" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">6</text><text x="40" y="142" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace">local.set $t</text><text x="190" y="142" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">–</text><text x="360" y="142" font-family="ui-monospace, Menlo, Consolas, monospace">%4</text><text x="16" y="159" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">7</text><text x="40" y="159" font-family="ui-monospace, Menlo, Consolas, monospace">local.get $t</text><text x="190" y="159" font-family="ui-monospace, Menlo, Consolas, monospace">%4</text><text x="360" y="159" font-family="ui-monospace, Menlo, Consolas, monospace">%4</text><text x="16" y="176" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">8</text><text x="40" y="176" font-family="ui-monospace, Menlo, Consolas, monospace">local.get $hi</text><text x="190" y="176" font-family="ui-monospace, Menlo, Consolas, monospace">%4 %2</text><text x="360" y="176" font-family="ui-monospace, Menlo, Consolas, monospace">%4</text><text x="16" y="193" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">9</text><text x="40" y="193" font-family="ui-monospace, Menlo, Consolas, monospace">local.get $t</text><text x="190" y="193" font-family="ui-monospace, Menlo, Consolas, monospace">%4 %2 %4</text><text x="360" y="193" font-family="ui-monospace, Menlo, Consolas, monospace">%4</text><text x="16" y="210" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">10</text><text x="40" y="210" font-family="ui-monospace, Menlo, Consolas, monospace">local.get $hi</text><text x="190" y="210" font-family="ui-monospace, Menlo, Consolas, monospace">%4 %2 %4 %2</text><text x="360" y="210" font-family="ui-monospace, Menlo, Consolas, monospace">%4</text><rect x="464" y="215" width="200" height="15" class="f-sel" stroke="none"/><text x="16" y="227" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">11</text><text x="40" y="227" font-family="ui-monospace, Menlo, Consolas, monospace">i32.lt_s</text><text x="190" y="227" font-family="ui-monospace, Menlo, Consolas, monospace">%4 %2 %5</text><text x="360" y="227" font-family="ui-monospace, Menlo, Consolas, monospace">%4</text><text x="470" y="227" font-family="ui-monospace, Menlo, Consolas, monospace">%5 = i32.lt_s %4, %2</text><rect x="464" y="232" width="200" height="15" class="f-sel" stroke="none"/><text x="16" y="244" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">12</text><text x="40" y="244" font-family="ui-monospace, Menlo, Consolas, monospace">select</text><text x="190" y="244" font-family="ui-monospace, Menlo, Consolas, monospace">%6</text><text x="360" y="244" font-family="ui-monospace, Menlo, Consolas, monospace">%4</text><text x="470" y="244" font-family="ui-monospace, Menlo, Consolas, monospace">%6 = select %4, %2, %5</text><text x="16" y="261" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">13</text><text x="40" y="261" font-family="ui-monospace, Menlo, Consolas, monospace">end (function)</text><text x="190" y="261" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">–</text><text x="360" y="261" font-family="ui-monospace, Menlo, Consolas, monospace">%4</text><text x="470" y="261" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace">ret %6</text><line x1="16" y1="272" x2="664" y2="272" class="hair" stroke-width="1"/><text x="40" y="288" class="mut">14 instructions in, 4 SSA values and a return out: local.get and local.set emit nothing</text></svg>
```

**Figure 2.2.** `clamp` translated by `lib/ssa.js`, one row per instruction: the stack of names after it, which value `$t` names, and the SSA line it emits, if any (shaded). Fourteen instructions become four SSA values and a return. `local.set $t` (red) emits nothing: it makes `$t` a name for `%4`, so the later `local.get $t` instructions push `%4` itself.

The translation shows what a stack machine hides. The two comparisons and two selects are the whole computation. The eight `local.get`s and the `local.set` only move names around, and they vanish. `lib/ssa.js` prints exactly the text the toolkit's own translator prints for both `priority` and `clamp`, and this chapter's check script compares them.

Branches are where `lib/ssa.js` stops and the toolkit takes over. At the top of a loop the translator does not yet know what each local will hold when the loop's back edge jumps there. So the toolkit gives the loop's block a parameter for each local that the loop reads before it knows the local's value, and once it has seen every jump into the loop, it makes each jump pass the local's current name as the argument. §2.3 traced this order for `sum`; it is where `loop1(%1, %3)` in Figure 2.1 came from. [Braun et al. (2013)](lab:demo?id=braun13) describe this way of building SSA while translating, block by block, without first computing the graph-wide facts that Cytron's method needs.

> **Try it.** Open [the stack-to-SSA stepper](lab:sketch?id=02-bench/translate&program=clamp&step=6). It is paused after the first `select` (row 5 of Figure 2.2), with `%4` alone on the stack. Step once: `local.set $t` removes `%4` from the stack and writes it beside `$t` under *what each local names*, and nothing is emitted. (The header counts rows from 0, as Figure 2.2 does.) Step through the rest and watch the second comparison take `%4` directly. At the end the stepper shows that compiler-toolkit prints the same function.

## 2.5 Running the IR: interpreters and differential testing

An **interpreter** is a program that executes another program by reading its instructions one at a time and doing what each one says. The teaching machine of Chapter 1 is an interpreter for WebAssembly. The toolkit has one for Mid: every Mid operation carries an `eval` function that computes its result from its arguments, and every terminator says where control goes next. So a Mid function can be run directly:

```js
const { lift } = require('book:lib/ctk');
const c = lift(wat(sum));         // validate, then translate every function to Mid
c.ir.run('f0', [10]);             // f0 is function 0, sum, by its index in the module; → [55]
```

The program can now be run on three engines: the browser's own (V8 here), the teaching machine, and Mid's interpreter. Mid's interpreter runs Mid, not the module's bytes, so it stretches Chapter 1's word a little; from here on an engine is anything that runs a WebAssembly program, directly or after translating it. All three should agree, and that agreement is a test. **Differential testing** runs two or more implementations of the same specification on the same inputs and treats any difference in their outputs as a bug in one of them ([McKeeman, 1998](lab:demo?id=mckeeman98)). Its strength is that it needs no list of correct answers: each implementation checks the others.

For `priority`, `lib/diff.js` runs every pair of 13 boundary values (0, 1, 2, 7, 255, 256, 65,535, 65,536, $2^{31} - 1$, $2^{31}$, $2^{31} + 1$, $2^{32} - 2$, $2^{32} - 1$) and 2,000 seeded random pairs: 2,169 inputs, each on all three engines. They agree on all of them.

> **Careful.** Agreement between engines checks the engines and the translation between them, not the program. Change `i32.lt_u` in `priority` to `i32.lt_s`, a signed comparison. All three engines still agree on every input, because they all run the same wrong program faithfully. Compared with the specification, $\min(w, c)$ on unsigned numbers, the wrong version fails on 1,068 of the 2,169 inputs, the first being $w = 0$, $c = 2^{31}$: as a signed number $2^{31}$ is negative, so the wrong version returns it. To check a program you need a reference for what it should compute. To check a transformation you compare the program before and after it.

That last sentence is the method for the rest of the book. A kernel mechanism that changes a guest's code is checked by running the guest before and after the change on the same inputs, and the results must match exactly, apart from whatever the mechanism is meant to add.

## 2.6 Compiler passes

A **compiler pass** is a function that takes a program in an IR and returns it changed, or returns facts about it. A compiler is a sequence of passes. The toolkit makes a pass from a name and a body that visits each value, each function, or the whole module. Before the Mid examples, here is the toolkit's smallest example, a two-operation IR built from nothing and two standard passes run over it. `tk` is the toolkit itself, from the same bundle as `lift`:

```js
const { tk } = require('book:lib/ctk');
const Calc = tk.ir('calc')
  .use(tk.frag.cfg, tk.frag.ssa)
  .op('const', { attrs: { value: 'i32' }, eval: (_, { value }) => value })
  .op('add', { args: 2, eval: ([a, b]) => (a + b) | 0 });
const mod = Calc.module();
mod.fn('answer', [], (b) => b.ret(b.add(b.const(40), b.const(2))));
mod.apply(tk.seq(tk.std.fold, tk.std.dce));
mod.run('answer', []);           // → 42, before the passes and after them
```

`tk.ir('calc')` starts a new IR. `.use(tk.frag.cfg, tk.frag.ssa)` adds two of the toolkit's ready-made parts, called fragments: blocks with terminators, and SSA names. Each `.op(name, …)` adds an operation: `args` is its number of arguments, `attrs` its fixed settings (the constant's value), and `eval` computes its result from its arguments and its settings. `mod.fn(name, params, body)` builds a function by calling `body` with a builder `b`, which has a method for each operation. Mid is an IR built the same way, with many more operations. This function computes $40 + 2$. Before the passes, and after them, it prints:

```text
fn answer() {                      fn answer() {
  entry:                             entry:
    %0 = const 40                      %3 = const 42
    %1 = const 2                       ret %3
    %2 = add %0, %1                }
    ret %2
}
```

`tk.std.fold` is constant folding: wherever an operation's arguments are all constants, it runs the operation's own `eval` on them and replaces the operation with a constant holding the result. It needs no table of how to add, because the IR already says what `add` means. `tk.std.dce` is dead-code elimination: it deletes values that nothing uses, here the two constants that fed the old `add`. `tk.seq` runs passes in order. The program means the same before and after, and `mod.run` returns 42 both times.

A pass over Mid is written the same way. The rest of the chapter uses a program that reads memory, `total(p, n)`, which sums `n` 32-bit words starting at address `p`. Its module declares one page of memory and a **data segment**: bytes stored in the module that are copied into memory, at a given address, before the program starts (Chapter 3 shows who copies them); here three words holding 5, 7 and 9, at address 16. So `total(16, 3)` is 21.

```wat
(module
  (memory (export "memory") 1)
  (data (i32.const 16) "\05\00\00\00\07\00\00\00\09\00\00\00")
  (func $total (export "total") (param $p i32) (param $n i32) (result i32) (local $acc i32)
    block $done
      loop $top
        local.get $n
        i32.eqz
        br_if $done
        local.get $acc
        local.get $p
        i32.load
        i32.add
        local.set $acc
        local.get $p
        i32.const 4
        i32.add
        local.set $p
        local.get $n
        i32.const 1
        i32.sub
        local.set $n
        br $top
      end
    end
    local.get $acc))
```

Its Mid has the shape of `sum`'s, with a third loop parameter, `%5`, for the address `$p`:

```text
fn f0(%0, %1) {
  entry:
    %12 = i32.const 0
    jump loop1(%1, %12, %0)
  loop1:
    %2 = arg
    %4 = arg
    %5 = arg
    %3 = i32.eqz %2
    br %3, end3(), next2()
  next2:
    %6 = i32.load %5 align=4
    %7 = i32.add %4, %6
    %8 = i32.const 4
    %9 = i32.add %5, %8
    %10 = i32.const 1
    %11 = i32.sub %2, %10
    jump loop1(%11, %7, %9)
  end3:
    ret %4
}
```

`%6 = i32.load %5 align=4` reads the word at address `%5`; `align=4` is a hint that the address is a multiple of 4, and changes nothing about the result. This pass does not change the program. It finds every memory load:

```js
const c = lift(wat(total));
const loads = [];
const countLoads = tk.pass('count-loads').each((v) => { if (v.is('i32.load')) loads.push(String(v)); });
c.ir.apply(countLoads);          // loads: ['%6 = i32.load %5 align=4']
```

Statically there is one load, inside the loop body. How many loads run is a different question, and its answer depends on the input: that is what the next section measures.

> **Exercise.** Write a pass that counts the `i32.add` values in each function of `total`. Then predict how many additions `total(16, 3)` executes, and check your prediction on the teaching machine by counting the `i32.add` events its `step()` returns. (The shape of the answer: a static count per block, times how often each block runs.)

## 2.7 Instrumentation: a pass that watches

**Instrumentation** is a transformation that adds code to a program so that, while it runs, the program reports or limits what it does, without changing what it computes. It is the operating system's main use of a compiler. A fuel counter that stops a loop is instrumentation, and so are a profiler's counters and a tracer's probes.

Mid comes with an instrumentation pass of its own, `profileMid`. In its `blocks` mode it adds a counter for every basic block, and one for every function, in a page it adds at the end of the program's own linear memory, at address 65,536. The counters are 64-bit integers (`i64`, outside the 32-bit subset this book uses) so that no count can overflow. Each counter is five Mid values at the start of its block: the counter's address, a load, the constant 1, an add and a store. In the listing a counter's load and store carry `offset=16` or similar, a constant the engine adds to the address. After a run the host reads the page back with `readProfile`. The program itself never looks at the counters. A hostile program could write to them, since they are in its own memory; that does no harm to a profile, but it would to a counter that enforces a limit, and Chapter 6 keeps its fuel counter out of the program's memory.

```js
const c = lift(wat(total));
const layout = profileMid(c.ir, c.module, { mode: 'blocks' });   // adds the counters, returns where they are
const inst = instantiate(c, () => undefined);                    // Mid's interpreter, with the module's memory; the function supplies imports (none)
inst.invoke('total', [16, 3]);                                    // → [21]: 5 + 7 + 9, as before the pass
const mem = inst.export('memory').value;
readProfile(layout, mem.u8.subarray(layout.base, layout.base + layout.bytes));
// blocks: entry 1, loop1 4, next2 3, end3 1
```

<!-- fig:02-bench/profile -->
```svg
<svg viewBox="0 0 680 224" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="50" y="16" class="lbl mut">block counts after total(16, n)</text><line x1="46" y1="180" x2="410" y2="180" class="hair" stroke-width="1"/><text x="42" y="184" class="mut" text-anchor="end">0</text><line x1="46" y1="105" x2="410" y2="105" class="hair" stroke-width="1"/><text x="42" y="109" class="mut" text-anchor="end">5</text><line x1="46" y1="30" x2="410" y2="30" class="hair" stroke-width="1"/><text x="42" y="34" class="mut" text-anchor="end">10</text><text x="50" y="196" class="mut" text-anchor="middle">0</text><text x="230" y="196" class="mut" text-anchor="middle">4</text><text x="410" y="196" class="mut" text-anchor="middle">8</text><text x="410" y="210" class="mut" text-anchor="end">n, words summed</text><polyline points="50,165 95,150 140,135 185,120 230,105 275,90 320,75 365,60 410,45" fill="none" class="acc" stroke-width="1.6"/><circle cx="50" cy="165" r="2.4" class="f-acc"/><circle cx="95" cy="150" r="2.4" class="f-acc"/><circle cx="140" cy="135" r="2.4" class="f-acc"/><circle cx="185" cy="120" r="2.4" class="f-acc"/><circle cx="230" cy="105" r="2.4" class="f-acc"/><circle cx="275" cy="90" r="2.4" class="f-acc"/><circle cx="320" cy="75" r="2.4" class="f-acc"/><circle cx="365" cy="60" r="2.4" class="f-acc"/><circle cx="410" cy="45" r="2.4" class="f-acc"/><text x="418" y="49" class="acc">loop1 = n + 1</text><polyline points="50,180 95,165 140,150 185,135 230,120 275,105 320,90 365,75 410,60" fill="none" class="ink" stroke-width="1.6"/><circle cx="50" cy="180" r="2.4" class="f-ink"/><circle cx="95" cy="165" r="2.4" class="f-ink"/><circle cx="140" cy="150" r="2.4" class="f-ink"/><circle cx="185" cy="135" r="2.4" class="f-ink"/><circle cx="230" cy="120" r="2.4" class="f-ink"/><circle cx="275" cy="105" r="2.4" class="f-ink"/><circle cx="320" cy="90" r="2.4" class="f-ink"/><circle cx="365" cy="75" r="2.4" class="f-ink"/><circle cx="410" cy="60" r="2.4" class="f-ink"/><text x="418" y="64">next2 = n</text><polyline points="50,165 95,165 140,165 185,165 230,165 275,165 320,165 365,165 410,165" fill="none" class="mut dash" stroke-width="1.6"/><circle cx="50" cy="165" r="2.4" class="f-mut"/><circle cx="95" cy="165" r="2.4" class="f-mut"/><circle cx="140" cy="165" r="2.4" class="f-mut"/><circle cx="185" cy="165" r="2.4" class="f-mut"/><circle cx="230" cy="165" r="2.4" class="f-mut"/><circle cx="275" cy="165" r="2.4" class="f-mut"/><circle cx="320" cy="165" r="2.4" class="f-mut"/><circle cx="365" cy="165" r="2.4" class="f-mut"/><circle cx="410" cy="165" r="2.4" class="f-mut"/><text x="418" y="169" class="mut">entry = end3 = 1</text><text x="500" y="16" class="lbl mut">Mid values in total</text><rect x="510" y="135" width="46" height="45" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="533" y="129" text-anchor="middle">15</text><rect x="580" y="60" width="46" height="120" class="f-sel acc" stroke-width="1"/><text x="603" y="54" class="acc" text-anchor="middle">40</text><text x="533" y="196" class="mut" text-anchor="middle">before</text><text x="603" y="196" class="mut" text-anchor="middle">after</text><text x="500" y="214" class="mut">5 values per counter × 5 counters</text></svg>
```

**Figure 2.3.** Instrumentation measured. Left: the four block counters after `total(16, n)` for $n = 0$ to $8$, read back from the instrumented program's memory. `loop1`, the loop's head, runs $n + 1$ times, once more than the body `next2`, because the last test of $n$ exits. `entry` and `end3` run once. Right: the function before and after the pass, in Mid values. The pass added five values for each of five counters, one per block and one for the function.

The result is still 21, so the pass did not change what `total` computes. The counters agree with the program's structure: the body ran three times, once per word. And they agree with an independent engine. On the teaching machine, which knows nothing about the counters, the loop's first instruction, `local.get $n` at the top of the loop, executes four times in `total(16, 3)`, the same number as the `loop1` counter. The check script for this chapter asserts all three facts for $n = 0$ to $8$.

The cost is visible too. The toolkit counts every operation of a function as a value, including stores, jumps and returns that produce nothing to name, so `total` has 15 values before the pass, one per line of its Mid, and 40 after, and every block now does a load and a store to memory before its own work. Chapter 6 builds fuel the same way, but its counter does not only count: when it reaches zero, the program stops and hands the processor back. That changes the program's behaviour on purpose, and it is the difference between watching and limiting.

## 2.8 Provenance

**Provenance** is a record, kept for every value in a program, of what created it and what it was made from. The toolkit keeps it automatically, because every change to the IR happens inside some actor: a named pass, a rewrite rule, a front end's translation, or plain code outside any pass, which it calls `user`.

Three questions can then be asked of any value:

- `v.history()` lists what happened to the value, oldest first. The constant 42 that `fold` made in §2.6 has the history `created by fold`.
- `v.loc` is the source position a front end attached when it built the value. The toolkit's WebAssembly front end records the byte offset, in the module, of the instruction each value came from.
- `v.trace()` follows a value's origins back through every change, newest first. For the folded constant it prints two rows: `const 42`, made by `fold`, and below it `add %0, %1`, the value it replaced.

The second is the one a kernel uses most. When a kernel has changed a guest before running it, every report it produces (a trap, a profile, a debugger's view) is about the changed program, and the person reading the report thinks in terms of the program they wrote. Provenance maps one back to the other.

<!-- fig:02-bench/provenance -->
```svg
<svg viewBox="0 0 680 310" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="20" y="18" class="lbl mut">Wasm instruction, byte offset</text><text x="420" y="18" class="lbl mut">Mid value, v.loc.where</text><text x="20" y="34" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">0x24</text><text x="60" y="34" font-family="ui-monospace, Menlo, Consolas, monospace">block $done</text><text x="20" y="50" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">0x26</text><text x="60" y="50" font-family="ui-monospace, Menlo, Consolas, monospace">loop $top</text><text x="20" y="66" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">0x28</text><text x="60" y="66" font-family="ui-monospace, Menlo, Consolas, monospace">local.get $n</text><text x="20" y="82" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">0x2a</text><text x="60" y="82" font-family="ui-monospace, Menlo, Consolas, monospace">i32.eqz</text><text x="20" y="98" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">0x2b</text><text x="60" y="98" font-family="ui-monospace, Menlo, Consolas, monospace">br_if $done</text><text x="20" y="114" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">0x2d</text><text x="60" y="114" font-family="ui-monospace, Menlo, Consolas, monospace">local.get $acc</text><text x="20" y="130" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">0x2f</text><text x="60" y="130" font-family="ui-monospace, Menlo, Consolas, monospace">local.get $n</text><text x="20" y="146" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">0x31</text><text x="60" y="146" font-family="ui-monospace, Menlo, Consolas, monospace">i32.add</text><text x="20" y="162" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">0x32</text><text x="60" y="162" font-family="ui-monospace, Menlo, Consolas, monospace">local.set $acc</text><text x="20" y="178" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">0x34</text><text x="60" y="178" font-family="ui-monospace, Menlo, Consolas, monospace">local.get $n</text><text x="20" y="194" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">0x36</text><text x="60" y="194" font-family="ui-monospace, Menlo, Consolas, monospace">i32.const 1</text><text x="20" y="210" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">0x38</text><text x="60" y="210" font-family="ui-monospace, Menlo, Consolas, monospace">i32.sub</text><text x="20" y="226" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">0x39</text><text x="60" y="226" font-family="ui-monospace, Menlo, Consolas, monospace">local.set $n</text><text x="20" y="242" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">0x3b</text><text x="60" y="242" font-family="ui-monospace, Menlo, Consolas, monospace">br $top</text><text x="20" y="258" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">0x3d</text><text x="60" y="258" font-family="ui-monospace, Menlo, Consolas, monospace">end</text><text x="20" y="274" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">0x3e</text><text x="60" y="274" font-family="ui-monospace, Menlo, Consolas, monospace">end</text><text x="20" y="290" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">0x3f</text><text x="60" y="290" font-family="ui-monospace, Menlo, Consolas, monospace">local.get $acc</text><text x="420" y="34" class="b" font-family="ui-monospace, Menlo, Consolas, monospace">entry:</text><text x="432" y="50" font-family="ui-monospace, Menlo, Consolas, monospace">%7 = i32.const 0</text><text x="432" y="66" font-family="ui-monospace, Menlo, Consolas, monospace">jump loop1(%0, %7)</text><text x="420" y="82" class="b" font-family="ui-monospace, Menlo, Consolas, monospace">loop1:</text><text x="432" y="98" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">%1 = arg</text><text x="432" y="114" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">%3 = arg</text><text x="432" y="130" font-family="ui-monospace, Menlo, Consolas, monospace">%2 = i32.eqz %1</text><text x="432" y="146" font-family="ui-monospace, Menlo, Consolas, monospace">br %2, end3(), next2()</text><text x="420" y="162" class="b" font-family="ui-monospace, Menlo, Consolas, monospace">next2:</text><text x="432" y="178" font-family="ui-monospace, Menlo, Consolas, monospace">%4 = i32.add %3, %1</text><text x="432" y="194" font-family="ui-monospace, Menlo, Consolas, monospace">%5 = i32.const 1</text><text x="432" y="210" font-family="ui-monospace, Menlo, Consolas, monospace">%6 = i32.sub %1, %5</text><text x="432" y="226" font-family="ui-monospace, Menlo, Consolas, monospace">jump loop1(%6, %4)</text><text x="420" y="242" class="b" font-family="ui-monospace, Menlo, Consolas, monospace">end3:</text><text x="432" y="258" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace">ret %3</text><line x1="190" y1="238" x2="414" y2="46" class="hair" stroke-width="1"/><line x1="190" y1="46" x2="414" y2="62" class="hair" stroke-width="1"/><line x1="190" y1="78" x2="414" y2="126" class="acc" stroke-width="1.2"/><line x1="190" y1="94" x2="414" y2="142" class="hair" stroke-width="1"/><line x1="190" y1="142" x2="414" y2="174" class="acc" stroke-width="1.2"/><line x1="190" y1="190" x2="414" y2="190" class="acc" stroke-width="1.2"/><line x1="190" y1="206" x2="414" y2="206" class="acc" stroke-width="1.2"/><line x1="190" y1="238" x2="414" y2="222" class="hair" stroke-width="1"/></svg>
```

**Figure 2.4.** Provenance across the translation of `sum`. Left: each WebAssembly instruction at its byte offset in the module, as `lib/wat.js` assembled it. Right: each Mid value, joined to the instruction its `v.loc` names. The red links are the loop's test and arithmetic: `%2 = i32.eqz` came from the byte at 0x2a, `%4 = i32.add` from 0x31, `%5` and `%6` from 0x36 and 0x38. The grey links are control flow: the jump into the loop came from `loop` at 0x26, the branch from `br_if` at 0x2b, and the back edge and the starting 0 from `br $top` at 0x3b, where the translator filled in the loop's arguments (§2.3). The block parameters (`= arg`), the `local.get`s and the `local.set`s have no partner, because those instructions only moved names (§2.4). `ret %3`, `block` and the two `end`s have none either: the toolkit records no position for the return, and the other three only mark where blocks begin and end.

Provenance also marks what a pass added. The counters `profileMid` inserted in §2.7 have no source position, and their history says `created by user`, because `profileMid` is ordinary code that you call, not a pass registered under a name. A pass built with `tk.pass('fuel')` would mark its additions `created by fuel`. PatchOS, the programmable desktop in one HTML file that §3.11 describes, uses the same records in its compiler explorer: clicking an instruction of a running program's code selects the IR value and the source line it came from ([PatchOS](lab:demo?id=patchos)).

## 2.9 The kernel inspector

The pieces of this chapter combine into the tool the rest of the book uses to look at what a kernel does to a guest. The inspector:

1. assembles a guest program with `lib/wat.js`;
2. lifts it to Mid with the toolkit's front end, which validates it first;
3. optionally instruments it with `profileMid`;
4. runs it on the teaching machine, on the browser's engine and on Mid's interpreter, and compares the results;
5. prints the Mid with each value's source byte, or marks it as added.

This is the function in `lib/inspect.js`:

```js
function inspect(src, name, args, { instrument = false } = {}) {
  const { bytes } = wat.withMap(src), c = lift(bytes);
  const layout = instrument ? profileMid(c.ir, c.module, { mode: 'blocks' }) : null;
  const inst = instantiate(c, () => undefined), mid = inst.invoke(name, args)[0];
  const m = new Machine(decode(bytes), {}); m.call(name, args); m.run();
  const native = new WebAssembly.Instance(new WebAssembly.Module(bytes), {}).exports[name](...args);
  const lines = c.ir.fn('f0').blocks.flatMap((b) => b.values().map((v) => ({ text: String(v), at: v.loc && v.loc.where, how: v.history()[0] })));
  return { results: [m.result, native, mid], steps: m.counters.steps, lines, layout, inst };
}
```

> **Try it.** Open [the kernel inspector](lab:sketch?id=02-bench/inspector&program=total&instrument=true). On the right is `total` after instrumentation, with the five-value counters in red and every original value carrying its source byte. The footer shows the three engines agreeing on 21 and the block counts 1, 4, 3 and 1. Untick `instrument` and the red lines disappear, while the result and the original values' offsets stay the same. Then choose `sum` and move `a`, its argument $n$: the three engines agree for every $n$ the slider offers.

This is the bench in the sense the preface promised. In Chapter 4 the inspector will show a bounds-check pass, in Chapter 6 a fuel pass, and in Chapter 12 what the kernel has proved about each instruction before running it. Each time the question is the same: what did the kernel add, where did each value come from, and do the engines still agree?

The frontier of this chapter is the idea that a kernel's transformations can be made explainable as a matter of course. Provenance in compilers is usually a debugging aid. In an operating system that rewrites code it is also an audit trail: it says which instructions the kernel added, which pass added them, and which source line each surviving instruction belongs to. Chapter 15 returns to it for tracing, and Chapter 22 for verification.

## 2.10 Toward a reusable API

```js
lift(bytes) → { module, ir }                        // lib/ctk.js: validate, then translate every function to Mid
ir.fn('f0') → fn; String(fn); fn.blocks; b.params; b.terminator; v.history(); v.loc
ir.run(name, args) → results                        // Mid's interpreter, for functions without memory or imports
instantiate(c, resolve) → inst; inst.invoke(name, args); inst.export('memory').value.u8
tk.pass(name).each((v) => …); ir.apply(pass)         // a compiler pass over every value
tk.seq(tk.std.fold, tk.std.dce)                     // constant folding, then dead-code elimination
profileMid(ir, module, { mode: 'blocks' }) → layout // instrumentation: a counter per block in the program's memory
readProfile(layout, region) → { functions, blocks } // read the counters back
toSSA(module) → { lines, steps }; midText(r)        // lib/ssa.js: straight-line stack code to SSA, step by step
differential(bytes, name, inputs) → { inputs, engines, disagreements }   // lib/diff.js
pairs(random, seed) → [[a, b], …]                   // the boundary pairs and seeded random pairs of §2.5
```

## Key points

- Many operating-system mechanisms are transformations of the guest's code: bounds checks (Chapter 4), fuel counters, save points, verifiers (Chapter 12). A kernel needs a compiler, and a compiler works on an intermediate representation.
- WebAssembly keeps values on an implicit stack, eBPF in a few reusable registers, and Mid in named values defined once. The last is the easiest form to analyse and change.
- In static single assignment every value has exactly one definition, so the source of any value is found by following its name.
- A basic block runs from one entry to one terminator; the control-flow graph connects blocks. Block parameters carry values that change around a loop, with each jump passing the arguments.
- Translating stack code to SSA runs the stack on names instead of values: operations emit SSA lines, and local reads and writes only move names.
- Every Mid operation has an executable meaning, so a program can be run before and after any change. Agreement between engines checks engines and transformations; a reference specification checks the program.
- Instrumentation adds code that observes or limits a program without changing what it computes. Mid's `profileMid` adds five values per block, and its counters match the teaching machine's count of executed instructions.
- Provenance records, for each value, what created it and the byte it came from, so a kernel's reports about a changed program can be mapped back to the program its author wrote.

## Further reading

- [Cooper and Torczon, Engineering a Compiler](lab:demo?id=cooper22): chapters on IRs, SSA construction and the passes built on them; the standard text.
- [Cytron et al., 1991](lab:demo?id=cytron91): the paper that made SSA practical, with φ-functions placed by dominance frontiers.
- [Braun et al., 2013](lab:demo?id=braun13): SSA built during translation, block by block, as the toolkit's WebAssembly front end does.
- [Siek, Essentials of Compilation](lab:demo?id=siek23): a compiler grown one pass at a time, the incremental style this book borrows.
- [Cornell CS 6120](lab:demo?id=cs6120): a free course on IRs, SSA and optimization, with the Bril teaching IR.
- [McKeeman, Differential Testing for Software](lab:demo?id=mckeeman98): the method of §2.5 and its limits.
- [Wahbe et al., 1993](lab:demo?id=wahbe93): software fault isolation (Chapter 4), the first OS mechanism built as a code transformation.
- [Møller and Schwartzbach, Static Program Analysis](lab:demo?id=spa): the theory of analyses over IRs, needed for the verifier (Chapter 12).
- [The compiler-toolkit guide](lab:demo?id=ctk): sections 2 to 6 for IRs, fragments and passes, and section 13 for provenance and traces.
- [Guerra and Dubroy, WebAssembly from the Ground Up](lab:demo?id=wasmgroundup): a compiler that emits WebAssembly bytes directly.
