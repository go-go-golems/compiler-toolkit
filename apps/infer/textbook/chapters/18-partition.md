# Models the compiler does not fully support

Our compiler can read 11 of the operators that ONNX defines. There are over two hundred, and everyone may add their own. So the day will come on which somebody brings a network with an operator that we have never heard of. At the moment the compiler answers with an error message, even if it could have handled all the rest.

This chapter does better, in two ways. First, every network runs, whatever is in it: the compiler takes the parts that it understands, and a slow library that understands everything takes the others. Then we learn how to make the slow parts disappear, one after the other. At the end the network that somebody brought runs {{n(parts.stages[0].us / parts.stages[5].us, 0)}} times as fast as with the library alone. With that the story of this network ends, in §18.8. The last section takes up a question that has been open since Chapter 2: where does a graph come from in the first place?

<!-- fig:18-partition/map -->
```svg
<svg viewBox="0 0 680 338" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="14" y="18" class="lbl mut">build phase: once, for one network and one device</text><text x="14" y="56" class="b">mine.onnx</text><line x1="84" y1="52" x2="109" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="112" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="112" y="32" width="96" height="40" fill="none" class="acc" stroke-width="2"/><text x="160" y="50" class="b acc" text-anchor="middle">read ONNX</text><text x="160" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 2</text><rect x="226" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="274" y="50" class="b" text-anchor="middle">IR</text><text x="274" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 3</text><line x1="208" y1="52" x2="223" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="340" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="388" y="50" class="b" text-anchor="middle">rewrite</text><text x="388" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 4</text><line x1="322" y1="52" x2="337" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="454" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="502" y="50" class="b" text-anchor="middle">fewer bits</text><text x="502" y="65" class="mut" text-anchor="middle" font-size="10">Chapters 12, 13</text><line x1="436" y1="52" x2="451" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="568" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="616" y="50" class="b" text-anchor="middle">fuse</text><text x="616" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 7</text><line x1="550" y1="52" x2="565" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="226" y="84" width="438" height="28" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="445" y="102" text-anchor="middle" font-size="10.5">checked after every step: verifier, interpreter, random networks (Chapter 3)</text><line x1="274" y1="72" x2="274" y2="84" class="mut dash" stroke-width="1"/><line x1="388" y1="72" x2="388" y2="84" class="mut dash" stroke-width="1"/><line x1="502" y1="72" x2="502" y2="84" class="mut dash" stroke-width="1"/><line x1="616" y1="72" x2="616" y2="84" class="mut dash" stroke-width="1"/><path d="M664,52 H672 V122 H171 V126" class="ink" stroke-width="1" fill="none"/><line x1="171" y1="122" x2="171" y2="135" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="112" y="138" width="118" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="171" y="156" class="b" text-anchor="middle">choose kernels</text><text x="171" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 10, 11</text><rect x="254" y="138" width="118" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="313" y="156" class="b" text-anchor="middle">generate code</text><text x="313" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 6, 8, 9</text><line x1="230" y1="158" x2="251" y2="158" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="396" y="138" width="118" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="455" y="156" class="b" text-anchor="middle">execution plan</text><text x="455" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 2, 14</text><line x1="372" y1="158" x2="393" y2="158" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="538" y="138" width="118" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="597" y="156" class="b" text-anchor="middle">write the file</text><text x="597" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 2, 15</text><line x1="514" y1="158" x2="535" y2="158" class="ink" stroke-width="1" marker-end="url(#ar)"/><path d="M597,178 V192 H345 V194" class="acc" stroke-width="1.4" fill="none"/><line x1="345" y1="192" x2="345" y2="211" class="acc" stroke-width="1.4" marker-end="url(#ara)"/><text x="357" y="207" class="acc b">its supported parts</text><line x1="14" y1="198" x2="330" y2="198" class="mut dash" stroke-width="1"/><line x1="450" y1="198" x2="666" y2="198" class="mut dash" stroke-width="1"/><text x="14" y="218" class="lbl mut">run phase: for every request</text><rect x="110" y="232" width="112" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="166" y="250" class="b" text-anchor="middle">queue, batches</text><text x="166" y="265" class="mut" text-anchor="middle" font-size="10">Chapter 16</text><line x1="82" y1="252" x2="107" y2="252" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="14" y="249" class="b">clients</text><text x="14" y="263" class="mut" font-size="10">[1, 1, 32, 32]</text><line x1="222" y1="252" x2="251" y2="252" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="254" y="232" width="182" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="254" y="232" width="182" height="40" fill="none" class="acc" stroke-width="2"/><text x="345" y="250" class="b acc" text-anchor="middle">runtime</text><text x="345" y="265" class="mut" text-anchor="middle" font-size="10">Chapters 2, 15, 16, 17</text><rect x="254" y="288" width="182" height="39" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="345" y="305.5" class="b" text-anchor="middle">contexts with an arena</text><text x="345" y="320.5" class="mut" text-anchor="middle" font-size="10">Chapters 14, 15</text><line x1="345" y1="272" x2="345" y2="288" class="ink" stroke-width="1"/><rect x="474" y="288" width="130" height="39" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="474" y="288" width="130" height="39" fill="none" class="acc" stroke-width="2"/><text x="539" y="305.5" class="b acc" text-anchor="middle">library</text><text x="539" y="320.5" class="mut" text-anchor="middle" font-size="10">Chapter 18</text><path d="M412,272 V280 H539 V286" class="ink" stroke-width="1" fill="none"/><line x1="436" y1="252" x2="506" y2="252" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="514" y="256">y [1, 10]</text></svg>
```

**Figure 18.0.** The map. Reading a network and running it are no longer the two simplest boxes.

## 18.1 A library that knows everything

The network recognizes digits again, but on noisy pictures: one pixel in seven has been turned black or white. Its authors had two ideas for this. The first operation replaces every pixel by the median of the nine pixels around it, that is, by the middle one in order of size. And in the middle of the network, at every pixel only the four largest of 16 channels keep their value, and the others become 0. It also contains two popular operators that our networks have not needed. *Max-pooling* keeps the largest of each 2 × 2 pixels. *Hardswish* is a function that is used in place of relu. The network has 8,882 weights and gets 352 of 360 noisy pictures right.

