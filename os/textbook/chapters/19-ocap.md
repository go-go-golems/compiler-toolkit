# Distributed object capabilities

Chapter 10 made authority a matter of holding a key, an entry in a process's handle table, and Chapter 16 connected two kernels by a link on which every remote call costs a round trip. This chapter joins the two: a handle that names an object on another machine, kept as unforgeable there as it is at home. The mechanism comes from the E language and its protocol CapTP, and lives on in Cap'n Proto, in Agoric's and Spritely's systems and in the OCapN effort to standardise it: each pair of kernels keeps tables of the references that cross between them, a message can be sent to a result that does not exist yet (a promise), and a reference to a third machine's object can be handed on without a proxy. The chapter builds OS-10, three small kernels that exchange such references, and measures what each mechanism saves and what fails without it. Afterwards you will be able to say what a remote reference is in table entries, how many round trips a chain of calls costs with and without pipelining, and why a remote reference needs counting before it can be forgotten.

## 19.1 A handle that names a remote object

In Chapter 3 a process named its resources by handles: small integers that index a table the kernel keeps for that process. Handle 3 in one process and handle 3 in another are different entries, and a process cannot name an entry it was not given, so a handle is a capability: it both designates a resource and conveys the right to use it. Chapter 10 developed the idea into object capabilities, where the resource is an object that serves messages and the only way to get a handle is to be given one.

All of that happened inside one kernel. Chapter 16's kernels already reached across the link, but by name: any process that could spell `/home/ada/notes.txt` could ask the other node to open it, which is ambient authority stretched over a network. Suppose instead that a process on kernel K1 should be able to use exactly one object that a process on kernel K2 serves, and no other. Two obvious designs fail.

- Send the handle's integer. Handle 5 is an index into one process's table on K2 and means nothing on K1, or means something different.
- Send the address of K2's kernel object. K1 could then send any address it likes, including that of an object it was never given. The capability would be forgeable.

There are two working designs. The first makes the capability a number too large to guess. Amoeba named every object by a 128-bit capability: 48 bits for the port of the server (its address on the network), 24 for the object, 8 for the rights, and a 48-bit check field that protects the others cryptographically ([Mullender et al., 1990](lab:demo?id=amoeba90)). Protection then rests on keeping capabilities secret: whoever learns the bits holds the authority, and the server cannot tell who that is. The second design, the one this chapter builds, keeps the capability in the kernels and sends only positions in tables that mean something on one link.

A **remote reference** is a handle whose kernel object, the entry the kernel keeps to say what the handle names, stands for an object on another machine. A process uses it exactly like a local handle: it sends messages on it, passes it to others, drops it. The process cannot tell from the handle where the object is, and the kernel does the rest.

An **export table** is the table a kernel keeps, for one link, of its own objects that the kernel at the other end of the link may name. The exporting kernel chooses the position of each entry and records the object it stands for. When K2 sends K1 a reference to one of its objects, it puts the object in its export table for K1 and sends the position.

An **import table** is the table a kernel keeps, for one link, of the objects the other kernel has exported to it and its own processes hold. Position $i$ in K1's import table for K2 is position $i$ in K2's export table for K1, and nothing else. A remote reference is a handle whose kernel object is an import table entry.

Two properties make this a capability system and not just a naming scheme. The tables are per link: K1's position 1 from K2 says nothing about K3's position 1, so a position leaked from one link is useless on another. And a kernel only ever dereferences positions it allocated: when a message arrives addressed to export position 7, K2 looks in its own export table for the link the message came on, and if K2 never exported position 7 to that kernel, the message fails. A dishonest K1 can send any number it likes and reach only what K2 gave it. The link itself must be authenticated, so that K2 knows which kernel is at the other end; the real protocols run over encrypted, authenticated channels, and OS-10's simulated link is trusted by construction.

This is the design of CapTP, the Capability Transport Protocol of the E language, in which each side of a connection between two *vats* (E's word for a process with its own objects and event loop) keeps four integer-indexed tables in pairs ([E's CapTP documentation](lab:demo?id=captp); [Miller, 2006](lab:demo?id=miller06)). Two hold references and two hold calls in progress, which §19.2 needs:

| table, on each side of a link | an entry stands for | position chosen by | its partner on the other side |
|---|---|---|---|
| exports | one of my objects that you may name | me | your imports |
| imports | one of your objects that my processes hold | you | your exports |
| questions | a message I sent you whose answer I await | me | your answers |
| answers | a message you sent me whose answer I owe | you | your questions |

