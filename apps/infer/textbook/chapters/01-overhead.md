# What an inference compiler does

Once a neural network is trained, answering a request with it is a fixed list of additions and multiplications. The program that carries them out can spend most of its time on something else. This chapter runs one small network in several ways and measures where the time goes: into the arithmetic, into the decisions made before each piece of arithmetic, or into moving numbers from memory. It then lists what is known before the first request arrives, which is what allows a compiler to make those decisions once. Afterwards you will be able to time a program without fooling yourself, say which of the three limits is holding it back, and say which part of a compiler addresses that limit.

## 1.1 One request

The example for the first three chapters is a network that reads handwritten digits. Its input is a picture of 8 × 8 grey pixels. Its output is ten numbers, one score for each digit from 0 to 9, and the answer is the digit with the largest score. A **request** is one question put to the network: a picture goes in, ten scores come out.

All these numbers are kept in tensors. A **tensor** is an array of numbers together with its **shape**, the list of its lengths along each dimension. The picture is a tensor of shape [1, 64]: one row of 64 columns, holding the pixels of the picture read row by row. The first length is 1 because a request may hold several pictures, one per row, which §1.3 uses. In memory a tensor is one flat array, row after row, so the element in row i and column j of a tensor with N columns is number i · N + j of the array.

<!-- code:lib/tensor.js#tensor -->
```js
// how many elements: size([1, 64]) is 64
const size = (shape) => shape.reduce((a, b) => a * b, 1);

function tensor(shape, data = new Float32Array(size(shape))) {
  return { type: 'f32', shape, data };
}
```

The network is two equations:

$$ h = \mathrm{relu}(x\,W_1 + b_1), \qquad y = h\,W_2 + b_2 . $$

Here x is the picture, h is an intermediate tensor of shape [1, 32], and y holds the ten scores. The other four tensors, $W_1$ of shape [64, 32], $b_1$ of shape [32], $W_2$ of shape [32, 10] and $b_2$ of shape [10], are the network's **weights**: 2,410 numbers that were found by *training*, a long computation that adjusts them until labelled example pictures get the right answers. Training was finished before this book begins, and from here on the weights are constants. Computing y from x with fixed weights is called **inference**. This network was trained on 1,437 pictures from a public collection ([Alpaydin and Kaynak, 1998](lab:demo?id=digitsdata)) and gives the right digit for 347 of the 360 pictures it was not trained on.

The equations use three operations. Adding $b_1$ adds one number to each column. The function relu replaces every negative element by zero and leaves the others alone. The product $x\,W_1$ is a *matrix product*: the element in row i and column j of A · B is the sum, over k, of A's element (i, k) times B's element (k, j),

$$ (AB)_{ij} = \sum_{k} A_{ik}\,B_{kj} . $$

For example, multiplying the 1 × 2 row (1, 2) by the 2 × 3 matrix with rows (1, 0, 2) and (3, 1, 0) gives a 1 × 3 row whose first element is 1 · 1 + 2 · 3 = 7. The number of columns of A must equal the number of rows of B, and the result has A's rows and B's columns.

An **operator** is a function like these, from tensors to a tensor. The digit network is five operators, and the book always lists them in this order. The unit of work is the **FLOP**, one floating-point addition, multiplication or comparison. A matrix product of shapes [M, K] and [K, N] has M · N results, each a sum of K products, so it takes 2 · M · K · N FLOP, counting the addition of the first product to zero.

| operator | inputs | result | FLOP |
|---|---|---|---:|
| matmul | x [1, 64], W1 [64, 32] | h0 [1, 32] | 4,096 |
| add | h0, b1 [32] | h1 [1, 32] | 32 |
| relu | h1 | h [1, 32] | 32 |
| matmul | h, W2 [32, 10] | y0 [1, 10] | 640 |
| add | y0, b2 [10] | y [1, 10] | 10 |
| | | one request | 4,810 |

