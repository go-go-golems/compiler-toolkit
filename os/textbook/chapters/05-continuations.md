# Control as data: threads, coroutines and continuations

A program that waits, for a key, a timer or another program, should not hold the processor while it waits. To set a waiting computation aside and run another, a kernel must keep "where this computation is and what it will do next" as data, and later turn that data back into a running computation. This chapter treats that state, a stack and a place in the code, as a value. It defines threads and the context switch, shows what goes wrong when programs are rewritten by hand to avoid waiting, and introduces the continuation, the rest of a computation as something a kernel can hold. It then builds OS-2, a cooperative kernel whose programs call yield, sleep and a getc that waits, and which keeps every waiting program as a suspended machine. Finally it measures what the same mechanism costs on the browser's engine, which cannot suspend a call, under Binaryen's Asyncify transformation, and describes the stack-switching instructions that are replacing it.

## 5.1 A thread is a stack and a place in the code

A thread of control (§4.1) is an execution: the instructions a program executes, one after another. To stop an execution and continue it later, the kernel needs its state at the moment it stops, and that state is small and precise: the chain of calls in progress, each with the function, the instruction to continue at and the values of its locals; and the operand values those calls are working on.

A **thread** is that state as a kernel or a runtime keeps it, so that it can stop a thread of control and continue it later: a stack of frames, the position of the next instruction, and the values in use. The thread of control is the execution; the thread is the record of it. A page's JavaScript has a thread of control but, in this sense, no thread: nothing can save it and continue it later (§5.2). On a real processor the values in use are the registers, the frames live in memory, and two of the registers say where: the stack pointer holds the address of the top of the stack, and the program counter the address of the next instruction. On the teaching machine all of it is in plain sight. Here is `upper` stopped inside its first call of `getc`, condensed from what `m.snapshot()` returns:

```text
frames: [ { func: 2, pc: 3, locals: [0], labels: [block at 0, loop at 1] } ]
stack:  []
status: suspended, pending: getc, which returns one i32
```

Function 2 is `_start` (functions 0 and 1 are the imports), and `pc: 3` is the instruction after `call $getc`, which is at index 2. The local `$c` is still 0, and the open block and loop are recorded, so the machine knows where `br $next` and `br_if $done` will go. That is the whole thread: 263 bytes as JSON.

A **context switch** saves the state of the thread that is running and installs the state of another, so that the processor continues the other one. On hardware the kernel stores the registers, including the stack pointer and the program counter, into a structure it keeps for the thread, and loads another thread's ([OSTEP](lab:demo?id=ostep), chapter 26, walks through it). On the teaching machine there is nothing to store: each `Machine` already holds its own frames and stack, so a kernel switches threads by stepping a different `Machine`. That makes the teaching machine a good place to see what a switch is for, and a misleading place to see what it costs; §5.7 measures the cost on an engine that keeps its stack to itself.

## 5.2 Kernel threads and green threads

Who keeps the thread's state decides what a switch costs and what a waiting thread blocks.

A kernel thread is one the kernel knows about and schedules. When it makes a system call that must wait, the kernel stops that thread and runs another, so other threads of the same process keep running. Every switch passes through the kernel.

A **green thread** is a thread implemented by a library or a language's runtime inside one process, invisible to the kernel. The runtime switches between green threads itself, by saving one stack's state and loading another's, which costs about as much as a function call. The price is that the kernel sees only the process: if one green thread makes a system call that waits, the whole process waits, every green thread with it, unless the runtime takes care never to make such calls.

| | kernel thread | green thread | an async function in JavaScript |
|---|---|---|---|
| who switches | the kernel | the runtime, inside the process | the event loop, at each `await` |
| what a switch costs | a trap into the kernel and back | a stack swap in the process | returning to the event loop, later a call back |
| a call that waits blocks | that thread only | every thread of the process | nothing: there is no call that waits |
| its stack | its own, kept by the kernel | its own, kept by the runtime | none survives an `await`: the state is a heap object |

The third column is where a WebAssembly guest in a browser finds itself. JavaScript has one thread of control per page, and Workers (§4.8) aside, nothing in it may wait: an operation that takes time returns a promise, and the code that needs its result runs later, from the event loop. A guest that calls `os.getc` expects the call to return a byte. If the byte has not been typed yet, the import cannot return it, and it cannot wait for it either.

## 5.3 Stack ripping

The traditional way out is to rewrite the program so that it never waits. Adya, Howell, Theimer, Bolosky and Douceur separated two questions that are usually confused ([Adya et al., 2002](lab:demo?id=adya02)). *Task management* is about when control may pass from one task to another: cooperatively, only at points the task chooses, or at any point, by preemption (Chapter 6). *Stack management* is about where a waiting task's state lives: automatically, on a stack of its own, or manually, in objects the programmer creates. Threads are automatic; event handlers with callbacks are manual.

**Stack ripping** is what manual stack management does to code. Every function that may wait is split at each call that waits; the part after the call becomes a separate function, run when the wait is over; every local that lives across the call moves into an object on the heap, or a closure; a loop that contains a call that waits becomes a chain of callbacks; and when a function starts to wait, every function that calls it has to be split as well, up to the top. Here is `upper` in JavaScript, blocking and ripped:

```js
function upperBlocking(getc, putc) {         // getc() returns a byte, or −1 at the end of input
  for (;;) {
    let c = getc();
    if (c < 0) return;
    if ((c - 97) >>> 0 < 26) c -= 32;        // unsigned: true exactly for a to z, as in upper
    putc(c);
  }
}
function upperRipped(getc, putc, done) {     // getc(k) calls k with the byte when it has one
  getc((c) => {
    if (c < 0) return done();
    if ((c - 97) >>> 0 < 26) c -= 32;
    putc(c);
    upperRipped(getc, putc, done);
  });
}
```

Both write `HI!` for the input `hi!`, and the check script runs both. Compare them line by line. The `for` loop is gone; the loop is now `upperRipped` calling itself from inside the callback. The local `c` lives in the closure. `upperRipped` returns at once, before any byte has been read, so its caller cannot learn when it has finished except by passing `done`, and that caller must be ripped too. For this function the damage is small. For a parser twenty calls deep, which may wait at the bottom, it rewrites the whole program, and the paper calls stack ripping the primary drawback of manual stack management.

## 5.4 Continuations

The callback passed to `getc` in `upperRipped` has a name.

A **continuation** is the rest of a computation from some point, represented as a value: calling it, with the value the computation was waiting for, continues the computation from that point. In `upperRipped`, `(c) => { … }` is the continuation of the call of `getc`: everything the blocking version would have done after `getc` returned, written by hand as a function.

