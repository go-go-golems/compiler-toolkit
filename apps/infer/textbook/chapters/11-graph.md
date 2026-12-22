# Choosing for the whole graph

The tuner of Chapter 10 takes the fastest kernel for each operation. It would be natural to think that the fastest kernels make the fastest engine. That is true as long as the kernels agree about how pictures are stored. If they do not, the engine has to convert between them, and a kernel that is fast alone can be a bad neighbour.

This chapter first makes the choice wider: every convolution gets variants for both memory layouts of §9.5. In our network this alone brings a request from {{us(choice.engines.first.us, 0)}} to {{us(choice.engines.solved.us, 0)}}. Then the chapter chooses for all kernels at once. That can be done exactly, with a method that remembers only what matters for the rest of the way. Our network turns out to be a friendly one, in which nobody has to give in. At the end we meet one that is not.

<!-- fig:11-graph/map -->
```svg
<svg viewBox="0 0 680 264" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="14" y="18" class="lbl mut">build phase: once, for one network and one device</text><text x="14" y="56" class="b">pictures.onnx</text><line x1="94" y1="52" x2="109" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="112" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="160" y="50" class="b" text-anchor="middle">read ONNX</text><text x="160" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 2</text><rect x="226" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="274" y="50" class="b" text-anchor="middle">IR</text><text x="274" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 3</text><line x1="208" y1="52" x2="223" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="340" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="388" y="50" class="b" text-anchor="middle">rewrite</text><text x="388" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 4</text><line x1="322" y1="52" x2="337" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="454" y="32" width="96" height="40" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="502" y="50" class="b" text-anchor="middle">fewer bits</text><text x="502" y="65" class="mut" text-anchor="middle" font-size="10">Chapters 12, 13</text><line x1="436" y1="52" x2="451" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="568" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="616" y="50" class="b" text-anchor="middle">fuse</text><text x="616" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 7</text><line x1="550" y1="52" x2="565" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="226" y="84" width="438" height="28" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="445" y="102" text-anchor="middle" font-size="10.5">checked after every step: verifier, interpreter, random networks (Chapter 3)</text><line x1="274" y1="72" x2="274" y2="84" class="mut dash" stroke-width="1"/><line x1="388" y1="72" x2="388" y2="84" class="mut dash" stroke-width="1"/><line x1="502" y1="72" x2="502" y2="84" class="mut dash" stroke-width="1"/><line x1="616" y1="72" x2="616" y2="84" class="mut dash" stroke-width="1"/><path d="M664,52 H672 V122 H171 V126" class="ink" stroke-width="1" fill="none"/><line x1="171" y1="122" x2="171" y2="135" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="112" y="138" width="118" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="112" y="138" width="118" height="40" fill="none" class="acc" stroke-width="2"/><text x="171" y="156" class="b acc" text-anchor="middle">choose kernels</text><text x="171" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 10, 11</text><rect x="254" y="138" width="118" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="313" y="156" class="b" text-anchor="middle">generate code</text><text x="313" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 6, 8, 9</text><line x1="230" y1="158" x2="251" y2="158" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="396" y="138" width="118" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="455" y="156" class="b" text-anchor="middle">execution plan</text><text x="455" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 2, 14</text><line x1="372" y1="158" x2="393" y2="158" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="538" y="138" width="118" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="597" y="156" class="b" text-anchor="middle">write the file</text><text x="597" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 2, 15</text><line x1="514" y1="158" x2="535" y2="158" class="ink" stroke-width="1" marker-end="url(#ar)"/><path d="M597,178 V192 H345 V194" class="acc" stroke-width="1.4" fill="none"/><line x1="345" y1="192" x2="345" y2="211" class="acc" stroke-width="1.4" marker-end="url(#ara)"/><text x="357" y="207" class="acc b">pictures.engine</text><line x1="14" y1="198" x2="330" y2="198" class="mut dash" stroke-width="1"/><line x1="462" y1="198" x2="666" y2="198" class="mut dash" stroke-width="1"/><text x="14" y="232" class="lbl mut">run phase: for every request</text><rect x="254" y="214" width="182" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="345" y="232" class="b" text-anchor="middle">runtime</text><text x="345" y="247" class="mut" text-anchor="middle" font-size="10">Chapters 2, 15, 16</text><line x1="176" y1="246" x2="250" y2="246" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="170" y="250" text-anchor="end">x [1, 32, 32, 1]</text><line x1="436" y1="234" x2="506" y2="234" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="514" y="238">y [1, 10]</text></svg>
```

