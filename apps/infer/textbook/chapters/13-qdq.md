# Compiling quantized graphs

The network now says where it loses precision. But everything it computes, it still computes with 32-bit numbers. Every quantize divides, rounds and multiplies, and the next operation starts from a real number again. This costs time and brings nothing.

In this chapter the detour disappears. Convolutions and matrix products will add up products of 8-bit whole numbers. We do not write a new compiler for that. The kernels follow from the graph by the fusion of Chapter 7, once two rules of algebra are added. The new part is at the very bottom: an instruction that multiplies eight pairs of small numbers at once.

One thing in advance. On the processor of this book, 8 bits will save a lot of memory, and they will not beat the best engine of Chapter 11. On machines with other instructions they do, by far. §13.5 shows what it depends on.

<!-- fig:13-qdq/map -->
```svg
<svg viewBox="0 0 680 264" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="14" y="18" class="lbl mut">build phase: once, for one network and one device</text><text x="14" y="56" class="b">pictures.onnx</text><line x1="94" y1="52" x2="109" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="112" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="160" y="50" class="b" text-anchor="middle">read ONNX</text><text x="160" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 2</text><rect x="226" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="274" y="50" class="b" text-anchor="middle">IR</text><text x="274" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 3</text><line x1="208" y1="52" x2="223" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="340" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="388" y="50" class="b" text-anchor="middle">rewrite</text><text x="388" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 4</text><line x1="322" y1="52" x2="337" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="454" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="454" y="32" width="96" height="40" fill="none" class="acc" stroke-width="2"/><text x="502" y="50" class="b acc" text-anchor="middle">fewer bits</text><text x="502" y="65" class="mut" text-anchor="middle" font-size="10">Chapters 12, 13</text><line x1="436" y1="52" x2="451" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="568" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="616" y="50" class="b" text-anchor="middle">fuse</text><text x="616" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 7</text><line x1="550" y1="52" x2="565" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="226" y="84" width="438" height="28" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="445" y="102" text-anchor="middle" font-size="10.5">checked after every step: verifier, interpreter, random networks (Chapter 3)</text><line x1="274" y1="72" x2="274" y2="84" class="mut dash" stroke-width="1"/><line x1="388" y1="72" x2="388" y2="84" class="mut dash" stroke-width="1"/><line x1="502" y1="72" x2="502" y2="84" class="mut dash" stroke-width="1"/><line x1="616" y1="72" x2="616" y2="84" class="mut dash" stroke-width="1"/><path d="M664,52 H672 V122 H171 V126" class="ink" stroke-width="1" fill="none"/><line x1="171" y1="122" x2="171" y2="135" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="112" y="138" width="118" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="171" y="156" class="b" text-anchor="middle">choose kernels</text><text x="171" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 10, 11</text><rect x="254" y="138" width="118" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="254" y="138" width="118" height="40" fill="none" class="acc" stroke-width="2"/><text x="313" y="156" class="b acc" text-anchor="middle">generate code</text><text x="313" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 6, 8, 9</text><line x1="230" y1="158" x2="251" y2="158" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="396" y="138" width="118" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="455" y="156" class="b" text-anchor="middle">execution plan</text><text x="455" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 2, 14</text><line x1="372" y1="158" x2="393" y2="158" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="538" y="138" width="118" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="597" y="156" class="b" text-anchor="middle">write the file</text><text x="597" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 2, 15</text><line x1="514" y1="158" x2="535" y2="158" class="ink" stroke-width="1" marker-end="url(#ar)"/><path d="M597,178 V192 H345 V194" class="acc" stroke-width="1.4" fill="none"/><line x1="345" y1="192" x2="345" y2="211" class="acc" stroke-width="1.4" marker-end="url(#ara)"/><text x="357" y="207" class="acc b">pictures.engine</text><line x1="14" y1="198" x2="330" y2="198" class="mut dash" stroke-width="1"/><line x1="462" y1="198" x2="666" y2="198" class="mut dash" stroke-width="1"/><text x="14" y="232" class="lbl mut">run phase: for every request</text><rect x="254" y="214" width="182" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="345" y="232" class="b" text-anchor="middle">runtime</text><text x="345" y="247" class="mut" text-anchor="middle" font-size="10">Chapters 2, 15, 16</text><line x1="176" y1="246" x2="250" y2="246" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="170" y="250" text-anchor="end">x [1, 32, 32, 1]</text><line x1="436" y1="234" x2="506" y2="234" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="514" y="238">y [1, 10]</text></svg>
```

