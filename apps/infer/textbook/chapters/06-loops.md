# Generating kernels from loops

Every kernel so far was written by hand. Chapter 1 wrote one that knew its sizes, and Chapter 5 wrote four for a GPU, each with constants that suited one shape. The second network needs 20 different kernels, and each could be written in dozens of ways. This chapter writes the program that writes them.

It starts from the meaning of an operation in one line of text, turns that line into loops, changes the loops without changing the result, and prints them as JavaScript, as WebAssembly or as a kernel for a GPU. At the end, all kernels of the second network are generated, and a request takes {{ms(loops.net.byhand)}} instead of {{ms(loops.net.plain)}}.

*The times in this and the following chapters come from single short runs. They are good for telling a factor of two, not for telling five percent.*

## 6.1 One line of meaning

A matrix product was defined in §1.1 by the sentence that each number of the result is a sum over k. The same sentence can be written so that a program can read it:

```
y[i,j] = sum(k) a[i,k] * b[k,j]
```

This is **index notation**. On the left stands one element of the result, and on the right how to compute it. The names in brackets are indices. An index that appears on the left takes every value that the shape of y allows. An index in `sum(…)` is added up, and its range follows from the shapes too: k runs over the columns of a. Nothing in the line says in which order the elements are computed. That is what makes it a good starting point.

Most operations of our IR fit on such a line, and a short function writes it for given shapes:

<!-- code:lib/notation.js#describe -->
```js
function describe(kind, shapes, shape, attrs = {}) {
  const r = shape.length, I = r === 4 ? V4 : IDX.slice(0, r);
  // the index of an argument that may be repeated along some dimensions
  const at = (s) => s.map((n, d) =>
    (n === 1 ? '0' : I[r - s.length + d])).join(',');
  const y = `y[${I.join(',')}]`, [a, b] = shapes;
  switch (kind) {
    case 'relu': return `${y} = max(a[${at(a)}], 0)`;
    case 'exp': return `${y} = exp(a[${at(a)}])`;
    case 'add': return `${y} = a[${at(a)}] + b[${at(b)}]`;
    case 'sub': return `${y} = a[${at(a)}] - b[${at(b)}]`;
    case 'mul': return `${y} = a[${at(a)}] * b[${at(b)}]`;
    case 'div': return `${y} = a[${at(a)}] / b[${at(b)}]`;
    case 'transpose': {
      const from = attrs.perm.map((_, d) => I[attrs.perm.indexOf(d)]);
      return `${y} = a[${from.join(',')}]`;
    }
    case 'matmul': {
      const row = I.slice(0, -1).join(','), j = I[r - 1];
      return `${y} = sum(k) a[${row},k] * b[k,${j}]`;
    }
    case 'conv': {
      const { stride: s, pad } = attrs, m = s === 1 ? '' : `${s}*`;
      const row = `${m}p+i-${pad}`, col = `${m}q+j-${pad}`;
      return `y[n,d,p,q] = sum(c,i,j) `
        + `a[n,c,${row},${col}] * b[d,c,i,j]`;
    }
  }
  return null;                           // no loops for this one
}
```

For the sum of a 1 × 32 matrix and a vector of 32 numbers it writes `y[i,j] = a[0,j] + b[j]`. The repetition along a dimension of size 1, which cost Chapter 3 a page of rules, is the index 0.

The convolution needs one more agreement. For the filter of 3 × 3 with a border of 1, `a[n,c,p+i-1,q+j-1]` asks for row −1 of the picture when p and i are 0. A read outside counts as zero, and terms with such a read are left out of the sum.

> **Exercise.** Write a line for the average of each row of a 5 × 8 matrix, and one that computes the sum of squares of each column. Solutions: `y[i] = sum(j) a[i,j] * 0.125` and `y[j] = sum(i) a[i,j] * a[i,j]`.

## 6.2 From the line to loops

A processor cannot run a line of index notation. It needs loops and positions in memory. Here is the first translation, one loop per index:

<!-- code:lib/loops0.js#simple -->
```js
function simpleNest(text, shapes, order) {
  const d = N.parse(text), n = extents(d, shapes);
  const at = (buf, index) => flat(index, shapes[buf]);
  const load = (buf, index) => ({ op: 'load', buf, at: at(buf, index) });
  // a[i,k] → a[24*i + k]
  const value = (e) => N.map(e, (x) =>
    (x.op === 'read' ? load(x.buf, x.index) : null));
  const y = d.vars.map(name), over = d.sum ? d.sum.over : [];

  // one loop per name; inside all of them, the statement
  const loops = (names, inner) => names.reduceRight((body, v) =>
    [{ s: 'for', v, lo: [num(0)], hi: [num(n[v])], step: 1, body }],
    [inner]);
  const store = (value) =>
    ({ s: 'store', buf: d.out, at: at(d.out, y), value });

  if (!over.length) return loops(order, store(value(d.value)));
  return [
    ...loops(d.vars, store({ op: 'num', v: 0 })),
    ...loops(order, store({ op: 'add', a: load(d.out, y),
      b: value(d.sum.x) })),
  ];
}
```

The result is a tree. A `for` contains statements, a `store` contains a value, and a value contains loads and arithmetic. For a sum there are two nests of loops, one that sets the results to zero and one that adds the terms.

`flat` turns indices into a position. Our tensors are stored row after row, so element [i, k] of a matrix with 64 columns is number 64·i + k:

<!-- code:lib/loops.js#flat -->
```js
// position of an element in memory: rows one after the other
function flat(index, shape) {
  let at = num(0);
  index.forEach((x, d) => { at = plus(times(at, shape[d]), x); });
  return at;
}
```

Printing the tree as JavaScript is a function with one case per kind of node. This is the part for values:

<!-- code:lib/printers.js#jsValue -->
```js
// values are 32-bit numbers, so every result is rounded with f
const jsValue = (e) => {
  const [a, b] = N.kids(e).map(jsValue);
  switch (e.op) {
    case 'num': return String(e.v);
    case 'local': return e.name;
    case 'load': return `${e.buf}[${jsAt(e)}]`;
    case 'add': case 'sub': case 'mul': case 'div':
      return `f(${a} ${SIGN[e.op]} ${b})`;
    case 'neg': return `-${a}`;
    case 'exp': case 'sqrt': return `f(Math.${e.op}(${a}))`;
    default: return `Math.${e.op}(${b ? `${a}, ${b}` : a})`;
  }
};
```

The generator that the book uses from here on, `lib/loops.js`, adds one improvement to this principle. If all loops over the sum are inside the loops over the results, the sum can be collected in a local variable, and memory is written once per result instead of once per term. For `y[i,j] = sum(k) a[i,k] * b[k,j]` with 4 × 64 and 64 × 32 it prints:

```js
for (let i = 0; i < 4; i++) {
  for (let j = 0; j < 32; j++) {
    let s0 = 0;
    for (let k = 0; k < 64; k++) {
      s0 = f(s0 + f(a[64 * i + k] * b[32 * k + j]));
    }
    y[32 * i + j] = s0;
  }
}
```

This is the kernel that §1.6 wrote by hand, sizes included. It came out of one line of text and three shapes.

## 6.3 Arithmetic with indices

