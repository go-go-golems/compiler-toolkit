# Migrating continuations and closures

Chapter 16 moved a process by copying its memory and registers and leaving the rest behind; Chapter 17 moved processes that were built to move. This chapter takes the problem apart. A running computation is four things: its code, the values it has captured, the rest of the computation still to run, and the resources it holds. Each needs its own answer, and the answers come from programming languages: name code by the hash of its content instead of by an address, as Unison does; make captured state explicit by closure conversion and static pointers, as Cloud Haskell does; write the rest of the computation out as a serialized continuation, as Termite Scheme does; and reconnect resources on arrival or reach them through proxies. OS-9b puts the four together, moving a running program between kernels with only the code the target lacks, validating the received state before it runs a single instruction of it, and moving programs between the teaching machine and the browser's own engine. Afterwards you will be able to say exactly what a migration sends and why, what a receiving kernel must check, and what WebAssembly engines still cannot do.

## 18.1 What a running computation is made of

Stop `wc` from Chapter 16 at step 1,000, as §16.6 did, and ask what it would take to continue it somewhere else. Four different kinds of thing are involved, and they move in different ways:

| part | in `wc` at step 1,000 | the question it raises | the answer this chapter builds |
|---|---|---|---|
| code | a module of 317 bytes: two functions and the declarations around them | does the target have it, and is it the same code? | name it by a hash of its content (§18.3) |
| captured state | the locals of `_start`: $h = 3$, $n = 32$, $i = 21$, and counts of 2 lines and 64 bytes; and the 32 bytes of its buffer that differ from its initial memory | which values does the code depend on? | make them explicit data (§18.2) |
| the rest of the computation | one frame, stopped before instruction 23, inside four open blocks, with one value on the stack | can it be written down and read back? | encode the frames (§18.4) |
| resources | handle 3, an open file at byte 64; handles 0 to 2, the console | what do they mean on another machine? | reconnect or forward each one (§18.5) |

Chapter 16 split the same process into memory, registers, communication state and kernel context (§16.6). In this chapter's terms, memory and the locals are captured state; the rest of the registers, the frames and the value stack, are the rest of the computation; and communication state and kernel context are resources. Code, which Chapter 16 sent inside the image, becomes a part of its own.

The kernels of this chapter, OS-9b's, differ from Chapter 16's in one way that matters for resources. The two nodes share no prefix table (§16.2): each has its own files, and `/home/ada/log.txt`, the file `wc` counts, is stored on `alpha`, where `wc` starts, rather than on `beta` as in Chapter 16. `beta` may hold a *replica*, a copy of the file under the same path, and §18.5 measures what that changes.

Chapter 16 sent all four parts as one image and trusted the target to rebuild it. That works between two kernels that run the same program and trust each other. It fails, or wastes bytes, as soon as either is not true: the target may already have the code, the image may not come from a friend, and a file may exist on the target or may not. The sections that follow take the four parts in turn, and §18.6 asks what a kernel must check before it runs a state it received.

## 18.2 Closures and closure conversion

A JavaScript programmer meets captured state every day:

```js
function counter() {
  let n = 0;
  return () => ++n;            // a function that refers to n, a variable of the function that made it
}
const next = counter();
next(); next();                // 1, 2: next still reaches the n that counter made
```

A **closure** is a function value together with the environment of the variables it refers to but does not define, its *free variables*. `next` is a closure: its code is the arrow function, and its environment holds `n`. To send `next` to another machine, you must send both, and that is harder than it looks. The code refers to `n` by position in an environment that only the JavaScript engine can see, and the engine offers no operation that turns a closure into bytes.

**Closure conversion** is the compiler pass that makes the environment explicit. Each function with free variables becomes a *closed* function, one with no free variables, that takes its environment as an extra argument, and each closure value becomes a pair of that function and an environment record:

```js
function counterBody(env) { return ++env.n; }        // closed: everything it uses is a parameter
function counter() { return { code: counterBody, env: { n: 0 } }; }
const next = counter();
next.code(next.env); next.code(next.env);            // 1, 2
```

After the pass, the environment `{ n: 2 }` is ordinary data that any serializer can write. What remains is the code part, `counterBody`. It is closed, so it does not depend on anything at run time, and it can be named by something other than a pointer into one process's memory.

A **static pointer** is a reference to a closed, top-level piece of code that means the same thing in every process that runs the same program, and so can be sent as a name. Epstein, Black and Peyton Jones built the idea into Cloud Haskell: the form `static e` is allowed only when every free variable of `e` is bound at top level, its value has type `Static τ`, the type of a static pointer to a value of type τ, and it is serialized as a code label rather than as a closure ([Epstein, Black and Peyton Jones, 2011](lab:demo?id=cloudhaskell11)). A closure to send is then a static pointer to its code and its environment encoded as bytes. The paper is explicit about the price: every node must run the same version of the compiled executable, because the label means something only in that executable.

The teaching machine's state is already closure-converted. A frame on its stack is a function index and an instruction index, which together are a static pointer into the module, and an environment of plain numbers: the locals, the frame's part of the value stack, and its open blocks. Nothing in a frame is a pointer into the machine's own data structures. What makes the frame meaningful is the module: function 5, instruction 23, means something only for these exact bytes of code (imports are numbered first, so `wc`'s four imports are functions 0 to 3 and its own two functions are 4 and 5), which is the same restriction as Cloud Haskell's. The next section removes it.

## 18.3 Content-addressed code

If a static pointer is valid only for one exact program, then the natural name for code is the program itself, or a hash of it. **Content-addressed code** is code named by a cryptographic hash of its content instead of by a file name, a version number or an address. Two pieces of code with the same hash are the same code, wherever they came from, and a machine that has a hash has the code. Unison is built on the idea: each definition is identified by a hash of its syntax tree, names are only metadata attached to hashes, and moving code between machines means sending the hashes, after which the recipient asks for the definitions it is missing ([Unison, The Big Idea](lab:demo?id=unison)).