**Figure 13.0.** The map. Rounding is moved through the network, and the generator learns to write kernels for whole numbers.

## 13.1 Whole numbers inside the sum

Look at one convolution of the quantized network. Its input went through quantize and dequantize, and so did its weights. After it, a constant is added to each channel, usually called the *bias*. Then come relu and the quantize for the next convolution:

```
%22 = quantize %20, s                    : i8[1, 8, 32, 32]
%23 = dequantize %22, s                  : f32[1, 8, 32, 32]
%27 = dequantize w, t axis=0             : f32[8, 8, 3, 3]
%28 = conv %23, %27 stride=1 pad=1       : f32[1, 8, 32, 32]
%30 = add %28, b                         : f32[1, 8, 32, 32]
%31 = relu %30                           : f32[1, 8, 32, 32]
%33 = quantize %31, u                    : i8[1, 8, 32, 32]
```

There are two tensors of whole numbers in this list, the first and the last. In between, everything is real. Now follow one result of the convolution. It is a sum of products, and each factor is a whole number times a scale. The scale s is the same for all inputs. The scale t belongs to the output channel, so it is the same for all products of this sum. What is the same in every term can be moved out:

sum (a · s) · (w · t) = (sum a · w) · s · t

The sum on the right contains whole numbers only. It is computed exactly, without any rounding.

Take two products as an example. The inputs are 15 and −62, with s = 0.02. The weights are 100 and 30, with t = 0.01. In whole numbers the sum is 15 · 100 − 62 · 30 = −360. Times 0.0002, it is −0.072. Computing with the real numbers gives 0.3 · 1 − 1.24 · 0.3 = −0.072, the same.

After the sum come the bias and the next quantize. Say the bias is b = 0.5 and the next scale is u = 0.005. Then the result is (−0.072 + 0.5) / 0.005 = 85.6, rounded to 86. The constants can be put together beforehand. With m = s · t / u = 0.04 and o = b / u = 100, the same result is −360 · 0.04 + 100 = 85.6. Going from the large whole number of the sum to a small one with the next scale is called **requantization**.

> **Exercise.** In §12.4, the weights had one scale per output channel but the inputs only one for all. What would go wrong here if each input channel c had its own scale? The scale would then depend on c, over which the sum runs. It would be different from term to term and could not leave the sum.

## 13.2 Deriving the kernel

A compiler could look for the pattern dequantize, convolution, bias, relu, quantize, and replace it with a kernel written for it. Many do. It works for the patterns someone has thought of. With a shortcut in the block, a further pattern is needed, and with another activation function yet another.

Our kernels are formulas, so we can do better. The pattern dissolves in four steps:

1. Copy every dequantize into the kernels that read it. This repeats a multiplication for each reader. In return, no kernel has to write 32-bit numbers just so that others can read them.
2. Fuse as in Chapter 7. A quantize has no sum of its own, so it becomes the last part of the kernel that produces its input.
3. Move the constant factors out of the sum.
4. Put the constants together.

<!-- code:lib/qdq.js#integers -->
```js
// the kernels: every reader of a dequantized value does the
// multiplication itself; then the usual fusion, which makes a
// quantize the last thing that its producer does
function integerKernels(fn) {
  const all = F.kernelsOf(fn);
  const list = copyInto(all, (v) => v.is('dequantize'));
  const merged = F.fuse(list, F.POLICY.once);
  return keep(merged, merged.map((k) =>
    combine({ ...k, d: pull(k.d) })));
}
```

<!-- walk:13-qdq/derive -->

**Walkthrough 13.1.** The kernel of one convolution, derived by the functions of this chapter.

The third step is the rule from the first section. It looks at every factor inside the sum. If its index contains none of the variables that are summed over, the factor goes outside:

<!-- code:lib/qdq.js#pull -->
```js
// sum(x · s) = sum(x) · s, if s does not depend on what is added up
function pull(d) {
  if (!d.sum) return d;
  const factors = (e) => (e.op === 'mul'
    ? N.kids(e).flatMap(factors) : [e]);
  const depends = (e) => N.reads(e).some((r) => r.index.some((x) =>
    d.sum.over.some((v) => v in x.t)));
  const all = factors(d.sum.x), inside = all.filter(depends);
  const outside = all.filter((e) => !depends(e));
  if (!outside.length || !inside.length) return d;
  const times = (a, b) => ({ op: 'mul', a, b });
  return { ...d, sum: { ...d.sum, x: inside.reduce(times) },
    value: N.map(d.value, (e) => (e.op === 'sum'
      ? times(e, outside.reduce(times)) : null)) };
}
```