<!-- fig:01-overhead/request -->
```svg
<svg viewBox="0 0 680 212" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="14" y="22" class="b">x</text><text x="28" y="22" class="mut">[1, 64]</text><rect x="14" y="46" width="13" height="13" class="f-paper"/><rect x="27" y="46" width="13" height="13" class="f-paper"/><rect x="40" y="46" width="13" height="13" class="f-paper"/><rect x="53" y="46" width="13" height="13" class="f-paper"/><rect x="53" y="46" width="13" height="13" class="f-ink" fill-opacity="0.25"/><rect x="66" y="46" width="13" height="13" class="f-paper"/><rect x="66" y="46" width="13" height="13" class="f-ink" fill-opacity="0.75"/><rect x="79" y="46" width="13" height="13" class="f-paper"/><rect x="92" y="46" width="13" height="13" class="f-paper"/><rect x="105" y="46" width="13" height="13" class="f-paper"/><rect x="14" y="59" width="13" height="13" class="f-paper"/><rect x="27" y="59" width="13" height="13" class="f-paper"/><rect x="40" y="59" width="13" height="13" class="f-paper"/><rect x="53" y="59" width="13" height="13" class="f-paper"/><rect x="53" y="59" width="13" height="13" class="f-ink" fill-opacity="0.75"/><rect x="66" y="59" width="13" height="13" class="f-paper"/><rect x="66" y="59" width="13" height="13" class="f-ink" fill-opacity="1.00"/><rect x="79" y="59" width="13" height="13" class="f-paper"/><rect x="79" y="59" width="13" height="13" class="f-ink" fill-opacity="0.50"/><rect x="92" y="59" width="13" height="13" class="f-paper"/><rect x="105" y="59" width="13" height="13" class="f-paper"/><rect x="14" y="72" width="13" height="13" class="f-paper"/><rect x="27" y="72" width="13" height="13" class="f-paper"/><rect x="40" y="72" width="13" height="13" class="f-paper"/><rect x="40" y="72" width="13" height="13" class="f-ink" fill-opacity="0.25"/><rect x="53" y="72" width="13" height="13" class="f-paper"/><rect x="53" y="72" width="13" height="13" class="f-ink" fill-opacity="1.00"/><rect x="66" y="72" width="13" height="13" class="f-paper"/><rect x="66" y="72" width="13" height="13" class="f-ink" fill-opacity="0.94"/><rect x="79" y="72" width="13" height="13" class="f-paper"/><rect x="79" y="72" width="13" height="13" class="f-ink" fill-opacity="0.50"/><rect x="92" y="72" width="13" height="13" class="f-paper"/><rect x="105" y="72" width="13" height="13" class="f-paper"/><rect x="14" y="85" width="13" height="13" class="f-paper"/><rect x="27" y="85" width="13" height="13" class="f-paper"/><rect x="27" y="85" width="13" height="13" class="f-ink" fill-opacity="0.06"/><rect x="40" y="85" width="13" height="13" class="f-paper"/><rect x="40" y="85" width="13" height="13" class="f-ink" fill-opacity="0.94"/><rect x="53" y="85" width="13" height="13" class="f-paper"/><rect x="53" y="85" width="13" height="13" class="f-ink" fill-opacity="0.50"/><rect x="66" y="85" width="13" height="13" class="f-paper"/><rect x="66" y="85" width="13" height="13" class="f-ink" fill-opacity="0.88"/><rect x="79" y="85" width="13" height="13" class="f-paper"/><rect x="79" y="85" width="13" height="13" class="f-ink" fill-opacity="0.44"/><rect x="92" y="85" width="13" height="13" class="f-paper"/><rect x="105" y="85" width="13" height="13" class="f-paper"/><rect x="14" y="98" width="13" height="13" class="f-paper"/><rect x="27" y="98" width="13" height="13" class="f-paper"/><rect x="27" y="98" width="13" height="13" class="f-ink" fill-opacity="0.38"/><rect x="40" y="98" width="13" height="13" class="f-paper"/><rect x="40" y="98" width="13" height="13" class="f-ink" fill-opacity="1.00"/><rect x="53" y="98" width="13" height="13" class="f-paper"/><rect x="53" y="98" width="13" height="13" class="f-ink" fill-opacity="0.50"/><rect x="66" y="98" width="13" height="13" class="f-paper"/><rect x="66" y="98" width="13" height="13" class="f-ink" fill-opacity="0.88"/><rect x="79" y="98" width="13" height="13" class="f-paper"/><rect x="79" y="98" width="13" height="13" class="f-ink" fill-opacity="0.88"/><rect x="92" y="98" width="13" height="13" class="f-paper"/><rect x="92" y="98" width="13" height="13" class="f-ink" fill-opacity="0.25"/><rect x="105" y="98" width="13" height="13" class="f-paper"/><rect x="14" y="111" width="13" height="13" class="f-paper"/><rect x="27" y="111" width="13" height="13" class="f-paper"/><rect x="27" y="111" width="13" height="13" class="f-ink" fill-opacity="0.63"/><rect x="40" y="111" width="13" height="13" class="f-paper"/><rect x="40" y="111" width="13" height="13" class="f-ink" fill-opacity="1.00"/><rect x="53" y="111" width="13" height="13" class="f-paper"/><rect x="53" y="111" width="13" height="13" class="f-ink" fill-opacity="1.00"/><rect x="66" y="111" width="13" height="13" class="f-paper"/><rect x="66" y="111" width="13" height="13" class="f-ink" fill-opacity="1.00"/><rect x="79" y="111" width="13" height="13" class="f-paper"/><rect x="79" y="111" width="13" height="13" class="f-ink" fill-opacity="0.81"/><rect x="92" y="111" width="13" height="13" class="f-paper"/><rect x="92" y="111" width="13" height="13" class="f-ink" fill-opacity="0.06"/><rect x="105" y="111" width="13" height="13" class="f-paper"/><rect x="14" y="124" width="13" height="13" class="f-paper"/><rect x="27" y="124" width="13" height="13" class="f-paper"/><rect x="40" y="124" width="13" height="13" class="f-paper"/><rect x="53" y="124" width="13" height="13" class="f-paper"/><rect x="53" y="124" width="13" height="13" class="f-ink" fill-opacity="0.13"/><rect x="66" y="124" width="13" height="13" class="f-paper"/><rect x="66" y="124" width="13" height="13" class="f-ink" fill-opacity="1.00"/><rect x="79" y="124" width="13" height="13" class="f-paper"/><rect x="79" y="124" width="13" height="13" class="f-ink" fill-opacity="0.25"/><rect x="92" y="124" width="13" height="13" class="f-paper"/><rect x="105" y="124" width="13" height="13" class="f-paper"/><rect x="14" y="137" width="13" height="13" class="f-paper"/><rect x="27" y="137" width="13" height="13" class="f-paper"/><rect x="40" y="137" width="13" height="13" class="f-paper"/><rect x="53" y="137" width="13" height="13" class="f-paper"/><rect x="53" y="137" width="13" height="13" class="f-ink" fill-opacity="0.25"/><rect x="66" y="137" width="13" height="13" class="f-paper"/><rect x="66" y="137" width="13" height="13" class="f-ink" fill-opacity="0.81"/><rect x="79" y="137" width="13" height="13" class="f-paper"/><rect x="79" y="137" width="13" height="13" class="f-ink" fill-opacity="0.13"/><rect x="92" y="137" width="13" height="13" class="f-paper"/><rect x="105" y="137" width="13" height="13" class="f-paper"/><rect x="14" y="46" width="104" height="104" fill="none" class="hair" stroke-width="1"/><text x="14" y="166" class="mut">an 8 × 8 picture,</text><text x="14" y="180" class="mut">read row by row</text><text x="218" y="22" class="b">h1</text><text x="238" y="22" class="mut">[1, 32]</text><line x1="258" y1="40" x2="258" y2="195.2" class="hair" stroke-width="1"/><rect x="229.5" y="42" width="28.5" height="3.6" class="f-ink"/><rect x="258" y="46.6" width="13.6" height="3.6" class="f-ink"/><rect x="258" y="51.2" width="20.6" height="3.6" class="f-ink"/><rect x="258" y="55.8" width="3.4" height="3.6" class="f-ink"/><rect x="256.4" y="60.4" width="1.6" height="3.6" class="f-ink"/><rect x="258" y="65" width="23.3" height="3.6" class="f-ink"/><rect x="258" y="69.6" width="23.9" height="3.6" class="f-ink"/><rect x="258" y="74.2" width="28.1" height="3.6" class="f-ink"/><rect x="258" y="78.8" width="17.4" height="3.6" class="f-ink"/><rect x="258" y="83.4" width="17.6" height="3.6" class="f-ink"/><rect x="258" y="88" width="19.7" height="3.6" class="f-ink"/><rect x="254.3" y="92.6" width="3.7" height="3.6" class="f-ink"/><rect x="258" y="97.2" width="23.6" height="3.6" class="f-ink"/><rect x="258" y="101.8" width="0.6" height="3.6" class="f-ink"/><rect x="258" y="106.4" width="11.6" height="3.6" class="f-ink"/><rect x="258" y="111" width="8.3" height="3.6" class="f-ink"/><rect x="258" y="115.6" width="18" height="3.6" class="f-ink"/><rect x="258" y="120.2" width="12.8" height="3.6" class="f-ink"/><rect x="258" y="124.8" width="15.6" height="3.6" class="f-ink"/><rect x="258" y="129.4" width="35.8" height="3.6" class="f-ink"/><rect x="258" y="134" width="1.9" height="3.6" class="f-ink"/><rect x="258" y="138.6" width="11.1" height="3.6" class="f-ink"/><rect x="258" y="143.2" width="16.2" height="3.6" class="f-ink"/><rect x="258" y="147.8" width="3.7" height="3.6" class="f-ink"/><rect x="258" y="152.4" width="14.2" height="3.6" class="f-ink"/><rect x="258" y="157" width="26.9" height="3.6" class="f-ink"/><rect x="258" y="161.6" width="13.7" height="3.6" class="f-ink"/><rect x="245.6" y="166.2" width="12.4" height="3.6" class="f-ink"/><rect x="257.2" y="170.8" width="0.8" height="3.6" class="f-ink"/><rect x="258" y="175.4" width="18.9" height="3.6" class="f-ink"/><rect x="252.7" y="180" width="5.3" height="3.6" class="f-ink"/><rect x="258" y="184.6" width="6.8" height="3.6" class="f-ink"/><text x="368" y="22" class="b">h</text><text x="380" y="22" class="mut">[1, 32]</text><line x1="408" y1="40" x2="408" y2="195.2" class="hair" stroke-width="1"/><rect x="408" y="42" width="0.6" height="3.6" class="f-ink"/><rect x="408" y="46.6" width="13.6" height="3.6" class="f-ink"/><rect x="408" y="51.2" width="20.6" height="3.6" class="f-ink"/><rect x="408" y="55.8" width="3.4" height="3.6" class="f-ink"/><rect x="408" y="60.4" width="0.6" height="3.6" class="f-ink"/><rect x="408" y="65" width="23.3" height="3.6" class="f-ink"/><rect x="408" y="69.6" width="23.9" height="3.6" class="f-ink"/><rect x="408" y="74.2" width="28.1" height="3.6" class="f-ink"/><rect x="408" y="78.8" width="17.4" height="3.6" class="f-ink"/><rect x="408" y="83.4" width="17.6" height="3.6" class="f-ink"/><rect x="408" y="88" width="19.7" height="3.6" class="f-ink"/><rect x="408" y="92.6" width="0.6" height="3.6" class="f-ink"/><rect x="408" y="97.2" width="23.6" height="3.6" class="f-ink"/><rect x="408" y="101.8" width="0.6" height="3.6" class="f-ink"/><rect x="408" y="106.4" width="11.6" height="3.6" class="f-ink"/><rect x="408" y="111" width="8.3" height="3.6" class="f-ink"/><rect x="408" y="115.6" width="18" height="3.6" class="f-ink"/><rect x="408" y="120.2" width="12.8" height="3.6" class="f-ink"/><rect x="408" y="124.8" width="15.6" height="3.6" class="f-ink"/><rect x="408" y="129.4" width="35.8" height="3.6" class="f-ink"/><rect x="408" y="134" width="1.9" height="3.6" class="f-ink"/><rect x="408" y="138.6" width="11.1" height="3.6" class="f-ink"/><rect x="408" y="143.2" width="16.2" height="3.6" class="f-ink"/><rect x="408" y="147.8" width="3.7" height="3.6" class="f-ink"/><rect x="408" y="152.4" width="14.2" height="3.6" class="f-ink"/><rect x="408" y="157" width="26.9" height="3.6" class="f-ink"/><rect x="408" y="161.6" width="13.7" height="3.6" class="f-ink"/><rect x="408" y="166.2" width="0.6" height="3.6" class="f-ink"/><rect x="408" y="170.8" width="0.6" height="3.6" class="f-ink"/><rect x="408" y="175.4" width="18.9" height="3.6" class="f-ink"/><rect x="408" y="180" width="0.6" height="3.6" class="f-ink"/><rect x="408" y="184.6" width="6.8" height="3.6" class="f-ink"/><text x="520" y="22" class="b">y</text><text x="532" y="22" class="mut">[1, 10]</text><line x1="560" y1="40" x2="560" y2="195.2" class="hair" stroke-width="1"/><rect x="546.7" y="42" width="13.3" height="13.7" class="f-ink"/><text x="608" y="53" class="mut" font-size="10">0: -6.0</text><rect x="560" y="56.7" width="4.7" height="13.7" class="f-ink"/><text x="608" y="67.7" class="mut" font-size="10">1: 2.1</text><rect x="523.8" y="71.4" width="36.2" height="13.7" class="f-ink"/><text x="608" y="82.4" class="mut" font-size="10">2: -16.5</text><rect x="521.7" y="86.2" width="38.3" height="13.7" class="f-ink"/><text x="608" y="97.2" class="mut" font-size="10">3: -17.4</text><rect x="560" y="100.9" width="23.7" height="13.7" class="f-acc"/><text x="608" y="111.9" class="acc" font-size="10">4: 10.8</text><rect x="529.3" y="115.6" width="30.7" height="13.7" class="f-ink"/><text x="608" y="126.6" class="mut" font-size="10">5: -13.9</text><rect x="552.4" y="130.3" width="7.6" height="13.7" class="f-ink"/><text x="608" y="141.3" class="mut" font-size="10">6: -3.5</text><rect x="553" y="145" width="7" height="13.7" class="f-ink"/><text x="608" y="156" class="mut" font-size="10">7: -3.2</text><rect x="539.2" y="159.8" width="20.8" height="13.7" class="f-ink"/><text x="608" y="170.8" class="mut" font-size="10">8: -9.4</text><rect x="532.2" y="174.5" width="27.8" height="13.7" class="f-ink"/><text x="608" y="185.5" class="mut" font-size="10">9: -12.6</text><line x1="128" y1="106" x2="212" y2="106" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="170" y="86" text-anchor="middle">matmul W1</text><text x="170" y="99" text-anchor="middle">add b1</text><line x1="306" y1="106" x2="362" y2="106" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="334" y="99" text-anchor="middle">relu</text><line x1="456" y1="106" x2="514" y2="106" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="484" y="86" text-anchor="middle">matmul W2</text><text x="484" y="99" text-anchor="middle">add b2</text></svg>
```

**Figure 1.1.** A handwritten 4 on its way through the network, computed with the real weights. Each bar is one element, to the left of the line if it is negative. The relu operator removes the negative bars of h1. The largest of the ten scores is the one for 4.

Every version of the network in this chapter computes these same operators on the same numbers. The versions differ by a factor of 45 in the time they take, so the arithmetic alone cannot explain that time.

> **Try it.** Open [the request sketch at step 1](lab:sketch?id=01-overhead/request&step=1) and step forward. Then set `test image` to 3. The picture is labelled 9, and the network scores 3 a little higher: it is one of the 13 it gets wrong.

## 1.2 How a framework runs it

A **framework** is a library that provides operators and runs them on request. PyTorch is the most used one. A program calls an operator as it would call any function, and the framework computes the result before the call returns. This way of running a network is called **eager execution**. It is convenient, because the network is an ordinary program: you can print an intermediate tensor, branch on it, or change the next line ([Paszke et al., 2019](lab:demo?id=pytorch19)). It also means that the framework learns about each operator only when it is called, and has to be ready for any operator on any tensor.

