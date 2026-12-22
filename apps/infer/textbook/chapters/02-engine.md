# The smallest complete engine

Chapter 1 ran one network that was typed into the program. A compiler has to accept a network it has never seen, from a file that some other program wrote. This chapter builds the shortest path from such a file to an answer: a reader for the file PyTorch exports, a step that puts the network's operators in order, a plan that names a kernel and a piece of memory for each, an engine file, and a runtime of about twenty-five lines. Every part is crude, and every later chapter replaces one of them. Afterwards you will be able to read the bytes of a model file, explain what happens in the build phase and what is left for the run phase, and say why the two are separated by a file.

## 2.1 Two commands and a file

The whole of this chapter is this session. The three commands are real, and the sections below build what they call.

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

The input file is in **ONNX**, the Open Neural Network Exchange format: a public format for trained networks that PyTorch and most other frameworks can write. It exists so that the program that trains a network and the program that runs it need to agree only on a file. The network we read is the digit network of Chapter 1, exported by PyTorch.

The first listing shows what such a file holds. It has the network's inputs and outputs with their shapes. It has the weights. ONNX calls a stored tensor an **initializer**, because it can also serve as the initial value of an input; for our purposes initializers are the weights. And it has a list of **nodes**. A node is one use of an operator: the operator's name, the names of the tensors it reads and the names of the tensors it writes. PyTorch invented names such as `/MatMul_output_0` for the intermediate tensors that had none.

The line `operator set 18` says what the operator names mean. An **operator set** is a numbered edition of ONNX's list of operator definitions. `MatMul` is defined there as the matrix product, `Add` as elementwise addition, `Relu` as the function that replaces negative elements by zero ([ONNX operators](lab:demo?id=onnxops)). When a definition changes, the edition number goes up, and a file names the edition it was written for so that a reader applies the right one.

One thing is not in the listing, and many people expect it to be. The file does not say how to compute a matrix product, in what memory to put the result, or on which processor. An ONNX file says *what* the network computes, in terms of definitions. Everything about *how* is left to the program that reads it, and that program is what this book builds.

## 2.2 From bytes to fields

A file is a sequence of bytes. Turning a data structure into bytes, so that it can be stored or sent, is called **serialization**. ONNX uses the serialization of *protocol buffers*, a format from Google for nested records ([encoding](lab:demo?id=protobufenc)). A record is called a *message*, and it is a list of numbered *fields*. ONNX publishes a file, `onnx.proto`, that says what each number means: in the outermost message, `ModelProto`, field 1 is the format version, field 2 is the name of the program that made the file, and field 7 is the graph.

<!-- fig:02-engine/file -->
```svg
<svg viewBox="0 0 680 170" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="14" y="18" class="mut">digits.onnx, 10,039 bytes, to scale</text><rect x="14" y="28" width="652" height="34" class="f-paper" stroke="currentColor" stroke-width="0.8"/><rect x="33.6" y="28" width="532" height="34" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="566.6" y="28" width="8.3" height="34" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="575.9" y="28" width="83.1" height="34" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="659.8" y="28" width="2.6" height="34" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="299.1" y="49" class="b" text-anchor="middle">W1: 8,208 bytes</text><text x="617" y="49" class="b" text-anchor="middle">W2: 1,296</text><rect x="14" y="28" width="18.6" height="34" class="f-acc"/><path d="M14,66 V76 H32.6 V66" class="acc" stroke-width="1" fill="none"/><line x1="23.1" y1="76" x2="23.1" y2="94" class="acc" stroke-width="1"/><text x="14" y="108" class="acc">the first 286 bytes, enlarged</text><rect x="14" y="118" width="652" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="16" y="162" class="mut">versions</text><line x1="14" y1="118" x2="14" y2="148" class="hair" stroke-width="1"/><line x1="18.6" y1="118" x2="18.6" y2="148" class="hair" stroke-width="1"/><line x1="39.1" y1="118" x2="39.1" y2="148" class="hair" stroke-width="1"/><line x1="64.2" y1="118" x2="64.2" y2="148" class="hair" stroke-width="1"/><text x="118.9" y="137" class="b" text-anchor="middle">MatMul</text><text x="66.2" y="162" class="mut">five nodes: which operator, and the names of its inputs and outputs</text><line x1="173.6" y1="118" x2="173.6" y2="148" class="hair" stroke-width="1"/><text x="230.6" y="137" class="b" text-anchor="middle">Add</text><line x1="287.6" y1="118" x2="287.6" y2="148" class="hair" stroke-width="1"/><text x="340" y="137" class="b" text-anchor="middle">Relu</text><line x1="392.4" y1="118" x2="392.4" y2="148" class="hair" stroke-width="1"/><text x="462" y="137" class="b" text-anchor="middle">MatMul</text><line x1="531.5" y1="118" x2="531.5" y2="148" class="hair" stroke-width="1"/><text x="585.1" y="137" class="b" text-anchor="middle">Add</text><line x1="638.6" y1="118" x2="638.6" y2="148" class="hair" stroke-width="1"/><text x="638.6" y="162" class="mut"></text></svg>
```

