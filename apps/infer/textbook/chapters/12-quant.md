# Reduced precision and quantization

All numbers of our network have 32 bits, because the framework in which it was trained uses 32 bits. Nothing in the task asks for it. The network tells ten digits apart, and it hardly needs seven decimal places for that. This chapter finds out how many bits it needs. The answer: eight are as good as 32, five still work, and with four it begins to matter how one uses them.

Fewer bits mean less memory, less traffic, and faster arithmetic. On the H100, 8-bit numbers are multiplied about thirty times as fast as 32-bit numbers. But no compiler can shorten numbers by itself. How far a result may differ is not for it to decide. So this chapter also introduces a way for the network to say it: two new operations that mark where numbers lose precision. How to compile such a network into fast kernels is the subject of Chapter 13. Here it only becomes less precise.

## 12.1 Shorter numbers

A 32-bit number consists of a sign, 8 bits for an exponent and 23 bits for a fraction. The exponent decides how large or small numbers can be, the fraction how close together they lie. A shorter format has to save on one or the other:

| format | bits | exponent | fraction | largest number | step near 1 |
|---|---:|---:|---:|---:|---:|
| fp32 | 32 | 8 | 23 | 3.4 · 10³⁸ | 0.0000001 |
| bf16 | 16 | 8 | 7 | 3.4 · 10³⁸ | 0.008 |
| fp16 | 16 | 5 | 10 | 65,504 | 0.001 |
| int8 | 8 | – | – | 127 | 1 |
| int4 | 4 | – | – | 7 | 1 |

On the H100, the Tensor Cores do 990,000 billion operations per second with fp16 and twice as many with int8, compared with 67,000 billion for the ordinary units with fp32 ([NVIDIA](lab:demo?id=h100)).

Rounding to a format with e bits of exponent and f bits of fraction takes a few lines. Neighbouring numbers between 1 and 2 are 2⁻ᶠ apart, between 2 and 4 twice as far, and so on:

<!-- code:lib/formats.js#round -->
```js
// the nearest number with e exponent bits and f fraction bits
function toFormat(x, e, f) {
  if (x === 0 || !Number.isFinite(x)) return x;
  const bias = 2 ** (e - 1) - 1;
  const exponent = Math.max(Math.floor(Math.log2(Math.abs(x))),
    1 - bias);                              // the smallest exponent
  const step = 2 ** (exponent - f);         // distance of neighbours
  const y = roundEven(x / step) * step;
  const top = (2 - 2 ** -f) * 2 ** bias;    // the largest number
  return Math.abs(y) > top ? Math.sign(x) * Infinity : y;
}
```

With it, one can try what a format does to a network, without having a machine that computes in it. Round all weights, and round every tensor after every operation. Here are the results for the 360 test pictures. The error compares the scores with those of the 32-bit network, relative to how much scores differ among each other:

| format | right | error of the scores |
|---|---:|---:|
| fp32 | {{quant.base360.right}} of 360 | |
| fp16 | {{quant.formats.f16.right}} of 360 | {{n(100 * quant.formats.f16.error, 2)}} % |
| bf16 | {{quant.formats.bf16.right}} of 360 | {{n(100 * quant.formats.bf16.error, 1)}} % |

Sixteen bits are enough. The danger of fp16 is not its precision but its range. A number above 65,504 becomes infinite, and a single such number spoils everything after it. In our network the largest one is 60, over all test pictures. Large language models do have such numbers, and for them bf16 was made: it has the range of fp32 and keeps only two to three decimal places.

> **Exercise.** What are the neighbours of 1,000 in fp16 and in bf16? Between 512 and 1,024, the step is 512 · 2⁻¹⁰ = 0.5 in fp16 and 512 · 2⁻⁷ = 4 in bf16. So they are 999.5 and 1,000.5, and 996 and 1,004.

> **Try it.** [This sketch](lab:sketch?id=12-quant/formats&format=fp16&value=0.1) shows the bits of a number in each format and the nearest numbers that exist.

## 12.2 Whole numbers with a scale

Eight bits as a whole number can only count from −128 to 127. To represent real numbers with them, one agrees on a **scale** s: the whole number q stands for the real number q · s. Going from real to whole numbers is called **quantization**:

<!-- code:lib/quant.js#quantize -->
```js
const limit = (bits) => 2 ** (bits - 1) - 1;            // 127 for 8 bits
const clip = (x, top) => Math.max(-top, Math.min(top, x));
// real number → whole number, and back
const quantize = (x, scale, bits = 8) =>
  clip(roundEven(x / scale), limit(bits));
const dequantize = (q, scale) => q * scale;
```

With s = 0.02, the number 0.3 becomes 15, which stands for 0.3 again. −1.25 lies exactly between −62 and −63. It becomes the even one, −62, which stands for −1.24. And 2.7 would become 135. That is too large for 8 bits, so it becomes 127 and stands for 2.54. This is **clipping**.

<!-- walk:12-quant/eight -->

**Walkthrough 12.1.** Eight numbers are quantized with a scale of 0.02 and turned back.

There are two kinds of error. Rounding is wrong by at most half a step, s/2. Clipping can be wrong by any amount, but it only affects numbers beyond 127 · s. A small scale makes the first error small and the second frequent, and a large scale does the opposite.

Two details. The range is used from −127 to 127 and not down to −128, so that it is symmetric. And 0 always stands for exactly 0. That matters, because the border of a convolution consists of zeros, and so does a large part of every tensor after relu. Some systems allow a shift, called the zero point, to use the range better for tensors without negative numbers. TensorRT does not. It makes the arithmetic more expensive ([NVIDIA](lab:demo?id=trtquant)).

> **Exercise.** A tensor contains numbers from 0 to 6.35. What is the scale if nothing may be clipped, and how large is the rounding error at most? And if 4 bits are used, with the range −7 to 7? You should get 0.05 and 0.025, and then 0.91 and 0.45.

## 12.3 Finding the scales

For the weights, the scale is easy to choose. They are known, and the largest one determines it. The numbers inside the network depend on the picture. One has to look at some pictures and note how large the numbers become. That is **calibration**. It needs a few dozen typical inputs, without knowing the right answers. They should not be the pictures with which the network is tested afterwards, so we use 64 pictures of the training set.

For each tensor that is to be quantized, the calibration counts how often numbers of each size occur:

<!-- code:lib/quant.js#histogram -->
```js
// how often each size of number occurs: |x| in bins of equal width
function histogram(arrays, bins = 2048) {
  let max = 0;
  for (const a of arrays) for (const x of a) max = Math.max(max, Math.abs(x));
  const count = new Float64Array(bins), width = max / bins || 1;
  for (const a of arrays)
    for (const x of a)
      count[Math.min(bins - 1, Math.floor(Math.abs(x) / width))]++;
  return { count, width, max };
}
```