Cap'n Proto's RPC protocol keeps the same four tables and says so, and suggests choosing positions as Unix chooses file descriptors, the lowest free number ([Cap'n Proto RPC protocol](lab:demo?id=capnprpc)). Agoric's SwingSet applies the idea inside one machine: its kernel keeps, for each vat, a capability list that the vat cannot read, and a vat can name only what an earlier delivery gave it ([SwingSet documentation](lab:demo?id=swingset)), as a process can name only its handles in Chapter 3.

A connection needs a first reference to start from. OCapN's draft specification exports a *bootstrap object* at position 0 on every connection ([OCapN draft CapTP specification](lab:demo?id=ocapn)). OS-10 does the same: a server process publishes one of its objects as its kernel's bootstrap object, and a client process can be started with handle 0 bound to another kernel's position 0, the way Chapter 3 started a process with a preopened directory.

## 19.2 Eventual send and promises

A remote message costs a round trip, and in Chapter 16 the caller spent it waiting: an RPC stops the calling process until the reply comes back. E made a different choice. An *eventual send* puts the message on its way and returns at once, and the caller gets something to hold in the meantime.

A **promise** is a reference to the result of a message that has not been answered yet. It is *pending* until the answer arrives, and then it is either *fulfilled*, with a value or a reference, or *broken*, with an error. JavaScript's promises have the same three states, with *rejected* for broken. The difference that matters here is that an E promise is a reference: a program can send messages to it before it is fulfilled, and those messages wait for the result, wherever the result is decided ([Miller, 2006](lab:demo?id=miller06), chapter 16). E also promises an order: messages sent on one reference are delivered in the order in which they were sent. §19.4 shows how a promise can put that rule at risk.

On the wire, a promise for a remote result is a pair of entries. The sender of the message allocates a position in its questions table and sends it with the message; the receiver puts a promise at the same position in its answers table, delivers the message, and when the answer is known it sends a message that resolves the question. Because the questioner chooses answer positions and the exporter chooses export positions, two kernels never collide when both allocate at once. OS-10 calls the two messages `deliver` and `resolve`; the names other systems give them are collected in §19.7.

Inside a message, a *descriptor* is the part that names its target or a reference it carries: an export position, an answer position, a value, or a gift (§19.4). The chapter writes descriptors one way in its logs, figures and sketches:

- `eN` is position N in the export table of the kernel that serves the object. The kernel that imported it holds the same N in its import table, so `e1` names the same reference on both sides of the link.
- `qN` is question N of the kernel that sent the message, which the receiving kernel holds as answer N.
- `e0.lookup() → q1` is a `deliver`: the message `lookup` sent to e0, asking question 1. `q1 = e1` is the `resolve` that answers question 1 with the reference e1, and `q1 = 'd'` one that answers it with a value.

(On the wire, OCapN's draft and OS-10's kernel name descriptors from the receiver's point of view, "your export 1" or "a new import 1"; the notation here does not need that, because an `eN` always belongs to the kernel serving the object.)

OS-10 gives its processes seven system calls in the module `cap`. A process names everything by handles, and every handle is a capability: to a local object, to a remote one, or to a promise.

| import | does |
|---|---|
| `cap.send(h, method, arg, c) → p` | sends `(method, arg)` to the object `h` names, with capability `c` attached (or −1); returns at once with a new handle `p` for a promise of the answer |
| `cap.wait(p) → v` | suspends the process until `p` settles; returns its value, 0 if it became a reference, or −32 if it broke; the program must know from the method whether to expect a value or a reference |
| `cap.make(tag) → h` | creates an object served by this process; its messages arrive marked with `tag` |
| `cap.publish(h) → 0` | makes `h` this kernel's bootstrap object, position 0 on every link |
| `cap.recv(buf) → 0` | suspends until a message arrives for one of this process's objects; copies out its tag, method, argument and attached handle to `buf` |
| `cap.reply(v, c) → 0` | settles the promise of the message being served, with the value `v`, or with the capability `c` if `c ≥ 0` |
| `cap.drop(h) → 0` | forgets a handle |
| `os.putc(c)` | writes a byte to the console; OS-10's console shows a negative value, such as a broken promise's −32, as `!` |

`wait` and `recv` suspend the process with `Machine.SUSPEND`, and the kernel resumes it when the promise settles or a message arrives (Chapter 5). The error −32 is Linux's `EPIPE`, "broken pipe", used here for a broken promise. `recv` copies the message out to four `i32` fields at `buf`:

| offset | field |
|---:|---|
| 0 | the tag of the object the message was sent to |
| 4 | the method |
| 8 | the argument |
| 12 | the handle of the attached capability in the receiver's own table, or −1 |

The chapter's first example walks a chain of directories on another kernel. K2 runs `dirs`, a server with nine objects, `dirs#0` to `dirs#8`, and `dirs#0` is its bootstrap object. Method 1, `lookup`, on `dirs#k` answers with a reference to `dirs#(k+1)`, and method 2, `read`, answers with the byte `'a' + k`. The client `walk` runs on K1 with handle 0 bound to K2's bootstrap object. It looks up three times, reads the last directory and prints the byte:

```wat
(module
  (import "cap" "send" (func $send (param i32 i32 i32 i32) (result i32)))
  (import "cap" "wait" (func $wait (param i32) (result i32)))
  (import "os" "putc" (func $putc (param i32)))
  (func $start (export "_start") (local $h i32) (local $n i32)
    i32.const 3
    local.set $n
    block $done
      loop $next
        local.get $n
        i32.eqz
        br_if $done
        local.get $h
        i32.const 1
        i32.const 0
        i32.const -1
        call $send
        local.tee $h
        call $wait
        drop
        local.get $n
        i32.const 1
        i32.sub
        local.set $n
        br $next
      end
    end
    local.get $h
    i32.const 2
    i32.const 0
    i32.const -1
    call $send
    call $wait
    call $putc))
```

`$h` starts at 0, the bootstrap reference. Each pass sends `lookup` to `$h`, keeps the promise's handle in `$h`, and waits for it. When the wait returns, the promise has become a remote reference to the next directory, and the next pass sends to it. After three passes the program sends `read`, waits for the byte, and prints `d`.

Here is the server. The first loop makes the nine objects and keeps their handles at addresses 0, 4, …, 32, so that object `k` has tag `k` and its handle is at address `4k`; then `dirs#0` is published. The second loop receives a message at `buf` = 64, reads its tag and method, and answers `lookup` with the capability whose handle is at `4(k+1)` (the first argument of `reply`, 0, is ignored when a capability is given) and `read` with the value `'a' + k` and no capability:

```wat
(module
  (import "cap" "make" (func $make (param i32) (result i32)))
  (import "cap" "publish" (func $publish (param i32) (result i32)))
  (import "cap" "recv" (func $recv (param i32) (result i32)))
  (import "cap" "reply" (func $reply (param i32 i32) (result i32)))
  (memory 1)
  (func $start (export "_start") (local $k i32) (local $tag i32)
    loop $make
      local.get $k
      i32.const 4
      i32.mul
      local.get $k
      call $make
      i32.store
      local.get $k
      i32.const 1
      i32.add
      local.tee $k
      i32.const 9
      i32.lt_u
      br_if $make
    end
    i32.const 0
    i32.load
    call $publish
    drop
    loop $serve
      i32.const 64
      call $recv
      drop
      i32.const 64
      i32.load
      local.set $tag
      i32.const 68
      i32.load
      i32.const 1
      i32.eq
      if
        i32.const 0
        local.get $tag
        i32.const 1
        i32.add
        i32.const 4
        i32.mul
        i32.load
        call $reply
        drop
      else
        local.get $tag
        i32.const 97
        i32.add
        i32.const -1
        call $reply
        drop
      end
      br $serve
    end))
```

Here is the run on OS-10, with a link whose latency is 5 ticks each way. OS-10's link is simpler than Chapter 16's: every message takes the same time whatever its size, because every message here is a few bytes and the question is how often a process waits. A round trip therefore costs 10 ticks. Running a process takes no ticks at all. Each kernel runs every process that can run until all of them wait, and then the clock jumps to the next arrival of a message (§19.7). Only the link costs time, which is why `dirs` answers each lookup at the tick it arrives.

```text
 t   link       message
 0   K1 → K2    e0.lookup() → q1
 5   K2 → K1    q1 = e1
10   K1 → K2    e1.lookup() → q2
15   K2 → K1    q2 = e2
20   K1 → K2    e2.lookup() → q3
25   K2 → K1    q3 = e3
30   K1 → K2    e3.read() → q4
35   K2 → K1    q4 = 'd'
```

Each line is one message as the kernel logged it; `t` is the tick at which it was sent, and it arrives 5 ticks later. The first `deliver` goes to K2's bootstrap object e0. K2 answers question 1 with a reference it has just entered at position 1 of its export table, and K1 enters the same reference at position 1 of its import table when the answer arrives at t = 10. Figure 19.1 is the state at that moment.

<!-- fig:19-ocap/tables -->
```svg
<svg viewBox="0 0 680 334" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<rect x="12" y="28" width="300" height="294" class="" fill="none" stroke="currentColor" stroke-width="0.8"/><text x="22" y="46" class="b">kernel K1</text><rect x="368" y="28" width="300" height="294" class="" fill="none" stroke="currentColor" stroke-width="0.8"/><text x="378" y="46" class="b">kernel K2</text><line x1="340" y1="20" x2="340" y2="330" class="mut dash" stroke-width="1"/><text x="340" y="14" class="mut" text-anchor="middle">link, latency 5</text><text x="28" y="66" class="lbl mut">process walk: handle table</text><text x="32" y="82" class="mut" font-size="9.5">handle</text><text x="92" y="82" class="mut" font-size="9.5">names</text><rect x="28" y="88" width="268" height="17" class="f-fill" stroke="none"/><text x="32" y="100" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">h0</text><text x="92" y="100" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">e0, K2's bootstrap object</text><rect x="28" y="105" width="268" height="17" class="f-sel" stroke="none"/><text x="32" y="117" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">h1</text><text x="92" y="117" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">promise q1, which became e1</text><rect x="28" y="88" width="268" height="34" class="" fill="none" stroke="currentColor" stroke-width="0.6"/><text x="28" y="150" class="lbl mut">import table, for K2</text><text x="32" y="166" class="mut" font-size="9.5">position</text><text x="102" y="166" class="mut" font-size="9.5">received</text><text x="182" y="166" class="mut" font-size="9.5">stands for</text><rect x="28" y="172" width="268" height="17" class="f-fill" stroke="none"/><text x="32" y="184" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">0</text><text x="102" y="184" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">(bootstrap)</text><text x="182" y="184" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">K2's e0</text><rect x="28" y="189" width="268" height="17" class="f-sel" stroke="none"/><text x="32" y="201" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">1</text><text x="102" y="201" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">1 time</text><text x="182" y="201" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">K2's e1</text><rect x="28" y="172" width="268" height="34" class="" fill="none" stroke="currentColor" stroke-width="0.6"/><text x="28" y="234" class="lbl mut">questions, for K2</text><text x="32" y="250" class="mut" font-size="9.5">position</text><text x="102" y="250" class="mut" font-size="9.5">state</text><rect x="28" y="256" width="268" height="17" class="f-fill" stroke="none"/><text x="32" y="268" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">q1</text><text x="102" y="268" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">fulfilled: e1</text><rect x="28" y="256" width="268" height="17" class="" fill="none" stroke="currentColor" stroke-width="0.6"/><text x="384" y="66" class="lbl mut">export table, for K1</text><text x="388" y="82" class="mut" font-size="9.5">position</text><text x="458" y="82" class="mut" font-size="9.5">object</text><text x="548" y="82" class="mut" font-size="9.5">sent</text><rect x="384" y="88" width="268" height="17" class="f-fill" stroke="none"/><text x="388" y="100" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">0</text><text x="458" y="100" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">dirs#0</text><text x="548" y="100" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">(bootstrap)</text><rect x="384" y="105" width="268" height="17" class="f-sel" stroke="none"/><text x="388" y="117" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">1</text><text x="458" y="117" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">dirs#1</text><text x="548" y="117" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">1 time</text><rect x="384" y="88" width="268" height="34" class="" fill="none" stroke="currentColor" stroke-width="0.6"/><text x="384" y="150" class="lbl mut">answers, for K1</text><text x="388" y="166" class="mut" font-size="9.5">position</text><text x="458" y="166" class="mut" font-size="9.5">state</text><rect x="384" y="172" width="268" height="17" class="f-fill" stroke="none"/><text x="388" y="184" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">q1</text><text x="458" y="184" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">fulfilled: dirs#1</text><rect x="384" y="172" width="268" height="17" class="" fill="none" stroke="currentColor" stroke-width="0.6"/><text x="384" y="234" class="lbl mut">process dirs: handle table</text><text x="388" y="250" class="mut" font-size="9.5">handle</text><text x="448" y="250" class="mut" font-size="9.5">names</text><rect x="384" y="256" width="268" height="17" class="f-fill" stroke="none"/><text x="388" y="268" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">h0</text><text x="448" y="268" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">dirs#0</text><rect x="384" y="273" width="268" height="17" class="f-sel" stroke="none"/><text x="388" y="285" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">h1</text><text x="448" y="285" class="acc" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">dirs#1</text><rect x="384" y="290" width="268" height="17" class="f-fill" stroke="none"/><text x="388" y="302" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">h2 … h8</text><text x="448" y="302" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">dirs#2 … dirs#8</text><rect x="384" y="256" width="268" height="51" class="" fill="none" stroke="currentColor" stroke-width="0.6"/><path d="M296,113.5 C320,113.5 320,197.5 296,197.5" class="acc" stroke-width="1.2" fill="none" marker-end="url(#ara)"/><line x1="296" y1="197.5" x2="384" y2="113.5" class="acc" stroke-width="1.4" marker-end="url(#ara)"/><path d="M652,113.5 C680,113.5 680,281.5 652,281.5" class="acc" stroke-width="1.2" fill="none" marker-end="url(#ara)"/><text x="344" y="227.5" class="acc" text-anchor="middle">position 1</text><text x="344" y="239.5" class="acc" text-anchor="middle">on this link</text></svg>
```

**Figure 19.1.** One remote reference, as OS-10's tables hold it at t = 10 of the run above, when the answer to question 1 has arrived. Process `walk` on K1 holds handle `h1`, whose kernel object is the promise of question 1; the promise has become e1, entry 1 of K1's import table for K2, which is entry 1 of K2's export table for K1 and names object `dirs#1`, served by process `dirs` through its handle `h1`. Red is the path of the reference. The "received" and "sent" columns count how often the reference has crossed the link; §19.5 needs them for garbage collection. No table on either side holds a number that the other side could use on another link.

Four round trips, 40 ticks, 8 messages: the program pays a full round trip for every lookup, although it never looks at the references it receives except to send the next message.

## 19.3 Promise pipelining

The client waited for each reference only to send a message on it. The message could have gone at once, if it could be addressed to the answer instead of the reference.

**Promise pipelining** is sending a message to a promise for a remote result, so that the message travels to the kernel that will decide the result and waits there, not at the sender. In OS-10 it needs no new system call. A promise is a handle like any other, so the pipelined client sends the next `lookup` to the promise and never waits for it. The two programs differ in three lines:

```text
waiting                     pipelined
        call $send                  call $send
        local.tee $h                local.set $h
        call $wait
        drop
```

When K1's kernel delivers a message to a handle whose promise is still pending and whose question is on another kernel, it sends the message to that kernel addressed to the answer position, with a new question for its own answer. When the promise has already been fulfilled with a reference, the kernel *shortens* it: it follows the promise to the reference it became and delivers there, so later messages go to the object directly. This is the whole mechanism, the kernel's `deliver` from `lib/os10.js`:

```js
deliver(target, msg) {
  if (!isRef(target)) return this.fail(msg, EINVAL);
  const t = this.shorten(target);                 // follow promises that have already become references
  if (t.kind === 'object') return this.toInbox(t.proc, t.tag, msg);         // served on this kernel
  if (t.kind === 'promise' && t.state === 'pending')
    return t.question && t.question.live ? this.wireDeliver(t.question.peer, { answer: t.question.pos }, msg)   // pipelining
                                         : t.queue.push(msg);               // decided here: wait in the promise
  if (t.kind === 'import' && !t.broken) return this.wireDeliver(t.peer, { export: t.pos }, msg);
  this.fail(msg, t.kind === 'promise' && t.state === 'broken' ? t.error : t.kind === 'promise' ? EINVAL : EPIPE);
}
```

A message to an object on this kernel goes to the inbox of the process that serves it. A message to a pending promise whose answer another kernel decides goes to that kernel, addressed to the answer; `wireDeliver` gives the message a question of its own and puts it on the link. A message to a pending promise decided here waits in the promise's queue, and a message to an import goes to the export it stands for. Anything else fails: a broken promise passes on its error, a promise fulfilled with a number is not a reference (−22, `EINVAL`), and a broken import gives −32.

The run of the pipelined client:

```text
 t   link       message
 0   K1 → K2    e0.lookup() → q1
 0   K1 → K2    q1.lookup() → q2
 0   K1 → K2    q2.lookup() → q3
 0   K1 → K2    q3.read() → q4
 5   K2 → K1    q1 = e1
 5   K2 → K1    q2 = e2
 5   K2 → K1    q3 = e3
 5   K2 → K1    q4 = 'd'
```

All four messages leave at t = 0. On K2 the first goes to `dirs`; the second, `q1.lookup()`, is addressed to answer 1, which is still pending, so it waits in that promise. When `dirs` answers the first lookup with `dirs#1`, the promise is fulfilled and the waiting message goes to `dirs#1` at once, on K2, without crossing the link. The same happens down the chain, and the byte comes back at t = 10. One round trip instead of four.

<!-- fig:19-ocap/pipeline -->
```svg
<svg viewBox="0 0 680 366" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="30" y="10" class="lbl mut">waiting for every lookup</text><text x="160" y="30" class="b" text-anchor="middle">K1: walk</text><line x1="160" y1="36" x2="160" y2="338" class="mut" stroke-width="1"/><text x="260" y="30" class="b" text-anchor="middle">K2: dirs</text><line x1="260" y1="36" x2="260" y2="338" class="mut" stroke-width="1"/><line x1="28" y1="42" x2="33" y2="42" class="mut" stroke-width="1"/><text x="26" y="45.5" class="mut" text-anchor="end" font-size="9">0</text><line x1="28" y1="73.8" x2="33" y2="73.8" class="mut" stroke-width="1"/><text x="26" y="77.3" class="mut" text-anchor="end" font-size="9">5</text><line x1="28" y1="105.6" x2="33" y2="105.6" class="mut" stroke-width="1"/><text x="26" y="109.1" class="mut" text-anchor="end" font-size="9">10</text><line x1="28" y1="137.3" x2="33" y2="137.3" class="mut" stroke-width="1"/><text x="26" y="140.8" class="mut" text-anchor="end" font-size="9">15</text><line x1="28" y1="169.1" x2="33" y2="169.1" class="mut" stroke-width="1"/><text x="26" y="172.6" class="mut" text-anchor="end" font-size="9">20</text><line x1="28" y1="200.9" x2="33" y2="200.9" class="mut" stroke-width="1"/><text x="26" y="204.4" class="mut" text-anchor="end" font-size="9">25</text><line x1="28" y1="232.7" x2="33" y2="232.7" class="mut" stroke-width="1"/><text x="26" y="236.2" class="mut" text-anchor="end" font-size="9">30</text><line x1="28" y1="264.4" x2="33" y2="264.4" class="mut" stroke-width="1"/><text x="26" y="267.9" class="mut" text-anchor="end" font-size="9">35</text><line x1="28" y1="296.2" x2="33" y2="296.2" class="mut" stroke-width="1"/><text x="26" y="299.7" class="mut" text-anchor="end" font-size="9">40</text><line x1="28" y1="328" x2="33" y2="328" class="mut" stroke-width="1"/><text x="26" y="331.5" class="mut" text-anchor="end" font-size="9">45</text><line x1="160" y1="42" x2="258" y2="73.8" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="260" y1="73.8" x2="162" y2="105.6" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="160" y1="105.6" x2="258" y2="137.3" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="260" y1="137.3" x2="162" y2="169.1" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="160" y1="169.1" x2="258" y2="200.9" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="260" y1="200.9" x2="162" y2="232.7" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="160" y1="232.7" x2="258" y2="264.4" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="260" y1="264.4" x2="162" y2="296.2" class="acc" stroke-width="1.4" marker-end="url(#ara)"/><text x="155" y="45.5" text-anchor="end" font-size="9.5">e0.lookup() → q1</text><text x="265" y="77.3" font-size="9.5">q1 = e1</text><text x="155" y="109.1" text-anchor="end" font-size="9.5">e1.lookup() → q2</text><text x="265" y="140.8" font-size="9.5">q2 = e2</text><text x="155" y="172.6" text-anchor="end" font-size="9.5">e2.lookup() → q3</text><text x="265" y="204.4" font-size="9.5">q3 = e3</text><text x="155" y="236.2" text-anchor="end" font-size="9.5">e3.read() → q4</text><text x="265" y="267.9" class="acc" font-size="9.5">q4 = 'd'</text><circle cx="160" cy="296.2" r="3" class="f-acc"/><text x="152" y="314.2" class="acc" text-anchor="end">prints 'd' at t = 40</text><text x="160" y="356" class="mut" text-anchor="middle">4 round trips · 8 messages · 63 steps · 10 crossings</text><text x="370" y="10" class="lbl mut">pipelined: send to the promise</text><text x="500" y="30" class="b" text-anchor="middle">K1: walk</text><line x1="500" y1="36" x2="500" y2="338" class="mut" stroke-width="1"/><text x="600" y="30" class="b" text-anchor="middle">K2: dirs</text><line x1="600" y1="36" x2="600" y2="338" class="mut" stroke-width="1"/><line x1="368" y1="42" x2="373" y2="42" class="mut" stroke-width="1"/><text x="366" y="45.5" class="mut" text-anchor="end" font-size="9">0</text><line x1="368" y1="73.8" x2="373" y2="73.8" class="mut" stroke-width="1"/><text x="366" y="77.3" class="mut" text-anchor="end" font-size="9">5</text><line x1="368" y1="105.6" x2="373" y2="105.6" class="mut" stroke-width="1"/><text x="366" y="109.1" class="mut" text-anchor="end" font-size="9">10</text><line x1="368" y1="137.3" x2="373" y2="137.3" class="mut" stroke-width="1"/><text x="366" y="140.8" class="mut" text-anchor="end" font-size="9">15</text><line x1="368" y1="169.1" x2="373" y2="169.1" class="mut" stroke-width="1"/><text x="366" y="172.6" class="mut" text-anchor="end" font-size="9">20</text><line x1="368" y1="200.9" x2="373" y2="200.9" class="mut" stroke-width="1"/><text x="366" y="204.4" class="mut" text-anchor="end" font-size="9">25</text><line x1="368" y1="232.7" x2="373" y2="232.7" class="mut" stroke-width="1"/><text x="366" y="236.2" class="mut" text-anchor="end" font-size="9">30</text><line x1="368" y1="264.4" x2="373" y2="264.4" class="mut" stroke-width="1"/><text x="366" y="267.9" class="mut" text-anchor="end" font-size="9">35</text><line x1="368" y1="296.2" x2="373" y2="296.2" class="mut" stroke-width="1"/><text x="366" y="299.7" class="mut" text-anchor="end" font-size="9">40</text><line x1="368" y1="328" x2="373" y2="328" class="mut" stroke-width="1"/><text x="366" y="331.5" class="mut" text-anchor="end" font-size="9">45</text><line x1="500" y1="42" x2="598" y2="73.8" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="500" y1="45" x2="598" y2="76.8" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="500" y1="48" x2="598" y2="79.8" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="500" y1="51" x2="598" y2="82.8" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="600" y1="73.8" x2="502" y2="105.6" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="600" y1="76.8" x2="502" y2="108.6" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="600" y1="79.8" x2="502" y2="111.6" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="600" y1="82.8" x2="502" y2="114.6" class="acc" stroke-width="1.4" marker-end="url(#ara)"/><text x="495" y="45.5" text-anchor="end" font-size="9.5">e0.lookup() → q1</text><text x="495" y="56.5" text-anchor="end" font-size="9.5">q1.lookup() → q2</text><text x="495" y="67.5" text-anchor="end" font-size="9.5">q2.lookup() → q3</text><text x="495" y="78.5" text-anchor="end" font-size="9.5">q3.read() → q4</text><text x="605" y="77.3" font-size="9.5">q1 = e1</text><text x="605" y="88.3" font-size="9.5">q2 = e2</text><text x="605" y="99.3" font-size="9.5">q3 = e3</text><text x="605" y="110.3" class="acc" font-size="9.5">q4 = 'd'</text><circle cx="500" cy="105.6" r="3" class="f-acc"/><text x="492" y="123.6" class="acc" text-anchor="end">prints 'd' at t = 10</text><text x="500" y="356" class="mut" text-anchor="middle">1 round trip · 8 messages · 57 steps · 7 crossings</text></svg>
```

**Figure 19.2.** The two runs as sequence diagrams drawn from the network log, time downwards. `e0.lookup() → q1` is a `deliver` to export position 0 with answer position 1, and `q1.lookup()` is a `deliver` to answer position 1, which is pipelining. Left: each message waits for the previous answer, and the byte arrives at t = 40. Right: all four messages leave together, the server's kernel forwards each to the object its predecessor produced, and the byte (red) arrives at t = 10. The message count is the same.

The counts generalise. For a walk of depth $n$ and a link of latency $L$, measured on OS-10 for $n = 0$ to 8:

$$ \text{elapsed}_{\text{waiting}} = 2L(n+1), \qquad \text{elapsed}_{\text{pipelined}} = 2L, \qquad \text{messages} = 2(n+1) \text{ for both.} $$

Pipelining saves waiting, not messages. Every call still needs its `deliver` and its `resolve`; what disappears is the sender's dependence on each answer before sending the next message. The client also does a little less work: it skips the $n$ waits, so it executes $14n + 15$ steps and $n + 4$ crossings instead of $16n + 15$ and $2n + 4$.

<!-- fig:19-ocap/cost -->
```svg
<svg viewBox="0 0 680 222" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="34" y="16" class="lbl mut">client elapsed time, ticks</text><line x1="60" y1="180" x2="314" y2="180" class="hair" stroke-width="1"/><text x="56" y="184" class="mut" text-anchor="end">0</text><line x1="60" y1="150" x2="314" y2="150" class="hair" stroke-width="1"/><text x="56" y="154" class="mut" text-anchor="end">20</text><line x1="60" y1="120" x2="314" y2="120" class="hair" stroke-width="1"/><text x="56" y="124" class="mut" text-anchor="end">40</text><line x1="60" y1="90" x2="314" y2="90" class="hair" stroke-width="1"/><text x="56" y="94" class="mut" text-anchor="end">60</text><line x1="60" y1="60" x2="314" y2="60" class="hair" stroke-width="1"/><text x="56" y="64" class="mut" text-anchor="end">80</text><line x1="60" y1="30" x2="314" y2="30" class="hair" stroke-width="1"/><text x="56" y="34" class="mut" text-anchor="end">100</text><text x="64" y="196" class="mut" text-anchor="middle">0</text><text x="126.5" y="196" class="mut" text-anchor="middle">2</text><text x="189" y="196" class="mut" text-anchor="middle">4</text><text x="251.5" y="196" class="mut" text-anchor="middle">6</text><text x="314" y="196" class="mut" text-anchor="middle">8</text><text x="314" y="212" class="mut" text-anchor="end">depth n of the walk</text><line x1="64" y1="165" x2="314" y2="45" class="ink dash" stroke-width="1"/><circle cx="64" cy="165" r="2.4" class="f-ink"/><circle cx="95.3" cy="150" r="2.4" class="f-ink"/><circle cx="126.5" cy="135" r="2.4" class="f-ink"/><circle cx="157.8" cy="120" r="2.4" class="f-ink"/><circle cx="189" cy="105" r="2.4" class="f-ink"/><circle cx="220.3" cy="90" r="2.4" class="f-ink"/><circle cx="251.5" cy="75" r="2.4" class="f-ink"/><circle cx="282.8" cy="60" r="2.4" class="f-ink"/><circle cx="314" cy="45" r="2.4" class="f-ink"/><line x1="64" y1="165" x2="314" y2="165" class="acc dash" stroke-width="1"/><circle cx="64" cy="165" r="2.4" class="f-acc"/><circle cx="95.3" cy="165" r="2.4" class="f-acc"/><circle cx="126.5" cy="165" r="2.4" class="f-acc"/><circle cx="157.8" cy="165" r="2.4" class="f-acc"/><circle cx="189" cy="165" r="2.4" class="f-acc"/><circle cx="220.3" cy="165" r="2.4" class="f-acc"/><circle cx="251.5" cy="165" r="2.4" class="f-acc"/><circle cx="282.8" cy="165" r="2.4" class="f-acc"/><circle cx="314" cy="165" r="2.4" class="f-acc"/><text x="73.4" y="48">waiting: 10(n + 1)</text><text x="164" y="153" class="acc">pipelined: 10, for every n</text><text x="390" y="16" class="lbl mut">messages on the link</text><line x1="416" y1="180" x2="656" y2="180" class="hair" stroke-width="1"/><text x="412" y="184" class="mut" text-anchor="end">0</text><line x1="416" y1="142.5" x2="656" y2="142.5" class="hair" stroke-width="1"/><text x="412" y="146.5" class="mut" text-anchor="end">5</text><line x1="416" y1="105" x2="656" y2="105" class="hair" stroke-width="1"/><text x="412" y="109" class="mut" text-anchor="end">10</text><line x1="416" y1="67.5" x2="656" y2="67.5" class="hair" stroke-width="1"/><text x="412" y="71.5" class="mut" text-anchor="end">15</text><line x1="416" y1="30" x2="656" y2="30" class="hair" stroke-width="1"/><text x="412" y="34" class="mut" text-anchor="end">20</text><text x="420" y="196" class="mut" text-anchor="middle">0</text><text x="479" y="196" class="mut" text-anchor="middle">2</text><text x="538" y="196" class="mut" text-anchor="middle">4</text><text x="597" y="196" class="mut" text-anchor="middle">6</text><text x="656" y="196" class="mut" text-anchor="middle">8</text><text x="656" y="212" class="mut" text-anchor="end">depth n of the walk</text><line x1="420" y1="165" x2="656" y2="45" class="ink dash" stroke-width="1"/><circle cx="420" cy="165" r="3.4" class="f-paper ink" stroke-width="1.2"/><circle cx="449.5" cy="150" r="3.4" class="f-paper ink" stroke-width="1.2"/><circle cx="479" cy="135" r="3.4" class="f-paper ink" stroke-width="1.2"/><circle cx="508.5" cy="120" r="3.4" class="f-paper ink" stroke-width="1.2"/><circle cx="538" cy="105" r="3.4" class="f-paper ink" stroke-width="1.2"/><circle cx="567.5" cy="90" r="3.4" class="f-paper ink" stroke-width="1.2"/><circle cx="597" cy="75" r="3.4" class="f-paper ink" stroke-width="1.2"/><circle cx="626.5" cy="60" r="3.4" class="f-paper ink" stroke-width="1.2"/><circle cx="656" cy="45" r="3.4" class="f-paper ink" stroke-width="1.2"/><circle cx="420" cy="165" r="2.4" class="f-acc"/><circle cx="449.5" cy="150" r="2.4" class="f-acc"/><circle cx="479" cy="135" r="2.4" class="f-acc"/><circle cx="508.5" cy="120" r="2.4" class="f-acc"/><circle cx="538" cy="105" r="2.4" class="f-acc"/><circle cx="567.5" cy="90" r="2.4" class="f-acc"/><circle cx="597" cy="75" r="2.4" class="f-acc"/><circle cx="626.5" cy="60" r="2.4" class="f-acc"/><circle cx="656" cy="45" r="2.4" class="f-acc"/><text x="428.9" y="48.8">both: 2(n + 1)</text><text x="428.9" y="65.3" class="mut">open: waiting · red: pipelined</text></svg>
```

**Figure 19.3.** What pipelining saves, measured on OS-10 with latency 5. Left: the client's elapsed time against the depth of the walk. Waiting costs one round trip of 10 ticks per call, $10(n+1)$; pipelining costs one round trip whatever the depth (red). Right: the messages on the link, `deliver` and `resolve`, are $2(n+1)$ in both cases.

The idea is older than E: Miller credits it to Liskov and Shrira's work of 1988, in a client–server setting, and E made it symmetric ([Miller, 2006](lab:demo?id=miller06)). In E, `x <- a()` is an eventual send: it sends `a()` to `x` and returns a promise at once. E's documentation uses the expression `(x <- a()) <- c(y <- b())`, which sends `a()` to `x` and `b()` to `y`, and then `c` to the promise of the first answer, with the promise of the second as its argument. With RPC, `c` cannot leave before both `a` and `b` have returned: two round trips if `a` and `b` overlap, three if they run one after the other, and `c`'s own on top. With promises, all three messages leave together ([E's CapTP documentation](lab:demo?id=captp)). The pattern is everywhere in operating systems: resolving a path one component at a time is a chain of lookups, each of which returns the reference the next one needs.

> **Careful.** Pipelining helps only when the client forwards a result without looking at it. If the next message depends on the *value* of an answer, such as whether a lookup found anything, the client has to wait, and the round trip is back. A promise for a value is not a reference either: OS-10 refuses a message sent to a promise fulfilled with a number, with −22, `EINVAL`.

> **Try it.** Open [the pipelining race](lab:sketch?id=19-ocap/pipeline&depth=3&latency=5). The top half waits for every answer, the bottom half pipelines. Each step of the sketch's timeline advances the link's clock by one tick; it is not the book's step, one instruction, and a process does all its instructions within a tick. Watch the bottom client send four messages at t = 0 and finish at t = 10 while the top one is still on its second lookup. Then set `depth` to 8 and `latency` to 10: the waiting client needs 180 ticks, and the pipelined one still needs 20.

## 19.4 Third-party handoff

So far every reference has travelled between two kernels. Now let three take part. Alice runs on K1 and holds two remote references: one to Bob, served on K2, and one to Carol, served on K3. She sends Bob the reference to Carol, and Bob calls Carol three times, printing the letters `A`, `B` and `C` that Carol answers. Alice starts with handle 0 bound to K2's bootstrap object, which is Bob's, and handle 1 bound to K3's, which is Carol's. She sends Bob the message `take` with Carol attached. Bob finds Carol's handle at offset 12 of his `recv` buffer, replies 0, and sends `next()` to it three times, printing each answer. The three programs are in `lib/programs-19.js`.

K1's reference to Carol is K1's import position 0 for K3. That position means nothing on the K1–K2 link, so K1 cannot just send it. It can do one of two things.

The first is a proxy, the forwarder of §18.5. K1 treats its own import of Carol as one of its objects, exports it to K2, and relays every message Bob sends to it. The simplest implementations of Cap'n Proto work this way (§19.7): three-party interactions happen only through proxies, and Bob cannot form a direct connection to Carol ([Cap'n Proto RPC protocol](lab:demo?id=capnprpc)). It costs twice the latency on every call, and it makes K1 a residual dependency (Chapter 16) of Bob's use of Carol: if K1 fails, Bob loses Carol, although Alice finished long ago and neither Bob nor Carol has anything to do with K1.