OS-9b applies it to WebAssembly modules. It splits a module into a *skeleton*, everything except the code section, and the bodies of its functions. It names each part by its SHA-256, the standard cryptographic hash that maps any input to 32 bytes in a way no one knows how to make collide: the skeleton by the hash of its bytes, and each function by the hash of its type and its body. `lib/os9b.js` contains a 19-line implementation of SHA-256, and the check script compares it with Node's on every hash the chapter shows. Here are the two programs of this chapter, `wc` and the `tally` of §18.8, which counts the same file the same way:

<!-- fig:18-migration/code -->
```svg
<svg viewBox="0 0 680 230" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="40" y="18" class="b">wc: a module of 317 bytes</text><rect x="40" y="32" width="260" height="44" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="50" y="49" font-size="10">skeleton: the module without its code section</text><text x="50" y="66" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">sha256 0416576d…</text><text x="290" y="66" class="mut" text-anchor="end" font-size="10">127 bytes</text><rect x="40" y="88" width="260" height="44" class="f-sel acc" stroke-width="1.2"/><text x="50" y="105" class="acc" font-size="10">function $num</text><text x="50" y="122" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">sha256 7a7fb4a6…</text><text x="290" y="122" class="acc" text-anchor="end" font-size="10">69 bytes</text><rect x="40" y="144" width="260" height="44" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="50" y="161" font-size="10">function _start</text><text x="50" y="178" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">sha256 6fe50bce…</text><text x="290" y="178" class="mut" text-anchor="end" font-size="10">115 bytes</text><text x="380" y="18" class="b">tally: a module of 387 bytes</text><rect x="380" y="32" width="260" height="44" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="390" y="49" font-size="10">skeleton: the module without its code section</text><text x="390" y="66" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">sha256 4a1cfb1c…</text><text x="630" y="66" class="mut" text-anchor="end" font-size="10">186 bytes</text><rect x="380" y="88" width="260" height="44" class="f-sel acc" stroke-width="1.2"/><text x="390" y="105" class="acc" font-size="10">function $num</text><text x="390" y="122" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">sha256 7a7fb4a6…</text><text x="630" y="122" class="acc" text-anchor="end" font-size="10">69 bytes</text><rect x="380" y="144" width="260" height="44" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="390" y="161" font-size="10">function tick</text><text x="390" y="178" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">sha256 076361a0…</text><text x="630" y="178" class="mut" text-anchor="end" font-size="10">126 bytes</text><line x1="300" y1="110" x2="380" y2="110" class="acc" stroke-width="1.4"/><text x="340" y="104" class="acc" text-anchor="middle" font-size="10">same hash</text><text x="40" y="218" font-size="10">wc to an empty beta: 3 of 3 parts sent, 419 bytes of code</text><text x="380" y="218" class="acc" font-size="10">then tally to beta: 2 of 3 parts sent, 384 bytes of code</text></svg>
```

**Figure 18.1.** The two programs as OS-9b names them: each module split into a skeleton and its function bodies, each part labelled with the first eight hex digits of its SHA-256 and its size in bytes. The function `$num`, which prints a number in decimal, is byte for byte the same in both, so it has the same hash (red), and a node that has received one program does not need it again for the other.

A migration then takes two exchanges instead of one. The source sends a *manifest*, the hashes of the skeleton and of every function. The target answers with the hashes it does not have. The source sends those parts, with the state and the handles, in one *image*; and the target checks that each part hashes to its name before it stores it. A part that does not hash to its name was damaged or forged, and the target refuses the whole migration (§18.6). Here is `wc` moved from `alpha` to `beta` at step 1,000, in four ways:

| how | manifest | want | code | state | handles | bytes on the link | messages | link time |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Chapter 16's strategy, in OS-9b's encoding: all code, all memory, no asking | 0 | 0 | 515 | 65,687 | 65 | 66,273 | 2 | 67,273 µs |
| all code, changed memory, no asking | 0 | 0 | 515 | 195 | 65 | 781 | 2 | 1,781 µs |
| ask first; `beta` has nothing | 97 | 97 | 419 | 195 | 65 | 879 | 4 | 2,879 µs |
| ask first; `beta` already has `wc` | 97 | 1 | 0 | 195 | 65 | 364 | 4 | 2,364 µs |

The first row is Chapter 16's strategy, an eager copy of everything, written in OS-9b's encoding; Chapter 16's own image for the same move was 66,101 bytes (§16.6). The memory is all of it: 65,541 of its 65,687 state bytes describe a page that is almost all zeros. Sending only the changed bytes (§16.6) removes 99 percent of the traffic. An image sent without a manifest must carry the list of hashes inside itself, 32 bytes for each of the three parts, so its code is 515 bytes; after a manifest the target already has the list, and the same code is 419. Content addressing removes most of the rest when the target has seen the code before, and costs something when it has not: the manifest and the answer are 194 bytes, of which the shorter code wins back 96, and one extra round trip. When `beta` already has `wc`, asking saves 417 bytes net, the 515 bytes of code less 98 of manifest and answer. On this link the extra round trip costs 1,000 µs, more than those 417 bytes take to send, so for a program as small as `wc`, asking never pays in time. It pays in time when the parts the target already has take longer to send than a round trip and the manifest, as they do for any real program, and it pays in bytes whenever those parts are larger than the manifest and the answer.

> **Exercise.** A module has $F$ functions and a skeleton, of $C$ bytes in all, and the target already has a fraction $s$ of them by size. Write the link time of a migration that asks first and of one that sends everything, using the message sizes in the table (a hash is 32 bytes), and find the code size $C$ above which asking pays when $s = 1/2$ on the default link.

Hashing a function body as it stands in the module has a limit worth knowing. A body refers to other functions, globals and imports by their index in its own module, so `$num` has the same hash in `wc` and `tally` only because both import `os.putc` first. Unison avoids that by hashing a definition with its dependencies replaced by *their* hashes, so that a definition's name does not depend on the module around it; OS-9b leaves the module's skeleton to fix the numbering.

