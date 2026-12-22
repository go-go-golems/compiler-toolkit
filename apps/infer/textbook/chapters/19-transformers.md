# Transformers and generation

The network of Chapter 17 guesses the next character. If the guess is appended to the text and the network is asked again, it writes. Every program that answers questions in whole sentences works in this way: one small step after the other, thousands of times. It is a new kind of load for our engine. Until now a request was one run of the network. Now it is a loop of runs that depend on each other.

This chapter makes the loop fast. First, attention gets a kernel of its own that needs no large matrix. Then we notice that almost everything in a step has been computed in the step before, and keep it. From this a new kind of memory arises, one that lives longer than a request. The second half of the chapter is about the consequences: how many texts can be written at the same time, where their memory comes from, and what is left to do for a compiler like ours.

<!-- fig:19-transformers/map -->
```svg
<svg viewBox="0 0 680 264" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="14" y="18" class="lbl mut">build phase: once, for one network and one device</text><text x="14" y="56" class="b">pictures.onnx</text><line x1="94" y1="52" x2="109" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="112" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="160" y="50" class="b" text-anchor="middle">read ONNX</text><text x="160" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 2</text><rect x="226" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="274" y="50" class="b" text-anchor="middle">IR</text><text x="274" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 3</text><line x1="208" y1="52" x2="223" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="340" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="388" y="50" class="b" text-anchor="middle">rewrite</text><text x="388" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 4</text><line x1="322" y1="52" x2="337" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="454" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="502" y="50" class="b" text-anchor="middle">fewer bits</text><text x="502" y="65" class="mut" text-anchor="middle" font-size="10">Chapters 12, 13</text><line x1="436" y1="52" x2="451" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="568" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="616" y="50" class="b" text-anchor="middle">fuse</text><text x="616" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 7</text><line x1="550" y1="52" x2="565" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="226" y="84" width="438" height="28" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="445" y="102" text-anchor="middle" font-size="10.5">checked after every step: verifier, interpreter, random networks (Chapter 3)</text><line x1="274" y1="72" x2="274" y2="84" class="mut dash" stroke-width="1"/><line x1="388" y1="72" x2="388" y2="84" class="mut dash" stroke-width="1"/><line x1="502" y1="72" x2="502" y2="84" class="mut dash" stroke-width="1"/><line x1="616" y1="72" x2="616" y2="84" class="mut dash" stroke-width="1"/><path d="M664,52 H672 V122 H171 V126" class="ink" stroke-width="1" fill="none"/><line x1="171" y1="122" x2="171" y2="135" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="112" y="138" width="118" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="171" y="156" class="b" text-anchor="middle">choose kernels</text><text x="171" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 10, 11</text><rect x="254" y="138" width="118" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="313" y="156" class="b" text-anchor="middle">generate code</text><text x="313" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 6, 8, 9</text><line x1="230" y1="158" x2="251" y2="158" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="396" y="138" width="118" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="455" y="156" class="b" text-anchor="middle">execution plan</text><text x="455" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 2, 14</text><line x1="372" y1="158" x2="393" y2="158" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="538" y="138" width="118" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="597" y="156" class="b" text-anchor="middle">write the file</text><text x="597" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 2, 15</text><line x1="514" y1="158" x2="535" y2="158" class="ink" stroke-width="1" marker-end="url(#ar)"/><path d="M597,178 V192 H345 V194" class="acc" stroke-width="1.4" fill="none"/><line x1="345" y1="192" x2="345" y2="211" class="acc" stroke-width="1.4" marker-end="url(#ara)"/><text x="357" y="207" class="acc b">pictures.engine</text><line x1="14" y1="198" x2="330" y2="198" class="mut dash" stroke-width="1"/><line x1="462" y1="198" x2="666" y2="198" class="mut dash" stroke-width="1"/><text x="14" y="232" class="lbl mut">run phase: for every request</text><rect x="254" y="214" width="182" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="254" y="214" width="182" height="40" fill="none" class="acc" stroke-width="2"/><text x="345" y="232" class="b acc" text-anchor="middle">runtime</text><text x="345" y="247" class="mut" text-anchor="middle" font-size="10">Chapters 2, 15, 16</text><line x1="176" y1="246" x2="250" y2="246" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="170" y="250" text-anchor="end">x [1, 32, 32, 1]</text><line x1="436" y1="234" x2="506" y2="234" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="514" y="238">y [1, 10]</text></svg>
```

**Figure 19.0.** The map. A generation is a loop around the runtime.

## 19.1 One character after the other

For each character of the text, the network computes 50 scores: one for every character that could come next. To continue the text, we only need the last 50. A division by a number, the **temperature**, and the exponential function turn them into shares that add up to 1. Then a character is drawn at random according to these shares.

    share of character c  ∝  exp(score of c / temperature)

At temperature 1, after *the comp*, the character *i* has 89 % and *a* has 7 %. A lower temperature makes large shares larger: at 0.5 the *i* has 99 %. At temperature 0 the best character is always taken. Here is what the network writes after *the compiler*, for three temperatures:

```text
0    the compiler that the same that the same time. the second conv…
0.5  the compiler that is such convolution of one sample of the las…
1    the compiler than several times 2, more library layer into cha…
```

It is no great author. It has 114,176 weights and has read twelve chapters. But it has learned words, and the network behind a large assistant differs from it mainly in size.

> **Try it.** [This sketch](lab:sketch?id=19-transformers/next) shows the shares for the next character. Raise the temperature and see the text dissolve.

The simplest program calls the engine of Chapter 17 with the whole text again for every character. For a beginning of 28 characters and 100 new ones, this takes {{ms(cache.whole.again / 1000, 0)}}. The time for each character grows with the text. Twice as many characters cost more than twice as much.

## 19.2 Attention in one kernel

Before we change the loop, let us look at attention once more. In Chapter 17 it consists of matrix products, an exponential function, sums and a division, in several kernels. Between them stands a matrix with the shares: for each of four heads, one row and one column for every place. With 128 characters it has 4 × 128 × 128 numbers, which are 256 KB. The arena has {{kb(cache.memory.old)}} altogether. And half of this matrix is computed for nothing. A place may only look at itself and at earlier places, so everything above the diagonal is set to 0 afterwards.

But look at what a single row of the result needs. It needs one row of the shares and no other. And even this row does not have to be there as a whole. The new row is

    sum of e_j · v_j   divided by   sum of e_j          with e_j = exp(q · k_j / 4)

over all places j up to the current one. Both sums can be computed in one pass over j. The division comes at the end, once.

