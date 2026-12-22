# Batching, captured graphs and streams

So far there was one client. It sent a request, waited for the answer, and then sent the next. The engine was measured under conditions that no server ever sees. In reality requests come when they want, sometimes three at once and then none for a while, and the time until an answer consists largely of waiting.

There are two kinds of waiting, and this chapter is about both. In the first half, requests wait for each other, and the remedy is to answer many of them together. This helps most if every batch has a fixed cost, however many requests it holds. In the second half we ask where this cost comes from. A fast device waits for its host. There the remedy is to give orders early and few at a time, and to let independent work overlap. The kernels do not change at all in this chapter, and still a machine will answer many times as many requests as before.

<!-- fig:16-streams/map -->
```svg
<svg viewBox="0 0 680 338" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="14" y="18" class="lbl mut">build phase: once, for one network and one device</text><text x="14" y="56" class="b">pictures.onnx</text><line x1="94" y1="52" x2="109" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="112" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="160" y="50" class="b" text-anchor="middle">read ONNX</text><text x="160" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 2</text><rect x="226" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="274" y="50" class="b" text-anchor="middle">IR</text><text x="274" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 3</text><line x1="208" y1="52" x2="223" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="340" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="388" y="50" class="b" text-anchor="middle">rewrite</text><text x="388" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 4</text><line x1="322" y1="52" x2="337" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="454" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="502" y="50" class="b" text-anchor="middle">fewer bits</text><text x="502" y="65" class="mut" text-anchor="middle" font-size="10">Chapters 12, 13</text><line x1="436" y1="52" x2="451" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="568" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="616" y="50" class="b" text-anchor="middle">fuse</text><text x="616" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 7</text><line x1="550" y1="52" x2="565" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="226" y="84" width="438" height="28" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="445" y="102" text-anchor="middle" font-size="10.5">checked after every step: verifier, interpreter, random networks (Chapter 3)</text><line x1="274" y1="72" x2="274" y2="84" class="mut dash" stroke-width="1"/><line x1="388" y1="72" x2="388" y2="84" class="mut dash" stroke-width="1"/><line x1="502" y1="72" x2="502" y2="84" class="mut dash" stroke-width="1"/><line x1="616" y1="72" x2="616" y2="84" class="mut dash" stroke-width="1"/><path d="M664,52 H672 V122 H171 V126" class="ink" stroke-width="1" fill="none"/><line x1="171" y1="122" x2="171" y2="135" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="112" y="138" width="118" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="171" y="156" class="b" text-anchor="middle">choose kernels</text><text x="171" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 10, 11</text><rect x="254" y="138" width="118" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="313" y="156" class="b" text-anchor="middle">generate code</text><text x="313" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 6, 8, 9</text><line x1="230" y1="158" x2="251" y2="158" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="396" y="138" width="118" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="455" y="156" class="b" text-anchor="middle">execution plan</text><text x="455" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 2, 14</text><line x1="372" y1="158" x2="393" y2="158" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="538" y="138" width="118" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="597" y="156" class="b" text-anchor="middle">write the file</text><text x="597" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 2, 15</text><line x1="514" y1="158" x2="535" y2="158" class="ink" stroke-width="1" marker-end="url(#ar)"/><path d="M597,178 V192 H345 V194" class="acc" stroke-width="1.4" fill="none"/><line x1="345" y1="192" x2="345" y2="211" class="acc" stroke-width="1.4" marker-end="url(#ara)"/><text x="357" y="207" class="acc b">pictures.engine</text><line x1="14" y1="198" x2="330" y2="198" class="mut dash" stroke-width="1"/><line x1="462" y1="198" x2="666" y2="198" class="mut dash" stroke-width="1"/><text x="14" y="218" class="lbl mut">run phase: for every request</text><rect x="110" y="232" width="112" height="40" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="110" y="232" width="112" height="40" fill="none" class="acc" stroke-width="2"/><text x="166" y="250" class="b acc" text-anchor="middle">queue, batches</text><text x="166" y="265" class="mut" text-anchor="middle" font-size="10">Chapter 16</text><line x1="82" y1="252" x2="107" y2="252" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="14" y="249" class="b">clients</text><text x="14" y="263" class="mut" font-size="10">[1, 32, 32, 1]</text><line x1="222" y1="252" x2="251" y2="252" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="254" y="232" width="182" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="254" y="232" width="182" height="40" fill="none" class="acc" stroke-width="2"/><text x="345" y="250" class="b acc" text-anchor="middle">runtime</text><text x="345" y="265" class="mut" text-anchor="middle" font-size="10">Chapters 2, 15, 16, 17</text><rect x="254" y="288" width="182" height="39" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="345" y="305.5" class="b" text-anchor="middle">contexts with an arena</text><text x="345" y="320.5" class="mut" text-anchor="middle" font-size="10">Chapters 14, 15</text><line x1="345" y1="272" x2="345" y2="288" class="ink" stroke-width="1"/><line x1="436" y1="252" x2="506" y2="252" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="514" y="256">y [1, 10]</text></svg>
```

**Figure 16.0.** The map. From now on the lower half shows a server. This chapter adds the queue and changes the runtime.

## 16.1 Requests that come when they want

Let the engine of Chapter 11 answer one request after the other, and let each take {{us(serve.service, 0)}}. In one second it can answer about {{n(1e6 / serve.service, 0)}}. What happens if half as many come?