The fourth step carries the division by u to the constants. A factor in front of an addition goes to both parts, and a positive factor may pass through relu:

<!-- code:lib/qdq.js#scaled -->
```js
// e · by, with the factor moved to the constants inside e
const isZero = (e) => e.op === 'num' && e.v === 0;
function scaled(e, by, constant) {
  const go = (x) => scaled(x, by, constant);
  if (constant(e)) return { op: 'mul', a: e, b: by };
  if (e.op === 'mul') {
    const [a, b] = constant(e.a) ? [e.b, e.a] : [e.a, e.b];
    if (constant(b)) return { op: 'mul', a, b: go(b) };
  }
  if (e.op === 'add') return { ...e, a: go(e.a), b: go(e.b) };
  if (e.op === 'max' && isZero(e.b)) return { ...e, a: go(e.a) };
  return { op: 'mul', a: e, b: by };
}
```

Nothing here knows what a convolution is. The same steps turn the block with a shortcut into this kernel. The shortcut `e` has its own scale, and its factor `f` is applied after the sum. `g` and `h` are the m and o of the example, one per channel:

```
y[n,d,p,q] = min(round(max(e[0,d,p,q] * f[]
    + ((sum(c,i,j) a[0,c,p+i-1,q+j-1] * b[d,c,i,j]) * g[d]
    + h[d]), 0)), 127)
```

> **Try it.** In [this sketch](lab:sketch?id=13-qdq/place) you decide where in a block numbers are quantized, and see the kernels that the compiler makes of it. What does it take for both sums to contain whole numbers only?

## 13.3 When something stands between

The derivation has a weak point. Step 1 puts the dequantize into its reader. In our network, one of the readers is a transpose. A transpose is otherwise merged into the next kernel, because it computes nothing. With the multiplication inside, it does compute something, and the rule of Chapter 7 leaves it alone. The result is a kernel of its own that writes 32-bit numbers, and the matrix product after it has real numbers in its sum.

The remedy is to change the order. To turn numbers over and then to scale them is the same as to scale first and then to turn. So the dequantize can move down, below the transpose:

<!-- code:lib/qdq.js#moves -->
```js
// quantize and dequantize commute with operations that only move
// numbers, and with relu, because the scale is positive
const whole = ({ d }) => d.axis === null;     // one scale for all
const moves = tk.rules('moves', Net)
  .rule('transpose-first').match('t@transpose(d@dequantize(q, s))')
    .when(whole)
    .to(({ t, q, s }, b) => b.dequantize(
      b.transpose(q, { perm: t.perm }), s, { axis: null }))
  .rule('reshape-first').match('r@reshape(d@dequantize(q, s))')
    .when(whole)
    .to(({ r, q, s }, b) => b.dequantize(
      b.reshape(q, { shape: r.shape }), s, { axis: null }))
  .rule('relu-first').match('relu(d@dequantize(q, s))')
    .to(({ d, q, s }, b) =>
      b.dequantize(b.relu(q), s, { axis: d.axis }));
```

With these rules the network has 11 kernels, and without them 12. TensorRT does the same and calls it Q/DQ propagation. It moves dequantize down and quantize up as far as they go, so that the part in between with few bits grows ([NVIDIA](lab:demo?id=trtqdq)).

An operation lets them pass if it gives the same result on whole numbers as on real ones:

| operation | may pass? | reason |
|---|---|---|
| transpose, reshape | yes | they only move numbers |
| relu | yes | the scale is positive, and 0 stays 0 |
| maximum of neighbours | yes | the largest stays the largest |
| average | no | the average of whole numbers is usually not whole |
| add | no | the two inputs may have different scales |

What may not pass is not lost. An average between a dequantize and a quantize becomes a kernel that reads 8-bit numbers and writes 8-bit numbers, by the same derivation.

> **Exercise.** May a dequantize move below a multiplication by a constant? Yes, and the multiplication disappears: the constant becomes part of the scale.

