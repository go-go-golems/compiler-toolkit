# The smallest complete engine

The fastest program of Chapter 1 answers for one network, and that network was known to the person who wrote it. A compiler has to accept a network it has never seen, from a file that some other program made. This chapter goes the whole way once, from a file that PyTorch wrote to the answer "4", by the shortest path there is. The first half gets the answer, in memory, with a plan and a loop. The second half repairs what is wrong with that program: it trusts its input, it has to do everything again at each start, and it leaves the reading of the file unexplained. Afterwards you will be able to say what happens in the build phase and what is left for the run phase, and why there is a file between them.

## 2.1 Two commands and a file

This is what the chapter builds. The commands are real, and you can run them from the book's directory. (`node` at the start of a command is the program that runs JavaScript. The five lines that begin with `node` in the first output are something else, explained below.)

```text
$ node bin/minirt.js inspect data/digits.onnx
made by pytorch, format version 8, operator set 18
input   image    f32[1, 64]
weight  W1       f32[64, 32]
weight  b1       f32[32]
weight  W2       f32[32, 10]
weight  b2       f32[10]
node    MatMul   image, W1 -> /MatMul_output_0
node    Add      /MatMul_output_0, b1 -> /Add_output_0
node    Relu     /Add_output_0 -> /Relu_output_0
node    MatMul   /Relu_output_0, W2 -> /MatMul_1_output_0
node    Add      /MatMul_1_output_0, b2 -> scores
output  scores   f32[1, 10]

$ node bin/minirt.js build data/digits.onnx -o digits.engine
data/digits.onnx: 10039 bytes, 5 nodes
digits.engine: 10176 bytes, 5 steps, 10 buffers

$ node bin/minirt.js run digits.engine --image 7
image 7, labelled 4
scores -6.04  2.12  -16.47  -17.42  10.78  -13.95  -3.46  -3.20  -9.44  -12.64
answer 4
```

The input file is in **ONNX**, the Open Neural Network Exchange format: a public format for trained networks that PyTorch and most other frameworks can write. It exists so that the program that trains a network and the program that runs it need to agree only on a file. The network is the digit network of Chapter 1.

The first output shows what such a file holds. It has the network's input and output with their shapes. It has the weights, which ONNX calls **initializers**. And it has a list of **nodes**. A node is one use of an operator: the operator's name, the names of the tensors it reads, and the name of the tensor it writes. PyTorch made up names such as `/MatMul_output_0` for the intermediate tensors that had none.

Nodes are connected through these names. If one node writes a tensor and another reads a tensor of the same name, the second depends on the first. Nodes and connections together are the network's *graph*. ONNX has a rule that keeps it simple: no two nodes may write a tensor of the same name ([ONNX IR](lab:demo?id=onnxir)), so a name always means one value.

<!-- fig:02-engine/graph -->
```svg
<svg viewBox="0 0 680 138" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="14" y="86" class="b">image</text><line x1="46" y1="82" x2="63" y2="82" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="66" y="66" width="74" height="32" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="103" y="86" class="b" text-anchor="middle">MatMul</text><rect x="76" y="14" width="54" height="24" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="103" y="30" text-anchor="middle">W1</text><line x1="103" y1="38" x2="103" y2="63" class="ink" stroke-width="1" marker-end="url(#ar)"/><line x1="140" y1="82" x2="187" y2="82" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="165" y="129" text-anchor="middle">h0</text><text x="165" y="116" class="mut" text-anchor="middle" font-size="9.5">/MatMul_output_0</text><rect x="190" y="66" width="74" height="32" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="227" y="86" class="b" text-anchor="middle">Add</text><rect x="200" y="14" width="54" height="24" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="227" y="30" text-anchor="middle">b1</text><line x1="227" y1="38" x2="227" y2="63" class="ink" stroke-width="1" marker-end="url(#ar)"/><line x1="264" y1="82" x2="311" y2="82" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="289" y="129" text-anchor="middle">h1</text><text x="289" y="116" class="mut" text-anchor="middle" font-size="9.5">/Add_output_0</text><rect x="314" y="66" width="74" height="32" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="351" y="86" class="b" text-anchor="middle">Relu</text><line x1="388" y1="82" x2="435" y2="82" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="413" y="129" text-anchor="middle">h</text><text x="413" y="116" class="mut" text-anchor="middle" font-size="9.5">/Relu_output_0</text><rect x="438" y="66" width="74" height="32" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="475" y="86" class="b" text-anchor="middle">MatMul</text><rect x="448" y="14" width="54" height="24" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="475" y="30" text-anchor="middle">W2</text><line x1="475" y1="38" x2="475" y2="63" class="ink" stroke-width="1" marker-end="url(#ar)"/><line x1="512" y1="82" x2="559" y2="82" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="537" y="129" text-anchor="middle">y0</text><text x="537" y="116" class="mut" text-anchor="middle" font-size="9.5">/MatMul_1_output_0</text><rect x="562" y="66" width="74" height="32" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="599" y="86" class="b" text-anchor="middle">Add</text><rect x="572" y="14" width="54" height="24" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="599" y="30" text-anchor="middle">b2</text><line x1="599" y1="38" x2="599" y2="63" class="ink" stroke-width="1" marker-end="url(#ar)"/><line x1="636" y1="82" x2="650" y2="82" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="613" y="116" class="b" text-anchor="middle" font-size="9.5">scores</text></svg>
```

**Figure 2.1.** The graph of the digit network, as stored in the file. White boxes are nodes, grey boxes are weights, and each arrow is a tensor. Under the names PyTorch made up are the names that Chapter 1 used for the same tensors.

The line `operator set 18` says what the operator names mean. An **operator set** is a numbered edition of ONNX's list of definitions. `MatMul` is defined there as the matrix product, `Add` as elementwise addition, `Relu` as the function that replaces negative elements by zero ([ONNX operators](lab:demo?id=onnxops)). When a definition changes, the number goes up.

One thing is not in the file, and many people expect it to be. It does not say how to compute a matrix product, in what memory to put the result, or on which processor. An ONNX file says *what* the network computes. Everything about *how* is left to the program that reads it, and that program is what this book builds.