**Figure 2.1.** The file to scale. The grey parts are the four weights; almost all of the file is numbers. The description of the network is the red sliver at the front, enlarged below. After the weights come a few bytes that describe the input and the output.

A field is stored as a *tag* followed by a value. The tag packs two numbers into one: the field number times 8, plus a *wire type* from 0 to 5 that says how the value is stored. Two wire types carry nearly everything in our file. Type 0 is a single whole number. Type 2 is a length followed by that many bytes, which can be a text, an array of numbers, or another message.

Tags, lengths and whole numbers are all stored as varints. A **varint** is an integer stored in as few bytes as it needs. Each byte holds seven bits of the number, lowest bits first, and its top bit says whether another byte follows. The numbers 0 to 127 take one byte. The length of our graph, 10,013, takes two: the file has `9d 4e`. The first byte, 0x9d = 157, has its top bit set, so there is more to come, and its lower seven bits are 157 − 128 = 29. The second, 0x4e = 78, has its top bit clear and is the last. The value is 29 + 78 · 128 = 10,013.

<!-- code:lib/protobuf.js#varint -->
```js
// one variable-length integer: returns [value, position after it]
function varint(bytes, at) {
  let value = 0, scale = 1;
  for (;;) {
    const b = bytes[at++];
    value += (b & 127) * scale;        // seven bits, lowest first
    if (b < 128) return [value, at];   // top bit clear: last byte
    scale *= 128;
  }
}
```