If they came evenly, none would ever wait. But each client decides for itself, and does not know the others. So we model them as independent. The time from one request to the next is random, and its average is fixed:

<!-- code:lib/serve.js#arrivals -->
```js
// n requests with `rate` per second on average, each at a random time
// that does not depend on the others
function arrivals(rate, n, random) {
  const times = []; let t = 0;
  for (let i = 0; i < n; i++)
    times.push(t += -Math.log(1 - random()) * 1e6 / rate);
  return times;
}
```

The **load** is the time that the requests of one second need, divided by one second. At a load of 50 % the engine is busy half of the time. The other half is spent waiting for requests. And yet requests sometimes wait for each other, because they come close together.

<!-- fig:16-streams/load -->
```svg
<svg viewBox="0 0 690 250" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<line x1="70" y1="210" x2="590" y2="210" class="hair" stroke-width="1"/><text x="62" y="214" class="mut" text-anchor="end">0</text><line x1="70" y1="180" x2="590" y2="180" class="hair" stroke-width="1"/><text x="62" y="184" class="mut" text-anchor="end">2</text><line x1="70" y1="150" x2="590" y2="150" class="hair" stroke-width="1"/><text x="62" y="154" class="mut" text-anchor="end">4</text><line x1="70" y1="120" x2="590" y2="120" class="hair" stroke-width="1"/><text x="62" y="124" class="mut" text-anchor="end">6</text><line x1="70" y1="90" x2="590" y2="90" class="hair" stroke-width="1"/><text x="62" y="94" class="mut" text-anchor="end">8</text><line x1="70" y1="60" x2="590" y2="60" class="hair" stroke-width="1"/><text x="62" y="64" class="mut" text-anchor="end">10</text><line x1="70" y1="30" x2="590" y2="30" class="hair" stroke-width="1"/><text x="62" y="34" class="mut" text-anchor="end">12</text><text x="70" y="227" class="mut" text-anchor="middle">0 %</text><text x="174" y="227" class="mut" text-anchor="middle">20 %</text><text x="278" y="227" class="mut" text-anchor="middle">40 %</text><text x="382" y="227" class="mut" text-anchor="middle">60 %</text><text x="486" y="227" class="mut" text-anchor="middle">80 %</text><text x="590" y="227" class="mut" text-anchor="middle">100 %</text><path d="M80.4,187.7 L122,180.6 L174,173.3 L226,166.4 L278,156.5 L330,143.8 L382,123.9 L408,110.5 L434,95.8 L460,72 L486,33.1" class="acc" stroke-width="1.8" fill="none"/><text x="478" y="47.1" class="acc b" text-anchor="end">p99</text><path d="M80.4,195 L122,195 L174,195 L226,195 L278,195 L330,194.9 L382,189.3 L408,186.5 L434,183.7 L460,180.8 L486,175.6 L506.8,168.5 L527.6,157.7 L543.2,142.5 L558.8,114.6 L569.2,71.7" class="ink" stroke-width="1.8" fill="none"/><text x="577.2" y="75.7" class="b">median</text><line x1="70" y1="210" x2="590" y2="210" class="ink" stroke-width="1"/><text x="70" y="18" class="mut">latency, in units of the time that one request takes</text><text x="590" y="244" class="mut" text-anchor="end">load</text></svg>
```

**Figure 16.1.** How long clients wait for an answer, at increasing load. Computed with 20,000 random requests for every point. A latency of 1 means that nobody was in the way.

The median hardly moves up to a load of 50 %. It is different for the slowest percent. At a load of 50 % it already waits four times as long as the engine works, and at 80 % about twelve times. Close to 100 % both grow without limit.

This has a practical consequence. A server cannot use its machine fully. If it must answer 99 % of its requests within a certain time, a part of the machine has to stand idle, waiting for the moments in which many come at once. A faster engine is worth more here than the plain factor suggests: if the same requests need half the time, the load is halved too, and the waiting almost disappears.

I tried to confirm this with the real engine. At a load of 80 % the model predicts a p99 of {{ms(serve.rows[4].sim99 / 1000, 1)}}, and I measured {{ms(serve.rows[4].p99 / 1000, 0)}}. The model is not wrong, but it was given the wrong time. The {{us(serve.service, 0)}} are the best time, measured in a quiet moment. The machine of this book is a virtual one that shares its processor with others. For most requests it needs a third more, and at times twice as much. Then 80 % is more than 100 %, and the queue grows until the disturbance is over. For comparing two kernels, the best time is the right one, because it says what the kernel can do. For deciding how many machines a server needs, it is the wrong one.

> **Try it.** [The serving playground](lab:play?id=serve) can load the real engine in your browser. Compare a load of 10 % with one of 80 %.

## 16.2 Batches that form by themselves

Chapter 1 described the time for a batch of B requests by a straight line, a + s · B. The larger a is, compared with s, the more is gained by answering several at once. For three machines of this book the numbers are:

| | a | s |
|---|---:|---:|
| PyTorch, digit network, one core (§1.4) | 6.5 µs | 0.055 µs |
| our engine, picture network, one core | about 1 µs | {{us(serve.service, 0)}} |
| large GPU, picture network, on paper | 33 µs | {{us(serve.gpu.s, 2)}} |