The book has its own framework, so that this can be seen whole. It keeps a table with one entry per operator. An entry holds a rule that checks the input shapes and computes the result's shape, and one or more kernels. A **kernel** is the code that does an operator's arithmetic for one type of number on one kind of processor. It receives memory for its output and does nothing but fill it in.

<!-- code:lib/eager.js#ops -->
```js
const OPS = {
  matmul: {
    shape(a, b) {
      if (a.length !== 2 || b.length !== 2 || a[1] !== b[0])
        throw new Error(`matmul: [${a}] · [${b}]`);
      return [a[0], b[1]];
    },
    kernel: { f32: kernels.matmul },
  },
  add: {
    shape(a, b) {
      if (b.length !== 1 || b[0] !== a[a.length - 1])
        throw new Error(`add: [${a}] + [${b}]`);
      return a;
    },
    kernel: { f32: kernels.add },
  },
  relu: { shape: (a) => a, kernel: { f32: kernels.relu } },
};
```

Every operator then goes through the same function:

<!-- code:lib/eager.js#call -->
```js
function call(name, ...args) {
  // 1. which operator is this?
  const op = OPS[name];
  // 2. do the shapes fit, and what shape comes out?
  const shape = op.shape(...args.map((a) => a.shape));
  // 3. which code handles this element type?
  const kernel = op.kernel[args[0].type];
  // 4. memory for the result
  const out = tensor(shape, new Float32Array(size(shape)));
  // 5. the arithmetic
  kernel(out, ...args);
  return out;
}
```

Step 5 is the arithmetic. Steps 1 to 4 exist because `call` knows nothing in advance. It must find the operator by name, because the name is an argument. It must check the shapes, because the previous caller may have passed others. It must choose the kernel by element type, which is called **dispatch**. And it must allocate memory for a result whose size it has only just computed, because the caller may keep the result forever.

The network is five calls:

<!-- code:lib/eager.js#model -->
```js
function model({ W1, b1, W2, b2 }) {
  return (x) => {
    const h = call('relu', call('add', call('matmul', x, W1), b1));
    return call('add', call('matmul', h, W2), b2);
  };
}
```

One request therefore goes through steps 1 to 4 five times. The fifth call does all of them in order to add ten numbers.

Production frameworks do the same work with more cases to consider. In PyTorch each operator has a table of functions, and a component called the dispatcher computes a key from the inputs on every call: which processor the tensors live on, and whether training or tracing is switched on. It then jumps to the function for that key ([Yang, 2020](lab:demo?id=dispatcher)). On the book's machine PyTorch needs 1.03 µs to add two tensors of one element each, and 1.01 µs to add two tensors of 256 elements. The time does not depend on the 255 further additions, because almost none of it is addition.

## 1.3 Measuring a request

The **latency** of a request is the time from asking to having the answer. Measuring it takes a clock and some care, because the first number you read off is usually wrong in one of four ways.

**The clock moves in steps.** A clock reading is only as fine as the **clock step**, the smallest change the clock can show. A browser deliberately makes its clock coarse, moving in steps of 5 µs in an isolated page and 100 µs in others, so that pages cannot spy on each other through timing ([MDN](lab:demo?id=perfnow)). A request that takes 10 µs cannot be timed alone with such a clock. The remedy is to time many requests together and divide.

**The first requests are slower.** Figure 1.2 shows the time of every request after the program starts. The first takes 1.58 ms, and requests settle near 11.5 µs only after a thousand or so. V8, the program that runs JavaScript in Node and in Chrome, starts by interpreting a function and compiles it when it has been called often enough. Memory has to be requested from the operating system once, and tables have to be filled. The requests made before the times settle are called **warm-up**. PyTorch has it too: its first request in a new process took 4.8 ms, and its later ones take 6.2 µs. Report warm-up separately if it matters to you, and never average it into the rest.

<!-- fig:01-overhead/warmup -->
```svg
<svg viewBox="0 0 680 256" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<line x1="62" y1="30" x2="62" y2="220" class="hair" stroke-width="0.6"/><text x="62" y="234" class="mut" text-anchor="middle" font-size="10">1</text><line x1="189.1" y1="30" x2="189.1" y2="220" class="hair" stroke-width="0.6"/><text x="189.1" y="234" class="mut" text-anchor="middle" font-size="10">10</text><line x1="316.1" y1="30" x2="316.1" y2="220" class="hair" stroke-width="0.6"/><text x="316.1" y="234" class="mut" text-anchor="middle" font-size="10">100</text><line x1="443.2" y1="30" x2="443.2" y2="220" class="hair" stroke-width="0.6"/><text x="443.2" y="234" class="mut" text-anchor="middle" font-size="10">1000</text><line x1="62" y1="188.2" x2="532" y2="188.2" class="hair" stroke-width="0.6"/><text x="56" y="191.7" class="mut" text-anchor="end" font-size="10">1 µs</text><line x1="62" y1="142.7" x2="532" y2="142.7" class="hair" stroke-width="0.6"/><text x="56" y="146.2" class="mut" text-anchor="end" font-size="10">10 µs</text><line x1="62" y1="97.2" x2="532" y2="97.2" class="hair" stroke-width="0.6"/><text x="56" y="100.7" class="mut" text-anchor="end" font-size="10">100 µs</text><line x1="62" y1="51.7" x2="532" y2="51.7" class="hair" stroke-width="0.6"/><text x="56" y="55.2" class="mut" text-anchor="end" font-size="10">1 ms</text><line x1="62" y1="220" x2="532" y2="220" class="ink" stroke-width="1"/><line x1="62" y1="30" x2="62" y2="220" class="ink" stroke-width="1"/><text x="532" y="248" class="mut" text-anchor="end">request number</text><text x="62" y="21" class="mut">time of that request</text><polyline points="62,42.7 100.2,70 122.6,53.1 138.5,85.3 150.8,87.7 160.9,86.6 169.4,86.6 176.7,73.9 183.2,85.1 189.1,86.4 194.3,89.2 199.1,72.5 203.5,87.1 207.6,85.6 211.4,85.8 215,85.1 218.3,75.1 221.5,92.3 224.5,90.7 227.3,93.5 230,93.4 232.6,83 235,93.1 237.4,93.4 239.6,93.1 241.8,82.9 243.9,123.9 245.9,123.9 247.8,124.1 249.7,107.7 251.5,124.9 253.2,125.1 254.9,125.3 256.6,124.4 258.2,124.8 259.7,124.2 261.3,125.1 262.7,125.1 264.2,125.9 265.6,126.1 266.9,125.1 268.3,126 269.6,126.5 270.8,125.8 272.1,126.9 273.3,126.2 274.5,125.6 275.6,126.1 276.8,126.1 277.9,125.7 279,126.7 280,125.9 281.1,126 282.1,127.1 283.1,126.2 284.1,127.2 285.1,126.6 286.1,127.4 287,126.5 287.9,126.2 288.8,126.9 289.7,127.2 290.6,126.1 291.5,126.7 293.2,126.9 294.8,126.3 296.4,127 298,127.3 299.5,127 301,127.1 302.4,126.9 303.8,127.2 305.2,126.7 306.5,126.6 307.8,126.6 309.1,127.2 310.3,127 311.5,126.9 312.7,126.9 313.9,126.3 315,126.8 316.1,126.6 317.2,126.8 318.3,126.6 319.3,127 320.4,107.6 321.4,127.5 322.4,127.9 323.4,127.7 324.3,128.4 325.3,113.5 326.2,128.2 327.1,128.4 328,128.1 328.9,128.4 329.7,129 331.4,128.9 333.1,128.8 334.7,128 336.2,130.2 337.8,130.2 339.2,128.4 340.7,127.2 342.1,131.5 343.4,130.9 344.8,129.6 346.1,130.6 347.3,130.8 348.6,131.4 349.8,129.7 351,130.1 352.1,131.2 353.3,130.6 354.4,131 355.5,130.3 356.5,131 357.6,130.9 358.6,131.4 359.6,130.4 360.6,131.2 361.6,129.9 362.6,130.1 363.5,131.5 364.4,130.8 365.3,131.4 366.2,130.9 367.1,131.1 368,131.4 369.7,131.2 371.3,131.2 372.9,129.3 374.5,131.8 376,131.7 377.5,130.8 378.9,127.5 380.3,130.4 381.7,131.8 383,130.9 384.3,132.5 385.6,132.2 386.8,132 388,131.8 389.2,132.3 390.4,132.4 391.5,132.5 392.6,132.1 393.7,133.2 394.8,133.4 395.8,133.1 396.9,133.5 397.9,133.1 398.9,133.6 399.9,133.3 400.8,132.9 401.8,132.5 402.7,131.9 403.6,131.1 404.5,132.1 405.4,131.8 406.2,133.1 407.9,132.6 409.6,133.1 411.2,131.2 412.7,130.9 414.3,132.3 415.7,134.4 417.2,132.7 418.6,134.1 419.9,132.8 421.3,133.8 422.6,132.8 423.8,133.5 425.1,133.1 426.3,133.5 427.5,134.8 428.6,133.6 429.8,133.8 430.9,133.5 432,133.3 433,135.2 434.1,134.1 435.1,135.4 436.1,135.3 437.1,133.3 438.1,134.7 439.1,134.6 440,134.5 440.9,134.7 441.8,134.9 442.7,135.4 443.6,135.1 444.5,135.2 446.2,134.8 447.8,134.1 449.4,134.5 451,134.7 452.5,134.2 454,134.8 455.4,134.7 456.8,135 458.2,133.7 459.5,134.6 460.8,133.1 462.1,134.8 463.3,133.8 464.5,135.2 465.7,135.8 466.9,134.3 468,136.3 469.1,135.4 470.2,135.6 471.3,135.3 472.3,135.8 473.4,133.8 474.4,136 475.4,135.5 476.4,136.3 477.3,135.9 478.3,133.9 479.2,136.2 480.1,134.5 481,134.1 481.9,136.3 482.7,136 484.4,135.2 486.1,136 487.7,135.6 489.2,135.1 490.8,136.1 492.2,135.3 493.7,135 495.1,133.5 496.4,134.7 497.8,135.7 499,135.8 500.3,135.4 501.6,135.6 502.8,134.4 504,134.3 505.1,135.5 506.3,132.9 507.4,135.6 508.5,135.6 509.5,136 510.6,135.7 511.6,135.6 512.6,134.3 513.6,135.4 514.6,135.9 515.6,135.8 516.5,136.5 517.4,136.4 518.3,134.1 519.2,134.3 520.1,133.7 521,134.2 522.7,135.2 524.3,134.2 525.9,135.9 527.5,135 529,136.1 530.5,134.3 531.9,136.6" fill="none" class="ink" stroke-width="1.3"/><text x="540" y="142.8">lib/eager.js</text><circle cx="62" cy="42.7" r="3" class="f-ink"/><text x="72" y="36.7">1.58 ms</text><polyline points="62,93.9 100.2,168.2 122.6,173.6 138.5,176.7 150.8,134.5 160.9,174.2 169.4,180.4 176.7,177.7 183.2,171.8 189.1,154 194.3,173.8 199.1,182.3 203.5,182.4 207.6,183 211.4,183.2 215,184.7 218.3,183.7 221.5,183.8 224.5,183.1 227.3,181.2 230,182.5 232.6,182.7 235,183.3 237.4,182.2 239.6,183.9 241.8,180.5 243.9,182.6 245.9,183.1 247.8,183.9 249.7,183.6 251.5,183.6 253.2,182.5 254.9,183.4 256.6,183.9 258.2,182.6 259.7,181.9 261.3,184.1 262.7,166.4 264.2,182.2 265.6,180.3 266.9,181.5 268.3,184.2 269.6,182.5 270.8,183.6 272.1,181.6 273.3,183.9 274.5,184.1 275.6,182.9 276.8,182.2 277.9,183.5 279,183 280,182.6 281.1,166.7 282.1,182.1 283.1,183.6 284.1,182.2 285.1,183.8 286.1,181.6 287,183.4 287.9,183 288.8,184.4 289.7,182.7 290.6,183.1 291.5,183.8 293.2,183.7 294.8,182.9 296.4,183.9 298,143.4 299.5,182 301,185.6 302.4,184.8 303.8,181.9 305.2,185 306.5,185.3 307.8,185.4 309.1,185.7 310.3,185.6 311.5,185.9 312.7,185 313.9,184.7 315,185.5 316.1,185.7 317.2,184.9 318.3,184.7 319.3,185.7 320.4,185.5 321.4,185.2 322.4,183.7 323.4,185.1 324.3,186.1 325.3,186 326.2,185.7 327.1,184.8 328,185.2 328.9,186.1 329.7,185.8 331.4,184.4 333.1,185.7 334.7,184.6 336.2,185.2 337.8,185.6 339.2,184.9 340.7,185.3 342.1,183.9 343.4,185.6 344.8,185.2 346.1,185.9 347.3,176.8 348.6,185.4 349.8,185.6 351,185.2 352.1,185.7 353.3,185.4 354.4,185.8 355.5,185.8 356.5,185 357.6,185.2 358.6,185.1 359.6,185.8 360.6,185.7 361.6,185.5 362.6,184.2 363.5,184.4 364.4,185.4 365.3,185.3 366.2,185.2 367.1,185.7 368,184.8 369.7,185.1 371.3,185.4 372.9,185.4 374.5,185.6 376,185.5 377.5,185.5 378.9,162.1 380.3,187.3 381.7,170.7 383,189.1 384.3,189.1 385.6,190.3 386.8,186.1 388,189.6 389.2,190.3 390.4,189.3 391.5,191 392.6,189.1 393.7,189.9 394.8,188.7 395.8,189.9 396.9,191 397.9,191 398.9,190.5 399.9,190.7 400.8,189.7 401.8,189.2 402.7,190.7 403.6,190.7 404.5,191.2 405.4,190.9 406.2,191 407.9,189.6 409.6,184.4 411.2,190.9 412.7,190.5 414.3,190.4 415.7,190.7 417.2,189.1 418.6,190.5 419.9,190.7 421.3,191.1 422.6,190.8 423.8,191 425.1,191.1 426.3,190.8 427.5,190.7 428.6,191.2 429.8,191 430.9,191.1 432,190.9 433,191 434.1,191.2 435.1,191.1 436.1,190.9 437.1,191 438.1,191.4 439.1,191 440,190.5 440.9,191.1 441.8,190.8 442.7,191 443.6,196.6 444.5,192.8 446.2,200.1 447.8,200.2 449.4,200.1 451,199.9 452.5,198.7 454,201.2 455.4,199.2 456.8,201.6 458.2,201.3 459.5,201.3 460.8,201.3 462.1,201.6 463.3,201.6 464.5,201.9 465.7,200.6 466.9,199.9 468,202.7 469.1,202.2 470.2,206 471.3,205.9 472.3,200.1 473.4,203.2 474.4,205.5 475.4,204.2 476.4,204.5 477.3,204.9 478.3,205.8 479.2,205.6 480.1,206 481,205.9 481.9,205.8 482.7,205.6 484.4,205.4 486.1,205.7 487.7,205.2 489.2,205.8 490.8,206 492.2,205.8 493.7,205.5 495.1,205.6 496.4,205.7 497.8,205.4 499,205.8 500.3,204.5 501.6,205.4 502.8,205.6 504,204.4 505.1,206.6 506.3,206.3 507.4,204.2 508.5,205.9 509.5,206.3 510.6,206.3 511.6,206.5 512.6,205.7 513.6,206.7 514.6,204.2 515.6,206.3 516.5,206.3 517.4,206.5 518.3,206 519.2,206.3 520.1,206.3 521,206.5 522.7,206.8 524.3,208.4 525.9,207.7 527.5,208.9 529,208.6 530.5,208.6 531.9,208.6" fill="none" class="acc" stroke-width="1.3"/><text x="540" y="211.6" class="acc">Wasm, built ahead</text><circle cx="62" cy="93.9" r="3" class="f-acc"/><text x="72" y="107.9" class="acc">118 µs</text></svg>
```

