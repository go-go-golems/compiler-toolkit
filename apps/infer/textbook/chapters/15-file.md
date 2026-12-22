# The engine file and the runtime

It takes about {{n(file.build.tune / 1000, 0)}} seconds to build the engine of Chapter 11, and almost all of that time the tuner is measuring. A program that has to answer requests cannot do this whenever it starts. It should not even contain the compiler. In Chapter 2 we solved this with an engine file. But since the kernels are generated, our engines have existed only inside the program that built them.

This chapter writes them into a file again: kernels, weights and the plan, with everything that a request needs and nothing else. On the other side stands a small program, the runtime. Three questions lead through the chapter. What is in the file, and how do the numbers get to their places? Who may use an engine at the same time? And what can go wrong with a file that is older than the program that reads it, or damaged, or hostile?

<!-- fig:15-file/map -->
```svg
<svg viewBox="0 0 680 264" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="14" y="18" class="lbl mut">build phase: once, for one network and one device</text><text x="14" y="56" class="b">pictures.onnx</text><line x1="94" y1="52" x2="109" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="112" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="160" y="50" class="b" text-anchor="middle">read ONNX</text><text x="160" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 2</text><rect x="226" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="274" y="50" class="b" text-anchor="middle">IR</text><text x="274" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 3</text><line x1="208" y1="52" x2="223" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="340" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="388" y="50" class="b" text-anchor="middle">rewrite</text><text x="388" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 4</text><line x1="322" y1="52" x2="337" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="454" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="502" y="50" class="b" text-anchor="middle">fewer bits</text><text x="502" y="65" class="mut" text-anchor="middle" font-size="10">Chapters 12, 13</text><line x1="436" y1="52" x2="451" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="568" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="616" y="50" class="b" text-anchor="middle">fuse</text><text x="616" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 7</text><line x1="550" y1="52" x2="565" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="226" y="84" width="438" height="28" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="445" y="102" text-anchor="middle" font-size="10.5">checked after every step: verifier, interpreter, random networks (Chapter 3)</text><line x1="274" y1="72" x2="274" y2="84" class="mut dash" stroke-width="1"/><line x1="388" y1="72" x2="388" y2="84" class="mut dash" stroke-width="1"/><line x1="502" y1="72" x2="502" y2="84" class="mut dash" stroke-width="1"/><line x1="616" y1="72" x2="616" y2="84" class="mut dash" stroke-width="1"/><path d="M664,52 H672 V122 H171 V126" class="ink" stroke-width="1" fill="none"/><line x1="171" y1="122" x2="171" y2="135" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="112" y="138" width="118" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="171" y="156" class="b" text-anchor="middle">choose kernels</text><text x="171" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 10, 11</text><rect x="254" y="138" width="118" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="313" y="156" class="b" text-anchor="middle">generate code</text><text x="313" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 6, 8, 9</text><line x1="230" y1="158" x2="251" y2="158" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="396" y="138" width="118" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="455" y="156" class="b" text-anchor="middle">execution plan</text><text x="455" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 2, 14</text><line x1="372" y1="158" x2="393" y2="158" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="538" y="138" width="118" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="538" y="138" width="118" height="40" fill="none" class="acc" stroke-width="2"/><text x="597" y="156" class="b acc" text-anchor="middle">write the file</text><text x="597" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 2, 15</text><line x1="514" y1="158" x2="535" y2="158" class="ink" stroke-width="1" marker-end="url(#ar)"/><path d="M597,178 V192 H345 V194" class="acc" stroke-width="1.4" fill="none"/><line x1="345" y1="192" x2="345" y2="211" class="acc" stroke-width="1.4" marker-end="url(#ara)"/><text x="357" y="207" class="acc b">pictures.engine</text><line x1="14" y1="198" x2="330" y2="198" class="mut dash" stroke-width="1"/><line x1="462" y1="198" x2="666" y2="198" class="mut dash" stroke-width="1"/><text x="14" y="232" class="lbl mut">run phase: for every request</text><rect x="254" y="214" width="182" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="254" y="214" width="182" height="40" fill="none" class="acc" stroke-width="2"/><text x="345" y="232" class="b acc" text-anchor="middle">runtime</text><text x="345" y="247" class="mut" text-anchor="middle" font-size="10">Chapters 2, 15, 16</text><line x1="176" y1="246" x2="250" y2="246" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="170" y="250" text-anchor="end">x [1, 32, 32, 1]</text><line x1="436" y1="234" x2="506" y2="234" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="514" y="238">y [1, 10]</text></svg>
```

