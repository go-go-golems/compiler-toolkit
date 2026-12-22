# Rewriting the graph

A network arrives as somebody wrote it, and people write networks to be read and trained. Some of what they write has no effect on the answer, or has an effect that could be worked out once and for all when the engine is built. This chapter finds such work and removes it, by small rules that replace one piece of the graph by another. Each rule is a few lines. Knowing that it is right takes more care, and Chapter 3 has the tools for that. Afterwards you will be able to write a rule, test it, and say why the order in which rules are applied can matter. You will also meet the network that accompanies the rest of the book.

## 4.1 A second network

The digit network has five operators in a row and nothing to simplify. It also has a weakness as a network. Move the test pictures by one of their eight pixels and ask again:

| picture moved by | digit network, right of 360 | second network |
|---|---:|---:|
| nothing | 347 | 352 |
| one pixel down | 149 | 345 |
| one pixel up | 166 | 348 |
| one pixel right | 180 | 351 |
| one pixel left | 150 | 352 |
| one pixel right and down | 37 | 350 |

The digit network has a separate weight for each pixel. It learned where the ink usually is, and that knowledge is useless once the ink is elsewhere. The second network avoids this by an operator that uses the same few weights at every place in the picture. It sees each digit enlarged, with every pixel repeated 4 × 4 times, so its input is [1, 32, 32, 1]: one picture of 32 rows, 32 columns and one number per pixel. It has 9,187 weights, and it comes from PyTorch as the file `pictures.onnx`.

The operator is **convolution**. It lays a small grid of weights, the *filter*, over the picture, multiplies each weight by the number under it, and adds up the products. That gives one number of the result. Then the filter moves on by one position and gives the next.

<!-- fig:04-rewrite/conv -->
```svg
<svg viewBox="0 0 680 226" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<rect x="14" y="44" width="30" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="29" y="63" class="mut" text-anchor="middle">0</text><rect x="44" y="44" width="30" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="59" y="63" class="mut" text-anchor="middle">0</text><rect x="74" y="44" width="30" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="89" y="63" class="mut" text-anchor="middle">0</text><rect x="104" y="44" width="30" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="119" y="63" class="mut" text-anchor="middle">0</text><rect x="134" y="44" width="30" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="149" y="63" class="mut" text-anchor="middle">0</text><rect x="14" y="74" width="30" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="29" y="93" class="mut" text-anchor="middle">0</text><rect x="44" y="74" width="30" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="59" y="93" text-anchor="middle">1</text><rect x="74" y="74" width="30" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="89" y="93" text-anchor="middle">2</text><rect x="104" y="74" width="30" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="119" y="93" text-anchor="middle">3</text><rect x="134" y="74" width="30" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="149" y="93" class="mut" text-anchor="middle">0</text><rect x="14" y="104" width="30" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="29" y="123" class="mut" text-anchor="middle">0</text><rect x="44" y="104" width="30" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="59" y="123" text-anchor="middle">4</text><rect x="74" y="104" width="30" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="89" y="123" text-anchor="middle">5</text><rect x="104" y="104" width="30" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="119" y="123" text-anchor="middle">6</text><rect x="134" y="104" width="30" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="149" y="123" class="mut" text-anchor="middle">0</text><rect x="14" y="134" width="30" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="29" y="153" class="mut" text-anchor="middle">0</text><rect x="44" y="134" width="30" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="59" y="153" text-anchor="middle">7</text><rect x="74" y="134" width="30" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="89" y="153" text-anchor="middle">8</text><rect x="104" y="134" width="30" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="119" y="153" text-anchor="middle">9</text><rect x="134" y="134" width="30" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="149" y="153" class="mut" text-anchor="middle">0</text><rect x="14" y="164" width="30" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="29" y="183" class="mut" text-anchor="middle">0</text><rect x="44" y="164" width="30" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="59" y="183" class="mut" text-anchor="middle">0</text><rect x="74" y="164" width="30" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="89" y="183" class="mut" text-anchor="middle">0</text><rect x="104" y="164" width="30" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="119" y="183" class="mut" text-anchor="middle">0</text><rect x="134" y="164" width="30" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="149" y="183" class="mut" text-anchor="middle">0</text><rect x="74" y="74" width="60" height="60" class="f-sel" stroke="currentColor" stroke-width="0.8"/><rect x="74" y="74" width="60" height="60" fill="none" class="acc" stroke-width="2"/><text x="101" y="84" class="acc" text-anchor="end" font-size="8">×1</text><text x="131" y="84" class="acc" text-anchor="end" font-size="8">×0</text><text x="101" y="114" class="acc" text-anchor="end" font-size="8">×0</text><text x="131" y="114" class="acc" text-anchor="end" font-size="8">×-1</text><text x="14" y="32" class="lbl mut">inside: y[1, 2]</text><text x="14" y="216" class="b">2·1 + 3·0 + 5·0 + 6·(-1) = -4</text><rect x="190" y="44" width="30" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="205" y="63" class="mut" text-anchor="middle">0</text><rect x="220" y="44" width="30" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="235" y="63" class="mut" text-anchor="middle">0</text><rect x="250" y="44" width="30" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="265" y="63" class="mut" text-anchor="middle">0</text><rect x="280" y="44" width="30" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="295" y="63" class="mut" text-anchor="middle">0</text><rect x="310" y="44" width="30" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="325" y="63" class="mut" text-anchor="middle">0</text><rect x="190" y="74" width="30" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="205" y="93" class="mut" text-anchor="middle">0</text><rect x="220" y="74" width="30" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="235" y="93" text-anchor="middle">1</text><rect x="250" y="74" width="30" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="265" y="93" text-anchor="middle">2</text><rect x="280" y="74" width="30" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="295" y="93" text-anchor="middle">3</text><rect x="310" y="74" width="30" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="325" y="93" class="mut" text-anchor="middle">0</text><rect x="190" y="104" width="30" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="205" y="123" class="mut" text-anchor="middle">0</text><rect x="220" y="104" width="30" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="235" y="123" text-anchor="middle">4</text><rect x="250" y="104" width="30" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="265" y="123" text-anchor="middle">5</text><rect x="280" y="104" width="30" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="295" y="123" text-anchor="middle">6</text><rect x="310" y="104" width="30" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="325" y="123" class="mut" text-anchor="middle">0</text><rect x="190" y="134" width="30" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="205" y="153" class="mut" text-anchor="middle">0</text><rect x="220" y="134" width="30" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="235" y="153" text-anchor="middle">7</text><rect x="250" y="134" width="30" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="265" y="153" text-anchor="middle">8</text><rect x="280" y="134" width="30" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="295" y="153" text-anchor="middle">9</text><rect x="310" y="134" width="30" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="325" y="153" class="mut" text-anchor="middle">0</text><rect x="190" y="164" width="30" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="205" y="183" class="mut" text-anchor="middle">0</text><rect x="220" y="164" width="30" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="235" y="183" class="mut" text-anchor="middle">0</text><rect x="250" y="164" width="30" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="265" y="183" class="mut" text-anchor="middle">0</text><rect x="280" y="164" width="30" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="295" y="183" class="mut" text-anchor="middle">0</text><rect x="310" y="164" width="30" height="30" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="325" y="183" class="mut" text-anchor="middle">0</text><rect x="190" y="44" width="60" height="60" class="f-sel" stroke="currentColor" stroke-width="0.8"/><rect x="190" y="44" width="60" height="60" fill="none" class="acc" stroke-width="2"/><text x="217" y="54" class="acc" text-anchor="end" font-size="8">×1</text><text x="247" y="54" class="acc" text-anchor="end" font-size="8">×0</text><text x="217" y="84" class="acc" text-anchor="end" font-size="8">×0</text><text x="247" y="84" class="acc" text-anchor="end" font-size="8">×-1</text><text x="190" y="32" class="lbl mut">at the corner: y[0, 0]</text><text x="190" y="216" class="b">0·1 + 0·0 + 0·0 + 1·(-1) = -1</text><text x="372" y="32" class="lbl mut">the filter</text><rect x="372" y="44" width="30" height="30" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="387" y="63" class="b" text-anchor="middle">1</text><rect x="402" y="44" width="30" height="30" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="417" y="63" class="b" text-anchor="middle">0</text><rect x="372" y="74" width="30" height="30" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="387" y="93" class="b" text-anchor="middle">0</text><rect x="402" y="74" width="30" height="30" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="417" y="93" class="b" text-anchor="middle">-1</text><text x="466" y="32" class="lbl mut">the result, 4 × 4</text><rect x="466" y="44" width="30" height="30" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="481" y="63" class="b acc" text-anchor="middle">-1</text><rect x="496" y="44" width="30" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="511" y="63" text-anchor="middle">-2</text><rect x="526" y="44" width="30" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="541" y="63" text-anchor="middle">-3</text><rect x="556" y="44" width="30" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="571" y="63" text-anchor="middle">0</text><rect x="466" y="74" width="30" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="481" y="93" text-anchor="middle">-4</text><rect x="496" y="74" width="30" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="511" y="93" text-anchor="middle">-4</text><rect x="526" y="74" width="30" height="30" class="f-sel" stroke="currentColor" stroke-width="0.8"/><text x="541" y="93" class="b acc" text-anchor="middle">-4</text><rect x="556" y="74" width="30" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="571" y="93" text-anchor="middle">3</text><rect x="466" y="104" width="30" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="481" y="123" text-anchor="middle">-7</text><rect x="496" y="104" width="30" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="511" y="123" text-anchor="middle">-4</text><rect x="526" y="104" width="30" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="541" y="123" text-anchor="middle">-4</text><rect x="556" y="104" width="30" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="571" y="123" text-anchor="middle">6</text><rect x="466" y="134" width="30" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="481" y="153" text-anchor="middle">0</text><rect x="496" y="134" width="30" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="511" y="153" text-anchor="middle">7</text><rect x="526" y="134" width="30" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="541" y="153" text-anchor="middle">8</text><rect x="556" y="134" width="30" height="30" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="571" y="153" text-anchor="middle">9</text><text x="372" y="132" class="mut">grey: zeros that</text><text x="372" y="147" class="mut">the padding adds</text></svg>
```