A program written so that every function takes its continuation as an extra argument, and calls it instead of returning, is in **continuation-passing style** (CPS). `upperRipped` is CPS for one call. Appel's compiler for Standard ML used CPS for its whole intermediate representation, because in it every transfer of control, a call, a return, a jump or an exception, becomes the same thing, a call of a known function with arguments ([Appel, 1992](lab:demo?id=appel92)). The compiler can then treat control as data like any other.

Continuations differ in how often they may be used. A **one-shot continuation** may be resumed at most once: after that the computation it held has moved on, and the continuation is used up. A multi-shot continuation may be resumed several times, each time starting another copy of the same future. One-shot continuations are what a kernel needs, since a system call returns once, and they are cheap, because resuming one can reuse its stack instead of copying it.

Continuations entered operating systems as a way to save memory. In Mach, an operating-system kernel from Carnegie Mellon, every thread blocked inside the kernel held a kernel stack, the stack a thread uses while the kernel runs on its behalf, only to remember where to continue. Draves, Bershad, Rashid and Dean let a thread that is about to block name a function to run when it resumes, together with the little state that function needs, so that the kernel can discard the blocked thread's stack or hand it straight to the next thread to run ([Draves et al., 1991](lab:demo?id=draves91)). The redesigned kernel used 85% less space per thread, and made calls into another address space 14% faster and exception handling more than 60% faster. A blocked thread had become a continuation, and the continuation was smaller than the stack.

## 5.5 A suspended machine is a one-shot continuation

The teaching machine was built so that this chapter could use it this way. A host function may return `Machine.SUSPEND` instead of a value. The machine then stops at the call, with status `suspended`, and keeps everything: the frames, the operand stack, the memory. Later the kernel calls `m.resume(value)`, which completes the call with `value` as its result, and the next `m.run()` continues the program as if the call had just returned.

```js
const out = [];
const m = new Machine(decode(wat(P.upper)), { os: { putc: (c) => out.push(c), getc: () => Machine.SUSPEND } });
m.call('_start').run();          // m.status === 'suspended': upper waits inside its first getc
m.resume(104);                   // complete the call with 'h'
m.resume(105);                   // Error: resume: the machine is running, not suspended
m.run();                         // upper writes 'H' and suspends at its next getc
```

The suspended machine is the continuation of the call of `getc`, and it is one-shot: the second `resume` fails, because the first used it up. Nothing had to be rewritten. `upper` is the program of Chapter 1, unchanged, and it waits the way the blocking version of §5.3 waits, while the host, not the guest, decides what happens in the meantime.

A **coroutine** is a function whose execution can be suspended at points it chooses and later resumed at the same point with its locals intact. JavaScript's generators are coroutines: `yield` suspends one and `next(v)` resumes it. With `Machine.SUSPEND`, every guest is a coroutine of the kernel, and each import that suspends is one of its yield points.

> **Exercise.** Turn a guest into a generator. Write a WAT program that calls an import `gen.put(v)` for $v = 1, 2, \ldots, 5$, and a host loop that collects the values by suspending the machine in each call and resuming it at once. How many crossings and how many extra steps does each value cost? (Shape of the answer: one crossing per value, plus one for `_start`; no extra steps, because suspending and resuming execute no instructions.)

A multi-shot continuation can be built from a one-shot one by copying it before it is used. `m.snapshot()` copies the whole machine as plain data, and `Machine.restore` builds a new machine from the copy. Resume one copy with `h` and another with `x`, and the same suspended `upper` has two futures: one writes `H`, the other `X`. Copying is what makes multi-shot continuations expensive. The snapshot of `upper` is 263 bytes of JSON because `upper` has no memory; the snapshot of `sort` from Chapter 4, suspended at its first `getc`, is 131,340 bytes, because it includes the program's page of linear memory (about two characters per byte: JSON writes the page as a list of numbers). A snapshot is more than a continuation: it is a whole process, a fact Chapters 18 and 20 build on.

<!-- fig:05-continuations/frames -->
```svg
<svg viewBox="0 0 680 260" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="16" y="18" class="lbl mut">deep(3) suspended in getc: m.snapshot().frames, innermost first</text><rect x="16" y="30" width="420" height="24" class="f-sel acc" stroke-width="1"/><text x="24" y="46" class="acc">call os.getc: suspended, waiting for one i32</text><rect x="16" y="62" width="420" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="24" y="78" class="b" font-family="ui-monospace, Menlo, Consolas, monospace">$f3</text><text x="96" y="78" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">pc 1, continues at: end</text><text x="24" y="94" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">no locals</text><rect x="16" y="110" width="420" height="40" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="24" y="126" class="b" font-family="ui-monospace, Menlo, Consolas, monospace">$f2</text><text x="96" y="126" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">pc 1, continues at: end</text><text x="24" y="142" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">no locals</text><rect x="16" y="158" width="420" height="40" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="24" y="174" class="b" font-family="ui-monospace, Menlo, Consolas, monospace">$f1</text><text x="96" y="174" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">pc 1, continues at: end</text><text x="24" y="190" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">no locals</text><rect x="16" y="206" width="420" height="40" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="24" y="222" class="b" font-family="ui-monospace, Menlo, Consolas, monospace">_start</text><text x="96" y="222" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">pc 3, continues at: local.tee $c</text><text x="24" y="238" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">locals: $c = 72 ('H')</text><text x="428" y="238" class="mut" text-anchor="end" font-size="10">open: block at 0, loop at 1</text><text x="460" y="46" class="lbl mut">what the kernel holds</text><text x="460" y="74">the Machine itself</text><text x="460" y="94">status: suspended</text><text x="460" y="114">pending: getc, one i32 result</text><text x="460" y="134">operand stack: empty</text><text x="460" y="154">memory: 0 bytes</text><text x="460" y="174" class="acc">as JSON: 448 bytes</text><text x="460" y="194">resume(v): getc returns v</text></svg>
```

**Figure 5.1.** A continuation as the teaching machine keeps it: `deep(3)`, a version of `upper` whose `getc` is called three functions deep, suspended at its second read after writing `H`. Left: its four frames, as `m.snapshot()` returns them, innermost at the top, each with the instruction it will continue at; `$c` in `_start` still holds 72, the `H` it wrote. Right: everything the kernel keeps for it. Resuming it is one call, `resume`, and costs no instructions; §5.7 shows the same suspension on an engine that cannot keep it.