**Figure 1.2.** Time of each request from the first, for the framework of §1.2 and for the WebAssembly version that §1.6 introduces; each point is the middle value of 11 fresh processes. Both axes are logarithmic: moving by one grid line multiplies by ten. The drop near request 25 is V8 replacing the interpreted kernel by compiled code.

**One time is not a distribution.** Two requests with the same input take different times. Sort all the measured times; the **percentile** p is the smallest time that a fraction p of the requests do not exceed. The **median** is percentile 50: half the requests are at least as fast. The book writes p99 for percentile 99, which one request in a hundred exceeds. The median says what a typical request takes and is not disturbed by a few slow ones, which the mean is. The high percentiles are called **tail latency**, and they matter more than their name suggests. A page that waits for 100 independent requests waits for the slowest of them, and the chance that at least one is beyond p99 is 1 − 0.99¹⁰⁰, about 63 %. In a large system the rare slow answers set the speed that people see ([Dean and Barroso, 2013](lab:demo?id=tailatscale)).

<!-- code:lib/bench.js#percentile -->
```js
// the smallest sample that a fraction p of the samples do not exceed
function percentile(sorted, p) {
  return sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)];
}
```

<!-- code:lib/bench.js#bench -->
```js
function bench(request,
               { warmup = 500, samples = 2000, inner = 1 } = {}) {
  let i = 0;
  for (let w = 0; w < warmup; w++) request(i++);   // not recorded
  const times = new Float64Array(samples);
  for (let s = 0; s < samples; s++) {
    const start = now();
    // inner > 1 when one request is shorter than the clock step
    for (let r = 0; r < inner; r++) request(i++);
    times[s] = (now() - start) / inner;
  }
  const sorted = times.slice().sort();
  return {
    times,
    median: percentile(sorted, 0.5),
    p99: percentile(sorted, 0.99),
    max: sorted[samples - 1],
    mean: times.reduce((a, b) => a + b, 0) / samples,
  };
}
```