**Figure 15.0.** The map. The two ends of the red arrow are the subject of this chapter.

## 15.1 What has to be in it?

After Chapter 14 an engine is a list of kernels, a list of calls, and an address for every block. That already looks like a file. The kernels are WebAssembly, which is bytes anyway. The calls are short lists of numbers. What is missing is a description for whoever loads it: how large the memory has to be, where the input goes, where the output will be.

All of that is in the header, as JSON. Here is a part of it:

```text
{ "needs": ["simd"],
  "input":  { "shape": [1,32,32,1], "at": "a0", "numbers": 1024 },
  "output": { "shape": [1,10], "at": "a0", "numbers": 10 },
  "weights": 106624, "arena": 180224,
  "kernels": [[0,181], [192,2129], [2368,1519], …],
  "calls": [[0, "a0", "a0", "w0", "w64"],
            [1, "a147456", "a0", "w192", "w128"], …] }
```

A call begins with the number of a kernel. Then come its arguments, and these are addresses. `w64` is byte 64 of the weights, and `a147456` byte 147,456 of the arena. Where weights and arena begin is not known when the file is written, so an address can only say how far it is from there.

The first call is the preparation of the picture. It reads `a0` and writes `a0`: it works in place, as Chapter 14 allowed. And both the input and the output are at `a0`. When the output is written, nobody needs the input any more.

The 27 calls of the engine need only 19 different pieces of WebAssembly. Convolutions 2 and 3, for example, have the same shapes, so the first four parts of their recipes are the same code with other addresses. In the file there are {{file.size.count}} pieces, together {{n(file.size.kernels, 0)}} bytes. The other 8 prepare the weights, and we come to them in a moment.

When the file is loaded, both parts of an address are put together. This small function does it, and it also refuses an address that lies outside:

<!-- code:lib/runtime.js#place -->
```js
// 'w128' is byte 128 of the weights, 'a4096' byte 4,096 of the arena
function place(p, { weights, head }, arena) {
  const n = Number(p.slice(1)), inWeights = p[0] === 'w';
  const end = inWeights ? head.weights
    : Math.max(head.arena, head.prepare.arena);
  if (!(n >= 0 && n < end)) refuse(`address ${p} is outside`);
  return (inWeights ? weights : arena) + n;
}
```

<!-- fig:15-file/strip -->
```svg
<svg viewBox="0 0 690 204" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="24" y="18" class="b">pictures.engine, 55,936 bytes</text><rect x="24" y="28" width="24.1" height="34" class="f-acc"/><rect x="48.1" y="28" width="192" height="34" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="144.1" y="49" class="b" text-anchor="middle">kernels</text><text x="144.1" y="76" class="mut" text-anchor="middle" font-size="10.5">27, 16 KB of WebAssembly</text><rect x="240.2" y="28" width="423.8" height="34" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="452.1" y="49" class="b" text-anchor="middle">original weights</text><text x="452.1" y="76" class="mut" text-anchor="middle" font-size="10.5">36 KB</text><text x="24" y="76" class="acc" font-size="10.5">header</text><text x="94" y="134" class="b">memory after loading, with two contexts</text><rect x="24" y="146" width="146.1" height="34" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="97.1" y="167" class="b" text-anchor="middle">prepared weights</text><text x="97.1" y="196" class="mut" text-anchor="middle" font-size="10.5">104 KB, once</text><rect x="170.1" y="146" width="246.9" height="34" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="293.6" y="167" class="b" text-anchor="middle">arena of context 1</text><text x="293.6" y="196" class="mut" text-anchor="middle" font-size="10.5">176 KB</text><rect x="417.1" y="146" width="246.9" height="34" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="540.5" y="167" class="b" text-anchor="middle">arena of context 2</text><text x="540.5" y="196" class="mut" text-anchor="middle" font-size="10.5">176 KB</text><path d="M280.15560640732264,66 C280.15560640732264,110 84,86 84,142" class="acc" stroke-width="1.4" fill="none"/><line x1="84.2" y1="134" x2="84" y2="144" class="acc" stroke-width="1.4" marker-end="url(#ara)"/><text x="292.2" y="104" class="acc">12 calls prepare them, once</text></svg>
```