With that, one function can split any message into its fields:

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
    yield { field, wire, value, start, end: at };
  }
}
```

<!-- fig:02-engine/bytes -->
```svg
<svg viewBox="0 0 680 178" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<rect x="18" y="46" width="18.4" height="24" class="f-ink"/><text x="27.2" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace" class="f-paper">08</text><rect x="36.4" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="45.6" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">08</text><rect x="54.8" y="46" width="18.4" height="24" class="f-ink"/><text x="64" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace" class="f-paper">12</text><rect x="73.2" y="46" width="18.4" height="24" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="82.4" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">07</text><rect x="91.6" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="100.8" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">70</text><text x="100.8" y="40" class="mut" text-anchor="middle">p</text><rect x="110" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="119.2" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">79</text><text x="119.2" y="40" class="mut" text-anchor="middle">y</text><rect x="128.4" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="137.6" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">74</text><text x="137.6" y="40" class="mut" text-anchor="middle">t</text><rect x="146.8" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="156" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">6f</text><text x="156" y="40" class="mut" text-anchor="middle">o</text><rect x="165.2" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="174.4" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">72</text><text x="174.4" y="40" class="mut" text-anchor="middle">r</text><rect x="183.6" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="192.8" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">63</text><text x="192.8" y="40" class="mut" text-anchor="middle">c</text><rect x="202" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="211.2" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">68</text><text x="211.2" y="40" class="mut" text-anchor="middle">h</text><rect x="220.4" y="46" width="18.4" height="24" class="f-ink"/><text x="229.6" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace" class="f-paper">1a</text><rect x="238.8" y="46" width="18.4" height="24" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="248" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">06</text><rect x="257.2" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="266.4" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">32</text><text x="266.4" y="40" class="mut" text-anchor="middle">2</text><rect x="275.6" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="284.8" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">2e</text><text x="284.8" y="40" class="mut" text-anchor="middle">.</text><rect x="294" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="303.2" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">31</text><text x="303.2" y="40" class="mut" text-anchor="middle">1</text><rect x="312.4" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="321.6" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">36</text><text x="321.6" y="40" class="mut" text-anchor="middle">6</text><rect x="330.8" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="340" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">2e</text><text x="340" y="40" class="mut" text-anchor="middle">.</text><rect x="349.2" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="358.4" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">30</text><text x="358.4" y="40" class="mut" text-anchor="middle">0</text><rect x="367.6" y="46" width="18.4" height="24" class="f-ink"/><text x="376.8" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace" class="f-paper">3a</text><rect x="386" y="46" width="18.4" height="24" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="395.2" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">9d</text><rect x="404.4" y="46" width="18.4" height="24" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="413.6" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">4e</text><rect x="422.8" y="46" width="18.4" height="24" class="f-ink"/><text x="432" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace" class="f-paper">0a</text><rect x="441.2" y="46" width="18.4" height="24" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="450.4" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">2e</text><rect x="459.6" y="46" width="18.4" height="24" class="f-ink"/><text x="468.8" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace" class="f-paper">0a</text><rect x="478" y="46" width="18.4" height="24" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="487.2" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">05</text><rect x="496.4" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="505.6" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">69</text><text x="505.6" y="40" class="mut" text-anchor="middle">i</text><rect x="514.8" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="524" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">6d</text><text x="524" y="40" class="mut" text-anchor="middle">m</text><rect x="533.2" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="542.4" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">61</text><text x="542.4" y="40" class="mut" text-anchor="middle">a</text><rect x="551.6" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="560.8" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">67</text><text x="560.8" y="40" class="mut" text-anchor="middle">g</text><rect x="570" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="579.2" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">65</text><text x="579.2" y="40" class="mut" text-anchor="middle">e</text><rect x="588.4" y="46" width="18.4" height="24" class="f-ink"/><text x="597.6" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace" class="f-paper">0a</text><rect x="606.8" y="46" width="18.4" height="24" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="616" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">02</text><rect x="625.2" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="634.4" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">57</text><text x="634.4" y="40" class="mut" text-anchor="middle">W</text><rect x="643.6" y="46" width="18.4" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="652.8" y="62" text-anchor="middle" font-size="10.5" font-family="ui-monospace, Menlo, Consolas, monospace">31</text><text x="652.8" y="40" class="mut" text-anchor="middle">1</text><line x1="27.2" y1="70" x2="27.2" y2="99" class="acc" stroke-width="0.9"/><text x="23.2" y="108">field 1, ir_version = 8</text><line x1="64" y1="70" x2="64" y2="81" class="acc" stroke-width="0.9"/><text x="60" y="90">field 2, producer_name</text><line x1="229.6" y1="70" x2="229.6" y2="81" class="acc" stroke-width="0.9"/><text x="225.6" y="90">field 3, producer_version</text><line x1="376.8" y1="70" x2="376.8" y2="135" class="acc" stroke-width="0.9"/><text x="372.8" y="144">field 7, graph: 10,013 bytes follow</text><line x1="432" y1="70" x2="432" y2="117" class="acc" stroke-width="0.9"/><text x="428" y="126">field 1 of the graph: a node, 46 bytes</text><line x1="468.8" y1="70" x2="468.8" y2="99" class="acc" stroke-width="0.9"/><text x="464.8" y="108">field 1 of the node: input "image"</text><line x1="597.6" y1="70" x2="597.6" y2="81" class="acc" stroke-width="0.9"/><text x="605.6" y="90" text-anchor="end">field 1 again: input "W1"</text><rect x="18" y="158" width="12" height="12" class="f-ink"/><text x="36" y="168" class="mut">tag: field number × 8 + wire type</text><rect x="238" y="158" width="12" height="12" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="256" y="168" class="mut">length</text><rect x="320" y="158" width="12" height="12" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="338" y="168" class="mut">value</text></svg>
```

**Figure 2.2.** The first 35 bytes of the file, in hexadecimal, split by `fields`. The first tag, 08, is 1 × 8 + 0: field 1, stored as a varint, whose value is the next byte. The tag 12 is 18 = 2 × 8 + 2: field 2, stored with a length, 07, and seven letters follow. The tag 3a is 58 = 7 × 8 + 2, the graph. Its value is a message, so its bytes start with a tag again.

The tag has one more use. A reader that meets a field number it does not know can still find where the field ends, because the wire type says how long it is. So a file with fields added by a newer version of ONNX can be read by an older program, which skips them. `fields` returns every field, known or not, and the functions that call it ignore the numbers they do not recognize.

> **Try it.** Open [the byte sketch](lab:sketch?id=02-engine/bytes&step=3) at the field that holds the graph, and step forward through the first node. Watch the nesting line. At field 35 the first weight matrix begins, and its two `dims` fields give the shape, 64 and 32.

## 2.3 From fields to a graph

The rest of the reader is one short function per kind of message. This is the one for a node:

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

A weight is stored as its shape, a number for its element type, its name, and its elements as raw bytes, four per 32-bit number. The reader supports exactly the case our file needs and says so when it meets another:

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

Refusing is a feature. A compiler that skips something it does not understand produces an engine that gives wrong answers quietly. `readTensor` stops the build, names the tensor, and says what is supported. `readGraph` and `readModel` call these functions for the fields they find; they are in `lib/onnx.js`.

The result is a graph. Its nodes are connected through names: if one node writes a tensor and another reads a tensor of the same name, the second depends on the first.

<!-- fig:02-engine/graph -->
```svg
<svg viewBox="0 0 680 138" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="14" y="86" class="b">image</text><line x1="46" y1="82" x2="63" y2="82" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="66" y="66" width="74" height="32" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="103" y="86" class="b" text-anchor="middle">MatMul</text><rect x="76" y="14" width="54" height="24" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="103" y="30" text-anchor="middle">W1</text><line x1="103" y1="38" x2="103" y2="63" class="ink" stroke-width="1" marker-end="url(#ar)"/><line x1="140" y1="82" x2="187" y2="82" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="165" y="129" text-anchor="middle">h0</text><text x="165" y="116" class="mut" text-anchor="middle" font-size="9.5">/MatMul_output_0</text><rect x="190" y="66" width="74" height="32" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="227" y="86" class="b" text-anchor="middle">Add</text><rect x="200" y="14" width="54" height="24" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="227" y="30" text-anchor="middle">b1</text><line x1="227" y1="38" x2="227" y2="63" class="ink" stroke-width="1" marker-end="url(#ar)"/><line x1="264" y1="82" x2="311" y2="82" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="289" y="129" text-anchor="middle">h1</text><text x="289" y="116" class="mut" text-anchor="middle" font-size="9.5">/Add_output_0</text><rect x="314" y="66" width="74" height="32" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="351" y="86" class="b" text-anchor="middle">Relu</text><line x1="388" y1="82" x2="435" y2="82" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="413" y="129" text-anchor="middle">h</text><text x="413" y="116" class="mut" text-anchor="middle" font-size="9.5">/Relu_output_0</text><rect x="438" y="66" width="74" height="32" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="475" y="86" class="b" text-anchor="middle">MatMul</text><rect x="448" y="14" width="54" height="24" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="475" y="30" text-anchor="middle">W2</text><line x1="475" y1="38" x2="475" y2="63" class="ink" stroke-width="1" marker-end="url(#ar)"/><line x1="512" y1="82" x2="559" y2="82" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="537" y="129" text-anchor="middle">y0</text><text x="537" y="116" class="mut" text-anchor="middle" font-size="9.5">/MatMul_1_output_0</text><rect x="562" y="66" width="74" height="32" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="599" y="86" class="b" text-anchor="middle">Add</text><rect x="572" y="14" width="54" height="24" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="599" y="30" text-anchor="middle">b2</text><line x1="599" y1="38" x2="599" y2="63" class="ink" stroke-width="1" marker-end="url(#ar)"/><line x1="636" y1="82" x2="650" y2="82" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="599" y="116" class="b" text-anchor="middle" font-size="9.5">scores</text></svg>
```

**Figure 2.3.** The digit network as the reader returns it. White boxes are nodes, grey boxes are initializers, and each arrow is a tensor. Under the names PyTorch made up are the names that Chapter 1 used for the same tensors.

ONNX has a rule that keeps this simple: within a graph, no two nodes may write a tensor of the same name ([ONNX IR](lab:demo?id=onnxir)). A name therefore always means one value, and where it came from can be looked up. Chapter 3 builds on this rule.

## 2.4 An order to run the nodes in

A processor runs one kernel after another, so the graph has to become a list. The only requirement is that every tensor exists before it is read. An order of the nodes in which each node comes after all the nodes whose results it uses is called a **topological order**.

ONNX requires that files store their nodes in such an order already. We compute it anyway, for two reasons. The rule is one that a faulty exporter can break, and the failure would be a kernel that reads memory nobody has written, which produces numbers rather than an error. And from Chapter 4 on, `minirt` changes the graph itself, adding and removing nodes, and then nobody has sorted the result.

The method is to keep a set of the tensors that exist, starting with the input and the weights. Look through the nodes for one whose inputs are all in the set. Put it next in the order, and add its outputs to the set. Repeat until no node is left:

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

<!-- walk:02-engine/order -->

**Walkthrough 2.1.** `topological` on the five nodes of the digit network, given to it backwards. At each step exactly one node can run, because the network is a chain, so the original order comes back.

The idea is Kahn's ([1962](lab:demo?id=kahn62)), who needed it for planning large projects. This version searches the waiting list from the start each time, which takes time proportional to the square of the number of nodes. For a graph of a few hundred nodes that is still far less than a millisecond. The usual form of the algorithm counts, for each node, how many of its inputs are missing, and takes time proportional to the number of nodes and connections.

If nodes are left over and none of them can run, they are waiting for each other in a circle, or for a tensor that nothing produces. Either way the graph has no order, and the function reports a node and what it is missing.

> **Careful.** A graph usually has more than one topological order. If a network splits into two branches that meet again later, either branch can go first. All orders give the same answers. They do not all need the same amount of memory, and Chapter 14 uses that freedom. Until then, any order will do.

> **Try it.** In [the order sketch](lab:sketch?id=02-engine/order&graph=two%20branches&step=1), change `shuffle` and step to the end. The order found depends on how the file stores the nodes. Then set `graph` to `a cycle`, step to the end, and read the error.

## 2.5 The execution plan

The build phase can now make the decisions that `call` made on every request in §1.2. For each node it chooses a kernel, once. For each tensor it computes the shape, once, and assigns a **buffer**: a piece of memory of the right size that holds this tensor on every request. The result is an **execution plan**: a list of buffers, and a list of steps, each naming a kernel, the buffers it reads and the buffer it writes.

<!-- code:lib/engine2.js#makePlan -->
```js
const KERNEL_OF = { MatMul: 'matmul', Add: 'add', Relu: 'relu' };