<!-- fig:12-quant/histogram -->
```svg
<svg viewBox="0 0 660 366" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<line x1="70" y1="146.2" x2="590" y2="146.2" class="hair" stroke-width="0.6"/><text x="64" y="149.7" class="mut" text-anchor="end" font-size="10">1</text><line x1="70" y1="120.2" x2="590" y2="120.2" class="hair" stroke-width="0.6"/><text x="64" y="123.7" class="mut" text-anchor="end" font-size="10">10</text><line x1="70" y1="94.2" x2="590" y2="94.2" class="hair" stroke-width="0.6"/><text x="64" y="97.7" class="mut" text-anchor="end" font-size="10">100</text><line x1="70" y1="68.2" x2="590" y2="68.2" class="hair" stroke-width="0.6"/><text x="64" y="71.7" class="mut" text-anchor="end" font-size="10">1,000</text><line x1="70" y1="42.2" x2="590" y2="42.2" class="hair" stroke-width="0.6"/><text x="64" y="45.7" class="mut" text-anchor="end" font-size="10">10,000</text><rect x="70" y="33" width="7" height="121" class="f-mut" stroke="none"/><rect x="78" y="34.9" width="7" height="119.1" class="f-mut" stroke="none"/><rect x="85.9" y="37.5" width="7" height="116.5" class="f-mut" stroke="none"/><rect x="93.9" y="40" width="7" height="114" class="f-mut" stroke="none"/><rect x="101.9" y="41.8" width="7" height="112.2" class="f-mut" stroke="none"/><rect x="109.9" y="44.4" width="7" height="109.6" class="f-mut" stroke="none"/><rect x="117.8" y="46.6" width="7" height="107.4" class="f-mut" stroke="none"/><rect x="125.8" y="48.3" width="7" height="105.7" class="f-mut" stroke="none"/><rect x="133.8" y="49.8" width="7" height="104.2" class="f-mut" stroke="none"/><rect x="141.7" y="52.1" width="7" height="101.9" class="f-mut" stroke="none"/><rect x="149.7" y="53.6" width="7" height="100.4" class="f-mut" stroke="none"/><rect x="157.7" y="54.9" width="7" height="99.1" class="f-mut" stroke="none"/><rect x="165.6" y="56.9" width="7" height="97.1" class="f-mut" stroke="none"/><rect x="173.6" y="58.7" width="7" height="95.3" class="f-mut" stroke="none"/><rect x="181.6" y="59.9" width="7" height="94.1" class="f-mut" stroke="none"/><rect x="189.6" y="62" width="7" height="92" class="f-mut" stroke="none"/><rect x="197.5" y="62.7" width="7" height="91.3" class="f-mut" stroke="none"/><rect x="205.5" y="64.8" width="7" height="89.2" class="f-mut" stroke="none"/><rect x="213.5" y="66.5" width="7" height="87.5" class="f-mut" stroke="none"/><rect x="221.4" y="68.3" width="7" height="85.7" class="f-mut" stroke="none"/><rect x="229.4" y="69.4" width="7" height="84.6" class="f-mut" stroke="none"/><rect x="237.4" y="71.6" width="7" height="82.4" class="f-mut" stroke="none"/><rect x="245.4" y="72.5" width="7" height="81.5" class="f-mut" stroke="none"/><rect x="253.3" y="74.4" width="7" height="79.6" class="f-mut" stroke="none"/><rect x="261.3" y="77" width="7" height="77" class="f-mut" stroke="none"/><rect x="269.3" y="80.8" width="7" height="73.2" class="f-mut" stroke="none"/><rect x="277.2" y="80.7" width="7" height="73.3" class="f-mut" stroke="none"/><rect x="285.2" y="83.1" width="7" height="70.9" class="f-mut" stroke="none"/><rect x="293.2" y="87" width="7" height="67" class="f-mut" stroke="none"/><rect x="301.1" y="86.4" width="7" height="67.6" class="f-mut" stroke="none"/><rect x="309.1" y="90.7" width="7" height="63.3" class="f-mut" stroke="none"/><rect x="317.1" y="93.8" width="7" height="60.2" class="f-mut" stroke="none"/><rect x="325.1" y="92.9" width="7" height="61.1" class="f-mut" stroke="none"/><rect x="333" y="98.2" width="7" height="55.8" class="f-mut" stroke="none"/><rect x="341" y="99.2" width="7" height="54.8" class="f-mut" stroke="none"/><rect x="349" y="104.3" width="7" height="49.7" class="f-mut" stroke="none"/><rect x="356.9" y="103.2" width="7" height="50.8" class="f-mut" stroke="none"/><rect x="364.9" y="105.4" width="7" height="48.6" class="f-mut" stroke="none"/><rect x="372.9" y="110.8" width="7" height="43.2" class="f-mut" stroke="none"/><rect x="380.9" y="110.8" width="7" height="43.2" class="f-mut" stroke="none"/><rect x="388.8" y="109.4" width="7" height="44.6" class="f-mut" stroke="none"/><rect x="396.8" y="111.8" width="7" height="42.2" class="f-mut" stroke="none"/><rect x="404.8" y="115.6" width="7" height="38.4" class="f-mut" stroke="none"/><rect x="412.7" y="119.1" width="7" height="34.9" class="f-mut" stroke="none"/><rect x="420.7" y="119.1" width="7" height="34.9" class="f-mut" stroke="none"/><rect x="428.7" y="122.7" width="7" height="31.3" class="f-mut" stroke="none"/><rect x="436.6" y="121.4" width="7" height="32.6" class="f-mut" stroke="none"/><rect x="444.6" y="126" width="7" height="28" class="f-mut" stroke="none"/><rect x="452.6" y="126" width="7" height="28" class="f-mut" stroke="none"/><rect x="460.6" y="126" width="7" height="28" class="f-mut" stroke="none"/><rect x="468.5" y="126" width="7" height="28" class="f-mut" stroke="none"/><rect x="476.5" y="133.8" width="7" height="20.2" class="f-mut" stroke="none"/><rect x="484.5" y="146.2" width="7" height="7.8" class="f-mut" stroke="none"/><rect x="492.4" y="146.2" width="7" height="7.8" class="f-mut" stroke="none"/><rect x="500.4" y="130.5" width="7" height="23.5" class="f-mut" stroke="none"/><rect x="508.4" y="146.2" width="7" height="7.8" class="f-mut" stroke="none"/><rect x="516.4" y="146.2" width="7" height="7.8" class="f-mut" stroke="none"/><rect x="540.3" y="138.4" width="7" height="15.6" class="f-mut" stroke="none"/><rect x="548.2" y="146.2" width="7" height="7.8" class="f-mut" stroke="none"/><rect x="556.2" y="146.2" width="7" height="7.8" class="f-mut" stroke="none"/><rect x="572.1" y="146.2" width="7" height="7.8" class="f-mut" stroke="none"/><line x1="70" y1="154" x2="590" y2="154" class="ink" stroke-width="1"/><text x="70" y="14" class="mut">numbers of this size, in 64 pictures</text><text x="580.1" y="124.2" text-anchor="end">largest: 15.7</text><line x1="70" y1="326" x2="590" y2="326" class="hair" stroke-width="0.6"/><text x="64" y="329.5" class="mut" text-anchor="end" font-size="10">0.02</text><line x1="70" y1="291" x2="590" y2="291" class="hair" stroke-width="0.6"/><text x="64" y="294.5" class="mut" text-anchor="end" font-size="10">0.05</text><line x1="70" y1="264.5" x2="590" y2="264.5" class="hair" stroke-width="0.6"/><text x="64" y="268" class="mut" text-anchor="end" font-size="10">0.1</text><line x1="70" y1="238" x2="590" y2="238" class="hair" stroke-width="0.6"/><text x="64" y="241.5" class="mut" text-anchor="end" font-size="10">0.2</text><line x1="70" y1="203" x2="590" y2="203" class="hair" stroke-width="0.6"/><text x="64" y="206.5" class="mut" text-anchor="end" font-size="10">0.5</text><line x1="70" y1="326" x2="70" y2="330" class="ink" stroke-width="1"/><text x="70" y="342" class="mut" text-anchor="middle" font-size="10">0</text><line x1="135" y1="326" x2="135" y2="330" class="ink" stroke-width="1"/><text x="135" y="342" class="mut" text-anchor="middle" font-size="10">2</text><line x1="200" y1="326" x2="200" y2="330" class="ink" stroke-width="1"/><text x="200" y="342" class="mut" text-anchor="middle" font-size="10">4</text><line x1="265" y1="326" x2="265" y2="330" class="ink" stroke-width="1"/><text x="265" y="342" class="mut" text-anchor="middle" font-size="10">6</text><line x1="330" y1="326" x2="330" y2="330" class="ink" stroke-width="1"/><text x="330" y="342" class="mut" text-anchor="middle" font-size="10">8</text><line x1="395" y1="326" x2="395" y2="330" class="ink" stroke-width="1"/><text x="395" y="342" class="mut" text-anchor="middle" font-size="10">10</text><line x1="460" y1="326" x2="460" y2="330" class="ink" stroke-width="1"/><text x="460" y="342" class="mut" text-anchor="middle" font-size="10">12</text><line x1="525" y1="326" x2="525" y2="330" class="ink" stroke-width="1"/><text x="525" y="342" class="mut" text-anchor="middle" font-size="10">14</text><line x1="590" y1="326" x2="590" y2="330" class="ink" stroke-width="1"/><text x="590" y="342" class="mut" text-anchor="middle" font-size="10">16</text><line x1="70" y1="326" x2="590" y2="326" class="ink" stroke-width="1"/><text x="70" y="186" class="mut">typical error, if the range ends here</text><text x="590" y="357" class="mut" text-anchor="end">size of the numbers; end of the range</text><polyline points="172,201.6 182.2,206 192.4,210.5 202.6,215 212.8,219.5 223,224.1 233.2,228.7 243.4,233.3 253.6,237.9 263.8,242.4 274.1,246.9 284.3,251.4 294.5,255.8 304.7,260.2 314.9,264.6 325.1,268.9 335.3,273.2 345.5,277.5 355.7,281.8 365.9,286.1 376.1,290.3 386.3,294.5 396.5,298.5 406.7,302.4 416.9,306 427.1,309.3 437.3,312.3 447.5,314.9 457.7,316.9 467.9,318.3 478.1,319.4 488.3,319.9 498.5,320.2 508.7,320.2 518.9,320 529.1,319.5 539.3,319 549.5,318.4 559.7,317.7 569.9,316.9 580.1,316.1" fill="none" class="ink" stroke-width="1.6" stroke-dasharray="1.5 2.5"/><circle cx="498.5" cy="320.2" r="4" class="f-acc"/><text x="586.1" y="320.1" class="b">8 bits</text><polyline points="172,201.6 182.2,206 192.4,210.4 202.6,214.9 212.8,219.4 223,223.9 233.2,228.4 243.4,232.9 253.6,237.3 263.8,241.6 274.1,245.7 284.3,249.7 294.5,253.6 304.7,257.2 314.9,260.5 325.1,263.5 335.3,266.2 345.5,268.5 355.7,270.5 365.9,272 376.1,273.2 386.3,273.9 396.5,274.3 406.7,274.5 416.9,274.3 427.1,274 437.3,273.5 447.5,272.8 457.7,272.1 467.9,271.3 478.1,270.5 488.3,269.7 498.5,268.9 508.7,268 518.9,267.2 529.1,266.3 539.3,265.5 549.5,264.7 559.7,263.9 569.9,263.2 580.1,262.4" fill="none" class="ink" stroke-width="1.6" stroke-dasharray="5 3"/><circle cx="406.7" cy="274.5" r="4" class="f-acc"/><text x="586.1" y="266.4" class="b">6 bits</text><polyline points="172,201.1 182.2,205.2 192.4,209.2 202.6,213.1 212.8,216.8 223,220.2 233.2,223.3 243.4,225.9 253.6,227.9 263.8,229.5 274.1,230.6 284.3,231.2 294.5,231.3 304.7,231.1 314.9,230.7 325.1,230 335.3,229.1 345.5,228.2 355.7,227.3 365.9,226.3 376.1,225.2 386.3,224.2 396.5,223.1 406.7,222.1 416.9,221 427.1,220 437.3,219 447.5,218.1 457.7,217.1 467.9,216.2 478.1,215.3 488.3,214.4 498.5,213.5 508.7,212.7 518.9,211.9 529.1,211.1 539.3,210.3 549.5,209.6 559.7,208.8 569.9,208.1 580.1,207.4" fill="none" class="ink" stroke-width="1.6"/><circle cx="294.5" cy="231.3" r="4" class="f-acc"/><text x="586.1" y="211.4" class="b">4 bits</text><line x1="294.5" y1="24" x2="294.5" y2="226.3" class="acc dash" stroke-width="1"/></svg>
```