A generator that inserts expressions into each other produces things like `(0 * 1 + 0) * 32 + (p + i - 1)`. They have to be simplified, for speed, and because the later steps ask questions about them. Is this index always inside the array? Do these two loads read the same number?

General algebra is hard, and indices do not need it. Nearly every index is a sum of variables times whole numbers, plus a constant. If the generator only stores the factors, then `4*i - 4*i` disappears by itself, and two equal indices have equal factors:

<!-- code:lib/lin.js#lin -->
```js
const lin = (k, t = {}) => ({ k, t });
const plus = (a, b, times = 1) => {
  const t = { ...a.t };
  for (const [v, c] of Object.entries(b.t)) {
    t[v] = (t[v] || 0) + times * c;
    if (t[v] === 0) delete t[v];       // 4*i - 4*i
  }
  return lin(a.k + times * b.k, t);
};
const times = (a, c) => plus(lin(0), a, c);
```

The questions about ranges are answered with the smallest and the largest value. For a sum they are found term by term:

<!-- code:lib/lin.js#range -->
```js
// the smallest and the largest value, given those of the variables
function range(a, env) {
  let lo = a.k, hi = a.k;
  for (const [v, c] of Object.entries(a.t)) {
    const [p, q] = env[v] ?? atomRange(v, env);
    lo += c * (c > 0 ? p : q);
    hi += c * (c > 0 ? q : p);
  }
  return [lo, hi];
}
```

Take the convolution again. The row that it reads is p + i − 1, with p from 0 to 31 and i from 0 to 2. The range is −1 to 32, and the picture has rows 0 to 31. So the generator knows that some reads may be outside, and it writes down two conditions: p + i − 1 ≥ 0 and 32 − p − i ≥ 0. When it writes the loop over i, inside the loop over p, it solves both for i. The first says i ≥ 1 − p, the second i ≤ 32 − p. They become the bounds of the loop:

```js
for (let i = Math.max(0, 1 - p); i < Math.min(3, 33 - p); i++) {
```

This line is equal to the one in the handwritten kernel of Chapter 4, where it took thought to get right.

> **Exercise.** A filter of 5 × 5 is applied with step 1 and a border of 2 to a picture with 32 rows. Between which values does the row p + i − 2 lie? What are the bounds of the loop over i? You should get −2 to 33, and max(0, 2 − p) to min(5, 34 − p).

## 6.4 Schedules

The nest computes the right thing slowly. There are many other nests that compute the same. A **schedule** says which one to use: the order of the loops, how they are divided, and which are carried out by vector instructions. The book writes a schedule as a line of words, from the outermost loop to the innermost. The nest above is `i j k`.

### Order

In a matrix product with k innermost, a is read along its rows and b down its columns. Every step of k jumps to another line of memory in b. Exchange the two inner loops, and b is read along its rows. The sum can no longer stay in a local variable, since the loop over j now works on a whole row of sums. This is the schedule `i k j`.