## 13.4 Kernels for buffers with 8 bits

The generator of Chapter 6 knows only 32-bit numbers. The smallest possible extension is to let it load and store others. It loads an 8-bit number and turns it into a 32-bit one, computes as always, and turns the result back before storing it. Making a number longer without changing its value is called **widening**.

This is correct. It is even exact, because 32-bit numbers represent all whole numbers up to 16.7 million, and the largest sum in our network is 144 · 127 · 127 = 2.3 million. But it is slow. The network takes {{us(qdq.engines.plain.us, 0)}}, compared with {{us(qdq.engines.float.us, 0)}} for the one with 32 bits and the same schedules. A vector still holds four numbers, and widening them costs extra instructions. What we save is memory. Between the kernels, {{kb(qdq.engines.plain.between)}} are written instead of {{kb(qdq.engines.float.between)}}.

To compute faster, a vector has to hold more than four numbers. The product of two 8-bit numbers needs 16 bits, and a sum of many products needs 32. Processors have an instruction that takes both steps at once. It takes two vectors of eight 16-bit numbers, multiplies them, and adds each product to its neighbour. The result is four 32-bit numbers, each the sum of two products. In WebAssembly it is called `i32x4.dot_i16x8_s`. Our 8-bit numbers are widened to 16 bits for it. (Why not use 16 bits from the beginning, then? Because the products would be too large. One product of two 16-bit numbers can fill the 32 bits of the sum, while of the products of 8-bit numbers 133,000 fit.)

It adds neighbours. So the two numbers that belong to the same sum have to lie next to each other. In our pictures, the neighbour of a number is the next column, which belongs to a different result. The picture has to be rearranged first, into pairs from two channels:

<!-- fig:13-qdq/pairs -->
```svg
<svg viewBox="0 0 690 262" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="14" y="25" class="b">channel c</text><text x="14" y="59" class="b">channel c + 1</text><text x="14" y="117" class="b">pairs, 16 bits each</text><text x="14" y="151" class="b">two weights, repeated</text><text x="14" y="211" class="b">dot</text><text x="14" y="245" class="b">sums, 32 bits each</text><rect x="180" y="8" width="46" height="26" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="203" y="25.5" text-anchor="middle">3</text><rect x="226" y="42" width="46" height="26" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="249" y="59.5" text-anchor="middle">1</text><line x1="203" y1="36" x2="203" y2="97" class="ink" stroke-width="1" marker-end="url(#ar)"/><line x1="249" y1="70" x2="249" y2="97" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="180" y="100" width="46" height="26" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="203" y="117.5" text-anchor="middle">3</text><rect x="226" y="100" width="46" height="26" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="249" y="117.5" text-anchor="middle">1</text><rect x="180" y="134" width="46" height="26" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="203" y="151.5" text-anchor="middle">10</text><rect x="226" y="134" width="46" height="26" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="249" y="151.5" text-anchor="middle">−2</text><line x1="226" y1="162" x2="226" y2="192" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="226" y="208" class="mut" text-anchor="middle">3 · 10 − 1 · 2</text><rect x="180" y="228" width="92" height="26" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="226" y="245.5" class="b" text-anchor="middle">28</text><rect x="280" y="8" width="46" height="26" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="303" y="25.5" text-anchor="middle">7</text><rect x="326" y="42" width="46" height="26" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="349" y="59.5" text-anchor="middle">0</text><line x1="303" y1="36" x2="303" y2="97" class="ink" stroke-width="1" marker-end="url(#ar)"/><line x1="349" y1="70" x2="349" y2="97" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="280" y="100" width="46" height="26" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="303" y="117.5" text-anchor="middle">7</text><rect x="326" y="100" width="46" height="26" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="349" y="117.5" text-anchor="middle">0</text><rect x="280" y="134" width="46" height="26" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="303" y="151.5" text-anchor="middle">10</text><rect x="326" y="134" width="46" height="26" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="349" y="151.5" text-anchor="middle">−2</text><line x1="326" y1="162" x2="326" y2="192" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="326" y="208" class="mut" text-anchor="middle">7 · 10 − 0 · 2</text><rect x="280" y="228" width="92" height="26" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="326" y="245.5" class="b" text-anchor="middle">70</text><rect x="380" y="8" width="46" height="26" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="403" y="25.5" text-anchor="middle">2</text><rect x="426" y="42" width="46" height="26" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="449" y="59.5" text-anchor="middle">4</text><line x1="403" y1="36" x2="403" y2="97" class="ink" stroke-width="1" marker-end="url(#ar)"/><line x1="449" y1="70" x2="449" y2="97" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="380" y="100" width="46" height="26" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="403" y="117.5" text-anchor="middle">2</text><rect x="426" y="100" width="46" height="26" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="449" y="117.5" text-anchor="middle">4</text><rect x="380" y="134" width="46" height="26" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="403" y="151.5" text-anchor="middle">10</text><rect x="426" y="134" width="46" height="26" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="449" y="151.5" text-anchor="middle">−2</text><line x1="426" y1="162" x2="426" y2="192" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="426" y="208" class="mut" text-anchor="middle">2 · 10 − 4 · 2</text><rect x="380" y="228" width="92" height="26" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="426" y="245.5" class="b" text-anchor="middle">12</text><rect x="480" y="8" width="46" height="26" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="503" y="25.5" text-anchor="middle">5</text><rect x="526" y="42" width="46" height="26" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="549" y="59.5" text-anchor="middle">6</text><line x1="503" y1="36" x2="503" y2="97" class="ink" stroke-width="1" marker-end="url(#ar)"/><line x1="549" y1="70" x2="549" y2="97" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="480" y="100" width="46" height="26" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="503" y="117.5" text-anchor="middle">5</text><rect x="526" y="100" width="46" height="26" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="549" y="117.5" text-anchor="middle">6</text><rect x="480" y="134" width="46" height="26" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="503" y="151.5" text-anchor="middle">10</text><rect x="526" y="134" width="46" height="26" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="549" y="151.5" text-anchor="middle">−2</text><line x1="526" y1="162" x2="526" y2="192" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="526" y="208" class="mut" text-anchor="middle">5 · 10 − 6 · 2</text><rect x="480" y="228" width="92" height="26" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="526" y="245.5" class="b" text-anchor="middle">38</text><text x="600" y="25" class="mut">four columns q</text><text x="600" y="117" class="mut">one vector</text><text x="600" y="151" class="mut">one vector</text><text x="600" y="245" class="mut">one vector</text></svg>
```