<!-- fig:02-engine/map -->
```svg
<svg viewBox="0 0 680 264" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="14" y="18" class="lbl mut">build phase: once, for one network and one device</text><text x="14" y="56" class="b">digits.onnx</text><line x1="84" y1="52" x2="109" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="112" y="32" width="96" height="40" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="112" y="32" width="96" height="40" fill="none" class="acc" stroke-width="2"/><text x="160" y="50" class="b acc" text-anchor="middle">read ONNX</text><text x="160" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 2</text><rect x="226" y="32" width="96" height="40" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="274" y="50" class="b" text-anchor="middle">IR</text><text x="274" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 3</text><line x1="208" y1="52" x2="223" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="340" y="32" width="96" height="40" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="388" y="50" class="b" text-anchor="middle">rewrite</text><text x="388" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 4</text><line x1="322" y1="52" x2="337" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="454" y="32" width="96" height="40" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="502" y="50" class="b" text-anchor="middle">fewer bits</text><text x="502" y="65" class="mut" text-anchor="middle" font-size="10">Chapters 12, 13</text><line x1="436" y1="52" x2="451" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="568" y="32" width="96" height="40" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="616" y="50" class="b" text-anchor="middle">fuse</text><text x="616" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 7</text><line x1="550" y1="52" x2="565" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="226" y="84" width="438" height="28" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="445" y="102" text-anchor="middle" font-size="10.5">checked after every step: verifier, interpreter, random networks (Chapter 3)</text><line x1="274" y1="72" x2="274" y2="84" class="mut dash" stroke-width="1"/><line x1="388" y1="72" x2="388" y2="84" class="mut dash" stroke-width="1"/><line x1="502" y1="72" x2="502" y2="84" class="mut dash" stroke-width="1"/><line x1="616" y1="72" x2="616" y2="84" class="mut dash" stroke-width="1"/><path d="M664,52 H672 V122 H171 V126" class="ink" stroke-width="1" fill="none"/><line x1="171" y1="122" x2="171" y2="135" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="112" y="138" width="118" height="40" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="171" y="156" class="b" text-anchor="middle">choose kernels</text><text x="171" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 10, 11</text><rect x="254" y="138" width="118" height="40" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="313" y="156" class="b" text-anchor="middle">generate code</text><text x="313" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 6, 8, 9</text><line x1="230" y1="158" x2="251" y2="158" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="396" y="138" width="118" height="40" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="396" y="138" width="118" height="40" fill="none" class="acc" stroke-width="2"/><text x="455" y="156" class="b acc" text-anchor="middle">execution plan</text><text x="455" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 2, 14</text><line x1="372" y1="158" x2="393" y2="158" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="538" y="138" width="118" height="40" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="538" y="138" width="118" height="40" fill="none" class="acc" stroke-width="2"/><text x="597" y="156" class="b acc" text-anchor="middle">write the file</text><text x="597" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 2, 15</text><line x1="514" y1="158" x2="535" y2="158" class="ink" stroke-width="1" marker-end="url(#ar)"/><path d="M597,178 V192 H345 V194" class="acc" stroke-width="1.4" fill="none"/><line x1="345" y1="192" x2="345" y2="211" class="acc" stroke-width="1.4" marker-end="url(#ara)"/><text x="357" y="207" class="acc b">digits.engine</text><line x1="14" y1="198" x2="330" y2="198" class="mut dash" stroke-width="1"/><line x1="450" y1="198" x2="666" y2="198" class="mut dash" stroke-width="1"/><text x="14" y="232" class="lbl mut">run phase: for every request</text><rect x="254" y="214" width="182" height="40" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="254" y="214" width="182" height="40" fill="none" class="acc" stroke-width="2"/><text x="345" y="232" class="b acc" text-anchor="middle">runtime</text><text x="345" y="247" class="mut" text-anchor="middle" font-size="10">Chapters 2, 15, 16</text><line x1="176" y1="246" x2="250" y2="246" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="170" y="250" text-anchor="end">x [1, 64]</text><line x1="436" y1="234" x2="506" y2="234" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="514" y="238">y [1, 10]</text></svg>
```

**Figure 2.2.** The map from §1.7, with the four boxes of this chapter in red. The boxes between them stay empty for now, so the plan is made directly from what was read.

## 2.2 A plan

A function `readModel` turns the file into plain objects with exactly the contents of the first output above. §2.7 shows how. Take it as given for now and look at what has to be produced from them. Here is the result first, for the digit network:

```text
buffers                                     steps
0  image               [1, 64]              matmul  reads 0, 1  writes 5
1  W1                  [64, 32]  2048 numbers    add     reads 5, 2  writes 6
2  b1                  [32]      32 numbers      relu    reads 6     writes 7
3  W2                  [32, 10]  320 numbers     matmul  reads 7, 3  writes 8
4  b2                  [10]      10 numbers      add     reads 8, 4  writes 9
5  /MatMul_output_0    [1, 32]
6  /Add_output_0       [1, 32]
7  /Relu_output_0      [1, 32]
8  /MatMul_1_output_0  [1, 10]
9  scores              [1, 10]
```

A **buffer** is a piece of memory that holds one tensor, the same one on every request. Weights have their numbers already; the others are filled in when the network runs. A step names a kernel, the buffers it reads and the buffer it writes. Buffers and steps together are an **execution plan**. It records the decisions that `call` made again on every request in §1.2: which kernel, what shape, which memory. As data, the first step is `{ kernel: 'matmul', args: [0, 1], out: 5 }`.

The function that makes the plan gives each tensor a buffer, first the input and the weights, then the result of each node as it comes to it:

<!-- code:lib/engine2.js#makePlan -->
```js
const KERNEL_OF = { MatMul: 'matmul', Add: 'add', Relu: 'relu' };

function makePlan({ nodes, weights, inputs, outputs }) {
  const buffers = [], number = {};             // tensor name → number
  const addBuffer = (name, shape, data) => {
    number[name] = buffers.length;
    buffers.push({ name, shape, data });
  };
  for (const v of inputs) addBuffer(v.name, v.shape);
  for (const [name, t] of Object.entries(weights))
    addBuffer(name, t.shape, t.data);

  const steps = [];
  for (const node of nodes) {
    const kernel = KERNEL_OF[node.op];
    if (!kernel) throw new Error(`no kernel for operator ${node.op}`);
    const args = node.inputs.map((t) => number[t]);
    // Chapter 1's rule: do the shapes fit, and what comes out?
    const shape = OPS[kernel].shape(...args.map((b) => buffers[b].shape));
    addBuffer(node.outputs[0], shape);
    steps.push({ kernel, args, out: number[node.outputs[0]] });
  }
  return { input: number[inputs[0].name],
    output: number[outputs[0].name], buffers, steps };
}
```

Follow it for the first node, `MatMul image, W1`. The kernel is `matmul`. The table `number` gives 0 and 1 for the two inputs. Their shapes are [1, 64] and [64, 32], so the shape rule from Chapter 1 accepts them and answers [1, 32]. A new buffer of that shape gets the next number, 5, and the step is complete. The second node then finds buffer 5 under the name `/MatMul_output_0`, with its shape.

> **Try it.** [This sketch](lab:sketch?id=02-engine/makeplan&step=6) does it for all five nodes, one decision at a time. Watch the shape of each new buffer become the input of the next rule.

A chain of small facts runs through the whole network in this way: each shape is computed from shapes that are known already, and the first one comes from the input. Chapter 3 gives this process a name.

There is one kernel per operator, so choosing one is a lookup in a table of three entries. A network with any other operator is refused with a message. Some operators in ONNX also carry *attributes*, settings such as which dimensions to exchange. Ours have none.

<!-- fig:02-engine/plan -->
```svg
<svg viewBox="0 0 680 260" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="14" y="34" class="lbl mut">buffer</text><text x="150" y="34" class="lbl mut">shape</text><text x="246" y="34" class="lbl mut" text-anchor="end">bytes</text><text x="302" y="20" class="mut" text-anchor="middle">step 1</text><text x="302" y="34" class="b" text-anchor="middle">matmul</text><text x="382" y="20" class="mut" text-anchor="middle">step 2</text><text x="382" y="34" class="b" text-anchor="middle">add</text><text x="462" y="20" class="mut" text-anchor="middle">step 3</text><text x="462" y="34" class="b" text-anchor="middle">relu</text><text x="542" y="20" class="mut" text-anchor="middle">step 4</text><text x="542" y="34" class="b" text-anchor="middle">matmul</text><text x="622" y="20" class="mut" text-anchor="middle">step 5</text><text x="622" y="34" class="b" text-anchor="middle">add</text><line x1="14" y1="44" x2="666" y2="44" class="hair" stroke-width="0.6"/><text x="14" y="57" class="b">0  image</text><text x="150" y="57" class="mut">[1, 64]</text><text x="246" y="57" class="mut" text-anchor="end">256</text><rect x="274" y="47" width="56" height="13" class="f-ink"/><line x1="14" y1="63" x2="666" y2="63" class="hair" stroke-width="0.6"/><text x="14" y="76">1  W1</text><text x="150" y="76" class="mut">[64, 32]</text><text x="246" y="76" class="mut" text-anchor="end">8,192</text><rect x="274" y="66" width="56" height="13" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><line x1="14" y1="82" x2="666" y2="82" class="hair" stroke-width="0.6"/><text x="14" y="95">2  b1</text><text x="150" y="95" class="mut">[32]</text><text x="246" y="95" class="mut" text-anchor="end">128</text><rect x="354" y="85" width="56" height="13" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><line x1="14" y1="101" x2="666" y2="101" class="hair" stroke-width="0.6"/><text x="14" y="114">3  W2</text><text x="150" y="114" class="mut">[32, 10]</text><text x="246" y="114" class="mut" text-anchor="end">1,280</text><rect x="514" y="104" width="56" height="13" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><line x1="14" y1="120" x2="666" y2="120" class="hair" stroke-width="0.6"/><text x="14" y="133">4  b2</text><text x="150" y="133" class="mut">[10]</text><text x="246" y="133" class="mut" text-anchor="end">40</text><rect x="594" y="123" width="56" height="13" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><line x1="14" y1="139" x2="666" y2="139" class="hair" stroke-width="0.6"/><text x="14" y="152" class="b">5  /MatMul_output_0</text><text x="150" y="152" class="mut">[1, 32]</text><text x="246" y="152" class="mut" text-anchor="end">128</text><rect x="274" y="142" width="56" height="13" class="f-acc"/><rect x="354" y="142" width="56" height="13" class="f-ink"/><line x1="14" y1="158" x2="666" y2="158" class="hair" stroke-width="0.6"/><text x="14" y="171" class="b">6  /Add_output_0</text><text x="150" y="171" class="mut">[1, 32]</text><text x="246" y="171" class="mut" text-anchor="end">128</text><rect x="354" y="161" width="56" height="13" class="f-acc"/><rect x="434" y="161" width="56" height="13" class="f-ink"/><line x1="14" y1="177" x2="666" y2="177" class="hair" stroke-width="0.6"/><text x="14" y="190" class="b">7  /Relu_output_0</text><text x="150" y="190" class="mut">[1, 32]</text><text x="246" y="190" class="mut" text-anchor="end">128</text><rect x="434" y="180" width="56" height="13" class="f-acc"/><rect x="514" y="180" width="56" height="13" class="f-ink"/><line x1="14" y1="196" x2="666" y2="196" class="hair" stroke-width="0.6"/><text x="14" y="209" class="b">8  /MatMul_1_output_0</text><text x="150" y="209" class="mut">[1, 10]</text><text x="246" y="209" class="mut" text-anchor="end">40</text><rect x="514" y="199" width="56" height="13" class="f-acc"/><rect x="594" y="199" width="56" height="13" class="f-ink"/><line x1="14" y1="215" x2="666" y2="215" class="hair" stroke-width="0.6"/><text x="14" y="228" class="b">9  scores</text><text x="150" y="228" class="mut">[1, 10]</text><text x="246" y="228" class="mut" text-anchor="end">40</text><rect x="594" y="218" width="56" height="13" class="f-acc"/><line x1="14" y1="234" x2="666" y2="234" class="hair" stroke-width="0.6"/><rect x="262" y="242" width="12" height="11" class="f-acc"/><text x="280" y="251" class="mut">written</text><rect x="342" y="242" width="12" height="11" class="f-ink"/><text x="360" y="251" class="mut">read</text><rect x="412" y="242" width="12" height="11" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="430" y="251" class="mut">read, a weight</text></svg>
```