<!-- fig:06-loops/orders -->
```svg
<svg viewBox="0 0 680 202" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="14" y="18" class="b">i j k</text><rect x="14" y="30" width="23" height="23" class="f-ink" fill-opacity="0.8" style="fill-opacity:0.8"/><text x="25.5" y="45" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">1</text><rect x="14" y="54" width="23" height="23" class="f-ink" fill-opacity="0.8" style="fill-opacity:0.8"/><text x="25.5" y="69" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">2</text><rect x="14" y="78" width="23" height="23" class="f-ink" fill-opacity="0.8" style="fill-opacity:0.8"/><text x="25.5" y="93" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">3</text><rect x="14" y="102" width="23" height="23" class="f-ink" fill-opacity="0.8" style="fill-opacity:0.8"/><text x="25.5" y="117" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">4</text><rect x="14" y="126" width="23" height="23" class="f-ink" fill-opacity="0.7" style="fill-opacity:0.7"/><text x="25.5" y="141" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">5</text><rect x="14" y="150" width="23" height="23" class="f-ink" fill-opacity="0.7" style="fill-opacity:0.7"/><text x="25.5" y="165" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">6</text><rect x="38" y="30" width="23" height="23" class="f-ink" fill-opacity="0.7" style="fill-opacity:0.7"/><text x="49.5" y="45" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">7</text><rect x="38" y="54" width="23" height="23" class="f-ink" fill-opacity="0.7" style="fill-opacity:0.7"/><text x="49.5" y="69" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">8</text><rect x="38" y="78" width="23" height="23" class="f-ink" fill-opacity="0.7" style="fill-opacity:0.7"/><text x="49.5" y="93" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">9</text><rect x="38" y="102" width="23" height="23" class="f-ink" fill-opacity="0.7" style="fill-opacity:0.7"/><text x="49.5" y="117" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">10</text><rect x="38" y="126" width="23" height="23" class="f-ink" fill-opacity="0.6" style="fill-opacity:0.6"/><text x="49.5" y="141" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">11</text><rect x="38" y="150" width="23" height="23" class="f-ink" fill-opacity="0.6" style="fill-opacity:0.6"/><text x="49.5" y="165" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">12</text><rect x="62" y="30" width="23" height="23" class="f-ink" fill-opacity="0.6" style="fill-opacity:0.6"/><text x="73.5" y="45" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">13</text><rect x="62" y="54" width="23" height="23" class="f-ink" fill-opacity="0.6" style="fill-opacity:0.6"/><text x="73.5" y="69" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">14</text><rect x="62" y="78" width="23" height="23" class="f-ink" fill-opacity="0.6" style="fill-opacity:0.6"/><text x="73.5" y="93" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">15</text><rect x="62" y="102" width="23" height="23" class="f-ink" fill-opacity="0.6" style="fill-opacity:0.6"/><text x="73.5" y="117" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">16</text><rect x="62" y="126" width="23" height="23" class="f-ink" fill-opacity="0.6" style="fill-opacity:0.6"/><text x="73.5" y="141" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">17</text><rect x="62" y="150" width="23" height="23" class="f-ink" fill-opacity="0.5" style="fill-opacity:0.5"/><text x="73.5" y="165" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">18</text><rect x="86" y="30" width="23" height="23" class="f-ink" fill-opacity="0.5" style="fill-opacity:0.5"/><text x="97.5" y="45" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">19</text><rect x="86" y="54" width="23" height="23" class="f-ink" fill-opacity="0.5" style="fill-opacity:0.5"/><text x="97.5" y="69" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">20</text><rect x="86" y="78" width="23" height="23" class="f-ink" fill-opacity="0.5" style="fill-opacity:0.5"/><text x="97.5" y="93" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">21</text><rect x="86" y="102" width="23" height="23" class="f-ink" fill-opacity="0.5" style="fill-opacity:0.5"/><text x="97.5" y="117" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">22</text><rect x="86" y="126" width="23" height="23" class="f-ink" fill-opacity="0.5" style="fill-opacity:0.5"/><text x="97.5" y="141" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">23</text><rect x="86" y="150" width="23" height="23" class="f-ink" fill-opacity="0.4" style="fill-opacity:0.4"/><text x="97.5" y="165" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">24</text><rect x="110" y="30" width="23" height="23" class="f-ink" fill-opacity="0.4" style="fill-opacity:0.4"/><text x="121.5" y="45" text-anchor="middle" font-size="9.5" >25</text><rect x="110" y="54" width="23" height="23" class="f-ink" fill-opacity="0.4" style="fill-opacity:0.4"/><text x="121.5" y="69" text-anchor="middle" font-size="9.5" >26</text><rect x="110" y="78" width="23" height="23" class="f-ink" fill-opacity="0.4" style="fill-opacity:0.4"/><text x="121.5" y="93" text-anchor="middle" font-size="9.5" >27</text><rect x="110" y="102" width="23" height="23" class="f-ink" fill-opacity="0.4" style="fill-opacity:0.4"/><text x="121.5" y="117" text-anchor="middle" font-size="9.5" >28</text><rect x="110" y="126" width="23" height="23" class="f-ink" fill-opacity="0.4" style="fill-opacity:0.4"/><text x="121.5" y="141" text-anchor="middle" font-size="9.5" >29</text><rect x="110" y="150" width="23" height="23" class="f-ink" fill-opacity="0.4" style="fill-opacity:0.4"/><text x="121.5" y="165" text-anchor="middle" font-size="9.5" >30</text><rect x="134" y="30" width="23" height="23" class="f-ink" fill-opacity="0.3" style="fill-opacity:0.3"/><text x="145.5" y="45" text-anchor="middle" font-size="9.5" >31</text><rect x="134" y="54" width="23" height="23" class="f-ink" fill-opacity="0.3" style="fill-opacity:0.3"/><text x="145.5" y="69" text-anchor="middle" font-size="9.5" >32</text><rect x="134" y="78" width="23" height="23" class="f-ink" fill-opacity="0.3" style="fill-opacity:0.3"/><text x="145.5" y="93" text-anchor="middle" font-size="9.5" >33</text><rect x="134" y="102" width="23" height="23" class="f-ink" fill-opacity="0.3" style="fill-opacity:0.3"/><text x="145.5" y="117" text-anchor="middle" font-size="9.5" >34</text><rect x="134" y="126" width="23" height="23" class="f-ink" fill-opacity="0.3" style="fill-opacity:0.3"/><text x="145.5" y="141" text-anchor="middle" font-size="9.5" >35</text><rect x="134" y="150" width="23" height="23" class="f-ink" fill-opacity="0.3" style="fill-opacity:0.3"/><text x="145.5" y="165" text-anchor="middle" font-size="9.5" >36</text><rect x="158" y="30" width="23" height="23" class="f-ink" fill-opacity="0.2" style="fill-opacity:0.2"/><text x="169.5" y="45" text-anchor="middle" font-size="9.5" >37</text><rect x="158" y="54" width="23" height="23" class="f-ink" fill-opacity="0.2" style="fill-opacity:0.2"/><text x="169.5" y="69" text-anchor="middle" font-size="9.5" >38</text><rect x="158" y="78" width="23" height="23" class="f-ink" fill-opacity="0.2" style="fill-opacity:0.2"/><text x="169.5" y="93" text-anchor="middle" font-size="9.5" >39</text><rect x="158" y="102" width="23" height="23" class="f-ink" fill-opacity="0.2" style="fill-opacity:0.2"/><text x="169.5" y="117" text-anchor="middle" font-size="9.5" >40</text><rect x="158" y="126" width="23" height="23" class="f-ink" fill-opacity="0.2" style="fill-opacity:0.2"/><text x="169.5" y="141" text-anchor="middle" font-size="9.5" >41</text><rect x="158" y="150" width="23" height="23" class="f-ink" fill-opacity="0.2" style="fill-opacity:0.2"/><text x="169.5" y="165" text-anchor="middle" font-size="9.5" >42</text><rect x="182" y="30" width="23" height="23" class="f-ink" fill-opacity="0.2" style="fill-opacity:0.2"/><text x="193.5" y="45" text-anchor="middle" font-size="9.5" >43</text><rect x="182" y="54" width="23" height="23" class="f-ink" fill-opacity="0.1" style="fill-opacity:0.1"/><text x="193.5" y="69" text-anchor="middle" font-size="9.5" >44</text><rect x="182" y="78" width="23" height="23" class="f-ink" fill-opacity="0.1" style="fill-opacity:0.1"/><text x="193.5" y="93" text-anchor="middle" font-size="9.5" >45</text><rect x="182" y="102" width="23" height="23" class="f-ink" fill-opacity="0.1" style="fill-opacity:0.1"/><text x="193.5" y="117" text-anchor="middle" font-size="9.5" >46</text><rect x="182" y="126" width="23" height="23" class="f-ink" fill-opacity="0.1" style="fill-opacity:0.1"/><text x="193.5" y="141" text-anchor="middle" font-size="9.5" >47</text><rect x="182" y="150" width="23" height="23" class="f-ink" fill-opacity="0.1" style="fill-opacity:0.1"/><text x="193.5" y="165" text-anchor="middle" font-size="9.5" >48</text><text x="238" y="18" class="b">i k j</text><rect x="238" y="30" width="23" height="23" class="f-ink" fill-opacity="0.8" style="fill-opacity:0.8"/><text x="249.5" y="45" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">1</text><rect x="262" y="30" width="23" height="23" class="f-ink" fill-opacity="0.8" style="fill-opacity:0.8"/><text x="273.5" y="45" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">2</text><rect x="286" y="30" width="23" height="23" class="f-ink" fill-opacity="0.8" style="fill-opacity:0.8"/><text x="297.5" y="45" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">3</text><rect x="310" y="30" width="23" height="23" class="f-ink" fill-opacity="0.8" style="fill-opacity:0.8"/><text x="321.5" y="45" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">4</text><rect x="334" y="30" width="23" height="23" class="f-ink" fill-opacity="0.7" style="fill-opacity:0.7"/><text x="345.5" y="45" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">5</text><rect x="358" y="30" width="23" height="23" class="f-ink" fill-opacity="0.7" style="fill-opacity:0.7"/><text x="369.5" y="45" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">6</text><rect x="382" y="30" width="23" height="23" class="f-ink" fill-opacity="0.7" style="fill-opacity:0.7"/><text x="393.5" y="45" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">7</text><rect x="406" y="30" width="23" height="23" class="f-ink" fill-opacity="0.7" style="fill-opacity:0.7"/><text x="417.5" y="45" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">8</text><rect x="238" y="54" width="23" height="23" class="f-ink" fill-opacity="0.7" style="fill-opacity:0.7"/><text x="249.5" y="69" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">9</text><rect x="262" y="54" width="23" height="23" class="f-ink" fill-opacity="0.7" style="fill-opacity:0.7"/><text x="273.5" y="69" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">10</text><rect x="286" y="54" width="23" height="23" class="f-ink" fill-opacity="0.6" style="fill-opacity:0.6"/><text x="297.5" y="69" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">11</text><rect x="310" y="54" width="23" height="23" class="f-ink" fill-opacity="0.6" style="fill-opacity:0.6"/><text x="321.5" y="69" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">12</text><rect x="334" y="54" width="23" height="23" class="f-ink" fill-opacity="0.6" style="fill-opacity:0.6"/><text x="345.5" y="69" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">13</text><rect x="358" y="54" width="23" height="23" class="f-ink" fill-opacity="0.6" style="fill-opacity:0.6"/><text x="369.5" y="69" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">14</text><rect x="382" y="54" width="23" height="23" class="f-ink" fill-opacity="0.6" style="fill-opacity:0.6"/><text x="393.5" y="69" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">15</text><rect x="406" y="54" width="23" height="23" class="f-ink" fill-opacity="0.6" style="fill-opacity:0.6"/><text x="417.5" y="69" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">16</text><rect x="238" y="78" width="23" height="23" class="f-ink" fill-opacity="0.6" style="fill-opacity:0.6"/><text x="249.5" y="93" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">17</text><rect x="262" y="78" width="23" height="23" class="f-ink" fill-opacity="0.5" style="fill-opacity:0.5"/><text x="273.5" y="93" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">18</text><rect x="286" y="78" width="23" height="23" class="f-ink" fill-opacity="0.5" style="fill-opacity:0.5"/><text x="297.5" y="93" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">19</text><rect x="310" y="78" width="23" height="23" class="f-ink" fill-opacity="0.5" style="fill-opacity:0.5"/><text x="321.5" y="93" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">20</text><rect x="334" y="78" width="23" height="23" class="f-ink" fill-opacity="0.5" style="fill-opacity:0.5"/><text x="345.5" y="93" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">21</text><rect x="358" y="78" width="23" height="23" class="f-ink" fill-opacity="0.5" style="fill-opacity:0.5"/><text x="369.5" y="93" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">22</text><rect x="382" y="78" width="23" height="23" class="f-ink" fill-opacity="0.5" style="fill-opacity:0.5"/><text x="393.5" y="93" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">23</text><rect x="406" y="78" width="23" height="23" class="f-ink" fill-opacity="0.4" style="fill-opacity:0.4"/><text x="417.5" y="93" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">24</text><rect x="238" y="102" width="23" height="23" class="f-ink" fill-opacity="0.4" style="fill-opacity:0.4"/><text x="249.5" y="117" text-anchor="middle" font-size="9.5" >25</text><rect x="262" y="102" width="23" height="23" class="f-ink" fill-opacity="0.4" style="fill-opacity:0.4"/><text x="273.5" y="117" text-anchor="middle" font-size="9.5" >26</text><rect x="286" y="102" width="23" height="23" class="f-ink" fill-opacity="0.4" style="fill-opacity:0.4"/><text x="297.5" y="117" text-anchor="middle" font-size="9.5" >27</text><rect x="310" y="102" width="23" height="23" class="f-ink" fill-opacity="0.4" style="fill-opacity:0.4"/><text x="321.5" y="117" text-anchor="middle" font-size="9.5" >28</text><rect x="334" y="102" width="23" height="23" class="f-ink" fill-opacity="0.4" style="fill-opacity:0.4"/><text x="345.5" y="117" text-anchor="middle" font-size="9.5" >29</text><rect x="358" y="102" width="23" height="23" class="f-ink" fill-opacity="0.4" style="fill-opacity:0.4"/><text x="369.5" y="117" text-anchor="middle" font-size="9.5" >30</text><rect x="382" y="102" width="23" height="23" class="f-ink" fill-opacity="0.3" style="fill-opacity:0.3"/><text x="393.5" y="117" text-anchor="middle" font-size="9.5" >31</text><rect x="406" y="102" width="23" height="23" class="f-ink" fill-opacity="0.3" style="fill-opacity:0.3"/><text x="417.5" y="117" text-anchor="middle" font-size="9.5" >32</text><rect x="238" y="126" width="23" height="23" class="f-ink" fill-opacity="0.3" style="fill-opacity:0.3"/><text x="249.5" y="141" text-anchor="middle" font-size="9.5" >33</text><rect x="262" y="126" width="23" height="23" class="f-ink" fill-opacity="0.3" style="fill-opacity:0.3"/><text x="273.5" y="141" text-anchor="middle" font-size="9.5" >34</text><rect x="286" y="126" width="23" height="23" class="f-ink" fill-opacity="0.3" style="fill-opacity:0.3"/><text x="297.5" y="141" text-anchor="middle" font-size="9.5" >35</text><rect x="310" y="126" width="23" height="23" class="f-ink" fill-opacity="0.3" style="fill-opacity:0.3"/><text x="321.5" y="141" text-anchor="middle" font-size="9.5" >36</text><rect x="334" y="126" width="23" height="23" class="f-ink" fill-opacity="0.2" style="fill-opacity:0.2"/><text x="345.5" y="141" text-anchor="middle" font-size="9.5" >37</text><rect x="358" y="126" width="23" height="23" class="f-ink" fill-opacity="0.2" style="fill-opacity:0.2"/><text x="369.5" y="141" text-anchor="middle" font-size="9.5" >38</text><rect x="382" y="126" width="23" height="23" class="f-ink" fill-opacity="0.2" style="fill-opacity:0.2"/><text x="393.5" y="141" text-anchor="middle" font-size="9.5" >39</text><rect x="406" y="126" width="23" height="23" class="f-ink" fill-opacity="0.2" style="fill-opacity:0.2"/><text x="417.5" y="141" text-anchor="middle" font-size="9.5" >40</text><rect x="238" y="150" width="23" height="23" class="f-ink" fill-opacity="0.2" style="fill-opacity:0.2"/><text x="249.5" y="165" text-anchor="middle" font-size="9.5" >41</text><rect x="262" y="150" width="23" height="23" class="f-ink" fill-opacity="0.2" style="fill-opacity:0.2"/><text x="273.5" y="165" text-anchor="middle" font-size="9.5" >42</text><rect x="286" y="150" width="23" height="23" class="f-ink" fill-opacity="0.2" style="fill-opacity:0.2"/><text x="297.5" y="165" text-anchor="middle" font-size="9.5" >43</text><rect x="310" y="150" width="23" height="23" class="f-ink" fill-opacity="0.1" style="fill-opacity:0.1"/><text x="321.5" y="165" text-anchor="middle" font-size="9.5" >44</text><rect x="334" y="150" width="23" height="23" class="f-ink" fill-opacity="0.1" style="fill-opacity:0.1"/><text x="345.5" y="165" text-anchor="middle" font-size="9.5" >45</text><rect x="358" y="150" width="23" height="23" class="f-ink" fill-opacity="0.1" style="fill-opacity:0.1"/><text x="369.5" y="165" text-anchor="middle" font-size="9.5" >46</text><rect x="382" y="150" width="23" height="23" class="f-ink" fill-opacity="0.1" style="fill-opacity:0.1"/><text x="393.5" y="165" text-anchor="middle" font-size="9.5" >47</text><rect x="406" y="150" width="23" height="23" class="f-ink" fill-opacity="0.1" style="fill-opacity:0.1"/><text x="417.5" y="165" text-anchor="middle" font-size="9.5" >48</text><text x="462" y="18" class="b">i jj:4 k j</text><rect x="462" y="30" width="23" height="23" class="f-ink" fill-opacity="0.8" style="fill-opacity:0.8"/><text x="473.5" y="45" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">1</text><rect x="486" y="30" width="23" height="23" class="f-ink" fill-opacity="0.8" style="fill-opacity:0.8"/><text x="497.5" y="45" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">2</text><rect x="510" y="30" width="23" height="23" class="f-ink" fill-opacity="0.8" style="fill-opacity:0.8"/><text x="521.5" y="45" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">3</text><rect x="534" y="30" width="23" height="23" class="f-ink" fill-opacity="0.8" style="fill-opacity:0.8"/><text x="545.5" y="45" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">4</text><rect x="462" y="54" width="23" height="23" class="f-ink" fill-opacity="0.7" style="fill-opacity:0.7"/><text x="473.5" y="69" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">5</text><rect x="486" y="54" width="23" height="23" class="f-ink" fill-opacity="0.7" style="fill-opacity:0.7"/><text x="497.5" y="69" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">6</text><rect x="510" y="54" width="23" height="23" class="f-ink" fill-opacity="0.7" style="fill-opacity:0.7"/><text x="521.5" y="69" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">7</text><rect x="534" y="54" width="23" height="23" class="f-ink" fill-opacity="0.7" style="fill-opacity:0.7"/><text x="545.5" y="69" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">8</text><rect x="462" y="78" width="23" height="23" class="f-ink" fill-opacity="0.7" style="fill-opacity:0.7"/><text x="473.5" y="93" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">9</text><rect x="486" y="78" width="23" height="23" class="f-ink" fill-opacity="0.7" style="fill-opacity:0.7"/><text x="497.5" y="93" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">10</text><rect x="510" y="78" width="23" height="23" class="f-ink" fill-opacity="0.6" style="fill-opacity:0.6"/><text x="521.5" y="93" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">11</text><rect x="534" y="78" width="23" height="23" class="f-ink" fill-opacity="0.6" style="fill-opacity:0.6"/><text x="545.5" y="93" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">12</text><rect x="462" y="102" width="23" height="23" class="f-ink" fill-opacity="0.6" style="fill-opacity:0.6"/><text x="473.5" y="117" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">13</text><rect x="486" y="102" width="23" height="23" class="f-ink" fill-opacity="0.6" style="fill-opacity:0.6"/><text x="497.5" y="117" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">14</text><rect x="510" y="102" width="23" height="23" class="f-ink" fill-opacity="0.6" style="fill-opacity:0.6"/><text x="521.5" y="117" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">15</text><rect x="534" y="102" width="23" height="23" class="f-ink" fill-opacity="0.6" style="fill-opacity:0.6"/><text x="545.5" y="117" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">16</text><rect x="462" y="126" width="23" height="23" class="f-ink" fill-opacity="0.6" style="fill-opacity:0.6"/><text x="473.5" y="141" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">17</text><rect x="486" y="126" width="23" height="23" class="f-ink" fill-opacity="0.5" style="fill-opacity:0.5"/><text x="497.5" y="141" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">18</text><rect x="510" y="126" width="23" height="23" class="f-ink" fill-opacity="0.5" style="fill-opacity:0.5"/><text x="521.5" y="141" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">19</text><rect x="534" y="126" width="23" height="23" class="f-ink" fill-opacity="0.5" style="fill-opacity:0.5"/><text x="545.5" y="141" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">20</text><rect x="462" y="150" width="23" height="23" class="f-ink" fill-opacity="0.5" style="fill-opacity:0.5"/><text x="473.5" y="165" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">21</text><rect x="486" y="150" width="23" height="23" class="f-ink" fill-opacity="0.5" style="fill-opacity:0.5"/><text x="497.5" y="165" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">22</text><rect x="510" y="150" width="23" height="23" class="f-ink" fill-opacity="0.5" style="fill-opacity:0.5"/><text x="521.5" y="165" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">23</text><rect x="534" y="150" width="23" height="23" class="f-ink" fill-opacity="0.4" style="fill-opacity:0.4"/><text x="545.5" y="165" text-anchor="middle" font-size="9.5" style="fill:var(--bg,#fff)">24</text><rect x="558" y="30" width="23" height="23" class="f-ink" fill-opacity="0.4" style="fill-opacity:0.4"/><text x="569.5" y="45" text-anchor="middle" font-size="9.5" >25</text><rect x="582" y="30" width="23" height="23" class="f-ink" fill-opacity="0.4" style="fill-opacity:0.4"/><text x="593.5" y="45" text-anchor="middle" font-size="9.5" >26</text><rect x="606" y="30" width="23" height="23" class="f-ink" fill-opacity="0.4" style="fill-opacity:0.4"/><text x="617.5" y="45" text-anchor="middle" font-size="9.5" >27</text><rect x="630" y="30" width="23" height="23" class="f-ink" fill-opacity="0.4" style="fill-opacity:0.4"/><text x="641.5" y="45" text-anchor="middle" font-size="9.5" >28</text><rect x="558" y="54" width="23" height="23" class="f-ink" fill-opacity="0.4" style="fill-opacity:0.4"/><text x="569.5" y="69" text-anchor="middle" font-size="9.5" >29</text><rect x="582" y="54" width="23" height="23" class="f-ink" fill-opacity="0.4" style="fill-opacity:0.4"/><text x="593.5" y="69" text-anchor="middle" font-size="9.5" >30</text><rect x="606" y="54" width="23" height="23" class="f-ink" fill-opacity="0.3" style="fill-opacity:0.3"/><text x="617.5" y="69" text-anchor="middle" font-size="9.5" >31</text><rect x="630" y="54" width="23" height="23" class="f-ink" fill-opacity="0.3" style="fill-opacity:0.3"/><text x="641.5" y="69" text-anchor="middle" font-size="9.5" >32</text><rect x="558" y="78" width="23" height="23" class="f-ink" fill-opacity="0.3" style="fill-opacity:0.3"/><text x="569.5" y="93" text-anchor="middle" font-size="9.5" >33</text><rect x="582" y="78" width="23" height="23" class="f-ink" fill-opacity="0.3" style="fill-opacity:0.3"/><text x="593.5" y="93" text-anchor="middle" font-size="9.5" >34</text><rect x="606" y="78" width="23" height="23" class="f-ink" fill-opacity="0.3" style="fill-opacity:0.3"/><text x="617.5" y="93" text-anchor="middle" font-size="9.5" >35</text><rect x="630" y="78" width="23" height="23" class="f-ink" fill-opacity="0.3" style="fill-opacity:0.3"/><text x="641.5" y="93" text-anchor="middle" font-size="9.5" >36</text><rect x="558" y="102" width="23" height="23" class="f-ink" fill-opacity="0.2" style="fill-opacity:0.2"/><text x="569.5" y="117" text-anchor="middle" font-size="9.5" >37</text><rect x="582" y="102" width="23" height="23" class="f-ink" fill-opacity="0.2" style="fill-opacity:0.2"/><text x="593.5" y="117" text-anchor="middle" font-size="9.5" >38</text><rect x="606" y="102" width="23" height="23" class="f-ink" fill-opacity="0.2" style="fill-opacity:0.2"/><text x="617.5" y="117" text-anchor="middle" font-size="9.5" >39</text><rect x="630" y="102" width="23" height="23" class="f-ink" fill-opacity="0.2" style="fill-opacity:0.2"/><text x="641.5" y="117" text-anchor="middle" font-size="9.5" >40</text><rect x="558" y="126" width="23" height="23" class="f-ink" fill-opacity="0.2" style="fill-opacity:0.2"/><text x="569.5" y="141" text-anchor="middle" font-size="9.5" >41</text><rect x="582" y="126" width="23" height="23" class="f-ink" fill-opacity="0.2" style="fill-opacity:0.2"/><text x="593.5" y="141" text-anchor="middle" font-size="9.5" >42</text><rect x="606" y="126" width="23" height="23" class="f-ink" fill-opacity="0.2" style="fill-opacity:0.2"/><text x="617.5" y="141" text-anchor="middle" font-size="9.5" >43</text><rect x="630" y="126" width="23" height="23" class="f-ink" fill-opacity="0.1" style="fill-opacity:0.1"/><text x="641.5" y="141" text-anchor="middle" font-size="9.5" >44</text><rect x="558" y="150" width="23" height="23" class="f-ink" fill-opacity="0.1" style="fill-opacity:0.1"/><text x="569.5" y="165" text-anchor="middle" font-size="9.5" >45</text><rect x="582" y="150" width="23" height="23" class="f-ink" fill-opacity="0.1" style="fill-opacity:0.1"/><text x="593.5" y="165" text-anchor="middle" font-size="9.5" >46</text><rect x="606" y="150" width="23" height="23" class="f-ink" fill-opacity="0.1" style="fill-opacity:0.1"/><text x="617.5" y="165" text-anchor="middle" font-size="9.5" >47</text><rect x="630" y="150" width="23" height="23" class="f-ink" fill-opacity="0.1" style="fill-opacity:0.1"/><text x="641.5" y="165" text-anchor="middle" font-size="9.5" >48</text><text x="14" y="194" class="mut">the number says when the element is read; a row is what lies together in memory</text></svg>
```