<!-- fig:19-transformers/kernel -->
```svg
<svg viewBox="0 0 680 212" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="82" y="45" class="b" text-anchor="end">k</text><text x="82" y="165" class="b" text-anchor="end">v</text><rect x="90" y="22" width="8" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.4"/><rect x="90" y="142" width="8" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.4"/><rect x="99" y="22" width="8" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.4"/><rect x="99" y="142" width="8" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.4"/><rect x="108" y="22" width="8" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.4"/><rect x="108" y="142" width="8" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.4"/><rect x="117" y="22" width="8" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.4"/><rect x="117" y="142" width="8" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.4"/><rect x="126" y="22" width="8" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.4"/><rect x="126" y="142" width="8" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.4"/><rect x="135" y="22" width="8" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.4"/><rect x="135" y="142" width="8" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.4"/><rect x="144" y="22" width="8" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.4"/><rect x="144" y="142" width="8" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.4"/><rect x="153" y="22" width="8" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.4"/><rect x="153" y="142" width="8" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.4"/><rect x="162" y="22" width="8" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.4"/><rect x="162" y="142" width="8" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.4"/><rect x="171" y="22" width="8" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.4"/><rect x="171" y="142" width="8" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.4"/><rect x="180" y="22" width="8" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.4"/><rect x="180" y="142" width="8" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.4"/><rect x="189" y="22" width="8" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.4"/><rect x="189" y="142" width="8" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.4"/><rect x="198" y="22" width="8" height="40" class="f-sel" stroke="currentColor" stroke-width="0.4"/><rect x="198" y="142" width="8" height="40" class="f-sel" stroke="currentColor" stroke-width="0.4"/><rect x="207" y="22" width="8" height="40" class="f-sel" stroke="currentColor" stroke-width="0.4"/><rect x="207" y="142" width="8" height="40" class="f-sel" stroke="currentColor" stroke-width="0.4"/><rect x="216" y="22" width="8" height="40" class="f-sel" stroke="currentColor" stroke-width="0.4"/><rect x="216" y="142" width="8" height="40" class="f-sel" stroke="currentColor" stroke-width="0.4"/><rect x="225" y="22" width="8" height="40" class="f-sel" stroke="currentColor" stroke-width="0.4"/><rect x="225" y="142" width="8" height="40" class="f-sel" stroke="currentColor" stroke-width="0.4"/><rect x="234" y="22" width="8" height="40" class="f-paper" stroke="currentColor" stroke-width="0.4"/><rect x="234" y="142" width="8" height="40" class="f-paper" stroke="currentColor" stroke-width="0.4"/><rect x="243" y="22" width="8" height="40" class="f-paper" stroke="currentColor" stroke-width="0.4"/><rect x="243" y="142" width="8" height="40" class="f-paper" stroke="currentColor" stroke-width="0.4"/><rect x="252" y="22" width="8" height="40" class="f-paper" stroke="currentColor" stroke-width="0.4"/><rect x="252" y="142" width="8" height="40" class="f-paper" stroke="currentColor" stroke-width="0.4"/><rect x="261" y="22" width="8" height="40" class="f-paper" stroke="currentColor" stroke-width="0.4"/><rect x="261" y="142" width="8" height="40" class="f-paper" stroke="currentColor" stroke-width="0.4"/><rect x="270" y="22" width="8" height="40" class="f-paper" stroke="currentColor" stroke-width="0.4"/><rect x="270" y="142" width="8" height="40" class="f-paper" stroke="currentColor" stroke-width="0.4"/><rect x="279" y="22" width="8" height="40" class="f-paper" stroke="currentColor" stroke-width="0.4"/><rect x="279" y="142" width="8" height="40" class="f-paper" stroke="currentColor" stroke-width="0.4"/><rect x="288" y="22" width="8" height="40" class="f-paper" stroke="currentColor" stroke-width="0.4"/><rect x="288" y="142" width="8" height="40" class="f-paper" stroke="currentColor" stroke-width="0.4"/><rect x="297" y="22" width="8" height="40" class="f-paper" stroke="currentColor" stroke-width="0.4"/><rect x="297" y="142" width="8" height="40" class="f-paper" stroke="currentColor" stroke-width="0.4"/><rect x="306" y="22" width="8" height="40" class="f-paper" stroke="currentColor" stroke-width="0.4"/><rect x="306" y="142" width="8" height="40" class="f-paper" stroke="currentColor" stroke-width="0.4"/><rect x="315" y="22" width="8" height="40" class="f-paper" stroke="currentColor" stroke-width="0.4"/><rect x="315" y="142" width="8" height="40" class="f-paper" stroke="currentColor" stroke-width="0.4"/><rect x="324" y="22" width="8" height="40" class="f-paper" stroke="currentColor" stroke-width="0.4"/><rect x="324" y="142" width="8" height="40" class="f-paper" stroke="currentColor" stroke-width="0.4"/><rect x="333" y="22" width="8" height="40" class="f-paper" stroke="currentColor" stroke-width="0.4"/><rect x="333" y="142" width="8" height="40" class="f-paper" stroke="currentColor" stroke-width="0.4"/><rect x="342" y="22" width="8" height="40" class="f-paper" stroke="currentColor" stroke-width="0.4"/><rect x="342" y="142" width="8" height="40" class="f-paper" stroke="currentColor" stroke-width="0.4"/><rect x="351" y="22" width="8" height="40" class="f-paper" stroke="currentColor" stroke-width="0.4"/><rect x="351" y="142" width="8" height="40" class="f-paper" stroke="currentColor" stroke-width="0.4"/><rect x="360" y="22" width="8" height="40" class="f-paper" stroke="currentColor" stroke-width="0.4"/><rect x="360" y="142" width="8" height="40" class="f-paper" stroke="currentColor" stroke-width="0.4"/><rect x="369" y="22" width="8" height="40" class="f-paper" stroke="currentColor" stroke-width="0.4"/><rect x="369" y="142" width="8" height="40" class="f-paper" stroke="currentColor" stroke-width="0.4"/><text x="90" y="14" class="mut">places 0 to T − 1</text><line x1="332.5" y1="16" x2="332.5" y2="188" class="acc" stroke-width="1.4"/><text x="337" y="200" class="acc">after place i: share 0</text><line x1="216" y1="64" x2="216" y2="84" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="142" y="86" width="148" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="216" y="101" text-anchor="middle">4 products with q → exp → e</text><line x1="216" y1="110" x2="216" y2="138" class="ink" stroke-width="1" marker-end="url(#ar)"/><path d="M290,97 H414" class="ink" stroke-width="1" fill="none"/><line x1="408" y1="97" x2="418" y2="97" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="420" y="84" width="116" height="26" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="478" y="101" text-anchor="middle">total += e</text><path d="M234,162 H414" class="ink" stroke-width="1" fill="none"/><line x1="408" y1="162" x2="418" y2="162" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="420" y="149" width="116" height="26" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="478" y="166" text-anchor="middle">mixed += e · v</text><path d="M536,97 H566 V120" class="ink" stroke-width="1" fill="none"/><path d="M536,162 H566 V142" class="ink" stroke-width="1" fill="none"/><text x="566" y="135" class="b" text-anchor="middle">mixed / total</text><text x="566" y="200" class="mut" text-anchor="middle">once, at the end</text></svg>
```

**Figure 19.1.** One row and one head. The kernel takes four places at a time, computes four numbers e, and adds to both sums. Nothing has to be stored for later.

So we give attention an operation of its own, `attend`, with one kernel. Its inputs are three matrices with a row of 64 numbers for each place: the questions q, the keys k and the values v. In the graph of Chapter 17 attention is spread over 16 operations. A rule finds them, as in Chapter 4.

<!-- code:lib/attend.js#rule -->
```js
const HEADS = 'transpose(reshape';
const attention = tk.rules('attention', Net).rule('attend')
  .match('reshape(p@transpose(bmm(div(e@mask(exp(mul(bmm('
    + `${HEADS}(q)), transpose(${HEADS}(k)))), s@weight)), m), `
    + `total(e2)), ${HEADS}(v)))))`)
  .when(({ e, e2 }) => e === e2)
  .to(({ q, k, v }, b) => b.attend(q, k, v));
```

The pattern is long because attention is. It matches exactly the operations that compute it, down to the scale and the mask. The kernel is written by hand:

<!-- code:lib/attend.js#kernel -->
```js
// y[i,·], four places j at a time. Nothing of size T × T is stored.
// only: compute the last row and no other
const kernel = ({ only = false } = {}) =>
  E.module('kernel', ['y', 'q', 'k', 'v', 'T'], (t, y, q, k, v, T) => {
    const { b, i, add, mul, num, splat, vec, loop } = t, W = 4 * X.D;
    const load = (p, offset) => b['v128.load'](p, { offset, align: 2 });
    const zero = splat(num(0)), begin = only ? b['i32.sub'](T, i(1)) : i(0);
    const four = [0, 1, 2, 3], sums = four.map(() => vector(zero));
    loop(begin, T, 1, [y, q].map(place), (row, [out, from]) => {
      loop(i(0), i(H), 1, [out, from, k, v].map(place), (_, [o, a, ks, vs]) => {
        // four sums of shares times values, and the sum of the shares
        const [,, total, ...mixed] = loop(i(0), add(row, i(1)), 4,
          [place(ks), place(vs), vector(zero), ...sums],
          (j, [kp, vp, total, ...mixed]) => {
            // how well do the places j to j + 3 fit?
            const fit = dots(t, four.map((r) => four.map((c) =>
              [load(a, 16 * c), load(kp, r * W + 16 * c)])));
            const e = share(t, fit, b['i32.sub'](row, j));
            const parts = four.map((r) => lane(t, e, r));
            return [add(kp, i(4 * W)), add(vp, i(4 * W)),
              vec('add', total, e), ...mixed.map((m, c) =>
                parts.reduce((s, p, r) => vec('add', s,
                  vec('mul', p, load(vp, r * W + 16 * c))), m))];
          }, true);
        const all = splat(across(t, total));
        mixed.forEach((m, c) => b['v128.store'](o, vec('div', m, all),
          { offset: 16 * c, align: 2 }));
        return [o, a, ks, vs].map((p) => add(p, i(4 * S)));
      }, true);
      return [add(out, i(W)), add(from, i(W))];
    }, true);
  });
```