function makePlan({ nodes, weights, inputs, outputs }) {
  const buffers = [], number = {};
  const add = (name, shape, data) => {
    number[name] = buffers.length;
    buffers.push({ name, shape, data });
  };
  for (const v of inputs) add(v.name, v.shape);
  for (const [name, t] of Object.entries(weights))
    add(name, t.shape, t.data);

  const steps = [];
  for (const node of topological(nodes, Object.keys(number))) {
    const kernel = KERNEL_OF[node.op];
    if (!kernel) throw new Error(`no kernel for operator ${node.op}`);
    const args = node.inputs.map((t) => number[t]);
    const shapes = args.map((b) => buffers[b].shape);
    add(node.outputs[0], OPS[kernel].shape(...shapes));
    steps.push({ kernel, args, out: number[node.outputs[0]] });
  }
  return { input: number[inputs[0].name],
    output: number[outputs[0].name], buffers, steps };
}
```

Read it from the bottom of the loop upwards. A step needs the numbers of its buffers. The number of its output buffer exists because `add` has just created it. Creating it required a shape, and the shape came from the same rules that the framework in Chapter 1 used. They could be applied because the shapes of the inputs were known already, and those were known because the nodes are in topological order. A chain of small facts, each depending on the one before, runs through the whole network from the shape of the input. Chapter 3 gives this process a name and a section of its own.

There is one kernel per operator, so the choice of kernel is a lookup in a table of three entries. A network with any other operator is refused with a message. In Chapter 10 that lookup becomes a competition between several kernels.

<!-- fig:02-engine/plan -->
```svg
<svg viewBox="0 0 680 260" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="14" y="34" class="lbl mut">buffer</text><text x="150" y="34" class="lbl mut">shape</text><text x="246" y="34" class="lbl mut" text-anchor="end">bytes</text><text x="302" y="20" class="mut" text-anchor="middle">step 1</text><text x="302" y="34" class="b" text-anchor="middle">matmul</text><text x="382" y="20" class="mut" text-anchor="middle">step 2</text><text x="382" y="34" class="b" text-anchor="middle">add</text><text x="462" y="20" class="mut" text-anchor="middle">step 3</text><text x="462" y="34" class="b" text-anchor="middle">relu</text><text x="542" y="20" class="mut" text-anchor="middle">step 4</text><text x="542" y="34" class="b" text-anchor="middle">matmul</text><text x="622" y="20" class="mut" text-anchor="middle">step 5</text><text x="622" y="34" class="b" text-anchor="middle">add</text><line x1="14" y1="44" x2="666" y2="44" class="hair" stroke-width="0.6"/><text x="14" y="57" class="b">0  image</text><text x="150" y="57" class="mut">[1, 64]</text><text x="246" y="57" class="mut" text-anchor="end">256</text><rect x="274" y="47" width="56" height="13" class="f-ink"/><line x1="14" y1="63" x2="666" y2="63" class="hair" stroke-width="0.6"/><text x="14" y="76">1  W1</text><text x="150" y="76" class="mut">[64, 32]</text><text x="246" y="76" class="mut" text-anchor="end">8,192</text><rect x="274" y="66" width="56" height="13" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><line x1="14" y1="82" x2="666" y2="82" class="hair" stroke-width="0.6"/><text x="14" y="95">2  b1</text><text x="150" y="95" class="mut">[32]</text><text x="246" y="95" class="mut" text-anchor="end">128</text><rect x="354" y="85" width="56" height="13" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><line x1="14" y1="101" x2="666" y2="101" class="hair" stroke-width="0.6"/><text x="14" y="114">3  W2</text><text x="150" y="114" class="mut">[32, 10]</text><text x="246" y="114" class="mut" text-anchor="end">1,280</text><rect x="514" y="104" width="56" height="13" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><line x1="14" y1="120" x2="666" y2="120" class="hair" stroke-width="0.6"/><text x="14" y="133">4  b2</text><text x="150" y="133" class="mut">[10]</text><text x="246" y="133" class="mut" text-anchor="end">40</text><rect x="594" y="123" width="56" height="13" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><line x1="14" y1="139" x2="666" y2="139" class="hair" stroke-width="0.6"/><text x="14" y="152" class="b">5  /MatMul_output_0</text><text x="150" y="152" class="mut">[1, 32]</text><text x="246" y="152" class="mut" text-anchor="end">128</text><rect x="274" y="142" width="56" height="13" class="f-acc"/><rect x="354" y="142" width="56" height="13" class="f-ink"/><line x1="14" y1="158" x2="666" y2="158" class="hair" stroke-width="0.6"/><text x="14" y="171" class="b">6  /Add_output_0</text><text x="150" y="171" class="mut">[1, 32]</text><text x="246" y="171" class="mut" text-anchor="end">128</text><rect x="354" y="161" width="56" height="13" class="f-acc"/><rect x="434" y="161" width="56" height="13" class="f-ink"/><line x1="14" y1="177" x2="666" y2="177" class="hair" stroke-width="0.6"/><text x="14" y="190" class="b">7  /Relu_output_0</text><text x="150" y="190" class="mut">[1, 32]</text><text x="246" y="190" class="mut" text-anchor="end">128</text><rect x="434" y="180" width="56" height="13" class="f-acc"/><rect x="514" y="180" width="56" height="13" class="f-ink"/><line x1="14" y1="196" x2="666" y2="196" class="hair" stroke-width="0.6"/><text x="14" y="209" class="b">8  /MatMul_1_output_0</text><text x="150" y="209" class="mut">[1, 10]</text><text x="246" y="209" class="mut" text-anchor="end">40</text><rect x="514" y="199" width="56" height="13" class="f-acc"/><rect x="594" y="199" width="56" height="13" class="f-ink"/><line x1="14" y1="215" x2="666" y2="215" class="hair" stroke-width="0.6"/><text x="14" y="228" class="b">9  scores</text><text x="150" y="228" class="mut">[1, 10]</text><text x="246" y="228" class="mut" text-anchor="end">40</text><rect x="594" y="218" width="56" height="13" class="f-acc"/><line x1="14" y1="234" x2="666" y2="234" class="hair" stroke-width="0.6"/><rect x="262" y="242" width="12" height="11" class="f-acc"/><text x="280" y="251" class="mut">written</text><rect x="342" y="242" width="12" height="11" class="f-ink"/><text x="360" y="251" class="mut">read</text><rect x="412" y="242" width="12" height="11" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="430" y="251" class="mut">read, a weight</text></svg>
```

**Figure 2.4.** The execution plan of the digit network: ten buffers and five steps. Each step writes one buffer and reads one or two. The buffers 5 to 8 are each written once and read once, in the next step, and are useless afterwards. Giving every tensor a buffer of its own is simple and wastes that memory; Chapter 14 lets tensors share.

Compare the plan with the table of facts in §1.6. The order, the shapes, the element types and the choice of kernels are all in it. What is missing is anything about the processor. The kernels are still the plain loops of Chapter 1, and a plan that names them is as slow as they are.

## 2.6 The engine file

The plan could be run immediately, in the program that made it. Writing it to a file first is what makes the two phases separate. The build may take minutes, and may need the training framework's file, a large machine, and in later chapters a compiler for the target processor. The machine that answers requests needs none of that. It needs the file and the runtime.

The format is as plain as possible:

<!-- fig:02-engine/enginefile -->
```svg
<svg viewBox="0 0 680 110" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<rect x="14" y="40" width="74" height="40" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="51" y="57" class="b" text-anchor="middle">magic</text><text x="51" y="72" class="mut" text-anchor="middle" font-size="10">minirt02</text><text x="14" y="34" class="mut" font-size="10">0</text><rect x="88" y="40" width="56" height="40" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="116" y="57" class="b" text-anchor="middle">length</text><text x="116" y="72" class="mut" text-anchor="middle" font-size="10">444</text><text x="88" y="34" class="mut" font-size="10">8</text><rect x="144" y="40" width="160" height="40" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="224" y="57" class="b" text-anchor="middle">header</text><text x="224" y="72" class="mut" text-anchor="middle" font-size="10">the plan, as JSON</text><text x="144" y="34" class="mut" font-size="10">12</text><rect x="304" y="40" width="56" height="40" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="332" y="57" class="b" text-anchor="middle">padding</text><text x="332" y="72" class="mut" text-anchor="middle" font-size="10">56 zeros</text><text x="304" y="34" class="mut" font-size="10">456</text><rect x="360" y="40" width="150" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="435" y="57" class="b" text-anchor="middle">W1</text><text x="435" y="72" class="mut" text-anchor="middle" font-size="10">8,192</text><text x="360" y="34" class="acc" font-size="10">512</text><rect x="510" y="40" width="44" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="532" y="57" class="b" text-anchor="middle">b1</text><text x="532" y="72" class="mut" text-anchor="middle" font-size="10">128</text><text x="510" y="34" class="acc" font-size="10">8,704</text><rect x="554" y="40" width="70" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="589" y="57" class="b" text-anchor="middle">W2</text><text x="589" y="72" class="mut" text-anchor="middle" font-size="10">1,280</text><text x="554" y="34" class="acc" font-size="10">8,832</text><rect x="624" y="40" width="42" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="645" y="57" class="b" text-anchor="middle">b2</text><text x="645" y="72" class="mut" text-anchor="middle" font-size="10">40</text><text x="624" y="34" class="acc" font-size="10">10,112</text><text x="14" y="100" class="mut">Numbers above the boxes are positions in the file. Every red one is a multiple of 64. Widths are not to scale.</text></svg>
```

**Figure 2.5.** The engine file for the digit network. Eight letters identify the format and its version. Four bytes give the length of the header, which is the plan written as JSON, without the names of the tensors: a step refers to its buffers by number. The weights follow as raw numbers.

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

The header is readable text because it is small and because you will want to look at it. The weights are raw bytes because they are nearly all of the file: written as decimal text they would take several times the space, and reading them back would mean parsing every number. The format named safetensors, which is widely used for storing weights, has the same three parts for the same reasons ([safetensors](lab:demo?id=safetensors)).

The function `up` and its padding deserve an explanation. A position in memory is **aligned** to n bytes if it is a multiple of n. Processors read a 32-bit number most simply from a position aligned to 4, and JavaScript insists on it: an array of 32-bit numbers can be laid over existing bytes only at a multiple of 4. In `digits.onnx` the elements of W1 begin at byte 302. Try to use them where they are, and the attempt fails:

```text
> new Float32Array(file.buffer, 302, 2048)
RangeError: start offset of Float32Array should be a multiple of 4
```

This is why `readTensor` had to copy the bytes before it could use them. The engine file is ours, so the build phase can put every weight at a position that suits the kernels. The copy then disappears from the run phase: the runtime reads the file into memory once and uses the weights in place. The choice of 64 rather than 4 looks ahead. A cache moves data in blocks of 64 bytes, and the widest vector instructions read 64 bytes at once, so an **alignment** of 64 is good for every kernel in this book.

> **Exercise.** The header is 444 bytes long and starts at byte 12. Compute where it ends, the next multiple of 64, and from that the number of padding bytes. Then do the same for the gap after b1, which has 32 elements of 4 bytes. Check both against Figure 2.5.

## 2.7 The runtime

What is left to do for each request is short enough to show whole:

<!-- code:lib/engine2.js#load -->
```js
function load(file, table = kernels) {
  const text = (from, to) =>
    new TextDecoder().decode(file.subarray(from, to));
  if (text(0, 8) !== MAGIC) throw new Error('not an engine file');
  const n = new DataView(file.buffer).getUint32(8, true);
  const plan = JSON.parse(text(12, 12 + n)), start = up(12 + n);

  const buffers = plan.buffers.map(({ shape, at }) => {
    if (at === undefined) return tensor(shape);   // to be filled in
    return tensor(shape,                     // a weight, in place
      new Float32Array(file.buffer, start + at, size(shape)));
  });
  const steps = plan.steps.map(({ kernel, out, args }) => ({
    kernel: table[kernel],
    out: buffers[out],
    args: args.map((b) => buffers[b]),
  }));

  return function run(x) {
    buffers[plan.input].data.set(x);
    for (const s of steps) s.kernel(s.out, ...s.args);
    return buffers[plan.output].data;
  };
}
```

Everything above `return` happens once, when the engine is loaded. It checks the eight letters, reads the header, lays an array over each weight, makes the other buffers, and replaces each kernel's name by the kernel. The function it returns is the run phase: copy the picture into its buffer, call five kernels, return the buffer that holds the scores.

The runtime does not mention ONNX. It has no shape rules, no operator names, no order to find and no memory to allocate during a request. If the network has an operator that no kernel supports, the runtime never hears of it, because the build failed. This is the practical meaning of the line in Figure 1.6: errors that depend on the network belong to the build phase, where someone is watching.

> **Try it.** [The engine sketch](lab:sketch?id=02-engine/engine&step=0) builds the engine in your browser and runs its plan one step at a time. Step through one request and compare the bars with Figure 2.4. Then change `test image`: the weights stay, and every other buffer is overwritten.

> **Careful.** `run` returns the buffer itself rather than a copy, because copying costs time and most callers read the scores at once. The next request overwrites them. A caller that wants to keep them has to copy them. Real runtimes make the same choice and document it.

## 2.8 Is it right, and is it fast?

A new engine is correct if it gives the answers that a trusted program gives for the same file. For ONNX files the usual reference is ONNX Runtime, an engine made for that format and tested by many users. On the 360 test pictures the two choose the same digit every time. Their scores are not all identical. Of 3,600 scores, 1,105 are equal to the last bit, and the largest difference anywhere is 0.0000057.

The difference has an innocent cause. Our kernel adds the 64 products of a sum one after another, and ONNX Runtime adds them in groups. With numbers of limited precision the two orders round differently. A comparison between engines therefore needs a **tolerance**, a difference that is accepted as rounding. This chapter uses 0.00001, which is far below any difference that could change an answer here. Choosing a tolerance well is a real question, and §3.7 takes it up.

And its speed, beside the versions from Chapter 1:

| version | time |
|---|---:|
| `lib/eager.js` | 11.7 µs |
| `minirt`, first engine | 10.2 µs |
| `lib/byhand.js` | 9.8 µs |

Of the 1.9 µs that separate the framework from the hand-written version, the engine saves 1.6 µs, and it does so for any network made of these three operators. The rest is the cost of following a list of steps instead of having them written out. The arithmetic is unchanged, so the result is still about 40 times slower than the generated engine of §1.6. That was the bargain: a complete path first, then faster parts.

The phases cost, in this small case, 12 µs to read the ONNX file, 7 µs more to plan and write the engine, and 5 µs to load it.

What the engine cannot do is a list of the chapters ahead:

| limitation | what goes wrong | where it is fixed |
|---|---|---|
| nothing checks the plan | a wrong rule gives wrong answers and no message | Chapter 3 |
| the graph is run as written | work that could be done once, or not at all, is done on every request | Chapter 4 |
| one kernel per node, plain loops | arithmetic 60 times below what the processor can do | Chapters 6 to 9 |
| one kernel to choose from | no way to use what is fastest here | Chapter 10 |
| one buffer per tensor | more memory than needed | Chapter 14 |
| the header is trusted | a damaged file crashes the runtime, or worse | Chapter 15 |

The first row is the most urgent. Every other improvement changes the compiler, and each change is a chance to break it. The next chapter shows how easily that happens without anyone noticing, and builds the tools that notice.

## 2.9 Toward a reusable API

```js
// lib/protobuf.js
varint(bytes, at)          // [value, position after it]
fields(bytes)              // yields { field, wire, value, … }
// lib/onnx.js
readModel(bytes)           // { ir, producer, opset, graph }
                           // graph: { nodes, weights,
                           //          inputs, outputs }
                           // node:  { op, inputs, outputs, name }