The second is a handoff. A **third-party handoff** is the transfer of a remote reference from the kernel that holds it to another kernel, arranged so that the receiver gets its own entry in the exporter's table and sends its messages to the exporter directly. OCapN's draft names the three roles: the *gifter* holds the reference (K1), the *receiver* is given it (K2), and the *exporter* serves the object (K3) ([OCapN draft CapTP specification](lab:demo?id=ocapn)). Chapter 17's OS-9 did something similar for channels: when a channel's input end moved, the kernel told the holder of the other end where the channel now was, so that its messages went there directly. A handoff differs in one respect. A capability is copied, not moved, so the gifter keeps its own reference, and the exporter ends up with one entry for each link. The handoff takes three steps:

1. The gifter *deposits* the gift with the exporter, on the link they share: a gift identifier, the receiver it is for, and the reference itself as the exporter's own position.
2. In place of the reference, the gifter sends the receiver a descriptor that says "gift `g` at K3".
3. The receiver *withdraws* the gift from the exporter, on its own link to K3, as a question. The exporter checks that a gift `g` was deposited for this receiver, removes it, and answers with a fresh export on the K2–K3 link.

OS-10 does it in a few lines on each side, condensed here from `encode`, `decode` and `hand` in `lib/os10.js`:

```js
// gifter (K1): r is a reference imported from a third kernel, r.peer, about to be sent to `peer`
if (r.kind === 'import' && r.peer !== peer) {
  const id = `${this.name}g${this.nextGift++}`;                     // the gift's identifier, such as K1g1
  this.net.send(this.name, r.peer, { op: 'deposit', gift: id, for: peer, target: { export: r.pos } });
  return { gift: id, at: r.peer };                                  // the descriptor sent in place of r
}
// receiver (K2): a descriptor d = { gift, at } becomes a promise, the answer to a new question to the exporter
const q = this.session(d.at).nextQuestion++;
const pr = promise({ question: { peer: d.at, pos: q } });
this.net.send(this.name, d.at, { op: 'withdraw', gift: d.gift, answer: q });
// exporter (K3), once both the deposit and the withdrawal have arrived: a gift is for one receiver only
if (gift.for !== from) breakPromise(answer, EACCES); else resolve(answer, gift.ref);
```