<!-- fig:18-partition/brought -->
```svg
<svg viewBox="0 0 671 146" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<rect x="14" y="44" width="31" height="74" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="14" y="44" width="31" height="74" fill="none" class="acc" stroke-width="1.8"/><text transform="translate(33.5,111) rotate(-90)" font-size="11" class="acc b">median</text><rect x="48" y="44" width="31" height="74" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(67.5,111) rotate(-90)" font-size="11">conv</text><rect x="82" y="44" width="31" height="74" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(101.5,111) rotate(-90)" font-size="11">add</text><rect x="116" y="44" width="31" height="74" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="116" y="44" width="31" height="74" fill="none" class="acc" stroke-width="1.8"/><text transform="translate(135.5,111) rotate(-90)" font-size="11" class="acc b">hardswish</text><rect x="150" y="44" width="31" height="74" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="150" y="44" width="31" height="74" fill="none" class="acc" stroke-width="1.8"/><text transform="translate(169.5,111) rotate(-90)" font-size="11" class="acc b">maxpool</text><rect x="184" y="44" width="31" height="74" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(203.5,111) rotate(-90)" font-size="11">conv</text><rect x="218" y="44" width="31" height="74" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(237.5,111) rotate(-90)" font-size="11">add</text><rect x="252" y="44" width="31" height="74" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="252" y="44" width="31" height="74" fill="none" class="acc" stroke-width="1.8"/><text transform="translate(271.5,111) rotate(-90)" font-size="11" class="acc b">hardswish</text><rect x="286" y="44" width="31" height="74" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(305.5,111) rotate(-90)" font-size="11">conv</text><rect x="320" y="44" width="31" height="74" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(339.5,111) rotate(-90)" font-size="11">add</text><rect x="354" y="44" width="31" height="74" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="354" y="44" width="31" height="74" fill="none" class="acc" stroke-width="1.8"/><text transform="translate(373.5,111) rotate(-90)" font-size="11" class="acc b">largest</text><rect x="388" y="44" width="31" height="74" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(407.5,111) rotate(-90)" font-size="11">add</text><rect x="422" y="44" width="31" height="74" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="422" y="44" width="31" height="74" fill="none" class="acc" stroke-width="1.8"/><text transform="translate(441.5,111) rotate(-90)" font-size="11" class="acc b">maxpool</text><rect x="456" y="44" width="31" height="74" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(475.5,111) rotate(-90)" font-size="11">conv</text><rect x="490" y="44" width="31" height="74" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(509.5,111) rotate(-90)" font-size="11">add</text><rect x="524" y="44" width="31" height="74" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(543.5,111) rotate(-90)" font-size="11">relu</text><rect x="558" y="44" width="31" height="74" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(577.5,111) rotate(-90)" font-size="11">mean</text><rect x="592" y="44" width="31" height="74" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(611.5,111) rotate(-90)" font-size="11">product</text><rect x="626" y="44" width="31" height="74" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(645.5,111) rotate(-90)" font-size="11">add</text><path d="M267.5,44 V22 H403.5 V38" class="ink" stroke-width="1" fill="none"/><line x1="403.5" y1="36" x2="403.5" y2="43" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="335.5" y="16" class="mut" text-anchor="middle">shortcut</text><line x1="45" y1="118" x2="45" y2="126" class="mut" stroke-width="1"/><text x="45" y="140" class="mut" text-anchor="middle" font-size="10">1 × 32 × 32</text><line x1="147" y1="118" x2="147" y2="126" class="mut" stroke-width="1"/><text x="147" y="140" class="mut" text-anchor="middle" font-size="10">8 × 32 × 32</text><line x1="283" y1="118" x2="283" y2="126" class="mut" stroke-width="1"/><text x="283" y="140" class="mut" text-anchor="middle" font-size="10">16 × 16 × 16</text><line x1="453" y1="118" x2="453" y2="126" class="mut" stroke-width="1"/><text x="453" y="140" class="mut" text-anchor="middle" font-size="10">16 × 8 × 8</text><line x1="589" y1="118" x2="589" y2="126" class="mut" stroke-width="1"/><text x="589" y="140" class="mut" text-anchor="middle" font-size="10">32</text><text x="657" y="140" class="mut" text-anchor="end" font-size="10">10</text></svg>
```

**Figure 18.1.** The network after the rules of Chapter 4. The red operations are unknown to our compiler. Below, the sizes of the results.

```text
$ minirt build mine.onnx
unsupported: MedianFilter
```

The authors can run their network, of course. They trained it with a library, and this library has a function for every operator in it, also for the two that they wrote themselves. We build such a library too. Most of it exists already: the plain kernels of Chapter 4. Here are the two new functions.

<!-- code:lib/library.js#library -->
```js
const LIBRARY = { ...kernels,
  // every pixel becomes the middle one of the nine around it
  median(out, a) {
    const [, , P, Q] = a.shape, x = a.data, nine = [];
    for (let o = 0; o < x.length; o++) {
      const p = Math.floor(o / Q) % P, q = o % Q;
      for (let i = -1, n = 0; i <= 1; i++)
        for (let j = -1; j <= 1; j++, n++) {
          const inside = p + i >= 0 && p + i < P && q + j >= 0 && q + j < Q;
          nine[n] = inside ? x[o + i * Q + j] : 0;
        }
      out.data[o] = nine.sort((u, v) => u - v)[4];
    }
  },
  // at every pixel, only the k largest channels keep their value
  largest(out, a, { k }) {
    const [N, C, P, Q] = a.shape, m = P * Q, x = a.data, all = [];
    for (let n = 0; n < N; n++) for (let o = 0; o < m; o++) {
      const at = (c) => (n * C + c) * m + o;
      for (let c = 0; c < C; c++) all[c] = x[at(c)];
      const least = all.sort((u, v) => v - u)[k - 1];
      for (let c = 0; c < C; c++)
        out.data[at(c)] = x[at(c)] >= least ? x[at(c)] : 0;
    }
  },
```

Running the network with it is easy. One function after the other is called, and each gets the results of earlier ones. This takes {{ms(parts.stages[0].us / 1000, 1)}} for a picture. {{pct(parts.sums.conv / parts.stages[0].us)}} of that time goes into the four convolutions, which our compiler can do {{n(parts.sums.conv / parts.convs, 0)}} times as fast.

So the compiler should do what it can, and leave the rest to the library. Giving operations back to a slower program that can do everything is called a **fallback**. In practice the library is usually PyTorch, or a processor next to the GPU. ONNX Runtime works like this from the ground up. It asks each of its compilers which operations it can take, in the order of preference, and the last in the row is a processor version that has everything ([ONNX Runtime](lab:demo?id=ortdesign)).

## 18.2 Operators that consist of others

Before we divide anything, let us look at the red boxes once more. One of them does not deserve its color. Hardswish is defined as

    y = x · clip(x + 3, 0, 6) / 6

where clip limits a number to the range from 0 to 6. This is an addition, a limit and two products. All of it can be said with operators that we have. A lower limit of 0 is a relu. An upper limit of 6 is a relu as well, if we count from 6 downwards: 6 − relu(6 − z) is never more than 6.

<!-- code:lib/decompose.js#decompose -->
```js
const decompose = tk.rules('decompose', Net)
  // x · clip(x + 3, 0, 6) / 6, and clip(z, 0, 6) = 6 − relu(6 − relu(z))
  .rule('hardswish').match('hardswish(x)')
    .to(({ x }, b) => {
      const num = (v) => b.weight({ value: scalar(v) });
      const low = b.relu(b.add(x, num(3)));
      const clipped = b.sub(num(6), b.relu(b.sub(num(6), low)));
      return b.mul(x, b.mul(clipped, num(1 / 6)));
    });
```

Such a rule is called a **decomposition**. It replaces an operator by several simpler ones, and it belongs to the rewriting rules of Chapter 4. Our compiler needs nothing else. The generator can handle the seven new operations, and fusion puts them back together:

```text
y[n,c,p,q] = a[n,c,p,q]
  * ((b[] - max(e[] - max(a[n,c,p,q] + f[], 0), 0)) * g[])
```

b and e are 6, f is 3 and g is 1/6. This kernel is even faster than the library's function. For 8 × 32 × 32 numbers, the library needs {{us(parts.swish.library, 0)}} and the generated kernel {{us(parts.swish.ways[0].us, 0)}}.

For large libraries, decompositions are indispensable. PyTorch has over 3,000 operators, if one counts every variant. Its compiler TorchInductor has rules for 433 of them, and 191 decompositions that reduce others to these. The loops that it generates in the end are made of only 54 kinds of operations ([Ansel and others](lab:demo?id=pytorch2)).

> **Careful.** A decomposition loses information. Once softmax has become an exponential function, a sum and a division, a compiler that has a very good softmax kernel must recognize it again. So the order matters: first the patterns for which there is something special, then the decompositions.

The median filter and the largest channels cannot be taken apart like this, at least not in an obvious way. They stay red, and so does max-pooling for now.

## 18.3 Dividing the graph

Now the graph has to be divided into parts. Each part belongs either to the compiler or to the library. This is called **partitioning**. The fewer parts, the better: inside a part the compiler can fuse, plan memory and choose layouts, but not across its border.

If the network were a simple chain, this would be easy. We would go through it and begin a new part wherever the side changes. With shortcuts it is less easy. The first idea that comes to mind is to put all connected operations of the compiler into one part. Let us try this with six operations, two of them for the library.