**Figure 15.1.** Above, the file, to scale. Below, the memory after loading, on another scale. The weights in the file are the original ones, and those in memory are what the kernels want.

> **Try it.** [This map](lab:sketch?id=15-file/inside) shows every 64 bytes of the file as a square. Point at one to see what it is for.

## 15.2 Weights that are prepared later

The kernels do not use the weights as they come from the network. Winograd's method wants its filters transformed, and a filter of 3 × 3 becomes one of 6 × 6. That is four times as many numbers. If the file holds the prepared weights, it has {{n(file.size.prepared, 0)}} bytes, more than twice as many as `pictures.onnx`.

But the prepared weights contain nothing new. They are computed from the original ones, by formulas that can be written in index notation, like everything else in this book. w are the original weights, and the names on the left are those in the recipes of Chapters 8 and 9:

```text
wt[i,j,c,d]   = w[d,c,i,j]                      channels last
packed[t,k,j] = w[k,16*t+j]                     tiles of 16 columns
g[r,d,c,j]    = sum(i) G[r,i] * w[d,c,i,j]      Winograd's method,
gw[r,s,d,c]   = sum(j) G[s,j] * g[r,d,c,j]        in two steps
```

So they can become kernels too. The file then holds the original weights, {{n(file.size.weights, 0)}} bytes, and {{file.size.prepareCalls}} more calls. The runtime executes these once, when it loads the file. Now the file has {{n(file.size.file, 0)}} bytes.

The original weights are needed only for this short moment. So the runtime puts them into free memory that a request will use later as its arena, lets the kernels work, and forgets them.

> **Exercise.** Which of the three preparations makes the weights larger, and by how much? You should find one that always does, one that never does, and one that sometimes does. *Why?* Winograd's method makes 36 numbers of 9. Another order of the channels changes nothing. Tiles of 16 columns make a matrix larger only if its number of columns is no multiple of 16. The last matrix of our network has 10 columns, so its tiles have 6 columns of zeros.

## 15.3 The runtime

Loading is a short series of steps, and each can fail:

<!-- code:lib/runtime.js#open -->
```js
// from the bytes of a file to an engine: check it, compile its
// kernels, put its weights into memory and let them be prepared
function open(file, { memory, at = 64, weights = null,
  ...how } = {}) {
  const head = header(file, how);
  checkDevice(head.needs);
  const part = ([from, n]) => {
    if (head.start + from + n > file.length) refuse('the file is cut off');
    return file.subarray(head.start + from, head.start + from + n);
  };
  const modules = head.kernels.map((k) =>
    new WebAssembly.Module(part(k)));
  memory ??= new WebAssembly.Memory({ initial: 1, maximum: 65536 });
  const engine = { head, memory, modules, weights: at,
    kernels: instantiate(modules, memory),
    next: at + up(head.weights) };       // where free memory begins
  prepare(engine, weights ?? part);
  return engine;
}
const instantiate = (modules, memory) => modules.map((m) =>
  new WebAssembly.Instance(m, { env: { memory } }).exports.kernel);
function reserve(memory, end) {
  const more = Math.ceil(end / 65536) - memory.buffer.byteLength / 65536;
  if (more > 0) memory.grow(more);
}
```

`header` and `checkDevice` come first and decide whether this file is for us at all (§15.7). Then the browser, or Node, translates every kernel from WebAssembly to the machine code of the processor. An instance of a kernel is that code, tied to a memory. At last, the weights are put in place.

What happened to all the rest? Nothing of the compiler is needed. The runtime does not know what a convolution is, or a schedule, or a tactic. It has {{n(file.code.runtime / 1024, 0)}} KB of JavaScript, and the compiler, with the toolkit it is built on, about {{n(file.code.compiler / 1024, 0)}} KB.

| | time |
|---|---:|
| build: read and rewrite the network | {{ms(file.build["read and rewrite"], 0)}} |
| build: tune | {{n(file.build.tune / 1000, 0)}} s |
| build: everything else | {{ms(file.build.fuse + file.build.choose + file.build.calls + file.build.plan + file.build.write, 0)}} |
| load the file in a fresh process | {{ms(file.load.open, 0)}} |
| first request | {{ms(file.load.first, 1)}} |
| later requests | {{us(progress.rows[7].us, 0)}} |