The receiver does not wait for the withdrawal. It hands Bob a promise at once, and Bob's first call is pipelined to the withdrawal's answer: it reaches K3 right behind the `withdraw` and waits in that answer until the gift is found. If the `withdraw` overtakes the `deposit`, because the K1–K3 link is slower than the other two, K3 holds the withdrawal and everything pipelined behind it until the deposit arrives.

<!-- fig:19-ocap/handoff -->
```svg
<svg viewBox="0 0 680 436" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="22" y="10" class="lbl mut">proxy through K1</text><text x="140" y="30" class="b" text-anchor="middle">K2: bob</text><line x1="140" y1="36" x2="140" y2="408" class="mut" stroke-width="1"/><text x="222" y="30" class="b" text-anchor="middle">K1: alice</text><line x1="222" y1="36" x2="222" y2="408" class="mut" stroke-width="1"/><text x="304" y="30" class="b" text-anchor="middle">K3: carol</text><line x1="304" y1="36" x2="304" y2="408" class="mut" stroke-width="1"/><line x1="20" y1="42" x2="25" y2="42" class="mut" stroke-width="1"/><text x="18" y="45.5" class="mut" text-anchor="end" font-size="9">0</text><line x1="20" y1="92.9" x2="25" y2="92.9" class="mut" stroke-width="1"/><text x="18" y="96.4" class="mut" text-anchor="end" font-size="9">10</text><line x1="20" y1="143.7" x2="25" y2="143.7" class="mut" stroke-width="1"/><text x="18" y="147.2" class="mut" text-anchor="end" font-size="9">20</text><line x1="20" y1="194.6" x2="25" y2="194.6" class="mut" stroke-width="1"/><text x="18" y="198.1" class="mut" text-anchor="end" font-size="9">30</text><line x1="20" y1="245.4" x2="25" y2="245.4" class="mut" stroke-width="1"/><text x="18" y="248.9" class="mut" text-anchor="end" font-size="9">40</text><line x1="20" y1="296.3" x2="25" y2="296.3" class="mut" stroke-width="1"/><text x="18" y="299.8" class="mut" text-anchor="end" font-size="9">50</text><line x1="20" y1="347.1" x2="25" y2="347.1" class="mut" stroke-width="1"/><text x="18" y="350.6" class="mut" text-anchor="end" font-size="9">60</text><line x1="20" y1="398" x2="25" y2="398" class="mut" stroke-width="1"/><text x="18" y="401.5" class="mut" text-anchor="end" font-size="9">70</text><line x1="222" y1="42" x2="142" y2="67.4" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="140" y1="67.4" x2="220" y2="92.9" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="140" y1="70.4" x2="220" y2="95.9" class="acc" stroke-width="1.4" marker-end="url(#ara)"/><line x1="222" y1="92.9" x2="302" y2="118.3" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><text x="263" y="101.6" text-anchor="middle" font-size="9.5">next() → q1</text><line x1="304" y1="118.3" x2="224" y2="143.7" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><text x="263" y="127" text-anchor="middle" font-size="9.5">q1 = 'A'</text><line x1="222" y1="143.7" x2="142" y2="169.1" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="140" y1="169.1" x2="220" y2="194.6" class="acc" stroke-width="1.4" marker-end="url(#ara)"/><line x1="222" y1="194.6" x2="302" y2="220" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><text x="263" y="203.3" text-anchor="middle" font-size="9.5">next() → q2</text><line x1="304" y1="220" x2="224" y2="245.4" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><text x="263" y="228.7" text-anchor="middle" font-size="9.5">q2 = 'B'</text><line x1="222" y1="245.4" x2="142" y2="270.9" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="140" y1="270.9" x2="220" y2="296.3" class="acc" stroke-width="1.4" marker-end="url(#ara)"/><line x1="222" y1="296.3" x2="302" y2="321.7" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><text x="263" y="305" text-anchor="middle" font-size="9.5">next() → q3</text><line x1="304" y1="321.7" x2="224" y2="347.1" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><text x="263" y="330.4" text-anchor="middle" font-size="9.5">q3 = 'C'</text><line x1="222" y1="347.1" x2="142" y2="372.6" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><text x="135" y="70.9" text-anchor="end" font-size="9.5">e0.take(e1) → q1</text><text x="135" y="81.9" text-anchor="end" font-size="9.5">q1 = 0</text><text x="135" y="92.9" class="acc" text-anchor="end" font-size="9.5">e1.next() → q1</text><text x="135" y="172.6" text-anchor="end" font-size="9.5">q1 = 'A'</text><text x="135" y="183.6" class="acc" text-anchor="end" font-size="9.5">e1.next() → q2</text><text x="135" y="274.4" text-anchor="end" font-size="9.5">q2 = 'B'</text><text x="135" y="285.4" class="acc" text-anchor="end" font-size="9.5">e1.next() → q3</text><text x="135" y="376.1" text-anchor="end" font-size="9.5">q3 = 'C'</text><circle cx="140" cy="372.6" r="3" class="f-acc"/><text x="146" y="388.6" class="acc">bob prints ABC at t = 65</text><text x="218" y="426" class="mut" text-anchor="middle">messages: K1–K2 8 · K1–K3 6 · K2–K3 0</text><text x="360" y="10" class="lbl mut">third-party handoff</text><text x="478" y="30" class="b" text-anchor="middle">K2: bob</text><line x1="478" y1="36" x2="478" y2="408" class="mut" stroke-width="1"/><text x="560" y="30" class="b" text-anchor="middle">K1: alice</text><line x1="560" y1="36" x2="560" y2="408" class="mut" stroke-width="1"/><text x="642" y="30" class="b" text-anchor="middle">K3: carol</text><line x1="642" y1="36" x2="642" y2="408" class="mut" stroke-width="1"/><line x1="358" y1="42" x2="363" y2="42" class="mut" stroke-width="1"/><text x="356" y="45.5" class="mut" text-anchor="end" font-size="9">0</text><line x1="358" y1="92.9" x2="363" y2="92.9" class="mut" stroke-width="1"/><text x="356" y="96.4" class="mut" text-anchor="end" font-size="9">10</text><line x1="358" y1="143.7" x2="363" y2="143.7" class="mut" stroke-width="1"/><text x="356" y="147.2" class="mut" text-anchor="end" font-size="9">20</text><line x1="358" y1="194.6" x2="363" y2="194.6" class="mut" stroke-width="1"/><text x="356" y="198.1" class="mut" text-anchor="end" font-size="9">30</text><line x1="358" y1="245.4" x2="363" y2="245.4" class="mut" stroke-width="1"/><text x="356" y="248.9" class="mut" text-anchor="end" font-size="9">40</text><line x1="358" y1="296.3" x2="363" y2="296.3" class="mut" stroke-width="1"/><text x="356" y="299.8" class="mut" text-anchor="end" font-size="9">50</text><line x1="358" y1="347.1" x2="363" y2="347.1" class="mut" stroke-width="1"/><text x="356" y="350.6" class="mut" text-anchor="end" font-size="9">60</text><line x1="358" y1="398" x2="363" y2="398" class="mut" stroke-width="1"/><text x="356" y="401.5" class="mut" text-anchor="end" font-size="9">70</text><line x1="560" y1="42" x2="640" y2="67.4" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><text x="601" y="50.7" text-anchor="middle" font-size="9.5">deposit</text><line x1="560" y1="42" x2="480" y2="67.4" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="478" y1="67.4" x2="640" y2="92.9" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="478" y1="67.4" x2="558" y2="92.9" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="478" y1="70.4" x2="640" y2="95.9" class="acc" stroke-width="1.4" marker-end="url(#ara)"/><line x1="642" y1="92.9" x2="480" y2="118.3" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="642" y1="95.9" x2="480" y2="121.3" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="478" y1="118.3" x2="640" y2="143.7" class="acc" stroke-width="1.4" marker-end="url(#ara)"/><line x1="642" y1="143.7" x2="480" y2="169.1" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="478" y1="169.1" x2="640" y2="194.6" class="acc" stroke-width="1.4" marker-end="url(#ara)"/><line x1="642" y1="194.6" x2="480" y2="220" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><text x="473" y="70.9" text-anchor="end" font-size="9.5">e0.take(gift) → q1</text><text x="473" y="81.9" text-anchor="end" font-size="9.5">withdraw → q1</text><text x="473" y="92.9" text-anchor="end" font-size="9.5">q1 = 0</text><text x="473" y="103.9" class="acc" text-anchor="end" font-size="9.5">q1.next() → q2</text><text x="473" y="121.8" text-anchor="end" font-size="9.5">q1 = e1</text><text x="473" y="132.8" class="acc" text-anchor="end" font-size="9.5">e1.next() → q3</text><text x="473" y="143.8" text-anchor="end" font-size="9.5">q2 = 'A'</text><text x="473" y="172.6" text-anchor="end" font-size="9.5">q3 = 'B'</text><text x="473" y="183.6" class="acc" text-anchor="end" font-size="9.5">e1.next() → q4</text><text x="473" y="223.5" text-anchor="end" font-size="9.5">q4 = 'C'</text><circle cx="478" cy="220" r="3" class="f-acc"/><text x="484" y="236" class="acc">bob prints ABC at t = 35</text><text x="556" y="426" class="mut" text-anchor="middle">messages: K1–K2 2 · K1–K3 1 · K2–K3 8</text></svg>
```