## 18.4 Serialized continuations

Chapter 5 defined a continuation, the rest of a computation from some point on, and built kernels that keep one for each waiting process. A continuation inside a kernel is a pointer to a stack. To move it, it has to become bytes. A **serialized continuation** is a continuation written out as data, which can be stored or sent and later resumed, by the same program or by another copy of it on another machine.

Termite Scheme made serialized continuations the basis of process migration ([Germain, Feeley and Monnier, 2006](lab:demo?id=termite06)). Termite adds Erlang's processes and mailboxes to Scheme, running on the Gambit compiler, and Gambit can serialize both closures and continuations. A closure is a flat vector of its free variables and a pointer to compiled code; a continuation frame is the same, plus a link to its parent frame and a return point. Code locations are written as a procedure name and an index, static pointers in the sense of §18.2, which is why the program that reads a serialized continuation must have the same compiled code. With that, migration takes a few lines of Termite: capture the current continuation, spawn a process on the other node that invokes it, and end the original. Germain and colleagues measured 4 µs for a migration within a node, 560 µs between two nodes on one machine and 1,000 µs between machines, most of it serialization and transmission. Feeley later built a Scheme compiler for JavaScript, PHP, Python, Ruby and Java in which continuations are serialized in a form that every one of those targets can resume, so that a task can migrate between programs written in different host languages ([Feeley, 2015](lab:demo?id=feeley15)).

OS-9b's state is a serialized continuation of the whole process. Every count and every value in it is 4 bytes, except the status and the result count of a pending call, which are 1 byte each (255 if no call is pending). Memory starts with a 1-byte mode, all of it or changed runs, and its 4-byte size; locals and open blocks are each preceded by their count:

| field | contents | `wc` at step 1,000 |
|---|---|---:|
| header | status, the result count of a pending call, steps, crossings | 10 |
| memory | mode and size, a count of runs, then for each run of bytes that differ from the module's initial memory its offset, length and bytes | 49 |
| globals | a count, then their values | 4 |
| value stack | a count, then its values | 8 |
| frames | a count; per frame its function's hash (a 32-byte static pointer), pc, stack base, result count, locals, and per open block its pc, stack height and result count | 124 |
| total | | 195 |

The function's hash, instead of its index, is what makes a frame mean the same thing on a node that assembled the module from parts it received at different times. Stopped at step 4,700, `wc` is inside `$num`, printing the result, and its continuation has two frames: `$num` stopped at instruction 4, and `_start` stopped just after its call of `$num`, waiting for it to return.

<!-- fig:18-migration/continuation -->
```svg
<svg viewBox="0 0 680 294" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="16" y="16" class="b">wc at step 4,700: 2 frames, 1 value on the stack, 229 bytes in all</text><rect x="16" y="30" width="420" height="120" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="26" y="47" class="b">frame 1: $num (running)</text><text x="26" y="65" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">static pointer: sha256 7a7fb4a6f7ed6295…, pc 4</text><text x="26" y="81" class="mut" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">next instruction: i32.const 1</text><text x="26" y="101" class="lbl mut">locals</text><text x="76" y="101" font-size="10">$v 2</text><text x="148" y="101" font-size="10">$p 126</text><text x="26" y="121" class="lbl mut">open blocks</text><text x="116" y="121" font-size="10">pc 2, height 0</text><text x="26" y="139" class="lbl mut">its stack</text><text x="116" y="139" font-size="10">126</text><rect x="16" y="162" width="420" height="120" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="26" y="179" class="b">frame 0: _start (waiting for the call to return)</text><text x="26" y="197" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">static pointer: sha256 6fe50bce5eb96051…, pc 58</text><text x="26" y="213" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">stopped after: call $num</text><text x="26" y="233" class="lbl mut">locals</text><text x="76" y="233" font-size="10">$h 3</text><text x="148" y="233" font-size="10">$n 0</text><text x="220" y="233" font-size="10">$i 20</text><text x="292" y="233" font-size="10">$lines 12</text><text x="364" y="233" font-size="10">$bytes 244</text><text x="26" y="253" class="lbl mut">open blocks</text><text x="116" y="253" font-size="10">none</text><text x="26" y="271" class="lbl mut">its stack</text><text x="116" y="271" font-size="10">empty</text><text x="456" y="44" class="lbl mut">the rest of the state</text><text x="456" y="64" font-size="10">header</text><text x="656" y="64" class="mut" text-anchor="end" font-size="10">10 bytes</text><text x="456" y="80" font-size="10">memory runs</text><text x="656" y="80" class="mut" text-anchor="end" font-size="10">59 bytes</text><text x="456" y="96" font-size="10">globals, stack and frames</text><text x="656" y="96" class="mut" text-anchor="end" font-size="10">160 bytes</text><text x="456" y="124" font-size="10">2 runs of changed memory, 34 bytes:</text><text x="456" y="140" class="mut" font-size="10">the buffer at 256 and the digits below 128</text><text x="456" y="172" class="mut" font-size="10">every frame is a pointer to code</text><text x="456" y="186" class="mut" font-size="10">by content, and data: nothing in it</text><text x="456" y="200" class="mut" font-size="10">points into the sender's memory</text></svg>
```

**Figure 18.2.** The serialized continuation of `wc` at step 4,700, decoded from the bytes OS-9b sends. Each frame is a static pointer, the hash of its function's code and an instruction index, and an environment: its locals, its part of the value stack and its open blocks. The caller's frame is stopped just after the `call` of `$num` (red): a caller's continuation is always the instruction after a call.

> **Try it.** Open [the migration stepper](lab:sketch?id=18-migration/migrate&at=4700) with `wc` moved at step 4,700, and step to the image. The continuation has two frames. Move `at` back to 1000 and the image has one, with four open blocks.