**Figure 4.1.** Convolution of a 3 × 3 picture with a 2 × 2 filter. The picture is surrounded by a border of zeros, the **padding**, so that the filter can also be laid over the edge. Left, the filter inside the picture; next to it, the filter over a corner.

Real pictures have several numbers per pixel, and so do the results of earlier convolutions. Each such layer of numbers is a **channel**. A tensor of pictures has the shape [pictures, channels, rows, columns]. A filter covers all channels of its input at once, and each output channel has a filter of its own, so the weights have the shape [output channels, input channels, filter rows, filter columns]. The distance by which the filter moves is the *stride*: with stride 2 the result has half as many rows and columns. As in Chapter 3, the meaning of the operation is the formula, written out:

<!-- code:lib/ir4.js#conv -->
```js
// y[n, d, p, q]: the C × H × V numbers of W for output channel d,
// laid over x with the corner at row p·stride − pad
function conv([x, W], { stride, pad }) {
  const [D, C, H, V] = W.shape;
  return fill(TYPE.conv([x.shape, W.shape], { stride, pad }),
    ([n, d, p, q]) => {
      let sum = 0;
      for (let c = 0; c < C; c++)
        for (let i = 0; i < H; i++)
          for (let j = 0; j < V; j++)
            sum += cell(W, d, c, i, j) *
              cell(x, n, c, p * stride - pad + i, q * stride - pad + j);
      return sum;
    });
}
```

(`cell` reads one element, and gives zero outside the picture.)

> **Exercise.** A picture batch of shape [1, 8, 32, 32] is convolved with weights of shape [16, 8, 3, 3], stride 2 and padding 1. What is the shape of the result, and how many multiplications does it take? You should get [1, 16, 16, 16] and about 295,000.

The network has six convolutions. After each comes a **batch normalization**, which moves and scales every channel by numbers found during training. It helps training and is explained in §4.6. Two blocks of the network add their input to their result, so that the block only has to learn a correction. Such an addition is called a **residual connection** ([He et al., 2015](lab:demo?id=resnet)). The end of the network is two matrix products applied at each pixel, a mean over all pixels, and a last matrix product that gives ten scores.

`lib/ir4.js` extends the IR of Chapter 3 by the operations this needs, each with a type rule and a meaning, for tensors of any number of dimensions. Operations now carry *attributes*: settings that are part of the operation and known when the engine is built, such as the stride. `lib/kernels4.js` has a plain kernel for each. Nothing else in the compiler had to change. It builds an engine from `pictures.onnx` that agrees with PyTorch to 0.000015, and answers one request in 17.0 ms, about 1,600 times as long as the digit network takes. The rest of this part of the book and the next two parts are about that number.

## 4.2 Work that no request needs

Here is the end of the network as the compiler sees it. The weights are left out, and the numbers are the compiler's names:

```text
%62 = relu %61                       : f32[1, 16, 16, 16]
%63 = transpose %62 perm=[0,2,3,1]   : f32[1, 16, 16, 16]
%64 = matmul %63, weight             : f32[1, 16, 16, 32]
%65 = add %64, weight                : f32[1, 16, 16, 32]
%66 = transpose %65 perm=[0,3,1,2]   : f32[1, 32, 16, 16]
%67 = relu %66                       : f32[1, 32, 16, 16]
%68 = transpose %67 perm=[0,2,3,1]   : f32[1, 16, 16, 32]
%69 = matmul %68, weight             : f32[1, 16, 16, 32]
%70 = add %69, weight                : f32[1, 16, 16, 32]
%71 = transpose %70 perm=[0,3,1,2]   : f32[1, 32, 16, 16]
%72 = relu %71                       : f32[1, 32, 16, 16]
%73 = mean %72 axes=[2,3]            : f32[1, 32]
%74 = matmul %73, weight             : f32[1, 10]
%75 = add %74, weight                : f32[1, 10]
%76 = exp weight                     : f32[]
%77 = mul %75, %76                   : f32[1, 10]
```