For our engine a batch is pointless. It has no overhead that could be shared, and 10 pictures take ten times as long as one. For the GPU it is the other way round: a hundred pictures take 59 µs, less than twice as long as one. Its 33 µs are the time in which the processor gives it its orders, 3 µs for each of the 11 kernels (§5.8). Let us take them as given for now. In §16.5 they will be attacked.

When should a machine start a batch, and with how many requests? The simplest rule is a surprisingly good one. Whenever the machine is free, it takes everything that is waiting.

<!-- walk:16-streams/form -->

**Walkthrough 16.1.** Ten requests, and a machine that takes 33 + n µs for a batch of n. The red batch is the one that has just been started.

If there is little to do, requests are answered alone and at once. If there is much to do, many come while the machine is busy, and the next batch is larger. The batches grow with the load by themselves.

The other way is to wait deliberately. The first request that comes opens a **batching window**. Until it closes, others are collected, and then all are started together. Both rules fit into one function:

<!-- code:lib/serve.js#serve -->
```js
// time(n): how long a batch of n takes. most: the largest batch.
// wait: how long the first request may wait for others
function serve(arrivals, { time, most = 1, wait = 0 }) {
  const batches = []; let free = 0, i = 0;
  while (i < arrivals.length) {
    const full = arrivals[i + most - 1] ?? Infinity;
    const start = Math.max(free, Math.min(full, arrivals[i] + wait));
    let n = 1;
    while (n < most && arrivals[i + n] <= start) n++;
    free = start + time(n);
    batches.push({ first: i, n, start, end: free });
    i += n;
  }
  return batches;
}
```

Here is the large GPU with up to 64 requests in a batch:

| requests per second | rule | median | p99 | batch | busy |
|---:|---|---:|---:|---:|---:|
| 2,000 | one at a time | {{us(serve.table[2000].alone.p50, 0)}} | {{us(serve.table[2000].alone.p99, 0)}} | 1 | {{pct(serve.table[2000].alone.busy)}} |
| | all that wait | {{us(serve.table[2000].ready.p50, 0)}} | {{us(serve.table[2000].ready.p99, 0)}} | {{n(serve.table[2000].ready.batch, 1)}} | {{pct(serve.table[2000].ready.busy)}} |
| | window of 200 µs | {{us(serve.table[2000].window.p50, 0)}} | {{us(serve.table[2000].window.p99, 0)}} | {{n(serve.table[2000].window.batch, 1)}} | {{pct(serve.table[2000].window.busy)}} |
| 20,000 | one at a time | {{us(serve.table[20000].alone.p50, 0)}} | {{us(serve.table[20000].alone.p99, 0)}} | 1 | {{pct(serve.table[20000].alone.busy)}} |
| | all that wait | {{us(serve.table[20000].ready.p50, 0)}} | {{us(serve.table[20000].ready.p99, 0)}} | {{n(serve.table[20000].ready.batch, 1)}} | {{pct(serve.table[20000].ready.busy)}} |
| | window of 200 µs | {{us(serve.table[20000].window.p50, 0)}} | {{us(serve.table[20000].window.p99, 0)}} | {{n(serve.table[20000].window.batch, 1)}} | {{pct(serve.table[20000].window.busy)}} |
| 200,000 | one at a time | – | – | 1 | too much |
| | all that wait | {{us(serve.table[200000].ready.p50, 0)}} | {{us(serve.table[200000].ready.p99, 0)}} | {{n(serve.table[200000].ready.batch, 1)}} | {{pct(serve.table[200000].ready.busy)}} |
| | window of 200 µs | {{us(serve.table[200000].window.p50, 0)}} | {{us(serve.table[200000].window.p99, 0)}} | {{n(serve.table[200000].window.batch, 1)}} | {{pct(serve.table[200000].window.busy)}} |

For the clients, the window is worse in every row. Whoever comes first waits for the others, even if there are none. What it buys stands in the last column. At 200,000 requests per second, the machine that takes everything is always busy, with small batches. With the window it works for a fifth of the time. The rest is free for other networks on the same device, or it saves energy. The window trades the time of the clients for the time of the machine.

> **Exercise.** At 2,000 requests per second the average distance between two requests is 500 µs. How large is the average batch with a window of 200 µs? Check it against the table. You should get 1.4. *Why?* The first request opens the window, and on average 200 / 500 = 0.4 others come while it is open. A window that is shorter than the usual distance between requests does nothing but harm.

> **Try it.** [This queue](lab:sketch?id=16-streams/queue&rate=25000&most=1) begins with one request at a time. Raise the largest batch to 64 and watch the histogram, then open a window.

## 16.3 How many can it answer?

How should the performance of a server be stated in one number? *Requests per second* is not enough. A server can always answer more of them if the clients are willing to wait. *Latency* is not enough either, since it depends on the load.

Both together make sense: how many requests per second can be answered if 99 % of them have to be answered within a given limit? This is called the throughput under a **latency limit**. To measure it, a program sends requests at random times and raises the rate until too many are late.