## 18.5 Resources: rebinding and proxies

The handle table is the part of a process that refers to things outside it, and those things do not travel. A file is on a disk, a console in front of a person, a socket at an address. When the process arrives, each handle must be connected to something. **Resource rebinding** is that reconnection: on arrival, the target kernel binds each of the process's handles to a resource, either a local one that stands for the same thing or a *proxy* that forwards every operation to the original. The guest sees the same handle numbers before and after; only the kernel's binding changes.

Termite does it with processes. A Scheme *port*, an open stream such as a file, and any reference to a device are wrapped in a process, so the serialized form of the resource is that process's pid, which works from any node. A migrated process keeps using its files and devices through messages to the processes that hold them. This is the residual dependency of Chapter 16, but made explicit: the program can see that its file is a process somewhere, and the kernel need not forward system calls home on its behalf.

OS-9b rebinds by name and content. A file handle records the file's path, its position and the SHA-256 of its contents. On arrival, the handle is bound to the target's own file if the target has a file with the same path and the same hash; otherwise it stays bound to the file where it is, and every later read is a round trip to it. The console stays bound to the home node unless the migration asks for it to be rebound locally. Here is `wc` moved at step 1,000, with and without a replica of the log on `beta`; the log itself is on `alpha` (§18.1):

| `beta` has the log | handle 3 after the move | console after the move | round trips after the move | link time after the move | where the output appears |
|---|---|---|---:|---:|---|
| no | proxy to `alpha` | proxy to `alpha` | 23 | 23,899 µs | `alpha` |
| yes, same hash | local file on `beta`, at byte 64 | proxy to `alpha` | 15 | 15,435 µs | `alpha` |
| yes, and the console rebound locally | local file on `beta`, at byte 64 | `beta`'s console | 0 | 0 µs | one dot on `alpha`, the rest on `beta` |

The 23 round trips are seven reads, a close and 15 bytes of console output; a local replica of the file removes the eight file calls. The second row is the situation of Chapter 16's `transfer` run, in which the file was also on the node the process moved to and the console stayed behind: both make 15 round trips after the move, all of them console output, and both take 15,435 µs, because OS-9b's console proxy sends the same 16-byte call and 13-byte reply as Chapter 16's `CWRITE`. The last row removes every round trip, and shows why the choice is not the kernel's to make alone: `alpha`'s user, who started `wc`, sees one dot and never sees the answer.

> **Careful.** Rebinding by name assumes that the same name means the same thing on both machines. For files OS-9b checks the contents' hash, which turns the assumption into a fact. For the console, a clock, a network address or a user's identity there is nothing to hash, and the right binding depends on what the program means by the resource, not on what the kernel can find. A system that rebinds silently has made that decision for the program.

## 18.6 A migrated state is untrusted

`Machine.restore` builds a machine from whatever it is given. It does not check that the frames name functions, that the instruction indices are inside them, or that the stack has the values the next instruction will pop, because a snapshot from the same machine always satisfies those facts. A state that arrives over a network might not. It might be damaged, or written by someone who wants the receiving kernel to misbehave. A kernel that receives a migrated process is in the position of Chapter 1's host receiving a module: it must not run what it has not checked.

The checks use a few words for the parts of a frame. The *value stack* is the operand stack of §1.3, one array shared by all frames, and a frame's *stack base* is its height when the frame was entered, so that the frame's own values lie above it. A frame's *result count* is the number of values it returns to its caller, and an open block's is the number it leaves when it ends; open blocks are as in §16.6. A *pending result* is the value that a call suspended in an import will push when it is resumed, which is not yet on the stack. The *type stack* is the validator's record of the value stack's types, and so of its height, after every instruction (§1.5).

OS-9b's `validateState` checks the received state against the received code, using the type stack as the reference for every height:

- every frame names a function defined in the module, by a hash the code contains, and every frame but the first starts on the stack at or above its caller's;
- each frame's instruction index is inside its function, and a caller is stopped just after a `call` of the function the next frame runs;
- each frame has exactly as many locals as its function declares, and all values are 32-bit integers;
- each frame's open blocks are exactly the blocks of its function that enclose its instruction index, in order, each with the stack height validation computed at its entry;
- each frame's part of the value stack has the height that validation computes at its instruction index (less a pending result);
- memory is a whole number of pages within the module's limits, there are as many globals as the module declares, and an immutable global, one declared without `mut` so that no instruction can change it, still has its initial value;
- a suspended process is suspended in a call of an import.

Before that, the code is checked: every part hashes to its name, and the assembled module passes ordinary validation. Here is what the validator says about states forged from `wc` at step 1,000 (and, for the caller check, at step 4,700), and what the teaching machine does when the same state is restored without it:

| the forgery | `validateState` says | restored without validation |
|---|---|---|
| top frame's pc set to 9,999 | `pc is outside the function, which has 61 instructions` | the kernel throws a `TypeError` |
| one value removed from the stack | `0 values on its stack, validation says 1` | runs, computing with `undefined`; prints the right answer by chance |
| the third open block, `block $scanned`, moved one instruction | `open block 2 is at pc 21, but the block that encloses pc 23 starts at 20` | runs and prints seven dots instead of eight |
| one local added | `6 locals, the function has 5` | not run |
| a frame naming a function the code lacks | `frame names function 00000000, which the code does not contain` | not run |
| memory cut to 1,024 bytes | `memory of 1024 bytes: the module declares 1 page` | not run |
| `_start` stopped one instruction before its call of `$num` | `a caller must stop just after a call` | not run |
| one byte of `$num` flipped | `code 7a7fb4a6 hashes to f43f4774` | not run |
| the state cut short by 3 bytes | `the state ends early, at byte 191` | not run |