**Figure 6.1.** The order in which three schedules touch the elements of b, for a product with 6 rows and 8 columns in b. Dark squares come first. With `i j k` the kernel walks down columns, with `i k j` along rows, and with `i jj:4 k j` down stripes of four columns.

Which orders are allowed? For a general program this is a difficult question, because one iteration may use what another has written. Here it is easy. The elements of the result do not depend on each other. The terms of a sum may be added in any order, as far as real numbers are concerned, and with 32-bit numbers the result changes at most in the last digits (§3.5). So every order is allowed. In `i k j` the terms of each single sum are even added in the same order as before, and the result is the same to the last bit.

### Tiles

A loop over j can be divided into pieces of eight. The word `jj:8` stands for the loop over the pieces, with jj = 0, 8, 16, …, and `j` for the loop inside a piece, from jj to jj + 8. This is **tiling**. Alone it changes nothing. It becomes useful when another loop goes between the two. In `i jj:8 k j`, the sums of eight columns are collected at the same time, in eight local variables, while k runs.

If the size is not a multiple of eight, the last piece is shorter. The generator makes two versions of what is inside, one for full pieces and one for the rest. In the first the number of steps is 8, a constant, and only for constants can the next step be taken.

### Unrolling and vectors

A loop with a constant number of steps can be replaced by that many copies of its body. That is **unrolling**, written `j:unroll`. The variable disappears, and with it the counting and the comparison. In the listing, 4 is used instead of 8 to save space:

```js
// i jj:4 k j:unroll
for (let i = 0; i < 4; i++) {
  for (let jj = 0; jj < 32; jj += 4) {
    let s0 = 0;
    …
    for (let k = 0; k < 64; k++) {
      const t0 = a[64 * i + k];
      s0 = f(s0 + f(t0 * b[32 * k + jj]));
      s1 = f(s1 + f(t0 * b[32 * k + jj + 1]));
      s2 = f(s2 + f(t0 * b[32 * k + jj + 2]));
      s3 = f(s3 + f(t0 * b[32 * k + jj + 3]));
    }
    y[32 * i + jj] = s0;
    …
```

The four copies read the same number of a, and the generator reads it once, as `t0`. They read four neighbours of b and multiply all of them by the same number. This is just what a vector instruction does. The word `j:vector` makes the generator emit one vector instruction for four copies. Each load turns into one of three things, and the factor of j in its position decides which:

| factor of j in the position | what the four copies read | becomes |
|---:|---|---|
| 0 | the same number four times | one load, copied into all four places |
| 1 | four neighbours | one vector load |
| anything else | numbers that lie apart | four single loads |

This is why the exchange of loops was worth understanding. With k as the vector loop, the four numbers of b would lie apart.

The best schedule in the table below goes one step further and unrolls two rows as well, with 16 columns each. The eight vectors of sums stay in registers while k runs, and each number that is loaded from b is used twice. Chapter 8 explains why these numbers are good ones.