**Figure 2.3.** The execution plan as a table: one row per buffer, one column per step. Buffers 5 to 8 are each written once, read once in the next step, and useless afterwards. Giving every tensor a buffer of its own is simple and wastes that memory; Chapter 14 lets tensors share.

> **Exercise.** A third layer is added to the network: after `scores`, a Relu, then a MatMul with a weight W3 of shape [10, 4]. Which buffers and steps does the plan gain? You should get one weight, two results of shapes [1, 10] and [1, 4], and two steps.

## 2.3 The first answer

Running the plan takes one pass over its lists to prepare it, and three lines per request:

<!-- code:lib/engine2.js#prepare -->
```js
function prepare(plan, table = kernels) {
  // once: make every buffer, and look up every kernel
  const buffers = plan.buffers.map((b) => tensor(b.shape, b.data));
  const steps = plan.steps.map(({ kernel, out, args }) => ({
    kernel: table[kernel],
    out: buffers[out],
    args: args.map((b) => buffers[b]),
  }));
  // for every request: fill in the picture, follow the steps
  return function run(x) {
    buffers[plan.input].data.set(x);
    for (const s of steps) s.kernel(s.out, ...s.args);
    return buffers[plan.output].data;
  };
}
```

Everything above the inner function happens once: make the buffers that have no numbers yet, and replace each kernel's name by the kernel. The inner function is the run phase. It copies the picture into its buffer, calls five kernels, and returns the buffer that holds the scores.

```js
const model = readModel(bytes);          // the ONNX file
const run = prepare(makePlan(model.graph));
run(image(7).data);
// [-6.04, 2.12, -16.47, -17.42, 10.78, -13.95, …]: a 4
```

That is a complete inference compiler, in about fifty lines. It looks up nothing, checks nothing and allocates nothing during a request, for any network made of these three operators.

> **Try it.** [The engine sketch](lab:sketch?id=02-engine/engine&step=0) makes this plan in your browser and runs it one step at a time. Step through one request and compare the bars with Figure 2.3. Then change `test image`: the weights stay, and every other buffer is overwritten.

> **Careful.** `run` returns the buffer itself rather than a copy, because copying costs time and most callers read the scores at once. The next request overwrites it. A caller that wants to keep the scores has to copy them.

Three things are wrong with this program, and the next sections repair them. It believes that the nodes come in a usable order (§2.4). It needs the ONNX file and all of the compiler every time it starts (§2.5 and §2.6). And we have not seen how the file is read (§2.7).

## 2.4 An order to run the nodes in

Give `makePlan` the same five nodes in the opposite order, and it stops at once:

```text
TypeError: Cannot read properties of undefined (reading 'shape')
```

The first node it meets is now the last addition. Its input `/MatMul_1_output_0` has no buffer yet, because the node that writes it comes later. The program needs every tensor to exist before it is read. An order of the nodes in which each comes after all the nodes whose results it uses is called a **topological order**.

ONNX requires that files store their nodes in such an order, and PyTorch's file obeys. It is worth ensuring anyway. Not every program that writes ONNX files is careful, and the message above helps nobody. More important, from Chapter 4 on `minirt` changes the graph itself, adding and removing nodes, and then nobody has sorted the result.

The method is to keep a set of the tensors that exist, starting with the input and the weights. Look through the nodes for one whose inputs are all in the set. Put it next in the order, and add its output to the set. Repeat until no node is left:

<!-- code:lib/engine2.js#topological -->
```js
// nodes in an order where every input exists before it is used
function topological(nodes, known) {
  const have = new Set(known), waiting = [...nodes], order = [];
  while (waiting.length) {
    const ready = (n) => n.inputs.every((t) => have.has(t));
    const i = waiting.findIndex(ready);
    if (i < 0) {
      const { op, inputs } = waiting[0];
      throw new Error(`no node can run; ${op} still waits for `
        + inputs.filter((t) => !have.has(t)));
    }
    const [node] = waiting.splice(i, 1);
    order.push(node);
    node.outputs.forEach((t) => have.add(t));
  }
  return order;
}
```

The walkthrough uses a graph with two branches, because in a chain like the digit network there is never a choice.

<!-- walk:02-engine/order -->

**Walkthrough 2.1.** `topological` on six nodes stored in a bad order. The first node splits the graph into two branches, and the last joins them. Twice there are two nodes that could go next. The function takes the first in the list, and the other would have been as good.

This is Kahn's method ([1962](lab:demo?id=kahn62)), who needed it for planning large projects. If nodes are left over and none of them can run, they wait for each other in a circle, or for a tensor that nothing produces. Then the graph has no order, and the function reports a node and what it is missing.

`makePlan` stays as it is. It is now given a graph whose nodes have been put in order:

<!-- code:lib/engine2.js#sorted -->
```js
function sorted(graph) {
  const known = [...graph.inputs.map((v) => v.name),
    ...Object.keys(graph.weights)];
  return { ...graph, nodes: topological(graph.nodes, known) };
}
```

> **Exercise.** How many different topological orders does the graph of the walkthrough have? The first and the last node are fixed. In between, b must come before d and c before e. List the arrangements of b, c, d and e that respect this. You should find 6.

> **Try it.** In [the order sketch](lab:sketch?id=02-engine/order&graph=two%20branches&step=1), change `shuffle` and step to the end: the order found depends on how the file stores the nodes. Then set `graph` to `a cycle`, step to the end, and read the error.

> **Try it.** In [the next sketch](lab:sketch?id=02-engine/schedule) you choose the order yourself, by clicking a node that can run. It says how many tensors had to be kept at once, and whether another order needs fewer. In [the graph playground](lab:play?id=graph) you can draw graphs of your own.