<!-- fig:18-migration/validate -->
```svg
<svg viewBox="0 0 680 418" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="16" y="16" class="b">_start of wc: the code and validation's heights</text><text x="16" y="30" class="lbl mut">pc</text><text x="56" y="30" class="lbl mut">height</text><text x="30" y="44" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">2</text><text x="70" y="44" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">2</text><text x="150" y="44" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">call $open</text><text x="30" y="58" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">3</text><text x="70" y="58" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">1</text><text x="150" y="58" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">local.set $h</text><text x="30" y="72" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">4</text><text x="70" y="72" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">0</text><text x="150" y="72" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">block $eof</text><text x="30" y="86" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">5</text><text x="70" y="86" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">0</text><text x="150" y="86" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">loop $chunk</text><text x="30" y="100" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">6</text><text x="70" y="100" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">0</text><text x="150" y="100" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">local.get $h</text><text x="30" y="114" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">7</text><text x="70" y="114" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">1</text><text x="150" y="114" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">i32.const 256</text><text x="30" y="128" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">8</text><text x="70" y="128" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">2</text><text x="150" y="128" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">i32.const 32</text><text x="30" y="142" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">9</text><text x="70" y="142" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">3</text><text x="150" y="142" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">call $read</text><text x="30" y="156" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">10</text><text x="70" y="156" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">1</text><text x="150" y="156" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">local.tee $n</text><text x="30" y="170" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">11</text><text x="70" y="170" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">1</text><text x="150" y="170" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">i32.const 0</text><text x="30" y="184" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">12</text><text x="70" y="184" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">2</text><text x="150" y="184" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">i32.le_s</text><text x="30" y="198" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">13</text><text x="70" y="198" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">1</text><text x="150" y="198" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">br_if $eof</text><text x="30" y="212" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">14</text><text x="70" y="212" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">0</text><text x="150" y="212" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">local.get $bytes</text><text x="30" y="226" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">15</text><text x="70" y="226" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">1</text><text x="150" y="226" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">local.get $n</text><text x="30" y="240" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">16</text><text x="70" y="240" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">2</text><text x="150" y="240" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">i32.add</text><text x="30" y="254" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">17</text><text x="70" y="254" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">1</text><text x="150" y="254" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">local.set $bytes</text><text x="30" y="268" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">18</text><text x="70" y="268" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">0</text><text x="150" y="268" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">i32.const 0</text><text x="30" y="282" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">19</text><text x="70" y="282" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">1</text><text x="150" y="282" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">local.set $i</text><text x="30" y="296" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">20</text><text x="70" y="296" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">0</text><text x="150" y="296" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">block $scanned</text><text x="30" y="310" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">21</text><text x="70" y="310" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">0</text><text x="150" y="310" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">loop $scan</text><text x="30" y="324" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">22</text><text x="70" y="324" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">0</text><text x="150" y="324" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">local.get $i</text><rect x="10" y="328" width="290" height="14" class="f-sel" stroke-width="0"/><text x="30" y="338" class="acc" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">23</text><text x="70" y="338" class="acc" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">1</text><text x="150" y="338" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">local.get $n</text><text x="30" y="352" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">24</text><text x="70" y="352" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">2</text><text x="150" y="352" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">i32.ge_u</text><text x="30" y="366" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">25</text><text x="70" y="366" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">1</text><text x="150" y="366" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">br_if $scanned</text><text x="30" y="380" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">26</text><text x="70" y="380" class="mut" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">0</text><text x="150" y="380" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">local.get $i</text><line x1="90" y1="66" x2="90" y2="392" class="ink" stroke-width="1.2"/><line x1="90" y1="66" x2="95" y2="66" class="ink" stroke-width="1.2"/><line x1="102" y1="80" x2="102" y2="392" class="ink" stroke-width="1.2"/><line x1="102" y1="80" x2="107" y2="80" class="ink" stroke-width="1.2"/><line x1="114" y1="290" x2="114" y2="392" class="ink" stroke-width="1.2"/><line x1="114" y1="290" x2="119" y2="290" class="ink" stroke-width="1.2"/><line x1="126" y1="304" x2="126" y2="392" class="ink" stroke-width="1.2"/><line x1="126" y1="304" x2="131" y2="304" class="ink" stroke-width="1.2"/><text x="16" y="406" font-size="10">the 4 blocks that enclose pc 23: block at 4, loop at 5, block at 20, loop at 21</text><text x="340" y="40" class="b">honest frame</text><text x="340" y="58" font-size="10">pc 23, stack 1 value (validation: 1)</text><text x="340" y="80" class="lbl mut">open blocks</text><text x="340" y="98" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">0: pc 4, height 0</text><text x="458" y="98" class="mut" font-size="10">✓</text><text x="340" y="114" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">1: pc 5, height 0</text><text x="458" y="114" class="mut" font-size="10">✓</text><text x="340" y="130" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">2: pc 20, height 0</text><text x="458" y="130" class="mut" font-size="10">✓</text><text x="340" y="146" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">3: pc 21, height 0</text><text x="458" y="146" class="mut" font-size="10">✓</text><text x="510" y="40" class="b">forged frame</text><text x="510" y="58" font-size="10">pc 23, stack 1 value (validation: 1)</text><text x="510" y="80" class="lbl mut">open blocks</text><text x="510" y="98" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">0: pc 4, height 0</text><text x="628" y="98" class="mut" font-size="10">✓</text><text x="510" y="114" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">1: pc 5, height 0</text><text x="628" y="114" class="mut" font-size="10">✓</text><text x="510" y="130" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">2: pc 21, height 0</text><text x="628" y="130" class="acc" font-size="10">≠ 20</text><text x="510" y="146" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">3: pc 21, height 0</text><text x="628" y="146" class="mut" font-size="10">✓</text><text x="340" y="190" class="mut">accepted</text><text x="510" y="190" class="acc">refused:</text><text x="510" y="206" class="acc" font-size="10">open block 2 is at pc 21, but</text><text x="510" y="220" class="acc" font-size="10">the block that encloses pc 23</text><text x="510" y="234" class="acc" font-size="10">starts at 20</text></svg>
```