| schedule for 64 × 64 times 64 × 64 | time | GFLOP/s |
|---|---:|---:|
| `i j k` | {{us(loops.matmul[0].us)}} | {{gf(loops.matmul[0].gf)}} |
| `i k j` | {{us(loops.matmul[1].us)}} | {{gf(loops.matmul[1].gf)}} |
| `i k jj:8 j:vector` | {{us(loops.matmul[2].us)}} | {{gf(loops.matmul[2].gf)}} |
| `i jj:8 k j:vector` | {{us(loops.matmul[3].us)}} | {{gf(loops.matmul[3].gf)}} |
| `ii:2 jj:16 k i:unroll j:vector` | {{us(loops.matmul[4].us)}} | {{gf(loops.matmul[4].gf)}} |

All five are WebAssembly from the same line of text. The exchange of loops alone gains nothing for matrices as small as these, since all of b fits into the cache. Together with vectors it does.

<!-- walk:06-loops/steps -->

**Walkthrough 6.1.** One kernel, y[i,j] = sum(k) a[i,k] · b[k,j], under five schedules. The squares are the elements of y, b and a that the innermost statement touches in one step of k.

> **Try it.** [The schedule sketch](lab:sketch?id=06-loops/schedule&schedule=i%20j%20k) plays a nest and shows which elements it touches. Compare `i j k` with `i k j`, then add tiles. In [the scheduling playground](lab:play?id=loops) you can write the line, the shapes and the schedule yourself, and see all the code.

## 6.5 Borders

For a convolution, vectors run into the borders of the picture. The first columns of the result use only part of the filter, and which part depends on q. Four neighbouring columns do not take the same steps, so they cannot share instructions.

The generator cuts the loop over q where the conditions change. In the columns 1 to 30 of a picture with 32 columns, a filter of 3 × 3 is always inside. There the bounds of the loop over j are constant, and the vectors work. The columns 0 and 31 get code of their own, one column at a time. The positions of the cuts come from the function `range`: the condition q + j − 1 ≥ 0 holds for all j from q = 1 on.