**Figure 19.4.** Bob's three calls of Carol, from the network logs of two OS-10 runs with latency 5 on every link. Left: K1 exports a proxy; every `next()` goes from K2 to K1, from K1 to K3, and back the same way, four messages and 20 ticks per call, and Bob prints `ABC` at t = 65. Right: K1 deposits a gift at K3 and sends K2 a `gift` descriptor; K2 withdraws it and pipelines its first call behind the withdrawal; every call (red) goes straight from K2 to K3, and Bob prints `ABC` at t = 35. After t = 10, K1 carries no message at all.

The counts in Figure 19.4 have a second meaning: with the proxy, every message passes through K1; with the handoff, K1 carries 3 messages and drops out. Make K1 fail at t = 20, after Alice has exited: with the proxy, every one of Bob's calls breaks and he prints `!!!`; with the handoff, he prints `ABC` as before.

A handoff is also where an eavesdropper would try to steal a reference. In OCapN the gift identifier is 32 random bytes and the descriptor is signed, carrying a signature only the gifter could have made. OS-10 keeps only the check that matters for authority: K3 hands the gift to the kernel named in the deposit and to no other, and a fourth kernel that withdraws with a stolen identifier gets −13, `EACCES`.

> **Careful.** Shortening a promise can reorder the messages sent on it, and break E's rule of §19.2. Bob is safe: his first `next()` goes to the withdrawal's answer on K3 and the later ones to Carol's new export on K3, both over the K2–K3 link, which delivers in order. The rule breaks when the promise turns out to be an object on the sender's own kernel. In this run of OS-10, `order` on K1 gives `echo` on K2 a reference to `mark`, an object on K1, and sends three messages to the promise of echo's answer, which is `mark` itself; `mark` prints each message's number:
>
> - t = 0: `first` goes to K2, addressed to the answer; K2 forwards it back to `mark`, and it arrives at t = 10.
> - t = 4: `second` goes to K2 the same way, because the promise is still pending on K1; it comes back at t = 14.
> - t = 10: the answer arrives and says the promise is e1, K1's own export: `mark`. OS-10 shortens the promise and delivers `third` to `mark` at once.
>
> `mark` prints `132`. OS-10 has no defence against this. Cap'n Proto holds the later messages under an *embargo* until a `Disembargo` message, sent along the old path, comes back, which proves that everything sent before it has arrived ([Cap'n Proto RPC protocol](lab:demo?id=capnprpc)).