**Figure 18.3.** How the validator checks one frame. Left: `wc`'s `_start` around instruction 23, with the four blocks that enclose it and the stack height validation computes before each instruction. Right: the frame as received, in the honest state and in the forgery of the third row, whose third open block names instruction 21 instead of the block at 20 (red). Every number on the right must equal a number on the left.

Validation makes a received state safe to run: the machine will not crash, read outside the process's memory or call what the module does not import. It does not make the state honest. Set the local that counts lines from 2 to 100 and the state passes every check, and `wc` prints `110 244`. That is the same guarantee module validation gives (§1.5): types and structure, not intent. A kernel that must also know that the state is the one its owner sent needs authentication, a signature over the image by a key it trusts, which is a question of authority for the next chapter.

> **Exercise.** Find two more forgeries of `wc`'s state at step 1,000 that pass `validateState` and change what `wc` prints, one that changes only memory and one that changes only the value on the stack. For each, say whether any check that looks only at the state and the code could catch it, and what the sender would have to sign for the receiver to be sure.

> **Try it.** Open [the migration stepper](lab:sketch?id=18-migration/migrate&forge=label), which moves the third open block, `block $scanned`, one instruction, as in the table, and step to the validation: the target refuses the image and says why. Set `forge` to `lines`, the honest-looking lie, and watch the same steps succeed and `wc` print `110 244`.

## 18.7 OS-9b

OS-9b is `lib/os9b.js`: two OS-1-style kernels over Chapter 16's link, with a content-addressed code store on each node. It is the second half of Courier. OS-9 moved processes that talk only over channels; what moves here is a program written for Chapter 16's kernels, with a file and a console, so OS-9b has no channels and its kernels are Chapter 16's kind. Its migration is one function, condensed here from the real one, which also handles `ask: false` (the image then carries every part and the list of hashes) and logs every event:

```js
function migrate(w, p, to, { memory = 'changed' } = {}) {
  const from = p.node, dst = w.nodes[to];
  const split = splitModule(p.code), snap = capture(p);                 // capture: any step, or between ticks
  const hashes = [split.skeletonHash, ...split.funcs.map((f) => f.hash)];
  send(from, to, 'MANIFEST', hashes);                                   // 1 + 32 bytes per hash
  const missing = hashes.filter((h) => !dst.store.has(h));
  send(to, from, 'WANT', missing);                                      // the hashes the target lacks
  const state = encodeState(snap, split.mod, hashOf, { memory });       // the serialized continuation
  send(from, to, 'IMAGE', concat([code(missing), state.bytes, handles(p)]));
  // on the target
  for (const part of received) if (sha256(part.bytes) !== part.hash) return refuse('code does not hash to its name');
  const mod = decode(assemble(skeleton, bodies));                       // the code, from the target's store
  const got = decodeState(state, mod, indexOf);                         // every read bounds-checked
  const v = validateState(got, mod); if (!v.ok) return refuse(v.error); // nothing runs before this
  const rebound = rebind(p.handles, dst);                               // local by name and hash, or a proxy
  send(to, from, 'ACK');
  dst.attach({ ...p, handles: rebound }, got);                          // Machine.restore, or a new instance
}
```

In it, `code` lays out the missing parts, each with its hash and length; `handles` encodes the handle table; `received` is the parts as the target got them; `refuse` sends a 5-byte `REFUSED` instead of the `ACK`; and `hashOf` and `indexOf` translate between a function's index in the module and its hash.

<!-- walk:18-migration/protocol -->

**Walkthrough 18.1.** `wc` moved from `alpha` to `beta` at step 1,000 when `beta` already has a replica of the log, from a run of OS-9b: capture, manifest, answer, image, checks, rebinding and resumption, with the bytes of every message.

> **Try it.** Open [the migration stepper](lab:sketch?id=18-migration/migrate&store=warm) with `beta`'s store already holding `wc`, and step through the exchange: the answer to the manifest lists no hash, and the image carries no code. Set `program` to `tally`: two of its three parts are new to `beta`, and `$num` is not sent.

## 18.8 Between engines: checkpoint/restore

Everything so far ran on the teaching machine, which can stop between any two instructions and write down every part of its state, because it is an interpreter whose state is plain data. The browser's engine compiles WebAssembly to machine code and keeps its stack in machine registers and a native stack. It offers a host two things to read: an instance's exported memory and its exported globals. It offers no way, to the host or to the guest, to read the stack of a computation in progress.

**Checkpoint/restore** is saving the complete state of a process at some point so that it can be recreated later, on the same engine and machine or on others, and continue from that point. Chapter 15 used checkpoints to bound replay; here they are the unit of migration between engines. On an engine that cannot show its stack, a checkpoint is possible only at a point where the stack is empty, and the only such points are between two calls the host makes into the instance. A program that is to move between engines must therefore be written, or compiled, so that it returns to the host often and keeps everything that matters in memory and exported globals between calls. That is the structure of `tally`: the kernel calls its export `tick` until it returns 0, and each tick does one chunk of `wc`'s work, keeping the handle, the counts and its own state number in four exported globals:

```wat
  (func $tick (export "tick") (result i32) (local $n i32) (local $i i32)
    global.get $state
    i32.eqz
    if
      i32.const 0
      i32.const 17
      call $open
      global.set $h
      i32.const 1
      global.set $state
      i32.const 1
      return
    end
```

Here it is moved twice, from the browser's engine on `alpha` to the teaching machine on `beta` after three ticks, and back after three more:

| hop | engines | parts sent | bytes on the link | link time |
|---|---|---|---:|---:|
| 1 | browser's engine on `alpha` → teaching machine on `beta` | skeleton and both functions, 49 bytes of changed memory, four globals, no frames | 841 | 2,841 µs |
| 2 | teaching machine on `beta` → browser's engine on `alpha` | no code (`alpha` has it), the same 87 bytes of state | 256 | 2,256 µs |