The transpose is more general than the one in Chapter 3. Its attribute `perm` lists, for each dimension of the result, which dimension of the argument it was: `[0,2,3,1]` moves the channels to the end.

Go through it with a request in mind, and four things look odd.

| what stands there | why it was written | what is wrong with it |
|---|---|---|
| `%76 = exp weight` | training works better on the logarithm of a factor | it gives the same number for every request |
| `transpose`, `relu`, `transpose` | two layers were written for channels at the end, the rest for channels first | the numbers are moved and moved back |
| `transpose`, `relu`, `mean` | the same | the mean does not care about the order |
| `add`, then `mul` by one number | the model was easier to read this way | the factor could be part of the weights |

At the start of the network a constant is subtracted from the picture and the result divided by another. And each of the six normalizations multiplies and adds constants to numbers that a convolution has just made with constants of its own.

None of this is careless. It is what well-organized model code looks like after export. TensorRT and every other compiler of this kind begin by cleaning it up.

To replace something safely, the compiler has to know who else depends on it. Every operation holds references to the values it uses, and the toolkit keeps the opposite direction as well: each value knows its users. The links in both directions are called **use–def chains**.

<!-- fig:04-rewrite/uses -->
```svg
<svg viewBox="0 0 680 236" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="14" y="26" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11.5">%44 = norm %43, weights</text><text x="258" y="26" class="mut">1 use</text><text x="14" y="48" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11.5">%45 = relu %44</text><text x="258" y="48" class="acc b">2 uses</text><text x="14" y="70" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11.5">%46 = conv %45, weights</text><text x="258" y="70" class="mut">1 use</text><text x="14" y="92" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11.5">%47 = norm %46, weights</text><text x="258" y="92" class="mut">1 use</text><text x="14" y="114" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11.5">%48 = relu %47</text><text x="258" y="114" class="mut">1 use</text><text x="14" y="136" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11.5">%49 = conv %48, weights</text><text x="258" y="136" class="mut">1 use</text><text x="14" y="158" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11.5">%50 = norm %49, weights</text><text x="258" y="158" class="mut">1 use</text><text x="14" y="180" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11.5">%51 = add %45, %50</text><text x="258" y="180" class="mut">1 use</text><text x="14" y="202" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11.5">%52 = relu %51</text><text x="258" y="202" class="mut">1 use</text><text x="14" y="224" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11.5">%53 = conv %52, weights</text><text x="258" y="224" class="mut"></text><path d="M310,22 C347,22 347,44 314,44" class="mut" stroke-width="1.1" fill="none"/><line x1="318" y1="44" x2="311" y2="44" class="ink" stroke-width="0.8" marker-end="url(#ar)"/><path d="M310,44 C347,44 347,66 314,66" class="acc" stroke-width="1.6" fill="none"/><line x1="318" y1="66" x2="311" y2="66" class="acc" stroke-width="0.8" marker-end="url(#ara)"/><path d="M310,44 C432,44 432,176 314,176" class="acc" stroke-width="1.6" fill="none"/><line x1="318" y1="176" x2="311" y2="176" class="acc" stroke-width="0.8" marker-end="url(#ara)"/><path d="M310,66 C347,66 347,88 314,88" class="mut" stroke-width="1.1" fill="none"/><line x1="318" y1="88" x2="311" y2="88" class="ink" stroke-width="0.8" marker-end="url(#ar)"/><path d="M310,88 C347,88 347,110 314,110" class="mut" stroke-width="1.1" fill="none"/><line x1="318" y1="110" x2="311" y2="110" class="ink" stroke-width="0.8" marker-end="url(#ar)"/><path d="M310,110 C347,110 347,132 314,132" class="mut" stroke-width="1.1" fill="none"/><line x1="318" y1="132" x2="311" y2="132" class="ink" stroke-width="0.8" marker-end="url(#ar)"/><path d="M310,132 C347,132 347,154 314,154" class="mut" stroke-width="1.1" fill="none"/><line x1="318" y1="154" x2="311" y2="154" class="ink" stroke-width="0.8" marker-end="url(#ar)"/><path d="M310,154 C347,154 347,176 314,176" class="mut" stroke-width="1.1" fill="none"/><line x1="318" y1="176" x2="311" y2="176" class="ink" stroke-width="0.8" marker-end="url(#ar)"/><path d="M310,176 C347,176 347,198 314,198" class="mut" stroke-width="1.1" fill="none"/><line x1="318" y1="198" x2="311" y2="198" class="ink" stroke-width="0.8" marker-end="url(#ar)"/><path d="M310,198 C347,198 347,220 314,220" class="mut" stroke-width="1.1" fill="none"/><line x1="318" y1="220" x2="311" y2="220" class="ink" stroke-width="0.8" marker-end="url(#ar)"/><text x="470" y="60" class="acc">Two uses: the relu after the first</text><text x="470" y="76" class="acc">normalization is read by the next</text><text x="470" y="92" class="acc">convolution and by the addition.</text><text x="470" y="118" class="mut">Whatever replaces it has to</text><text x="470" y="134" class="mut">serve both readers.</text></svg>
```

**Figure 4.2.** Part of the first block with an arc from each definition to each of its uses. Most values have one user. The value with two is where the residual connection begins.

## 4.3 A rule

Start with the two transposes of which the second undoes the first. A **rewrite rule** has two parts. A *pattern* describes a small piece of graph, and a *replacement* says what to put in its place. With compiler-toolkit the pattern is a piece of text:

<!-- code:lib/rewrite.js#transposes -->
```js
const transposes = tk.rules('transposes', Net)
  // two reorderings in a row are one, or none
  .rule('transpose-twice').match('t@transpose(u@transpose(x))')
    .to(({ t, u, x }, b) => {
      const perm = t.perm.map((d) => u.perm[d]);
      return isSame(perm) ? x : b.transpose(x, { perm });
    })
  // relu does not care about the order: move the transpose down
  .rule('relu-first').match('relu(t@transpose(x))')
    .to(({ t, x }, b) => b.transpose(b.relu(x), { perm: t.perm }))
  // a mean over rows and columns is the same mean before them
  .rule('mean-first').match('m@mean(t@transpose(x))')
    .when(({ m, t }) => {
      const kept = t.perm.filter((_, d) => !m.axes.includes(d));
      return kept.every((d, i) => i === 0 || kept[i - 1] < d);
    })
    .to(({ m, t, x }, b) =>
      b.mean(x, { axes: m.axes.map((d) => t.perm[d]) }));
```