<!-- code:lib/serve.js#highest -->
```js
// the highest rate at which 99 of 100 requests are answered within
// `limit` µs: halve the interval until it is small. newRandom() makes
// a generator, so that every rate is tried with the same luck
function highest(policy, limit, newRandom, n = 20000) {
  let low = 0, high = 1e6 * policy.most / policy.time(policy.most);
  while (high - low > 0.005 * high) {
    const rate = (low + high) / 2, times = arrivals(rate, n, newRandom());
    const ok = facts(times, serve(times, policy)).p99 <= limit;
    if (ok) low = rate; else high = rate;
  }
  return low;
}
```

With a limit of 1 ms, and on paper for the GPU:

| | requests per second |
|---|---:|
| our engine, one core, one at a time | {{n(serve.cpu, 0)}} |
| large GPU, one at a time | {{n(serve.highest.alone, 0)}} |
| large GPU, up to 64 in a batch | {{n(serve.highest.ready, 0)}} |
| large GPU, up to 512 in a batch | {{n(serve.highest.many, 0)}} |

Taken one by one, the large GPU answers only six times as many requests as a single processor core. With batches of 64 it answers over forty times as many as without.

The test suite MLPerf measures servers in this way, with requests at random times and a limit for the slowest percent. It has other rules for other uses, for instance one for a phone, where a single client waits for each answer, and one for work without any hurry, where only the total time counts ([MLPerf Inference](lab:demo?id=mlperf)). Numbers from different rules cannot be compared.

## 16.4 A device that waits for orders

Batches share the fixed cost. It would be better still to have less of it. Where does it come from?

On our processor, calling a kernel is nothing more than a jump. An empty kernel returns after a few nanoseconds. On a GPU a call is an order, and writing it takes about 3 µs. Take the numbers of §5.1 for a large GPU and the model of a kernel from §7.6. Then the 11 kernels of the picture network need {{us(serve.gpu.s, 2)}} together. Writing 11 orders takes 33 µs. The GPU works for less than one percent of the time.

<!-- fig:16-streams/launch -->
```svg
<svg viewBox="0 0 700 152" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="14" y="24" class="b">one by one</text><text x="14" y="40" class="mut" font-size="10.5">3 µs for each order</text><text x="142" y="32" text-anchor="end">host</text><text x="142" y="54" text-anchor="end">GPU</text><line x1="150" y1="39" x2="660" y2="39" class="hair" stroke-width="1"/><line x1="150" y1="61" x2="660" y2="61" class="hair" stroke-width="1"/><rect x="150" y="20" width="33.8" height="18" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="184.8" y="20" width="33.8" height="18" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="219.6" y="20" width="33.8" height="18" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="254.4" y="20" width="33.8" height="18" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="289.2" y="20" width="33.8" height="18" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="324" y="20" width="33.8" height="18" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="358.8" y="20" width="33.8" height="18" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="393.6" y="20" width="33.8" height="18" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="428.4" y="20" width="33.8" height="18" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="463.2" y="20" width="33.8" height="18" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="498" y="20" width="33.8" height="18" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="184.8" y="42" width="1.6" height="18" class="f-acc"/><rect x="219.6" y="42" width="1.6" height="18" class="f-acc"/><rect x="254.4" y="42" width="1.6" height="18" class="f-acc"/><rect x="289.2" y="42" width="1.6" height="18" class="f-acc"/><rect x="324" y="42" width="1.6" height="18" class="f-acc"/><rect x="358.8" y="42" width="1.6" height="18" class="f-acc"/><rect x="393.6" y="42" width="1.6" height="18" class="f-acc"/><rect x="428.4" y="42" width="1.6" height="18" class="f-acc"/><rect x="463.2" y="42" width="1.6" height="18" class="f-acc"/><rect x="498" y="42" width="1.6" height="18" class="f-acc"/><rect x="532.8" y="42" width="1.6" height="18" class="f-acc"/><text x="539.1" y="54" class="b">33 µs</text><text x="14" y="88" class="b">recorded</text><text x="14" y="104" class="mut" font-size="10.5">one order for all</text><text x="142" y="96" text-anchor="end">host</text><text x="142" y="118" text-anchor="end">GPU</text><line x1="150" y1="103" x2="660" y2="103" class="hair" stroke-width="1"/><line x1="150" y1="125" x2="660" y2="125" class="hair" stroke-width="1"/><rect x="150" y="84" width="28.1" height="18" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="179.1" y="106" width="1.6" height="18" class="f-acc"/><rect x="179.4" y="106" width="1.6" height="18" class="f-acc"/><rect x="179.7" y="106" width="1.6" height="18" class="f-acc"/><rect x="179.9" y="106" width="1.6" height="18" class="f-acc"/><rect x="180.2" y="106" width="1.6" height="18" class="f-acc"/><rect x="180.5" y="106" width="1.6" height="18" class="f-acc"/><rect x="180.7" y="106" width="1.6" height="18" class="f-acc"/><rect x="181" y="106" width="1.6" height="18" class="f-acc"/><rect x="181.3" y="106" width="1.6" height="18" class="f-acc"/><rect x="181.6" y="106" width="1.6" height="18" class="f-acc"/><rect x="181.8" y="106" width="1.6" height="18" class="f-acc"/><text x="188.1" y="118" class="b">2.8 µs</text><text x="150" y="144" class="mut">0</text><text x="532.8" y="144" class="mut" text-anchor="end">time →</text></svg>
```

**Figure 16.2.** One request on a large GPU, on paper. Above, the host writes an order for every kernel. The red lines are the kernels. Below, all orders were recorded before, and one order starts them all.