The program finishes on the browser's engine after ten ticks with `........\n12 244\n`, as it does without moving; the three ticks on the teaching machine took 1,803 steps. The state of a process between ticks is 87 bytes, with no frames, because there is no stack to describe. The cost is in the program: `wc`'s inner loop had to be rewritten so that its counters live in globals, the stack ripping of Chapter 5 done by hand.

Research since 2024 has looked for ways to lift that restriction, each paying somewhere else. The table summarizes four, in the authors' terms:

| approach | where the state is captured | when | the cost, as reported |
|---|---|---|---|
| converting state between interpreters ([Fujii, Matsubara and Nakata, 2024](lab:demo?id=fujii24)) | each interpreter's own program counter, value stack, memory and globals, translated into another interpreter's; their 2025 talk reports it working between WAMR and WasmEdge, two WebAssembly runtimes that run outside the browser, in their interpreting modes | anywhere an interpreter can stop | interpreters only; runtimes differ in how they count positions and lay out values |
| injecting checkpoint code into the bytecode ([Tinto, Marchiori and Vardanega, 2025](lab:demo?id=tinto25)) | procedures added to each function save and restore its own state | at migration events, in compiled modules | larger code in every function; one of their two strategies has small run-time overhead |
| instrumenting compiled code at stable points ([Yang et al., 2024 preprint](lab:demo?id=mvvm24)) | the stack, locals, memory and an instruction pointer, by code that an ahead-of-time compiler, one that compiles the whole module before it runs, inserts | at stable points, places in the program, such as calls, where the compiler has inserted code that saves the state | about 500 lines of compiler changes; a 4 GB workspace moved in about 11 s |
| running the program inside a WebAssembly interpreter compiled to WebAssembly ([Nakata and Matsubara, 2026 preprint](lab:demo?id=nakata26)) | the inner interpreter's state, which is all in linear memory | anywhere | 13.6 to 427 times slower; a 1,076 KB checkpoint on every host engine |

The last row is OS-9b's teaching machine made portable: an interpreter whose state is data, run on whatever engine is at hand, and paying for it in speed. The WebAssembly stack-switching proposal, which Chapter 5 described, does not help: its continuations are references of a new type, which no instruction can inspect, copy or serialize, which can be stored only where references can be stored and not in linear memory, and which trap if resumed twice ([stack switching](lab:demo?id=stackswitching); [Phipps-Costin et al., 2023](lab:demo?id=wasmfx23), whose design, WasmFX, the proposal grew from). They are continuations an engine can switch, not ones a kernel can send.

<!-- fig:18-migration/engines -->
```svg
<svg viewBox="0 0 680 220" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="16" y="62" class="b">alpha</text><line x1="90" y1="76" x2="650" y2="76" class="hair" stroke-width="1"/><text x="16" y="132" class="b">beta</text><line x1="90" y1="146" x2="650" y2="146" class="hair" stroke-width="1"/><rect x="92" y="40" width="52" height="34" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="118" y="54" text-anchor="middle" font-size="10">tick 1</text><text x="118" y="68" class="mut" text-anchor="middle" font-size="9">host engine</text><rect x="148" y="40" width="52" height="34" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="174" y="54" text-anchor="middle" font-size="10">tick 2</text><text x="174" y="68" class="mut" text-anchor="middle" font-size="9">host engine</text><rect x="204" y="40" width="52" height="34" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="230" y="54" text-anchor="middle" font-size="10">tick 3</text><text x="230" y="68" class="mut" text-anchor="middle" font-size="9">host engine</text><rect x="260" y="110" width="52" height="34" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="286" y="124" text-anchor="middle" font-size="10">tick 4</text><text x="286" y="138" class="mut" text-anchor="middle" font-size="9">601 steps</text><rect x="316" y="110" width="52" height="34" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="342" y="124" text-anchor="middle" font-size="10">tick 5</text><text x="342" y="138" class="mut" text-anchor="middle" font-size="9">601 steps</text><rect x="372" y="110" width="52" height="34" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="398" y="124" text-anchor="middle" font-size="10">tick 6</text><text x="398" y="138" class="mut" text-anchor="middle" font-size="9">601 steps</text><rect x="428" y="40" width="52" height="34" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="454" y="54" text-anchor="middle" font-size="10">tick 7</text><text x="454" y="68" class="mut" text-anchor="middle" font-size="9">host engine</text><rect x="484" y="40" width="52" height="34" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="510" y="54" text-anchor="middle" font-size="10">tick 8</text><text x="510" y="68" class="mut" text-anchor="middle" font-size="9">host engine</text><rect x="540" y="40" width="52" height="34" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="566" y="54" text-anchor="middle" font-size="10">tick 9</text><text x="566" y="68" class="mut" text-anchor="middle" font-size="9">host engine</text><rect x="596" y="40" width="52" height="34" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="622" y="54" text-anchor="middle" font-size="10">tick 10</text><text x="622" y="68" class="mut" text-anchor="middle" font-size="9">host engine</text><line x1="258" y1="34" x2="258" y2="152" class="acc" stroke-width="2"/><text x="258" y="168" class="acc" text-anchor="middle" font-size="10">489 B of code, 87 B of state</text><text x="258" y="182" class="acc" text-anchor="middle" font-size="10">841 bytes, 2,841 µs</text><line x1="426" y1="34" x2="426" y2="152" class="acc" stroke-width="2"/><text x="426" y="168" class="acc" text-anchor="middle" font-size="10">no code, 87 B of state</text><text x="426" y="182" class="acc" text-anchor="middle" font-size="10">256 bytes, 2,256 µs</text><text x="90" y="20" class="mut" font-size="10">grey: the browser's engine; white: the teaching machine; red: a move, between two ticks</text><text x="650" y="210" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">output on alpha: "........\n12 244\n"</text></svg>
```