Read the first rule. The pattern `t@transpose(u@transpose(x))` matches a transpose whose argument is a transpose, and calls the outer one `t`, the inner one `u`, and whatever the inner one was applied to `x`. The function after `.to` receives these and a builder. It works out the reordering that the two make together. If that puts everything back in place, the replacement is `x` itself. Otherwise it is one transpose instead of two.

A rule that ran only where two transposes already touch would not fire here, because a relu stands between them. The second rule helps. A relu looks at each number alone, so it does not matter whether the numbers are reordered before or after it. The rule moves the transpose below the relu. That saves nothing by itself, but it brings the transpose next to another one.

The third rule has a condition, given by `.when`. The mean over some dimensions can be taken before a transpose if the dimensions are renamed, but the ones that are left must come out in the same order.

A collection of rules applied to a function is a **pass**. The driver visits every value, fires the first rule that matches, and starts again, until a round goes by in which no rule fires.

<!-- walk:04-rewrite/sink -->

**Walkthrough 4.1.** The end of the network while the three rules fire. Red boxes are transposes, grey ones matrix products, and the frame marks what the last firing made. Four firings leave one transpose out of four.

One transpose remains, and it is needed: the last convolution leaves channels first, and the matrix products want them last. Chapter 11 returns to it.

At the start of the network there is a fifth transpose, from [1, 32, 32, 1] to [1, 1, 32, 32]. It is of another kind. Only a dimension of length 1 changes its place, so not a single number moves. A rule turns it into a *reshape*, an operation that gives the same numbers another shape. The plan lets a reshape share the buffer of its argument, and it costs nothing.

> **Try it.** [The rule sketch](lab:sketch?id=04-rewrite/rules&step=4) applies the rules to the whole network one firing at a time. Step through all 22 and watch the number of operations. Then switch off `transposes` and see which later rules no longer get their chance.

## 4.4 When is a rule right?

A rule is right if the network means the same before and after, for every input and for every network that the pattern matches. §3.4 called this semantic equivalence. Some rules can be shown right by thinking: a relu does look at each number alone. But a rule also has a condition, attributes and shapes, and mistakes hide there. So each rule is tested as Chapter 3 tests engines, on random networks, with the interpreter on both sides:

<!-- code:lib/testing4.js#preserved -->
```js
// does fn still mean what it meant? Rounding is judged by the largest
// number on the way, for the reason given in §3.5
function preserved(fn, x, change) {
  const run = () => {
    const all = interpret(fn, [x]);
    return { y: all.get(resultOf(fn)).data, all };
  };
  const before = run();
  let top = 0;
  for (const t of before.all.values())
    for (const v of t.data) top = Math.max(top, Math.abs(v));
  change(fn);
  verify(fn);
  const after = run().y;
  return before.y.every((v, i) =>
    Math.abs(v - after[i]) <= 1e-5 * (1 + top));
}
```

The allowed difference grows with the largest number that occurs in the network. The tolerance of §3.5 was fixed for networks with numbers around 1. These networks are longer, a chain of them can produce large numbers that later cancel, and the error is set by the large ones.

Here is a rule that would be useful. The network subtracts a constant from the picture before the first convolution. A filter applied to x + c gives what it gives for x, plus c times the sum of its weights, so the addition could move behind the convolution and join the constants there:

<!-- code:lib/wrongrules.js#wrong -->
```js
'add-past-conv': one(tk.rules('wrong', Net)
  // (x + c) filtered by W is x filtered by W, plus c times the
  // sum of the filter: true, as long as …
  .rule('add-past-conv')
  .match('y@conv(a@add(x, c@weight), W@weight)')
  .when(({ c }) => size(c.value.shape) === 1)
  .to(({ y, x, c, W }, b) => b.add(
    b.conv(x, W, { stride: y.stride, pad: y.pad }),
    b.mul(b.weight({ value: sums(W.value) }), c)))),
```

The algebra is correct, and network 29 shows that the rule is not. The two results differ along the edge. There the filter reaches into the padding, which is zero before the rule and zero after it. The original added c to the picture and not to the padding, and the rule charges c for every weight of the filter, including those that lie outside. The rule holds only for convolutions without padding.

A second mistake was not planted for this chapter. The first version of a rule in §4.6 moved a factor into the weights of a matrix product, `matmul(x, W) · g` to `matmul(x, W · g)`, whenever g is a single number. Random network 189 stopped it:

```text
%13 = matmul: cannot multiply [2,5,4,3] by [1,1,3,3]
```

A single number can also be written with the shape [1, 1, 1, 1]. Multiplying the weights by it gives them two extra dimensions, and then they are no longer a matrix. The verifier noticed, which is why it runs after every change. Nobody would have thought of writing that test.

> **Try it.** [This sketch](lab:sketch?id=04-rewrite/hunt&rule=add-past-conv) hunts wrong rules. It shows the first random network on which a rule changes the result, and where. Choose each of the four in turn, and try to say what the missing condition is before you read the message.

## 4.5 Computing what is already known

If all arguments of an operation are weights, its result is the same for every request. **Constant folding** computes it during the build and puts a weight in its place. It needs no pattern, because it is true of every operation, and it needs no new code to do the computing, because every operation has a meaning that can be executed:

<!-- code:lib/rewrite.js#fold -->
```js
// an operation whose arguments are all weights has a result that is
// known now: compute it with the operation's own meaning
const fold = tk.pass('fold').each((v) => {
  if (v.args.length && v.pure && v.args.every((a) => a.is('weight')))
    v.replaceWith((b) => b.weight({
      value: MEANING[v.kind](v.args.map((a) => a.value), v.attrs) }));
});
```

This removes `exp weight`. More important, it lets the other rules be written as algebra. A rule may put `mul(W, g)` into the graph without computing anything, and folding turns the product of two weights into one weight.

Two more passes belong to every compiler. After a rule has fired, the replaced operations may have no users left. They are **dead code**, and a pass from the toolkit removes them, one after another, until everything left leads to the result. And if the same operation is applied twice to the same arguments, once is enough. This is **common subexpression elimination**:

<!-- code:lib/rewrite.js#cse -->
```js
// two operations of the same kind on the same arguments: keep one
const once = tk.pass('once').run((fn) => {
  const seen = new Map();
  for (const v of fn.values()) {
    if (!v.pure || v.is('weight')) continue;
    const key = [v.kind, ...v.args.map((a) => a.ref),
      JSON.stringify(v.attrs)].join(' ');
    if (seen.has(key)) v.replaceUses(seen.get(key));
    else seen.set(key, v);
  }
});
```

It finds nothing in our network, because PyTorch's export has already removed such repetitions. It costs nothing to keep, and other rules can create new ones.

## 4.6 Normalization becomes part of the filter