<!-- fig:18-partition/cycle -->
```svg
<svg viewBox="0 0 770 164" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<path d="M14,62 H92 V102 H214 V62 H298 V106 H430 V62 H498 V148 H14 z" class="f-fill" stroke="none"/><path d="M90,84 C114,84 94,44 114,44" class="ink" stroke-width="1" fill="none"/><line x1="112" y1="44" x2="120" y2="44" class="ink" stroke-width="1" marker-end="url(#ar)"/><path d="M90,84 C114,84 94,124 114,124" class="ink" stroke-width="1" fill="none"/><line x1="112" y1="124" x2="120" y2="124" class="ink" stroke-width="1" marker-end="url(#ar)"/><path d="M190,44 C214,44 194,84 214,84" class="ink" stroke-width="1" fill="none"/><line x1="212" y1="84" x2="220" y2="84" class="ink" stroke-width="1" marker-end="url(#ar)"/><path d="M190,124 C214,124 194,84 214,84" class="ink" stroke-width="1" fill="none"/><line x1="212" y1="84" x2="220" y2="84" class="ink" stroke-width="1" marker-end="url(#ar)"/><path d="M290,84 C314,84 294,44 314,44" class="ink" stroke-width="1" fill="none"/><line x1="312" y1="44" x2="320" y2="44" class="ink" stroke-width="1" marker-end="url(#ar)"/><path d="M390,44 C414,44 394,84 414,84" class="ink" stroke-width="1" fill="none"/><line x1="412" y1="84" x2="420" y2="84" class="ink" stroke-width="1" marker-end="url(#ar)"/><path d="M190,124 C214,124 394,84 414,84" class="ink" stroke-width="1" fill="none"/><line x1="412" y1="84" x2="420" y2="84" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="22" y="69" width="68" height="30" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="56" y="88" text-anchor="middle">a  conv</text><rect x="122" y="29" width="68" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="122" y="29" width="68" height="30" fill="none" class="acc" stroke-width="1.8"/><text x="156" y="48" class="acc" text-anchor="middle">b  largest</text><rect x="122" y="109" width="68" height="30" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="156" y="128" text-anchor="middle">c  relu</text><rect x="222" y="69" width="68" height="30" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="256" y="88" text-anchor="middle">d  add</text><rect x="322" y="29" width="68" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="322" y="29" width="68" height="30" fill="none" class="acc" stroke-width="1.8"/><text x="356" y="48" class="acc" text-anchor="middle">e  median</text><rect x="422" y="69" width="68" height="30" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="456" y="88" text-anchor="middle">f  add</text><text x="22" y="142" class="mut">one part</text><rect x="542" y="62" width="96" height="44" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="590" y="80" class="b" text-anchor="middle">a c d f</text><text x="590" y="95" class="mut" text-anchor="middle" font-size="10">compiler</text><rect x="680" y="62" width="70" height="44" class="f-paper"/><rect x="680" y="62" width="70" height="44" fill="none" class="acc" stroke-width="1.8"/><text x="715" y="80" class="b acc" text-anchor="middle">b e</text><text x="715" y="95" class="mut" text-anchor="middle" font-size="10">library</text><path d="M638,74 C650,60 664,60 674,72" class="acc" stroke-width="1.6" fill="none"/><line x1="672" y1="70" x2="678" y2="76" class="acc" stroke-width="1.6" marker-end="url(#ara)"/><path d="M680,94 C668,108 654,108 644,96" class="acc" stroke-width="1.6" fill="none"/><line x1="646" y1="98" x2="640" y2="92" class="acc" stroke-width="1.6" marker-end="url(#ara)"/><text x="646" y="136" class="acc" text-anchor="middle">each waits for the other</text></svg>
```

**Figure 18.2.** a, c, d and f belong to the compiler and are connected. If they become one part, it needs a result of the library that can only be computed after a.

This cannot run. The part of the compiler has to wait for b, and b has to wait for a, which lies in the part of the compiler. The two parts form a cycle. We know the problem from fusion (§7.4): a path that leaves a set of operations must never come back. Here it is the same with much larger pieces.

One way out is to test for cycles every time two parts are joined. There is also a simpler one. We give each operation a number, its level. On every arrow of the graph, the level may only stay the same or rise. And the levels of the library are even, those of the compiler odd.

<!-- code:lib/partition.js#levels -->
```js
// Even levels are the library, odd ones the compiler. On every path
// the level can only go up, and it does so whenever the side changes
function levels(fn, compiled, lowest = 0) {
  const level = new Map(fn.params.map((p) => [p, lowest]));
  for (const v of fn.values()) {
    if (v.is('weight') || v.is('ret')) continue;
    let l = Math.max(lowest, ...v.args.map((a) => level.get(a) ?? 0));
    if (l % 2 !== (compiled(v) ? 1 : 0)) l++;
    level.set(v, l);
  }
  return level;
}
```

An operation needs its arguments, so it cannot lie lower than the highest of them. If this level belongs to the other side, it takes the next one.

<!-- walk:18-partition/levels -->

**Walkthrough 18.1.** Levels for the graph of Figure 18.2.

All operations of a level become one part, and the parts are carried out in the order of their levels. There can be no cycle, because no arrow leads to a lower level.

And there is no division with fewer parts. Take f with level 5. It has this level because of a chain of five operations that lead to it: a, b, d, e, f. On this chain the side changes four times. Two operations of the same side with another side between them can never be in the same part, since that is the cycle again. So these five need five parts, whatever we do. (One choice is still open: whether the library begins at level 0 or at level 2. `divide` in §18.5 tries both, and keeps the one with fewer parts.)

<!-- code:lib/partition.js#parts -->
```js
// one part for each level: its operations, what it needs from others,
// and which of its results others need
function parts(fn, level) {
  const list = [], result = I.resultOf(fn);
  for (const [v, l] of level) {
    if (fn.params.includes(v)) continue;
    const p = (list[l] ??= { level: l, ops: [], ins: new Set() });
    p.ops.push(v);
    for (const a of v.args)
      if (!a.is?.('weight') && level.get(a) !== l || fn.params.includes(a))
        p.ins.add(a);
  }
  const used = new Set(list.flatMap((p) => [...p.ins]).concat(result));
  return list.filter(Boolean).map((p) => ({ ...p, ins: [...p.ins],
    outs: p.ops.filter((v) => used.has(v)) }));
}
```

For the network of Figure 18.1 the result is ten parts. If hardswish is taken apart before, eight are left.