**Figure 12.1.** Above, how often numbers of each size occur in the input of the first matrix product. Almost half of them are exactly zero; they are not shown. Below, the typical error (the root of the mean square) if the range ends at that size, with 8, 6 and 4 bits. Both vertical axes are logarithmic. The red dots are the best ranges.

The simplest choice covers the largest number that occurred. But the largest one is a single, unusual number. Why should it determine the precision of all others? Two other methods accept that some numbers are clipped:

<!-- code:lib/quant.js#calibrate -->
```js
// three ways to choose the largest number that is represented exactly
const CALIBRATE = {
  max: (h) => h.max,
  // leave out the largest 0.01 %
  percentile: (h, bits, p = 0.9999) => {
    const all = h.count.reduce((a, b) => a + b, 0);
    let seen = 0, i = 0;
    while (seen < p * all) seen += h.count[i++];
    return i * h.width;
  },
  // the range with the smallest mean squared error
  mse: (h, bits) => {
    let best = Infinity, range = h.max;
    for (let k = 20; k <= 100; k++) {
      const r = h.max * k / 100, e = error(h, r / limit(bits), bits);
      if (e < best) { best = e; range = r; }
    }
    return range;
  },
};
// the mean squared error of a scale, for numbers with this histogram
function error(h, scale, bits) {
  let sum = 0, all = 0;
  h.count.forEach((n, i) => {
    if (!n) return;
    const x = (i + 0.5) * h.width;
    sum += n * (x - quantize(x, scale, bits) * scale) ** 2;
    all += n;
  });
  return sum / all;
}
```