`dots` computes four products of 16 numbers each. `share` applies the exponential function and sets the places after the current one to 0. Index notation cannot express this kernel, since it has two different sums that grow at the same time. To the rest of the compiler it is opaque (§18.6).

Reading 128 characters takes {{ms(cache.T.read[12] / 1000, 2)}} instead of {{ms(cache.T.old[12] / 1000, 2)}}. That is not much. But the arena shrinks from {{kb(cache.memory.old)}} to {{kb(cache.memory.read)}}, and what is more important, it no longer grows with the square of the length. For our engine everything is close to the processor anyway. On a GPU the large matrix would have to be written to the far memory and read back, and avoiding that is worth far more. The idea is known as FlashAttention, and its authors made a network of this kind three times as fast by it ([Dao and others](lab:demo?id=flash)). TensorRT recognizes the same pattern, or takes a finished attention operation, and says why: the memory for attention grows with the length and no longer with its square ([NVIDIA](lab:demo?id=trtfused)).

> **Careful.** The exponential function of a large number is infinite, and infinity divided by infinity is no number. Our scores stay below 20. For networks where this is not certain, the kernel must subtract the largest q · k from all others first. But it knows the largest only at the end. The remedy is to remember the largest one so far, and to scale down both sums whenever a larger one appears.

## 19.3 What has been computed stays valid

Now to the loop. Suppose the text is *the ker*, and the engine has computed keys and values for these seven places. Then an *n* is added, and everything is computed again for eight places. What changes in the first seven rows?

Nothing. This follows from the mask. A place looks only at itself and at earlier places. So nothing that is computed for place 3 can depend on a character at place 8. This holds in the first block, and therefore also in the second, whose inputs are the results of the first. I compared the keys and values of both blocks for *the ke* and *the kernel*. The first six rows are the same down to the last bit.

And what does the new row need from the old ones? Go through the network. The table, the normalization and the matrix products treat each row alone. Only attention looks at other rows, and it needs their keys and values. The questions of earlier places are not needed, and neither is anything else.

<!-- fig:19-transformers/again -->
```svg
<svg viewBox="0 0 700 290" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="32" y="40" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">t</text><rect x="40" y="28" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="32" y="55" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">h</text><rect x="40" y="43" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="55" y="43" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="32" y="70" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">e</text><rect x="40" y="58" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="55" y="58" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="70" y="58" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="32" y="85" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">·</text><rect x="40" y="73" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="55" y="73" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="70" y="73" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="85" y="73" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="32" y="100" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">k</text><rect x="40" y="88" width="13.5" height="13.5" class="f-acc" stroke="none"/><rect x="55" y="88" width="13.5" height="13.5" class="f-acc" stroke="none"/><rect x="70" y="88" width="13.5" height="13.5" class="f-acc" stroke="none"/><rect x="85" y="88" width="13.5" height="13.5" class="f-acc" stroke="none"/><rect x="100" y="88" width="13.5" height="13.5" class="f-acc" stroke="none"/><text x="32" y="188" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">t</text><rect x="40" y="176" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="32" y="203" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">h</text><rect x="40" y="191" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="55" y="191" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="32" y="218" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">e</text><rect x="40" y="206" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="55" y="206" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="70" y="206" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="32" y="233" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">·</text><rect x="40" y="221" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="55" y="221" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="70" y="221" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="85" y="221" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="32" y="248" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">k</text><rect x="40" y="236" width="13.5" height="13.5" class="f-acc" stroke="none"/><rect x="55" y="236" width="13.5" height="13.5" class="f-acc" stroke="none"/><rect x="70" y="236" width="13.5" height="13.5" class="f-acc" stroke="none"/><rect x="85" y="236" width="13.5" height="13.5" class="f-acc" stroke="none"/><rect x="100" y="236" width="13.5" height="13.5" class="f-acc" stroke="none"/><text x="77.5" y="20" class="mut" text-anchor="middle">character 5</text><text x="77.5" y="168" class="mut" text-anchor="middle">character 5</text><text x="182" y="40" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">t</text><rect x="190" y="28" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="182" y="55" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">h</text><rect x="190" y="43" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="205" y="43" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="182" y="70" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">e</text><rect x="190" y="58" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="205" y="58" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="220" y="58" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="182" y="85" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">·</text><rect x="190" y="73" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="205" y="73" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="220" y="73" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="235" y="73" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="182" y="100" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">k</text><rect x="190" y="88" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="205" y="88" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="220" y="88" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="235" y="88" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="250" y="88" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="182" y="115" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">e</text><rect x="190" y="103" width="13.5" height="13.5" class="f-acc" stroke="none"/><rect x="205" y="103" width="13.5" height="13.5" class="f-acc" stroke="none"/><rect x="220" y="103" width="13.5" height="13.5" class="f-acc" stroke="none"/><rect x="235" y="103" width="13.5" height="13.5" class="f-acc" stroke="none"/><rect x="250" y="103" width="13.5" height="13.5" class="f-acc" stroke="none"/><rect x="265" y="103" width="13.5" height="13.5" class="f-acc" stroke="none"/><text x="182" y="188" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">t</text><rect x="190" y="176" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="182" y="203" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">h</text><rect x="190" y="191" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="205" y="191" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="182" y="218" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">e</text><rect x="190" y="206" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="205" y="206" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="220" y="206" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="182" y="233" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">·</text><rect x="190" y="221" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="205" y="221" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="220" y="221" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="235" y="221" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="182" y="248" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">k</text><rect x="190" y="236" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="205" y="236" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="220" y="236" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="235" y="236" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="250" y="236" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="182" y="263" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">e</text><rect x="190" y="251" width="13.5" height="13.5" class="f-acc" stroke="none"/><rect x="205" y="251" width="13.5" height="13.5" class="f-acc" stroke="none"/><rect x="220" y="251" width="13.5" height="13.5" class="f-acc" stroke="none"/><rect x="235" y="251" width="13.5" height="13.5" class="f-acc" stroke="none"/><rect x="250" y="251" width="13.5" height="13.5" class="f-acc" stroke="none"/><rect x="265" y="251" width="13.5" height="13.5" class="f-acc" stroke="none"/><text x="235" y="20" class="mut" text-anchor="middle">character 6</text><text x="235" y="168" class="mut" text-anchor="middle">character 6</text><text x="332" y="40" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">t</text><rect x="340" y="28" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="332" y="55" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">h</text><rect x="340" y="43" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="355" y="43" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="332" y="70" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">e</text><rect x="340" y="58" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="355" y="58" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="370" y="58" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="332" y="85" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">·</text><rect x="340" y="73" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="355" y="73" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="370" y="73" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="385" y="73" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="332" y="100" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">k</text><rect x="340" y="88" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="355" y="88" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="370" y="88" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="385" y="88" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="400" y="88" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="332" y="115" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">e</text><rect x="340" y="103" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="355" y="103" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="370" y="103" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="385" y="103" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="400" y="103" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="415" y="103" width="13.5" height="13.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="332" y="130" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">r</text><rect x="340" y="118" width="13.5" height="13.5" class="f-acc" stroke="none"/><rect x="355" y="118" width="13.5" height="13.5" class="f-acc" stroke="none"/><rect x="370" y="118" width="13.5" height="13.5" class="f-acc" stroke="none"/><rect x="385" y="118" width="13.5" height="13.5" class="f-acc" stroke="none"/><rect x="400" y="118" width="13.5" height="13.5" class="f-acc" stroke="none"/><rect x="415" y="118" width="13.5" height="13.5" class="f-acc" stroke="none"/><rect x="430" y="118" width="13.5" height="13.5" class="f-acc" stroke="none"/><text x="332" y="188" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">t</text><rect x="340" y="176" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="332" y="203" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">h</text><rect x="340" y="191" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="355" y="191" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="332" y="218" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">e</text><rect x="340" y="206" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="355" y="206" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="370" y="206" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="332" y="233" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">·</text><rect x="340" y="221" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="355" y="221" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="370" y="221" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="385" y="221" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="332" y="248" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">k</text><rect x="340" y="236" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="355" y="236" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="370" y="236" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="385" y="236" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="400" y="236" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="332" y="263" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">e</text><rect x="340" y="251" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="355" y="251" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="370" y="251" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="385" y="251" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="400" y="251" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="415" y="251" width="13.5" height="13.5" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="332" y="278" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">r</text><rect x="340" y="266" width="13.5" height="13.5" class="f-acc" stroke="none"/><rect x="355" y="266" width="13.5" height="13.5" class="f-acc" stroke="none"/><rect x="370" y="266" width="13.5" height="13.5" class="f-acc" stroke="none"/><rect x="385" y="266" width="13.5" height="13.5" class="f-acc" stroke="none"/><rect x="400" y="266" width="13.5" height="13.5" class="f-acc" stroke="none"/><rect x="415" y="266" width="13.5" height="13.5" class="f-acc" stroke="none"/><rect x="430" y="266" width="13.5" height="13.5" class="f-acc" stroke="none"/><text x="392.5" y="20" class="mut" text-anchor="middle">character 7</text><text x="392.5" y="168" class="mut" text-anchor="middle">character 7</text><text x="500" y="60" class="b">computed again</text><text x="500" y="78" class="mut">All rows, for every new character.</text><text x="500" y="208" class="b">kept</text><text x="500" y="226" class="mut">Only the last row. It needs the keys</text><text x="500" y="242" class="mut">and values of the places before it.</text></svg>
```