The first request takes much longer than the later ones. §1.3 has shown the same for a framework. The runtime's own JavaScript runs for the first time, and nothing is in the caches. If the first client should not have to wait for it, a program can send a request of its own right after loading.

Preparing the weights while loading costs almost nothing. With prepared weights in the file, loading takes {{ms(file.loadPrepared.open, 0)}} as well.

## 15.4 New weights for an old engine

Networks are trained again. There are new pictures, somebody corrects wrong labels, and a week later there is a new `pictures.onnx` with the same operations and other numbers in it. Do we have to tune for {{n(file.build.tune / 1000, 0)}} seconds again?

The times of our kernels do not depend on the values of the weights. So all choices stay right, and only the weights have to be exchanged. This is called a **refit**. And since the runtime prepares weights itself, there is almost nothing to do. The same function that loads the weights is called with others:

<!-- code:lib/runtime.js#prepare -->
```js
// original weights go into free memory for a moment, and the kernels
// write the prepared ones to the place where they stay
function prepare(engine, source) {
  const { head, memory, next } = engine;
  reserve(memory, next + head.prepare.arena);
  for (const [from, n, to, name] of head.load) {
    const data = source([from, n], name);
    if (data?.length !== n) refuse(`no weights for ${name}`);
    new Uint8Array(memory.buffer).set(data, place(to, engine, next));
  }
  for (const call of bind(head.prepare.calls, engine, next)) call();
}
```

One thing has to be considered. The weights in the engine file are not those of the ONNX file. The rules of Chapter 4 have moved the normalization into the filters and have multiplied constants. So the new file must go through the first part of the compiler, reading and rewriting. Tuning and code generation are left out.

<!-- code:lib/file.js#weightsOf -->
```js
// the weights of another file of the same network, under the names that
// the engine file has for them: read, rewritten, but not compiled
function weightsOf(onnx, rewritten) {
  const data = new Map(rewritten(onnx).values()
    .filter((v) => v.is('weight')).map((v) => [v.ref, v.value.data]));
  return (_, name) => { const a = data.get(name);
    return a && new Uint8Array(a.buffer, a.byteOffset, a.byteLength); };
}
```

I trained the picture network again, from other random numbers. The refit took {{ms(file.refit.ms, 0)}}. After it the engine gave the scores of the new network, which differ from the old ones by up to 18.6. It got {{file.refit.right}} pictures right. That this is the same number as before is chance: 8 of the answers are others.

> **Careful.** A refit is only right if the structure is still the same. Suppose that a compiler removes multiplications by 1, and that the new training sets a factor to exactly 1. Then the rewritten network has one operation less, and the names no longer fit. Here the runtime notices, because a weight is missing. A compiler that uses the values of weights more cleverly, for instance by leaving out filters that are all zero, must say so in the file, or give it up for engines that are to be refitted.

While weights are exchanged, no request may run. A request in the middle would see half of the old network and half of the new. TensorRT warns of the same thing ([NVIDIA](lab:demo?id=trtrefit)).

If the weights can be given later anyway, they need not be in the file at all. `minirt build --strip` leaves them out, and {{n(file.size.stripped, 0)}} bytes remain. That is useful if a program already carries the network in another form, or if it brings several engines for different machines. All of them can take their weights from the same file.

## 15.5 One engine, several contexts

A server has more than one client. Suppose that two requests come at the same time. Could two threads use the same engine?

Not as it is. Both would write their pictures to the same arena:

> **Try it.** [Here](lab:sketch?id=15-file/contexts&arenas=one%20for%20both) two requests share one arena, and their calls alternate. Nothing fails, and both answers are nonsense. Then give each of them its own.

One could load the file twice. But the weights are only read, and there is no reason to have two copies of something that never changes. For large networks this matters: weights can take many gigabytes. So we divide what belongs to an engine into two parts. The engine holds what is the same for all requests: kernels, weights, the list of calls. What a single request needs for itself is called a **context**. In our case it is the arena, and nothing else.