The figure shows why it matters more with fewer bits. With 8 bits, the steps are fine anyway, and hardly anything is gained by clipping. With 4 bits, the best range is less than half of the largest number. It is better to clip a few large numbers than to make all others coarse.

Another popular method compares the distribution of the numbers before and after and chooses the range that changes it least. TensorRT used it when it still did calibration itself.

> **Try it.** In [the calibration sketch](lab:sketch?id=12-quant/calibrate&bits=4) you move the end of the range over the histogram of any tensor of the network and watch the two kinds of error change.

## 12.4 One scale or many

A tensor can have more than one scale. The filters of a convolution belong to different output channels, and each may have its own range. In the fourth convolution of our network, the largest weight is {{n(Math.min(...quant.channels), 2)}} in one channel and {{n(Math.max(...quant.channels), 2)}} in another. A common scale has to follow the larger one, and the other channel uses only half of its steps.

**Per-channel** quantization gives each output channel its own scale:

<!-- code:lib/quant.js#weightScales -->
```js
// one scale for all weights, or one per output channel
function weightScales(w, axis, bits) {
  const max = new Float64Array(axis === null ? 1 : w.shape[axis]);
  I.each(w.shape, (i) => {
    const k = axis === null ? 0 : i[axis];
    max[k] = Math.max(max[k], Math.abs(I.at(w, i)));
  });
  return tensor(axis === null ? [] : [max.length],
    Float32Array.from(max, (m) => (m || 1) / limit(bits)));
}
```