All orders give the same answers. They do not all need the same amount of memory, which Chapter 14 uses.

## 2.5 The engine file

At the moment the plan is made and used by the same program, so every start repeats the whole build. Here that takes microseconds. Later it will take seconds or minutes, and need a compiler for the target processor. The machine that answers requests should need none of that. So the build phase writes the plan to a file, and the run phase starts from the file.

<!-- fig:02-engine/enginefile -->
```svg
<svg viewBox="0 0 680 110" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<rect x="14" y="40" width="74" height="40" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="51" y="57" class="b" text-anchor="middle">magic</text><text x="51" y="72" class="mut" text-anchor="middle" font-size="10">minirt02</text><text x="14" y="34" class="mut" font-size="10">0</text><rect x="88" y="40" width="56" height="40" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="116" y="57" class="b" text-anchor="middle">length</text><text x="116" y="72" class="mut" text-anchor="middle" font-size="10">444</text><text x="88" y="34" class="mut" font-size="10">8</text><rect x="144" y="40" width="128" height="40" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="208" y="57" class="b" text-anchor="middle">header</text><text x="208" y="72" class="mut" text-anchor="middle" font-size="10">the plan, as JSON</text><text x="144" y="34" class="mut" font-size="10">12</text><rect x="272" y="40" width="56" height="40" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="300" y="57" class="b" text-anchor="middle">padding</text><text x="300" y="72" class="mut" text-anchor="middle" font-size="10">56 zeros</text><text x="272" y="34" class="mut" font-size="10">456</text><rect x="328" y="40" width="116" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="386" y="57" class="b" text-anchor="middle">W1</text><text x="386" y="72" class="mut" text-anchor="middle" font-size="10">8,192</text><text x="328" y="34" class="acc" font-size="10">512</text><rect x="444" y="40" width="44" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="466" y="57" class="b" text-anchor="middle">b1</text><text x="466" y="72" class="mut" text-anchor="middle" font-size="10">128</text><text x="444" y="34" class="acc" font-size="10">8,704</text><rect x="488" y="40" width="64" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="520" y="57" class="b" text-anchor="middle">W2</text><text x="520" y="72" class="mut" text-anchor="middle" font-size="10">1,280</text><text x="488" y="34" class="acc" font-size="10">8,832</text><rect x="552" y="40" width="42" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="573" y="57" class="b" text-anchor="middle">b2</text><text x="573" y="72" class="mut" text-anchor="middle" font-size="10">40</text><text x="552" y="34" class="acc" font-size="10">10,112</text><rect x="594" y="40" width="56" height="40" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="622" y="57" class="b" text-anchor="middle">padding</text><text x="622" y="72" class="mut" text-anchor="middle" font-size="10">24 zeros</text><text x="594" y="34" class="mut" font-size="10">10,152</text><text x="14" y="100" class="mut">Numbers above the boxes are positions in the file. Every red one is a multiple of 64. Widths are not to scale.</text></svg>
```

**Figure 2.4.** The engine file for the digit network. Eight letters identify the format and its version. Four bytes give the length of the header, which is the plan written as JSON, without the names of the tensors: steps refer to buffers by number. The weights follow as raw numbers. Numbers above the boxes are positions in the file.

<!-- code:lib/engine2.js#writeEngine -->
```js
const MAGIC = 'minirt02', ALIGN = 64;
// the next multiple of 64
const up = (n) => Math.ceil(n / ALIGN) * ALIGN;

function writeEngine(plan) {
  // weights go after the header, which holds their positions
  let at = 0;
  const buffers = plan.buffers.map(({ shape, data }) => {
    if (!data) return { shape };
    const b = { shape, at };
    at = up(at + 4 * data.length);
    return b;
  });
  const header = new TextEncoder().encode(
    JSON.stringify({ ...plan, buffers }));
  const start = up(12 + header.length);     // where weights begin
  const file = new Uint8Array(start + at);
  file.set(new TextEncoder().encode(MAGIC), 0);
  new DataView(file.buffer).setUint32(8, header.length, true);
  file.set(header, 12);
  plan.buffers.forEach(({ data }, i) => {
    if (data) new Float32Array(file.buffer).set(data,
      (start + buffers[i].at) / 4);
  });
  return file;
}
```

The header is text because it is small and because you will want to look at it. The weights are raw bytes because they are nearly all of the file: as decimal text they would take several times the space, and reading them back would mean parsing every number. The widely used format safetensors has the same three parts for the same reasons ([safetensors](lab:demo?id=safetensors)).

Why the padding? Try to use the weights where they lie in the ONNX file. The numbers of W1 begin there at byte 302:

```text
> new Float32Array(file.buffer, 302, 2048)
RangeError: start offset of Float32Array should be a multiple of 4
```

A position in memory is **aligned** to n bytes if it is a multiple of n. Processors read a four-byte number most simply from a position aligned to 4, and JavaScript insists on it. In somebody else's file the weights lie where they lie, and have to be copied out. The engine file is ours, so the build phase puts every weight at a position that suits the kernels, and the run phase uses it in place. The choice of 64 rather than 4 as the alignment looks ahead: a cache moves data in blocks of 64 bytes, and the widest vector instructions read 64 bytes at once.

> **Try it.** In [this sketch](lab:sketch?id=02-engine/align&start=46), drag the array through memory. Reads that cross the end of a line are red. With `bytes per read` at 64, there are only two cases: all of them cross, or none.

> **Exercise.** The header is 444 bytes long and starts at byte 12. Compute where it ends, the next multiple of 64, and from that the number of padding bytes. Then do the same for the end of the file, after b2, which has 10 numbers of 4 bytes. Check both against Figure 2.4.

## 2.6 The runtime

The other side reads what `writeEngine` wrote:

<!-- code:lib/engine2.js#load -->
```js
function load(file, table = kernels) {
  const text = (from, to) =>
    new TextDecoder().decode(file.subarray(from, to));
  if (text(0, 8) !== MAGIC) throw new Error('not an engine file');
  const n = new DataView(file.buffer).getUint32(8, true);
  const plan = JSON.parse(text(12, 12 + n)), start = up(12 + n);
  for (const b of plan.buffers)
    if (b.at !== undefined)        // a weight: use it where it lies
      b.data = new Float32Array(
        file.buffer, start + b.at, size(b.shape));
  return prepare(plan, table);
}
```