The first remedy we know from §5.7: do not wait after each kernel. The host writes all orders into the queue and waits once, at the end. While it writes the second order, the GPU can already work on the first. This helps if kernels take longer than orders. Here they do not, and the GPU is idle all the same.

> **Try it.** In [this sketch](lab:sketch?id=16-streams/launch&orders=into%20a%20queue&kernel=0.5) you can change both times. At which length of a kernel does the queue stop running empty?

## 16.5 Recording the orders

Every request gives the same orders. The kernels are the same, the order is the same, and since Chapter 14 the addresses are too. The host writes a text again and again that never changes.

So it can be written once and kept. In CUDA this is called a **captured graph**: the runtime executes a request once while the driver records all orders, and from then on a single order starts the whole recording. NVIDIA gives the costs. For a graph of n kernels in a row, starting it took about 2 µs plus 0.2 µs for each kernel at first, and in newer versions about 2.5 µs, almost regardless of n ([Constant Time Launch](lab:demo?id=constlaunch)). For our network that is 2.5 µs instead of 33.

What does this mean for the server? Here is the last table of §16.3 again, with both costs. The limit is 1 ms as before.

| large GPU, requests per second | 33 µs for each batch | 2.5 µs |
|---|---:|---:|
| one at a time | {{n(serve.highest.alone, 0)}} | {{n(serve.recorded.alone, 0)}} |
| up to 64 in a batch | {{n(serve.highest.ready, 0)}} | {{n(serve.recorded.ready, 0)}} |
| up to 512 in a batch | {{n(serve.highest.many, 0)}} | {{n(serve.recorded.many, 0)}} |

On its own, recording brings a factor of thirteen, and a batch of 64 one of over forty. Together they do not multiply. They fight the same cost, and once one of them has made it small, there is less left for the other. Still, a batch of 64 is worth a factor of nine even with recorded orders. At the lower right both come close to the limit that the kernels set: about 0.26 µs for each request.

What can be recorded? Only what is always the same. Every address in the recording is fixed, so a recording belongs to one context and its arena. If the runtime decides something for every request, for example which kernel to use, the recording holds only the decision of the first time. TensorRT advises one context for each recorded graph, and one recording for each size of the input ([NVIDIA](lab:demo?id=trtoptimize)).

WebGPU has no such recording for kernels. But many orders can be written into one list and sent together, and sending is the expensive part. Our own runtime does the same on a small scale. `bind` in Chapter 15 turns every call into a function whose addresses are already inserted. After that, answering a request means going through a list.

> **Exercise.** A network has 200 kernels of 5 µs each, and writing an order takes 3 µs. The queue is used as described in §16.4. By how much does recording shorten a request? You should get 3 µs of about 1,000. *Why?* The first order takes 3 µs, and from then on the queue is never empty: the host is faster than the GPU. Recording helps networks with many short kernels.

## 16.6 Two things at once

A GPU can copy data from the host while it computes something else. There are separate parts of the hardware for it. But if all orders stand in one queue, one behind the other, they are carried out one after the other.

Therefore a device offers several queues. Such a queue is called a **stream**. Orders in the same stream are carried out in the order in which they were written. Orders in different streams have no order at all: they may overlap, and either may come first.

Some orders do depend on each other, across streams. The computation needs the picture that another stream is copying. For this there are **events**. One stream sets a mark after an order, and another stream waits until this mark has been reached. The host does not wait for anything. It only writes both orders.