**Figure 19.2.** Which place looks at which, for a growing text. Above, everything is computed again for every character. Below, only the red row is.

So it is enough to keep the keys and values. This memory is called a **key–value cache**, or KV cache. For each character it holds two rows of 64 numbers in each of two blocks, {{n(cache.memory.each, 0)}} bytes. A step then computes one row. That is a matrix product with one row, plus one pass over the kept keys.

## 19.4 Two programs and one memory

Generation has two phases. At first the beginning is read, all characters at once. This is called **prefill**. Then the text is continued one character at a time, and this is called **decode**. The two phases have different shapes, so we build two programs. But they compute the same network with the same weights.

The first program is the network of Chapter 17 with the new operation. Four of its values have to be kept, and get a name.

<!-- code:lib/cached.js#reading -->
```js
// the network of Chapter 17, with attention as one operation. Its keys
// and values are to be kept: `keep` says under which name
function reading(T = X.N) {
  const fn = TN.network(T);
  fn.apply(A.pass);
  fn.dims = D.infer(fn, [[D.T, X.D]]);
  fn.keep = new Map(fn.values().filter((v) => v.is('attend'))
    .flatMap(({ args: [, k, v] }, l) => [[k, `K${l}`], [v, `V${l}`]]));
  return fn;
}
```

The second one is derived from the first. It goes through the same operations with a single row. In the place where the first program has all keys, the second has only the key of the new character, and appends it to the others.

<!-- code:lib/cached.js#adding -->
```js
// the same network for one new row. Where the first one computes all
// keys, this one appends its own to those that were kept
function adding(all, T = X.N) {
  const names = [...all.keep.values()], keep = new Map();
  const fn = Net.module().fn('add', ['x', ...names], (b, x, ...kept) => {
    const now = new Map([[all.params[0], x]]);
    for (const v of all.values()) {
      if (v.is('ret')) continue;
      const args = v.args.map((a) => now.get(a));
      let y = v.is('weight') ? b.weight({ value: v.value })
        : b[v.kind](...args, v.attrs);
      if (all.keep.has(v)) {
        const old = kept[names.indexOf(all.keep.get(v))];
        keep.set(old, all.keep.get(v));
        y = b.append(old, y);
        keep.set(y, all.keep.get(v));       // the same memory as old
      }
      now.set(v, y);
    }
    b.ret(now.get(I.resultOf(all)));
  });
  fn.meta = { inputs: [[1, X.D], ...names.map(() => [T, X.D])],
    output: [1, X.V] };
  fn.dims = D.infer(fn, [[1, X.D], ...names.map(() => [D.T, X.D])]);
  return Object.assign(fn, { keep });
}
```

Seen as a graph, `append` takes all rows and returns all rows, with a new one at the end:

```text
  %24 = matmul %20, %23                     : f32[1, 64]
  %25 = append %K0, %24                     : f32[T, 64]
  %28 = append %V0, %27                     : f32[T, 64]
  %29 = attend %22, %25, %28                : f32[1, 64]
```

To copy 127 old rows for one new one would be absurd. In Chapter 14 a result could overwrite an argument that nobody needed any more. The same applies here: the old rows are never used again without the new one. So both are given the same place, and the kernel writes a single row. It is generated from the line `y[i,j] = b[0,j]`, with a loop over i that begins at T − 1. TensorRT has this operation too. It insists on the point: if input and output are given different addresses, it reports an error ([NVIDIA](lab:demo?id=trtkv)).

But the planner of Chapter 14 cannot place these blocks. It knows two kinds of memory. Weights are written once and stay forever. Blocks in the arena live for a few kernels, and after the run everything is free. Keys and values are neither. They are written in every step, and they must survive until the text is finished. We call this third kind *state*. It gets its memory outside of the arena, and every text has its own.

<!-- fig:19-transformers/memory -->
```svg
<svg viewBox="0 0 652 122" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<rect x="20" y="40" width="289.4" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="164.7" y="64" text-anchor="middle">weights, 402 KB</text><rect x="309.4" y="40" width="138.2" height="40" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="378.6" y="64" text-anchor="middle">arena, 192 KB</text><rect x="447.7" y="40" width="92.2" height="40" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="459.2" y="64" text-anchor="middle" font-size="10">K0</text><rect x="447.7" y="74" width="16.1" height="6" class="f-acc" stroke="none"/><line x1="470.7" y1="40" x2="470.7" y2="80" class="hair" stroke-width="1"/><text x="482.2" y="64" text-anchor="middle" font-size="10">V0</text><rect x="470.7" y="74" width="16.1" height="6" class="f-acc" stroke="none"/><line x1="493.8" y1="40" x2="493.8" y2="80" class="hair" stroke-width="1"/><text x="505.3" y="64" text-anchor="middle" font-size="10">K1</text><rect x="493.8" y="74" width="16.1" height="6" class="f-acc" stroke="none"/><line x1="516.8" y1="40" x2="516.8" y2="80" class="hair" stroke-width="1"/><text x="528.3" y="64" text-anchor="middle" font-size="10">V1</text><rect x="516.8" y="74" width="16.1" height="6" class="f-acc" stroke="none"/><rect x="539.8" y="40" width="92.2" height="40" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="551.4" y="64" text-anchor="middle" font-size="10">K0</text><rect x="539.8" y="74" width="5.8" height="6" class="f-acc" stroke="none"/><line x1="562.9" y1="40" x2="562.9" y2="80" class="hair" stroke-width="1"/><text x="574.4" y="64" text-anchor="middle" font-size="10">V0</text><rect x="562.9" y="74" width="5.8" height="6" class="f-acc" stroke="none"/><line x1="585.9" y1="40" x2="585.9" y2="80" class="hair" stroke-width="1"/><text x="597.4" y="64" text-anchor="middle" font-size="10">K1</text><rect x="585.9" y="74" width="5.8" height="6" class="f-acc" stroke="none"/><line x1="609" y1="40" x2="609" y2="80" class="hair" stroke-width="1"/><text x="620.5" y="64" text-anchor="middle" font-size="10">V1</text><rect x="609" y="74" width="5.8" height="6" class="f-acc" stroke="none"/><text x="493.8" y="98" class="b" text-anchor="middle">text 1, 128 KB</text><text x="585.9" y="98" class="b" text-anchor="middle">text 2, 128 KB</text><text x="447.7" y="30" class="acc">stays between two calls</text><text x="20" y="98" class="mut">written once</text><text x="309.4" y="98" class="mut">free after every call</text><text x="447.7" y="114" class="mut" font-size="10">red: rows that are filled</text></svg>
```

**Figure 19.3.** The memory of the engine with two texts. Both programs use the same weights and the same arena.