<!-- fig:06-loops/borders -->
```svg
<svg viewBox="0 0 680 122" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="14" y="18" class="mut">columns 0 to 31 of one row of the result</text><text x="24" y="34" class="mut" text-anchor="middle" font-size="8.5">0</text><text x="44.4" y="34" class="mut" text-anchor="middle" font-size="8.5">1</text><text x="64.8" y="34" class="mut" text-anchor="middle" font-size="8.5">2</text><text x="85.2" y="34" class="mut" text-anchor="middle" font-size="8.5">3</text><text x="105.6" y="34" class="mut" text-anchor="middle" font-size="8.5">4</text><text x="126" y="34" class="mut" text-anchor="middle" font-size="8.5">5</text><text x="146.4" y="34" class="mut" text-anchor="middle" font-size="8.5">6</text><text x="166.8" y="34" class="mut" text-anchor="middle" font-size="8.5">7</text><text x="187.2" y="34" class="mut" text-anchor="middle" font-size="8.5">8</text><text x="207.6" y="34" class="mut" text-anchor="middle" font-size="8.5">9</text><text x="228" y="34" class="mut" text-anchor="middle" font-size="8.5">10</text><text x="248.4" y="34" class="mut" text-anchor="middle" font-size="8.5">11</text><text x="268.8" y="34" class="mut" text-anchor="middle" font-size="8.5">12</text><text x="289.2" y="34" class="mut" text-anchor="middle" font-size="8.5">13</text><text x="309.6" y="34" class="mut" text-anchor="middle" font-size="8.5">14</text><text x="330" y="34" class="mut" text-anchor="middle" font-size="8.5">15</text><text x="350.4" y="34" class="mut" text-anchor="middle" font-size="8.5">16</text><text x="370.8" y="34" class="mut" text-anchor="middle" font-size="8.5">17</text><text x="391.2" y="34" class="mut" text-anchor="middle" font-size="8.5">18</text><text x="411.6" y="34" class="mut" text-anchor="middle" font-size="8.5">19</text><text x="432" y="34" class="mut" text-anchor="middle" font-size="8.5">20</text><text x="452.4" y="34" class="mut" text-anchor="middle" font-size="8.5">21</text><text x="472.8" y="34" class="mut" text-anchor="middle" font-size="8.5">22</text><text x="493.2" y="34" class="mut" text-anchor="middle" font-size="8.5">23</text><text x="513.6" y="34" class="mut" text-anchor="middle" font-size="8.5">24</text><text x="534" y="34" class="mut" text-anchor="middle" font-size="8.5">25</text><text x="554.4" y="34" class="mut" text-anchor="middle" font-size="8.5">26</text><text x="574.8" y="34" class="mut" text-anchor="middle" font-size="8.5">27</text><text x="595.2" y="34" class="mut" text-anchor="middle" font-size="8.5">28</text><text x="615.6" y="34" class="mut" text-anchor="middle" font-size="8.5">29</text><text x="636" y="34" class="mut" text-anchor="middle" font-size="8.5">30</text><text x="656.4" y="34" class="mut" text-anchor="middle" font-size="8.5">31</text><rect x="14.5" y="40" width="19.4" height="26" class="f-acc"/><text x="24.2" y="57" text-anchor="middle" font-size="9.5" style="fill:#fff">1</text><rect x="34.9" y="40" width="80.6" height="26" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="75.19999999999999" y="57" text-anchor="middle" font-size="9.5">4</text><rect x="116.5" y="40" width="80.6" height="26" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="156.8" y="57" text-anchor="middle" font-size="9.5">4</text><rect x="198.1" y="40" width="80.6" height="26" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="238.39999999999998" y="57" text-anchor="middle" font-size="9.5">4</text><rect x="279.7" y="40" width="80.6" height="26" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="320" y="57" text-anchor="middle" font-size="9.5">4</text><rect x="361.3" y="40" width="80.6" height="26" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="401.59999999999997" y="57" text-anchor="middle" font-size="9.5">4</text><rect x="442.9" y="40" width="80.6" height="26" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="483.2" y="57" text-anchor="middle" font-size="9.5">4</text><rect x="524.5" y="40" width="80.6" height="26" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="564.8" y="57" text-anchor="middle" font-size="9.5">4</text><rect x="606.1" y="40" width="19.4" height="26" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="615.8" y="57" text-anchor="middle" font-size="9.5">1</text><rect x="626.5" y="40" width="19.4" height="26" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="636.2" y="57" text-anchor="middle" font-size="9.5">1</text><rect x="646.9" y="40" width="19.4" height="26" class="f-acc"/><text x="656.6" y="57" text-anchor="middle" font-size="9.5" style="fill:#fff">1</text><path d="M36.4,72 V77 H195.6 V72" class="ink" stroke-width="1" fill="none"/><text x="116" y="92" text-anchor="middle">full tile</text><path d="M199.6,72 V77 H358.79999999999995 V72" class="ink" stroke-width="1" fill="none"/><text x="279.2" y="92" text-anchor="middle">full tile</text><path d="M362.79999999999995,72 V77 H522 V72" class="ink" stroke-width="1" fill="none"/><text x="442.4" y="92" text-anchor="middle">full tile</text><path d="M526,72 V77 H644.4 V72" class="ink" stroke-width="1" fill="none"/><text x="585.2" y="92" text-anchor="middle">rest</text><text x="14" y="92" class="acc">border</text><text x="666.8" y="92" class="acc" text-anchor="end">border</text><text x="14" y="114" class="mut">4: a vector of four columns; 1: a single column. The three full tiles run the same code.</text></svg>
```

**Figure 6.2.** The pieces of code for a row of 32 results, under the schedule `n d p qq:8 c i j q:vector`. Two vectors of four compute eight columns at a time in the middle. The border columns are computed alone.

A tile of eight fits three times into the 30 columns in the middle. What is left is a piece of six, one vector and two single columns. The generator writes a version for each, and nobody has to do it by hand. The kernel has {{n(loops.convPieces, 0)}} innermost statements where the handwritten one had one.

> **Try it.** In [the border sketch](lab:sketch?id=06-loops/borders&filter=5&pad=2) each colour is one piece of code. Make the filter larger, and watch the part that vectors can reach shrink.

## 6.6 Addresses by adding

The innermost loop computes `32 * k + j` in every step. A multiplication by a constant is cheap, but this one is done for every number that is loaded. In each step of k the position grows by 32. So the generator can keep it in a variable and add 32:

```js
for (let k = 0, p4 = p0, p5 = p2; k < 64; k++, p4++, p5 += 32) {
  s0 = f(s0 + f(a[p4] * b[p5]));
}
```

Compiler writers call this **strength reduction**: a multiplication in a loop is replaced by an addition. It is done for all loops from the outside to the inside, so the part of a position that does not depend on k is computed before the loop over k starts. In JavaScript it makes no difference that we could measure, because the browser's compiler does the same. In WebAssembly the plain kernel `i j k` became about a quarter faster.

## 6.7 Printing for other machines

The tree says nothing about a language, so it can be printed for several.

**WebAssembly.** Here compiler-toolkit takes over. It has a language called Mid, whose operations are single machine instructions, and it is in SSA form, like our IR in Chapter 3. That raises a question which the networks of Chapter 3 never did. In a loop, `s0` changes. In SSA every value is defined once. The solution is to treat the loop as a function that calls itself: `s0`, `k` and the positions are its parameters, and at the end of the body it starts again with new values for them.

<!-- code:lib/emit.js#loopWords -->
```js
// carried: the values that change; body(v, values) returns the next
function loop(lo, hi, step, carried, body, sure = false) {
  const first = carried.map((x) => x.v);
  const types = carried.map((x) => x.type);
  const head = c.label('loop', ['i32', ...types]);     // parameters
  const done = c.label('done', types);
  // no steps at all? sure: the generator knows there are some
  if (!sure) c.branchOut(b['i32.ge_s'](lo, hi), done, ...first);
  c.goto(head, lo, ...first);
  const [v, ...now] = c.bind(head);
  const next = body(v, now), more = add(v, i(step));
  c.branchOut(b['i32.ge_s'](more, hi), done, ...next);
  c.goto(head, more, ...next);
  return c.bind(done);                    // the values at the end
}
```