> **Try it.** Open [the continuation viewer](lab:sketch?id=05-continuations/stack&depth=3&step=31). `deep(3)` has just called `getc` from `$f3` and the kernel has suspended it: the four frames on the left are its continuation, frozen. Step forward: the kernel resumes it with `i`, the call returns, and the frames unwind one by one as `$f3`, `$f2` and `$f1` return the byte to `_start`. Set `depth` to 0 and step to the suspension again: the continuation is one frame.

## 5.6 OS-2: a kernel where programs wait

OS-2 "Fibers" is OS-0's console and OS-1's several programs, plus the ability to set a waiting program aside. A fiber is Adya's name, and Windows's, for a thread scheduled cooperatively inside one process; OS-2's processes are fibers in that sense. Its system calls are four imports:

| import | what it does | when the process waits |
|---|---|---|
| `os.putc(c)` | writes a byte to the console | never |
| `os.getc() → c` | returns the next input byte, or −1 when the input has ended | when no byte has arrived yet |
| `os.yield()` | gives up the processor; the process may run again at once | until its turn comes again |
| `os.sleep(t)` | waits until the clock has advanced `t` ticks | for `t` ticks |

A call that waits returns `Machine.SUSPEND`, and the kernel files the suspended machine under what it waits for: the input, the clock, or simply its turn. The **run queue** is the list of processes that are ready to run, in the order the kernel will run them. A process that yields goes to its back; a process whose byte arrives or whose sleep ends joins it there too. OS-2 uses **cooperative scheduling**: the process at the front of the run queue runs until it gives up the processor, by waiting in a system call, by yielding or by ending, and nothing takes the processor from it before that. The clock counts ticks, one per instruction executed by any process; when every process waits, the kernel moves the clock straight to the next event and counts the gap as idle ticks.

Here is the heart of `lib/os2.js`, condensed:

```js
getc: () => {
  deliver();                                      // move arrived input into the buffer, wake waiting readers
  if (K.inbuf.length) return K.inbuf.shift();     // a byte is there: no waiting
  if (closed()) return -1;
  p.state = 'input'; K.waiters.push(p);           // file the process under the input
  return SUSPEND;                                 // the machine stops at the call, intact
},
// the scheduler
const p = K.runq.shift();
if (last && last !== p) K.counters.switches++;    // a context switch
if (!p.started) { p.m.call('_start'); p.started = true; } else p.m.resume(p.resumeWith);
while (p.m.running) { p.m.step(); K.clock++; }    // cooperative: it runs until it gives the processor up
```

When a byte arrives, `deliver` takes the first waiting reader, sets `resumeWith` to the byte and puts the reader on the run queue; when its turn comes, `resume` completes its call of `getc` with the byte. A yield is the same with no value. Running another process after a suspension is a context switch in the sense of §5.1, and the kernel's only work for it is to choose the next `Machine` to step.

Two copies of `ticker`, a program that writes a letter and yields, three times, show the run queue at work. Started as `a` and `b`, they write `ababab`, in 86 steps and 14 crossings, with 7 switches: each yield sends the yielder to the back of the queue behind the other.

A real mix needs waiting. Take `upper`, reading input that someone types slowly, `h` at tick 200, `i` at 400 and `!` at 600; `ticker`, writing `a` five times with a yield after each; and `dozer`, writing `z` three times with a sleep of 150 ticks after each. OS-2 runs them together. For comparison, the same kernel with the policy `blocking` runs them without continuations: a call that must wait keeps the processor while the clock runs (busy ticks), yield does nothing, and the processes run one after another, the way OS-0 and Chapter 4's kernel would.

| policy | console | ticks in all | steps | idle | busy | switches | `ticker` ends | `dozer` ends | `upper` ends |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| OS-2 (`fibers`) | `azaaaazHzI!` | 619 | 173 | 446 | 0 | 9 | 80 | 505 | 619 |
| `blocking` | `HI!aaaaazzz` | 1,183 | 173 | 0 | 1,010 | 2 | 687 | 1,183 | 620 |

Both policies execute the same 173 instructions. The difference is what happens while somebody waits. Under `blocking`, 1,010 ticks pass with one process holding the processor and doing nothing, and `ticker`, which never needed to wait at all, finishes at tick 687 instead of 80. Under OS-2 the waiting is idle time that nobody is prevented from using: `ticker` runs while `upper` waits for its first byte, and the whole mix ends when its last input has been read.