**Figure 13.1.** Four columns of two channels become one vector of pairs. A pair of weights is repeated four times. The instruction gives the sums for four columns.

In plain JavaScript, the instruction and the sums that a kernel computes with it look like this:

<!-- code:lib/int8.js#idea -->
```js
// what the instruction does: x and w hold eight numbers of 16 bits,
// the result four of 32 bits
const dot = (x, w) => [0, 1, 2, 3].map((q) =>
  x[2 * q] * w[2 * q] + x[2 * q + 1] * w[2 * q + 1]);
// the sums for columns q to q + 3, for one row and one output channel.
// pairs(g, r, c): channels 2g and 2g + 1 at row r, columns c to c + 3
function fourSums(pairs, weights, { C, H, V }, p, q) {
  let sums = [0, 0, 0, 0];
  for (let g = 0; g < C / 2; g++)
    for (let i = 0; i < H; i++)
      for (let j = 0; j < V; j++) {
        const now = dot(pairs(g, p + i, q + j), weights(g, i, j));
        sums = sums.map((s, n) => s + now[n]);
      }
  return sums;
}
```

The real kernel in `lib/int8.js` does the same with vectors. Like the register tile of Chapter 8, it computes several sums at once: four output channels and eight columns, so that every loaded vector of pairs is used four times.

> **Try it.** [This sketch](lab:sketch?id=13-qdq/dot) runs the instruction step by step for a small filter. Each step uses eight products.

The recipe has three parts. The first rearranges the picture into pairs, with a padding of zeros around it. The second computes the sums into a buffer of 32-bit whole numbers. The third does the rest: factors, bias, relu and rounding. It is not written by hand. The generator gets the formula of the kernel, in which the sum is replaced by a read from the buffer:

```
y[n,d,p,q] = min(round(max(s[d,p,q] * e[d] + f[d], 0)), 127)
```

The weights are arranged in pairs too, once, when the engine is built. For matrix products there is a similar kernel. Both are made for sizes that are multiples of 4 and 8. For other sizes the recipe returns null, and the generator's own kernel is used.

## 13.5 The result