<!-- fig:16-streams/two -->
```svg
<svg viewBox="0 0 680 156" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="14" y="16" class="b">one stream</text><rect x="120" y="26" width="37.4" height="18" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="139.2" y="39" text-anchor="middle" font-size="10.5">1</text><rect x="158.4" y="26" width="95" height="18" class="f-ink"/><text x="206.4" y="39" text-anchor="middle" font-size="10.5" style="fill:var(--paper,#fff)">1</text><rect x="254.4" y="26" width="18.2" height="18" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="264" y="39" text-anchor="middle" font-size="10.5">1</text><rect x="273.6" y="26" width="37.4" height="18" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="292.8" y="39" text-anchor="middle" font-size="10.5">2</text><rect x="312" y="26" width="95" height="18" class="f-ink"/><text x="360" y="39" text-anchor="middle" font-size="10.5" style="fill:var(--paper,#fff)">2</text><rect x="408" y="26" width="18.2" height="18" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="417.6" y="39" text-anchor="middle" font-size="10.5">2</text><rect x="427.2" y="26" width="37.4" height="18" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="446.4" y="39" text-anchor="middle" font-size="10.5">3</text><rect x="465.6" y="26" width="95" height="18" class="f-ink"/><text x="513.6" y="39" text-anchor="middle" font-size="10.5" style="fill:var(--paper,#fff)">3</text><rect x="561.6" y="26" width="18.2" height="18" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="571.2" y="39" text-anchor="middle" font-size="10.5">3</text><text x="586.8" y="39" class="b">48 µs</text><text x="14" y="72" class="b">three streams</text><text x="112" y="95" text-anchor="end">copy in</text><text x="112" y="117" text-anchor="end">compute</text><text x="112" y="139" text-anchor="end">copy out</text><rect x="120" y="82" width="37.4" height="18" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="139.2" y="95" text-anchor="middle" font-size="10.5">1</text><rect x="158.4" y="104" width="95" height="18" class="f-ink"/><text x="206.4" y="117" text-anchor="middle" font-size="10.5" style="fill:var(--paper,#fff)">1</text><rect x="254.4" y="126" width="18.2" height="18" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="264" y="139" text-anchor="middle" font-size="10.5">1</text><line x1="158.4" y1="100" x2="160.4" y2="106" class="acc" stroke-width="1.4" marker-end="url(#ara)"/><line x1="254.4" y1="122" x2="256.4" y2="128" class="acc" stroke-width="1.4" marker-end="url(#ara)"/><rect x="158.4" y="82" width="37.4" height="18" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="177.6" y="95" text-anchor="middle" font-size="10.5">2</text><rect x="254.4" y="104" width="95" height="18" class="f-ink"/><text x="302.4" y="117" text-anchor="middle" font-size="10.5" style="fill:var(--paper,#fff)">2</text><rect x="350.4" y="126" width="18.2" height="18" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="360" y="139" text-anchor="middle" font-size="10.5">2</text><line x1="196.8" y1="100" x2="256.4" y2="106" class="acc" stroke-width="1.4" marker-end="url(#ara)"/><line x1="350.4" y1="122" x2="352.4" y2="128" class="acc" stroke-width="1.4" marker-end="url(#ara)"/><rect x="254.4" y="82" width="37.4" height="18" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="273.6" y="95" text-anchor="middle" font-size="10.5">3</text><rect x="350.4" y="104" width="95" height="18" class="f-ink"/><text x="398.4" y="117" text-anchor="middle" font-size="10.5" style="fill:var(--paper,#fff)">3</text><rect x="446.4" y="126" width="18.2" height="18" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="456" y="139" text-anchor="middle" font-size="10.5">3</text><line x1="292.8" y1="100" x2="352.4" y2="106" class="acc" stroke-width="1.4" marker-end="url(#ara)"/><line x1="446.4" y1="122" x2="448.4" y2="128" class="acc" stroke-width="1.4" marker-end="url(#ara)"/><text x="471.6" y="139" class="b">36 µs</text></svg>
```

**Figure 16.3.** Three requests, with invented times: 4 µs to copy a picture to the device, 10 µs to compute, 2 µs to copy the answer back. Red: one stream waits for an event of another.

With three streams, the next picture is already on its way while the current one is being computed. A single request takes 16 µs as before. But after the first one, an answer comes every 10 µs instead of every 16. The device is now limited by its slowest part, and the other two have time to spare.

For the pictures to overlap in this way, a new picture must not overwrite the one that is in use. Two arenas are needed, or at least two places for the input. When exactly may the second picture be copied to the place of the first? The clock says: at 14 µs. But on another day the computation may take longer. We need an answer that does not depend on times.

## 16.7 Who has to wait for whom?

To find it, let us take a case with more to it than copying and computing. Streams can also be used inside a network. If it has branches that do not need each other, they can be computed at the same time. Our picture network has none, and we will see in §16.9 that this brings less than one might hope. But the question of what may overlap is the same, and it is easier to see here. So let us take the graph of §14.8, with three branches, and give each call a time. The large results take 10 µs, and the small ones 4.

First each call needs a stream. A good rule is to follow the data: if the last call in a stream made what this one needs, stay there. Then no waiting is necessary.

<!-- code:lib/streams.js#assign -->
```js
// every call goes to the stream whose last call it needs, so that the
// two follow each other without waiting. If there is none, to a new
// stream, and if all are in use, to the one that has least to do
function assign(calls, streams) {
  const last = Array(streams).fill(null), busy = Array(streams).fill(0);
  return calls.map((c, i) => {
    let s = last.findIndex((l) => c.needs.includes(l));
    if (s < 0) s = last.indexOf(null);
    if (s < 0) s = busy.indexOf(Math.min(...busy));
    last[s] = i;
    busy[s] += c.us;
    return s;
  });
}
```

With several streams, the word *before* has to be used with care. That one call was written earlier than another does not mean that it is finished earlier. It is only certain if there is a reason for it, and there are two kinds of reasons: both are in the same stream, or one waits for an event of the other. And if A is certainly finished before B begins, and B before C, then A is before C. This relation is called **happens-before**. It says what is certain, and nothing about what will be the case by chance.

<!-- code:lib/streams.js#before -->
```js
// before[i] holds every call that is certainly finished when i starts:
// those it waits for, the one before it in its stream, and all that
// were finished before these
const previous = (stream, i) =>         // -1: the first in its stream
  stream.slice(0, i).lastIndexOf(stream[i]);
function before(calls, stream) {
  const sets = [];
  calls.forEach((c, i) => {
    const direct = [...c.needs, previous(stream, i)]
      .filter((k) => k >= 0);
    sets[i] = new Set(direct.flatMap((k) => [k, ...sets[k]]));
  });
  return sets;
}
```

With it one can also see where an event is superfluous. If y needs a and b, and b has waited for a already, then y needs to wait only for b.

