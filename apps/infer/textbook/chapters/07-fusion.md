# Fusion

The second network runs in 32 steps. Nine of them are convolutions and matrix products. The other 23 add a constant, take a maximum or move numbers, and each of them reads a whole tensor from memory and writes a whole tensor back. This chapter lets the kernels that do the real work take care of these small operations on the way. That was called fusion in Chapter 1, where §1.5 did it by hand for three operations.

Two questions make it interesting. When is it allowed? There is one case in which merging two innocent operations makes a network impossible to run. And when does it pay? The answer turns out to depend on the machine, so that the same network should be cut differently for a processor and for a GPU.

<!-- fig:07-fusion/map -->
```svg
<svg viewBox="0 0 680 264" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="14" y="18" class="lbl mut">build phase: once, for one network and one device</text><text x="14" y="56" class="b">pictures.onnx</text><line x1="94" y1="52" x2="109" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="112" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="160" y="50" class="b" text-anchor="middle">read ONNX</text><text x="160" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 2</text><rect x="226" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="274" y="50" class="b" text-anchor="middle">IR</text><text x="274" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 3</text><line x1="208" y1="52" x2="223" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="340" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="388" y="50" class="b" text-anchor="middle">rewrite</text><text x="388" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 4</text><line x1="322" y1="52" x2="337" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="454" y="32" width="96" height="40" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="502" y="50" class="b" text-anchor="middle">fewer bits</text><text x="502" y="65" class="mut" text-anchor="middle" font-size="10">Chapters 12, 13</text><line x1="436" y1="52" x2="451" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="568" y="32" width="96" height="40" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="568" y="32" width="96" height="40" fill="none" class="acc" stroke-width="2"/><text x="616" y="50" class="b acc" text-anchor="middle">fuse</text><text x="616" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 7</text><line x1="550" y1="52" x2="565" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="226" y="84" width="438" height="28" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="445" y="102" text-anchor="middle" font-size="10.5">checked after every step: verifier, interpreter, random networks (Chapter 3)</text><line x1="274" y1="72" x2="274" y2="84" class="mut dash" stroke-width="1"/><line x1="388" y1="72" x2="388" y2="84" class="mut dash" stroke-width="1"/><line x1="502" y1="72" x2="502" y2="84" class="mut dash" stroke-width="1"/><line x1="616" y1="72" x2="616" y2="84" class="mut dash" stroke-width="1"/><path d="M664,52 H672 V122 H171 V126" class="ink" stroke-width="1" fill="none"/><line x1="171" y1="122" x2="171" y2="135" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="112" y="138" width="118" height="40" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="171" y="156" class="b" text-anchor="middle">choose kernels</text><text x="171" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 10, 11</text><rect x="254" y="138" width="118" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="313" y="156" class="b" text-anchor="middle">generate code</text><text x="313" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 6, 8, 9</text><line x1="230" y1="158" x2="251" y2="158" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="396" y="138" width="118" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="455" y="156" class="b" text-anchor="middle">execution plan</text><text x="455" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 2, 14</text><line x1="372" y1="158" x2="393" y2="158" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="538" y="138" width="118" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="597" y="156" class="b" text-anchor="middle">write the file</text><text x="597" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 2, 15</text><line x1="514" y1="158" x2="535" y2="158" class="ink" stroke-width="1" marker-end="url(#ar)"/><path d="M597,178 V192 H345 V194" class="acc" stroke-width="1.4" fill="none"/><line x1="345" y1="192" x2="345" y2="211" class="acc" stroke-width="1.4" marker-end="url(#ara)"/><text x="357" y="207" class="acc b">pictures.engine</text><line x1="14" y1="198" x2="330" y2="198" class="mut dash" stroke-width="1"/><line x1="462" y1="198" x2="666" y2="198" class="mut dash" stroke-width="1"/><text x="14" y="232" class="lbl mut">run phase: for every request</text><rect x="254" y="214" width="182" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="345" y="232" class="b" text-anchor="middle">runtime</text><text x="345" y="247" class="mut" text-anchor="middle" font-size="10">Chapters 2, 15, 16</text><line x1="176" y1="246" x2="250" y2="246" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="170" y="250" text-anchor="end">x [1, 32, 32, 1]</text><line x1="436" y1="234" x2="506" y2="234" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="514" y="238">y [1, 10]</text></svg>
```