<!-- fig:18-partition/stages -->
```svg
<svg viewBox="0 0 725 406" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="14" y="18" class="b">10 parts</text><text x="72" y="18" class="mut">four operators unknown</text><rect x="14" y="26" width="31" height="68" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="14" y="26" width="31" height="68" fill="none" class="acc" stroke-width="1.8"/><text transform="translate(33.5,87) rotate(-90)" font-size="11" class="acc b">median</text><rect x="54" y="26" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(73.5,87) rotate(-90)" font-size="11">conv</text><rect x="88" y="26" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(107.5,87) rotate(-90)" font-size="11">add</text><rect x="128" y="26" width="31" height="68" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="128" y="26" width="31" height="68" fill="none" class="acc" stroke-width="1.8"/><text transform="translate(147.5,87) rotate(-90)" font-size="11" class="acc b">hardswish</text><rect x="162" y="26" width="31" height="68" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="162" y="26" width="31" height="68" fill="none" class="acc" stroke-width="1.8"/><text transform="translate(181.5,87) rotate(-90)" font-size="11" class="acc b">maxpool</text><rect x="202" y="26" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(221.5,87) rotate(-90)" font-size="11">conv</text><rect x="236" y="26" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(255.5,87) rotate(-90)" font-size="11">add</text><rect x="276" y="26" width="31" height="68" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="276" y="26" width="31" height="68" fill="none" class="acc" stroke-width="1.8"/><text transform="translate(295.5,87) rotate(-90)" font-size="11" class="acc b">hardswish</text><rect x="316" y="26" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(335.5,87) rotate(-90)" font-size="11">conv</text><rect x="350" y="26" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(369.5,87) rotate(-90)" font-size="11">add</text><rect x="390" y="26" width="31" height="68" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="390" y="26" width="31" height="68" fill="none" class="acc" stroke-width="1.8"/><text transform="translate(409.5,87) rotate(-90)" font-size="11" class="acc b">largest</text><rect x="430" y="26" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(449.5,87) rotate(-90)" font-size="11">add</text><rect x="470" y="26" width="31" height="68" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="470" y="26" width="31" height="68" fill="none" class="acc" stroke-width="1.8"/><text transform="translate(489.5,87) rotate(-90)" font-size="11" class="acc b">maxpool</text><rect x="510" y="26" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(529.5,87) rotate(-90)" font-size="11">conv</text><rect x="544" y="26" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(563.5,87) rotate(-90)" font-size="11">add</text><rect x="578" y="26" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(597.5,87) rotate(-90)" font-size="11">relu</text><rect x="612" y="26" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(631.5,87) rotate(-90)" font-size="11">mean</text><rect x="646" y="26" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(665.5,87) rotate(-90)" font-size="11">product</text><rect x="680" y="26" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(699.5,87) rotate(-90)" font-size="11">add</text><text x="14" y="120" class="b">8 parts</text><text x="72" y="120" class="mut">hardswish taken apart</text><rect x="14" y="128" width="31" height="68" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="14" y="128" width="31" height="68" fill="none" class="acc" stroke-width="1.8"/><text transform="translate(33.5,189) rotate(-90)" font-size="11" class="acc b">median</text><rect x="54" y="128" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(73.5,189) rotate(-90)" font-size="11">conv</text><rect x="88" y="128" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(107.5,189) rotate(-90)" font-size="11">add</text><rect x="122" y="128" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(141.5,189) rotate(-90)" font-size="11">hardswish</text><rect x="162" y="128" width="31" height="68" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="162" y="128" width="31" height="68" fill="none" class="acc" stroke-width="1.8"/><text transform="translate(181.5,189) rotate(-90)" font-size="11" class="acc b">maxpool</text><rect x="202" y="128" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(221.5,189) rotate(-90)" font-size="11">conv</text><rect x="236" y="128" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(255.5,189) rotate(-90)" font-size="11">add</text><rect x="270" y="128" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(289.5,189) rotate(-90)" font-size="11">hardswish</text><rect x="304" y="128" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(323.5,189) rotate(-90)" font-size="11">conv</text><rect x="338" y="128" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(357.5,189) rotate(-90)" font-size="11">add</text><rect x="378" y="128" width="31" height="68" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="378" y="128" width="31" height="68" fill="none" class="acc" stroke-width="1.8"/><text transform="translate(397.5,189) rotate(-90)" font-size="11" class="acc b">largest</text><rect x="418" y="128" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(437.5,189) rotate(-90)" font-size="11">add</text><rect x="458" y="128" width="31" height="68" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="458" y="128" width="31" height="68" fill="none" class="acc" stroke-width="1.8"/><text transform="translate(477.5,189) rotate(-90)" font-size="11" class="acc b">maxpool</text><rect x="498" y="128" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(517.5,189) rotate(-90)" font-size="11">conv</text><rect x="532" y="128" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(551.5,189) rotate(-90)" font-size="11">add</text><rect x="566" y="128" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(585.5,189) rotate(-90)" font-size="11">relu</text><rect x="600" y="128" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(619.5,189) rotate(-90)" font-size="11">mean</text><rect x="634" y="128" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(653.5,189) rotate(-90)" font-size="11">product</text><rect x="668" y="128" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(687.5,189) rotate(-90)" font-size="11">add</text><text x="14" y="222" class="b">4 parts</text><text x="72" y="222" class="mut">a plugin for maxpool</text><rect x="14" y="230" width="31" height="68" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="14" y="230" width="31" height="68" fill="none" class="acc" stroke-width="1.8"/><text transform="translate(33.5,291) rotate(-90)" font-size="11" class="acc b">median</text><rect x="54" y="230" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(73.5,291) rotate(-90)" font-size="11">conv</text><rect x="88" y="230" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(107.5,291) rotate(-90)" font-size="11">add</text><rect x="122" y="230" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(141.5,291) rotate(-90)" font-size="11">hardswish</text><rect x="156" y="230" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(175.5,291) rotate(-90)" font-size="11">maxpool</text><rect x="190" y="230" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(209.5,291) rotate(-90)" font-size="11">conv</text><rect x="224" y="230" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(243.5,291) rotate(-90)" font-size="11">add</text><rect x="258" y="230" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(277.5,291) rotate(-90)" font-size="11">hardswish</text><rect x="292" y="230" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(311.5,291) rotate(-90)" font-size="11">conv</text><rect x="326" y="230" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(345.5,291) rotate(-90)" font-size="11">add</text><rect x="366" y="230" width="31" height="68" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="366" y="230" width="31" height="68" fill="none" class="acc" stroke-width="1.8"/><text transform="translate(385.5,291) rotate(-90)" font-size="11" class="acc b">largest</text><rect x="406" y="230" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(425.5,291) rotate(-90)" font-size="11">add</text><rect x="440" y="230" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(459.5,291) rotate(-90)" font-size="11">maxpool</text><rect x="474" y="230" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(493.5,291) rotate(-90)" font-size="11">conv</text><rect x="508" y="230" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(527.5,291) rotate(-90)" font-size="11">add</text><rect x="542" y="230" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(561.5,291) rotate(-90)" font-size="11">relu</text><rect x="576" y="230" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(595.5,291) rotate(-90)" font-size="11">mean</text><rect x="610" y="230" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(629.5,291) rotate(-90)" font-size="11">product</text><rect x="644" y="230" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(663.5,291) rotate(-90)" font-size="11">add</text><text x="14" y="324" class="b">2 parts</text><text x="72" y="324" class="mut">a formula for largest</text><rect x="14" y="332" width="31" height="68" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="14" y="332" width="31" height="68" fill="none" class="acc" stroke-width="1.8"/><text transform="translate(33.5,393) rotate(-90)" font-size="11" class="acc b">median</text><rect x="54" y="332" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(73.5,393) rotate(-90)" font-size="11">conv</text><rect x="88" y="332" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(107.5,393) rotate(-90)" font-size="11">add</text><rect x="122" y="332" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(141.5,393) rotate(-90)" font-size="11">hardswish</text><rect x="156" y="332" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(175.5,393) rotate(-90)" font-size="11">maxpool</text><rect x="190" y="332" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(209.5,393) rotate(-90)" font-size="11">conv</text><rect x="224" y="332" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(243.5,393) rotate(-90)" font-size="11">add</text><rect x="258" y="332" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(277.5,393) rotate(-90)" font-size="11">hardswish</text><rect x="292" y="332" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(311.5,393) rotate(-90)" font-size="11">conv</text><rect x="326" y="332" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(345.5,393) rotate(-90)" font-size="11">add</text><rect x="360" y="332" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(379.5,393) rotate(-90)" font-size="11">largest</text><rect x="394" y="332" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(413.5,393) rotate(-90)" font-size="11">add</text><rect x="428" y="332" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(447.5,393) rotate(-90)" font-size="11">maxpool</text><rect x="462" y="332" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(481.5,393) rotate(-90)" font-size="11">conv</text><rect x="496" y="332" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(515.5,393) rotate(-90)" font-size="11">add</text><rect x="530" y="332" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(549.5,393) rotate(-90)" font-size="11">relu</text><rect x="564" y="332" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(583.5,393) rotate(-90)" font-size="11">mean</text><rect x="598" y="332" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(617.5,393) rotate(-90)" font-size="11">product</text><rect x="632" y="332" width="31" height="68" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text transform="translate(651.5,393) rotate(-90)" font-size="11">add</text></svg>
```

**Figure 18.3.** The network, divided. Red: the library. The two last rows anticipate §18.6.

> **Try it.** [This sketch](lab:sketch?id=18-partition/levels) divides random graphs. Let it first join everything that is connected, and look for the cycles. Then use levels.

> **Exercise.** In Walkthrough 18.1, c could also lie in level 3, together with d. What would be better about it? You should find that one value less crosses a border. *Why?* The part with a would hand over one result instead of two. The levels make the number of parts as small as possible, but not the amount of data that crosses the borders. Real partitioners improve both.

## 18.4 The runtime of a divided network