**Figure 11.0.** The map. The choice of kernels now looks at the whole network.

## 11.1 Two of everything

In Chapter 9, the kernel for channels last converted its input and output, so that nobody else had to know about it. Take the conversions away, and the kernel becomes a different kind of offer: it is faster, but it wants its pictures with the channels last, and it delivers them that way.

In index notation, another layout is another order of the indices. Every kernel can be rewritten for it in a few lines:

<!-- code:lib/layout.js#permute -->
```js
// pictures are [n, c, r, s]. first: in this order in memory.
// last: channels at the end
const LAST = [0, 2, 3, 1];
const permute = (a, layout) =>
  (layout === 'last' ? LAST.map((d) => a[d]) : a);
// the same kernel with some of its buffers stored in another order:
// only the order of the indices changes
function stored(kernel, layouts) {
  const d = F.mapReads(kernel.d, (e) =>
    ({ ...e, index: permute(e.index, layouts[e.buf]) }));
  d.vars = permute(d.vars, layouts.y);
  const shapes = Object.fromEntries(Object.entries(kernel.shapes)
    .map(([n, s]) => [n, permute(s, layouts[n])]));
  return { ...kernel, d, shapes, text: N.print(d), layouts };
}
```

For the first convolution of a residual block, `y[n,d,p,q] = … a[n,c,p+i-1,q+j-1] …` becomes `y[n,p,q,d] = … a[n,p+i-1,q+j-1,c] …`. The meaning is the same. What changes is which schedules are good, because other numbers are neighbours now.

Winograd's method gains most. In the usual layout, a vector in its first steps holds numbers of four neighbouring tiles, and these lie several pixels apart in memory. With channels last, every step can use vectors over the channels, and all numbers of a vector lie together. The recipe has the same five parts as in Chapter 9, with the channel as the last index everywhere, and is in `lib/layout.js`.

Here are the best times that the tuner finds for each kernel, in both layouts:

| kernel | channels first | | channels last | |
|---|---:|---|---:|---|
| convolution 1 | {{us(choice.kernels[1].variants[0].us, 0)}} | {{choice.kernels[1].variants[0].name}} | {{us(choice.kernels[1].variants[1].us, 0)}} | {{choice.kernels[1].variants[1].name}} |
| convolution 2 | {{us(choice.kernels[2].variants[0].us, 0)}} | {{choice.kernels[2].variants[0].name}} | {{us(choice.kernels[2].variants[1].us, 0)}} | {{choice.kernels[2].variants[1].name}} |
| convolution 3 | {{us(choice.kernels[3].variants[0].us, 0)}} | {{choice.kernels[3].variants[0].name}} | {{us(choice.kernels[3].variants[1].us, 0)}} | {{choice.kernels[3].variants[1].name}} |
| convolution 4 | {{us(choice.kernels[4].variants[0].us, 0)}} | {{choice.kernels[4].variants[0].name}} | {{us(choice.kernels[4].variants[1].us, 0)}} | {{choice.kernels[4].variants[1].name}} |
| convolution 5 | {{us(choice.kernels[5].variants[0].us, 0)}} | {{choice.kernels[5].variants[0].name}} | {{us(choice.kernels[5].variants[1].us, 0)}} | {{choice.kernels[5].variants[1].name}} |
| convolution 6 | {{us(choice.kernels[6].variants[0].us, 0)}} | {{choice.kernels[6].variants[0].name}} | {{us(choice.kernels[6].variants[1].us, 0)}} | {{choice.kernels[6].variants[1].name}} |
| matrix product 1 | {{us(choice.kernels[7].variants[0].us, 0)}} | {{choice.kernels[7].variants[0].name}} | {{us(choice.kernels[7].variants[1].us, 0)}} | {{choice.kernels[7].variants[1].name}} |