| engine | time | written between kernels |
|---|---:|---:|
| 32 bits, direct kernels (Chapter 7) | {{us(qdq.engines.float.us, 0)}} | {{kb(qdq.engines.float.between)}} |
| the same, rounding to 8 bits | {{us(qdq.engines.simulated.us, 0)}} | {{kb(qdq.engines.simulated.between)}} |
| whole numbers, the generator alone | {{us(qdq.engines.plain.us, 0)}} | {{kb(qdq.engines.plain.between)}} |
| whole numbers, with dot | {{us(qdq.engines.dot.us, 0)}} | {{kb(qdq.engines.dot.between)}} |

With dot, the network is {{times(qdq.engines.float.us, qdq.engines.dot.us)}} times as fast as with 32 bits and the same direct method. The results between the kernels take a quarter of the memory, except for one that is not quantized. The weights take a quarter in the file; the kernels with dot keep them as pairs of 16 bits, which is a half. For all 1,800 test pictures, the answers are the same as those of the network that rounds in 32 bits: {{n(qdq.engines.dot.judge.right, 0)}} are right.

Now compare with the best engine of Chapter 11. It takes {{us(qdq.engines.floatBest.us, 0)}}, still with 32 bits. It uses Winograd's method with the channels last, which needs only a quarter of the multiplications and arranges all of its work in vectors. On this machine that is worth more than an instruction that computes two products where another computes one.

Can we have both? Look again at what the network demands. It says that the inputs and results of a convolution are 8-bit numbers. It does not say how to compute in between. A kernel may read 8-bit numbers, compute the sum with Winograd's method in 32-bit numbers, and round at the end. So all recipes of Part II can be offered to the tuner, next to dot, and the choice of layouts works as before. These are the fastest kernels it finds:

| kernel | dot | Winograd's method, channels last |
|---|---:|---:|
| convolution 2 | {{us(qdq.won.filter((w) => w.kind === 'conv')[2].order.find((o) => o[0] === 'dot')[1], 0)}} | {{us(qdq.won.filter((w) => w.kind === 'conv')[3].order.find((o) => o[0].startsWith('winograd'))[1], 0)}} |
| convolution 3 | {{us(qdq.won.filter((w) => w.kind === 'conv')[4].order.find((o) => o[0] === 'dot')[1], 0)}} | {{us(qdq.won.filter((w) => w.kind === 'conv')[5].order.find((o) => o[0].startsWith('winograd'))[1], 0)}} |
| convolution 5 | {{us(qdq.won.filter((w) => w.kind === 'conv')[8].order.find((o) => o[0] === 'dot')[1], 0)}} | {{us(qdq.won.filter((w) => w.kind === 'conv')[9].order.find((o) => o[0].startsWith('winograd'))[1], 0)}} |
| convolution 6 | {{us(qdq.won.filter((w) => w.kind === 'conv')[10].order.find((o) => o[0] === 'dot')[1], 0)}} | {{us(qdq.won.filter((w) => w.kind === 'conv')[11].order.find((o) => o[0].startsWith('winograd'))[1], 0)}} |

For the convolutions with 3 × 3, Winograd's method wins. For the matrix products it does not apply, and dot wins: {{us(qdq.won.filter((w) => w.kind === 'matmul')[2].order.find((o) => o[0] === 'dot')[1], 0)}} against {{us(qdq.won.filter((w) => w.kind === 'matmul')[2].order.find((o) => o[0].startsWith('matmul'))[1], 0)}} for the largest. The engine from these choices takes {{us(qdq.engines.best.us, 0)}}, with {{kb(qdq.engines.best.between)}} between the kernels. It is still slower than the one with 32 bits, since every kernel has to widen its inputs and to round its results. Whether that is a good exchange depends on what is scarce, time or memory.

Why not Winograd's method in 8 bits? Its first step adds and subtracts inputs. The sums need more than 8 bits, up to 10 for the small variant, and rounding them back to 8 costs accuracy. There is work on this ([Li and others, 2021](lab:demo?id=lowino)), but the two methods do not simply combine.

### Other machines

The gain from 8 bits depends on the machine more than anything else in this book. What counts is how many products it computes at once:

| machine | 32 bits | 8 bits | ratio |
|---|---:|---:|---:|
| WebAssembly, one instruction | 4 | 8 | 2 |
| x86 processors with VNNI, one instruction | 16 | 64 | 4 |
| H100, billions per second | 67,000 | 1,979,000 | 30 |