<!-- fig:15-file/share -->
```svg
<svg viewBox="0 0 680 222" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<rect x="230" y="14" width="220" height="98" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="340" y="34" class="b" text-anchor="middle">engine</text><text x="340" y="54" text-anchor="middle">compiled kernels</text><text x="340" y="72" text-anchor="middle">prepared weights</text><text x="340" y="90" text-anchor="middle">list of calls</text><text x="340" y="106" class="acc" text-anchor="middle" font-size="10.5">only read after loading</text><rect x="60" y="152" width="180" height="62" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="150" y="172" class="b" text-anchor="middle">context 1</text><text x="150" y="190" text-anchor="middle">an arena of its own</text><text x="150" y="207" class="mut" text-anchor="middle" font-size="10.5">one request at a time</text><line x1="150" y1="150" x2="262" y2="116" class="ink" stroke-width="1" marker-end="url(#ar)"/><line x1="14" y1="184" x2="57" y2="184" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="14" y="176" class="mut" font-size="10.5">request</text><rect x="440" y="152" width="180" height="62" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="530" y="172" class="b" text-anchor="middle">context 2</text><text x="530" y="190" text-anchor="middle">an arena of its own</text><text x="530" y="207" class="mut" text-anchor="middle" font-size="10.5">one request at a time</text><line x1="530" y1="150" x2="418" y2="116" class="ink" stroke-width="1" marker-end="url(#ar)"/><line x1="666" y1="184" x2="623" y2="184" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="666" y="176" class="mut" text-anchor="end" font-size="10.5">request</text></svg>
```

**Figure 15.2.** One engine and two contexts. After loading, nobody writes to the engine.

<!-- code:lib/runtime.js#context -->
```js
// what one request at a time needs for itself: an arena, and the calls
// with its addresses. All contexts of an engine share the weights
function context(engine) {
  const { head, memory } = engine, arena = engine.next;
  engine.next += up(head.arena);
  reserve(memory, engine.next);
  const calls = bind(head.calls, engine, arena);
  const view = ({ at, numbers }) => new Float32Array(memory.buffer,
    place(at, engine, arena), numbers);
  return { arena, calls,
    run(x) {
      view(head.input).set(x);
      for (const call of calls) call();
      return view(head.output).slice();
    } };
}
```

A context costs {{kb(file.size.arena)}} and a fraction of a millisecond. A program makes as many as it wants to answer requests at the same time, and uses each for one request after the other.

> **Careful.** `reserve` makes the memory larger if there is no room for another arena. Then every `Float32Array` that was made before is suddenly empty, because the memory lies somewhere else now. A runtime that keeps its view of the input works until somebody makes a second context. Then the first one fails with an error about a *detached ArrayBuffer*. So `run` makes the view anew for every request.

Where should the memory come from? A program may have a memory of its own, with pictures in it, and may want the engine to live there. So `open` takes a memory and a position from the caller, if it is given any, and says how much it needs. TensorRT does the same for the arena, which a client can provide itself ([NVIDIA](lab:demo?id=trthow)).

## 15.6 Two threads

In JavaScript, a second thread is a *worker*, a separate program that receives messages. Normally nothing is shared between workers. A special kind of memory, `SharedArrayBuffer`, can be seen by several. A kernel has to be told that its memory is of this kind. That is a single bit in its WebAssembly.

The main thread loads the engine into shared memory. Every worker receives the compiled kernels, the same memory and the position of an arena of its own. Then each of them answers requests as fast as it can:

| | requests per second | memory for weights |
|---|---:|---:|
| one context | {{n(file.rate.one.perSecond, 0)}} | {{kb(file.size.preparedWeights)}} |
| two contexts of one engine | {{n(file.rate.two.perSecond, 0)}} | {{kb(file.size.preparedWeights)}} |
| two engines | {{n(file.rate.engines.perSecond, 0)}} | {{kb(2 * file.size.preparedWeights)}} |

Two threads on two cores answer almost twice as many requests. (One context should manage about {{n(1e6 / progress.rows[7].us, 0)}}, if every request took the best time. These rates were measured over a whole second, with every disturbance of the machine in them.) A single request does not become faster by this. Whether the weights are shared makes no difference for the speed here, since both copies fit into the caches.

The rule for users is simple: one context for each thread, and never two threads in one context. TensorRT has the same rule, and it says that breaking it has undefined results ([NVIDIA](lab:demo?id=trthow)).