A part of the compiler is a network of its own. It has inputs and outputs like any other, only that there may be several of both. `graphOf` copies the operations of a part into a new graph, and everything after that is the compiler as we know it.

One detail needs attention. A kernel that is fused with its successor has no result of its own any more. If another part needs it, it must exist. So every value that leaves a part gets an extra operation, `handover`, whose only task is to be the end of a kernel.

The runtime goes through the parts, and keeps a table of the values that are passed between them.

<!-- code:lib/partition.js#run -->
```js
// the runtime of a divided network: one part after the other, and a
// table of the values that pass between them
function build(fn, { compiled = supported, least, library, choose } = {}) {
  const types = I.verify(fn), shapes = (v) => types.get(v);
  const list = divide(fn, compiled, least).map((p) => (p.level % 2
    ? compilePart(p, shapes, { choose })
    : libraryPart(p, shapes, library)));
  const [input] = fn.params, result = I.resultOf(fn);
  const run = (data) => {
    const values = new Map([[input, { shape: types.get(input), data }]]);
    for (const p of list) p.run(values);
    return values.get(result).data;
  };
  return Object.assign(run, { parts: list });
}
```

And the network runs, with the same 352 right answers. Instead of {{ms(parts.stages[0].us / 1000, 1)}} it takes {{ms(parts.stages[1].us / 1000, 2)}}, and with hardswish taken apart {{ms(parts.stages[2].us / 1000, 2)}}. We have not written a single new kernel.

## 18.5 What a division costs

What does it cost if one operator is missing? We can find out with the picture network, which our compiler supports completely. We forbid it one kind of operator at a time and leave that to the library.

| missing | parts | share of the arithmetic compiled | one request |
|---|---:|---:|---:|
| nothing | {{parts.without[0].parts}} | 100 % | {{us(parts.without[0].us, 0)}} |
| average | {{parts.without[1].parts}} | {{n(100 * parts.without[1].share, 1)}} % | {{us(parts.without[1].us, 0)}} |
| relu | {{parts.without[3].parts}} | {{n(100 * parts.without[3].share, 1)}} % | {{us(parts.without[3].us, 0)}} |
| addition | {{parts.without[2].parts}} | {{n(100 * parts.without[2].share, 1)}} % | {{us(parts.without[2].us, 0)}} |
| convolution | {{parts.without[4].parts}} | {{n(100 * parts.without[4].share, 1)}} % | {{ms(parts.without[4].us / 1000, 0)}} |

(The first row is slower than the {{us(progress.rows[7].us, 0)}} of Chapter 11, because the parts of a divided network are built without common layouts. A tensor that goes to the library must have the usual order. The other rows are built in the same way, so they can be compared.)

Without relu, 99 % of the arithmetic is still compiled. Nevertheless the network takes about twice as long. Every relu now needs a pass over memory of its own, which fusion had saved. The library computes it with a plain loop. And at every border the data is copied, from the memory of the engine to that of the library and back. The share of supported operations says little. What matters is where the others stand.

On a GPU the borders are more expensive still. If the library works on the processor, then at every border the GPU's queue runs empty, and the data travels over the slow connection between the two. If the library runs on the same GPU, the data can stay where it is, and only the fusion is lost.

A very small part of the compiler is therefore not worth it. If it consists of a single addition between two operations of the library, the library should do that as well, and three parts become one.

<!-- code:lib/partition.js#divide -->
```js
// the library may begin below the compiler (at 0) or above it (at 2)
const fewest = (fn, compiled) => [0, 1]
  .map((lowest) => parts(fn, levels(fn, compiled, lowest)))
  .reduce((a, b) => (b.length < a.length ? b : a));
// parts of the compiler with fewer than `least` operations are not
// worth it: they go to the library, which may join its neighbours
function divide(fn, compiled, least = 1) {
  const list = fewest(fn, compiled);
  const small = new Set(list.filter((p) => p.level % 2
    && p.ops.length < least).flatMap((p) => p.ops));
  return small.size === 0 ? list
    : fewest(fn, (v) => compiled(v) && !small.has(v));
}
```

Torch-TensorRT, which divides the graphs of PyTorch between TensorRT and PyTorch, has the same limit. By default a part with fewer than five operations goes back to PyTorch ([Torch-TensorRT](lab:demo?id=torchtrtparts)).

> **Try it.** [Divide a network](lab:play?id=parts) lets you decide what the compiler may do, for both networks, and shows the parts and the time.

## 18.6 Teaching the compiler an operator

For which of the red operators is it worth doing more? The time says it.

<!-- fig:18-partition/time -->
```svg
<svg viewBox="0 0 660 198" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<line x1="156" y1="14" x2="156" y2="188" class="hair" stroke-width="1"/><text x="156" y="204" class="mut" text-anchor="middle" font-size="10">0 µs</text><line x1="241.5" y1="14" x2="241.5" y2="188" class="hair" stroke-width="1"/><text x="241.5" y="204" class="mut" text-anchor="middle" font-size="10">200 µs</text><line x1="326.9" y1="14" x2="326.9" y2="188" class="hair" stroke-width="1"/><text x="326.9" y="204" class="mut" text-anchor="middle" font-size="10">400 µs</text><line x1="412.4" y1="14" x2="412.4" y2="188" class="hair" stroke-width="1"/><text x="412.4" y="204" class="mut" text-anchor="middle" font-size="10">600 µs</text><line x1="497.8" y1="14" x2="497.8" y2="188" class="hair" stroke-width="1"/><text x="497.8" y="204" class="mut" text-anchor="middle" font-size="10">800 µs</text><line x1="583.3" y1="14" x2="583.3" y2="188" class="hair" stroke-width="1"/><text x="583.3" y="204" class="mut" text-anchor="middle" font-size="10">1000 µs</text><rect x="156" y="22" width="94.7" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="203.4" y="36" text-anchor="middle">compiled</text><rect x="250.7" y="22" width="192.6" height="20" class="f-acc" stroke="currentColor" stroke-width="0.8"/><text x="347" y="36" class="f-paper" text-anchor="middle">median</text><rect x="443.3" y="22" width="141.1" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="513.9" y="36" text-anchor="middle">largest</text><rect x="584.4" y="22" width="16.8" height="20" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="146" y="36" text-anchor="end">divided</text><text x="607.3" y="36" class="mut">1042</text><rect x="156" y="56" width="69.3" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="190.6" y="70" text-anchor="middle">compiled</text><rect x="225.3" y="56" width="192.6" height="20" class="f-acc" stroke="currentColor" stroke-width="0.8"/><text x="321.6" y="70" class="f-paper" text-anchor="middle">median</text><rect x="417.9" y="56" width="141.1" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="488.4" y="70" text-anchor="middle">largest</text><rect x="559" y="56" width="5.9" height="20" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="146" y="70" text-anchor="end">hardswish taken apart</text><text x="570.8" y="70" class="mut">957</text><rect x="156" y="90" width="63.7" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="187.9" y="104" text-anchor="middle">compiled</text><rect x="219.7" y="90" width="192.6" height="20" class="f-acc" stroke="currentColor" stroke-width="0.8"/><text x="316" y="104" class="f-paper" text-anchor="middle">median</text><rect x="412.3" y="90" width="141.1" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="482.9" y="104" text-anchor="middle">largest</text><text x="146" y="104" text-anchor="end">a plugin for maxpool</text><text x="559.4" y="104" class="mut">930</text><rect x="156" y="124" width="59.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="185.7" y="138" text-anchor="middle">compiled</text><rect x="215.5" y="124" width="192.6" height="20" class="f-acc" stroke="currentColor" stroke-width="0.8"/><text x="311.8" y="138" class="f-paper" text-anchor="middle">median</text><text x="146" y="138" text-anchor="end">a formula for largest</text><text x="414.1" y="138" class="mut">590</text><rect x="156" y="158" width="56.7" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="184.3" y="172" text-anchor="middle">compiled</text><rect x="212.7" y="158" width="4.6" height="20" class="f-acc" stroke="currentColor" stroke-width="0.8"/><text x="146" y="172" text-anchor="end">median by hand</text><text x="223.3" y="172" class="mut">143</text></svg>
```