If a kernel wants a picture in a layout in which it does not exist, a small kernel has to copy it. Such a conversion is called a **reformat** in TensorRT. For a picture with 8 channels and 32 × 32 pixels it takes {{us(choice.convert.x2, 1)}}, and for 16 channels and 16 × 16 pixels {{us(choice.convert.x5, 1)}}.

In this network, every convolution is faster with the channels last. For the first matrix product, which reads the last picture, the two layouts are too close to call. The preparation of the picture does not care. Its picture has only one channel, and then the two layouts are the same.

## 11.2 A bad neighbour

Three kernels stand in a row. These are their times, invented to make the point, and a reformat takes 4 µs:

| | channels first | channels last |
|---|---:|---:|
| A | 20 | 22 |
| B | 30 | 25 |
| C | 20 | 21 |

If each takes its fastest variant, A and C want channels first and B wants channels last. Between them two reformats are needed: 20 + 4 + 25 + 4 + 20 = 73 µs. That is worse than channels first everywhere, 70 µs. The best is channels last everywhere, 22 + 25 + 21 = 68 µs, although two of the three kernels do not like it.

<!-- fig:11-graph/ways -->
```svg
<svg viewBox="0 0 680 224" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="14" y="58" class="b">channels first</text><text x="14" y="168" class="b">channels last</text><line x1="206" y1="54" x2="326" y2="54" class="hair" stroke-width="1"/><line x1="206" y1="54" x2="326" y2="164" class="mut" stroke-width="3"/><text x="230" y="88" class="b" text-anchor="middle" font-size="10">+4</text><line x1="206" y1="164" x2="326" y2="54" class="hair" stroke-width="1"/><text x="250" y="138" class="mut" text-anchor="middle" font-size="10">+4</text><line x1="206" y1="164" x2="326" y2="164" class="acc" stroke-width="3"/><line x1="406" y1="54" x2="526" y2="54" class="hair" stroke-width="1"/><line x1="406" y1="54" x2="526" y2="164" class="hair" stroke-width="1"/><text x="430" y="88" class="mut" text-anchor="middle" font-size="10">+4</text><line x1="406" y1="164" x2="526" y2="54" class="mut" stroke-width="3"/><text x="450" y="138" class="b" text-anchor="middle" font-size="10">+4</text><line x1="406" y1="164" x2="526" y2="164" class="acc" stroke-width="3"/><rect x="130" y="36" width="72" height="36" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="166" y="59" class="b" text-anchor="middle">A: 20 µs</text><rect x="130" y="146" width="72" height="36" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="166" y="169" class="b acc" text-anchor="middle">A: 22 µs</text><rect x="330" y="36" width="72" height="36" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="366" y="59" class="b" text-anchor="middle">B: 30 µs</text><rect x="330" y="146" width="72" height="36" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="366" y="169" class="b acc" text-anchor="middle">B: 25 µs</text><rect x="530" y="36" width="72" height="36" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="566" y="59" class="b" text-anchor="middle">C: 20 µs</text><rect x="530" y="146" width="72" height="36" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="566" y="169" class="b acc" text-anchor="middle">C: 21 µs</text><text x="130" y="214" class="acc b">red: 68 µs</text><text x="330" y="214" class="b">grey, every kernel its fastest: 73 µs</text></svg>
```

**Figure 11.1.** All ways through the three kernels. A line that changes the row costs a reformat. Red is the fastest way, grey the way on which every kernel takes its fastest variant.

A method that decides step by step and never reconsiders is called **greedy**. The tuner of Chapter 10 is greedy, and so is the function `fuse` of Chapter 7. Greedy methods are simple and often good. Here it is worse than not choosing at all. §11.6 shows the same with real kernels.

## 11.3 Along a chain