It costs almost nothing. Each result of a convolution belongs to one output channel, so the scale is just one factor per result, and it can be applied after the sum. The same is not true for the input. If the input channels had different scales, their products could not be added without scaling each one. So the numbers inside the network get one scale per tensor.

## 12.5 What it does to the network

These are the results for the weights and the inputs of all nine convolutions and matrix products. The test uses the 360 pictures and the same moved by one pixel in four directions, 1,800 in all. With 32 bits, {{n(quant.base.right, 0)}} are right.

| bits | range of the inputs | scales of the weights | right | error of the scores |
|---:|---|---|---:|---:|
| 8 | least error | per channel | {{n(quant.table[0].right, 0)}} | {{n(100 * quant.table[0].error, 0)}} % |
| 8 | largest | one | {{n(quant.table[3].right, 0)}} | {{n(100 * quant.table[3].error, 0)}} % |
| 6 | least error | per channel | {{n(quant.table[4].right, 0)}} | {{n(100 * quant.table[4].error, 0)}} % |
| 6 | largest | one | {{n(quant.table[7].right, 0)}} | {{n(100 * quant.table[7].error, 0)}} % |
| 5 | least error | per channel | {{n(quant.table[8].right, 0)}} | {{n(100 * quant.table[8].error, 0)}} % |
| 5 | largest | one | {{n(quant.table[11].right, 0)}} | {{n(100 * quant.table[11].error, 0)}} % |
| 4 | least error | per channel | {{n(quant.table[12].right, 0)}} | {{n(100 * quant.table[12].error, 0)}} % |
| 4 | largest | one | {{n(quant.table[15].right, 0)}} | {{n(100 * quant.table[15].error, 0)}} % |
| 3 | least error | per channel | {{n(quant.table[16].right, 0)}} | {{n(100 * quant.table[16].error, 0)}} % |
| 3 | largest | one | {{n(quant.table[19].right, 0)}} | {{n(100 * quant.table[19].error, 0)}} % |

With 8 bits the network is as good as before. It even gets one or two pictures more right, which means nothing. The scores have changed by three percent, and a few pictures that were close to the boundary have changed sides in both directions. The number of right answers is a coarse measure. The error of the scores is finer, and it grows steadily.

With 4 bits, the careful choice is right for {{n(quant.table[12].right, 0)}} pictures and the careless one for {{n(quant.table[15].right, 0)}}. With 3 bits only the careful one still works at all.

Our network is small and its task is easy. For large networks and difficult tasks, the loss with 8 bits is often a few tenths of a percent, and for some it is much more. One has to measure it, with the measure that counts for the task. If the loss is too large, the usual remedy is to continue the training with quantized numbers, so that the network learns to live with them.

> **Try it.** In [the quantization playground](lab:play?id=quant) you choose the bits for every layer and the method, and the network is tested in the page. It is possible to store the weights in half the space of 8 bits and to make only ten more mistakes.