<!-- code:lib/cached.js#session -->
```js
// one text. Its keys and values stay where they are between two calls
function session(e) {
  const names = [...e.read.fn.keep.values()], each = 4 * X.N * X.D;
  const state = Object.fromEntries(names.map((n, i) =>
    [n, e.end + i * each]));
  e.end += names.length * each;
  const more = e.end - e.memory.buffer.byteLength;
  if (more > 0) e.memory.grow(Math.ceil(more / 65536));
  const [read, add] = e.parts.map((p, i) => {
    const place = (b) => (p.blocks[b].data
      ? e.weightAt.get(p.blocks[b].data) : state[p.blocks[b].name]
        ?? e.arena + e.plans[i].at[b] - e.plans[i].base);
    return { x: place(p.input), y: place(p.output),
      calls: p.calls.map((c) => {
        const a = c.args.map((q) => (q === 'T' ? q : place(q.block)));
        return (T) => e.kernels[c.kernel](...a.map((q) =>
          (q === 'T' ? T : q)));
      }) };
  });
  const run = ({ x, y, calls }, ids, first, T, row) => {
    if (T > e.max) throw new Error(`no room for more than ${e.max}`);
    X.rows(ids, new Float32Array(e.memory.buffer, x, ids.length * X.D),
      first);
    for (const call of calls) call(T);
    text.length = T;
    return new Float32Array(e.memory.buffer, y + 4 * row * X.V, X.V);
  };
  const text = { length: 0, state,
    // the scores for the next character, after reading ids
    read: (ids) => run(read, ids, 0, ids.length, ids.length - 1),
    // and after one more character
    add: (id) => run(add, [id], text.length, text.length + 1, 0) };
  return text;
}
```

While text 1 is waiting for its next turn, text 2 can use the arena. Only the state has to stay. A new text costs 128 KB and no new kernels.

> **Exercise.** A user deletes the last ten characters of a text and writes something else. What has to be computed again? Nothing. The first rows are still valid. It is enough to set `length` back by ten. New rows overwrite the old ones.

## 19.5 What is gained

<!-- fig:19-transformers/time -->
```svg
<svg viewBox="0 0 620 232" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<line x1="64" y1="210" x2="564" y2="210" class="mut" stroke-width="0.6"/><text x="56" y="214" class="mut" text-anchor="end">10 µs</text><line x1="64" y1="186.9" x2="564" y2="186.9" class="hair" stroke-width="0.5"/><line x1="64" y1="173.4" x2="564" y2="173.4" class="hair" stroke-width="0.5"/><line x1="64" y1="163.8" x2="564" y2="163.8" class="hair" stroke-width="0.5"/><line x1="64" y1="156.4" x2="564" y2="156.4" class="hair" stroke-width="0.5"/><line x1="64" y1="150.3" x2="564" y2="150.3" class="hair" stroke-width="0.5"/><line x1="64" y1="145.2" x2="564" y2="145.2" class="hair" stroke-width="0.5"/><line x1="64" y1="140.8" x2="564" y2="140.8" class="hair" stroke-width="0.5"/><line x1="64" y1="136.8" x2="564" y2="136.8" class="hair" stroke-width="0.5"/><line x1="64" y1="133.3" x2="564" y2="133.3" class="mut" stroke-width="0.6"/><text x="56" y="137.3" class="mut" text-anchor="end">100 µs</text><line x1="64" y1="110.3" x2="564" y2="110.3" class="hair" stroke-width="0.5"/><line x1="64" y1="96.8" x2="564" y2="96.8" class="hair" stroke-width="0.5"/><line x1="64" y1="87.2" x2="564" y2="87.2" class="hair" stroke-width="0.5"/><line x1="64" y1="79.7" x2="564" y2="79.7" class="hair" stroke-width="0.5"/><line x1="64" y1="73.7" x2="564" y2="73.7" class="hair" stroke-width="0.5"/><line x1="64" y1="68.5" x2="564" y2="68.5" class="hair" stroke-width="0.5"/><line x1="64" y1="64.1" x2="564" y2="64.1" class="hair" stroke-width="0.5"/><line x1="64" y1="60.2" x2="564" y2="60.2" class="hair" stroke-width="0.5"/><line x1="64" y1="56.7" x2="564" y2="56.7" class="mut" stroke-width="0.6"/><text x="56" y="60.7" class="mut" text-anchor="end">1 ms</text><line x1="64" y1="33.6" x2="564" y2="33.6" class="hair" stroke-width="0.5"/><text x="67.9" y="227" class="mut" text-anchor="middle">1</text><text x="189" y="227" class="mut" text-anchor="middle">32</text><text x="314" y="227" class="mut" text-anchor="middle">64</text><text x="439" y="227" class="mut" text-anchor="middle">96</text><text x="564" y="227" class="mut" text-anchor="middle">128</text><path d="M67.9,204.5 L71.8,190.4 L79.6,170.2 L95.3,147.5 L126.5,123.9 L157.8,109.4 L189,99.5 L251.5,84.9 L314,72.8 L376.5,63.8 L439,56.6 L501.5,49.5 L564,43.8" class="ink" stroke-width="1.8" fill="none"/><path d="M67.9,204 L71.8,204.4 L79.6,204.5 L95.3,203.7 L126.5,202.4 L157.8,200.8 L189,199.6 L251.5,197.5 L314,195.5 L376.5,193.3 L439,191.2 L501.5,189.8 L564,187.7" class="acc" stroke-width="2.2" fill="none"/><text x="337.4" y="37.8">read the whole text again</text><text x="337.4" y="181.3" class="acc b">add one character</text><text x="578" y="227" class="mut">T</text><line x1="64" y1="210" x2="564" y2="210" class="ink" stroke-width="1"/></svg>
```

**Figure 19.4.** The time for the next character. The axis on the left is logarithmic.

At 128 characters a step takes {{us(cache.T.add[12], 0)}}, while reading the text again would take {{ms(cache.T.read[12] / 1000, 2)}}. The 100 characters of §19.1 need {{ms(cache.whole.kept / 1000, 1)}} instead of {{ms(cache.whole.again / 1000, 0)}}, a factor of {{n(cache.whole.again / cache.whole.kept, 0)}}. The text is the same to the letter.

The time still grows with the length, because attention goes over all earlier places. But it grows slowly: from {{us(cache.T.add[0], 0)}} at the first character to {{us(cache.T.add[12], 0)}} at the last.

> **Try it.** In [Continue a text](lab:play?id=write) you give the beginning. Switch the cache off and compare the speeds. Click on a character to see where the network was looking.

The cache has two limits. The network has places for 128 characters. When they are used up, our playground reads the last 64 again with new places, and none of the kept rows can be used. And the memory has to be there. For our network it is 1 KB per character, which nobody notices. For OPT-13B, a network with 13 billion weights, it is about 800 KB per piece of text, so that 2,000 pieces need 1.6 GB ([Kwon and others](lab:demo?id=vllm)).

## 19.6 Where the time goes in a large network

Large networks do not read single characters but pieces of words. Such a piece is called a **token**, and an average English word has a little more than one. Apart from that, they are built like ours.

Take a network with 8 billion weights of 16 bits, that is 16 GB, on the H100 of §5.1. What does a step need, for one text? Every weight takes part in one multiplication and one addition. That is 16 billion operations, and the GPU does 67,000 billion per second: 0.24 ms. But every weight must also be read from the memory once. At 3,350 GB per second this takes 4.8 ms.

So the arithmetic units are idle for 95 % of the time. A decode step is limited by memory, as in Chapter 1, and the network can write at most about 210 tokens per second, no matter how good the kernels are. In prefill it is different. There a weight that has been read is used for all tokens of the text, and the arithmetic is the limit.

There are two ways out. The first is to read fewer bytes. Chapter 12 rounded weights and activations to 8 bits, so that products could be computed faster. Here the products are not the problem. So only the weights are rounded, often to 4 bits, and each one is turned back into an ordinary number right after it was read. This is **weight-only quantization**. I tried it with our network:

| bits for each weight | steps | next character right |
|---|---|---:|
| 32 | | {{n(100 * cache.bits[0].right, 1)}} % |
| 8 | one for each column | {{n(100 * cache.bits[1].right, 1)}} % |
| 4 | one for each column | {{n(100 * cache.bits[2].right, 1)}} % |
| 4 | one for each 16 weights of a column | {{n(100 * cache.bits[3].right, 1)}} % |
| 3 | one for each 16 weights of a column | {{n(100 * cache.bits[4].right, 1)}} % |
| 2 | one for each 16 weights of a column | {{n(100 * cache.bits[5].right, 1)}} % |

With 8 bits nothing is lost. With 4 bits it matters how many weights share a step, and that a small network suffers more than a large one. The method AWQ first looks at which weights are multiplied by large activations, and protects these. It is made for 4 bits ([Lin and others](lab:demo?id=awq)). On the GPU above, 4 bits would mean 4 GB, 1.2 ms for each step, and about 840 tokens per second.

The second way is to use each weight more often while it is there. If 32 texts are written at the same time, a step still reads the weights once. This is the old idea of a batch, and it is more valuable here than anywhere else in this book.