There are 2³ = 8 ways through three kernels, so one can try all. For thirty kernels it would be a billion. But most of the work would be repeated. Suppose that you know the fastest way through A and B that ends with channels last. Whatever comes later can only depend on the fact that B's result now lies there with channels last. How it got there does not matter. So for each kernel only two numbers have to be kept: the fastest way that ends in one layout, and the fastest that ends in the other.

<!-- walk:11-graph/chain -->

**Walkthrough 11.1.** The two numbers for A, B and C. Each is the smaller of two sums.

This way of working, in which the best solutions of the beginning are extended step by step and all others are forgotten, is called **dynamic programming**. For a chain of n kernels with two layouts it takes 4 · n additions.

> **Exercise.** Do it for reformats that take 1 µs instead of 4. You should get 20 and 22 after A, 50 and 46 after B, and 67 and 67 after C. Two ways are equally fast: with channels last everywhere from B on, or back to channels first for C.

> **Try it.** [This sketch](lab:sketch?id=11-graph/chain&kernels=5&reformat=4) solves chains with random times. Change the cost of a reformat and watch the fastest way: with free conversions every kernel gets what it wants, and with expensive ones all agree.

## 11.4 With branches

Our network is not a chain. The result of the first convolution is read by the second and, over the shortcut, by the third. When we decide about the third, it matters in which layout the first one's result lies, even though the second has been decided in between.

The idea survives if we look at it in the right way. What has happened so far matters only through the tensors that will still be read. For each of them one has to know in which layouts it exists. That is the situation, or **state**, of the walk. Two different ways that lead to the same state are equal for everything that follows, and only the cheaper one has to be kept.

<!-- code:lib/choose.js#solve -->
```js
// walk through the kernels in order. What happened before matters only
// through the tensors that are still needed: in which layouts do they
// exist? Of all ways to the same situation, keep the cheapest
function solve({ kernels, convert }) {
  const last = {};                    // the last kernel that reads a tensor
  kernels.forEach((k, i) => { for (const t of k.reads) last[t] = i; });
  let states = new Map([['', { us: 0, chosen: [], exists: {} }]]);
  let most = 1;
  kernels.forEach((k, i) => {
    const next = new Map();
    for (const s of states.values()) k.variants.forEach((v, n) => {
      let us = s.us + v.us;
      const exists = { ...s.exists };
      for (const t of k.reads) {
        if (!v.layout || !exists[t] || exists[t].includes(v.layout))
          continue;
        us += convert[t];
        exists[t] = [...exists[t], v.layout].sort();
      }
      if (v.layout) exists[k.makes] = [v.layout];
      for (const t of Object.keys(exists))
        if (!(last[t] > i)) delete exists[t];
      const key = JSON.stringify(Object.entries(exists).sort());
      if (!(next.get(key)?.us <= us))
        next.set(key, { us, chosen: [...s.chosen, n], exists });
    });
    states = next;
    most = Math.max(most, states.size);
  });
  const best = [...states.values()].reduce((a, b) =>
    (b.us < a.us ? b : a));
  return { us: best.us, chosen: best.chosen, most };
}
```

The state contains one more detail. A tensor may exist in both layouts, once it has been converted. If two kernels want the converted version, the reformat is paid only once.

This is the walk through the first residual block of our network. Convolution 2 reads the result of 1. Convolution 3 reads the result of 2 and, over the shortcut, the result of 1:

<!-- fig:11-graph/states -->
```svg
<svg viewBox="0 0 710 232" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="110" y="20" class="b">after convolution 1</text><text x="110" y="34" class="mut">2 ways, 2 states</text><line x1="54" y1="126" x2="110" y2="102" class="ink" stroke-width="1.4"/><line x1="54" y1="126" x2="110" y2="146" class="ink" stroke-width="1.4"/><text x="330" y="20" class="b">after convolution 2</text><text x="330" y="34" class="mut">4 ways, 4 states</text><line x1="238" y1="102" x2="330" y2="146" class="ink" stroke-width="1.4"/><line x1="238" y1="102" x2="330" y2="102" class="ink" stroke-width="1.4"/><line x1="238" y1="146" x2="330" y2="58" class="ink" stroke-width="1.4"/><line x1="238" y1="146" x2="330" y2="190" class="ink" stroke-width="1.4"/><text x="570" y="20" class="b">after convolution 3</text><text x="570" y="34" class="mut">8 ways, 2 states</text><line x1="458" y1="58" x2="570" y2="102" class="hair" stroke-width="1"/><line x1="458" y1="58" x2="570" y2="146" class="hair" stroke-width="1"/><line x1="458" y1="102" x2="570" y2="102" class="hair" stroke-width="1"/><line x1="458" y1="102" x2="570" y2="146" class="hair" stroke-width="1"/><line x1="458" y1="146" x2="570" y2="102" class="hair" stroke-width="1"/><line x1="458" y1="146" x2="570" y2="146" class="hair" stroke-width="1"/><line x1="458" y1="190" x2="570" y2="102" class="ink" stroke-width="1.4"/><line x1="458" y1="190" x2="570" y2="146" class="ink" stroke-width="1.4"/><rect x="14" y="114" width="40" height="24" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="34" y="130" text-anchor="middle" font-size="10.5">start</text><rect x="110" y="85" width="128" height="34" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="232" y="106" class="b" text-anchor="end">21 µs</text><text x="116" y="106" font-size="10.5">1: first</text><rect x="110" y="129" width="128" height="34" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="232" y="150" class="b" text-anchor="end">18 µs</text><text x="116" y="150" font-size="10.5">1: last</text><rect x="330" y="41" width="128" height="34" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="452" y="62" class="b" text-anchor="end">60 µs</text><text x="336" y="55" font-size="10.5">1: both</text><text x="336" y="68" font-size="10.5">2: first</text><rect x="330" y="85" width="128" height="34" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="452" y="106" class="b" text-anchor="end">49 µs</text><text x="336" y="99" font-size="10.5">1: both</text><text x="336" y="112" font-size="10.5">2: last</text><rect x="330" y="129" width="128" height="34" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="452" y="150" class="b" text-anchor="end">60 µs</text><text x="336" y="143" font-size="10.5">1: first</text><text x="336" y="156" font-size="10.5">2: first</text><rect x="330" y="173" width="128" height="34" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="452" y="194" class="b" text-anchor="end">44 µs</text><text x="336" y="187" font-size="10.5">1: last</text><text x="336" y="200" font-size="10.5">2: last</text><rect x="570" y="85" width="128" height="34" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="692" y="106" class="b" text-anchor="end">90 µs</text><text x="576" y="106" font-size="10.5">3: first</text><rect x="570" y="129" width="128" height="34" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="692" y="150" class="b" text-anchor="end">71 µs</text><text x="576" y="150" font-size="10.5">3: last</text></svg>
```

**Figure 11.2.** The states after each convolution, with the time of the cheapest way to each. A box says in which layout each tensor exists that will still be read. Light lines are ways that were forgotten.

After convolution 2 there are four ways, and all four states are different, since both tensors are still needed. After convolution 3 only its own result is needed. The eight ways fall together into two states, and six ways are forgotten.

In a residual block, at most two tensors are alive at the same time: the one on the shortcut and the one on the main path. So there are never more than a few states. For our network it was {{choice.most}} at most.

Is the result really the best? For 7 kernels with two variants each, all {{choice.tried}} combinations can be tried. The check does that and finds the same time, {{us(choice.exact, 1)}}. It also does it for a few hundred random graphs with random times.

> **Exercise.** A network has a tensor that is read by the next ten kernels and by nobody after that, and otherwise is a chain. How many states are there at most between the second and the ninth of these kernels, with two layouts? The long-lived tensor exists in one layout, the other, or both, which makes 3, and the current one in 2. So there are at most 6.