**Figure 7.0.** The map. This chapter decides which operations share a kernel. It works on the descriptions of Chapter 6, before any code is generated.

## 7.1 Four loops for one formula

Many networks use a function that lets large numbers pass and damps small ones, such as

    y = x · max(0.2 · x + 0.5, 0)

A framework exports it as four operations, because it only has operations for single steps. Chapter 6 generates four kernels:

```
t[i,j] = x[i,j] * c[]
u[i,j] = t[i,j] + d[]
v[i,j] = max(u[i,j], 0)
y[i,j] = x[i,j] * v[i,j]
```

`c[]` is a tensor without dimensions, a single number. For each element of x, these kernels read five numbers from memory and write four. Three of the four are written only to be read again by the next kernel. If the tensor is larger than the cache, they travel to the main memory and back.

<!-- fig:07-fusion/passes -->
```svg
<svg viewBox="0 0 680 230" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="14" y="18" class="b">four kernels</text><text x="430" y="18" class="b">one kernel</text><rect x="30" y="34" width="20" height="150" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="40" y="200" class="b" text-anchor="middle">x</text><rect x="114" y="34" width="20" height="150" class="f-acc"/><text x="124" y="200" class="b" text-anchor="middle">t</text><rect x="198" y="34" width="20" height="150" class="f-acc"/><text x="208" y="200" class="b" text-anchor="middle">u</text><rect x="282" y="34" width="20" height="150" class="f-acc"/><text x="292" y="200" class="b" text-anchor="middle">v</text><rect x="366" y="34" width="20" height="150" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="376" y="200" class="b" text-anchor="middle">y</text><line x1="52" y1="58" x2="111" y2="58" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="52" y1="98" x2="111" y2="98" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="52" y1="138" x2="111" y2="138" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><text x="81.5" y="48" text-anchor="middle" font-size="10">x · c</text><text x="81.5" y="178" class="mut" text-anchor="middle" font-size="9.5">walk 1</text><line x1="136" y1="58" x2="195" y2="58" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="136" y1="98" x2="195" y2="98" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="136" y1="138" x2="195" y2="138" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><text x="165.5" y="48" text-anchor="middle" font-size="10">t + d</text><text x="165.5" y="178" class="mut" text-anchor="middle" font-size="9.5">walk 2</text><line x1="220" y1="58" x2="279" y2="58" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="220" y1="98" x2="279" y2="98" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="220" y1="138" x2="279" y2="138" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><text x="249.5" y="48" text-anchor="middle" font-size="10">max(u, 0)</text><text x="249.5" y="178" class="mut" text-anchor="middle" font-size="9.5">walk 3</text><line x1="304" y1="58" x2="363" y2="58" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="304" y1="98" x2="363" y2="98" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="304" y1="138" x2="363" y2="138" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><text x="333.5" y="48" text-anchor="middle" font-size="10">x · v</text><text x="333.5" y="178" class="mut" text-anchor="middle" font-size="9.5">walk 4</text><rect x="446" y="34" width="20" height="150" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="456" y="200" class="b" text-anchor="middle">x</text><rect x="630" y="34" width="20" height="150" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="640" y="200" class="b" text-anchor="middle">y</text><line x1="468" y1="58" x2="627" y2="58" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="468" y1="98" x2="627" y2="98" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><line x1="468" y1="138" x2="627" y2="138" class="ink" stroke-width="0.9" marker-end="url(#ar)"/><rect x="484" y="68" width="128" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="548" y="83" text-anchor="middle" font-size="10.5">x · max(x · c + d, 0)</text><text x="548" y="178" class="mut" text-anchor="middle" font-size="9.5">one walk</text><text x="14" y="220" class="acc">red: tensors that are written only to be read by the next kernel</text></svg>
```