## 19.7 A batch that changes at every step

But batches of texts have a difficulty that batches of pictures did not have. All pictures are finished after the same time. A text may be finished after 5 tokens or after 500, and nobody knows it in advance.

If a batch is formed once and then kept until the end, all have to wait for the longest text. A finished text keeps its seat and does nothing. And new requests wait outside although there are free seats.

Now the engine does only one step at a time, and between two steps the server can do what it wants. So it can form a new batch for every step. Who is finished leaves. Who is waiting gets the free seat, is read, and joins in. This is **continuous batching**.

<!-- fig:19-transformers/seats -->
```svg
<svg viewBox="0 0 690 206" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="70" y="21" class="b">formed once</text><text x="553" y="66">25 steps</text><text x="60" y="44" class="mut" text-anchor="end">seat 1</text><text x="60" y="66" class="mut" text-anchor="end">seat 2</text><text x="60" y="88" class="mut" text-anchor="end">seat 3</text><rect x="70" y="30" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="78.8" y="44" text-anchor="middle" font-size="10.5">A</text><rect x="70" y="52" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="78.8" y="66" text-anchor="middle" font-size="10.5">B</text><rect x="70" y="74" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="78.8" y="88" text-anchor="middle" font-size="10.5">C</text><rect x="89" y="30" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="97.8" y="44" text-anchor="middle" font-size="10.5">A</text><rect x="89" y="52" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="97.8" y="66" text-anchor="middle" font-size="10.5">B</text><rect x="89" y="74" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="97.8" y="88" text-anchor="middle" font-size="10.5">C</text><rect x="108" y="30" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="116.8" y="44" text-anchor="middle" font-size="10.5">A</text><rect x="108" y="52" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="116.8" y="66" text-anchor="middle" font-size="10.5">B</text><rect x="108" y="74" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="116.8" y="88" text-anchor="middle" font-size="10.5">C</text><rect x="127" y="30" width="17.5" height="20" class="f-paper" stroke="currentColor" stroke-width="0.4" stroke-dasharray="2 2"/><rect x="127" y="52" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="135.8" y="66" text-anchor="middle" font-size="10.5">B</text><rect x="127" y="74" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="135.8" y="88" text-anchor="middle" font-size="10.5">C</text><rect x="146" y="30" width="17.5" height="20" class="f-paper" stroke="currentColor" stroke-width="0.4" stroke-dasharray="2 2"/><rect x="146" y="52" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="154.8" y="66" text-anchor="middle" font-size="10.5">B</text><rect x="146" y="74" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="154.8" y="88" text-anchor="middle" font-size="10.5">C</text><rect x="165" y="30" width="17.5" height="20" class="f-paper" stroke="currentColor" stroke-width="0.4" stroke-dasharray="2 2"/><rect x="165" y="52" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="173.8" y="66" text-anchor="middle" font-size="10.5">B</text><rect x="165" y="74" width="17.5" height="20" class="f-paper" stroke="currentColor" stroke-width="0.4" stroke-dasharray="2 2"/><rect x="184" y="30" width="17.5" height="20" class="f-paper" stroke="currentColor" stroke-width="0.4" stroke-dasharray="2 2"/><rect x="184" y="52" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="192.8" y="66" text-anchor="middle" font-size="10.5">B</text><rect x="184" y="74" width="17.5" height="20" class="f-paper" stroke="currentColor" stroke-width="0.4" stroke-dasharray="2 2"/><rect x="203" y="30" width="17.5" height="20" class="f-paper" stroke="currentColor" stroke-width="0.4" stroke-dasharray="2 2"/><rect x="203" y="52" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="211.8" y="66" text-anchor="middle" font-size="10.5">B</text><rect x="203" y="74" width="17.5" height="20" class="f-paper" stroke="currentColor" stroke-width="0.4" stroke-dasharray="2 2"/><rect x="222" y="30" width="17.5" height="20" class="f-paper" stroke="currentColor" stroke-width="0.4" stroke-dasharray="2 2"/><rect x="222" y="52" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="230.8" y="66" text-anchor="middle" font-size="10.5">B</text><rect x="222" y="74" width="17.5" height="20" class="f-paper" stroke="currentColor" stroke-width="0.4" stroke-dasharray="2 2"/><rect x="241" y="30" width="17.5" height="20" class="f-paper" stroke="currentColor" stroke-width="0.4" stroke-dasharray="2 2"/><rect x="241" y="52" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="249.8" y="66" text-anchor="middle" font-size="10.5">B</text><rect x="241" y="74" width="17.5" height="20" class="f-paper" stroke="currentColor" stroke-width="0.4" stroke-dasharray="2 2"/><rect x="260" y="30" width="17.5" height="20" class="f-paper" stroke="currentColor" stroke-width="0.4" stroke-dasharray="2 2"/><rect x="260" y="52" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="268.8" y="66" text-anchor="middle" font-size="10.5">B</text><rect x="260" y="74" width="17.5" height="20" class="f-paper" stroke="currentColor" stroke-width="0.4" stroke-dasharray="2 2"/><rect x="279" y="30" width="17.5" height="20" class="f-paper" stroke="currentColor" stroke-width="0.4" stroke-dasharray="2 2"/><rect x="279" y="52" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="287.8" y="66" text-anchor="middle" font-size="10.5">B</text><rect x="279" y="74" width="17.5" height="20" class="f-paper" stroke="currentColor" stroke-width="0.4" stroke-dasharray="2 2"/><rect x="298" y="30" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="306.8" y="44" text-anchor="middle" font-size="10.5">D</text><rect x="298" y="52" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="306.8" y="66" text-anchor="middle" font-size="10.5">E</text><rect x="298" y="74" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="306.8" y="88" text-anchor="middle" font-size="10.5">F</text><rect x="317" y="30" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="325.8" y="44" text-anchor="middle" font-size="10.5">D</text><rect x="317" y="52" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="325.8" y="66" text-anchor="middle" font-size="10.5">E</text><rect x="317" y="74" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="325.8" y="88" text-anchor="middle" font-size="10.5">F</text><rect x="336" y="30" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="344.8" y="44" text-anchor="middle" font-size="10.5">D</text><rect x="336" y="52" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="344.8" y="66" text-anchor="middle" font-size="10.5">E</text><rect x="336" y="74" width="17.5" height="20" class="f-paper" stroke="currentColor" stroke-width="0.4" stroke-dasharray="2 2"/><rect x="355" y="30" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="363.8" y="44" text-anchor="middle" font-size="10.5">D</text><rect x="355" y="52" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="363.8" y="66" text-anchor="middle" font-size="10.5">E</text><rect x="355" y="74" width="17.5" height="20" class="f-paper" stroke="currentColor" stroke-width="0.4" stroke-dasharray="2 2"/><rect x="374" y="30" width="17.5" height="20" class="f-paper" stroke="currentColor" stroke-width="0.4" stroke-dasharray="2 2"/><rect x="374" y="52" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="382.8" y="66" text-anchor="middle" font-size="10.5">E</text><rect x="374" y="74" width="17.5" height="20" class="f-paper" stroke="currentColor" stroke-width="0.4" stroke-dasharray="2 2"/><rect x="393" y="30" width="17.5" height="20" class="f-paper" stroke="currentColor" stroke-width="0.4" stroke-dasharray="2 2"/><rect x="393" y="52" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="401.8" y="66" text-anchor="middle" font-size="10.5">E</text><rect x="393" y="74" width="17.5" height="20" class="f-paper" stroke="currentColor" stroke-width="0.4" stroke-dasharray="2 2"/><rect x="412" y="30" width="17.5" height="20" class="f-paper" stroke="currentColor" stroke-width="0.4" stroke-dasharray="2 2"/><rect x="412" y="52" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="420.8" y="66" text-anchor="middle" font-size="10.5">E</text><rect x="412" y="74" width="17.5" height="20" class="f-paper" stroke="currentColor" stroke-width="0.4" stroke-dasharray="2 2"/><rect x="431" y="30" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="439.8" y="44" text-anchor="middle" font-size="10.5">G</text><rect x="431" y="52" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="439.8" y="66" text-anchor="middle" font-size="10.5">H</text><rect x="450" y="30" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="458.8" y="44" text-anchor="middle" font-size="10.5">G</text><rect x="450" y="52" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="458.8" y="66" text-anchor="middle" font-size="10.5">H</text><rect x="469" y="30" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="477.8" y="44" text-anchor="middle" font-size="10.5">G</text><rect x="469" y="52" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="477.8" y="66" text-anchor="middle" font-size="10.5">H</text><rect x="488" y="30" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="496.8" y="44" text-anchor="middle" font-size="10.5">G</text><rect x="488" y="52" width="17.5" height="20" class="f-paper" stroke="currentColor" stroke-width="0.4" stroke-dasharray="2 2"/><rect x="507" y="30" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="515.8" y="44" text-anchor="middle" font-size="10.5">G</text><rect x="507" y="52" width="17.5" height="20" class="f-paper" stroke="currentColor" stroke-width="0.4" stroke-dasharray="2 2"/><rect x="526" y="30" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="534.8" y="44" text-anchor="middle" font-size="10.5">G</text><rect x="526" y="52" width="17.5" height="20" class="f-paper" stroke="currentColor" stroke-width="0.4" stroke-dasharray="2 2"/><text x="70" y="125" class="b">refilled at every step</text><text x="363" y="170" class="acc b">15 steps</text><text x="60" y="148" class="mut" text-anchor="end">seat 1</text><text x="60" y="170" class="mut" text-anchor="end">seat 2</text><text x="60" y="192" class="mut" text-anchor="end">seat 3</text><rect x="70" y="134" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="78.8" y="148" text-anchor="middle" font-size="10.5">A</text><rect x="70" y="156" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="78.8" y="170" text-anchor="middle" font-size="10.5">B</text><rect x="70" y="178" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="78.8" y="192" text-anchor="middle" font-size="10.5">C</text><rect x="89" y="134" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="97.8" y="148" text-anchor="middle" font-size="10.5">A</text><rect x="89" y="156" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="97.8" y="170" text-anchor="middle" font-size="10.5">B</text><rect x="89" y="178" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="97.8" y="192" text-anchor="middle" font-size="10.5">C</text><rect x="108" y="134" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="116.8" y="148" text-anchor="middle" font-size="10.5">A</text><rect x="108" y="156" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="116.8" y="170" text-anchor="middle" font-size="10.5">B</text><rect x="108" y="178" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="116.8" y="192" text-anchor="middle" font-size="10.5">C</text><rect x="127" y="156" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="135.8" y="170" text-anchor="middle" font-size="10.5">B</text><rect x="127" y="178" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="135.8" y="192" text-anchor="middle" font-size="10.5">C</text><rect x="127" y="134" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="135.8" y="148" text-anchor="middle" font-size="10.5">D</text><rect x="146" y="156" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="154.8" y="170" text-anchor="middle" font-size="10.5">B</text><rect x="146" y="178" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="154.8" y="192" text-anchor="middle" font-size="10.5">C</text><rect x="146" y="134" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="154.8" y="148" text-anchor="middle" font-size="10.5">D</text><rect x="165" y="156" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="173.8" y="170" text-anchor="middle" font-size="10.5">B</text><rect x="165" y="134" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="173.8" y="148" text-anchor="middle" font-size="10.5">D</text><rect x="165" y="178" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="173.8" y="192" text-anchor="middle" font-size="10.5">E</text><rect x="184" y="156" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="192.8" y="170" text-anchor="middle" font-size="10.5">B</text><rect x="184" y="134" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="192.8" y="148" text-anchor="middle" font-size="10.5">D</text><rect x="184" y="178" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="192.8" y="192" text-anchor="middle" font-size="10.5">E</text><rect x="203" y="156" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="211.8" y="170" text-anchor="middle" font-size="10.5">B</text><rect x="203" y="178" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="211.8" y="192" text-anchor="middle" font-size="10.5">E</text><rect x="203" y="134" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="211.8" y="148" text-anchor="middle" font-size="10.5">F</text><rect x="222" y="156" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="230.8" y="170" text-anchor="middle" font-size="10.5">B</text><rect x="222" y="178" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="230.8" y="192" text-anchor="middle" font-size="10.5">E</text><rect x="222" y="134" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="230.8" y="148" text-anchor="middle" font-size="10.5">F</text><rect x="241" y="156" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="249.8" y="170" text-anchor="middle" font-size="10.5">B</text><rect x="241" y="178" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="249.8" y="192" text-anchor="middle" font-size="10.5">E</text><rect x="241" y="134" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="249.8" y="148" text-anchor="middle" font-size="10.5">G</text><rect x="260" y="156" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="268.8" y="170" text-anchor="middle" font-size="10.5">B</text><rect x="260" y="178" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="268.8" y="192" text-anchor="middle" font-size="10.5">E</text><rect x="260" y="134" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="268.8" y="148" text-anchor="middle" font-size="10.5">G</text><rect x="279" y="156" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="287.8" y="170" text-anchor="middle" font-size="10.5">B</text><rect x="279" y="178" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="287.8" y="192" text-anchor="middle" font-size="10.5">E</text><rect x="279" y="134" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="287.8" y="148" text-anchor="middle" font-size="10.5">G</text><rect x="298" y="134" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="306.8" y="148" text-anchor="middle" font-size="10.5">G</text><rect x="298" y="156" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="306.8" y="170" text-anchor="middle" font-size="10.5">H</text><rect x="317" y="134" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="325.8" y="148" text-anchor="middle" font-size="10.5">G</text><rect x="317" y="156" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="325.8" y="170" text-anchor="middle" font-size="10.5">H</text><rect x="336" y="134" width="17.5" height="20" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="344.8" y="148" text-anchor="middle" font-size="10.5">G</text><rect x="336" y="156" width="17.5" height="20" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="344.8" y="170" text-anchor="middle" font-size="10.5">H</text></svg>
```