<!-- fig:16-streams/branches -->
```svg
<svg viewBox="0 0 690 212" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="14" y="39" class="b">1 stream</text><rect x="96" y="26" width="31.3" height="18" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="112.4" y="39" text-anchor="middle" class="b">x</text><rect x="128.8" y="26" width="80.5" height="18" class="f-ink"/><text x="169.8" y="39" text-anchor="middle" class="b" style="fill:var(--paper,#fff)">A</text><rect x="210.8" y="26" width="31.3" height="18" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="227.2" y="39" text-anchor="middle" class="b">a</text><rect x="243.6" y="26" width="80.5" height="18" class="f-ink"/><text x="284.6" y="39" text-anchor="middle" class="b" style="fill:var(--paper,#fff)">B</text><rect x="325.6" y="26" width="31.3" height="18" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="342" y="39" text-anchor="middle" class="b">b</text><rect x="358.4" y="26" width="80.5" height="18" class="f-ink"/><text x="399.4" y="39" text-anchor="middle" class="b" style="fill:var(--paper,#fff)">C</text><rect x="440.4" y="26" width="31.3" height="18" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="456.8" y="39" text-anchor="middle" class="b">c</text><rect x="473.2" y="26" width="31.3" height="18" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="489.6" y="39" text-anchor="middle" class="b">y</text><text x="522.4" y="39" class="b">50 µs</text><text x="588" y="39">arena 44 KB</text><text x="14" y="82" class="b">2 streams</text><rect x="96" y="69" width="31.3" height="18" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="112.4" y="82" text-anchor="middle" class="b">x</text><rect x="128.8" y="69" width="80.5" height="18" class="f-ink"/><text x="169.8" y="82" text-anchor="middle" class="b" style="fill:var(--paper,#fff)">A</text><rect x="210.8" y="69" width="31.3" height="18" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="227.2" y="82" text-anchor="middle" class="b">a</text><rect x="137" y="90" width="80.5" height="18" class="f-ink"/><text x="178" y="103" text-anchor="middle" class="b" style="fill:var(--paper,#fff)">B</text><rect x="219" y="90" width="31.3" height="18" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="235.4" y="103" text-anchor="middle" class="b">b</text><rect x="251.8" y="90" width="80.5" height="18" class="f-ink"/><text x="292.8" y="103" text-anchor="middle" class="b" style="fill:var(--paper,#fff)">C</text><rect x="333.8" y="90" width="31.3" height="18" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="350.2" y="103" text-anchor="middle" class="b">c</text><rect x="374.8" y="69" width="31.3" height="18" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="391.2" y="82" text-anchor="middle" class="b">y</text><line x1="126.8" y1="87" x2="139" y2="90" class="acc" stroke-width="1.3" marker-end="url(#ara)"/><line x1="364.6" y1="90" x2="376.8" y2="87" class="acc" stroke-width="1.3" marker-end="url(#ara)"/><text x="522.4" y="82" class="b">38 µs</text><text x="588" y="82">arena 80 KB</text><text x="14" y="146" class="b">3 streams</text><rect x="96" y="133" width="31.3" height="18" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="112.4" y="146" text-anchor="middle" class="b">x</text><rect x="128.8" y="133" width="80.5" height="18" class="f-ink"/><text x="169.8" y="146" text-anchor="middle" class="b" style="fill:var(--paper,#fff)">A</text><rect x="210.8" y="133" width="31.3" height="18" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="227.2" y="146" text-anchor="middle" class="b">a</text><rect x="137" y="154" width="80.5" height="18" class="f-ink"/><text x="178" y="167" text-anchor="middle" class="b" style="fill:var(--paper,#fff)">B</text><rect x="219" y="154" width="31.3" height="18" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="235.4" y="167" text-anchor="middle" class="b">b</text><rect x="137" y="175" width="80.5" height="18" class="f-ink"/><text x="178" y="188" text-anchor="middle" class="b" style="fill:var(--paper,#fff)">C</text><rect x="219" y="175" width="31.3" height="18" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="235.4" y="188" text-anchor="middle" class="b">c</text><rect x="268.2" y="133" width="31.3" height="18" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="284.6" y="146" text-anchor="middle" class="b">y</text><line x1="126.8" y1="151" x2="139" y2="154" class="acc" stroke-width="1.3" marker-end="url(#ara)"/><line x1="126.8" y1="151" x2="139" y2="175" class="acc" stroke-width="1.3" marker-end="url(#ara)"/><line x1="249.8" y1="154" x2="270.2" y2="151" class="acc" stroke-width="1.3" marker-end="url(#ara)"/><line x1="249.8" y1="175" x2="270.2" y2="151" class="acc" stroke-width="1.3" marker-end="url(#ara)"/><text x="522.4" y="146" class="b">25 µs</text><text x="588" y="146">arena 112 KB</text></svg>
```

**Figure 16.4.** The three branches on one, two and three streams. Each red arrow is an event, and it costs 1 µs here. On the right the time and the size of the arena.

Three streams bring the time from 50 to 25 µs. A fourth would bring nothing. The longest chain of calls that need each other is x, A, a, y, and takes 22 µs. No number of streams can be faster than that. It is another lower bound, and as easy to compute as the one of Chapter 14.

## 16.8 The arena again

In Figure 16.4 the arena grows with the number of streams, from 44 KB to 112. The plan of Chapter 14 let the branches share the same bytes, because one was finished before the next began. With streams they overlap, so they cannot.