**Figure 7.1.** Four kernels walk over the memory one after the other. The three tensors in the middle exist only to pass numbers on. After the merge there is one walk, and the numbers in the middle stay in registers.

## 7.2 Putting one description into another

With index notation, merging is substitution. The second line reads `t[i,j]`. The first line says what `t[i,j]` is. Replace the one by the other:

```
u[i,j] = x[i,j] * c[] + d[]
```

Do it twice more, and one line is left:

```
y[i,j] = x[i,j] * max(x[i,j] * c[] + d[], 0)
```

The indices need not be the same. If a transpose computes `t[i,j] = x[j,i]`, and another kernel reads `t[i,k]`, then it now reads `x[k,i]`. The variables of the first description are replaced by whatever stands in the brackets of the second. So a transpose disappears completely: it becomes a different way to read.

Here is the substitution as a function. A producer `p` makes a tensor, and a consumer `c` reads it:

<!-- code:lib/fuse.js#inline -->
```js
// c, with every read of p's result replaced by p's formula
const inline = (p, c) => mapReads(c.d, (e) =>
  (c.value[e.buf] === p.out
    ? at(p.d, p.d.vars, lined(p, c, e)) : e));
```

`mapReads` goes through the reads in a description and replaces them. `at(p.d, p.d.vars, index)` is the right side of p's line with its variables replaced by `index`. (`lined` returns the index of the read, adjusted if a reshape stands between the two.)

Nothing else has to be written. The generator of Chapter 6 takes the merged description, and any schedule that fits. These are the times for our formula:

| numbers in x | four kernels | one kernel | |
|---:|---:|---:|---:|
| {{n(fuse.gate[0].n)}} | {{us(fuse.gate[0].four)}} | {{us(fuse.gate[0].one)}} | {{times(fuse.gate[0].four, fuse.gate[0].one)}}× |
| {{n(fuse.gate[1].n)}} | {{us(fuse.gate[1].four)}} | {{us(fuse.gate[1].one)}} | {{times(fuse.gate[1].four, fuse.gate[1].one)}}× |
| {{n(fuse.gate[2].n)}} | {{us(fuse.gate[2].four)}} | {{us(fuse.gate[2].one)}} | {{times(fuse.gate[2].four, fuse.gate[2].one)}}× |

As long as everything fits into the cache, the gain is moderate, because the arithmetic is the same and loading from the cache is fast. When the tensors are larger than the cache, memory decides, and one walk is much better than four.

> **Try it.** [This sketch](lab:sketch?id=07-fusion/passes&fused=false) plays the walks over a small memory with an even smaller cache, and counts the lines that have to be fetched. Make the tensor just fit into the cache and then a little larger.

## 7.3 After a sum

A convolution is followed by the addition of a constant per channel and by relu. A sum cannot be substituted like a formula, but the operations that follow it can be done at the moment when the sum is finished:

```
y[n,d,p,q] =
  max((sum(c,i,j) a[n,c,p+i-1,q+j-1] * b[d,c,i,j]) + e[d,0,0], 0)
```

The brackets show where the sum ends. `a` is the picture, `b` the filter, and `e` holds the constant of each channel. (The compiler names the tensors of a kernel a, b, e, f and so on. It leaves out c, d and the other letters that are used as indices.)

The kernel holds each finished sum in a register. It adds, compares, and only then writes the result to memory. This is called an **epilogue**. It costs two more instructions per result and saves four walks over the tensor: two reads and two writes.

This is allowed under one condition. The consumer must read exactly the element that the sum has just produced, and it may not have a sum itself. If it reads any other element, such as the neighbour to the left, that one may not be finished. The complete function checks this:

<!-- code:lib/fuse.js#merge -->
```js
function merge(p, c) {
  const reads = readsOf(c, p.out);
  if (reads.some((e) => padded(c, e) || !lined(p, c, e))) return null;
  if (p.d.sum) {
    // p's sum becomes the sum of the whole: c may not have one,
    // and must read exactly the element that it computes
    const same = reads.length === 1 && !c.d.sum
      && reads[0].buf === p.d.out
      && reads[0].index.every((x, i) => L.text(x) === c.d.vars[i]
        || c.table[c.d.out][i] === 1);
    if (!same) return null;
    c = { ...c, d: rename(c.d, to(c.d.vars, p.d.vars)) };
  }
  const d = inline(p, c);
  return { d: ranged({ ...d, sum: p.d.sum ?? d.sum }, p, c), out: c.out,
    table: { ...p.table, ...c.table }, value: { ...p.value, ...c.value },
    of: [...p.of, ...c.of], heavy: p.heavy ?? c.heavy };
}
```

A kernel is more than its line here. `table` holds the shapes of its tensors, `value` says which values of the IR they stand for, and `of` lists the operations it does the work of. If a merge is not possible, the function returns null. One more case is refused in the first lines: a consumer that reads p's result with padding.

The epilogue can also read other tensors. In a residual block, the result of the second convolution is added to the value that took the shortcut. The kernel then reads one more input, and the whole block becomes two kernels:

```
y[n,d,p,q] = max(e[0,d,p,q] + ((sum(c,i,j) …) + f[d,0,0]), 0)
```

Here `e` is the value that took the shortcut, and `f` holds the constants.

> **Exercise.** A kernel computes `t[i,j] = sum(k) a[i,k] * b[k,j]`. Which of these may be merged into it as an epilogue? (a) `y[i,j] = t[i,j] * t[i,j]`, (b) `y[j,i] = t[i,j]`, (c) `y[i,j] = t[i,j] - t[i,0]`. Only (a) is possible in general, though our `merge` refuses it, because it counts reads and finds two. For (b) the result lies in a different order, which would be possible with some care. In (c), `t[i,0]` is finished only if j starts with 0 and nothing runs at the same time.

## 7.4 A cycle

So far every kernel had one result. It is tempting to go further. In the second network, relu produces a value x that is used twice: by the first convolution of a residual block, and by the addition at the end of it. Relu and the addition are both simple walks over tensors of the same shape. Could one kernel do both, and deliver two results?

<!-- fig:07-fusion/cycle -->
```svg
<svg viewBox="0 0 680 238" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="14" y="18" class="b">the block</text><text x="370" y="18" class="b">relu and add merged</text><rect x="112" y="34" width="76" height="24" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="150" y="50" class="b" text-anchor="middle">relu</text><rect x="112" y="90" width="76" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="150" y="106" class="b" text-anchor="middle">conv</text><rect x="112" y="146" width="76" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="150" y="162" class="b" text-anchor="middle">conv</text><rect x="112" y="202" width="76" height="24" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="150" y="218" class="b" text-anchor="middle">add</text><line x1="150" y1="58" x2="150" y2="87" class="ink" stroke-width="1" marker-end="url(#ar)"/><line x1="150" y1="114" x2="150" y2="143" class="ink" stroke-width="1" marker-end="url(#ar)"/><line x1="150" y1="170" x2="150" y2="199" class="ink" stroke-width="1" marker-end="url(#ar)"/><path d="M188,46 H232 V214 H191" class="ink" stroke-width="1.1" fill="none"/><path d="M191,214 l7,-3.4 v6.8 z" class="f-ink"/><text x="238" y="134" class="mut">shortcut</text><rect x="420" y="60" width="110" height="130" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="475" y="120" class="b" text-anchor="middle">relu</text><text x="475" y="138" class="b" text-anchor="middle">and add</text><rect x="572" y="78" width="76" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="610" y="94" class="b" text-anchor="middle">conv</text><rect x="572" y="148" width="76" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="610" y="164" class="b" text-anchor="middle">conv</text><line x1="530" y1="90" x2="569" y2="90" class="acc" stroke-width="1.6" marker-end="url(#ara)"/><line x1="610" y1="102" x2="610" y2="145" class="acc" stroke-width="1.6" marker-end="url(#ara)"/><line x1="572" y1="160" x2="533" y2="160" class="acc" stroke-width="1.6" marker-end="url(#ara)"/><text x="551" y="82" class="acc b" text-anchor="middle">x</text><text x="372" y="220" class="acc">each needs a result of the other</text></svg>
```