> **Exercise.** A third thread could be added, on the same two cores. What would happen to the number of requests per second, and what to the time of a single request? You should find that one of them stays and the other grows by half. *Why?* The kernels use the cores fully, so the number per second stays about the same. Three requests now share two cores, and each takes about half as long again.

## 15.7 Will it still run next year?

A file lives longer than the program that wrote it. A year later the runtime may be newer, or the machine another one. Whether an engine file still works under changed circumstances is called its **compatibility**. Nobody can guarantee everything. But the runtime can always find out where it stands, and say so *before* the first request.

| what is different | what the runtime does | where it is written |
|---|---|---|
| not an engine file at all | refuses | the first 8 bytes |
| a newer version of the format | refuses | a number after them |
| an older version of the format | reads it | the same number |
| a field that it does not know | ignores it | header |
| the machine lacks an instruction | refuses | `needs` in the header |
| another machine with the same instructions | runs it; other kernels might be faster | – |

<!-- code:lib/runtime.js#device -->
```js
// features that kernels may use, each with the smallest module that
// needs it. An engine for a machine without them is refused at once
const PROBES = {
  simd: [0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 3, 2, 1, 0,
    10, 9, 1, 7, 0, 65, 0, 253, 15, 26, 11],
};
function checkDevice(needs) {
  for (const name of needs) {
    if (!PROBES[name]) refuse(`needs ${name}, which is unknown here`);
    if (!WebAssembly.validate(Uint8Array.from(PROBES[name])))
      refuse(`needs ${name}, which this machine does not have`);
  }
}
```

A feature is tested with a tiny module that uses it. If the browser accepts the module, it accepts the kernels too. A name that the runtime has never heard of is a reason to refuse. The file says that it *needs* something, and only the writer of the file knows what.

The fourth and the last row are worth a second look. A field that may be ignored must be one that changes nothing about the answers. If a future compiler writes a file that would be misunderstood without the new field, it must raise the version instead. And on another machine the engine gives the right answers, but it was tuned for the old one. If that machine will stay, one should build again.

TensorRT is stricter by default: an engine runs only with the version of TensorRT and on the model of GPU for which it was built. Both rules can be relaxed when it is built, and the engine may then be a little slower ([NVIDIA](lab:demo?id=trtcompat)).

## 15.8 Damaged, or hostile

A file can be damaged: a disk fails, a transfer breaks off. How bad is one wrong bit? I changed a random bit of `pictures.engine` two thousand times, and switched off the check that comes in a moment:

<!-- fig:15-file/damage -->
```svg
<svg viewBox="0 0 680 145" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="190" y="24" text-anchor="end">refused while loading</text><rect x="200" y="10" width="94.6" height="19" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="302.6" y="24" class="mut">473 of 2,000</text><text x="190" y="51" text-anchor="end">stopped during a request</text><rect x="200" y="37" width="4" height="19" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="212" y="51" class="mut">20 of 2,000</text><text x="190" y="78" text-anchor="end">no difference at all</text><rect x="200" y="64" width="24.8" height="19" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="232.8" y="78" class="mut">124 of 2,000</text><text x="190" y="105" text-anchor="end">the scores are a little off</text><rect x="200" y="91" width="252.6" height="19" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="460.6" y="105" class="mut">1,263 of 2,000</text><text x="190" y="132" class="b acc" text-anchor="end">wrong answers</text><rect x="200" y="118" width="24" height="19" class="f-acc"/><text x="232" y="132" class="mut">120 of 2,000</text></svg>
```

**Figure 15.3.** What one wrong bit does if nobody looks for it.

The majority of the damaged files load and work, and give slightly different scores. In {{n(file.damage.wrong, 0)}} cases a picture is read wrongly, and nothing says so. That is the worst that can happen: an engine that fails is noticed.

The remedy is old and simple. The writer computes a number from all bytes, a **checksum**, and stores it. The reader computes it again and compares.

<!-- code:lib/runtime.js#checksum -->
```js
// CRC-32 over everything after the first 20 bytes
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
  return n;
});
function checksum(file) {
  let c = 0xffffffff;
  for (let i = HEAD; i < file.length; i++)
    c = (c >>> 8) ^ TABLE[(c ^ file[i]) & 255];
  return ~c >>> 0;
}
```