> **Exercise.** For our kernels, only 4 of these 6 can occur. Why? They read and write in the same layout. If the long-lived tensor exists only with the channels first, then all kernels so far have worked with the channels first, and so has the last one. The current tensor cannot be the other way round.

> **Try it.** In [the network sketch](lab:sketch?id=11-graph/network&reformat=1) you can choose the layout of every kernel yourself by clicking on it, with the measured times. The second network is easy. Then take the one of §11.6, and make reformats cheaper and more expensive.

## 11.5 When it gets harder

The number of states grows with the number of tensors that are alive at the same time, and with the number of layouts. With 5 layouts and 10 living tensors there would be millions. In general, the problem belongs to a class for which nobody knows a method that is always fast. In practice there are three ways out.

- **Other exact methods.** The problem can be written as a sum of costs for single choices and for pairs of neighbouring choices. There are general solvers for such sums. Anderson and Gregg used one to choose among more than 70 kernels for the layers of several networks ([Anderson and Gregg, 2017](lab:demo?id=pbqp)).
- **Fewer variants.** If a layout is worse for every kernel around, it can be left out.
- **Approximations.** One may keep only the cheapest hundred states, or solve parts of the network one after the other.

TensorRT chooses the layouts inside a network by the overall time too, and inserts reformats where they help ([NVIDIA](lab:demo?id=trtlayouts)).

## 11.6 The result

| | reformats | predicted | measured |
|---|---:|---:|---:|
| channels first everywhere | {{choice.engines.first.conversions}} | {{us(choice.engines.first.predicted, 0)}} | {{us(choice.engines.first.us, 0)}} |
| channels last everywhere | {{choice.engines.last.conversions}} | {{us(choice.engines.last.predicted, 0)}} | {{us(choice.engines.last.us, 0)}} |
| every kernel alone | {{choice.engines.alone.conversions}} | {{us(choice.engines.alone.predicted, 0)}} | {{us(choice.engines.alone.us, 0)}} |
| solved | {{choice.engines.solved.conversions}} | {{us(choice.engines.solved.predicted, 0)}} | {{us(choice.engines.solved.us, 0)}} |

There is no real difference between the last three rows. All convolutions prefer the same layout, and the first matrix product takes either, so there is nothing to weigh. The gain of this chapter comes from §11.1: the pictures are no longer converted to the other layout and back inside single kernels, and Winograd's method got a better recipe.

How do we know that no other combination is faster? If reformats were free, every kernel could have its fastest variant, and the times would add up to {{us(choice.bound, 0)}}. This is a **lower bound** for the predicted time of every combination of these kernels. The solution is predicted at {{us(choice.engines.solved.predicted, 0)}}. So there is nothing left to gain by choosing, and whoever wants a faster engine needs a new kernel. A lower bound is worth computing for this reason alone. It tells you when to stop.

There is a small surprise at the end of the network. In Chapter 4, one transpose could not be removed. It brings the channels to the end, because the matrix products after it work on one pixel at a time. In Chapter 7 it became an unusual way to read: `a[n,k,c,p]`. If the picture before it is now stored with the channels last, the read becomes `a[n,c,p,k]`, straight along the memory. The transpose is not computed any more, and it is not even visible. It has become the layout.

### Kernels that disagree

Not every network is so friendly. Many modern ones save arithmetic with a trick. A filter of 1 × 1 presses many channels into a few, and a filter of 3 × 3 makes many of them again ([Iandola et al., 2016](lab:demo?id=squeezenet)). Take three such blocks in a row, with 8 channels pressed into 4 and 32 × 32 pixels:

| | channels first | channels last |
|---|---:|---:|
| press, 1 × 1, 8 → 4 | {{us(choice.squeeze.kernels[3].variants[0].us, 1)}} | {{us(choice.squeeze.kernels[3].variants[1].us, 1)}} |
| expand, 3 × 3, 4 → 8 | {{us(choice.squeeze.kernels[4].variants[0].us, 1)}} | {{us(choice.squeeze.kernels[4].variants[1].us, 1)}} |