<!-- fig:05-continuations/os2run -->
```svg
<svg viewBox="0 0 680 312" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="80" y="22" class="b">OS-2: a wait gives the processor away: 619 ticks, console "azaaaazHzI!"</text><line x1="176.4" y1="30" x2="176.4" y2="40" class="acc" stroke-width="2"/><line x1="272.7" y1="30" x2="272.7" y2="40" class="acc" stroke-width="2"/><line x1="369.1" y1="30" x2="369.1" y2="40" class="acc" stroke-width="2"/><text x="16" y="60" font-family="ui-monospace, Menlo, Consolas, monospace">upper</text><line x1="80" y1="56" x2="378.3" y2="56" class="mut" stroke-width="1"/><text x="16" y="86" font-family="ui-monospace, Menlo, Consolas, monospace">ticker</text><line x1="81.4" y1="82" x2="118.5" y2="82" class="mut" stroke-width="1"/><text x="16" y="112" font-family="ui-monospace, Menlo, Consolas, monospace">dozer</text><line x1="85.8" y1="108" x2="323.3" y2="108" class="mut" stroke-width="1"/><rect x="80" y="50" width="1.4" height="12" class="f-ink" stroke="none"/><rect x="81.4" y="76" width="4.3" height="12" class="f-ink" stroke="none"/><rect x="85.8" y="102" width="4.8" height="12" class="f-ink" stroke="none"/><rect x="90.6" y="76" width="27.9" height="12" class="f-ink" stroke="none"/><rect x="162.4" y="102" width="6.3" height="12" class="f-ink" stroke="none"/><rect x="176.4" y="50" width="9.2" height="12" class="f-ink" stroke="none"/><rect x="240.4" y="102" width="6.3" height="12" class="f-ink" stroke="none"/><rect x="272.7" y="50" width="9.2" height="12" class="f-ink" stroke="none"/><rect x="318.5" y="102" width="4.8" height="12" class="f-ink" stroke="none"/><rect x="369.1" y="50" width="9.2" height="12" class="f-ink" stroke="none"/><text x="80" y="156" class="b">without continuations: a wait holds the processor: 1,183 ticks, console "HI!aaaaazzz"</text><line x1="176.4" y1="164" x2="176.4" y2="174" class="acc" stroke-width="2"/><line x1="272.7" y1="164" x2="272.7" y2="174" class="acc" stroke-width="2"/><line x1="369.1" y1="164" x2="369.1" y2="174" class="acc" stroke-width="2"/><text x="16" y="194" font-family="ui-monospace, Menlo, Consolas, monospace">upper</text><line x1="80" y1="190" x2="378.7" y2="190" class="mut" stroke-width="1"/><text x="16" y="220" font-family="ui-monospace, Menlo, Consolas, monospace">ticker</text><line x1="378.7" y1="216" x2="411" y2="216" class="mut" stroke-width="1"/><text x="16" y="246" font-family="ui-monospace, Menlo, Consolas, monospace">dozer</text><line x1="411" y1="242" x2="650" y2="242" class="mut" stroke-width="1"/><rect x="81" y="184" width="95.4" height="12" class="f-acc" stroke="none"/><rect x="185.5" y="184" width="87.2" height="12" class="f-acc" stroke="none"/><rect x="281.9" y="184" width="87.2" height="12" class="f-acc" stroke="none"/><rect x="415.4" y="236" width="72.3" height="12" class="f-acc" stroke="none"/><rect x="493.9" y="236" width="72.3" height="12" class="f-acc" stroke="none"/><rect x="572.4" y="236" width="72.3" height="12" class="f-acc" stroke="none"/><rect x="80" y="184" width="1" height="12" class="f-ink" stroke="none"/><rect x="176.4" y="184" width="9.2" height="12" class="f-ink" stroke="none"/><rect x="272.7" y="184" width="9.2" height="12" class="f-ink" stroke="none"/><rect x="369.1" y="184" width="9.6" height="12" class="f-ink" stroke="none"/><rect x="378.7" y="210" width="32.3" height="12" class="f-ink" stroke="none"/><rect x="411" y="236" width="4.3" height="12" class="f-ink" stroke="none"/><rect x="487.6" y="236" width="6.3" height="12" class="f-ink" stroke="none"/><rect x="566.2" y="236" width="6.3" height="12" class="f-ink" stroke="none"/><rect x="644.7" y="236" width="5.3" height="12" class="f-ink" stroke="none"/><line x1="80" y1="272" x2="650" y2="272" class="ink" stroke-width="1"/><line x1="80" y1="272" x2="80" y2="276" class="ink" stroke-width="1"/><text x="80" y="288" class="mut" text-anchor="middle">0</text><line x1="176.4" y1="272" x2="176.4" y2="276" class="ink" stroke-width="1"/><text x="176.4" y="288" class="mut" text-anchor="middle">200</text><line x1="272.7" y1="272" x2="272.7" y2="276" class="ink" stroke-width="1"/><text x="272.7" y="288" class="mut" text-anchor="middle">400</text><line x1="369.1" y1="272" x2="369.1" y2="276" class="ink" stroke-width="1"/><text x="369.1" y="288" class="mut" text-anchor="middle">600</text><line x1="465.5" y1="272" x2="465.5" y2="276" class="ink" stroke-width="1"/><text x="465.5" y="288" class="mut" text-anchor="middle">800</text><line x1="561.8" y1="272" x2="561.8" y2="276" class="ink" stroke-width="1"/><text x="561.8" y="288" class="mut" text-anchor="middle">1,000</text><line x1="650" y1="272" x2="650" y2="276" class="ink" stroke-width="1"/><text x="650" y="288" class="mut" text-anchor="middle">1,183</text><text x="650" y="304" class="mut" text-anchor="end">ticks; red marks at the top of each panel: input arrives</text></svg>
```

**Figure 5.2.** The mix of `upper`, `ticker` and `dozer` under the two policies, one lane per process against the clock. Black bars: the process executes instructions. Thin lines: it waits, for input or for its sleep to end, without the processor. Red bars: it waits while holding the processor (busy ticks). The red ticks at the top are the three input arrivals. Top: OS-2, where every wait releases the processor. Bottom: `blocking`, where each process runs to completion in turn and every wait is a red bar.

> **Try it.** Open [the OS-2 stepper](lab:sketch?id=05-continuations/os2&scenario=mix&step=3). It is paused at the first switch: `upper` has asked for a byte, none has arrived, and it sits in the waiting list while `ticker` runs. Step on and watch the run queue: `ticker` yields to `dozer`, `dozer` goes to sleep, and from tick 80 the kernel idles until the next event. Then set `scenario` to `mix-blocking` and step through the same programs without continuations.

Cooperative scheduling has a weakness, and OS-2 has it too. A process that never waits and never yields keeps the processor until it ends. `greedy` counts down from 2,000 without making a system call, which takes 16,010 steps. Run with `upper`, whose `x` arrives at tick 100, it delays the echo of that byte to tick 16,029: the byte waited 15,929 ticks, because neither `upper` nor the kernel could run until `greedy` ended. A program that loops forever, like Chapter 1's `spin`, would stop OS-2 entirely. Taking the processor back from a program that will not give it up is the subject of Chapter 6.

> **Try it.** In [the OS-2 stepper](lab:sketch?id=05-continuations/os2&scenario=greedy&step=1), `greedy` is running and `upper` is next in the run queue. Step once: the clock jumps from 0 to 16,010 in a single event. Only then does the kernel itself run again, notice the `x` that arrived at tick 100, and let `upper` echo it.

> **Exercise.** Add `os.wait_input()` to OS-2: it waits until at least one byte has arrived, but does not consume it. Which kernel list does a process that calls it go on, and what value does `resume` complete the call with? Then write `getc` in terms of `wait_input` and a call that never waits. (Shape of the answer: a second waiting list, or a flag on the entries of the first; `resume` with no value, since the call returns nothing; the new `getc` loops at most twice.)

## 5.7 On the browser's engine: Asyncify

The browser's engine has no `Machine.SUSPEND`. A JavaScript function called as an import must return a value, and the guest's frames are on the engine's own stack, which JavaScript cannot see or save. For years the way around this has been to rewrite the guest so that it can save its own stack.

**Asyncify** is a transformation of a whole WebAssembly module, part of Binaryen, a compiler and optimizer for WebAssembly, that instruments its functions so that the host can suspend the module while it is inside an import, and resume it later ([Zakai, 2019](lab:demo?id=zakai19)). It works by unwinding and rewinding. An import that wants to wait calls the module's export `asyncify_start_unwind(DATA)` and returns. Every instrumented function, on getting control back from a call, checks a global; seeing that the module is unwinding, it writes its locals and which call it was in into the save area at `DATA` and returns at once, and so on up to `_start`, which returns to the host. The host calls `asyncify_stop_unwind` and keeps the save area. To resume, the host calls `asyncify_start_rewind(DATA)` and calls `_start` again. Every function now reads its saved locals back and skips forward to the call it was in, running only the code the pass added, until the import itself is called a second time; the import calls `asyncify_stop_rewind` and returns the value the program was waiting for. The transformation is stack ripping done by a compiler. Figure 5.3 shows what it saved for the suspension of Figure 5.1.