The planner asked whether two lifetimes have a call in common. That question assumed that calls run one after the other, and it is meaningless now. The new question uses happens-before: is everything that uses the one block *certainly* finished before anything that uses the other begins?

<!-- code:lib/streams.js#clash -->
```js
// two blocks may share bytes only if everything that uses the one is
// certainly finished before anything that uses the other begins
function clash(p, q, sets) {
  const all = (first, then) =>
    then.every((t) => first.every((f) => sets[t].has(f)));
  return !all(p.uses, q.uses) && !all(q.uses, p.uses);
}
```

This also answers the question of §16.6. The second picture may be copied to the place of the first only after an event that says that the first computation is over. Then *before* is certain, and no clock is needed. The rest of the planner remains as it was.

> **Careful.** Suppose that the plan is kept as it was made for one stream. Then two branches write to the same bytes at the same time. Whether this goes wrong depends on the exact times. On the developer's machine branch A may always be finished in time, and on another one it is not. This is the race of §5.5 again, one level higher.

So the times must not decide whether a test passes. The following test runs the calls in a random order, but only in orders that the streams allow. Every byte remembers which call wrote it, and every reader checks whether it finds what it expects.

<!-- code:lib/streams.js#tryOrder -->
```js
// a machine that starts the calls in some order that the streams allow.
// Every byte remembers which call wrote it. Returns the first mistake
function tryOrder(calls, sets, blocks, at, random) {
  const bytes = [], done = new Set();
  while (done.size < calls.length) {
    const ready = calls.map((_, i) => i).filter((i) => !done.has(i)
      && [...sets[i]].every((k) => done.has(k)));
    const i = ready[Math.floor(random() * ready.length)];
    for (const k of calls[i].needs)
      for (let b = 0; b < blocks[k].bytes; b++)
        if (bytes[at[k] + b] !== k)
          return `${calls[i].name} reads ${calls[k].name} and finds `
            + `${calls[bytes[at[k] + b]].name}`;
    for (let b = 0; b < blocks[i].bytes; b++) bytes[at[i] + b] = i;
    done.add(i);
  }
  return null;
}
```

With the right plan, thousands of such orders pass. With the plan for one stream, the first mistake comes at once.

> **Try it.** [Here](lab:sketch?id=16-streams/streams&streams=3&plan=made%20for%20one%20stream) are three streams with the wrong plan. Look at what is found, then choose the right one. Then make waiting expensive: from which cost on are two streams slower than one?

## 16.9 Are more streams faster?

Often they are not. Three things speak against them.

- An event costs time. If a branch is shorter than the wait at its end, it should not have a stream of its own.
- The arena grows, as we have seen.
- Two kernels that run at the same time share the device. If one of them can use the whole GPU, both together take as long as one after the other.

The last point decides for most networks. A kernel for a large picture fills a GPU, and a second one beside it only gets in its way. Streams inside a network help if there are many branches with small kernels. TensorRT can distribute a network over several streams, and its guide advises to build the engine once with and once without, and to compare both the time and the memory ([NVIDIA](lab:demo?id=trtoptimize)). AITemplate has a planner for memory with several streams, which treats all calls of the same step as simultaneous ([its planner](lab:demo?id=aitmemory)).

For a server with small networks there is a much simpler way to use the whole device, and it is the one with which this chapter began: it answers several requests at once.

This leaves one question open. A batch of 1, then one of 7, then one of 40: that is a tensor of another shape every time. Our engine has been built for exactly one shape. Must we build 64 of them?

## 16.10 Toward a reusable API

```js
// lib/serve.js
arrivals(rate, n, random)
serve(arrivals, { time, most, wait })         // → batches
highest(policy, limit, newRandom) // → requests per second
// lib/streams.js: calls are { name, us, needs }
assign(calls, streams)            // → the stream of each call
before(calls, stream)             // → what is certainly finished
events(calls, stream)             // → [{ from, to }]
timeline(calls, stream, { wait }) // → { start, end, total }
clash(blockA, blockB, before)     // → may they not share bytes?
tryOrder(calls, before, blocks, at, random)   // → null or a mistake
```

## Key points

- Waiting grows quickly with the load, first for the slowest requests. A server must keep a part of its machine free.
- A machine that takes everything that waits forms batches of the right size by itself. A window makes clients wait and frees the machine.
- The performance of a server is the number of requests per second that it answers within a limit.
- A device that is much faster than its host waits for orders. Orders that are always the same can be recorded once and started together. Batches and recording attack the same fixed cost.
- Orders in one stream keep their order. Between streams only events create one.
- Happens-before says what is certainly finished. The memory plan has to rely on it and not on times.
- More streams need more memory, and they help only if a kernel leaves a part of the device unused.

## Further reading

- [TensorRT: Optimizing Performance](lab:demo?id=trtoptimize) treats batches, several streams, several contexts and captured graphs, with the calls for each.
- [Constant Time Launch for Straight-Line CUDA Graphs](lab:demo?id=constlaunch) measures what it costs to start recorded graphs of different shapes.
- [MLPerf Inference Benchmark](lab:demo?id=mlperf) explains why four ways of measuring are needed, and how random requests are generated.
- [The Tail at Scale](lab:demo?id=tailatscale) explains why the slowest percent matters most in a large service.
- [Clipper](lab:demo?id=clipper) is a server that adapts the size of its batches to a latency limit while it runs.