<!-- fig:01-overhead/latency -->
```svg
<svg viewBox="0 0 680 282" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<line x1="98.3" y1="34" x2="98.3" y2="112" class="hair" stroke-width="0.6"/><text x="98.3" y="126" class="mut" text-anchor="middle" font-size="10">10 µs</text><line x1="211.2" y1="34" x2="211.2" y2="112" class="hair" stroke-width="0.6"/><text x="211.2" y="126" class="mut" text-anchor="middle" font-size="10">20 µs</text><line x1="360.3" y1="34" x2="360.3" y2="112" class="hair" stroke-width="0.6"/><text x="360.3" y="126" class="mut" text-anchor="middle" font-size="10">50 µs</text><line x1="473.2" y1="34" x2="473.2" y2="112" class="hair" stroke-width="0.6"/><text x="473.2" y="126" class="mut" text-anchor="middle" font-size="10">100 µs</text><line x1="586" y1="34" x2="586" y2="112" class="hair" stroke-width="0.6"/><text x="586" y="126" class="mut" text-anchor="middle" font-size="10">200 µs</text><line x1="62" y1="110.2" x2="652" y2="110.2" class="hair" stroke-width="0.6"/><text x="56" y="113.7" class="mut" text-anchor="end" font-size="10">1</text><line x1="62" y1="72.8" x2="652" y2="72.8" class="hair" stroke-width="0.6"/><text x="56" y="76.3" class="mut" text-anchor="end" font-size="10">100</text><line x1="62" y1="35.5" x2="652" y2="35.5" class="hair" stroke-width="0.6"/><text x="56" y="39" class="mut" text-anchor="end" font-size="10">10,000</text><line x1="62" y1="112" x2="652" y2="112" class="ink" stroke-width="1"/><line x1="62" y1="34" x2="62" y2="112" class="ink" stroke-width="1"/><text x="62" y="24" class="b">lib/eager.js allocates five arrays per request</text><rect x="108.2" y="42.5" width="6.5" height="69.5" class="f-ink"/><rect x="115.2" y="37.9" width="6.5" height="74.1" class="f-ink"/><rect x="122.3" y="42.5" width="6.5" height="69.5" class="f-ink"/><rect x="129.3" y="49.7" width="6.5" height="62.3" class="f-ink"/><rect x="136.4" y="58.4" width="6.5" height="53.6" class="f-ink"/><rect x="143.4" y="68.2" width="6.5" height="43.8" class="f-ink"/><rect x="150.5" y="74.4" width="6.5" height="37.6" class="f-ink"/><rect x="157.5" y="72.4" width="6.5" height="39.6" class="f-ink"/><rect x="164.6" y="71.7" width="6.5" height="40.3" class="f-ink"/><rect x="171.6" y="77.4" width="6.5" height="34.6" class="f-ink"/><rect x="178.7" y="80.1" width="6.5" height="31.9" class="f-ink"/><rect x="185.7" y="82.1" width="6.5" height="29.9" class="f-ink"/><rect x="192.8" y="85.5" width="6.5" height="26.5" class="f-ink"/><rect x="199.9" y="80.1" width="6.5" height="31.9" class="f-ink"/><rect x="206.9" y="78.1" width="6.5" height="33.9" class="f-ink"/><rect x="214" y="75.3" width="6.5" height="36.7" class="f-ink"/><rect x="221" y="70.1" width="6.5" height="41.9" class="f-ink"/><rect x="228.1" y="65.2" width="6.5" height="46.8" class="f-ink"/><rect x="235.1" y="67.3" width="6.5" height="44.7" class="f-ink"/><rect x="242.2" y="75.2" width="6.5" height="36.8" class="f-ink"/><rect x="249.2" y="83.2" width="6.5" height="28.8" class="f-ink"/><rect x="256.3" y="90.7" width="6.5" height="21.3" class="f-ink"/><rect x="263.3" y="90" width="6.5" height="22" class="f-ink"/><rect x="270.4" y="85.9" width="6.5" height="26.1" class="f-ink"/><rect x="277.4" y="83.2" width="6.5" height="28.8" class="f-ink"/><rect x="284.5" y="75.2" width="6.5" height="36.8" class="f-ink"/><rect x="291.5" y="78.8" width="6.5" height="33.2" class="f-ink"/><rect x="298.6" y="88.8" width="6.5" height="23.2" class="f-ink"/><rect x="305.6" y="88.8" width="6.5" height="23.2" class="f-ink"/><rect x="312.7" y="95.7" width="6.5" height="16.3" class="f-ink"/><rect x="319.7" y="101.3" width="6.5" height="10.7" class="f-ink"/><rect x="326.8" y="89.4" width="6.5" height="22.6" class="f-ink"/><rect x="333.8" y="101.3" width="6.5" height="10.7" class="f-ink"/><rect x="340.9" y="93.3" width="6.5" height="18.7" class="f-ink"/><rect x="348" y="104.6" width="6.5" height="7.4" class="f-ink"/><rect x="355" y="110.2" width="6.5" height="1.8" class="f-ink"/><rect x="362.1" y="95.7" width="6.5" height="16.3" class="f-ink"/><rect x="369.1" y="110.2" width="6.5" height="1.8" class="f-ink"/><rect x="376.2" y="101.3" width="6.5" height="10.7" class="f-ink"/><rect x="383.2" y="95.7" width="6.5" height="16.3" class="f-ink"/><rect x="404.4" y="110.2" width="6.5" height="1.8" class="f-ink"/><rect x="432.6" y="110.2" width="6.5" height="1.8" class="f-ink"/><rect x="446.7" y="110.2" width="6.5" height="1.8" class="f-ink"/><rect x="496" y="110.2" width="6.5" height="1.8" class="f-ink"/><rect x="566.6" y="101.3" width="6.5" height="10.7" class="f-ink"/><rect x="573.6" y="110.2" width="6.5" height="1.8" class="f-ink"/><rect x="580.7" y="101.3" width="6.5" height="10.7" class="f-ink"/><rect x="594.8" y="110.2" width="6.5" height="1.8" class="f-ink"/><rect x="615.9" y="110.2" width="6.5" height="1.8" class="f-ink"/><rect x="623" y="110.2" width="6.5" height="1.8" class="f-ink"/><line x1="120.5" y1="30" x2="120.5" y2="112" class="acc" stroke-width="1.2"/><text x="124.5" y="40" class="acc" font-size="10">median 11.5 µs</text><line x1="286.7" y1="30" x2="286.7" y2="112" class="acc" stroke-width="1.2"/><text x="290.7" y="40" class="acc" font-size="10">p99 31.8 µs</text><line x1="383.1" y1="30" x2="383.1" y2="112" class="acc" stroke-width="1.2"/><text x="387.1" y="40" class="acc" font-size="10">p99.9 57.5 µs</text><line x1="98.3" y1="162" x2="98.3" y2="240" class="hair" stroke-width="0.6"/><text x="98.3" y="254" class="mut" text-anchor="middle" font-size="10">10 µs</text><line x1="211.2" y1="162" x2="211.2" y2="240" class="hair" stroke-width="0.6"/><text x="211.2" y="254" class="mut" text-anchor="middle" font-size="10">20 µs</text><line x1="360.3" y1="162" x2="360.3" y2="240" class="hair" stroke-width="0.6"/><text x="360.3" y="254" class="mut" text-anchor="middle" font-size="10">50 µs</text><line x1="473.2" y1="162" x2="473.2" y2="240" class="hair" stroke-width="0.6"/><text x="473.2" y="254" class="mut" text-anchor="middle" font-size="10">100 µs</text><line x1="586" y1="162" x2="586" y2="240" class="hair" stroke-width="0.6"/><text x="586" y="254" class="mut" text-anchor="middle" font-size="10">200 µs</text><line x1="62" y1="238.2" x2="652" y2="238.2" class="hair" stroke-width="0.6"/><text x="56" y="241.7" class="mut" text-anchor="end" font-size="10">1</text><line x1="62" y1="200.8" x2="652" y2="200.8" class="hair" stroke-width="0.6"/><text x="56" y="204.3" class="mut" text-anchor="end" font-size="10">100</text><line x1="62" y1="163.5" x2="652" y2="163.5" class="hair" stroke-width="0.6"/><text x="56" y="167" class="mut" text-anchor="end" font-size="10">10,000</text><line x1="62" y1="240" x2="652" y2="240" class="ink" stroke-width="1"/><line x1="62" y1="162" x2="62" y2="240" class="ink" stroke-width="1"/><text x="652" y="268" class="mut" text-anchor="end">time of one request</text><text x="62" y="152" class="b">lib/byhand.js allocates nothing</text><rect x="87" y="163.5" width="6.5" height="76.5" class="f-ink"/><rect x="94.1" y="163.9" width="6.5" height="76.1" class="f-ink"/><rect x="101.1" y="202.3" width="6.5" height="37.7" class="f-ink"/><rect x="108.2" y="215.7" width="6.5" height="24.3" class="f-ink"/><rect x="115.2" y="210.6" width="6.5" height="29.4" class="f-ink"/><rect x="122.3" y="217.4" width="6.5" height="22.6" class="f-ink"/><rect x="129.3" y="205.5" width="6.5" height="34.5" class="f-ink"/><rect x="136.4" y="200.8" width="6.5" height="39.2" class="f-ink"/><rect x="143.4" y="210.9" width="6.5" height="29.1" class="f-ink"/><rect x="150.5" y="212.4" width="6.5" height="27.6" class="f-ink"/><rect x="157.5" y="232.6" width="6.5" height="7.4" class="f-ink"/><rect x="164.6" y="232.6" width="6.5" height="7.4" class="f-ink"/><rect x="171.6" y="232.6" width="6.5" height="7.4" class="f-ink"/><rect x="178.7" y="238.2" width="6.5" height="1.8" class="f-ink"/><rect x="185.7" y="226.9" width="6.5" height="13.1" class="f-ink"/><rect x="192.8" y="232.6" width="6.5" height="7.4" class="f-ink"/><rect x="199.9" y="218.7" width="6.5" height="21.3" class="f-ink"/><rect x="206.9" y="201.3" width="6.5" height="38.7" class="f-ink"/><rect x="214" y="204.7" width="6.5" height="35.3" class="f-ink"/><rect x="221" y="217.4" width="6.5" height="22.6" class="f-ink"/><rect x="228.1" y="217.4" width="6.5" height="22.6" class="f-ink"/><rect x="235.1" y="223.7" width="6.5" height="16.3" class="f-ink"/><rect x="242.2" y="220.4" width="6.5" height="19.6" class="f-ink"/><rect x="249.2" y="213.9" width="6.5" height="26.1" class="f-ink"/><rect x="256.3" y="221.3" width="6.5" height="18.7" class="f-ink"/><rect x="263.3" y="225.1" width="6.5" height="14.9" class="f-ink"/><rect x="270.4" y="238.2" width="6.5" height="1.8" class="f-ink"/><rect x="284.5" y="229.3" width="6.5" height="10.7" class="f-ink"/><rect x="298.6" y="229.3" width="6.5" height="10.7" class="f-ink"/><rect x="305.6" y="238.2" width="6.5" height="1.8" class="f-ink"/><rect x="312.7" y="232.6" width="6.5" height="7.4" class="f-ink"/><rect x="326.8" y="232.6" width="6.5" height="7.4" class="f-ink"/><rect x="411.4" y="238.2" width="6.5" height="1.8" class="f-ink"/><line x1="94.1" y1="158" x2="94.1" y2="240" class="acc" stroke-width="1.2"/><text x="98.1" y="168" class="acc" font-size="10">median 9.74 µs</text><line x1="210.9" y1="158" x2="210.9" y2="240" class="acc" stroke-width="1.2"/><text x="214.9" y="168" class="acc" font-size="10">p99 20 µs</text><line x1="261.9" y1="158" x2="261.9" y2="240" class="acc" stroke-width="1.2"/><text x="265.9" y="168" class="acc" font-size="10">p99.9 27.3 µs</text><text x="652" y="18" class="mut" text-anchor="end">requests per bar</text></svg>
```

**Figure 1.3.** Times of 20,000 single requests to two versions of the network, with the number of requests per bar on a logarithmic scale. The upper version allocates its five results on every request, and the lower one allocates nothing. Their medians differ by 1.7 µs. The bars near 200 µs exist only in the upper one: they are requests during which V8 stopped the program to collect unused arrays.

The two versions in Figure 1.3 show what a median hides. Over 200,000 requests to the framework, V8 stopped the program 510 times to reclaim memory, once in about 390 requests, for about 0.19 ms each time. A request that is hit takes 17 times as long as the median. The version without allocation was never stopped.