**Figure 18.4.** `tally`'s run across two engines and two nodes, one row per node, one cell per tick: the browser's engine (grey) on `alpha`, the teaching machine (white, with its steps) on `beta`, and the two moves between ticks (red), with what each carried. A move can only fall on a boundary between two cells, where the stack is empty.

> **Try it.** Open [the migration stepper](lab:sketch?id=18-migration/migrate&program=tally&engine=native) with `tally` starting on the browser's engine. Step to the capture: the state has no frames, only memory and globals. Then set `program` back to `wc`: a process stopped in the middle of `_start` can be captured only on the teaching machine, and the stepper says so if you ask for the browser's engine.

## 18.9 The open problem

The pieces of this chapter exist separately. None of the systems in it has all of them at once, and the combination is what a kernel would need to accept a running computation from a stranger and run it safely on a fast engine. Stated precisely, the missing object is a continuation value that is

1. *typed*: its type says what value it expects to be resumed with and which imports, effects or handles it may use;
2. *serializable*: it can be written to bytes and read back, with its code named by content and its environment as data;
3. *resource-explicit*: every resource it holds appears in its type as a handle, so that a receiver can rebind it, wrap it in a proxy, or refuse it, and none is reachable by any other route;
4. *validatable*: a receiver can check a serialized continuation against its code in one pass, as §18.6 does, and a continuation that passes cannot break the engine's guarantees;
5. *compiled*: an optimizing engine can capture and resume it at any point without running in an interpreter.

| system | typed | serializable | resource-explicit | validatable | compiled |
|---|---|---|---|---|---|
| Termite Scheme | no | yes | resources become pids | no | yes, Gambit |
| Cloud Haskell | closures, by `Static` types | closures, not stacks | no | the types, at compile time | yes |
| WasmFX continuations | yes | no | no | by the engine's own type system | yes |
| OS-9b on the teaching machine | no | yes | handles, rebound or proxied | yes, `validateState` | no |
| OS-9b on the browser's engine | no | between ticks only | handles | yes | yes |

Each row has at least two gaps. The nearest is WasmFX's: its continuations already have types that the engine checks, and a serialization of them would need a format, a validator in the style of `validateState` that the specification could define, and a rule for the references they hold, which is where the capabilities of Chapter 19 come in. Whether engines can provide it without giving up the optimizations that keep state in machine registers is the open question.

## 18.10 Toward a reusable API

The chapter added `lib/os9b.js` and `lib/programs-18.js`.

```js
world({ latency, perByte, replicas, warm }) → { alpha, beta, link, runTo, finish, tick, migrate }
node.spawn(src, { engine: 'machine' | 'native' }) → process      // a tick program, or one with _start
migrate(w, p, to, { ask, memory, engine, console, forge, validate }) → { ok, error, proc, parts, rebound, bytes, time }
sha256(bytes) → hex                                              // FIPS 180-4, synchronous
splitModule(code) → { skeleton, skeletonHash, funcs: [{ hash, body, type, index }] };  assemble(skeleton, bodies) → code
encodeState(snapshot, module, hashOf, { memory }) → { bytes, sizes };  decodeState(bytes, module, indexOf) → snapshot
validateState(snapshot, module) → { ok, error }                  // everything Machine.restore trusts
capture(process) → snapshot                                      // any step on the teaching machine; between ticks on the host engine
P.wc(path, k), P.tally(path, k)                                  // lib/programs-18.js
```

Three properties hold, and the check script tests them. A process migrated at any step, with code by hash and state by snapshot, finishes as one that stayed. Every forged state in §18.6 is refused, and every honest one is accepted. And `tally` gives the same output whichever engines and nodes its ticks run on.

## Key points

- A running computation is code, captured state, the rest of the computation and resources, and each moves differently.
- Closure conversion turns captured state into an explicit environment record, leaving closed code that can be named by a static pointer valid wherever the same program runs.
- Content-addressed code names each function by a hash of its contents; a target receives only the hashes it lacks, and checks that everything it receives hashes to its name.
- A serialized continuation writes the rest of a computation as frames of static pointers and environments; OS-9b's for `wc` is 195 bytes, against 65,687 with all of memory, and the whole move puts 781 bytes on the link against 66,273 for Chapter 16's eager copy.
- Resource rebinding reconnects each handle on arrival, to a local resource with the same name and content or to a proxy; rebinding a console or a clock changes what the program means.
- A migrated state is untrusted input: validating it against its code makes it safe to run, but only authentication makes it honest.
- An engine that cannot show its stack can be checkpointed only between calls, so a program that moves between engines must keep its state in memory and globals at those points.
- No system yet has continuations that are typed, serializable, explicit about their resources, validatable and compiled at once; WebAssembly's stack-switching continuations have the first and the last.

## Further reading

- [Germain, Feeley and Monnier, 2006](lab:demo?id=termite06): Termite Scheme, where migration is capturing a continuation and sending it, and resources become processes.
- [Epstein, Black and Peyton Jones, 2011](lab:demo?id=cloudhaskell11): Cloud Haskell's static pointers and serializable closures, and the same-executable assumption behind them.
- [Unison, The Big Idea](lab:demo?id=unison): code named by the hash of its syntax tree, and what follows for builds, dependencies and sending code between machines.
- [Feeley, 2015](lab:demo?id=feeley15): one compiler that lets a running task migrate between programs written in different host languages.
- [Nakata and Matsubara, 2026 preprint](lab:demo?id=nakata26): runtime-neutral checkpoints by self-hosting an interpreter, with a fair account of the other approaches.
- [Tinto, Marchiori and Vardanega, 2025](lab:demo?id=tinto25): live migration of compiled WebAssembly modules by injecting checkpoint and restore code into their bytecode.
- [Phipps-Costin et al., 2023](lab:demo?id=wasmfx23): typed continuations for WebAssembly, the closest thing to the object §18.9 asks for.