Batch normalization treats each channel of its input separately ([Ioffe and Szegedy, 2015](lab:demo?id=batchnorm)). From every number it subtracts the channel's mean, divides by the channel's spread (the square root of its variance), multiplies by a trained number *scale*, and adds another trained number *shift*. During training, mean and variance are computed from the data. In the exported network they are weights like the others.

With four constants per channel, this is less than it looks:

$$ \frac{y - \mathrm{mean}}{\mathrm{spread}} \cdot \mathrm{scale} + \mathrm{shift} \;=\; g \cdot y + h, \qquad g = \frac{\mathrm{scale}}{\mathrm{spread}}, \quad h = \mathrm{shift} - g \cdot \mathrm{mean} . $$

Take a channel with mean 3, variance 4, scale 0.5 and shift 0.1. Then g = 0.5 / 2 = 0.25 and h = 0.1 − 0.75 = −0.65. For y = 5 the long form gives (5 − 3) / 2 · 0.5 + 0.1 = 0.6, and the short one 0.25 · 5 − 0.65 = 0.6. (A tiny constant is added to the variance, so that nothing is ever divided by zero.)

One rule makes this step. It turns every `norm` into a `mul` and an `add` with constants, one per channel.

Now the factor g can disappear altogether. Every number of output channel d was made by filter d, as a sum of products. Multiplying the sum by g is the same as multiplying each weight of the filter by g beforehand:

<!-- code:lib/rewrite.js#products -->
```js
const products = tk.rules('products', Net)
  // a factor per column of the result belongs to the weights
  .rule('mul-into-matmul')
    .match('mul(y@matmul(x, W@weight), g@weight)')
    .when(({ y, W, g }) => y.uses.length === 1 &&
      (single(g) || `${g.value.shape}` === `${W.value.shape[1]}`))
    .to(({ x, W, g }, b) => b.matmul(x,
      b.mul(W, single(g) ? b.reshape(g, { shape: [] }) : g)))
  // a factor per channel of the result belongs to the filter
  .rule('mul-into-conv').match('mul(y@conv(x, W@weight), g@weight)')
    .when(({ y, g }) => y.uses.length === 1 &&
      (single(g) || perChannel(g, y)))
    .to(({ y, x, W, g }, b) => b.conv(x,
      b.mul(W, single(g) ? g : b.reshape(g,
        { shape: [size(g.value.shape), 1, 1, 1] })),
      { stride: y.stride, pad: y.pad }))
  // one factor for all of x can be moved past the filter
  .rule('conv-of-mul').match('y@conv(m@mul(x, c@weight), W@weight)')
    .when(({ c }) => single(c))
    .to(({ y, x, c, W }, b) => b.conv(x, b.mul(W, c),
      { stride: y.stride, pad: y.pad }));
```

What remains of the normalization is one addition per number. The convolution already produced its result with constants, and now it uses slightly different ones.

Look at the condition `y.uses.length === 1`. The rule would be *legal* without it. If the result of the convolution had a second user, that user would still read the original one. But then two convolutions would be computed instead of one, to save a multiplication. The condition is there because the rule would not be *profitable*. Keep the two questions apart: a rule that fails the first gives wrong answers, and one that fails the second gives slow ones.

> **Exercise.** A channel has mean −2, variance 9, scale 1.5 and shift 1. Compute g and h, and check them with y = 4. You should get 0.5, 2 and 4.

## 4.7 Until nothing changes

One rule prepares the ground for another. `norm-to-mul-add` creates the `mul` that `mul-into-conv` removes, and folding creates the weight that a later pattern looks for. So the passes run again and again until nothing changes. That state is called a **fixed point**:

<!-- code:lib/rewrite.js#optimize -->
```js
const rules = tk.pass('rules')
  .rules(transposes, norms, constants, products, free);
const unused = tk.std.dce;      // remove what nothing uses
const optimize = tk.seq(
  tk.fixpoint(tk.seq(rules, fold, unused)), once, unused);
```

Two things can go wrong with such a loop, and both happened while this chapter was written.

**It may never end.** One rule replaces a division by a constant with a multiplication by its inverse, x / c → x · (1 / c), and leaves the computing of 1 / c to folding. But `1 / c` is itself a division by a constant, so the rule matched its own replacement, again and again. The toolkit stops after 10,000 firings with a message. The remedy is a condition: x must not be a weight. More generally, each rule should make something smaller, so that it cannot go on for ever. Here that is the number of divisions of computed values.

**Dead operations still count as users.** At the end of the network a rule turned (y + v) · e into y · e + v · e. The next rule should have moved the factor e into the matrix product that makes y. It did not, because y seemed to have two users. The second was the old addition, already replaced and not yet removed. With `unused` inside the loop the rule fires in the next round.

Loops like this work best if every rule pushes in the same direction. Ours write a subtraction as an addition, a division as a multiplication, and put the addition of constants last: a product, then one addition. An agreed way to write things that could be written in several ways is a **canonical form**. It keeps the rules few. Without it, each rule about `add` would need a sibling about `sub`.

## 4.8 The order of the rules

A canonical form is a choice, and a choice can be wrong for a particular place. The network begins with (x − m) / s, followed by the first convolution. After the rules it looks like this:

```text
%147 = mul %picture, weight          : f32[1, 32, 32, 1]
%149 = add %147, weight              : f32[1, 32, 32, 1]
%84 = reshape %149 shape=[1,1,32,32] : f32[1, 1, 32, 32]
%116 = conv %84, weight              : f32[1, 8, 32, 32]
```

The multiplication is still there. A factor on the input of a convolution can move into the filter just as well as one on the output, but here an addition stands in between, because the canonical form puts additions last. Written the other way, as (x − m) · (1/s), the factor would touch the convolution and vanish into it. At the end of the network the same form was exactly right: it let the factor e reach the matrix product.

So the same step helps at one end and hurts at the other. This is called the **phase-ordering problem**: rules compete, the result depends on which goes first, and no fixed order is best everywhere. Compilers mostly live with it. They order their passes by experience and write the reasons in comments. AITemplate, an open compiler from Meta, does so in the file that lists its passes ([AITemplate](lab:demo?id=aitemplate)).

There is another way. Instead of replacing a piece of graph, keep both versions and record that they are equal. Then no rule can spoil anything for another. When nothing new appears, or time is up, choose the cheapest network from everything that was found. This is **equality saturation**. The data structure that makes it affordable, the e-graph, is described in the paper on egg ([Willsey et al., 2021](lab:demo?id=egg)), and compiler-toolkit has an implementation in `apps/egraph`. TASO applied the idea to networks and generated its rules automatically ([Jia et al., 2019](lab:demo?id=taso)). This book keeps to ordinary rules, because the choices that matter most from here on are choices between kernels, and Chapter 11 makes those with a search of its own.

> **Try it.** [This sketch](lab:sketch?id=04-rewrite/order&expression=start%20of%20the%20network) lists every form that four rules can reach from an expression, with the cost of each. Compare the start of the network with the end, and find the first step that leads each of them to its cheapest form.