<!-- fig:05-continuations/savearea -->
```svg
<svg viewBox="0 0 680 224" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="16" y="18" class="lbl mut">linear memory of deep(3) after Asyncify unwound it in getc</text><text x="86" y="30" class="mut" text-anchor="middle" font-size="10">first word</text><text x="156" y="30" class="mut" text-anchor="middle" font-size="10">second word</text><text x="16" y="50" font-family="ui-monospace, Menlo, Consolas, monospace">16</text><rect x="52" y="34" width="70" height="24" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="87" y="50" text-anchor="middle" font-family="ui-monospace, Menlo, Consolas, monospace">56</text><rect x="122" y="34" width="70" height="24" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="157" y="50" text-anchor="middle" font-family="ui-monospace, Menlo, Consolas, monospace">1024</text><text x="204" y="50" class="mut" font-size="10">header: the saved data ends at 56; the save area ends at 1024</text><text x="16" y="84" font-family="ui-monospace, Menlo, Consolas, monospace">24</text><rect x="52" y="68" width="70" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="87" y="84" text-anchor="middle" font-family="ui-monospace, Menlo, Consolas, monospace">0</text><rect x="122" y="68" width="70" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="157" y="84" text-anchor="middle" font-family="ui-monospace, Menlo, Consolas, monospace">0</text><text x="204" y="79" class="b" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">saved by $f3</text><text x="204" y="91" class="mut" font-size="10">call site 0 (its only call that can wait); then the pass's local for the call's result</text><text x="16" y="118" font-family="ui-monospace, Menlo, Consolas, monospace">32</text><rect x="52" y="102" width="70" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="87" y="118" text-anchor="middle" font-family="ui-monospace, Menlo, Consolas, monospace">0</text><rect x="122" y="102" width="70" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="157" y="118" text-anchor="middle" font-family="ui-monospace, Menlo, Consolas, monospace">0</text><text x="204" y="113" class="b" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">saved by $f2</text><text x="204" y="125" class="mut" font-size="10">call site 0 (its only call that can wait); then the pass's local for the call's result</text><text x="16" y="152" font-family="ui-monospace, Menlo, Consolas, monospace">40</text><rect x="52" y="136" width="70" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="87" y="152" text-anchor="middle" font-family="ui-monospace, Menlo, Consolas, monospace">0</text><rect x="122" y="136" width="70" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="157" y="152" text-anchor="middle" font-family="ui-monospace, Menlo, Consolas, monospace">0</text><text x="204" y="147" class="b" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">saved by $f1</text><text x="204" y="159" class="mut" font-size="10">call site 0 (its only call that can wait); then the pass's local for the call's result</text><text x="16" y="186" font-family="ui-monospace, Menlo, Consolas, monospace">48</text><rect x="52" y="170" width="70" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="87" y="186" text-anchor="middle" font-family="ui-monospace, Menlo, Consolas, monospace">0</text><rect x="122" y="170" width="70" height="24" class="f-sel acc" stroke-width="1"/><text x="157" y="186" class="acc" text-anchor="middle" font-family="ui-monospace, Menlo, Consolas, monospace">72</text><text x="204" y="181" class="b" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">saved by _start</text><text x="204" y="193" class="mut" font-size="10">call site 0 (its only call that can wait); then $c, the byte it last wrote</text><text x="16" y="212" class="mut">32 bytes in all, 8 per frame; written innermost first while unwinding, read back in reverse while rewinding</text></svg>
```

**Figure 5.3.** The suspension of Figure 5.1 as Asyncify keeps it, read back from the linear memory of the asyncified `deep(3)` on the browser's engine. The two-word header at address 16 says where the saved data ends (56) and where the save area ends (1024). Below it, each frame wrote 8 bytes while unwinding, innermost first: the call site, which numbers the call the function was in (each has only one call that can wait, number 0), and one local. For `_start` the local is `$c`, 72. The three `$f` functions have no locals of their own, but the pass's rewriting gives each a local that holds the result of its call, and that local is saved too, so a frame costs 8 bytes even with no locals.

The npm package `binaryen` contains the pass. This chapter ran its version 132 over `upper` and over `deep(d)`, which calls `getc` through `d` extra functions, with `asyncify-imports` naming `os.getc`, `os.yield` and `os.sleep`, the imports that may wait. The outputs are in `lib/asyncified-05.js`, and both the teaching machine and the browser's engine run them. Sizes first; `-O1` is Binaryen's basic level of optimization:

| module | `upper` | per extra frame of `deep(d)` |
|---|---:|---:|
| as `lib/wat.js` assembles it | 109 bytes | +6 bytes |
| after Binaryen's `-O1` alone | 104 bytes, 22 instructions | +6 bytes, +2 instructions |
| after Asyncify, optimize level 0 | 567 bytes | +177 bytes |
| after Asyncify, optimize level 1 | 505 bytes, 147 instructions | +159 bytes, +79 instructions |

Each function that can reach an import that waits gains code to save its locals, code to restore them, and a test of the global around every call that can unwind. Even with no suspension at all, the instrumented `upper` executes 151 steps where the plain one executes 60, for the input `hi!` delivered at once: every call of `getc` is surrounded by checks of the state global. Here is the cost of a suspension, measured on the teaching machine, against the depth $d$:

| | `upper` ($d = 0$) | $d = 1$ | $d = 2$ | $d = 4$ | $d = 8$ |
|---|---:|---:|---:|---:|---:|
| Asyncify: steps added by one suspension and its resumption | 108 | 173 | 238 | 368 | 628 |
| Asyncify: bytes saved in linear memory | 8 | 16 | 24 | 40 | 72 |
| Asyncify: crossings added | 6 | 6 | 6 | 6 | 6 |
| teaching machine, `Machine.SUSPEND`: steps added | 0 | 0 | 0 | 0 | 0 |

$$ \text{steps per suspension} = 108 + 65d, \qquad \text{bytes saved} = 8 + 8d . $$

The six extra crossings are the four control calls (start and stop unwinding, start and stop rewinding), the second call of `_start` and the second call of the import. On the teaching machine a suspension costs no steps, because the interpreter's stack is already data and the kernel simply keeps it. Asyncify pays for every frame between the import and `_start` twice, once to save it and once to restore it, and pays for the instrumentation on every call even when nothing suspends.