**The machine has other work.** The book's machine is shared, and for a second at a time it runs at half speed. Measuring version A for a second and then version B for a second compares the seconds. The numbers in this book come from rounds: every version is measured briefly in turn, many times over, and each keeps the round with the lowest median, the one that was disturbed least.

A request may hold several pictures. A **batch** of B pictures is a tensor of shape [B, 64], and the same operators turn it into B rows of scores. The **throughput** is the number of pictures answered per second, B divided by the latency of the batch. Larger batches usually raise throughput, for a reason the next section measures. They also raise latency: the first picture waits for the last.

> **Try it.** Open [the latency sketch](lab:sketch?id=01-overhead/latency) to run this harness in your browser. Compare the first request with the median. Then set `engine` to `byhand.js` and look at the right end of the histogram. The line at the bottom says how many requests your browser's clock forced into one sample.

## 1.4 Overhead or arithmetic

To speed a program up you have to know what it is spending its time on. A profiler can tell you, but there is a simpler experiment that needs only a clock: change the amount of arithmetic and leave everything else alone. The batch size does exactly that. With B pictures instead of one, the five calls, their checks and their five allocations stay five, while the arithmetic grows B times. So the time should follow a straight line,

$$ t(B) = a + b\,B . $$

The constant a is the **overhead**: the time a request takes regardless of how much data is in it. The slope b is the time for one picture's arithmetic. Two or more measurements at different B are enough to find both, and `fitLine` in `lib/bench.js` finds the line that fits a set of them best.

<!-- fig:01-overhead/split -->
```svg
<svg viewBox="0 0 680 296" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<line x1="62" y1="30" x2="62" y2="260" class="hair" stroke-width="0.6"/><text x="62" y="274" class="mut" text-anchor="middle" font-size="10">1</text><line x1="112" y1="30" x2="112" y2="260" class="hair" stroke-width="0.6"/><text x="112" y="274" class="mut" text-anchor="middle" font-size="10">2</text><line x1="162" y1="30" x2="162" y2="260" class="hair" stroke-width="0.6"/><text x="162" y="274" class="mut" text-anchor="middle" font-size="10">4</text><line x1="212" y1="30" x2="212" y2="260" class="hair" stroke-width="0.6"/><text x="212" y="274" class="mut" text-anchor="middle" font-size="10">8</text><line x1="262" y1="30" x2="262" y2="260" class="hair" stroke-width="0.6"/><text x="262" y="274" class="mut" text-anchor="middle" font-size="10">16</text><line x1="312" y1="30" x2="312" y2="260" class="hair" stroke-width="0.6"/><text x="312" y="274" class="mut" text-anchor="middle" font-size="10">32</text><line x1="362" y1="30" x2="362" y2="260" class="hair" stroke-width="0.6"/><text x="362" y="274" class="mut" text-anchor="middle" font-size="10">64</text><line x1="412" y1="30" x2="412" y2="260" class="hair" stroke-width="0.6"/><text x="412" y="274" class="mut" text-anchor="middle" font-size="10">128</text><line x1="462" y1="30" x2="462" y2="260" class="hair" stroke-width="0.6"/><text x="462" y="274" class="mut" text-anchor="middle" font-size="10">256</text><line x1="62" y1="222.7" x2="462" y2="222.7" class="hair" stroke-width="0.6"/><text x="56" y="226.2" class="mut" text-anchor="end" font-size="10">10 µs</text><line x1="62" y1="151.3" x2="462" y2="151.3" class="hair" stroke-width="0.6"/><text x="56" y="154.8" class="mut" text-anchor="end" font-size="10">100 µs</text><line x1="62" y1="79.9" x2="462" y2="79.9" class="hair" stroke-width="0.6"/><text x="56" y="83.4" class="mut" text-anchor="end" font-size="10">1 ms</text><line x1="62" y1="260" x2="462" y2="260" class="ink" stroke-width="1"/><line x1="62" y1="30" x2="62" y2="260" class="ink" stroke-width="1"/><text x="462" y="288" class="mut" text-anchor="end">images in the request, B</text><text x="62" y="21" class="mut">time of the request</text><polyline points="62,217.9 74.5,213.2 87,208.4 99.5,203.5 112,198.6 124.5,193.5 137,188.5 149.5,183.4 162,178.2 174.5,173 187,167.8 199.5,162.6 212,157.3 224.5,152 237,146.8 249.5,141.4 262,136.1 274.5,130.8 287,125.5 299.5,120.1 312,114.8 324.5,109.4 337,104.1 349.5,98.7 362,93.4 374.5,88 387,82.7 399.5,77.3 412,71.9 424.5,66.6 437,61.2 449.5,55.8 462,50.5" fill="none" class="ink" stroke-width="1.4"/><circle cx="62" cy="218.2" r="3" class="f-ink"/><circle cx="112" cy="198" r="3" class="f-ink"/><circle cx="162" cy="178.1" r="3" class="f-ink"/><circle cx="212" cy="157.1" r="3" class="f-ink"/><circle cx="262" cy="136" r="3" class="f-ink"/><circle cx="312" cy="115.2" r="3" class="f-ink"/><circle cx="362" cy="93.5" r="3" class="f-ink"/><circle cx="412" cy="72" r="3" class="f-ink"/><circle cx="462" cy="50.5" r="3" class="f-ink"/><text x="480" y="60" class="b">lib/eager.js</text><text x="480" y="76">t(B) = 1.6 + 10.1 · B µs</text><text x="480" y="92" class="mut">at B = 1, 14 % is the constant part</text><polyline points="62,235.7 74.5,235.7 87,235.6 99.5,235.6 112,235.5 124.5,235.4 137,235.3 149.5,235.1 162,235 174.5,234.8 187,234.6 199.5,234.3 212,234 224.5,233.6 237,233.2 249.5,232.7 262,232.1 274.5,231.4 287,230.6 299.5,229.6 312,228.5 324.5,227.3 337,225.9 349.5,224.3 362,222.5 374.5,220.5 387,218.3 399.5,215.9 412,213.2 424.5,210.3 437,207.1 449.5,203.8 462,200.2" fill="none" class="acc" stroke-width="1.4"/><circle cx="62" cy="237.4" r="3" class="f-acc"/><circle cx="112" cy="235.7" r="3" class="f-acc"/><circle cx="162" cy="235.9" r="3" class="f-acc"/><circle cx="212" cy="234.3" r="3" class="f-acc"/><circle cx="262" cy="230.5" r="3" class="f-acc"/><circle cx="312" cy="226.5" r="3" class="f-acc"/><circle cx="362" cy="220.9" r="3" class="f-acc"/><circle cx="412" cy="213.1" r="3" class="f-acc"/><circle cx="462" cy="201.7" r="3" class="f-acc"/><text x="480" y="196" class="acc b">PyTorch</text><text x="480" y="212" class="acc">t(B) = 6.5 + 0.055 · B µs</text><text x="480" y="228" class="mut">at B = 1, 99 % is the constant part</text></svg>
```

**Figure 1.4.** Time of a request against the pictures in it, measured (dots) and fitted (lines). On logarithmic axes a constant is horizontal, and a time proportional to B rises by the same factor as B. PyTorch's line is nearly horizontal up to 32 pictures. The book's framework rises from the start.

| | overhead a | arithmetic b, per picture | overhead at B = 1 |
|---|---:|---:|---:|
| PyTorch | 6.5 µs | 0.055 µs | 99 % |
| `lib/eager.js` | 1.6 µs | 10.1 µs | 14 % |

Two programs that run the same five operators need opposite treatment. PyTorch's kernels are excellent. If they took no time at all, a single picture would still take 6.5 µs, so for this network at this batch size, better arithmetic is worth 1 %. The book's framework is the reverse: it has less overhead than PyTorch, and arithmetic that is 180 times slower, so removing its overhead completely would save 14 %.

This is the most common mistake about slow networks. The arithmetic is the part everyone can see in the equations, so it is the part that gets blamed. Whether it deserves the blame depends on the size of the tensors, and one line fit tells you.

The overhead of the book's framework can be taken apart, because its steps can be removed one at a time and the network timed again:

| version | time | removed | saved |
|---|---:|---|---:|
| `lib/eager.js` | 11.59 µs | | |
| results written into arrays made once | 10.36 µs | step 4, allocation | 1.23 µs |
| kernels called directly | 9.90 µs | steps 1 to 3, lookups and checks | 0.46 µs |
| all operators in one function, adjacent loops merged | 9.87 µs | the calls themselves | 0.03 µs |

Allocation is the largest part. Making an array of 32 numbers takes 0.28 µs, about as long as it takes the fastest version in this chapter to compute the entire network.

> **Exercise.** At which batch size does PyTorch spend half its time on arithmetic? Overhead and arithmetic are equal when a = b · B, so B = a / b. Compute it from the table, then check it with [the overhead sketch](lab:sketch?id=01-overhead/overhead&images=118).

> **Try it.** In [the overhead sketch](lab:sketch?id=01-overhead/overhead&images=1), the black points are measured in your browser as you watch, and the red ones are PyTorch's from the book's machine. Move `images in the request` from 1 to 256 and watch the two bars at the bottom. PyTorch's overhead falls from nearly everything to about a third.

## 1.5 How fast the arithmetic can go

The slope b has limits of its own, set by the processor. Two of them matter in this book.

The first is the rate at which the processor can do arithmetic at all. A modern processor has **vector instructions**, which do the same operation on several numbers at once. WebAssembly's hold four 32-bit numbers. A processor can also start new additions before earlier ones have finished, provided that none needs another's result. A program that does nothing but independent vector multiplications and additions, with no memory access at all, reaches 29.9 GFLOP/s on the book's machine. Call this limit P.

The framework's kernel does 4,810 FLOP in 10.1 µs, which is 0.48 GFLOP/s, 63 times below P. Its inner loop explains why. It handles one number at a time, and each addition needs the sum from the previous one, so it must wait for it:

<!-- code:lib/kernels.js#matmul -->
```js
function matmul(out, a, b) {
  const [M, K] = a.shape, N = b.shape[1];
  const x = a.data, w = b.data, y = out.data;
  for (let i = 0; i < M; i++)
    for (let j = 0; j < N; j++) {
      let sum = 0;
      for (let k = 0; k < K; k++)
        sum = f(sum + f(x[i * K + k] * w[k * N + j]));
      y[i * N + j] = sum;
    }
}
```