## 4.9 What the rules brought

<!-- fig:04-rewrite/network -->
```svg
<svg viewBox="0 0 680 300" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="14" y="20" class="b">as exported: 38 operations</text><text x="666" y="20" class="acc" text-anchor="end">red: replaced or removed by a rule</text><rect x="14" y="34" width="46" height="22" class="f-sel" stroke="currentColor" stroke-width="0.8"/><rect x="14" y="34" width="46" height="22" fill="none" class="acc" stroke-width="1.8"/><text x="37" y="48.5" class="acc b" text-anchor="middle" font-size="9.5">sub</text><line x1="60" y1="45" x2="64" y2="45" class="mut" stroke-width="1"/><rect x="64" y="34" width="46" height="22" class="f-sel" stroke="currentColor" stroke-width="0.8"/><rect x="64" y="34" width="46" height="22" fill="none" class="acc" stroke-width="1.8"/><text x="87" y="48.5" class="acc b" text-anchor="middle" font-size="9.5">div</text><line x1="110" y1="45" x2="114" y2="45" class="mut" stroke-width="1"/><rect x="114" y="34" width="46" height="22" class="f-sel" stroke="currentColor" stroke-width="0.8"/><rect x="114" y="34" width="46" height="22" fill="none" class="acc" stroke-width="1.8"/><text x="137" y="48.5" class="acc b" text-anchor="middle" font-size="9.5">transp.</text><line x1="160" y1="45" x2="164" y2="45" class="mut" stroke-width="1"/><rect x="164" y="34" width="46" height="22" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="187" y="48.5" class="b" text-anchor="middle" font-size="9.5">conv</text><line x1="210" y1="45" x2="214" y2="45" class="mut" stroke-width="1"/><rect x="214" y="34" width="46" height="22" class="f-sel" stroke="currentColor" stroke-width="0.8"/><rect x="214" y="34" width="46" height="22" fill="none" class="acc" stroke-width="1.8"/><text x="237" y="48.5" class="acc b" text-anchor="middle" font-size="9.5">norm</text><line x1="260" y1="45" x2="264" y2="45" class="mut" stroke-width="1"/><rect x="264" y="34" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="287" y="48.5" text-anchor="middle" font-size="9.5">relu</text><line x1="310" y1="45" x2="314" y2="45" class="mut" stroke-width="1"/><rect x="314" y="34" width="46" height="22" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="337" y="48.5" class="b" text-anchor="middle" font-size="9.5">conv</text><line x1="360" y1="45" x2="364" y2="45" class="mut" stroke-width="1"/><rect x="364" y="34" width="46" height="22" class="f-sel" stroke="currentColor" stroke-width="0.8"/><rect x="364" y="34" width="46" height="22" fill="none" class="acc" stroke-width="1.8"/><text x="387" y="48.5" class="acc b" text-anchor="middle" font-size="9.5">norm</text><line x1="410" y1="45" x2="414" y2="45" class="mut" stroke-width="1"/><rect x="414" y="34" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="437" y="48.5" text-anchor="middle" font-size="9.5">relu</text><line x1="460" y1="45" x2="464" y2="45" class="mut" stroke-width="1"/><rect x="464" y="34" width="46" height="22" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="487" y="48.5" class="b" text-anchor="middle" font-size="9.5">conv</text><line x1="510" y1="45" x2="514" y2="45" class="mut" stroke-width="1"/><rect x="514" y="34" width="46" height="22" class="f-sel" stroke="currentColor" stroke-width="0.8"/><rect x="514" y="34" width="46" height="22" fill="none" class="acc" stroke-width="1.8"/><text x="537" y="48.5" class="acc b" text-anchor="middle" font-size="9.5">norm</text><line x1="560" y1="45" x2="564" y2="45" class="mut" stroke-width="1"/><rect x="564" y="34" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="587" y="48.5" text-anchor="middle" font-size="9.5">add</text><line x1="610" y1="45" x2="614" y2="45" class="mut" stroke-width="1"/><rect x="614" y="34" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="637" y="48.5" text-anchor="middle" font-size="9.5">relu</text><rect x="14" y="74" width="46" height="22" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="37" y="88.5" class="b" text-anchor="middle" font-size="9.5">conv</text><line x1="60" y1="85" x2="64" y2="85" class="mut" stroke-width="1"/><rect x="64" y="74" width="46" height="22" class="f-sel" stroke="currentColor" stroke-width="0.8"/><rect x="64" y="74" width="46" height="22" fill="none" class="acc" stroke-width="1.8"/><text x="87" y="88.5" class="acc b" text-anchor="middle" font-size="9.5">norm</text><line x1="110" y1="85" x2="114" y2="85" class="mut" stroke-width="1"/><rect x="114" y="74" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="137" y="88.5" text-anchor="middle" font-size="9.5">relu</text><line x1="160" y1="85" x2="164" y2="85" class="mut" stroke-width="1"/><rect x="164" y="74" width="46" height="22" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="187" y="88.5" class="b" text-anchor="middle" font-size="9.5">conv</text><line x1="210" y1="85" x2="214" y2="85" class="mut" stroke-width="1"/><rect x="214" y="74" width="46" height="22" class="f-sel" stroke="currentColor" stroke-width="0.8"/><rect x="214" y="74" width="46" height="22" fill="none" class="acc" stroke-width="1.8"/><text x="237" y="88.5" class="acc b" text-anchor="middle" font-size="9.5">norm</text><line x1="260" y1="85" x2="264" y2="85" class="mut" stroke-width="1"/><rect x="264" y="74" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="287" y="88.5" text-anchor="middle" font-size="9.5">relu</text><line x1="310" y1="85" x2="314" y2="85" class="mut" stroke-width="1"/><rect x="314" y="74" width="46" height="22" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="337" y="88.5" class="b" text-anchor="middle" font-size="9.5">conv</text><line x1="360" y1="85" x2="364" y2="85" class="mut" stroke-width="1"/><rect x="364" y="74" width="46" height="22" class="f-sel" stroke="currentColor" stroke-width="0.8"/><rect x="364" y="74" width="46" height="22" fill="none" class="acc" stroke-width="1.8"/><text x="387" y="88.5" class="acc b" text-anchor="middle" font-size="9.5">norm</text><line x1="410" y1="85" x2="414" y2="85" class="mut" stroke-width="1"/><rect x="414" y="74" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="437" y="88.5" text-anchor="middle" font-size="9.5">add</text><line x1="460" y1="85" x2="464" y2="85" class="mut" stroke-width="1"/><rect x="464" y="74" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="487" y="88.5" text-anchor="middle" font-size="9.5">relu</text><line x1="510" y1="85" x2="514" y2="85" class="mut" stroke-width="1"/><rect x="514" y="74" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="537" y="88.5" text-anchor="middle" font-size="9.5">transp.</text><line x1="560" y1="85" x2="564" y2="85" class="mut" stroke-width="1"/><rect x="564" y="74" width="46" height="22" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="587" y="88.5" class="b" text-anchor="middle" font-size="9.5">matmul</text><line x1="610" y1="85" x2="614" y2="85" class="mut" stroke-width="1"/><rect x="614" y="74" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="637" y="88.5" text-anchor="middle" font-size="9.5">add</text><rect x="14" y="114" width="46" height="22" class="f-sel" stroke="currentColor" stroke-width="0.8"/><rect x="14" y="114" width="46" height="22" fill="none" class="acc" stroke-width="1.8"/><text x="37" y="128.5" class="acc b" text-anchor="middle" font-size="9.5">transp.</text><line x1="60" y1="125" x2="64" y2="125" class="mut" stroke-width="1"/><rect x="64" y="114" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="87" y="128.5" text-anchor="middle" font-size="9.5">relu</text><line x1="110" y1="125" x2="114" y2="125" class="mut" stroke-width="1"/><rect x="114" y="114" width="46" height="22" class="f-sel" stroke="currentColor" stroke-width="0.8"/><rect x="114" y="114" width="46" height="22" fill="none" class="acc" stroke-width="1.8"/><text x="137" y="128.5" class="acc b" text-anchor="middle" font-size="9.5">transp.</text><line x1="160" y1="125" x2="164" y2="125" class="mut" stroke-width="1"/><rect x="164" y="114" width="46" height="22" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="187" y="128.5" class="b" text-anchor="middle" font-size="9.5">matmul</text><line x1="210" y1="125" x2="214" y2="125" class="mut" stroke-width="1"/><rect x="214" y="114" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="237" y="128.5" text-anchor="middle" font-size="9.5">add</text><line x1="260" y1="125" x2="264" y2="125" class="mut" stroke-width="1"/><rect x="264" y="114" width="46" height="22" class="f-sel" stroke="currentColor" stroke-width="0.8"/><rect x="264" y="114" width="46" height="22" fill="none" class="acc" stroke-width="1.8"/><text x="287" y="128.5" class="acc b" text-anchor="middle" font-size="9.5">transp.</text><line x1="310" y1="125" x2="314" y2="125" class="mut" stroke-width="1"/><rect x="314" y="114" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="337" y="128.5" text-anchor="middle" font-size="9.5">relu</text><line x1="360" y1="125" x2="364" y2="125" class="mut" stroke-width="1"/><rect x="364" y="114" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="387" y="128.5" text-anchor="middle" font-size="9.5">mean</text><line x1="410" y1="125" x2="414" y2="125" class="mut" stroke-width="1"/><rect x="414" y="114" width="46" height="22" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="437" y="128.5" class="b" text-anchor="middle" font-size="9.5">matmul</text><line x1="460" y1="125" x2="464" y2="125" class="mut" stroke-width="1"/><rect x="464" y="114" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="487" y="128.5" text-anchor="middle" font-size="9.5">add</text><line x1="510" y1="125" x2="514" y2="125" class="mut" stroke-width="1"/><rect x="514" y="114" width="46" height="22" class="f-sel" stroke="currentColor" stroke-width="0.8"/><rect x="514" y="114" width="46" height="22" fill="none" class="acc" stroke-width="1.8"/><text x="537" y="128.5" class="acc b" text-anchor="middle" font-size="9.5">exp</text><line x1="560" y1="125" x2="564" y2="125" class="mut" stroke-width="1"/><rect x="564" y="114" width="46" height="22" class="f-sel" stroke="currentColor" stroke-width="0.8"/><rect x="564" y="114" width="46" height="22" fill="none" class="acc" stroke-width="1.8"/><text x="587" y="128.5" class="acc b" text-anchor="middle" font-size="9.5">mul</text><text x="14" y="174" class="b">after the rules: 33 operations, one of which (reshape) moves no number</text><rect x="14" y="188" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="37" y="202.5" text-anchor="middle" font-size="9.5">mul</text><line x1="60" y1="199" x2="64" y2="199" class="mut" stroke-width="1"/><rect x="64" y="188" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="87" y="202.5" text-anchor="middle" font-size="9.5">add</text><line x1="110" y1="199" x2="114" y2="199" class="mut" stroke-width="1"/><rect x="114" y="188" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="137" y="202.5" class="mut" text-anchor="middle" font-size="9.5">reshape</text><line x1="160" y1="199" x2="164" y2="199" class="mut" stroke-width="1"/><rect x="164" y="188" width="46" height="22" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="187" y="202.5" class="b" text-anchor="middle" font-size="9.5">conv</text><line x1="210" y1="199" x2="214" y2="199" class="mut" stroke-width="1"/><rect x="214" y="188" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="237" y="202.5" text-anchor="middle" font-size="9.5">add</text><line x1="260" y1="199" x2="264" y2="199" class="mut" stroke-width="1"/><rect x="264" y="188" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="287" y="202.5" text-anchor="middle" font-size="9.5">relu</text><line x1="310" y1="199" x2="314" y2="199" class="mut" stroke-width="1"/><rect x="314" y="188" width="46" height="22" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="337" y="202.5" class="b" text-anchor="middle" font-size="9.5">conv</text><line x1="360" y1="199" x2="364" y2="199" class="mut" stroke-width="1"/><rect x="364" y="188" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="387" y="202.5" text-anchor="middle" font-size="9.5">add</text><line x1="410" y1="199" x2="414" y2="199" class="mut" stroke-width="1"/><rect x="414" y="188" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="437" y="202.5" text-anchor="middle" font-size="9.5">relu</text><line x1="460" y1="199" x2="464" y2="199" class="mut" stroke-width="1"/><rect x="464" y="188" width="46" height="22" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="487" y="202.5" class="b" text-anchor="middle" font-size="9.5">conv</text><line x1="510" y1="199" x2="514" y2="199" class="mut" stroke-width="1"/><rect x="514" y="188" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="537" y="202.5" text-anchor="middle" font-size="9.5">add</text><line x1="560" y1="199" x2="564" y2="199" class="mut" stroke-width="1"/><rect x="564" y="188" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="587" y="202.5" text-anchor="middle" font-size="9.5">add</text><line x1="610" y1="199" x2="614" y2="199" class="mut" stroke-width="1"/><rect x="614" y="188" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="637" y="202.5" text-anchor="middle" font-size="9.5">relu</text><rect x="14" y="228" width="46" height="22" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="37" y="242.5" class="b" text-anchor="middle" font-size="9.5">conv</text><line x1="60" y1="239" x2="64" y2="239" class="mut" stroke-width="1"/><rect x="64" y="228" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="87" y="242.5" text-anchor="middle" font-size="9.5">add</text><line x1="110" y1="239" x2="114" y2="239" class="mut" stroke-width="1"/><rect x="114" y="228" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="137" y="242.5" text-anchor="middle" font-size="9.5">relu</text><line x1="160" y1="239" x2="164" y2="239" class="mut" stroke-width="1"/><rect x="164" y="228" width="46" height="22" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="187" y="242.5" class="b" text-anchor="middle" font-size="9.5">conv</text><line x1="210" y1="239" x2="214" y2="239" class="mut" stroke-width="1"/><rect x="214" y="228" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="237" y="242.5" text-anchor="middle" font-size="9.5">add</text><line x1="260" y1="239" x2="264" y2="239" class="mut" stroke-width="1"/><rect x="264" y="228" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="287" y="242.5" text-anchor="middle" font-size="9.5">relu</text><line x1="310" y1="239" x2="314" y2="239" class="mut" stroke-width="1"/><rect x="314" y="228" width="46" height="22" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="337" y="242.5" class="b" text-anchor="middle" font-size="9.5">conv</text><line x1="360" y1="239" x2="364" y2="239" class="mut" stroke-width="1"/><rect x="364" y="228" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="387" y="242.5" text-anchor="middle" font-size="9.5">add</text><line x1="410" y1="239" x2="414" y2="239" class="mut" stroke-width="1"/><rect x="414" y="228" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="437" y="242.5" text-anchor="middle" font-size="9.5">add</text><line x1="460" y1="239" x2="464" y2="239" class="mut" stroke-width="1"/><rect x="464" y="228" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="487" y="242.5" text-anchor="middle" font-size="9.5">relu</text><line x1="510" y1="239" x2="514" y2="239" class="mut" stroke-width="1"/><rect x="514" y="228" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="537" y="242.5" text-anchor="middle" font-size="9.5">transp.</text><line x1="560" y1="239" x2="564" y2="239" class="mut" stroke-width="1"/><rect x="564" y="228" width="46" height="22" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="587" y="242.5" class="b" text-anchor="middle" font-size="9.5">matmul</text><line x1="610" y1="239" x2="614" y2="239" class="mut" stroke-width="1"/><rect x="614" y="228" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="637" y="242.5" text-anchor="middle" font-size="9.5">add</text><rect x="14" y="268" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="37" y="282.5" text-anchor="middle" font-size="9.5">relu</text><line x1="60" y1="279" x2="64" y2="279" class="mut" stroke-width="1"/><rect x="64" y="268" width="46" height="22" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="87" y="282.5" class="b" text-anchor="middle" font-size="9.5">matmul</text><line x1="110" y1="279" x2="114" y2="279" class="mut" stroke-width="1"/><rect x="114" y="268" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="137" y="282.5" text-anchor="middle" font-size="9.5">add</text><line x1="160" y1="279" x2="164" y2="279" class="mut" stroke-width="1"/><rect x="164" y="268" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="187" y="282.5" text-anchor="middle" font-size="9.5">relu</text><line x1="210" y1="279" x2="214" y2="279" class="mut" stroke-width="1"/><rect x="214" y="268" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="237" y="282.5" text-anchor="middle" font-size="9.5">mean</text><line x1="260" y1="279" x2="264" y2="279" class="mut" stroke-width="1"/><rect x="264" y="268" width="46" height="22" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="287" y="282.5" class="b" text-anchor="middle" font-size="9.5">matmul</text><line x1="310" y1="279" x2="314" y2="279" class="mut" stroke-width="1"/><rect x="314" y="268" width="46" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="337" y="282.5" text-anchor="middle" font-size="9.5">add</text></svg>
```