**Figure 7.2.** Left, a residual block. Right, the same block after relu and the addition were merged. The merged kernel needs the result of the convolutions, and the convolutions need a result of the merged kernel. There is no order in which these can run.

A set of operations that is to become one kernel must have this property: a path that leaves the set never comes back. Such a set is **convex**. If a path leaves and returns, then something outside has to run after the kernel has started and before it has finished.

Checking it is a search through the graph, from every result of the set along the users. Many compilers do that search each time they consider a merge. For ours there is a simpler way. If every operation in the set, apart from the last, is used only inside the set, then a path can leave only through the last one. It cannot come back, since whatever it returns to would depend on the last operation and also come before it. The graph of a network has no such cycle. So for kernels with one result, it is enough to count users.

> **Try it.** In [the grouping sketch](lab:sketch?id=07-fusion/convex&relu=true&add=true) you choose which operations of a residual block become one kernel. It shows the merged graph and an order to run it in, or the cycle.

## 7.5 Is anything computed twice?

A value with two users can still be merged into both, if each kernel computes its own copy. And a formula can be put inside a sum. The first two steps of the network prepare the picture, y = x · b + e with two constants. Merged into the first convolution, the line reads

```
… (sum(c,i,j) (a[0,p+i-2,q+j-2,0] * b[] + e[]) * f[d,c,i,j]) …
```

It is correct. But each pixel is used by a filter of 5 × 5 in eight channels, and in every one of these terms it is prepared again. That is 200 times instead of once.

So before merging, count how often each element of the producer would be computed. It is the number of times that the consumer reads it: all steps of the consumer's loops divided by the size of the tensor. For the convolution this gives 200, for a transpose inside a matrix product with 32 columns 32, and for the average at the end of the network 1, although it contains a sum.

This suggests a rule: merge if nothing is computed more than once. A producer without arithmetic, like the transpose, is always merged, because reading in another order can be repeated for free.

<!-- code:lib/fuse.js#fuse -->
```js
const POLICY = {
  none: () => false,
  // only operations that follow a sum, or each other
  chains: (p, c, users) => users === 1 && !p.d.sum && !c.d.sum,
  // the rule of this chapter: nothing is computed more than once
  once: (p, c, users) => users === 1
    && (repeats(p, c) <= 1 || arithmetic(p.d.value) === 0),
};
function fuse(kernels, wanted = POLICY.once, join = merge) {
  let list = [...kernels];
  const { result } = kernels;
  const usersOf = (p) => list.filter((c) => readsOf(c, p.out).length);
  const round = (from) => {
    for (const p of [...list]) {
      if (!list.includes(p) || !from(p)) continue;
      for (let k = p; ;) {              // k grows as long as it can
        const users = usersOf(k), c = users[0];
        const n = users.length + (k.out === result ? 1 : 0);
        const big = c && wanted(k, c, n) && join(k, c);
        if (!big || n > 1) break;
        list = list.filter((q) => q !== k).map((q) =>
          (q === c ? big : q));
        k = big;
      }
    }
  };
  round((p) => p.d.sum);      // first what follows a sum,
  round((p) => !p.d.sum);     // then the rest
  return Object.assign(list, { result, params: kernels.params,
    types: kernels.types });
}
```

The function goes over the kernels twice. The first time, every kernel with a sum collects what follows it. The second time, what remains is merged with its user. The order matters. If the average came first, it would take the relu in front of it, and the matrix product before that would be left with nothing to collect.

<!-- walk:07-fusion/groups -->

**Walkthrough 7.1.** The kernels of the second network during the merge. Boxes of one frame are one kernel. 32 steps become 11.

## 7.6 A model instead of a rule

"Nothing twice" is a good rule for a processor. Is it one for a GPU? There, starting a kernel costs about 3 µs (§5.8). Preparing the picture inside the convolution costs 409,600 more operations, and the H100 does those in 0.006 µs. Computing something 200 times is cheaper than one more launch.

A compiler that is to serve both needs numbers instead of a rule. The device profile has three: the cost of a launch, the peak of the arithmetic, and the rate of the memory. Together they predict the time of a kernel:

<!-- code:lib/fuse.js#cost -->
```js
// microseconds on a machine with this profile: launch in µs, peak in
// GFLOP/s, bandwidth in GB/s
function cost(k, profile) {
  const n = extents(k.d, k.table), all = Object.values(n);
  const results = size(k.table[k.d.out]);
  const terms = all.reduce((a, b) => a * b, 1);
  const flop = results * work(k.d.value)
    + (k.d.sum ? terms * (work(k.d.sum.x) + 1) : 0);
  const bufs = new Set(allReads(k.d).map((e) => k.value[e.buf]));
  let numbers = results;
  for (const v of bufs) numbers += elements(k, v);
  return profile.launch + flop / (profile.peak * 1e3)
    + 4 * numbers / (profile.bandwidth * 1e3);
}
```

The formula is simple. It adds what may overlap, assumes that arithmetic runs at its peak, and knows nothing of caches. It does not have to predict a time exactly. It only has to say which of two ways is faster, and §7.7 checks whether it does:

<!-- code:lib/fuse.js#cheaper -->
```js
// merge if the model says that one kernel is faster than two
const cheaper = (profile) => (p, c, users) => {
  const big = users === 1 && mergeAnywhere(p, c);
  return Boolean(big)
    && cost(big, profile) < cost(p, profile) + cost(c, profile);
};
```

Here is what it says about our network. The profiles are those of the book's processor core, with 0.05 µs to start a kernel, and of the H100:

| merged by | kernels | predicted, core | predicted, H100 |
|---|---:|---:|---:|
| nothing | {{fuse.policy.none.steps}} | {{us(fuse.policy.none.core, 0)}} | {{us(fuse.policy.none.h100, 1)}} |
| "nothing twice" | {{fuse.policy.once.steps}} | {{us(fuse.policy.once.core, 0)}} | {{us(fuse.policy.once.h100, 1)}} |
| the model, for the core | {{fuse.coreChoice.steps}} | {{us(fuse.coreChoice.core, 0)}} | {{us(fuse.coreChoice.h100, 1)}} |
| the model, for the H100 | {{fuse.h100Choice.steps}} | {{us(fuse.h100Choice.core, 0)}} | {{us(fuse.h100Choice.h100, 1)}} |

For the core, the model chooses what the rule chooses. For the H100 it also merges the preparation of the picture into the convolution. On the H100, the time is almost exactly 3 µs times the number of kernels, so fewer is better, nearly whatever they compute.

> **Exercise.** From which launch cost on is it worth preparing the picture inside the convolution, on a machine with a peak of 30 GFLOP/s and a memory of 26 GB/s? The separate kernel reads and writes 1,024 numbers each and does 2,048 operations. You should get about 13 µs: the merged kernel needs 13.7 µs more for its arithmetic, and the separate one takes 0.4 µs plus the launch.

> **Try it.** [This sketch](lab:sketch?id=07-fusion/machines&launch=3) draws the network with its kernels while you change the launch cost, the peak and the memory. Look for the points at which the cut changes.

## 7.7 What it brings here

These are the measurements on our processor, next to what the model said:

| merged | kernels | between kernels | predicted | measured |
|---|---:|---:|---:|---:|
| nothing | {{fuse.policy.none.steps}} | {{n(fuse.policy.none.kb, 0)}} KB | {{us(fuse.policy.none.core, 0)}} | {{us(fuse.policy.none.us, 0)}} |
| only what has no sum | {{fuse.policy.chains.steps}} | {{n(fuse.policy.chains.kb, 0)}} KB | {{us(fuse.policy.chains.core, 0)}} | {{us(fuse.policy.chains.us, 0)}} |
| "nothing twice" | {{fuse.policy.once.steps}} | {{n(fuse.policy.once.kb, 0)}} KB | {{us(fuse.policy.once.core, 0)}} | {{us(fuse.policy.once.us, 0)}} |
| everything that is allowed | {{fuse.policy.all.steps}} | {{n(fuse.policy.all.kb, 0)}} KB | {{us(fuse.policy.all.core, 0)}} | {{us(fuse.policy.all.us, 0)}} |