## 12.6 Which layer minds most?

Not every layer needs the same precision. To find out, quantize a single one to 4 bits and leave the others alone:

| only this one with 4 bits | error of the scores | all others with 4 bits, this one with 8 |
|---|---:|---:|
| convolution 1 | {{n(100 * quant.layers[0].only.error, 0)}} % | {{n(100 * quant.layers[0].saved.error, 0)}} % |
| convolution 2 | {{n(100 * quant.layers[1].only.error, 0)}} % | {{n(100 * quant.layers[1].saved.error, 0)}} % |
| convolution 3 | {{n(100 * quant.layers[2].only.error, 0)}} % | {{n(100 * quant.layers[2].saved.error, 0)}} % |
| convolution 4 | {{n(100 * quant.layers[3].only.error, 0)}} % | {{n(100 * quant.layers[3].saved.error, 0)}} % |
| convolution 5 | {{n(100 * quant.layers[4].only.error, 0)}} % | {{n(100 * quant.layers[4].saved.error, 0)}} % |
| convolution 6 | {{n(100 * quant.layers[5].only.error, 0)}} % | {{n(100 * quant.layers[5].saved.error, 0)}} % |
| matrix product 1 | {{n(100 * quant.layers[6].only.error, 0)}} % | {{n(100 * quant.layers[6].saved.error, 0)}} % |
| matrix product 2 | {{n(100 * quant.layers[7].only.error, 0)}} % | {{n(100 * quant.layers[7].saved.error, 0)}} % |
| matrix product 3 | {{n(100 * quant.layers[8].only.error, 0)}} % | {{n(100 * quant.layers[8].saved.error, 0)}} % |

The last matrix product stands out. It adds up 32 numbers to a score, and no later layer can correct its errors. It is also tiny: 320 of the 9,000 weights. Leaving it at 8 bits while everything else has 4 costs nothing and brings {{n(quant.layers[8].saved.right - quant.table[12].right, 0)}} more right answers.

This is a general experience. The first and the last layer are often left with more bits. A compiler cannot know that, but it can make it easy to try.

## 12.7 Saying it in the network

There are two ways to tell a compiler about quantization. One is to give it the scales and to let it use 8 bits wherever that makes a kernel faster. TensorRT worked like this for years. It had an unpleasant side. Whether a tensor was rounded depended on which kernels were fast on the machine at hand, so the accuracy of a network could change with the driver.

The other way is to write it into the network. Two operations do it, called QuantizeLinear and DequantizeLinear in ONNX:

<!-- code:lib/quant.js#ops -->
```js
Net.op('quantize', { args: 2, attrs: { bits: 'int', axis: 'any' } })
  .op('dequantize', { args: 2, attrs: { axis: 'any' } });
// a scale is one number, or one per index of a dimension, the axis
const scaleAt = (s, index, axis) =>
  s.data[axis === null ? 0 : index[axis]];
MEANING.quantize = ([x, s], { bits, axis }) => I.fill(x.shape,
  (i) => quantize(I.at(x, i), scaleAt(s, i, axis), bits));
MEANING.dequantize = ([q, s], { axis }) => I.fill(q.shape,
  (i) => dequantize(I.at(q, i), scaleAt(s, i, axis)));
```

The meaning of `quantize` is a tensor of whole numbers, and `dequantize` turns it into real numbers again. One after the other, they do nothing except to round. That makes them easy to understand: the network with these operations *is* the less precise network, and the reference interpreter can run it.

They are inserted by a pass that copies the network and lets chosen tensors pass through them:

<!-- code:lib/quant.js#insert -->
```js
// a copy of the network in which chosen tensors pass through
// quantize and dequantize. scales: value → { scale, bits };
// weights(v) → { bits, axis } for a heavy operation, or null
function insert(fn, scales, weights) {
  const out = Net.module().fn(fn.name, fn.params.map((p) => p.name ?? 'x'),
    (b, ...params) => {
      const now = new Map(fn.params.map((p, i) => [p, params[i]]));
      const pass = (x, s, bits, axis = null) => b.dequantize(
        b.quantize(x, s, { bits, axis }), s, { axis });
      for (const v of fn.values()) {
        const args = v.args.map((a) => now.get(a));
        if (v.is('ret')) { b.ret(...args); continue; }
        const w = heavy(v) && weights(v);
        if (w) args[1] = pass(args[1], b.weight({
          value: weightScales(v.arg(1).value, w.axis, w.bits) }),
        w.bits, w.axis);
        let made = b[v.kind](...args, ...attrsOf(v));
        const q = scales.get(v);
        if (q) made = pass(made, b.weight({ value: scalar(q.scale) }),
          q.bits);
        now.set(v, made);
      }
    });
  out.meta = { ...fn.meta };
  return out;
}
```