**Figure 4.3.** The network before and after. Grey boxes are the operations that will still matter in the next chapters: six convolutions and three matrix products. The normalizations have become additions, and four of five transposes are gone.

| | as exported | after the rules |
|---|---:|---:|
| operations | 38 | 33 |
| steps in the plan | 38 | 32 |
| memory for the results of the steps | 800 KB | 700 KB |
| time in convolutions and matrix products | 16.5 ms | 16.5 ms |
| time in everything else | 0.53 ms | 0.42 ms |

The scores of the 360 pictures differ by at most 0.00002, and the network still reads 352 of them correctly. Running the rules takes 3 ms, once, during the build.

The network is hardly faster. The rules removed a fifth of the time spent outside the products, and that time was only 3 % of the total. Remember this table when somebody praises a compiler for the number of operations it removes. What counts is the time they took.

Still, the chapter was not wasted. The products are slow because of their kernels, and Part II makes them many times faster. Then the 0.42 ms will be most of what is left. The graph has also become regular: every convolution is now followed by one addition of constants and a relu, with nothing in between. Chapter 7 merges the three into one kernel, and that would not have been possible with a normalization and a transpose in the way.

## 4.10 Toward a reusable API

```js
// lib/ir4.js                 the larger IR, used from here on
Net, MEANING, TYPE
shapeOf(v)                 // the shape of one value
inferTypes(fn), verify(fn), interpret(fn, inputs), print(fn)
// lib/engine4.js
importGraph(graph), planOf(fn), prepare(plan, kernels), load(file)
// lib/rewrite.js
optimize                   // the pass: fn.apply(optimize)
transposes, constants, products, norms, free     // the rule sets
fold, once, unused         // passes that need no pattern
trace(fn, limit)           // the same, step by step; what fired
// lib/testing4.js
randomNet(seed)            // { fn, x }
preserved(fn, x, change)   // is the meaning the same afterwards?
hunt(pass)                 // first network a pass breaks, or null
```