> **Try it.** Open [the handoff stepper](lab:sketch?id=19-ocap/handoff&mode=handoff&step=7). Each step of its timeline is one tick of the clock. At t = 7 the gift sits in K3's table, the `withdraw` and Bob's pipelined `next()` are on the K2–K3 link, and Alice is still waiting for Bob's answer to `take`. Step on and watch K3 export Carol to K2. Then set `mode` to `proxy` and `crash` to 20: Bob's calls die with K1. Finally, back in `handoff` mode, set `slow` to 20, so that the deposit arrives after the withdrawal: K3 holds the withdrawal, and Bob still prints `ABC`, ten ticks later.

## 19.5 Distributed garbage collection

Every `lookup` of §19.2 made K2 add an entry to its export table. When may K2 remove it? Not while any process on K1 holds the reference: a message could arrive for that position at any time, and the export entry is the only thing that gives the position its meaning. But a server that never removed an entry would grow its table without limit and keep every object it ever exported alive.

Inside one kernel the answer is to count handles, or to let a garbage collector find what nothing reaches (Chapter 7). Across kernels no one sees the whole graph. **Distributed garbage collection** is the reclaiming of exported objects that no remote holder can reach any more, by messages between the kernels that hold the references. CapTP collects only acyclic garbage and says so: the scheme works by "separate uncoordinated local interactions, with no global analysis", and it leaks cycles of references that span two vats ([E's CapTP documentation](lab:demo?id=captp)). A cycle is, for example, an object on K1 that holds a reference to an object on K2, which holds one back: after every other holder has gone, each export entry is still held by the other kernel's import, and counting never reaches zero.

The importer knows when its processes have stopped using a reference; only the exporter can delete the entry. The obvious protocol sends a `drop` when the last local handle goes, and the exporter deletes the entry on receipt. It has a race:

1. On a link of latency 4, process `user1` on K1 asks K2's server for a shared object. K2 exports it at position 1 and answers.
2. `user1` reads from it, prints, and exits at t = 16. K1's import 1 has no holder left, so K1 forgets it and sends `drop e1`.
3. Meanwhile `user2`, started on K1 at t = 13, has asked for the same shared object. K2 answers at t = 17 with export position 1 again, before the `drop` reaches it at t = 20.
4. K2 receives the `drop` and deletes export 1. At t = 21 K2's answer reaches K1, which enters import 1 anew and gives `user2` a handle to it.
5. `user2` reads from its reference. The message reaches K2 for export position 1, which no longer exists.

The fix is the same in every protocol of this chapter (§19.7 lists their messages). The exporter counts how many times it has *sent* each reference, and the importer counts how many times it has *received* it and reports that number, the *wire delta*, with the drop. The exporter subtracts the count and deletes the entry only at zero. In the run above, K2 had sent position 1 twice by t = 17, the drop says one, and the entry survives for `user2`.

<!-- fig:19-ocap/race -->
```svg
<svg viewBox="0 0 680 364" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="24" y="10" class="lbl mut">counted drop (OS-10)</text><text x="128" y="30" class="b" text-anchor="middle">K1: users</text><line x1="128" y1="36" x2="128" y2="338" class="mut" stroke-width="1"/><text x="218" y="30" class="b" text-anchor="middle">K2: shared</text><line x1="218" y1="36" x2="218" y2="338" class="mut" stroke-width="1"/><line x1="22" y1="42" x2="27" y2="42" class="mut" stroke-width="1"/><text x="20" y="45.5" class="mut" text-anchor="end" font-size="9">0</text><line x1="22" y1="77.8" x2="27" y2="77.8" class="mut" stroke-width="1"/><text x="20" y="81.3" class="mut" text-anchor="end" font-size="9">4</text><line x1="22" y1="113.5" x2="27" y2="113.5" class="mut" stroke-width="1"/><text x="20" y="117" class="mut" text-anchor="end" font-size="9">8</text><line x1="22" y1="149.3" x2="27" y2="149.3" class="mut" stroke-width="1"/><text x="20" y="152.8" class="mut" text-anchor="end" font-size="9">12</text><line x1="22" y1="185" x2="27" y2="185" class="mut" stroke-width="1"/><text x="20" y="188.5" class="mut" text-anchor="end" font-size="9">16</text><line x1="22" y1="220.8" x2="27" y2="220.8" class="mut" stroke-width="1"/><text x="20" y="224.3" class="mut" text-anchor="end" font-size="9">20</text><line x1="22" y1="256.5" x2="27" y2="256.5" class="mut" stroke-width="1"/><text x="20" y="260" class="mut" text-anchor="end" font-size="9">24</text><line x1="22" y1="292.3" x2="27" y2="292.3" class="mut" stroke-width="1"/><text x="20" y="295.8" class="mut" text-anchor="end" font-size="9">28</text><line x1="22" y1="328" x2="27" y2="328" class="mut" stroke-width="1"/><text x="20" y="331.5" class="mut" text-anchor="end" font-size="9">32</text><line x1="128" y1="42" x2="216" y2="77.8" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="218" y1="77.8" x2="130" y2="113.5" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="128" y1="113.5" x2="216" y2="149.3" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="218" y1="149.3" x2="130" y2="185" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="128" y1="158.2" x2="216" y2="193.9" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="128" y1="185" x2="216" y2="220.8" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="218" y1="193.9" x2="130" y2="229.7" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="128" y1="229.7" x2="216" y2="265.4" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="218" y1="265.4" x2="130" y2="301.2" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><text x="123" y="45.5" text-anchor="end" font-size="9.5">e0.get() → q1</text><text x="223" y="81.3" font-size="9.5">q1 = e1</text><text x="123" y="117" text-anchor="end" font-size="9.5">e1.read() → q2</text><text x="223" y="152.8" font-size="9.5">q2 = 'x'</text><text x="123" y="161.7" text-anchor="end" font-size="9.5">e0.get() → q3</text><text x="123" y="188.5" text-anchor="end" font-size="9.5">drop e1 ×1</text><text x="223" y="197.4" font-size="9.5">q3 = e1</text><text x="123" y="233.2" text-anchor="end" font-size="9.5">e1.read() → q4</text><text x="223" y="268.9" font-size="9.5">q4 = 'x'</text><text x="284" y="40" class="mut" font-size="9.5">e1 on K2</text><text x="284" y="81.3" class="mut" font-size="9.5">sent 1×</text><text x="284" y="197.4" class="mut" font-size="9.5">sent 2×</text><text x="284" y="224.3" class="mut" font-size="9.5">sent 1×</text><text x="174" y="354" class="mut" text-anchor="middle">user1 prints x · user2 prints x</text><text x="364" y="10" class="lbl mut">naive drop</text><text x="468" y="30" class="b" text-anchor="middle">K1: users</text><line x1="468" y1="36" x2="468" y2="338" class="mut" stroke-width="1"/><text x="558" y="30" class="b" text-anchor="middle">K2: shared</text><line x1="558" y1="36" x2="558" y2="338" class="mut" stroke-width="1"/><line x1="362" y1="42" x2="367" y2="42" class="mut" stroke-width="1"/><text x="360" y="45.5" class="mut" text-anchor="end" font-size="9">0</text><line x1="362" y1="77.8" x2="367" y2="77.8" class="mut" stroke-width="1"/><text x="360" y="81.3" class="mut" text-anchor="end" font-size="9">4</text><line x1="362" y1="113.5" x2="367" y2="113.5" class="mut" stroke-width="1"/><text x="360" y="117" class="mut" text-anchor="end" font-size="9">8</text><line x1="362" y1="149.3" x2="367" y2="149.3" class="mut" stroke-width="1"/><text x="360" y="152.8" class="mut" text-anchor="end" font-size="9">12</text><line x1="362" y1="185" x2="367" y2="185" class="mut" stroke-width="1"/><text x="360" y="188.5" class="mut" text-anchor="end" font-size="9">16</text><line x1="362" y1="220.8" x2="367" y2="220.8" class="mut" stroke-width="1"/><text x="360" y="224.3" class="mut" text-anchor="end" font-size="9">20</text><line x1="362" y1="256.5" x2="367" y2="256.5" class="mut" stroke-width="1"/><text x="360" y="260" class="mut" text-anchor="end" font-size="9">24</text><line x1="362" y1="292.3" x2="367" y2="292.3" class="mut" stroke-width="1"/><text x="360" y="295.8" class="mut" text-anchor="end" font-size="9">28</text><line x1="362" y1="328" x2="367" y2="328" class="mut" stroke-width="1"/><text x="360" y="331.5" class="mut" text-anchor="end" font-size="9">32</text><line x1="468" y1="42" x2="556" y2="77.8" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="558" y1="77.8" x2="470" y2="113.5" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="468" y1="113.5" x2="556" y2="149.3" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="558" y1="149.3" x2="470" y2="185" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="468" y1="158.2" x2="556" y2="193.9" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="468" y1="185" x2="556" y2="220.8" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="558" y1="193.9" x2="470" y2="229.7" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="468" y1="229.7" x2="556" y2="265.4" class="acc" stroke-width="1.4" marker-end="url(#ara)"/><line x1="558" y1="265.4" x2="470" y2="301.2" class="acc" stroke-width="1.4" marker-end="url(#ara)"/><text x="463" y="45.5" text-anchor="end" font-size="9.5">e0.get() → q1</text><text x="563" y="81.3" font-size="9.5">q1 = e1</text><text x="463" y="117" text-anchor="end" font-size="9.5">e1.read() → q2</text><text x="563" y="152.8" font-size="9.5">q2 = 'x'</text><text x="463" y="161.7" text-anchor="end" font-size="9.5">e0.get() → q3</text><text x="463" y="188.5" text-anchor="end" font-size="9.5">drop e1 ×1</text><text x="563" y="197.4" font-size="9.5">q3 = e1</text><text x="463" y="233.2" class="acc" text-anchor="end" font-size="9.5">e1.read() → q4</text><text x="563" y="268.9" class="acc" font-size="9.5">q4 = broken -9</text><text x="624" y="40" class="mut" font-size="9.5">e1 on K2</text><text x="624" y="81.3" class="mut" font-size="9.5">sent 1×</text><text x="624" y="197.4" class="mut" font-size="9.5">sent 2×</text><text x="624" y="224.3" class="acc" font-size="9.5">deleted</text><text x="514" y="354" class="acc" text-anchor="middle">user1 prints x · user2 prints ! (its read broke: -9, EBADF)</text></svg>
```

**Figure 19.5.** The race of distributed garbage collection, from two OS-10 runs with latency 4. The column at the right tracks K2's export entry `e1`. Left: drops carry the number of times the reference was received, so the drop at t = 20 takes the count from 2 to 1 and `user2`'s read succeeds. Right: the naive drop deletes the entry at t = 20, and `user2`'s read, sent at t = 21 on a reference it legitimately holds, comes back broken with −9, `EBADF` (red).

The race is not an edge case of one timing. Running the two users with every start time of `user2` from 0 to 40 ticks, the naive protocol breaks `user2` for the seven start times from 9 to 15, every one for which K2's second answer is sent before the drop arrives and received after it was sent. The counted protocol never breaks. A naive exporter that reused positions, as OS-10's naive mode does, would be worse than broken: once K2 had exported another object at position 1, `user2`'s message would reach an object no one gave it. Cap'n Proto's specification states the rule: a position "is only safe to reuse once it has been released by both sides".

Questions need the same care. The answer to a message stays in the answerer's table while the questioner might still pipeline to it, so the questioner says when it is done, in a message OS-10 calls `finish`. In OS-10 objects also die with the process that serves them, so a cycle of references between two servers, which CapTP's collector cannot reclaim, lasts only until one of the servers exits.

> **Exercise.** Can a message be pipelined to an answer after the questioner has sent `finish` for it? Decide by finding what keeps a question alive in OS-10, then describe the race for answers that corresponds to Figure 19.5. The answer has the shape: a message addressed to `answer q` arrives after the answerer deleted `q`; say which rule keeps the deletion from coming first.

## 19.6 Failure: broken promises

Networks partition, that is, split into parts that cannot reach each other, and machines crash, and a kernel at one end of a link cannot tell which happened or which of its messages arrived. Chapter 16 met the same silence for one remote call, and §16.5's maybe, at-least-once and at-most-once calls were three answers to it. E's answer is to make failure a state of the reference. A partition between two vats eventually breaks every reference that crosses between them; messages sent before the break are delivered in order or not at all, and a reference that is broken stays broken, even if the network heals ([Miller, 2006](lab:demo?id=miller06), chapter 17). Cap'n Proto says the same of a lost connection: every question is canceled, every import becomes broken, every export and answer is released ([Cap'n Proto RPC protocol](lab:demo?id=capnprpc)).