It checks the eight letters, reads the header, and lays an array over each weight. What it then has is the plan again, and `prepare` from §2.3 turns it into a function that answers requests.

`load` and `prepare` together are the runtime. They do not mention ONNX. They have no shape rules, no operator names and no order to find. If the network has an operator that no kernel supports, the runtime never hears of it, because the build failed. This is the practical meaning of the dashed line in the map: errors that depend on the network belong to the build phase, where someone is watching.

The build side is now three functions in a row:

<!-- code:lib/engine2.js#build -->
```js
const build = (model) => writeEngine(makePlan(sorted(model.graph)));
```

## 2.7 Reading the ONNX file

This section opens the function `readModel` that was taken as given in §2.2. Nothing after it depends on the details, so skim it if bytes do not interest you.

<!-- fig:02-engine/file -->
```svg
<svg viewBox="0 0 680 170" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="14" y="18" class="mut">digits.onnx, 10,039 bytes, to scale</text><rect x="14" y="28" width="652" height="34" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="33.6" y="28" width="532" height="34" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="566.6" y="28" width="8.3" height="34" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="575.9" y="28" width="83.1" height="34" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="659.8" y="28" width="2.6" height="34" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="299.1" y="49" class="b" text-anchor="middle">W1: 8,208 bytes</text><text x="617" y="49" class="b" text-anchor="middle">W2: 1,296</text><rect x="14" y="28" width="18.6" height="34" class="f-acc"/><path d="M14,66 V76 H32.6 V66" class="acc" stroke-width="1" fill="none"/><line x1="23.1" y1="76" x2="23.1" y2="94" class="acc" stroke-width="1"/><text x="14" y="108" class="acc">the first 286 bytes, enlarged</text><rect x="14" y="118" width="652" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="16" y="162" class="mut">versions</text><line x1="14" y1="118" x2="14" y2="148" class="hair" stroke-width="1"/><line x1="18.6" y1="118" x2="18.6" y2="148" class="hair" stroke-width="1"/><line x1="39.1" y1="118" x2="39.1" y2="148" class="hair" stroke-width="1"/><line x1="64.2" y1="118" x2="64.2" y2="148" class="hair" stroke-width="1"/><text x="118.9" y="137" class="b" text-anchor="middle">MatMul</text><text x="66.2" y="162" class="mut">five nodes: which operator, and the names of its inputs and outputs</text><line x1="173.6" y1="118" x2="173.6" y2="148" class="hair" stroke-width="1"/><text x="230.6" y="137" class="b" text-anchor="middle">Add</text><line x1="287.6" y1="118" x2="287.6" y2="148" class="hair" stroke-width="1"/><text x="340" y="137" class="b" text-anchor="middle">Relu</text><line x1="392.4" y1="118" x2="392.4" y2="148" class="hair" stroke-width="1"/><text x="462" y="137" class="b" text-anchor="middle">MatMul</text><line x1="531.5" y1="118" x2="531.5" y2="148" class="hair" stroke-width="1"/><text x="585.1" y="137" class="b" text-anchor="middle">Add</text><line x1="638.6" y1="118" x2="638.6" y2="148" class="hair" stroke-width="1"/><text x="638.6" y="162" class="mut"></text></svg>
```

**Figure 2.5.** The ONNX file to scale. The grey parts are the four weights; almost all of the file is numbers. The description of the graph is the red sliver at the front, enlarged below.

Turning a data structure into bytes, so that it can be stored or sent, is called **serialization**. ONNX uses the serialization of *protocol buffers*, a format from Google for nested records ([encoding](lab:demo?id=protobufenc)). A record, called a *message*, is a list of numbered *fields*, and ONNX publishes what each number means. In the outermost message, field 1 is the format version and field 2 is the name of the program that made the file.

The first two bytes of our file are `08 08`. The second is the value: format version 8, as `inspect` printed. The first is the *tag*. It says which field this is and how its value is stored, packed into one number: 8 = 1 × 8 + 0, field 1, stored in way 0, as a plain whole number. The next byte is `12`, which is 18 in decimal: 18 = 2 × 8 + 2, field 2, stored in way 2, as a length followed by that many bytes. The length is `07`, and the seven bytes after it spell `pytorch`. Nearly everything in the file is stored in one of these two ways, and the bytes of a field can be another message.