The memory between the kernels shrinks to less than a third. The time does not. The model promised {{us(fuse.policy.none.core - fuse.policy.once.core, 0)}}, and nothing of it can be seen. So for the processor the model is wrong, and it is worth asking why.

It is wrong about arithmetic. It assumes that every addition runs at the peak rate, so that the additions and relus in an epilogue are almost free. In fact the small steps took {{us(fuse.rest, 0)}} as kernels of their own, and they take about as long inside the convolutions. What the merge saves are the walks over memory, and our tensors are small. They come from the cache, where a walk costs little. §7.2 has shown when it is otherwise: with tensors larger than the cache, one kernel was {{times(fuse.gate[2].four, fuse.gate[2].one)}} times as fast as four.

How much is the prediction for the H100 worth, then? More, because almost all of it is the number of kernels times 3 µs, and that cost has been measured by others. There the merge saves two thirds of the time. We cannot check it here, and the book will not count it as a result.

The last row confirms the other half of the chapter. If everything is merged, the first convolution takes {{us(fuse.policy.all.first, 0)}} instead of {{us(fuse.policy.once.first, 0)}}. Computing things 200 times is felt.

The result of the network is the same to the last bit under all four policies. The operations are the same and happen in the same order for every element. Only the walks are arranged differently.

## 7.8 Testing it

Merging rewrites indices, and indices are easy to get wrong. The test of Chapter 4 fits without change: random networks, compiled and compared with the interpreter. It found two mistakes.

- A relu was merged into an average over an axis of size 1. After the substitution no tensor was left that said how far that sum runs. Descriptions can now carry the range, as in `sum(b:1,c)`.
- A tensor with one column was read by a filter with padding. The read outside should have been left out. But the producer reads its only column with the index 0, so after the substitution the index was always inside, and the term was counted. Such a merge is now refused.

Both are about dimensions of size 1. If you write a compiler of your own, let your random shapes contain many ones.

### Where the compiler stands

```text
$ minirt time pictures.onnx --chapter 7
{{stand(7)}}
```

On this machine the gain is in memory and in order: the small operations no longer have kernels of their own, and the later chapters have eleven kernels to improve instead of 32.

## 7.9 Toward a reusable API

```js
// lib/fuse.js
kernelsOf(fn)              // → [{ d, out, … }], one per operation
merge(producer, consumer)  // → kernel, or null if not allowed
fuse(kernels, policy)      // POLICY.none, chains, once
cost(kernel, profile)      // → µs, by the model of §7.6
byModel(kernels, profile)  // merge whatever the model favours
canonical(kernel)          // → { text, shapes, … } for the cache
// lib/engine7.js
build(fn, { policy, choose })          // → run(input)
```

Nine of the eleven kernels now contain a convolution or a matrix product, and nearly all of the time is spent in them. The next two chapters are about making those fast.

## Key points

- Operations that follow each other can become one kernel by substituting one description into the other.
- What follows a sum is done in an epilogue, while the finished sum is still in a register.
- A set of operations can become one kernel only if no path leaves it and comes back. If only the last operation is used outside, this cannot happen.
- Merging into a sum can repeat work many times. Count how often each element would be computed.
- Whether repeated work pays depends on the machine. A model with three numbers can tell a processor from a GPU. How well it tells two similar engines apart has to be measured.

## Further reading

- [Operator Fusion in XLA](lab:demo?id=xlafusion) takes apart the rules of a compiler that generates one kernel per group, as ours does.
- [DNNFusion](lab:demo?id=dnnfusion) sorts operators by how their results depend on their inputs, and derives from it which pairs may be merged.
- [FusionStitching](lab:demo?id=fusionstitching) merges kernels with several results for GPUs, and uses a cost model to search.
- [Halide's automatic scheduler](lab:demo?id=halidesched) treats the choice between computing again and storing as part of the schedule.
- [TensorRT's fusion catalog](lab:demo?id=trtfusion) lists the patterns it merges, with the conditions for each.