OS-10 does exactly that when a link is severed: each kernel marks every import across it broken, breaks every pending question with −32, and releases every export and answer. A process waiting on such a promise wakes with −32. OS-10's `sever` tells both kernels at the tick the link fails. A real kernel learns of a failure later, from a timeout or a closed connection, so every "finished at" in the table below would grow by that timeout. A message sent to a broken promise breaks its own promise at once, without touching the network, and with the same error; Miller calls this *broken promise contagion* and compares it to a NaN that propagates through arithmetic. Here is the walk of §19.2 with the link severed at different times.

| client | link severed at | what the client sees | prints | finished at |
|---|---:|---|---|---:|
| waiting | never | four answers | `d` | 40 |
| waiting | 12 | first lookup answered at 10; the second breaks at 12, and the third lookup and the read break at once by contagion | `!` | 12 |
| pipelined | 3 | all four messages lost in flight; every promise breaks at 3 | `!` | 3 |
| pipelined | 7 | all four messages delivered and answered at 5; the four answers lost in flight; every promise breaks at 7 | `!` | 7 |

> **Try it.** Open [the pipelining race](lab:sketch?id=19-ocap/pipeline&depth=3&sever=12) with the link failing at t = 12. The pipelined client finished at t = 10 and never notices. The waiting client is in its second lookup: at t = 12 its promise breaks, and its last lookup and its read break at once, without a message on the link. Then set `sever` to 3: both clients break, and the pipelined one has lost four messages instead of one.