<!-- fig:05-continuations/asyncify -->
```svg
<svg viewBox="0 0 680 220" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="56" y="16" class="lbl mut">module size, bytes</text><text x="400" y="16" class="lbl mut">steps added by one suspension</text><line x1="52" y1="180" x2="306" y2="180" class="hair" stroke-width="1"/><text x="48" y="184" class="mut" text-anchor="end">0</text><line x1="52" y1="142.5" x2="306" y2="142.5" class="hair" stroke-width="1"/><text x="48" y="146.5" class="mut" text-anchor="end">500</text><line x1="52" y1="105" x2="306" y2="105" class="hair" stroke-width="1"/><text x="48" y="109" class="mut" text-anchor="end">1000</text><line x1="52" y1="67.5" x2="306" y2="67.5" class="hair" stroke-width="1"/><text x="48" y="71.5" class="mut" text-anchor="end">1500</text><line x1="52" y1="30" x2="306" y2="30" class="hair" stroke-width="1"/><text x="48" y="34" class="mut" text-anchor="end">2000</text><line x1="396" y1="180" x2="650" y2="180" class="hair" stroke-width="1"/><text x="392" y="184" class="mut" text-anchor="end">0</text><line x1="396" y1="137.1" x2="650" y2="137.1" class="hair" stroke-width="1"/><text x="392" y="141.1" class="mut" text-anchor="end">200</text><line x1="396" y1="94.3" x2="650" y2="94.3" class="hair" stroke-width="1"/><text x="392" y="98.3" class="mut" text-anchor="end">400</text><line x1="396" y1="51.4" x2="650" y2="51.4" class="hair" stroke-width="1"/><text x="392" y="55.4" class="mut" text-anchor="end">600</text><line x1="56" y1="142.1" x2="306" y2="46.7" class="acc dash" stroke-width="1"/><line x1="400" y1="156.9" x2="650" y2="45.4" class="acc dash" stroke-width="1"/><circle cx="56" cy="171.8" r="2.6" class="f-ink"/><circle cx="56" cy="172.2" r="4.2" class="mut" fill="none" stroke-width="1.2"/><circle cx="56" cy="142.1" r="2.6" class="f-acc"/><circle cx="400" cy="156.9" r="2.6" class="f-acc"/><circle cx="400" cy="180" r="2.6" class="f-ink"/><circle cx="87.3" cy="171.4" r="2.6" class="f-ink"/><circle cx="87.3" cy="171.8" r="4.2" class="mut" fill="none" stroke-width="1.2"/><circle cx="87.3" cy="130.2" r="2.6" class="f-acc"/><circle cx="431.3" cy="142.9" r="2.6" class="f-acc"/><circle cx="431.3" cy="180" r="2.6" class="f-ink"/><circle cx="118.5" cy="170.9" r="2.6" class="f-ink"/><circle cx="118.5" cy="171.3" r="4.2" class="mut" fill="none" stroke-width="1.2"/><circle cx="118.5" cy="118.3" r="2.6" class="f-acc"/><circle cx="462.5" cy="129" r="2.6" class="f-acc"/><circle cx="462.5" cy="180" r="2.6" class="f-ink"/><circle cx="149.8" cy="170.5" r="2.6" class="f-ink"/><circle cx="149.8" cy="170.9" r="4.2" class="mut" fill="none" stroke-width="1.2"/><circle cx="149.8" cy="106.4" r="2.6" class="f-acc"/><circle cx="493.8" cy="115.1" r="2.6" class="f-acc"/><circle cx="493.8" cy="180" r="2.6" class="f-ink"/><circle cx="181" cy="170" r="2.6" class="f-ink"/><circle cx="181" cy="170.4" r="4.2" class="mut" fill="none" stroke-width="1.2"/><circle cx="181" cy="94.4" r="2.6" class="f-acc"/><circle cx="525" cy="101.1" r="2.6" class="f-acc"/><circle cx="525" cy="180" r="2.6" class="f-ink"/><circle cx="306" cy="168.2" r="2.6" class="f-ink"/><circle cx="306" cy="168.6" r="4.2" class="mut" fill="none" stroke-width="1.2"/><circle cx="306" cy="46.7" r="2.6" class="f-acc"/><circle cx="650" cy="45.4" r="2.6" class="f-acc"/><circle cx="650" cy="180" r="2.6" class="f-ink"/><text x="302" y="36.7" class="acc" text-anchor="end">Asyncify, -O1: 505 + 159d</text><text x="302" y="154.2" class="mut" text-anchor="end">as assembled, and -O1 alone: about 109 + 6d</text><text x="646" y="35.4" class="acc" text-anchor="end">Asyncify: 108 + 65d</text><text x="646" y="170" text-anchor="end">Machine.SUSPEND: 0</text><text x="56" y="196" class="mut" text-anchor="middle">0</text><text x="400" y="196" class="mut" text-anchor="middle">0</text><text x="118.5" y="196" class="mut" text-anchor="middle">2</text><text x="462.5" y="196" class="mut" text-anchor="middle">2</text><text x="181" y="196" class="mut" text-anchor="middle">4</text><text x="525" y="196" class="mut" text-anchor="middle">4</text><text x="243.5" y="196" class="mut" text-anchor="middle">6</text><text x="587.5" y="196" class="mut" text-anchor="middle">6</text><text x="306" y="196" class="mut" text-anchor="middle">8</text><text x="650" y="196" class="mut" text-anchor="middle">8</text><text x="306" y="210" class="mut" text-anchor="end">d, extra frames</text><text x="650" y="210" class="mut" text-anchor="end">d, extra frames</text></svg>
```

**Figure 5.4.** What Asyncify costs, against the number $d$ of extra frames between `_start` and `getc`. Left: module size in bytes, as assembled (black dots), after `-O1` alone (grey rings, a few bytes smaller) and after Asyncify at optimize level 1 (red), with the fitted line $505 + 159d$. Right: steps that one suspension and resumption add on the teaching machine, under Asyncify (red, $108 + 65d$) and under `Machine.SUSPEND` (black, 0). Every dot is a measurement and lies on its line.

The check runs every asyncified program on the browser's engine too, with the same driver, and requires the same output and the same crossings and saved bytes as on the teaching machine. So OS-2's mechanism, a guest suspended inside a system call and resumed with the answer, works on an engine that cannot suspend anything, at the price of a module five times larger and a hundred steps or more per suspension. Zakai's measurements on real programs are kinder than these small ones: code typically about 50% larger, speed tracking size, with outliers such as SQLite at about five times slower; telling the pass which imports can wait matters, because only functions that can reach them are instrumented.

## 5.8 Suspending in the engine: effect handlers, JSPI and stack switching