This one, CRC-32, notices every change of a single bit, and all two thousand were caught. It takes a fraction of a millisecond.

> **Try it.** [Change one bit](lab:sketch?id=15-file/damage&byte=28003&bit=6) of the file and look at the answers. Bits 5 and 6 of every fourth byte belong to the exponent of a weight. Then switch the checksum on.

A checksum protects against accidents. It does not protect against people. Whoever changes a file on purpose computes a new checksum too. So a different question has to be asked: what could an engine file do to us if somebody wanted it to do harm?

An engine file looks like data, and it is a program. Its kernels are executed. In our case they are WebAssembly, and that was built for code from strangers. A kernel can reach the memory that it was given and nothing else: no files, no network, no other part of the program ([its security model](lab:demo?id=wasmsecurity)). It can still do two things. It can run forever. And it can write anywhere in *this* memory, into the weights and into the arenas of other contexts. If a file comes from an unknown source, it should get a memory of its own, in a worker that can be stopped.

The kernels of TensorRT are machine code, and nothing holds them back. NVIDIA says it plainly: loading an engine from an untrusted source is the same as running a stranger's program ([NVIDIA](lab:demo?id=trtsecurity)). The line at which data from others becomes something that we act on is called a **trust boundary**. For an engine file it lies at `open`. Behind it, no check can help. A signature can: it tells who wrote the file, and whether anybody has changed it since.

> **Exercise.** `place` in §15.1 refuses addresses outside of weights and arena. Does this protect the arena of context 2 against a kernel that context 1 calls? You should find that it does not. *Why?* It checks where a kernel begins to read or write, and not how far it goes.

## 15.9 When a request fails

Even a good file can fail during a request. A kernel that reaches outside of the memory stops with an error, and the calls after it are not made. What is left behind? The arena is full of half-finished work, and that does no harm, because the next request writes everything again. The weights were not touched. So the same context can be used again. If a network has persistent memory (§14.9), this is not true, and the context must be thrown away.

On a GPU there is one more difficulty. The processor only sends orders, and they are carried out later (§5.7). If a kernel fails, the program that sent it is already somewhere else, perhaps in the middle of another request. The error is reported at the next opportunity, for instance when somebody waits for a result. NVIDIA warns that such an error can show up in another context than the one that caused it, and that some of them only go away when the process is started again ([NVIDIA](lab:demo?id=trthow)).

### Where the compiler stands

```text
$ minirt build pictures.onnx -o pictures.engine
$ minirt time pictures.onnx --chapter 15
{{stand(15)}}
```

## 15.10 Toward a reusable API

```js
// lib/compile.js: all chapters so far
compile(onnx, { strip })        // → the bytes of an engine file
// lib/file.js
write(program, plan, { strip, prepared })
weightsOf(onnx, rewritten)      // → weights for prepare()
// lib/runtime.js: no other file is needed
open(bytes, { memory, at, weights })   // → engine, or EngineError
context(engine)                 // → { run(input) }
prepare(engine, weights)        // new weights for an engine
```

With two contexts, two requests can run at once. But what if there are twenty, and only two cores? The next chapter is about that, and about a device that can work on many things at the same time.

## Key points

- An engine file holds kernels, weights and a list of calls whose addresses count from the start of the weights or of the arena.
- Prepared weights can be computed when the file is loaded. The file then stays small, and new weights can be put in without building again.
- What is only read belongs to the engine, and is shared. What a request writes belongs to a context. Each thread needs one of its own.
- A runtime should say what does not fit before the first request: a newer format, a missing instruction, a damaged file.
- One wrong bit usually changes the scores without any error. A checksum finds it.
- An engine file is a program. A checksum does not protect against whoever wrote it.

## Further reading

- [How TensorRT Works](lab:demo?id=trthow) lists which objects may be shared between threads and which must not.
- [Engine Compatibility](lab:demo?id=trtcompat) shows what it takes to keep files alive across versions and machines.
- [Refitting an Engine](lab:demo?id=trtrefit) describes new weights for old engines, and engines without weights.
- [Security Considerations](lab:demo?id=trtsecurity) collects NVIDIA's advice on engine files from others.
- [WebAssembly: Security](lab:demo?id=wasmsecurity) says what a module can and cannot reach, and which mistakes remain possible.