On the GPU, the large step is from the ordinary units to the Tensor Cores, and they compute with 16-bit numbers too, half as fast as with 8. So there is a middle way that needs no scales and no calibration, and it is where most people begin.

> **Try it.** The [quantization playground](lab:play?id=quant) can now time what it builds. Give some layers 8 bits and leave others with 32.

## 13.6 Where to put them

The compiler does what the graph says. If the graph says something clumsy, the engine will be clumsy. These rules help, and most of them are also in NVIDIA's documentation:

- **Quantize both inputs of every convolution and matrix product.** If one of them is real, the sum is real.
- **Quantize what one kernel hands to the next.** Otherwise it is stored with 32 bits.
- **Quantize both inputs of the addition in a residual block.** The shortcut would otherwise be kept with 32 bits all the way.
- **Do not quantize between a convolution and its relu.** It rounds twice, and nothing gets faster, since the two are one kernel anyway.
- **Leave out what does not matter for speed.** A small, sensitive operation at the end may stay with 32 bits.

In our network, one tensor breaks the second rule. The result of the second matrix product goes into the average and stays real. It is {{kb(4 * 8192)}} of the {{kb(qdq.engines.dot.between)}} between the kernels. Quantizing it would save three quarters of that. It would also add an error, and one would have to measure what it does.

## 13.7 Same as what?

Since Chapter 2, every kernel had to agree with the definitions up to rounding errors. What does that mean for a network that rounds on purpose?

The sums are exact now, but the last steps are not. m[d] is rounded to 32 bits, and so is every product with it. In rare cases, a result lies almost exactly between two whole numbers. The definition then rounds it down and the kernel rounds it up. So the rule for one kernel is: the results may differ by one step, and only seldom. For whole numbers between two of our own kernels it is stricter. The generic kernel and the one with dot compute the same formula on the same exact sum, and they have to agree completely.

A difference of one step can grow in later layers. Therefore the whole network is judged as in Chapter 12, by the error of the scores. NVIDIA says the same about its engines: the arithmetic of the network is preserved, but results need not be identical bit by bit.

> **Exercise.** The test for the new kernels uses random weights and inputs. Why should some of them be −127 and 127 throughout? Because the largest sums occur there. A kernel that adds up in 16 bits by mistake passes a test with small numbers.

## 13.8 Toward a reusable API

```js
// lib/qdq.js
lower(fn)               // dequantize down, weights to whole numbers
integerKernels(fn)      // → kernels that read and write i8
pull(description)       // constant factors out of the sum
combine(kernel)         // constants into tables
// lib/int8.js
dotSum(kernel)          // → recipe with the instruction dot, or null
DOT                     // the same as a tactic for the tuner
// buffers of a recipe have a type
temps: { s: { shape: [8, 32, 32], type: 'i32' } }
```

This ends the third part of the book. Here is the whole way so far:

```text
$ minirt time pictures.onnx
{{stand(13)}}
```

The compiler now reads a network, simplifies it, merges its operations into kernels, tries several ways to compute each, chooses a combination for the whole network, and uses as few bits as the network allows. All of it happened with one request at a time, on inputs of one size, in a memory in which every tensor had its own place. The next part looks at what surrounds the kernels: memory, files, many requests at once, and inputs of any size.

## Key points

- Constant factors can leave a sum. With scales as factors, a sum over quantized numbers becomes an exact sum of whole numbers.
- The kernels for quantized operations need no patterns. They follow from fusion and two rules of algebra.
- Dequantize moves down and quantize moves up through operations that treat whole and real numbers alike.
- 8-bit storage saves memory at once. Speed needs instructions that compute with small numbers, and data arranged for them.
- The network fixes where numbers are rounded, not how they are computed in between. The tuner may still choose.

## Further reading

- [Explicit Quantization in TensorRT](lab:demo?id=trtqdq) explains how it treats Q and DQ, with pictures of good and bad placements.
- [FBGEMM](lab:demo?id=fbgemm) is a library for 8-bit matrix products. The paper describes how packing, sums and requantization are fused.
- [Nuances of int8 Computations](lab:demo?id=onednnint8) describes the instructions of x86 processors and where they may overflow.
- [LoWino](lab:demo?id=lowino) combines Winograd's method with few bits.