<!-- fig:02-engine/bytes -->
```svg
<svg viewBox="0 0 680 178" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<rect x="18" y="46" width="18.4" height="24" class="f-ink"/><text x="27.2" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace" class="f-paper">08</text><rect x="36.4" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="45.6" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">08</text><rect x="54.8" y="46" width="18.4" height="24" class="f-ink"/><text x="64" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace" class="f-paper">12</text><rect x="73.2" y="46" width="18.4" height="24" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="82.4" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">07</text><rect x="91.6" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="100.8" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">70</text><text x="100.8" y="40" class="mut" text-anchor="middle">p</text><rect x="110" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="119.2" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">79</text><text x="119.2" y="40" class="mut" text-anchor="middle">y</text><rect x="128.4" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="137.6" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">74</text><text x="137.6" y="40" class="mut" text-anchor="middle">t</text><rect x="146.8" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="156" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">6f</text><text x="156" y="40" class="mut" text-anchor="middle">o</text><rect x="165.2" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="174.4" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">72</text><text x="174.4" y="40" class="mut" text-anchor="middle">r</text><rect x="183.6" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="192.8" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">63</text><text x="192.8" y="40" class="mut" text-anchor="middle">c</text><rect x="202" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="211.2" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">68</text><text x="211.2" y="40" class="mut" text-anchor="middle">h</text><rect x="220.4" y="46" width="18.4" height="24" class="f-ink"/><text x="229.6" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace" class="f-paper">1a</text><rect x="238.8" y="46" width="18.4" height="24" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="248" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">06</text><rect x="257.2" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="266.4" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">32</text><text x="266.4" y="40" class="mut" text-anchor="middle">2</text><rect x="275.6" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="284.8" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">2e</text><text x="284.8" y="40" class="mut" text-anchor="middle">.</text><rect x="294" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="303.2" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">31</text><text x="303.2" y="40" class="mut" text-anchor="middle">1</text><rect x="312.4" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="321.6" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">36</text><text x="321.6" y="40" class="mut" text-anchor="middle">6</text><rect x="330.8" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="340" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">2e</text><text x="340" y="40" class="mut" text-anchor="middle">.</text><rect x="349.2" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="358.4" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">30</text><text x="358.4" y="40" class="mut" text-anchor="middle">0</text><rect x="367.6" y="46" width="18.4" height="24" class="f-ink"/><text x="376.8" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace" class="f-paper">3a</text><rect x="386" y="46" width="18.4" height="24" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="395.2" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">9d</text><rect x="404.4" y="46" width="18.4" height="24" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="413.6" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">4e</text><rect x="422.8" y="46" width="18.4" height="24" class="f-ink"/><text x="432" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace" class="f-paper">0a</text><rect x="441.2" y="46" width="18.4" height="24" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="450.4" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">2e</text><rect x="459.6" y="46" width="18.4" height="24" class="f-ink"/><text x="468.8" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace" class="f-paper">0a</text><rect x="478" y="46" width="18.4" height="24" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="487.2" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">05</text><rect x="496.4" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="505.6" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">69</text><text x="505.6" y="40" class="mut" text-anchor="middle">i</text><rect x="514.8" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="524" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">6d</text><text x="524" y="40" class="mut" text-anchor="middle">m</text><rect x="533.2" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="542.4" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">61</text><text x="542.4" y="40" class="mut" text-anchor="middle">a</text><rect x="551.6" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="560.8" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">67</text><text x="560.8" y="40" class="mut" text-anchor="middle">g</text><rect x="570" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="579.2" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">65</text><text x="579.2" y="40" class="mut" text-anchor="middle">e</text><rect x="588.4" y="46" width="18.4" height="24" class="f-ink"/><text x="597.6" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace" class="f-paper">0a</text><rect x="606.8" y="46" width="18.4" height="24" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="616" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">02</text><rect x="625.2" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="634.4" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">57</text><text x="634.4" y="40" class="mut" text-anchor="middle">W</text><rect x="643.6" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="652.8" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">31</text><text x="652.8" y="40" class="mut" text-anchor="middle">1</text><line x1="27.2" y1="70" x2="27.2" y2="99" class="acc" stroke-width="0.9"/><text x="23.2" y="108">field 1, ir_version = 8</text><line x1="64" y1="70" x2="64" y2="81" class="acc" stroke-width="0.9"/><text x="60" y="90">field 2, producer_name</text><line x1="229.6" y1="70" x2="229.6" y2="81" class="acc" stroke-width="0.9"/><text x="225.6" y="90">field 3, producer_version</text><line x1="376.8" y1="70" x2="376.8" y2="135" class="acc" stroke-width="0.9"/><text x="372.8" y="144">field 7, graph: 10,013 bytes follow</text><line x1="432" y1="70" x2="432" y2="117" class="acc" stroke-width="0.9"/><text x="428" y="126">field 1 of the graph: a node, 46 bytes</text><line x1="468.8" y1="70" x2="468.8" y2="99" class="acc" stroke-width="0.9"/><text x="464.8" y="108">field 1 of the node: input "image"</text><line x1="597.6" y1="70" x2="597.6" y2="81" class="acc" stroke-width="0.9"/><text x="605.6" y="90" text-anchor="end">field 1 again: input "W1"</text><rect x="18" y="158" width="12" height="12" class="f-ink"/><text x="36" y="168" class="mut">tag: field number × 8 + wire type</text><rect x="238" y="158" width="12" height="12" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="256" y="168" class="mut">length</text><rect x="320" y="158" width="12" height="12" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="338" y="168" class="mut">value</text></svg>
```

**Figure 2.6.** The first 35 bytes, in hexadecimal, split into fields. The tag 3a is 58 = 7 × 8 + 2: field 7, the graph, 10,013 bytes long. Its bytes are a message, so they start with a tag again: field 1, the first node.

Numbers above 127 do not fit the pattern of one byte. They are stored as a **varint**, an integer in as few bytes as it needs. Each byte holds seven bits of the number, lowest first, and its top bit says whether another byte follows. The length of the graph is stored as `9d 4e`. The first byte is 157. Its top bit is set, so there is more to come, and its lower seven bits are 157 − 128 = 29. The second is 78 and is the last. The value is 29 + 78 · 128 = 10,013. A number has at most 64 bits, which fit into ten bytes. The function gives up after ten, or when the file ends before a last byte arrives. Without this limit, a file that was cut off in the middle of a number would keep the loop running forever.

<!-- code:lib/protobuf.js#varint -->
```js
// one variable-length integer: returns [value, position after it]
function varint(bytes, at) {
  const start = at;
  let value = 0, scale = 1;
  while (at < bytes.length && at < start + 10) {
    const b = bytes[at++];
    value += (b & 127) * scale;        // seven bits, lowest first
    if (b < 128) return [value, at];   // top bit clear: last byte
    scale *= 128;
  }
  throw new Error(`the number at byte ${start} has no last byte`);
}
```

<!-- code:lib/protobuf.js#fields -->
```js
// the fields of one message, in the order they are stored
function* fields(bytes, at = 0, end = bytes.length) {
  while (at < end) {
    const start = at;
    let tag, value, n;
    [tag, at] = varint(bytes, at);
    const field = tag >> 3, wire = tag & 7;
    if (wire === 0) [value, at] = varint(bytes, at);
    else {
      if (wire === 2) [n, at] = varint(bytes, at);
      else if (wire === 5) n = 4;
      else if (wire === 1) n = 8;
      else throw new Error(`wire type ${wire} at byte ${start}`);
      value = bytes.subarray(at, at += n);
    }
    if (at > end) throw new Error(`the field at byte ${start} is cut off`);
    yield { field, wire, value, start, end: at };
  }
}
```