The last row is the hard one. K2 did all the work, and K1 cannot know it. If `read` had been a withdrawal from a bank account, a client that retried would withdraw twice. Broken promises tell a program that it does not know what happened; they cannot tell it what did. That is why Cap'n Proto and OCapN offer *sturdy references*: tokens that survive a broken connection and that the exporter can look up again on a new one (§19.7). Chapter 20 takes up what it means for a reference to outlive a connection, a process or a machine.

> **Exercise.** In §19.4, make K1 fail at t = 20 with the K1–K3 link slowed to 20, so that the deposit is still in flight when K1 fails. What does Bob print, and why does OS-10 never tell him? (Run it: `handoff({ crash: 20, slow: 20 })` in `lib/os10.js`.) Then propose what K3 should do with a withdrawal for a gift that can no longer arrive, and say what it would need to know.

## 19.7 OS-10 Bazaar

OS-10 is `lib/os10.js`, about 420 lines with comments, and the guest programs of this chapter are in `lib/programs-19.js`. A `Net` is a set of kernels and links with a clock. Its `run` loop alternates two things: run every process that can run until all of them wait, then advance the clock to the next message's arrival and hand that message to its kernel. Each kernel keeps, per link, the four tables of §19.1, and per process a handle table whose entries are objects, imports or promises. Everything a figure in this chapter shows was read from those tables or from the network log.

| scenario | process | prints | finished at | messages | steps | crossings |
|---|---|---|---:|---:|---:|---:|
| walk, waiting, depth 3 | walk | `d` | 40 | 8 | 63 | 10 |
| walk, pipelined, depth 3 | walk | `d` | 10 | 8 | 57 | 7 |
| handoff by proxy | bob | `ABC` | 65 | 14 | 59 | 14 |
| third-party handoff | bob | `ABC` | 35 | 11 | 59 | 14 |
| proxy, K1 fails at 20 | bob | `!!!` | 20 | 5 | 59 | 14 |
| handoff, K1 fails at 20 | bob | `ABC` | 35 | 11 | 59 | 14 |
| race, counted drops | user2 | `x` | 29 | 8 | 16 | 6 |
| race, naive drops | user2 | `!` | 29 | 8 | 16 | 6 |

Each row is one run; the process column says whose output, finishing time, steps and crossings it reports, and the messages leave out `finish` and `drop`. Bob executes the same 59 steps and 14 crossings in all four of his rows: where a reference leads is the kernels' business, and only the time changes with it.

The mechanisms of this chapter have a name in each system. This table collects them, so that the rest of the chapter could use OS-10's:

| mechanism | OS-10 | E's CapTP | Cap'n Proto | OCapN draft |
|---|---|---|---|---|
| the first reference on a connection | bootstrap object, e0 | the `NonceLocator` at position 0 | `Bootstrap` | the bootstrap object at position 0 |
| a message with an answer position | `deliver` | `DeliverOp` | `Call` | `op:deliver` |
| the answer to it | `resolve` | a message to the answer's resolver | `Return`, `Resolve` | `fulfill` or `break` sent to the resolver |
| no longer needed: an export, with its count | `drop` | `GCExportOp` | `Release` | `op:gc-exports` |
| no longer needed: an answer | `finish` | `GCAnswerOp` | `Finish` | `op:gc-answers` |
| third-party handoff | `deposit`, `withdraw` | `provideFor`, `acceptFrom` | `Provide`, `Accept` | `deposit-gift`, `withdraw-gift` |
| a reference that outlives a connection | none | `SturdyRef` | `SturdyRef` | sturdy references |

Cap'n Proto grades its implementations by how much of this they do: object references and pipelining are level 1, persistent capabilities level 2, three-party handoff level 3, and testing whether two references designate the same object level 4. A level-1 implementation hands off by proxy, as in §19.4.

Real systems add more around these tables. In E and Spritely's Goblins, a *turn* is the handling of one message to completion, and Goblins makes each turn a transaction, kept whole or discarded whole if it fails ([Lemmer-Webber, Farmer and Sims, The Heart of Spritely](lab:demo?id=spritely)). Agoric's SwingSet records every message delivered to a vat in a *transcript*, which Chapter 20 uses.

## 19.8 Frontier: capabilities across Wasm components and machines

WebAssembly now has unforgeable references inside one host. The component model's resources are handles that a component can own, and must then drop, or borrow for the length of one call, and pass to another component, and the host keeps them in tables much like a process's handle table (Chapter 3). What is missing is the step this chapter took: carrying such handles between hosts. wRPC, the Bytecode Alliance's RPC protocol for component interfaces, carries every WIT type across a network, and its specification is explicit about resources: they are encoded as opaque byte strings whose meaning is "entirely application specific" ([wRPC specification](lab:demo?id=wrpc)). A resource that crosses the network that way becomes a name again, and its authority goes back to being whatever the receiving application decides.

The design space between the two is open. A component-model CapTP would give each pair of hosts export and import tables of resources, so that a handle keeps its meaning across machines; its promises would be WASI 0.3's futures, extended so that a call can be addressed to a future's eventual resource; and its garbage collection would have to agree with the component model's ownership rules. OCapN, whose pre-standardisation group includes Agoric, the Spritely Institute and Cap'n Proto's authors ([OCapN draft CapTP specification](lab:demo?id=ocapn)), is converging on the network protocol, in a draft its authors expect to change. Two questions remain open in every system: how to collect cycles of references that span machines without global coordination, and how to tell a program, after a partition, which of its messages took effect.

## 19.9 Toward a reusable API

```js
new Net({ handoff, gc, record, names })            // lib/os10.js: kernels, links with latency, a clock and a log
net.kernel(name) → Kernel; net.link(a, b, latency) // a kernel; an authenticated, in-order link between two
net.run(); net.sever(a, b, t)                      // run until nothing is left to do; fail a link at time t
net.log, net.stats(), net.tables()                 // every message; counts by kind; every kernel's tables
kernel.spawn(name, bytes, { handles, at })         // a process on the teaching machine, with initial handles
kernel.bootstrap(peer) → reference                 // import position 0 on the link to `peer`
cap.send, cap.wait, cap.make, cap.publish, cap.recv, cap.reply, cap.drop   // the guest's system calls (§19.2)
walk({ depth, pipelined }), handoff({ handoff, slow, crash }), race({ gc, second }), order()   // the scenarios
```

The reusable part is in the kernel: `deliver` routes a message, `encode` and `decode` turn a reference into a descriptor for one link and back, and `receive` handles the six kinds of message.

## Key points

- A remote reference is a handle whose kernel object is an entry in an import table, standing for the same position in another kernel's export table for the same link.
- Positions mean something only on one link, and a kernel only dereferences positions it allocated, so a remote reference cannot be forged or used on another link.
- An eventual send returns a promise at once; a promise for a remote answer is a question at the sender and an answer at the receiver, at a position the sender chose.
- Promise pipelining sends a message to a promise so that it waits where the answer will be decided: a chain of $n + 1$ dependent calls costs one round trip instead of $n + 1$, and exactly as many messages.
- A third-party handoff gives the receiver its own entry in the exporter's table, so its calls take one hop instead of two and keep working after the gifter fails.
- Distributed garbage collection must count how many times a reference was sent and received; a drop without counts can delete an entry that a reference still in flight needs.
- A failed link breaks every reference and every pending promise that crosses it, and messages sent to a broken promise break too; a broken promise does not say which messages took effect.

## Further reading

- [Miller, Robust Composition, 2006](lab:demo?id=miller06): chapters 16 and 17 are the clearest account of promises, pipelining, broken promise contagion and partition.
- [E's CapTP documentation](lab:demo?id=captp): the four tables, the operations and distributed acyclic garbage collection, in a few short pages.
- [OCapN draft CapTP specification](lab:demo?id=ocapn): today's version of the protocol, with third-party handoffs specified message by message.
- [Cap'n Proto RPC protocol](lab:demo?id=capnprpc): the comments in `rpc.capnp` explain the four tables, embargoes and the levels of the protocol better than any paper.
- [Lemmer-Webber, Farmer and Sims, The Heart of Spritely](lab:demo?id=spritely): vats, transactional turns and promise pipelining in Goblins, with the car-factory example.
- [Agoric SwingSet documentation](lab:demo?id=swingset): a kernel that keeps capability lists for JavaScript vats; the closest production system to OS-10's structure.
- [Mullender et al., 1990](lab:demo?id=amoeba90): Amoeba's sparse capabilities, the other way to send authority over a network.