The second limit is the rate at which numbers arrive from memory, the **bandwidth**. Between the processor and its main memory sit **caches**, small and fast memories that keep copies of recently used data. Reading an array repeatedly shows them:

| size of the array | read from | bandwidth |
|---|---|---:|
| 256 KB | the core's own cache | 66 GB/s |
| 16 MB | a cache shared by many cores | 30 GB/s |
| 64 MB | the shared cache and main memory | 26 GB/s |

> **Careful.** A first version of this measurement reported 70 GB/s for 64 MB, faster than the core's own cache. The array had been allocated and never written, and the operating system backs such an array with a single page of zeros that is mapped again and again. The program was reading the same 4 KB from the cache. Write to memory before you time reading it, and distrust a result that is better than it can be.

Whether bandwidth matters depends on how much arithmetic a kernel does with each byte it reads. That ratio is its **arithmetic intensity** I, in FLOP per byte. If the kernel does I FLOP with each byte and bytes arrive at B per second, it cannot do more than I · B FLOP per second. Nor can it exceed P:

$$ \text{speed} \le \min(P,\; I \cdot B) . $$

A kernel for which P is the smaller limit is **compute-bound**, and one for which I · B is smaller is **memory-bound**. Williams, Waterman and Patterson drew this inequality as a chart and called it the roofline ([Williams et al., 2009](lab:demo?id=roofline)): the speed of a kernel is a point somewhere below the line.

The matrix product X · W shows how a program can move along that line. With one row in X, each weight is read from memory, used for one multiplication and one addition, and not needed again: 2 FLOP for 4 bytes, an intensity of 1/2. With R rows processed together, each weight is read once and used R times, so the intensity is R / 2. The weights are the same and the FLOP per row are the same. Here W is 4,096 × 4,096, 64 MB, far larger than the core's own cache:

| rows together, R | intensity | speed |
|---:|---:|---:|
| 1 | 0.5 | 4.0 GFLOP/s |
| 2 | 1 | 6.3 GFLOP/s |
| 4 | 2 | 7.6 GFLOP/s |
| 8 | 4 | 12.7 GFLOP/s |

<!-- fig:01-overhead/roofline -->
```svg
<svg viewBox="0 0 680 306" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<line x1="62" y1="30" x2="62" y2="270" class="hair" stroke-width="0.6"/><text x="62" y="284" class="mut" text-anchor="middle" font-size="10">1/8</text><line x1="123.4" y1="30" x2="123.4" y2="270" class="hair" stroke-width="0.6"/><text x="123.4" y="284" class="mut" text-anchor="middle" font-size="10">1/4</text><line x1="184.9" y1="30" x2="184.9" y2="270" class="hair" stroke-width="0.6"/><text x="184.9" y="284" class="mut" text-anchor="middle" font-size="10">1/2</text><line x1="246.3" y1="30" x2="246.3" y2="270" class="hair" stroke-width="0.6"/><text x="246.3" y="284" class="mut" text-anchor="middle" font-size="10">1</text><line x1="307.7" y1="30" x2="307.7" y2="270" class="hair" stroke-width="0.6"/><text x="307.7" y="284" class="mut" text-anchor="middle" font-size="10">2</text><line x1="369.1" y1="30" x2="369.1" y2="270" class="hair" stroke-width="0.6"/><text x="369.1" y="284" class="mut" text-anchor="middle" font-size="10">4</text><line x1="430.6" y1="30" x2="430.6" y2="270" class="hair" stroke-width="0.6"/><text x="430.6" y="284" class="mut" text-anchor="middle" font-size="10">8</text><line x1="492" y1="30" x2="492" y2="270" class="hair" stroke-width="0.6"/><text x="492" y="284" class="mut" text-anchor="middle" font-size="10">16</text><line x1="62" y1="250.3" x2="492" y2="250.3" class="hair" stroke-width="0.6"/><text x="56" y="253.8" class="mut" text-anchor="end" font-size="10">2</text><line x1="62" y1="187.6" x2="492" y2="187.6" class="hair" stroke-width="0.6"/><text x="56" y="191.1" class="mut" text-anchor="end" font-size="10">5</text><line x1="62" y1="140.2" x2="492" y2="140.2" class="hair" stroke-width="0.6"/><text x="56" y="143.7" class="mut" text-anchor="end" font-size="10">10</text><line x1="62" y1="92.7" x2="492" y2="92.7" class="hair" stroke-width="0.6"/><text x="56" y="96.2" class="mut" text-anchor="end" font-size="10">20</text><line x1="62" y1="65" x2="492" y2="65" class="hair" stroke-width="0.6"/><text x="56" y="68.5" class="mut" text-anchor="end" font-size="10">30</text><line x1="62" y1="30" x2="492" y2="30" class="hair" stroke-width="0.6"/><text x="56" y="33.5" class="mut" text-anchor="end" font-size="10">50</text><line x1="62" y1="270" x2="492" y2="270" class="ink" stroke-width="1"/><line x1="62" y1="30" x2="62" y2="270" class="ink" stroke-width="1"/><text x="492" y="298" class="mut" text-anchor="end">arithmetic intensity, FLOP per byte</text><text x="62" y="21" class="mut">speed, GFLOP/s</text><polyline points="62,153 175.7,65.2 492,65.2" fill="none" class="mut dash" stroke-width="1.8"/><polyline points="62,217.3 259,65.2 492,65.2" fill="none" class="ink" stroke-width="1.8"/><text x="500" y="69.2">arithmetic: 30 GFLOP/s</text><text x="65.5" y="77.4" class="mut">cache: 66 GB/s</text><text x="103.7" y="235">main memory: 26 GB/s</text><polyline points="184.9,108.7 246.3,98.6 307.7,88.9 369.1,88" fill="none" class="mut dot" stroke-width="1.2"/><circle cx="184.9" cy="108.7" r="3.4" class="f-paper" stroke="currentColor"/><circle cx="246.3" cy="98.6" r="3.4" class="f-paper" stroke="currentColor"/><circle cx="307.7" cy="88.9" r="3.4" class="f-paper" stroke="currentColor"/><circle cx="369.1" cy="88" r="3.4" class="f-paper" stroke="currentColor"/><text x="500" y="92" class="mut">256 KB of weights</text><line x1="375.1" y1="88" x2="496" y2="88" class="hair" stroke-width="0.8"/><polyline points="184.9,202.5 246.3,172.2 307.7,158.6 369.1,123.6" fill="none" class="acc" stroke-width="1.2"/><circle cx="184.9" cy="202.5" r="3.4" class="f-acc"/><circle cx="246.3" cy="172.2" r="3.4" class="f-acc"/><circle cx="307.7" cy="158.6" r="3.4" class="f-acc"/><circle cx="369.1" cy="123.6" r="3.4" class="f-acc"/><text x="190.9" y="216.5" class="acc" font-size="10">R = 1</text><text x="252.3" y="186.2" class="acc" font-size="10">R = 2</text><text x="313.7" y="172.6" class="acc" font-size="10">R = 4</text><text x="375.1" y="137.6" class="acc" font-size="10">R = 8</text><text x="500" y="127.6" class="acc">64 MB of weights</text><line x1="375.1" y1="123.6" x2="496" y2="123.6" class="hair" stroke-width="0.8"/></svg>
```

**Figure 1.5.** The roofline of the book's machine: speed against arithmetic intensity, both logarithmic. The sloped part is the bandwidth limit I · B, once for main memory (solid) and once for the core's cache (dashed). The flat part is the arithmetic limit P. The red points are X · W with 64 MB of weights. Going from one row to eight makes the same product 3.2 times as fast per row. The white points are the same kernel with weights that fit in the cache. Points lie below the line because the line leaves out everything else a kernel does.

This is the second reason that batches raise throughput: they spread the cost of reading the weights as well as the overhead. The digit network's weights take 9.4 KB and stay in the cache, so its arithmetic is compute-bound, and its kernels need vector instructions rather than fewer reads. The networks of Part V have hundreds of megabytes of weights, and for them the sloped line decides.

> **Try it.** In [the roofline sketch](lab:sketch?id=01-overhead/roofline&rows=1), raise `rows per pass` and watch the limit and the measured point. Find the R at which memory stops being the limit. Then set `machine` to `this one` to measure your own processor, which takes about a second.

## 1.6 What is known before the first request

The framework's steps 1 to 4 were necessary because `call` knew nothing in advance. For a trained network that is about to be put into service, almost everything is known:

| fact | known when | what it allows |
|---|---|---|
| which operators run, in which order | when training ends | no lookups by name; neighbouring operators can be merged |
| the shape of every tensor | when training ends, if the batch size is fixed | shapes checked once; the exact amount of memory reserved once |
| the element types | when training ends | the kernel chosen once |
| the values of the weights | when training ends | weights arranged in the order the kernel reads them |
| the processor | when the network is installed | kernels written for its vector instructions and its caches |
| the pictures, and when they arrive | at each request | nothing ahead of time |

Only the last row is unknown. The digit network, written by hand with everything above it built in, is one function. The constants 64, 32 and 10 appear in the code. There is one temporary array, made once.

<!-- code:lib/byhand.js#byhand -->
```js
function specialize({ W1, b1, W2, b2 }) {
  const w1 = W1.data, c1 = b1.data, w2 = W2.data, c2 = b2.data;
  const h = new Float32Array(32);   // the only temporary, made once
  // x: 64 pixels, y: room for 10 scores
  return function run(x, y) {
    for (let j = 0; j < 32; j++) {
      let sum = 0;
      for (let k = 0; k < 64; k++)
        sum = f(sum + f(x[k] * w1[k * 32 + j]));
      sum = f(sum + c1[j]);
      h[j] = sum > 0 ? sum : 0;     // matmul, add, relu in one pass
    }
    for (let j = 0; j < 10; j++) {
      let sum = 0;
      for (let k = 0; k < 32; k++)
        sum = f(sum + f(h[k] * w2[k * 10 + j]));
      y[j] = f(sum + c2[j]);
    }
  };
}
```