The rest of the reader is one short function per kind of message, which picks out the fields it knows. Since the tag says how long every field is, a reader can skip fields it has never heard of, and files from newer versions of ONNX can still be read. This is the function for a node:

<!-- code:lib/onnx.js#readNode -->
```js
function readNode(bytes) {                 // a NodeProto
  const n = { inputs: [], outputs: [], attributes: 0 };
  for (const { field, value } of fields(bytes)) {
    if (field === 1) n.inputs.push(text(value));
    else if (field === 2) n.outputs.push(text(value));
    else if (field === 3) n.name = text(value);
    else if (field === 4) n.op = text(value);
    else if (field === 5) n.attributes++;
  }
  return n;
}
```

And this is the one for a weight:

<!-- code:lib/onnx.js#readTensor -->
```js
function readTensor(bytes) {               // a TensorProto
  const t = { shape: [] };
  for (const { field, wire, value } of fields(bytes)) {
    if (field === 1) t.shape.push(...ints(wire, value));
    else if (field === 2) t.type = value;
    else if (field === 8) t.name = text(value);
    else if (field === 9) t.raw = value;   // the elements' bytes
  }
  if (t.type !== 1 || !t.raw)
    throw new Error(`${t.name}: only f32 in raw_data is supported`);
  const data = new Float32Array(t.raw.slice().buffer);
  return [t.name, tensor(t.shape, data)];
}
```

It supports the one case our file needs, 32-bit numbers stored as raw bytes, and stops with a message when it meets another. That matters. A compiler that skips something it does not understand produces an engine that is quietly wrong.

> **Try it.** Open [the byte sketch](lab:sketch?id=02-engine/bytes&step=3) at the field that holds the graph, and step forward through the first node. Watch the nesting line. At field 35 the first weight begins, and its two `dims` fields give the shape, 64 and 32.

> **Try it.** [The byte playground](lab:play?id=bytes) shows every byte of the ONNX file and of the engine file. Change one and it says what happens. It also opens ONNX files of your own, and says what `minirt` would need to compile them.

## 2.8 Is it right, and is it fast?

A new engine is right if it gives the answers of a trusted program for the same file. For ONNX files the usual reference is ONNX Runtime. On the 360 test pictures the two choose the same digit every time. Their scores differ by at most 0.0000057, because they add the same numbers in different orders, and rounding depends on the order. A comparison therefore needs a **tolerance**, a difference that is accepted as rounding. This chapter uses 0.00001. How to choose one well is the subject of §3.5.

Its speed, beside the programs of Chapter 1:

| program | time |
|---|---:|
| `lib/eager.js` | 11.8 µs |
| `minirt`, first engine | 10.3 µs |
| `lib/byhand.js` | 9.9 µs |

Of the 1.9 µs of overhead that the hand-written version removes, the engine removes 1.5, and it does so for any network made of these three operators. The rest is the cost of following a list of steps instead of having them written out. This is the gain §1.4 predicted for the first half of the work, and it is small because our kernels are slow. With the kernels of the generated engine in its table instead, the same runtime would be spending most of its time in arithmetic that takes a quarter of a microsecond. That is where Part II goes.

What the engine cannot do yet is a list of the chapters ahead:

| limitation | what goes wrong | where it is fixed |
|---|---|---|
| nothing checks the plan | a wrong rule gives wrong answers and no message | Chapter 3 |
| the graph is run as written | work that could be done once, or not at all, is done on every request | Chapter 4 |
| plain loops as kernels | arithmetic 60 times slower than WebAssembly could do it here | Chapters 6 to 9 |
| one kernel to choose from | no way to use what is fastest on this machine | Chapter 10 |
| one buffer per tensor | more memory than needed | Chapter 14 |
| the header is trusted | a damaged file crashes the runtime, or worse | Chapter 15 |

The first row is the most urgent. Every other improvement changes the compiler, and each change is a chance to break it. The next chapter shows how easily that happens without anyone noticing.

## 2.9 Toward a reusable API

```js
// lib/onnx.js
readModel(bytes)           // { ir, producer, opset, graph }
                           // graph: { nodes, weights,
                           //          inputs, outputs }
                           // node:  { op, inputs, outputs, name }
// lib/engine2.js, build phase
sorted(graph)              // the graph, nodes in topological order
makePlan(graph)            // { input, output, buffers, steps }
writeEngine(plan)          // the bytes of an engine file
build(model)               // all three
// lib/engine2.js, run phase
load(file)                 // run(x) → scores
prepare(plan)              // the same, from a plan in memory
```

Chapter 3 puts a new form of the network between `readModel` and the plan. The engine file and the run phase stay as they are.

## Key points

- An ONNX file describes what a network computes: nodes that name operators and tensors, the weights, and the operator set that defines the names. It says nothing about how to compute it.
- The execution plan records the decisions that a framework repeats on every call: one kernel per step, one buffer per tensor, and all shapes.
- Running a plan is a loop over its steps. Nothing is looked up, checked or allocated during a request.
- A topological order puts every node after the nodes it depends on. Taking any node whose inputs exist, again and again, finds one, or finds that there is none.
- The engine file separates the phases. The build needs the model file and all of the compiler, and the run needs the engine file and a small runtime.
- Aligned weights can be used where they lie in the file, so loading an engine copies none of them.
- A compiler that meets something it does not support must stop and say so, because the alternative is an engine that is quietly wrong.

## Further reading

- [The ONNX IR specification](lab:demo?id=onnxir) is the authority on what a file may contain. The sections on graphs, nodes and names are the ones this chapter used.
- [ONNX operators](lab:demo?id=onnxops) defines each operator. Look up MatMul and Add, and note how much more they allow than our kernels support.
- [Protocol Buffers: Encoding](lab:demo?id=protobufenc) covers what §2.7 left out, including negative numbers.
- [Topological sorting of large networks](lab:demo?id=kahn62) is the original paper, written for project plans with more steps than earlier programs could handle.
- [safetensors](lab:demo?id=safetensors) explains, in its README, how each rule of a file format for weights closes off a way to go wrong.