**Figure 18.4.** Where the time of one request goes. The library alone would be a bar of {{ms(parts.stages[0].us / 1000, 1)}}.

The compiled part is already small. If it took no time at all, the request would still need the {{us(parts.sums.median + parts.sums.largest + parts.sums.maxpool, 0)}} of the library. This limit has a name, **Amdahl's law**: whoever makes one part of a program faster can never save more than the time of this part. So the red bars are next. Max-pooling is hardly visible, but it divides the network at two places. The median and the largest channels are what takes the time.

Let us begin with the easy one. What must the compiler know about max-pooling in order to treat it like its own operators? Only what it knows about those: the shape of the result, the meaning for the interpreter, and the line of index notation. An operator that is added from outside, in this way, is called a **plugin**.

<!-- code:lib/plugin.js#plugin -->
```js
// a new operator: its type rule and its meaning go to the IR, its line
// of index notation to the generator, its tactics to the tuner
function plugin({ kind, type, meaning, line, tactics = [] }) {
  I.TYPE[kind] = type;
  I.MEANING[kind] = meaning;
  N.MORE[kind] = typeof line === 'string' ? () => line
    : (args, y, attrs) => line(attrs.k);
  PLUGINS.set(kind, { line, tactics });
}
```

For max-pooling the line has four reads and three times `max`:

<!-- code:lib/plugin.js#maxpool -->
```js
// of each square of 2 × 2 pixels, only the largest one is kept
const MAXPOOL = {
  kind: 'maxpool',
  type: ([[n, c, p, q]]) => [n, c, p / 2, q / 2],
  meaning: ([a]) => I.fill(MAXPOOL.type([a.shape]), ([n, c, p, q]) =>
    Math.max(...[[0, 0], [0, 1], [1, 0], [1, 1]].map(([i, j]) =>
      I.at(a, [n, c, 2 * p + i, 2 * q + j])))),
  line: 'y[n,c,p,q] = max(max(a[n,c,2*p,2*q], a[n,c,2*p,2*q+1]), '
    + 'max(a[n,c,2*p+1,2*q], a[n,c,2*p+1,2*q+1]))',
  tactics: [{ name: 'maxpool by hand', sizes: [{}],
    make: () => (kernel) => (kernel.of[0].is('maxpool')
      && kernel.of.length === 1 && kernel.shapes.a[3] % 8 === 0
      ? { parts: [{ key: `maxpool ${kernel.shapes.a}`,
          wasm: () => poolRows(kernel.shapes.a), args: ['y', 'a'],
          writes: 'y', text: kernel.text }] } : null) }],
};
```

From this line everything else follows. The generator makes a kernel, the tuner tries its tactics, and fusion puts the hardswish before it into the same kernel. The network has only four parts left.

The last entry of the plugin is optional. It is a tactic with a kernel written by hand, for a case in which the generated code is not good enough. (The kernel, `poolRows`, loads eight neighbors at once and compares the even columns with the odd ones. It is in `lib/plugin.js`.) It does not simply replace the generated kernels. It competes with them, like every tactic since Chapter 10, and says itself where it can be used: only if nothing was fused, and only for rows of a multiple of 8. For 16 × 16 × 16 numbers it takes {{us(parts.pool.ways[0].us, 1)}}, the best generated kernel {{us(parts.pool.ways[1].us, 1)}}, and the library {{us(parts.pool.library, 1)}}.

TensorRT's plugins work in the same way. A plugin says how large its results are, which types and layouts it accepts, and offers a function that starts its kernel on the GPU ([NVIDIA](lab:demo?id=trtplugins)). It may offer several variants, and TensorRT times them all and keeps the fastest ([NVIDIA](lab:demo?id=trtplugtactics)). There is one great difference. TensorRT gets a finished kernel, not a line of index notation. It cannot look inside. Such a kernel is called **opaque**: it can be started, timed and given memory, but nothing can be fused into it.

## 18.7 The last two

The function for the largest channels sorts 16 numbers at every pixel. Is there a line of index notation for this? Sorting is out of the question. But a different question leads to the goal: when does a channel keep its value? If fewer than four others are larger. And counting is a sum.