Our printer walks the tree and calls such functions. Mid checks that every value has the right type, chooses local variables, and writes the bytes. The best kernel of the table above has {{n(loops.matmul[4].bytes, 0)}} bytes.

**A GPU.** The loops over the results become threads. The word `:thread` marks them, and what remains is the body of the kernel. For `i:thread j:thread k` the printer writes:

```wgsl
@compute @workgroup_size(16, 4)
fn kernel(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= 32 || id.y >= 4) { return; }
  let j = i32(id.x);
  let i = i32(id.y);
  var s0 = 0.0;
  for (var k = 0; k < 64; k++) {
    s0 += a[64 * i + k] * b[32 * k + j];
  }
  y[32 * i + j] = s0;
}
```

It is the kernel of §5.7. The last index of the result becomes the column of the thread, so that neighbouring threads read neighbouring numbers of b, as §5.5 demands.

## 6.8 No schedule may change the result

The generator makes many decisions, and a mistake in any of them gives wrong numbers or reads outside the arrays. The property to test is simple: for every description and every schedule, the result is that of the plain loops, up to the tolerance. So the test makes random schedules:

<!-- code:lib/testing6.js#randomSchedule -->
```js
function randomSchedule(d, r) {
  const over = d.sum?.over ?? [], last = d.vars.at(-1);
  let words = shuffle(r, [...d.vars, ...over]);
  // tile some of the loops; the outer one goes to an earlier place
  for (const v of shuffle(r, words).slice(0, 3)) {
    const at = Math.floor(r() * (words.indexOf(v) + 1));
    words.splice(at, 0, `${v}${v}:${pick(r, [2, 3, 4, 8, 16])}`);
  }
  // unrolled loops and the vector loop go to the end
  const inner = r() < 0.7 ? [`${last}:vector`] : [];
  if (r() < 0.5 && d.vars.length > 1) inner.unshift(`${d.vars.at(-2)}:unroll`);
  const fixed = inner.map((w) => w.split(':')[0]);
  words = words.filter((w) => !fixed.includes(w));
  return [...words, ...inner].join(' ');
}
```

Two mistakes were found that way while this chapter was written.

- With `… j ii:16 i c p:unroll q:vector`, a border column belonged to a group of four in one part of the loop over j and stood alone in another. Its sum was collected in two different variables. Now columns at a border are always alone.
- With a border of 1 and a filter with one row, the first row of the result has no terms at all. The generator dropped all code for it, and the memory kept what was there before. Now results that may have no terms are set to zero first.

Neither would have been noticed on our network, which has no such shapes. After the repairs, 6,000 random cases passed. In four of five, the result agreed with that of the plain loops to the last bit.

## 6.9 The engine

A kernel is determined by its description, the shapes, the schedule and the target. So a text made of these four can serve as a key, and the same kernel is never made twice:

<!-- code:lib/engine6.js#cache -->
```js
// a kernel depends on its description, the shapes and the schedule, and on nothing else
const keyOf = (text, shapes, schedule, target) =>
  JSON.stringify([target, text, shapes, schedule]);
class KernelCache {
  constructor() { this.made = new Map(); this.hits = 0; }
  get(key, make) {
    if (this.made.has(key)) this.hits++;
    else this.made.set(key, make());
    return this.made.get(key);
  }
}
```

The second network has {{n(loops.net.kernels, 0)}} steps and needs {{n(loops.net.made, 0)}} kernels. The others are found in the cache.

What is missing is somebody who chooses the schedules. For now a function does, with one rule per kind of operation:

<!-- code:lib/engine6.js#schedules -->
```js
// one schedule per kind of operation, chosen by hand; last: the last dimension
function byHand(kind, d) {
  const vars = d.vars, last = vars.at(-1), outer = vars.slice(0, -1);
  if (kind === 'conv') return 'n d p qq:16 c i j q:vector';
  if (kind === 'matmul') {
    const row = outer.at(-1);
    return [...outer.slice(0, -1), `${row}${row}:2`, `${last}${last}:16`,
      'k', `${row}:unroll`, `${last}:vector`].join(' ');
  }
  if (d.sum) return null;               // the mean: loops as they come
  return [...outer, `${last}${last}:8`, `${last}:vector`].join(' ');
}
```

All buffers of the engine lie in one memory of WebAssembly, and a step of the plan is a call with their positions. This is the result:

| kernels | time per request | build |
|---|---:|---:|
| Chapter 4, one per operation, for all shapes | {{ms(loops.net.plain)}} | |
| generated JavaScript, plain loops | {{ms(loops.net.js)}} | {{ms(loops.net.jsBuild, 0)}} |
| generated WebAssembly, plain loops | {{ms(loops.net.scalar)}} | {{ms(loops.net.scalarBuild, 0)}} |
| generated WebAssembly, scheduled | {{ms(loops.net.byhand)}} | {{ms(loops.net.byhandBuild, 0)}} |

The build has become slower, because each kernel passes through the generator and through Mid. For an engine that answers a thousand requests this does not matter.

The convolutions take {{us(loops.net.conv, 0)}} of the last row, the matrix products {{us(loops.net.matmul, 0)}}, and all other steps together {{us(loops.net.rest, 0)}}. These last ones do almost no arithmetic. They load numbers, change them a little, and store them for the next step to load again. The next chapter removes most of them.

## 6.10 Toward a reusable API

```js
// lib/notation.js
describe(kind, shapes, shape, attrs)    // → 'y[i,j] = …'
// lib/loops.js
nest(text, shapes, schedule)            // → tree of loops
// lib/printers.js, lib/emit.js
js(tree)   wgsl(tree)   wasm(tree)      // → text, text, bytes
// lib/engine6.js
build(fn, { choose, cache })            // → run(input)
//   choose(kind, description, shapes) → schedule
```

`choose` is the interesting argument. It is where a compiler decides, and the next five chapters are about deciding well.

## Key points

- One line of index notation states what a kernel computes and leaves open how. Loops are derived from it.
- If indices are sums of variables with whole factors, they can be simplified, compared and bounded with a few lines of code.
- A schedule orders, tiles, unrolls and vectorizes the loops. It changes the speed and never the result, apart from the order in which sums are rounded.
- A vector instruction needs neighbours in memory. The order of the loops decides whether there are any.
- At borders and for remainders, the generator cuts the loops and writes a version for each part.
- One tree of loops can be printed for several machines, and the text that describes a kernel is the key under which it is kept.

## Further reading

- [Halide](lab:demo?id=halide) introduced the separation of an algorithm from its schedule. The introduction of the paper explains why it pays.
- [TVM](lab:demo?id=tvm) builds a compiler for neural networks on the same idea, and prints for many machines.
- [Exo](lab:demo?id=exo) makes each scheduling step a rewrite that is checked.
- [TACO](lab:demo?id=taco) starts from index notation too, and handles matrices in which most numbers are zero.
- [WebAssembly SIMD](lab:demo?id=wasmsimd) lists the vector instructions that the kernels use.