The next chapter leaves the graph and looks at the machine that the largest networks run on.

## Key points

- A rewrite rule replaces a small piece of graph, described by a pattern, by another with the same meaning.
- A rule must be legal and should be profitable. Illegal rules give wrong answers, and the interpreter finds them on random networks. Unprofitable ones give slow answers.
- Constant folding uses the meanings of the operations to compute, during the build, whatever does not depend on the request. With it, other rules can be written as algebra.
- Batch normalization after a convolution is a factor and an addition per channel. The factor becomes part of the filter.
- Rules run until nothing changes. They have to be written so that this moment comes, and dead operations have to be removed on the way.
- The result can depend on the order of the rules. A canonical form keeps rules simple and is not the best form everywhere.
- Removing operations speeds a network up by the time they took, which here was very little.

## Further reading

- [Pattern rewriting in MLIR](lab:demo?id=mlirrewrite) describes the same machinery in a large compiler, including the rule that a rewrite must report whether it changed anything.
- [egg: Fast and Extensible Equality Saturation](lab:demo?id=egg) is short, readable, and begins with the example that made the idea popular.
- [TASO](lab:demo?id=taso) generates rules for networks and proves them right from a list of properties of the operators.
- [AITemplate's list of passes](lab:demo?id=aitemplate) shows what a working order looks like, with comments on what must come before what.
- [Batch Normalization](lab:demo?id=batchnorm) and [Deep Residual Learning](lab:demo?id=resnet) introduced the two building blocks of the second network.