// lib/engine2.js
topological(nodes, known)  // the nodes, reordered; throws on a cycle
makePlan(graph)            // { input, output, buffers, steps }
writeEngine(plan)          // bytes of an engine file
build(model)               // writeEngine(makePlan(model.graph))
load(file)                 // run(x) → scores
```

Chapter 3 puts a new stage between `readModel` and `makePlan`. The file formats and the runtime stay as they are.

## Key points

- An ONNX file describes what a network computes: nodes that name operators and tensors, the weights, and the operator set that defines the names. It says nothing about how to compute it.
- Protocol buffer messages are lists of tagged fields. The wire type in each tag gives the field's length, so a reader can skip what it does not know.
- A topological order puts every node after the nodes it depends on. Taking any node whose inputs exist, again and again, finds one, or finds that there is none.
- The execution plan records the decisions that a framework repeats on every call: the order, the shapes, one kernel per step and one buffer per tensor.
- The engine file separates the phases. The build needs the model file and all of the compiler, and the run needs the engine file and a runtime of about twenty-five lines.
- Aligned weights can be used where they lie in the file, so loading an engine copies none of them.
- A compiler that meets something it does not support must stop and say so, because the alternative is an engine that is quietly wrong.
- Engines are compared within a tolerance, because the order of additions affects the last bits of a sum.

## Further reading

- [The ONNX IR specification](lab:demo?id=onnxir) is the authority on what a file may contain. The sections on graphs, nodes and names are the ones this chapter used.
- [ONNX operators](lab:demo?id=onnxops) defines each operator. Look up MatMul and Add, and note how much more they allow than our kernels support.
- [Protocol Buffers: Encoding](lab:demo?id=protobufenc) covers the wire types this chapter left out, including negative numbers.
- [Topological sorting of large networks](lab:demo?id=kahn62) is the original paper, written for project plans with more steps than earlier programs could handle.
- [safetensors](lab:demo?id=safetensors) explains, in its README, how each rule of a file format for weights closes off a way to go wrong.