<!-- code:lib/plugin.js#largest -->
```js
// a channel stays if fewer than k others are larger. Whether one is
// larger: the difference times a huge number, but no more than 1
const LARGEST = {
  kind: 'largest',
  type: ([a]) => a,
  meaning: I.MEANING.largest,
  line: (k) => `y[n,c,p,q] = a[n,c,p,q] * min(1, max(0, ${k} - `
    + 'sum(d) min(1, 1e30 * max(0, a[n,d,p,q] - a[n,c,p,q]))))',
};
```

The difference of two channels, if it is positive, is multiplied by a huge number, and limited to 1. The result is 1 if the other channel is larger and 0 otherwise. The sum counts these. Then 4 minus the count, limited to the range from 0 to 1, says whether the value stays.

It looks wasteful. For every number, 16 others are read, while a clever program could find the fourth largest with far fewer comparisons. But this formula has no branch, so it can be computed for 16 pixels at once. The tuner finds a kernel of {{us(parts.largest, 0)}}, and that includes the addition that follows, which was fused into it. The library needed {{us(parts.sums.largest, 0)}} for the largest channels alone.

The median remains. For the compiler it is the first operation of the network, so it does no harm there: two parts, one border. It does not have to be taught to the compiler. It is enough to make the library's function fast. The library's version sorts nine numbers with a general sorting function. For exactly nine numbers there is a fixed list of 19 exchanges which brings the middle one to its place, whatever the numbers are.

<!-- code:lib/median.js#exchanges -->
```js
// after an exchange [i, j], i holds the smaller and j the larger of the
// two. After these 19, the middle one of the nine stands at place 4
const EXCHANGES = [[1, 2], [4, 5], [7, 8], [0, 1], [3, 4], [6, 7], [1, 2],
  [4, 5], [7, 8], [0, 3], [5, 8], [4, 7], [3, 6], [1, 4], [2, 5], [4, 7],
  [4, 2], [6, 4], [4, 2]];
```

<!-- fig:18-partition/exchanges -->
```svg
<svg viewBox="0 0 744 204" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<line x1="60" y1="24" x2="624" y2="24" class="mut" stroke-width="0.8"/><text x="48" y="28" text-anchor="end">3</text><text x="26" y="28" class="mut" text-anchor="end" font-size="9.5">0</text><line x1="60" y1="44" x2="624" y2="44" class="mut" stroke-width="0.8"/><text x="48" y="48" text-anchor="end">8</text><text x="26" y="48" class="mut" text-anchor="end" font-size="9.5">1</text><line x1="60" y1="64" x2="624" y2="64" class="mut" stroke-width="0.8"/><text x="48" y="68" text-anchor="end">1</text><text x="26" y="68" class="mut" text-anchor="end" font-size="9.5">2</text><line x1="60" y1="84" x2="624" y2="84" class="mut" stroke-width="0.8"/><text x="48" y="88" text-anchor="end">6</text><text x="26" y="88" class="mut" text-anchor="end" font-size="9.5">3</text><line x1="60" y1="104" x2="624" y2="104" class="ink" stroke-width="1.4"/><text x="48" y="108" text-anchor="end">0</text><text x="26" y="108" class="mut" text-anchor="end" font-size="9.5">4</text><line x1="60" y1="124" x2="624" y2="124" class="mut" stroke-width="0.8"/><text x="48" y="128" text-anchor="end">7</text><text x="26" y="128" class="mut" text-anchor="end" font-size="9.5">5</text><line x1="60" y1="144" x2="624" y2="144" class="mut" stroke-width="0.8"/><text x="48" y="148" text-anchor="end">2</text><text x="26" y="148" class="mut" text-anchor="end" font-size="9.5">6</text><line x1="60" y1="164" x2="624" y2="164" class="mut" stroke-width="0.8"/><text x="48" y="168" text-anchor="end">9</text><text x="26" y="168" class="mut" text-anchor="end" font-size="9.5">7</text><line x1="60" y1="184" x2="624" y2="184" class="mut" stroke-width="0.8"/><text x="48" y="188" text-anchor="end">4</text><text x="26" y="188" class="mut" text-anchor="end" font-size="9.5">8</text><line x1="86" y1="44" x2="86" y2="63" class="ink" stroke-width="1.6" marker-end="url(#ar)"/><circle cx="86" cy="44" r="2.4" class="f-ink"/><line x1="86" y1="104" x2="86" y2="123" class="ink" stroke-width="1.6" marker-end="url(#ar)"/><circle cx="86" cy="104" r="2.4" class="f-ink"/><line x1="86" y1="164" x2="86" y2="183" class="ink" stroke-width="1.6" marker-end="url(#ar)"/><circle cx="86" cy="164" r="2.4" class="f-ink"/><line x1="130" y1="24" x2="130" y2="43" class="ink" stroke-width="1.6" marker-end="url(#ar)"/><circle cx="130" cy="24" r="2.4" class="f-ink"/><line x1="130" y1="84" x2="130" y2="103" class="ink" stroke-width="1.6" marker-end="url(#ar)"/><circle cx="130" cy="84" r="2.4" class="f-ink"/><line x1="130" y1="144" x2="130" y2="163" class="ink" stroke-width="1.6" marker-end="url(#ar)"/><circle cx="130" cy="144" r="2.4" class="f-ink"/><line x1="174" y1="44" x2="174" y2="63" class="ink" stroke-width="1.6" marker-end="url(#ar)"/><circle cx="174" cy="44" r="2.4" class="f-ink"/><line x1="174" y1="104" x2="174" y2="123" class="ink" stroke-width="1.6" marker-end="url(#ar)"/><circle cx="174" cy="104" r="2.4" class="f-ink"/><line x1="174" y1="164" x2="174" y2="183" class="ink" stroke-width="1.6" marker-end="url(#ar)"/><circle cx="174" cy="164" r="2.4" class="f-ink"/><line x1="218" y1="24" x2="218" y2="83" class="ink" stroke-width="1.6" marker-end="url(#ar)"/><circle cx="218" cy="24" r="2.4" class="f-ink"/><line x1="218" y1="124" x2="218" y2="183" class="ink" stroke-width="1.6" marker-end="url(#ar)"/><circle cx="218" cy="124" r="2.4" class="f-ink"/><line x1="262" y1="104" x2="262" y2="163" class="ink" stroke-width="1.6" marker-end="url(#ar)"/><circle cx="262" cy="104" r="2.4" class="f-ink"/><line x1="306" y1="84" x2="306" y2="143" class="ink" stroke-width="1.6" marker-end="url(#ar)"/><circle cx="306" cy="84" r="2.4" class="f-ink"/><line x1="350" y1="44" x2="350" y2="103" class="ink" stroke-width="1.6" marker-end="url(#ar)"/><circle cx="350" cy="44" r="2.4" class="f-ink"/><line x1="394" y1="64" x2="394" y2="123" class="ink" stroke-width="1.6" marker-end="url(#ar)"/><circle cx="394" cy="64" r="2.4" class="f-ink"/><line x1="438" y1="104" x2="438" y2="163" class="ink" stroke-width="1.6" marker-end="url(#ar)"/><circle cx="438" cy="104" r="2.4" class="f-ink"/><line x1="482" y1="104" x2="482" y2="65" class="ink" stroke-width="1.6" marker-end="url(#ar)"/><circle cx="482" cy="104" r="2.4" class="f-ink"/><line x1="526" y1="144" x2="526" y2="105" class="ink" stroke-width="1.6" marker-end="url(#ar)"/><circle cx="526" cy="144" r="2.4" class="f-ink"/><line x1="570" y1="104" x2="570" y2="65" class="ink" stroke-width="1.6" marker-end="url(#ar)"/><circle cx="570" cy="104" r="2.4" class="f-ink"/><text x="632" y="108" class="acc b">4</text><text x="648" y="108" class="acc">the middle one</text></svg>
```

**Figure 18.5.** The nine numbers go from left to right. Each arrow compares two lines and moves the larger number to its tip. In the end the median is on line 4. The other lines are not completely sorted.

Again there is no branch, and minimum and maximum exist as vector instructions. So four pixels go through the list at the same time.

How can one be sure that such a list is right? There are 362,880 orders of nine numbers. It is enough to try 512 cases. If a list of exchanges works for all inputs that consist only of zeros and ones, it works for all inputs. The reason is simple. Take any nine numbers and a limit, and replace every number above the limit by 1 and the others by 0. Exchanging before or after this replacement gives the same. If the list ever brought a wrong number to line 4, a limit between the wrong and the right one would show the mistake with zeros and ones.

> **Try it.** [This sketch](lab:sketch?id=18-partition/exchanges) runs the list step by step. Leave out one of the exchanges and see how many of the 512 cases go wrong. Can any of them be left out?

With this function the median takes {{us(parts.median, 0)}} instead of {{us(parts.sums.median, 0)}}. The request is down to {{us(parts.stages[5].us, 0)}}.

There are five ways to deal with an operator that is not supported, then: leave it to the library, take it apart, give it to the compiler as a plugin, write a faster function for the library, or change the network so that the operator is not needed. The guide of Torch-TensorRT advises to begin with the first: a few operations of PyTorch inside a large part of TensorRT usually do not matter ([Torch-TensorRT](lab:demo?id=torchtrtops)). Measure first.

## 18.8 Where the compiler stands

The picture network has not changed. The table shows the other one, which could not be run at all before.

```text
$ minirt time mine.onnx
{{standMine()}}
```

The first step brought most, and it needed no knowledge about the network. The compiler took what it could. The number of parts then went from ten to two. In this network that alone did not help much, since library and compiler share the same memory. The rest was won by looking at the two slowest functions.

## 18.9 From a program to a graph

For us a network has always been a file with a graph in it. In Chapter 2 we read the first one, and did not ask who had written it. Somebody made this file from a program. For a user of a compiler this is often the hardest part, and what goes wrong there cannot be repaired later. So this last section leaves `mine.onnx` and looks at what comes before our compiler begins.

A model in PyTorch is not a graph but a function in Python, which calls a library. Here is one for our library: the digit network of Chapter 1, with an addition. It learned light digits on a dark ground. If a picture is light on the whole, it is probably the other way round, and is inverted first.

<!-- code:lib/flip.js#flip -->
```js
// the network has learned light digits on a dark ground. A picture
// that is light on the whole is turned around first
function digits(lib, x) {
  if (lib.more(lib.mean(x, { axes: [1] }), 0.5)) x = lib.sub(1, x);
  const h = lib.relu(lib.add(lib.matmul(x, W1), b1));
  return lib.add(lib.matmul(h, W2), b2);
}
```

How do we get a graph from this? We do not have to read the program. We can call it with another library. The function does not know what `lib.matmul` does. It passes on what it gets. So we give it a library whose functions compute nothing, but write down that they were called.

<!-- code:lib/capture.js#libraries -->
```js
// the usual library: every function computes
const compute = { more: (t, limit) => t.data[0] > limit };
for (const op of OPS)
  compute[op] = (...list) => {
    const [args, attrs] = apart(list);
    return MEANING[op](args.map(known), attrs);
  };
// the same functions, but each one adds an operation to a graph
function recording(b) {
  const lib = { more: compute.more };
  const input = (a) => (a instanceof Recorded ? a
    : new Recorded(b.weight({ value: known(a) }), known(a).shape, known(a)));
  for (const op of OPS)
    lib[op] = (...list) => {
      const [args, attrs] = apart(list), all = args.map(input);
      const v = b[op](...all.map((a) => a.v), attrs);
      const numbers = all.every((a) => a.numbers)
        ? MEANING[op](all.map((a) => a.numbers), attrs) : null;
      return new Recorded(v, TYPE[op](all.map((a) => a.shape), attrs),
        numbers);
    };
  return lib;
}
```

Obtaining a graph in this way is called **graph capture**. (The captured graph of Chapter 16 was a recording of orders for the GPU. The principle is the same, one level lower.) Every program that only calls the library can be captured like this, no matter how it is written: with loops, with functions, with classes. The loops are gone afterwards, and the graph contains every pass one by one.

But this program asks a question. `lib.more` wants to know whether the average is above 0.5. During recording there is no average, because there are no numbers.

```text
Error: there are no numbers while a graph is recorded
```

The simplest remedy is to record with an example. The numbers of the example are carried along, and questions are answered with them. The error disappears, and a much worse one comes instead:

| recorded with | right, light on dark | right, dark on light |
|---|---:|---:|
| the program itself | 347 | 347 |
| a light digit on dark ground | 347 | 1 |
| a dark digit on light ground | 1 | 347 |

The graph contains only the path that the example has taken. The question itself is gone. It was asked once, and the answer has become part of the graph. Nothing reports an error. Only one picture of 360 is right, and who tests with pictures like the example will never notice.

PyTorch's old function `torch.jit.trace` behaves in this way. The newer `torch.compile` therefore remembers under which conditions a graph is valid. Such a condition is called a **guard**, and it is checked at every call. If it does not hold, the program is recorded again, and there are two versions.

<!-- code:lib/capture.js#capture -->
```js
// f as a list of versions. The first one whose questions get the same
// answers for x is run. If there is none, a new one is recorded
function capture(f, build) {
  const versions = [];
  const fits = (v, x) => `${v.shape}` === `${x.shape}` && v.guards.every(
    (g) => g.run(x.data)[0] > g.limit === g.answer);
  return Object.assign((x) => {
    let v = versions.find((w) => fits(w, x));
    if (!v) versions.push(v = version(f, x, build));
    return v.run(x.data);
  }, { versions });
}
```

<!-- fig:18-partition/versions -->
```svg
<svg viewBox="0 0 740 164" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="14" y="88" class="b">x</text><line x1="24" y1="84" x2="44" y2="84" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="46" y="71" width="62" height="26" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="77" y="88" text-anchor="middle">mean</text><line x1="108" y1="84" x2="128" y2="84" class="ink" stroke-width="1" marker-end="url(#ar)"/><path d="M176,56 L224,84 L176,112 L128,84 z" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="176" y="88" text-anchor="middle">&gt; 0.5 ?</text><path d="M176,56 V37 H322" class="ink" stroke-width="1" fill="none"/><line x1="316" y1="37" x2="327" y2="37" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="186" y="31" class="mut">no: version 1</text><path d="M176,112 V131 H322" class="ink" stroke-width="1" fill="none"/><line x1="316" y1="131" x2="327" y2="131" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="186" y="148" class="mut">yes: version 2</text><rect x="330" y="24" width="52.4" height="26" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="356.2" y="41" text-anchor="middle">matmul</text><rect x="394.4" y="24" width="33.2" height="26" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="411" y="41" text-anchor="middle">add</text><line x1="382.4" y1="37" x2="393.4" y2="37" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="439.6" y="24" width="39.6" height="26" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="459.4" y="41" text-anchor="middle">relu</text><line x1="427.6" y1="37" x2="438.6" y2="37" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="491.2" y="24" width="52.4" height="26" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="517.4" y="41" text-anchor="middle">matmul</text><line x1="479.2" y1="37" x2="490.2" y2="37" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="555.6" y="24" width="33.2" height="26" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="572.2" y="41" text-anchor="middle">add</text><line x1="543.6" y1="37" x2="554.6" y2="37" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="330" y="118" width="46" height="26" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="353" y="135" text-anchor="middle">1 − x</text><rect x="330" y="118" width="46" height="26" fill="none" class="acc" stroke-width="1.8"/><rect x="388" y="118" width="52.4" height="26" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="414.2" y="135" text-anchor="middle">matmul</text><line x1="376" y1="131" x2="387" y2="131" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="452.4" y="118" width="33.2" height="26" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="469" y="135" text-anchor="middle">add</text><line x1="440.4" y1="131" x2="451.4" y2="131" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="497.6" y="118" width="39.6" height="26" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="517.4" y="135" text-anchor="middle">relu</text><line x1="485.6" y1="131" x2="496.6" y2="131" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="549.2" y="118" width="52.4" height="26" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="575.4" y="135" text-anchor="middle">matmul</text><line x1="537.2" y1="131" x2="548.2" y2="131" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="613.6" y="118" width="33.2" height="26" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="630.2" y="135" text-anchor="middle">add</text><line x1="601.6" y1="131" x2="612.6" y2="131" class="ink" stroke-width="1" marker-end="url(#ar)"/></svg>
```

**Figure 18.6.** The function after two calls. The question is a small graph of its own, and it is computed first.

Now both columns of the table have 347, with two versions of which each is compiled. The shape of the input is a guard too. A function that has seen only pictures with [1, 64] is recorded again for [8, 64], and a loop over the requests in it would have the right number of passes both times.

Our `capture` asks all questions first and computes what they need once more in the graph. If a question comes late in a network, this would be far too expensive. PyTorch cuts the program at such a place instead. The graph up to there is compiled and run, the question is answered by Python with the real number, and after it a new graph begins. This is a **graph break** ([Ansel and others](lab:demo?id=pytorch2)). For the compiler it is the same as an operator that it does not know: a border between two parts, with all its costs.

How often does it work? The authors tried 80 models from a collection of real programs. PyTorch's older compiler, TorchScript, could capture 45 % of them. The new method captured 93 %, and 70 % of these without a single break.

> **Try it.** [Capture a function](lab:play?id=capture) records what you write, in all three ways, and compares the graph with the program on 360 pictures.

> **Exercise.** A function computes `x = lib.mul(x, 1 / x.shape[0])`. It is recorded with a batch of 4. What happens with a batch of 8, with a guard on the shape and without? You should get a second version in one case, and a result that is twice as large as it should be in the other. *Why?* The number 1/4 is a weight in the graph. With the guard, the function is recorded again. And with a named dimension from Chapter 17, `x.shape[0]` is not a number at all but the letter T, and the graph would contain a division by T.

## 18.10 Toward a reusable API

```js
// lib/partition.js: a graph, two sides
supported(value)                    // → can the compiler do this?
levels(fn, compiled)                // → value → level
divide(fn, compiled, least)         // → [{ level, ops, ins, outs }]
build(fn, { compiled, least, library, choose })   // → (data) → result
// lib/decompose.js
decompose                           // a pass: known operators only
// lib/plugin.js
plugin({ kind, type, meaning, line, tactics })
choose(kernel)                      // tuned if a plugin is in it
// lib/capture.js: a program is (lib, x) → y
record(program, { shape })          // questions are errors
record(program, example)            // questions are answered once
capture(program, build)             // versions with guards
```

## Key points

- A compiler that gives unknown operations back to a complete library can run every network. The library is slow, but it is only used where nothing else is possible.
- Decompositions reduce many operators to few. They come after the patterns for which a special kernel exists.
- Levels that never fall along an arrow divide a graph without cycles, and with as few parts as possible.
- The share of supported operations says little about the speed. A small operation in many places costs more than a large one in a single place.
- A plugin that gives a formula can be fused and tuned. A plugin that gives a finished kernel can only be started.
- Capturing runs the program with a library that writes down. What the program decides by looking at numbers must be guarded, or it is frozen.

## Further reading

- [PyTorch 2](lab:demo?id=pytorch2) describes graph capture for Python: guards, graph breaks, decompositions, and how often each works.
- [Torch-TensorRT: Partitioning Phase](lab:demo?id=torchtrtparts) compares two ways to divide a graph, one fast and one that finds the fewest parts.
- [Torch-TensorRT: Handling Unsupported Operators](lab:demo?id=torchtrtops) is a guide to these ways, in the order in which to try them.
- [TensorRT: Adding Custom Layers](lab:demo?id=trtplugins) shows what a plugin has to tell, with a complete example.
- [ONNX Runtime Architecture](lab:demo?id=ortdesign) explains how several compilers share one graph.