The first loop does the work of three operators: each sum goes through the addition of $b_1$ and through relu while it is still in one of the processor's registers, the few storage slots for the numbers it is working on, and is stored once. Merging operators so that their arithmetic happens in one pass over the data is called **fusion**. For this network it saves little, as the table in §1.4 showed. On a GPU, where starting each kernel has a cost of its own and every intermediate tensor goes through memory, it is one of the most valuable things a compiler does (Chapter 7).

Writing such a function by hand for every network and every processor is not practical. A program can do it. An **inference compiler** is a program that takes a trained network and the facts in the table and produces a specialized program for answering requests. The two halves of its work happen at different times. In the **build phase**, which runs once, it makes every decision that does not depend on the request. In the **run phase**, for each request, only the arithmetic is left. What the build phase hands to the run phase is called an **engine**: the chosen kernels, the order to run them in, and the weights. Written to disk it is an **engine file**, and the code that loads it and answers requests with it is the **runtime**.

The book's page contains one engine already. A program built on [compiler-toolkit](lab:demo?id=ctk) generated it as WebAssembly when the book was built: one function for the whole network, sixteen sums at a time kept in registers, four numbers per instruction. Your browser only loads it. All versions side by side, for one picture:

| version | time | speed |
|---|---:|---:|
| `lib/eager.js`, a framework with plain kernels | 11.6 µs | 0.4 GFLOP/s |
| `lib/byhand.js`, everything built in, plain loops | 9.9 µs | 0.5 GFLOP/s |
| PyTorch, a framework with excellent kernels | 6.2 µs | 0.8 GFLOP/s |
| ONNX Runtime | 4.9 µs | 1.0 GFLOP/s |
| the generated engine | 0.26 µs | 18.5 GFLOP/s |

The engine is 24 times as fast as PyTorch, and its arithmetic is no better: PyTorch's kernels use vectors of sixteen numbers where the engine has four, and at large batch sizes PyTorch is the faster one. For a single picture the engine wins because it does almost nothing besides arithmetic. It does no less of it, either. It does a little more, because it treats the ten scores as twelve to keep its vectors full. PyTorch and ONNX Runtime are called from Python here, as most programs call them, and Python's share is part of their overhead.

All of the book's versions give the same scores to the last bit, and they agree with PyTorch's to within 0.000006. Chapter 3 explains why the difference is not zero, and how large it may be before it means something is wrong.

The build phase has a cost too. Generating this engine takes 40 ms the first time. Each request saves 5.9 µs compared with PyTorch, so the build has paid for itself after about 6,800 requests. A network that will answer ten requests should not be compiled. One that will answer millions should.

> **Exercise.** In the sketch [Latency on your machine](lab:sketch?id=01-overhead/latency&engine=Wasm), record the median of `eager.js` and of `Wasm`. How many requests would it take on your machine to repay a build of 40 ms? Divide 40 ms by the difference, in the same unit. The answer is probably a few thousand.

## 1.7 The compiler this book builds

<!-- fig:01-overhead/pipeline -->
```svg
<svg viewBox="0 0 680 244" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="14" y="20" class="lbl mut">build phase: once, for one network and one device</text><text x="14" y="60" class="b">digits.onnx</text><line x1="84" y1="56" x2="109" y2="56" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="112" y="34" width="118" height="44" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="171" y="54" class="b" text-anchor="middle">read ONNX</text><text x="171" y="69" class="mut" text-anchor="middle" font-size="10">Chapter 2</text><rect x="254" y="34" width="118" height="44" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="313" y="54" class="b" text-anchor="middle">graph</text><text x="313" y="69" class="mut" text-anchor="middle" font-size="10">Chapter 3</text><line x1="230" y1="56" x2="251" y2="56" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="396" y="34" width="118" height="44" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="455" y="54" class="b" text-anchor="middle">rewrite</text><text x="455" y="69" class="mut" text-anchor="middle" font-size="10">Chapter 4</text><line x1="372" y1="56" x2="393" y2="56" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="538" y="34" width="118" height="44" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="597" y="54" class="b" text-anchor="middle">fuse</text><text x="597" y="69" class="mut" text-anchor="middle" font-size="10">Chapter 7</text><line x1="514" y1="56" x2="535" y2="56" class="ink" stroke-width="1" marker-end="url(#ar)"/><path d="M597,78 V94 H171 V98" class="ink" stroke-width="1" fill="none"/><line x1="171" y1="94" x2="171" y2="107" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="112" y="110" width="118" height="44" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="171" y="130" class="b" text-anchor="middle">choose kernels</text><text x="171" y="145" class="mut" text-anchor="middle" font-size="10">Chapters 10–11</text><rect x="254" y="110" width="118" height="44" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="313" y="130" class="b" text-anchor="middle">generate code</text><text x="313" y="145" class="mut" text-anchor="middle" font-size="10">Chapters 6, 8, 9</text><line x1="230" y1="132" x2="251" y2="132" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="396" y="110" width="118" height="44" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="455" y="130" class="b" text-anchor="middle">plan memory</text><text x="455" y="145" class="mut" text-anchor="middle" font-size="10">Chapter 14</text><line x1="372" y1="132" x2="393" y2="132" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="538" y="110" width="118" height="44" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="597" y="130" class="b" text-anchor="middle">write engine</text><text x="597" y="145" class="mut" text-anchor="middle" font-size="10">Chapters 2, 15</text><line x1="514" y1="132" x2="535" y2="132" class="ink" stroke-width="1" marker-end="url(#ar)"/><path d="M597,154 V170 H345 V174" class="acc" stroke-width="1.4" fill="none"/><line x1="345" y1="170" x2="345" y2="189" class="acc" stroke-width="1.4" marker-end="url(#ara)"/><text x="357" y="185" class="acc b">digits.engine</text><line x1="14" y1="176" x2="330" y2="176" class="mut dash" stroke-width="1"/><line x1="450" y1="176" x2="666" y2="176" class="mut dash" stroke-width="1"/><text x="14" y="212" class="lbl mut">run phase: for every request</text><rect x="254" y="192" width="182" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="345" y="210" class="b" text-anchor="middle">runtime</text><text x="345" y="225" class="mut" text-anchor="middle" font-size="10">Chapters 2, 15, 16</text><line x1="176" y1="224" x2="250" y2="224" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="170" y="228" text-anchor="end">x [1, 64]</text><line x1="436" y1="212" x2="506" y2="212" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="514" y="216">y [1, 10]</text></svg>
```

**Figure 1.6.** What `minirt` will do, with the chapters that build each part. Above the dashed line everything happens once. Below it is what remains for each request. The engine file is the only thing that crosses.

The three limits of this chapter return as the reasons for the parts in Figure 1.6. Overhead is removed by making decisions in the build phase and by launching fewer kernels: a graph of the whole network, rewriting, fusion and a fixed memory plan. Slow arithmetic is removed by generating code for the processor at hand and by timing several candidates. Memory traffic is reduced by fusion, which keeps intermediate results out of memory, and by kernels that use each value several times once it is loaded.

[TensorRT](lab:demo?id=trtworks), the compiler that inspired this book, has the same two phases for NVIDIA's GPUs. Its builder takes a network, tries candidate kernels on the GPU, times them, and writes a file. Its runtime loads that file and answers requests.

| in this book | in TensorRT |
|---|---|
| `minirt build` | the builder |
| engine file | engine, also called a plan file |
| candidate kernels for one operator | tactics |
| `minirt run` | the runtime and its execution contexts |

The same facts that make an engine fast make it narrow. By default a TensorRT engine works only with the GPU model, the operating system, the processor architecture and the TensorRT version it was built for. Ours has the digit network's shapes in its code and cannot take a picture of any other size. If a fact changes, the engine has to be built again. Chapter 17 loosens this for shapes that vary.

Part I builds for the processor rather than a GPU, so that everything runs in this page and nothing about the first engine is hidden by hardware. The next chapter builds the smallest engine that is complete: from a file written by PyTorch to an answer.

## 1.8 Toward a reusable API

```js
// lib/tensor.js
tensor(shape, data)       // { type: 'f32', shape, data }
size(shape)               // number of elements
// lib/kernels.js: fill out, allocate nothing
matmul(out, a, b)
add(out, a, b)            // b has one element per column of a
relu(out, a)
// lib/bench.js, times in ns
bench(request, options)   // { times, median, p99, mean, max }
percentile(sorted, p)     // nearest rank
clockStep()               // the smallest change of the clock
fitLine(points)           // { a, b } of y = a + b · x
```

Chapter 2 uses the kernels unchanged and replaces everything around them.

## Key points

- The digit network is five operators and 4,810 FLOP per picture, and every version in this chapter performs that same work.
- A framework that runs operators eagerly must look up, check, dispatch and allocate on every call, because it does not know what will be asked next.
- Measure latency after warm-up, with samples much longer than the clock's step, and report the median and a high percentile rather than one time or a mean.
- Fitting t(B) = a + b · B to a few batch sizes separates overhead from arithmetic and needs nothing but a clock.
- PyTorch spends 99 % of a single picture on overhead, and the book's own framework spends 86 % on slow arithmetic, so the two need opposite improvements.
- A kernel's speed is limited by min(P, I · B). Using each loaded weight for several rows raises the intensity I and moves a memory-bound kernel up the line.
- A compiler performs the same arithmetic as a framework. It gains by deciding ahead of time, by starting fewer kernels, by moving less data and by writing arithmetic the way the processor executes it best.
- An engine is fast because facts about one network and one processor are built into it, and it has to be rebuilt when one of those facts changes.

## Further reading

- [How TensorRT Works](lab:demo?id=trtworks) describes the build and runtime phases, what each allocates, and what an engine is tied to. Read it now for the vocabulary, and again after Chapter 10.
- [Roofline](lab:demo?id=roofline) is short and readable. Its later sections add further lines for missing vector instructions and other causes of points that lie far below the roof.
- [PyTorch: An Imperative Style, High-Performance Deep Learning Library](lab:demo?id=pytorch19) argues for eager execution and explains how its cost is kept down.
- [Let's talk about the PyTorch dispatcher](lab:demo?id=dispatcher) follows one operator call through the tables of a real framework.
- [The Tail at Scale](lab:demo?id=tailatscale) explains what rare slow requests do to a large service, and what services do about them.