**Figure 19.5.** Eight texts, A to H, on three seats. Dashed: the seat waits for the others.

<!-- code:lib/steps.js#steps -->
```js
// requests: { at, read, write }: when it comes, how many characters it
// brings, how many it wants. cost(read, texts): µs for one step.
// refill: may a new text take a free seat while the others go on?
function steps(requests, { seats, cost, refill }) {
  const waiting = requests.map((r, id) => ({ ...r, id }));
  const done = [], log = [];
  let now = 0, active = [];
  while (waiting.length || active.length) {
    if (!active.length) now = Math.max(now, waiting[0].at);
    let read = 0;
    if (refill || !active.length)
      while (active.length < seats && waiting[0]?.at <= now) {
        const r = waiting.shift();
        active.push({ ...r, left: r.write, start: now });
        read += r.read;
      }
    const took = cost(read, active.length);
    log.push({ start: now, end: now + took, read,
      active: active.map((r) => ({ ...r })) });
    now += took;
    for (const r of active) {
      if (r.left === r.write) r.first = now;
      if (--r.left === 0) done.push({ ...r, end: now });
    }
    // without refill a finished text keeps its seat until all are done
    active = refill ? active.filter((r) => r.left > 0)
      : active.some((r) => r.left > 0) ? active : [];
  }
  return { done, log, end: now };
}
```

For the GPU above I assume 4.8 ms for a step, plus 0.1 ms for each text and 0.03 ms for each token that is read. Requests bring 300 tokens and want 200, on average. Most want fewer, and a few want many more. There are 32 seats.

| a request every | the batch is | tokens per second | seats that write | until the first token, median |
|---|---|---:|---:|---:|
| 200 ms | formed once | {{n(cache.load[200000].once.perSecond, 0)}} | {{pct(cache.load[200000].once.useful)}} | too long |
| | refilled | {{n(cache.load[200000].always.perSecond, 0)}} | {{pct(cache.load[200000].always.useful)}} | {{n(cache.load[200000].always.first50 / 1000, 0)}} ms |
| 80 ms | formed once | {{n(cache.load[80000].once.perSecond, 0)}} | {{pct(cache.load[80000].once.useful)}} | too long |
| | refilled | {{n(cache.load[80000].always.perSecond, 0)}} | {{pct(cache.load[80000].always.useful)}} | {{n(cache.load[80000].always.first50 / 1000, 0)}} ms |
| 40 ms | formed once | {{n(cache.load[40000].once.perSecond, 0)}} | {{pct(cache.load[40000].once.useful)}} | too long |
| | refilled | {{n(cache.load[40000].always.perSecond, 0)}} | {{pct(cache.load[40000].always.useful)}} | too long |