Two newer mechanisms let the engine itself suspend a guest, so the module needs no rewriting. The second is built on an idea that also describes what OS-2 does, so the idea comes first.

An **effect handler** is code installed around a computation that receives control when the computation performs an effect, an operation the computation names but does not implement, together with the computation's continuation at that point; the handler decides whether to resume the continuation, when, and with what value. An exception handler is the special case that never resumes. OS-2 already works this way. `getc` names an operation that the guest does not implement, and the kernel, as the handler, receives the guest's continuation, the suspended machine, and decides when to resume it and with which byte. §5.9 sets the two side by side.

JavaScript Promise Integration (JSPI) wraps an import that returns a promise and an export that calls into the module. When the wrapped import returns a promise, the engine suspends the whole WebAssembly computation on its own stack, returns a promise from the wrapped export, and when the import's promise settles, resumes the guest with the result ([McCabe et al., V8 blog](lab:demo?id=jspi)). The cost of a suspension is roughly constant, independent of the stack's depth. JSPI shipped in Chrome 137 and Firefox 139. In WebAssembly's standards process a proposal moves through phases, from 1, an idea, to 5, a standard; JSPI is at phase 5. It suspends everything between the wrapped export and the import, and the module does not choose what runs next: the computation resumes only when the browser's event loop settles the promise.

The stack-switching proposal, at phase 3, where engines are implementing it, adds continuations to WebAssembly itself, as effect handlers ([the stack-switching proposal](lab:demo?id=stackswitching)). It needs two things that the book's i32 subset leaves out. A *reference type* is a type of values that refer to something the engine holds: `(cont $ft)` is the type of a suspended computation that, resumed with the parameters of the function type `$ft`, runs to its results. A *tag*, a declaration borrowed from WebAssembly's exceptions such as `(tag $getc (result i32))`, names an effect: its parameters are what the guest passes to the handler, and its results are what the handler passes back when it resumes the guest. The instructions are few. `cont.new` makes a continuation from a function. `suspend $tag` performs the effect: it suspends the current computation up to the nearest enclosing handler for the tag. `resume $ct (on $tag $label)` runs a continuation of type `$ct` under a handler; if the continuation suspends with `$tag`, control leaves to `$label`, carrying the tag's arguments and the new continuation. `switch` passes control directly to another continuation. Continuations are one-shot: each of these instructions consumes the continuation it is given, and using it again traps. In the proposal's text format, which the book's assembler does not accept, `upper`'s read becomes an effect:

```text
(tag $getc (result i32))              ;; the effect "give me a byte": the handler answers with an i32
  ...
  suspend $getc                       ;; in the guest: perform it, and continue with the handler's i32
  ...
  (block $wait (result (ref $k))      ;; in the kernel: $k is the type of the guest after getc,
                                      ;;   a continuation that takes the byte
    (resume $ct (on $getc $wait)      ;; run the guest, whose continuation (type $ct) is in $guest;
      (local.get $guest))             ;;   if it performs getc, leave block $wait with its continuation
    ...)                              ;; here the guest has returned without performing getc
  ;; here the guest performed getc: file its continuation, and later resume it with the byte
```

A 2026 preprint measures the proposal's implementation, WasmFX ([Phipps-Costin et al., 2023](lab:demo?id=wasmfx23)), against Asyncify in V8, Wasmtime and Wizard ([Cooper et al., 2026](lab:demo?id=cooper26)), on programs compiled from C, Go, Kotlin and OCaml. In microbenchmarks that switch in tight loops over shallow stacks, Asyncify sometimes wins. Its cost grows with depth and WasmFX's does not: for frames holding a single value, WasmFX overtakes Asyncify at 5 to 6 frames on V8 and at 1 to 2 on Wasmtime, and at a depth of 25 it is 4 to 8 times faster on all three engines. The modules are 16% to 38% smaller without Asyncify's instrumentation. The relation in §5.7, a cost linear in the depth against a cost that is not, is the shape of their result.

> **Careful.** JSPI, Asyncify and `Machine.SUSPEND` all suspend a guest inside an import, but they do not suspend the same thing. JSPI suspends everything between the wrapped export and the import, and only there. Asyncify can suspend only through functions it instrumented: an indirect call it was told to ignore, or a call through JavaScript, breaks the chain. The teaching machine suspends exactly one machine, at any import, and nothing outside it.

## 5.9 The kernel as the handler

The stack-switching proposal grew from WasmFX, which Phipps-Costin and colleagues designed as a single target for the control features languages need: async and await, generators, lightweight threads and first-class continuations ([Phipps-Costin et al., 2023](lab:demo?id=wasmfx23)). Effect handlers cover them all, because each of those features is a computation that stops, hands its continuation to someone, and is continued later.

Set the definition of §5.8 beside OS-2. A system call is the guest performing an effect. The kernel is the handler: it receives control with the guest's continuation and decides what happens next. A blocked process is a continuation the handler has filed away. Returning from a system call is resuming the continuation with the result.

| | Unix | OS-2 | WasmFX / stack switching |
|---|---|---|---|
| ask for a service | `syscall` traps into the kernel | call an import that returns `SUSPEND` | `suspend $tag` |
| who decides | the kernel | the kernel's import function | the nearest handler for `$tag` |
| the waiting computation | a thread blocked in the kernel, with its kernel stack | a suspended `Machine` | a value of type `(cont $ft)` |
| continue it | return from the trap | `m.resume(value)` | `resume $ct` with the value |
| resume twice | impossible | an error | a trap |