The two kinds want different things. With only four output channels, a kernel for channels last has a single vector of results per pixel, and it has to load every pixel by itself. A reformat takes {{us(choice.squeeze.convert[choice.squeeze.kernels[3].reads[0]], 1)}} for the 8 channels and {{us(choice.squeeze.convert[choice.squeeze.kernels[4].reads[0]], 1)}} for the 4.

| | reformats | predicted | measured |
|---|---:|---:|---:|
| channels first everywhere | {{choice.squeeze.engines.first.conversions}} | {{us(choice.squeeze.engines.first.predicted, 0)}} | {{us(choice.squeeze.engines.first.us, 0)}} |
| channels last everywhere | {{choice.squeeze.engines.last.conversions}} | {{us(choice.squeeze.engines.last.predicted, 0)}} | {{us(choice.squeeze.engines.last.us, 0)}} |
| every kernel alone | {{choice.squeeze.engines.alone.conversions}} | {{us(choice.squeeze.engines.alone.predicted, 0)}} | {{us(choice.squeeze.engines.alone.us, 0)}} |
| solved | {{choice.squeeze.engines.solved.conversions}} | {{us(choice.squeeze.engines.solved.predicted, 0)}} | {{us(choice.squeeze.engines.solved.us, 0)}} |

If every kernel gets what it wants, reformats eat up more than the gain. The solver lets the small kernels give in where that is cheaper.

## 11.7 What the sum leaves out

The predictions assume that the times of the kernels can be added. In both tables they agree with the measurements within about ten percent. That is good enough to tell the first row from the last, and not good enough to tell two combinations apart that differ by one percent. The reason is the one of §10.6: a kernel that is timed alone finds the cache as it left it, and in the engine it finds what the kernels before have left.

There is a simple precaution. Let the solver return not one but the best few combinations, build the engines, and time them as a whole. This is another small tuner, above the first. The measurement of the whole engine always has the last word.

The correctness of all this rests on one line of the test: every engine, whatever its layouts, has to give the scores of the reference interpreter. Mistakes with layouts are easy to make and, for a change, easy to find, since a picture that is read in the wrong order gives nonsense at once.

### Where the compiler stands

```text
$ minirt time pictures.onnx --chapter 11
{{stand(11)}}
```

Since Chapter 4 the network has become about {{n(progress.rows[0].us / progress.rows[7].us, 0)}} times as fast. Its scores are the same except for rounding.

## 11.8 Toward a reusable API

```js
// lib/layout.js
stored(kernel, { a: 'last', y: 'last' })   // → the same kernel,
                                           //   other layouts
directLast({ Q, D })   winogradLast(m)     // tactics for them
convert(shape, 'last')                     // → a reformat
// lib/choose.js
problemOf(kernels)          // times all variants
total(problem, chosen)      // → µs
solve(problem)              // → { us, chosen, most }
build(problem, chosen, { param, result, types })   // → run(input)
```

The kernels have become as fast as this book can make them with 32-bit numbers, the ones in which the network was trained. The next two chapters give these numbers up.

## Key points

- Kernels exist in variants for different memory layouts. Between two that disagree, a reformat has to copy the picture.
- If kernels disagree about the layout, the fastest kernel for every operation does not make the fastest engine.
- Dynamic programming keeps, for every state, only the cheapest way to reach it. A state is what the rest of the network can still notice: the layouts of the tensors that will be read again.
- For small problems, compare a clever solver with trying everything.
- A lower bound shows how much a better choice could still bring. In our network that is nothing, because all kernels agree.

## Further reading

- [Optimal DNN Primitive Selection](lab:demo?id=pbqp) states the problem of this chapter as a sum over nodes and edges and solves it exactly.
- [Optimizing CNN Model Inference on CPUs](lab:demo?id=neocpu) chooses layouts for whole networks and keeps conversions out of the inner parts.
- [Learning to Optimize Halide](lab:demo?id=halidesched) searches for schedules of a whole program with a beam.
- [TensorRT: Data Formats and Tensors](lab:demo?id=trtlayouts) lists its layouts and says who chooses them.