*Too long* means that more requests come than can be answered, and the queue grows without end. If the batch is formed once, three quarters of the seats are idle, and even a request every 200 ms is too much. With refilling, the same GPU with the same kernels writes almost four times as many tokens. The paper that introduced this compares it with an older server for a very large network, and reports 37 times as much at the same latency ([Yu and others](lab:demo?id=orca)).

> **Try it.** [This sketch](lab:sketch?id=19-transformers/seats) shows the seats of a batch over time. Let the requests bring 4,000 characters, and look at the red marks.

The red marks show the price. While a long text is being read, all others stand still. Their readers see the writing stop for a moment. The remedy is to read long texts in pieces, one in each step, between the tokens of the others ([Agrawal and others](lab:demo?id=sarathi)).

For the engine, all this means that a batch consists of texts of different lengths. Each row of the batch has its own T. The matrix products do not care. Only attention has to know which keys belong to which row.

## 19.8 Memory in pages

How much memory should a new text get? Nobody knows how long it will become. Our `session` reserves room for the greatest length at once. If the greatest length is 2,048 tokens and most texts have 300, six sevenths of the memory are empty. In the servers of 2023 only 20 to 38 % of the memory for the cache actually held keys and values ([Kwon and others](lab:demo?id=vllm)). And since the memory decides how many texts fit into a batch, this waste costs speed.

Operating systems solved the same problem long ago. They divide memory into **pages** of equal size, and give a program one page after the other as it needs them. A table says which pages belong to it, and in which order. They do not have to be next to each other.

<!-- code:lib/pages.js#pages -->
```js
const SIZE = 16;                          // characters in a page
class Pages {
  constructor(count) {
    this.free = Array.from({ length: count }, (_, i) => count - 1 - i);
    this.users = new Array(count).fill(0);
  }
  take() {
    if (!this.free.length) throw new Error('no page is free');
    const p = this.free.pop();
    this.users[p] = 1;
    return p;
  }
  // room for one more character; returns [page, place in the page]
  add(text) {
    const place = text.length % SIZE, last = text.pages.length - 1;
    if (place === 0) text.pages.push(this.take());
    else if (this.users[text.pages[last]] > 1) {
      this.users[text.pages[last]]--;     // others read it too: before
      const mine = this.take();           // writing, make a copy
      this.copy?.(text.pages[last], mine);
      text.pages[last] = mine;
    }
    text.length++;
    return [text.pages.at(-1), place];
  }
  // a second text that begins like this one
  fork({ length, pages }) {
    for (const p of pages) this.users[p]++;
    return { length, pages: [...pages] };
  }
  release(text) {
    for (const p of text.pages) if (--this.users[p] === 0) this.free.push(p);
    text.pages = [];
  }
}
```

<!-- walk:19-transformers/pages -->

**Walkthrough 19.1.** Three texts. The third one begins like the first.

A text now wastes less than one page. And there is a second gain. Many requests begin with the same words, for example with the same instructions for the assistant. Their keys and values are equal, so they can be shared. Each page counts its users, and it is copied only when somebody wants to write to it.

The price is paid by the kernel. It used to walk through the keys from the first to the last. Now it has to look into the table every 16 places. In vLLM, the server that introduced this method, the attention kernel became 20 to 26 % slower by it, and the whole server two to four times as fast ([Kwon and others](lab:demo?id=vllm)). It can also be done without a new kernel. The processor translates addresses with a table of its own anyway. If the pages are entered there, they look to the kernel as if they were one behind the other ([Prabhu and others](lab:demo?id=vattention)).

## 19.9 More than one device

The largest networks do not fit into the memory of one GPU. There are three ways to use several:

| what is divided | how | what travels between the devices |
|---|---|---|
| the texts | every device has the whole network and its own texts | nothing |
| the blocks | the first device computes blocks 1 to 20, the second blocks 21 to 40 | one row for each token, once |
| the matrices | every device has a part of the columns of each matrix | sums, twice in each block |

The first way needs a network that fits. The second lets every device wait for the one before it, unless there are enough texts to keep all busy. The third is the usual one within a machine. The heads of attention are independent of each other, so each device can take some of them. Each computes a part of every sum, and then the parts are added across all devices. This happens twice in each block: once after attention and once after the two products ([Shoeybi and others](lab:demo?id=megatron)).

With the third way, a step reads only a fraction of the weights on each device, and all read at the same time. But each of these sums is a point where all devices wait for each other. For a compiler, a network that is divided in this way is an ordinary graph for each device, with an additional operation that adds up.

There is one more way to use idle arithmetic. A small network guesses the next few tokens. The large one checks them all at once, as if it were reading them, and keeps those that it would have written itself. Reading five tokens costs hardly more than writing one. The text does not change, and its authors report two to three times the speed ([Leviathan and others](lab:demo?id=speculative)).

## 19.10 Is a compiler still needed?

TensorRT-LLM is NVIDIA's program for exactly this task. As the name says, it began with TensorRT: one built an engine from a network and then started a server with it. Since version 1.0 it has used PyTorch by default ([NVIDIA](lab:demo?id=trtllm1)). In version 1.3 the part with TensorRT was removed, together with the command that builds an engine ([NVIDIA](lab:demo?id=trtllm13)).

The release notes give no reason. But this chapter lets us guess at some.

- **There is little left to choose.** A transformer consists of a few kinds of kernels, and the same block is repeated dozens of times. Attention and matrix products take nearly all of the time. Experts write these kernels by hand, for every new GPU.
- **There is little to fuse and to plan.** The best kernels are opaque. The arena of a decode step is tiny. For ours it is {{n(cache.memory.add, 0)}} bytes, while the cache of a single text has 128 KB.
- **The important decisions are made at run time.** Who sits in the batch, who gets a page, who shares one, how much is read in the next step: the server decides this hundreds of times per second. An engine file cannot contain it.
- **Building takes time.** New networks appear every week, with small changes in every one. Whoever loads weights directly into finished kernels can try them the same day.

So the compiler has moved to other places. It is still in the kernels, as the generators of Part II. It is in PyTorch, which compiles parts of a network (§18.8), and whose orders can be recorded (§16.2). TensorRT itself has learned the operations of this chapter, and NVIDIA's program for language models on small devices is still built on it ([TensorRT Edge-LLM](lab:demo?id=edgellm)). There a network runs for years without change. And for networks that are not transformers, all of this book remains as it was.

This is not a law. A compiler pays off if a network runs many more times than it is changed, if its kernels are many and different, and if the decisions can be made before the first request. When you meet the next kind of network, these are the questions to ask.

## 19.11 Where the compiler stands

```text
$ minirt time text --chapter 19
chapter                      kernels      T = 1     T = 16    T = 128   memory
{{standText(19)}}
```

The last row is a single character that is added to a text of T − 1. The memory is the arena. Every text needs 128 KB more for its keys and values.

## 19.12 Toward a reusable API

```js
// lib/attend.js
pass                                // 16 operations → attend
kernel({ only })                    // all rows, or only the last one
// lib/cached.js
reading()  adding(all)              // the network for both phases
build({ read, add })                // two programs, one set of kernels
engine(built)                       // memory with the weights in it
session(engine)                     // → { read(ids), add(id), length }
// lib/steps.js
steps(requests, { seats, cost, refill })     // → { done, log }
// lib/pages.js
new Pages(count)                    // add(text) fork(text) release(text)
```

## Key points

- Attention can be computed in one pass, with two sums that grow together. Then no matrix with a number for each pair of places is needed.
- Because no place looks ahead, keys and values never change once they are computed. Keeping them turns a step from T rows into one.
- Keys and values are state. They live longer than the arena and shorter than the weights, and each text has its own.
- Writing one token at a time is limited by reading the weights. Fewer bits for each weight and more texts for each step are the two remedies.
- A batch that is formed anew at every step keeps all seats busy.
- Pages waste little memory and can be shared, and the attention kernel must follow a table.
- Ahead-of-time compilation pays off when many different kernels are chosen once and run often. Large transformers offer little of that.

## Further reading

- [vLLM](lab:demo?id=vllm) introduces pages for the cache, and explains clearly where memory was wasted before.
- [Orca](lab:demo?id=orca) is the paper on batches that change at every step.
- [FlashAttention](lab:demo?id=flash) treats attention as a question of memory traffic.
- [vAttention](lab:demo?id=vattention) shows what pages cost in the kernel, and how the memory hardware can do the work.
- [TensorRT: KV Cache](lab:demo?id=trtkv) and [Fused Attention](lab:demo?id=trtfused) describe the operations of this chapter in TensorRT.