<!-- fig:05-continuations/handler -->
```svg
<svg viewBox="0 0 680 352" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="110" y="18" class="b" text-anchor="middle">upper (guest)</text><text x="320" y="18" class="b" text-anchor="middle">kernel (the handler)</text><text x="510" y="18" class="b" text-anchor="middle">ticker (guest)</text><text x="630" y="18" class="b" text-anchor="middle">input</text><line x1="110" y1="26" x2="110" y2="340" class="hair" stroke-width="1"/><line x1="320" y1="26" x2="320" y2="340" class="hair" stroke-width="1"/><line x1="510" y1="26" x2="510" y2="340" class="hair" stroke-width="1"/><line x1="630" y1="26" x2="630" y2="340" class="hair" stroke-width="1"/><text x="16" y="50" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">tick 2</text><line x1="110" y1="46" x2="316" y2="46" class="acc" stroke-width="1.6" marker-end="url(#ara)"/><text x="215" y="41" class="acc" text-anchor="middle" font-size="10">getc(): perform the effect</text><text x="16" y="80" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">tick 2</text><rect x="315" y="70" width="10" height="12" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="332" y="80" font-size="10">no byte: file the continuation, a suspended Machine, under the input</text><text x="16" y="110" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">tick 3</text><line x1="320" y1="106" x2="506" y2="106" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="415" y="101" text-anchor="middle" font-size="10">run the next process in the run queue</text><text x="16" y="140" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">tick 46</text><line x1="510" y1="136" x2="324" y2="136" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="415" y="131" text-anchor="middle" font-size="10">writes aaa, yields 3 times, ends</text><text x="16" y="170" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">tick 46</text><rect x="315" y="160" width="10" height="12" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="332" y="170" font-size="10">every process waits: idle until tick 200</text><text x="16" y="200" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">tick 200</text><line x1="630" y1="196" x2="324" y2="196" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="475" y="191" text-anchor="middle" font-size="10">h arrives</text><text x="16" y="230" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">tick 200</text><rect x="315" y="220" width="10" height="12" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="332" y="230" font-size="10">take the continuation from the waiting list</text><text x="16" y="260" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">tick 200</text><line x1="320" y1="256" x2="114" y2="256" class="acc" stroke-width="1.6" marker-end="url(#ara)"/><text x="215" y="251" class="acc" text-anchor="middle" font-size="10">resume(104): getc returns h</text><text x="16" y="290" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">tick 216</text><line x1="110" y1="286" x2="316" y2="286" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="215" y="281" text-anchor="middle" font-size="10">putc(72): H</text><text x="16" y="320" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">tick 224</text><line x1="110" y1="316" x2="316" y2="316" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="215" y="311" text-anchor="middle" font-size="10">getc() returns −1 (input ended); _start returns</text></svg>
```

**Figure 5.5.** A system call as an effect, from a real run of OS-2 with `upper` and `ticker` and the input `h` arriving at tick 200. Time runs down. `upper` performs `getc` at tick 2 (red); the kernel, its handler, files the continuation under the input and runs `ticker` instead; when the byte arrives, the kernel resumes the continuation with 104 and `upper` writes `H`. The guest's code contains no trace of the wait.

What is open here is how far to take the correspondence. If the system calls a program may make are its effects, then the type of a program could list them, and a kernel could check, before running the program, that it performs only the effects the kernel handles, or that it was granted: Chapter 3's import list, made into a type. Some programming languages already give functions types that list the effects they may perform; kernels whose system-call surface is such an effect signature are still research. The other open question is what a continuation can be after it is captured. The teaching machine's is plain data that survives `JSON.stringify`, so a suspended process can be written to a file or sent to another machine and resumed there. Engine continuations are opaque, tied to one engine's stack. Chapter 18 takes up serializable continuations and what it costs to make them.

## 5.10 Toward a reusable API

The chapter added three modules and one generated file:

```js
os2(programs, { input, policy: 'fibers' | 'blocking', fuel })   // lib/os2.js: OS-2
  → { output, out, procs, log, counters: { steps, crossings, switches, idle, busy, clock }, sched }
imports os.putc(c), os.getc() → c, os.yield(), os.sleep(t)          // its system calls
machine host function returns Machine.SUSPEND; m.resume(value)     // lib/machine.js: a one-shot continuation
m.snapshot(); Machine.restore(mod, imports, snap)                  // … made multi-shot by copying
asyncified(name, kind) → bytes                                     // lib/asyncify-05.js over lib/asyncified-05.js
runAsyncify(bytes, { chunks, initial, engine }) → { output, steps, crossings, suspensions, saved }
runSuspend(src, { chunks, initial }) → { output, steps, crossings, suspensions }
P5.ticker(c, n), P5.dozer(c, t, n), P5.greedy(n), P5.deep(d)       // lib/programs-05.js
```

Three properties hold, and the check script tests each. Every program gives the same console output under OS-2 as when run alone, whatever else runs beside it. The asyncified programs give the same output, crossings and saved bytes on the teaching machine and on the browser's engine, and the same output as the original program suspended with `Machine.SUSPEND`. And the costs of §5.7 follow their fitted relations exactly for every depth measured.

## Key points

- A thread is the record a kernel or runtime keeps of a thread of control: frames, the next instruction and the values in use, so that the execution can be stopped and continued. A context switch saves one thread and installs another.
- Green threads switch cheaply inside a process but block together; kernel threads block alone but switch through the kernel. A browser's JavaScript has no call that waits at all.
- Stack ripping rewrites a function that waits into callbacks: loops become recursion, locals move into closures, and every caller must be rewritten too.
- A continuation is the rest of a computation as a value. A one-shot continuation can be resumed once, which is what a system call needs; copying it makes it multi-shot, at the price of the copy.
- On the teaching machine a host function that returns `Machine.SUSPEND` turns the guest into a one-shot continuation of the call, which the kernel completes later with `resume`.
- OS-2 keeps waiting processes as suspended machines and runs the rest from a run queue, cooperatively. On a mix that waits for input and sleeps, it finishes in 619 ticks where the same kernel without continuations needs 1,183.
- Cooperative scheduling cannot take the processor from a process that never waits: one byte of input waited 15,929 ticks behind `greedy`.
- Asyncify gives the browser's engine the same mechanism by rewriting the module: here five times its size and $108 + 65d$ steps per suspension, growing with the depth of the stack. JSPI and stack switching suspend in the engine, at a cost independent of depth.
- An effect handler receives a computation's continuation when the computation performs an effect. A kernel is the handler of its programs' system calls.

## Further reading

- [Draves et al., 1991](lab:demo?id=draves91): continuations inside the Mach kernel, and why a blocked thread does not need a stack.
- [Adya et al., 2002](lab:demo?id=adya02): task management versus stack management, the name "stack ripping", and fibers as the way to cooperative tasks without it.
- [Appel, 1992](lab:demo?id=appel92): continuation-passing style as a compiler's intermediate representation, worked out for a real compiler.
- [Zakai, 2019](lab:demo?id=zakai19): how Asyncify unwinds and rewinds, with its measured costs and the options that reduce them.
- [The stack-switching proposal](lab:demo?id=stackswitching): the explainer defines `cont.new`, `suspend`, `resume` and `switch`, with a generator as the first example.
- [Phipps-Costin et al., 2023](lab:demo?id=wasmfx23): WasmFX, effect handlers as WebAssembly's target for every kind of non-local control.
- [Cooper et al., 2026](lab:demo?id=cooper26): a preprint measuring stack switching against Asyncify across engines and languages; read it for the crossover in stack depth.
- [V8's JSPI post](lab:demo?id=jspi): suspending a module on a promise without transforming it.
- [Arpaci-Dusseau and Arpaci-Dusseau, OSTEP](lab:demo?id=ostep): chapter 26 for threads and what a context switch saves.