The second convolution of our network then looks like this. The weights have one scale per output channel, so `axis` is 0:

```
%22 = quantize %20, weight bits=8        : i8[1, 8, 32, 32]
%23 = dequantize %22, weight             : f32[1, 8, 32, 32]
%26 = quantize weight, weight bits=8 axis=0 : i8[8, 8, 3, 3]
%27 = dequantize %26, weight axis=0      : f32[8, 8, 3, 3]
%28 = conv %23, %27 stride=1 pad=1       : f32[1, 8, 32, 32]
```

The type of a value has a new part. So far it said how many numbers a tensor has. Now it also says what they are, `f32` or `i8`. The convolution still wants real numbers, and gets them. A new check refuses a network in which whole numbers are used as if they were real:

<!-- code:lib/quant.js#types -->
```js
// what the elements of a value are: whole numbers after quantize,
// real ones otherwise
I.ELEMENT.quantize = (v) => `i${v.bits}`;
I.ELEMENT.weight = (v) =>
  (v.value.data instanceof Int8Array ? 'i8' : 'f32');
for (const kind of ['transpose', 'reshape', 'relu'])    // keep them
  I.ELEMENT[kind] = (v) => I.elementOf(v.arg(0));
function verifyElements(fn) {
  for (const v of fn.values()) {
    if (['ret', 'transpose', 'reshape', 'relu'].includes(v.kind)) continue;
    v.args.forEach((a, i) => {
      const e = I.elementOf(a), whole = v.is('dequantize') && i === 0;
      if (whole !== e.startsWith('i'))
        throw new Error(`${v.ref} = ${v.kind} takes ${e} as input ${i}`);
    });
  }
}
```

This gives a clear division of labour. The network says where precision is lost, and the compiler must do exactly that, no more and no less. TensorRT calls networks in which every tensor has a stated type strongly typed, and since version 11 it accepts no others ([NVIDIA](lab:demo?id=trttyped)).

## 12.8 Toward a reusable API

```js
// lib/formats.js
toFormat(x, exponentBits, fractionBits)   // → nearest number
// lib/quant.js
quantize(x, scale, bits)   dequantize(q, scale)
observe(fn, pictures)      // value → histogram
CALIBRATE.max(h)  .percentile(h)  .mse(h, bits)     // → range
weightScales(w, axis, bits)
quantized(fn, { bits, method, perChannel, skip, seen })
                           // → network with quantize, dequantize
verifyElements(fn)
```

If you time the network with these operations, it is slower than before. It still computes with 32-bit numbers, and rounds in addition. All the information for fast 8-bit kernels is there, but the compiler does not use it yet.

## Key points

- Fewer bits save memory, traffic and arithmetic. How many are enough is a property of the network and its task, and has to be measured.
- fp16 is precise enough for most networks but has a small range. bf16 has the range of fp32 and less precision.
- An 8-bit number q stands for q · s. A scale that is too large rounds coarsely, one that is too small clips.
- Calibration looks at typical inputs to choose the scales. With few bits it pays to clip the largest numbers.
- Weights can have one scale per output channel, because the factor can be applied after the sum.
- `quantize` and `dequantize` in the graph say where precision is lost. The compiler follows them and decides nothing itself.

## Further reading

- [A White Paper on Neural Network Quantization](lab:demo?id=nagel) is the best place to continue. It covers this chapter and training with quantized numbers.
- [Integer Quantization for Deep Learning Inference](lab:demo?id=intquant) compares calibration methods on many networks.
- [Quantization and Training for Integer-Arithmetic-Only Inference](lab:demo?id=jacob) introduced much of what is used today, including the zero point.
- [Working with Quantized Types](lab:demo?id=trtquant) says what TensorRT supports.
- [QuantizeLinear in ONNX](lab:demo?id=onnxq) defines the operation, with its rounding to even numbers.
