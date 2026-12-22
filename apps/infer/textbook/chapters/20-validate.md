# Validating and measuring the finished engine

The engine is finished. It reads networks, cleans them up, fuses, tunes, plans, and writes a file. It was tested at every step. And still the day will come on which somebody says: *the scores are not the same as in PyTorch*. Then there are twenty chapters in which the mistake can be.

This chapter is about that day, and about another question that everybody asks at the end: how good is it? For both, one needs methods and not opinions. In the first half we plant mistakes in our own compiler and find them from the outside, without knowing where they are. In the second half we measure our engines against PyTorch and ONNX Runtime, after finding out how little a careless comparison is worth. At the end there is a list of what is missing, compared with TensorRT, and of what you could build next.

<!-- fig:20-validate/map -->
```svg
<svg viewBox="0 0 680 338" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="14" y="18" class="lbl mut">build phase: once, for one network and one device</text><text x="14" y="56" class="b">pictures.onnx</text><line x1="94" y1="52" x2="109" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="112" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="160" y="50" class="b" text-anchor="middle">read ONNX</text><text x="160" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 2</text><rect x="226" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="274" y="50" class="b" text-anchor="middle">IR</text><text x="274" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 3</text><line x1="208" y1="52" x2="223" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="340" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="388" y="50" class="b" text-anchor="middle">rewrite</text><text x="388" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 4</text><line x1="322" y1="52" x2="337" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="454" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="502" y="50" class="b" text-anchor="middle">fewer bits</text><text x="502" y="65" class="mut" text-anchor="middle" font-size="10">Chapters 12, 13</text><line x1="436" y1="52" x2="451" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="568" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="616" y="50" class="b" text-anchor="middle">fuse</text><text x="616" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 7</text><line x1="550" y1="52" x2="565" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="226" y="84" width="438" height="28" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="226" y="84" width="438" height="28" fill="none" class="acc" stroke-width="2"/><text x="445" y="102" class="acc" text-anchor="middle" font-size="10.5">checked after every step: verifier, interpreter, random networks (Chapter 3)</text><line x1="274" y1="72" x2="274" y2="84" class="mut dash" stroke-width="1"/><line x1="388" y1="72" x2="388" y2="84" class="mut dash" stroke-width="1"/><line x1="502" y1="72" x2="502" y2="84" class="mut dash" stroke-width="1"/><line x1="616" y1="72" x2="616" y2="84" class="mut dash" stroke-width="1"/><path d="M664,52 H672 V122 H171 V126" class="ink" stroke-width="1" fill="none"/><line x1="171" y1="122" x2="171" y2="135" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="112" y="138" width="118" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="171" y="156" class="b" text-anchor="middle">choose kernels</text><text x="171" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 10, 11</text><rect x="254" y="138" width="118" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="313" y="156" class="b" text-anchor="middle">generate code</text><text x="313" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 6, 8, 9</text><line x1="230" y1="158" x2="251" y2="158" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="396" y="138" width="118" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="455" y="156" class="b" text-anchor="middle">execution plan</text><text x="455" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 2, 14</text><line x1="372" y1="158" x2="393" y2="158" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="538" y="138" width="118" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="597" y="156" class="b" text-anchor="middle">write the file</text><text x="597" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 2, 15</text><line x1="514" y1="158" x2="535" y2="158" class="ink" stroke-width="1" marker-end="url(#ar)"/><path d="M597,178 V192 H345 V194" class="acc" stroke-width="1.4" fill="none"/><line x1="345" y1="192" x2="345" y2="211" class="acc" stroke-width="1.4" marker-end="url(#ara)"/><text x="357" y="207" class="acc b">pictures.engine</text><line x1="14" y1="198" x2="330" y2="198" class="mut dash" stroke-width="1"/><line x1="462" y1="198" x2="666" y2="198" class="mut dash" stroke-width="1"/><text x="14" y="218" class="lbl mut">run phase: for every request</text><rect x="110" y="232" width="112" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="166" y="250" class="b" text-anchor="middle">queue, batches</text><text x="166" y="265" class="mut" text-anchor="middle" font-size="10">Chapter 16</text><line x1="82" y1="252" x2="107" y2="252" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="14" y="249" class="b">clients</text><text x="14" y="263" class="mut" font-size="10">[1, 32, 32, 1]</text><line x1="222" y1="252" x2="251" y2="252" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="254" y="232" width="182" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="345" y="250" class="b" text-anchor="middle">runtime</text><text x="345" y="265" class="mut" text-anchor="middle" font-size="10">Chapters 2, 15, 16, 17</text><rect x="254" y="288" width="182" height="39" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="345" y="305.5" class="b" text-anchor="middle">contexts with an arena</text><text x="345" y="320.5" class="mut" text-anchor="middle" font-size="10">Chapters 14, 15</text><line x1="345" y1="272" x2="345" y2="288" class="ink" stroke-width="1"/><rect x="474" y="288" width="130" height="39" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="539" y="305.5" class="b" text-anchor="middle">library</text><text x="539" y="320.5" class="mut" text-anchor="middle" font-size="10">Chapter 18</text><path d="M412,272 V280 H539 V286" class="ink" stroke-width="1" fill="none"/><rect x="92" y="288" width="130" height="39" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="157" y="305.5" class="b" text-anchor="middle">persistent memory</text><text x="157" y="320.5" class="mut" text-anchor="middle" font-size="10">Chapter 19</text><path d="M278,272 V280 H157 V286" class="ink" stroke-width="1" fill="none"/><path d="M600,234 V224 H166 V229" class="acc" stroke-width="1.2" fill="none" stroke-dasharray="4 3"/><text x="604" y="226" class="acc" font-size="9.5">next character</text><line x1="436" y1="252" x2="506" y2="252" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="514" y="256">y [1, 10]</text></svg>
```

**Figure 20.0.** The map, for the last time. Every box can contain the mistake.

## 20.1 When is an engine right?

Take the picture network. The correct engine gets 352 of 360 pictures right, as PyTorch does. Now I plant three mistakes, one at a time. Each is of a kind that happens. In a kernel for Winograd's method, one number of a matrix is mistyped: 2 instead of 4. In the rewriting rules there is a new one that moves an addition past a convolution, and it does not think of the border of the picture. And the memory plan lets a block die one kernel too early, so that a part of it is overwritten while it is still needed.

| engine | right | answers that differ from PyTorch | largest difference of a score |
|---|---:|---:|---:|
| correct | 352 | 0 | 0.00002 |
| a mistake in a kernel | 351 | 7 | 10.8 |
| a mistake in a rule | 352 | 2 | 4.4 |
| a mistake in the memory plan | 352 | 0 | 2.8 |

Look at the first column. Whoever measures only how many answers are right will ship all four engines. Networks are robust. They were trained to give the same answer for slightly different pictures, and they do the same for slightly wrong arithmetic. We saw this with five small mistakes in §3.9, and it holds for the whole compiler.

The last column does not hide anything. Between the correct engine and the best of the wrong ones lies a factor of 100,000.

<!-- fig:20-validate/far -->
```svg
<svg viewBox="0 0 620 236" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<line x1="70" y1="210" x2="550" y2="210" class="hair" stroke-width="1"/><line x1="70" y1="189.6" x2="550" y2="189.6" class="hair" stroke-width="1"/><text x="62" y="193.6" class="mut" text-anchor="end">10⁻⁶</text><line x1="70" y1="169.1" x2="550" y2="169.1" class="hair" stroke-width="1"/><line x1="70" y1="148.7" x2="550" y2="148.7" class="hair" stroke-width="1"/><text x="62" y="152.7" class="mut" text-anchor="end">10⁻⁴</text><line x1="70" y1="128.2" x2="550" y2="128.2" class="hair" stroke-width="1"/><line x1="70" y1="107.8" x2="550" y2="107.8" class="hair" stroke-width="1"/><text x="62" y="111.8" class="mut" text-anchor="end">10⁻²</text><line x1="70" y1="87.3" x2="550" y2="87.3" class="hair" stroke-width="1"/><line x1="70" y1="66.9" x2="550" y2="66.9" class="hair" stroke-width="1"/><text x="62" y="70.9" class="mut" text-anchor="end">1</text><line x1="70" y1="46.4" x2="550" y2="46.4" class="hair" stroke-width="1"/><line x1="70" y1="26" x2="550" y2="26" class="hair" stroke-width="1"/><text x="62" y="30" class="mut" text-anchor="end">100</text><rect x="70" y="127.2" width="480" height="2" class="f-sel"/><path d="M70,181.8 L78,176.6 L86,175.7 L94.1,174.1 L102.1,174.1 L110.1,174.1 L118.1,173.5 L126.2,173.4 L134.2,173.4 L142.2,172.7 L150.2,172.7 L158.2,172.1 L166.3,171.8 L174.3,171.5 L182.3,171.5 L190.3,171.5 L198.4,171.5 L206.4,171.5 L214.4,171.5 L222.4,171 L230.4,170.5 L238.5,170.5 L246.5,170.2 L254.5,170 L262.5,169.8 L270.6,169.5 L278.6,169.5 L286.6,169.5 L294.6,169.5 L302.6,169.5 L310.7,169.5 L318.7,169.3 L326.7,169.1 L334.7,168.7 L342.8,168.7 L350.8,168.7 L358.8,168.5 L366.8,168.3 L374.8,167.9 L382.9,167.9 L390.9,167.9 L398.9,167.9 L406.9,167.6 L415,167.5 L423,167.2 L431,167.2 L439,167.2 L447,166.9 L455.1,166.5 L463.1,166.5 L471.1,166.5 L479.1,166.4 L487.2,165.9 L495.2,165.5 L503.2,165.4 L511.2,165.4 L519.2,164.8 L527.3,164.3 L535.3,164.1 L539.3,163.7 L540.6,163.4 L542,163.4 L543.3,163.4 L544.7,162.9 L546,162.5 L547.3,162.5 L548.7,162.5 L550,161.9" class="ink" stroke-width="1.8" fill="none"/><text x="230.4" y="160.5">the correct engine</text><path d="M70,63.7 L78,60.8 L86,58.8 L94.1,57.9 L102.1,57.6 L110.1,57.4 L118.1,57.2 L126.2,56.7 L134.2,56.5 L142.2,56.1 L150.2,55.8 L158.2,55.7 L166.3,55.5 L174.3,55.3 L182.3,55.2 L190.3,55 L198.4,54.9 L206.4,54.8 L214.4,54.5 L222.4,54.4 L230.4,54.3 L238.5,54.3 L246.5,54.1 L254.5,54 L262.5,53.9 L270.6,53.8 L278.6,53.7 L286.6,53.6 L294.6,53.5 L302.6,53.4 L310.7,53.3 L318.7,53.3 L326.7,53.2 L334.7,53.1 L342.8,53 L350.8,52.9 L358.8,52.7 L366.8,52.6 L374.8,52.5 L382.9,52.4 L390.9,52.2 L398.9,52.1 L406.9,52 L415,51.8 L423,51.7 L431,51.6 L439,51.4 L447,51 L455.1,50.9 L463.1,50.8 L471.1,50.6 L479.1,50.5 L487.2,50.3 L495.2,50.2 L503.2,49.8 L511.2,49.6 L519.2,49 L527.3,48.7 L535.3,48.3 L539.3,48 L540.6,47.9 L542,47.7 L543.3,47.7 L544.7,47.6 L546,47.5 L547.3,47.3 L548.7,46.5 L550,45.8" class="acc" stroke-width="2.2" fill="none"/><text x="230.4" y="46.3" class="acc b">a mistake in a kernel: 351 right</text><path d="M70,71.1 L78,68.9 L86,66.7 L94.1,65.9 L102.1,64.8 L110.1,64.6 L118.1,63.9 L126.2,63.6 L134.2,63.2 L142.2,63 L150.2,62.7 L158.2,62.5 L166.3,62.2 L174.3,61.7 L182.3,61.5 L190.3,61.4 L198.4,61.3 L206.4,61.1 L214.4,60.9 L222.4,60.7 L230.4,60.6 L238.5,60.5 L246.5,60.3 L254.5,60.2 L262.5,60.2 L270.6,60 L278.6,60 L286.6,59.8 L294.6,59.8 L302.6,59.6 L310.7,59.4 L318.7,59.3 L326.7,59.2 L334.7,59.1 L342.8,59 L350.8,59 L358.8,58.8 L366.8,58.6 L374.8,58.5 L382.9,58.4 L390.9,58.3 L398.9,58.2 L406.9,58.1 L415,58 L423,57.9 L431,57.8 L439,57.7 L447,57.5 L455.1,57.4 L463.1,57.3 L471.1,57.2 L479.1,57.1 L487.2,57 L495.2,56.9 L503.2,56.7 L511.2,56.4 L519.2,56.3 L527.3,56 L535.3,55.7 L539.3,55.5 L540.6,55.5 L542,55.2 L543.3,54.7 L544.7,54.6 L546,54.5 L547.3,54.4 L548.7,54.1 L550,53.8" class="mut" stroke-width="1.8" fill="none"/><text x="230.4" y="76.6">a mistake in a rule: 352 right</text><text x="558" y="132.2" class="mut">the limit</text><line x1="70" y1="210" x2="550" y2="210" class="ink" stroke-width="1"/><text x="310" y="228" class="mut" text-anchor="middle">360 pictures, sorted by their difference</text></svg>
```

**Figure 20.1.** For each picture the largest difference to PyTorch's scores. The memory mistake looks like the other two and is left out.

A comparison of scores needs a limit, and it is easy to choose here. Rounding produces differences around 10⁻⁵. Mistakes produce differences around 1. Any limit in between is good. It is worth looking at such a picture once for every network, instead of taking a number from somewhere else.

It becomes difficult if the engine is *supposed* to compute something else. An engine with 8-bit numbers (Chapter 12) has differences that are thousands of times larger than rounding, and they are intended. A mistake can hide among them. So the order matters. First build the engine with 32-bit numbers and compare scores. Only when that is right, turn on the rounding, and from then on count answers.

## 20.2 Kernel by kernel

The scores are wrong. In which kernel does it begin? We have a reference for every intermediate result: the interpreter of Chapter 3. It is slow, but it shares no code with the kernels. So we run both, and compare after every kernel.

<!-- code:lib/debug.js#layers -->
```js
// kernel by kernel: how far is each result from the reference? own: a
// kernel gets what the kernels before it have computed. Otherwise it
// gets the right inputs, and shows only its own mistakes
function layers(engine, fn, x, { own = true } = {}) {
  const right = I.interpret(fn, [x]), { memory, place } = engine;
  const at = (v) => new Float32Array(memory.buffer, place.get(v),
    right.get(v).data.length);
  at(fn.params[0]).set(x.data);
  return engine.steps.map((step, i) => {
    const kernel = engine.kernels[i];
    if (!own) for (const v of Object.values(kernel.value))
      if (place.has(v) && v !== kernel.out && !v.is?.('weight'))
        at(v).set(right.get(v).data);
    step.run();
    return { kernel, far: apart(at(kernel.out), right.get(kernel.out).data) };
  });
}
```

For the first mistake, this is the result:

```text
$ minirt debug pictures.onnx --picture 3
kernel                 own inputs  right inputs
preparation                     0             0
convolution 1              9.4e-8        9.4e-8
convolution 2              6.3e-1        6.3e-1   wrong
convolution 3              6.1e-1        6.9e-1   wrong
convolution 4              4.6e-1        1.9e-7   spoiled
convolution 5              6.5e-1        7.3e-1   wrong
convolution 6              5.0e-1        5.2e-1   wrong
matrix product 1           5.0e-1        1.1e-7   spoiled
matrix product 2           5.8e-1        1.0e-7   spoiled
average                    1.9e-1        2.8e-7   spoiled
matrix product 3           3.2e-1        1.2e-7   spoiled
```

Look at the first column of numbers. From convolution 2 on, everything is wrong. That is where the mistake begins. But is convolution 3 wrong as well, or does it only suffer from what it was given? The first column cannot tell.

So there is a second one. Here, each kernel does not get the results of the kernels before it, but the right ones, from the interpreter. Now each kernel is judged alone. Four are wrong. And which four? Exactly those that use Winograd's method. This table has not only found the place. It has found out what the wrong places have in common.

The two columns together say even more.

<!-- fig:20-validate/layers -->
```svg
<svg viewBox="0 0 660 258" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="62" y="18" class="b">kernel mistake, its own inputs</text><line x1="62" y1="84.1" x2="337" y2="84.1" class="hair" stroke-width="1"/><text x="56" y="88.1" class="mut" text-anchor="end" font-size="10">10⁻⁶</text><line x1="62" y1="56.4" x2="337" y2="56.4" class="hair" stroke-width="1"/><text x="56" y="60.4" class="mut" text-anchor="end" font-size="10">10⁻³</text><line x1="62" y1="28.6" x2="337" y2="28.6" class="hair" stroke-width="1"/><text x="56" y="32.6" class="mut" text-anchor="end" font-size="10">1</text><rect x="66" y="98.2" width="17" height="1" class="f-ink" stroke="none"/><rect x="91" y="93.6" width="17" height="4.4" class="f-ink" stroke="none"/><rect x="116" y="30.5" width="17" height="67.5" class="f-acc" stroke="none"/><rect x="141" y="30.6" width="17" height="67.4" class="f-acc" stroke="none"/><rect x="166" y="31.7" width="17" height="66.3" class="f-acc" stroke="none"/><rect x="191" y="30.4" width="17" height="67.6" class="f-acc" stroke="none"/><rect x="216" y="31.4" width="17" height="66.6" class="f-acc" stroke="none"/><rect x="241" y="31.4" width="17" height="66.6" class="f-acc" stroke="none"/><rect x="266" y="30.8" width="17" height="67.2" class="f-acc" stroke="none"/><rect x="291" y="35.3" width="17" height="62.7" class="f-acc" stroke="none"/><rect x="316" y="33.1" width="17" height="64.9" class="f-acc" stroke="none"/><line x1="62" y1="98" x2="337" y2="98" class="ink" stroke-width="1"/><text x="372" y="18" class="b">kernel mistake, right inputs</text><line x1="372" y1="84.1" x2="647" y2="84.1" class="hair" stroke-width="1"/><line x1="372" y1="56.4" x2="647" y2="56.4" class="hair" stroke-width="1"/><line x1="372" y1="28.6" x2="647" y2="28.6" class="hair" stroke-width="1"/><rect x="376" y="98.2" width="17" height="1" class="f-ink" stroke="none"/><rect x="401" y="93.6" width="17" height="4.4" class="f-ink" stroke="none"/><rect x="426" y="30.5" width="17" height="67.5" class="f-acc" stroke="none"/><rect x="451" y="30.1" width="17" height="67.9" class="f-acc" stroke="none"/><rect x="476" y="90.9" width="17" height="7.1" class="f-ink" stroke="none"/><rect x="501" y="29.9" width="17" height="68.1" class="f-acc" stroke="none"/><rect x="526" y="31.3" width="17" height="66.7" class="f-acc" stroke="none"/><rect x="551" y="93.1" width="17" height="4.9" class="f-ink" stroke="none"/><rect x="576" y="93.2" width="17" height="4.8" class="f-ink" stroke="none"/><rect x="601" y="89.2" width="17" height="8.8" class="f-ink" stroke="none"/><rect x="626" y="92.7" width="17" height="5.3" class="f-ink" stroke="none"/><line x1="372" y1="98" x2="647" y2="98" class="ink" stroke-width="1"/><text x="62" y="128" class="b">memory mistake, its own inputs</text><line x1="62" y1="194.1" x2="337" y2="194.1" class="hair" stroke-width="1"/><text x="56" y="198.1" class="mut" text-anchor="end" font-size="10">10⁻⁶</text><line x1="62" y1="166.4" x2="337" y2="166.4" class="hair" stroke-width="1"/><text x="56" y="170.4" class="mut" text-anchor="end" font-size="10">10⁻³</text><line x1="62" y1="138.6" x2="337" y2="138.6" class="hair" stroke-width="1"/><text x="56" y="142.6" class="mut" text-anchor="end" font-size="10">1</text><rect x="66" y="208.2" width="17" height="1" class="f-ink" stroke="none"/><text transform="translate(78.5,252) rotate(-90)" font-size="10">prep.</text><rect x="91" y="203.6" width="17" height="4.4" class="f-ink" stroke="none"/><text transform="translate(103.5,252) rotate(-90)" font-size="10">conv 1</text><rect x="116" y="192.5" width="17" height="15.5" class="f-ink" stroke="none"/><text transform="translate(128.5,252) rotate(-90)" font-size="10">conv 2</text><rect x="141" y="192.3" width="17" height="15.7" class="f-ink" stroke="none"/><text transform="translate(153.5,252) rotate(-90)" font-size="10">conv 3</text><rect x="166" y="195.9" width="17" height="12.1" class="f-ink" stroke="none"/><text transform="translate(178.5,252) rotate(-90)" font-size="10">conv 4</text><rect x="191" y="189.7" width="17" height="18.3" class="f-ink" stroke="none"/><text transform="translate(203.5,252) rotate(-90)" font-size="10">conv 5</text><rect x="216" y="141.6" width="17" height="66.4" class="f-acc" stroke="none"/><text transform="translate(228.5,252) rotate(-90)" font-size="10">conv 6</text><rect x="241" y="144.1" width="17" height="63.9" class="f-acc" stroke="none"/><text transform="translate(253.5,252) rotate(-90)" font-size="10">prod. 1</text><rect x="266" y="143.6" width="17" height="64.4" class="f-acc" stroke="none"/><text transform="translate(278.5,252) rotate(-90)" font-size="10">prod. 2</text><rect x="291" y="153.9" width="17" height="54.1" class="f-acc" stroke="none"/><text transform="translate(303.5,252) rotate(-90)" font-size="10">mean</text><rect x="316" y="151.1" width="17" height="56.9" class="f-acc" stroke="none"/><text transform="translate(328.5,252) rotate(-90)" font-size="10">prod. 3</text><line x1="62" y1="208" x2="337" y2="208" class="ink" stroke-width="1"/><text x="372" y="128" class="b">memory mistake, right inputs</text><line x1="372" y1="194.1" x2="647" y2="194.1" class="hair" stroke-width="1"/><line x1="372" y1="166.4" x2="647" y2="166.4" class="hair" stroke-width="1"/><line x1="372" y1="138.6" x2="647" y2="138.6" class="hair" stroke-width="1"/><rect x="376" y="208.2" width="17" height="1" class="f-ink" stroke="none"/><text transform="translate(388.5,252) rotate(-90)" font-size="10">prep.</text><rect x="401" y="203.6" width="17" height="4.4" class="f-ink" stroke="none"/><text transform="translate(413.5,252) rotate(-90)" font-size="10">conv 1</text><rect x="426" y="194" width="17" height="14" class="f-ink" stroke="none"/><text transform="translate(438.5,252) rotate(-90)" font-size="10">conv 2</text><rect x="451" y="194.7" width="17" height="13.3" class="f-ink" stroke="none"/><text transform="translate(463.5,252) rotate(-90)" font-size="10">conv 3</text><rect x="476" y="200.9" width="17" height="7.1" class="f-ink" stroke="none"/><text transform="translate(488.5,252) rotate(-90)" font-size="10">conv 4</text><rect x="501" y="188.9" width="17" height="19.1" class="f-ink" stroke="none"/><text transform="translate(513.5,252) rotate(-90)" font-size="10">conv 5</text><rect x="526" y="192.2" width="17" height="15.8" class="f-ink" stroke="none"/><text transform="translate(538.5,252) rotate(-90)" font-size="10">conv 6</text><rect x="551" y="203.1" width="17" height="4.9" class="f-ink" stroke="none"/><text transform="translate(563.5,252) rotate(-90)" font-size="10">prod. 1</text><rect x="576" y="203.2" width="17" height="4.8" class="f-ink" stroke="none"/><text transform="translate(588.5,252) rotate(-90)" font-size="10">prod. 2</text><rect x="601" y="199.2" width="17" height="8.8" class="f-ink" stroke="none"/><text transform="translate(613.5,252) rotate(-90)" font-size="10">mean</text><rect x="626" y="202.7" width="17" height="5.3" class="f-ink" stroke="none"/><text transform="translate(638.5,252) rotate(-90)" font-size="10">prod. 3</text><line x1="372" y1="208" x2="647" y2="208" class="ink" stroke-width="1"/></svg>
```

**Figure 20.2.** The same comparison for two mistakes. Above, the kernel. Below, the memory plan.

In the lower row all kernels are right if they get the right inputs. Nevertheless the result is wrong. So it is not the kernels. Something happens between them, and there only the memory remains. Convolution 6 is the first to suffer. It reads the shortcut, which was written long before, and in the meantime somebody has written over it. The comparison did not notice the overwriting itself, since at that time it was looking at another block.

| with its own inputs | with the right inputs | the mistake is in |
|---|---|---|
| wrong from kernel k on | k is wrong too | kernel k, and others of its kind |
| wrong from kernel k on | all are right | the memory plan, or the order |
| all right | all right | the graph itself: the rules, or the import |

The third row seems odd. How can everything be right and the engine wrong? Because the interpreter was given the same graph as the engine. If a rule has changed the meaning of the graph, both compute the wrong thing together. For this case we need another tool.

> **Careful.** Looking can change what one looks at. If a user of TensorRT marks all intermediate results as outputs in order to compare them, nothing can be fused any more, and other kernels are chosen. The mistake may be gone. NVIDIA's guide says to check first whether it is still there ([Polygraphy](lab:demo?id=polyaccuracy)). Our comparison looks into the memory from outside and leaves the engine as it is.

## 20.3 Which rule was it?

The rules changed the graph of our network 24 times until nothing more could be done. The original graph is right, and the final one is wrong. Somewhere in between it happened.

One could check after each of the 24 changes. But the changes are always made in the same order. If the graph is right after 12 of them, the mistake comes later. If it is wrong, it was before. Every test halves what is left.

<!-- walk:20-validate/bisect -->

**Walkthrough 20.1.** Four tests for 24 changes.

This is called **bisection**. It needs only one thing from the compiler, a switch that stops it after k steps. Our `trace` has had this switch since Chapter 4.

<!-- code:lib/debug.js#bisect -->
```js
// steps 1 to n are done in order. bad(k): is it wrong after k steps?
// It is right after 0 and wrong after n. Which step made it wrong?
function bisect(n, bad) {
  let good = 0, wrong = n, tries = 0;
  while (wrong - good > 1) {
    const k = Math.floor((good + wrong) / 2);
    tries++;
    if (bad(k)) wrong = k; else good = k;
  }
  return { step: wrong, tries };
}
```

For 24 changes four or five tests are enough, and for a million, twenty. The method does not care what the steps are. They can be changes by rules, passes, kernels that are replaced by plain ones, or the versions of the compiler from last year until today. `git bisect` does the latter. Two conditions must hold. The steps must always be the same ones in the same order, and once it is wrong it must stay wrong. For our rules both are true.

Change number 22 was made by this rule:

<!-- code:lib/faulty.js#rule -->
```js
// (x + c) filtered by W is x filtered by W, plus c times the sum of
// each filter. The compiler can compute the second part in advance
const past = tk.rules('past', Net).rule('add-past-conv')
  .match('y@conv(r@reshape(add(x, c@weight)), W@weight)')
  .when(({ c }) => size(c.value.shape) === 1)
  .to(({ y, r, x, c, W }, b) => b.add(
    b.conv(b.reshape(x, { shape: r.shape }), W,
      { stride: y.stride, pad: y.pad }),
    b.mul(b.weight({ value: sums(W.value) }), c)));
```

It looks convincing, and inside the picture it is right. At the edge it is wrong. There the filter reaches into the padding, which is 0 before the rule and after it. The original adds c only to the picture, but the new graph adds it for the whole filter. It is the mistake that §4.5 found in another network, by chance. Here it was found by a method.

> **Exercise.** An engine has 200 kernels, and one of them is wrong. You have plain, slow kernels that are certainly right. How many builds do you need to find it by bisection, without an interpreter? You should get 8. *Why?* 2 · 2 · 2 · 2 · 2 · 2 · 2 = 128 is not enough, and one more 2 is. In each build, the first part of the kernels is replaced by plain ones. This is useful on a GPU, where reading intermediate results is laborious.

## 20.4 The smallest graph that still fails

We know the kernel, or the rule. But if the mistake is in somebody else's compiler, that is not enough. Nobody likes to receive a whole network with the remark that something in it is wrong. What helps is a very small graph that shows the mistake. And for our own collection of tests, a small graph is better too.

So we cut. First the end of the graph is removed, as long as the rest still shows the mistake. Then the beginning is replaced by numbers, piece by piece: a value that was computed before becomes an input, with exactly the numbers that it had.

<!-- code:lib/debug.js#reduce -->
```js
// make a failing graph small. First cut off the end, as long as it
// still fails. Then replace the beginning by numbers
function reduce(fn, x, fails) {
  const values = I.interpret(fn, [x]), [input] = fn.params;
  const inner = fn.values().filter((v) => !v.is('weight') && !v.is('ret'));
  const whole = new Map([[input, x]]);
  const out = inner.find((v) => fails(cut(fn, v, whole)));
  let known = whole, tries = inner.indexOf(out) + 1;
  for (const v of inner.slice(0, inner.indexOf(out)).reverse()) {
    const more = used(fn, out, new Map([...known, [v, values.get(v)]]));
    tries++;
    if (fails(cut(fn, out, more))) known = more;
  }
  return { ...cut(fn, out, known), out, tries };
}
```

`fails` is a function that builds a piece and compares it. For the wrong kernel, 33 operations become a single one after 13 tests:

```text
fn piece(%x0: f32[1, 8, 32, 32]) {
  %2 = conv %x0, weight stride=1 pad=1      : f32[1, 8, 32, 32]
  ret %2
}
```

And for the wrong rule four remain, after 7 tests:

```text
fn piece(%x0: f32[1, 32, 32, 1]) {
  %2 = sub %x0, weight                      : f32[1, 32, 32, 1]
  %4 = div %2, weight                       : f32[1, 32, 32, 1]
  %5 = transpose %4 perm=[0,3,1,2]          : f32[1, 1, 32, 32]
  %7 = conv %5, weight stride=1 pad=2       : f32[1, 8, 32, 32]
  ret %7
}
```

There is no `add` and no `reshape` in it, although the rule looks for them. Other rules make them first: a subtraction becomes an addition of the negative number, a division a multiplication, and this transpose, which moves nothing, becomes a reshape. Only then does the wrong rule find its pattern. So none of the four operations can be left out.

NVIDIA's tool Polygraphy has the same command, `debug reduce`. It asks the user for a program that says whether a graph fails, and does the rest by itself ([Polygraphy](lab:demo?id=polyaccuracy)).

> **Careful.** While a graph is being made smaller, it may begin to fail for another reason, for instance because a shape is no longer supported. Then the result is a small graph for a different mistake. `fails` must look for the original one: not *is there an error?*, but *is the difference larger than the limit?*

## 20.5 Mistakes that come and go

There is a kind of mistake that only a compiler with a tuner can have. The engine is wrong on Monday, and after a new build on Tuesday it is right, although nothing was changed.

The reason is the clock. In §10.3 the choice for the same matrix product was repeated twenty times, and five different kernels won, because several are almost equally fast. If one of them has a mistake, the engine contains it only sometimes. Bisection does not help here, since the steps are not the same every time.

But chance can be made to work for us. We build many engines, and write down for each one which kernels were chosen and whether it is right. The culprit must be in every wrong engine, and in no right one.

<!-- code:lib/debug.js#suspects -->
```js
// a build is a list of choices. What do all bad ones have in common
// that no good one has?
function suspects(good, bad) {
  const [first, ...rest] = bad;
  return [...new Set(first)].filter((c) =>
    rest.every((b) => b.includes(c)) && !good.some((g) => g.includes(c)));
}
```

<!-- fig:20-validate/builds -->
```svg
<svg viewBox="0 0 600 232" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="56" y="16" class="b" font-size="10.5">convolution 1</text><text x="156" y="16" class="b" font-size="10.5">convolution 4</text><text x="256" y="16" class="b" font-size="10.5">matrix product 1</text><text x="356" y="16" class="b" font-size="10.5">matrix product 2</text><text x="470" y="16" class="b" font-size="10.5">result</text><text x="528" y="16" class="b" font-size="10.5">suspects</text><text x="38" y="34" class="mut" text-anchor="end">1</text><text x="56" y="34" class="mut" font-size="10.5">Q=6 D=8</text><text x="156" y="34" class="mut" font-size="10.5">Q=2 D=16</text><text x="256" y="34" class="mut" font-size="10.5">R=3 C=16</text><text x="356" y="34" class="mut" font-size="10.5">R=2 C=16, packed</text><text x="470" y="34" class="mut">right</text><text x="552" y="34" text-anchor="middle"></text><text x="38" y="51" class="mut" text-anchor="end">2</text><text x="56" y="51" class="mut" font-size="10.5">Q=6 D=8</text><text x="156" y="51" class="mut" font-size="10.5">Q=2 D=16</text><text x="256" y="51" class="mut" font-size="10.5">R=2 C=16, packed</text><text x="356" y="51" class="mut" font-size="10.5">R=3 C=16</text><text x="470" y="51" class="mut">right</text><text x="552" y="51" text-anchor="middle"></text><text x="38" y="68" class="mut" text-anchor="end">3</text><text x="56" y="68" font-size="10.5">Q=6 D=8</text><text x="156" y="68" font-size="10.5">Q=2 D=16</text><text x="256" y="68" font-size="10.5">R=2 C=16, packed</text><rect x="352" y="57" width="94" height="15" class="f-sel" stroke="none"/><text x="356" y="68" font-size="10.5">R=3 C=16, packed</text><text x="470" y="68" class="acc b">wrong</text><text x="552" y="68" text-anchor="middle">2</text><text x="38" y="85" class="mut" text-anchor="end">4</text><text x="56" y="85" class="mut" font-size="10.5">Q=6 D=8</text><text x="156" y="85" class="mut" font-size="10.5">Q=2 D=16</text><text x="256" y="85" class="mut" font-size="10.5">R=2 C=16</text><text x="356" y="85" class="mut" font-size="10.5">R=3 C=16</text><text x="470" y="85" class="mut">right</text><text x="552" y="85" text-anchor="middle">2</text><text x="38" y="102" class="mut" text-anchor="end">5</text><text x="56" y="102" font-size="10.5">Q=6 D=8</text><text x="156" y="102" font-size="10.5">Q=2 D=16</text><text x="256" y="102" font-size="10.5">R=2 C=16, packed</text><rect x="352" y="91" width="94" height="15" class="f-sel" stroke="none"/><text x="356" y="102" font-size="10.5">R=3 C=16, packed</text><text x="470" y="102" class="acc b">wrong</text><text x="552" y="102" text-anchor="middle">2</text><text x="38" y="119" class="mut" text-anchor="end">6</text><text x="56" y="119" class="mut" font-size="10.5">Q=6 D=8</text><text x="156" y="119" class="mut" font-size="10.5">Q=2 D=16</text><text x="256" y="119" class="mut" font-size="10.5">R=3 C=16</text><text x="356" y="119" class="mut" font-size="10.5">R=3 C=16</text><text x="470" y="119" class="mut">right</text><text x="552" y="119" text-anchor="middle">2</text><text x="38" y="136" class="mut" text-anchor="end">7</text><text x="56" y="136" class="mut" font-size="10.5">Q=2 D=16</text><text x="156" y="136" class="mut" font-size="10.5">Q=2 D=16</text><text x="256" y="136" class="mut" font-size="10.5">R=2 C=16, packed</text><text x="356" y="136" class="mut" font-size="10.5">R=3 C=16</text><text x="470" y="136" class="mut">right</text><text x="552" y="136" text-anchor="middle">2</text><text x="38" y="153" class="mut" text-anchor="end">8</text><text x="56" y="153" class="mut" font-size="10.5">Q=2 D=16</text><text x="156" y="153" class="mut" font-size="10.5">Q=2 D=16</text><text x="256" y="153" class="mut" font-size="10.5">R=2 C=16, packed</text><text x="356" y="153" class="mut" font-size="10.5">R=3 C=16</text><text x="470" y="153" class="mut">right</text><text x="552" y="153" text-anchor="middle">2</text><text x="38" y="170" class="mut" text-anchor="end">9</text><text x="56" y="170" class="mut" font-size="10.5">Q=2 D=16</text><text x="156" y="170" class="mut" font-size="10.5">Q=2 D=16</text><text x="256" y="170" class="mut" font-size="10.5">R=2 C=16</text><text x="356" y="170" class="mut" font-size="10.5">R=2 C=16</text><text x="470" y="170" class="mut">right</text><text x="552" y="170" text-anchor="middle">2</text><text x="38" y="187" class="mut" text-anchor="end">10</text><text x="56" y="187" class="mut" font-size="10.5">Q=6 D=8</text><text x="156" y="187" class="mut" font-size="10.5">Q=2 D=16</text><text x="256" y="187" class="mut" font-size="10.5">R=2 C=16</text><text x="356" y="187" class="mut" font-size="10.5">R=3 C=16</text><text x="470" y="187" class="mut">right</text><text x="552" y="187" text-anchor="middle">2</text><text x="38" y="204" class="mut" text-anchor="end">11</text><text x="56" y="204" font-size="10.5">Q=6 D=8</text><text x="156" y="204" font-size="10.5">Q=2 D=16</text><rect x="252" y="193" width="94" height="15" class="f-sel" stroke="none"/><text x="256" y="204" font-size="10.5">R=3 C=16, packed</text><text x="356" y="204" font-size="10.5">R=2 C=16</text><text x="470" y="204" class="acc b">wrong</text><text x="552" y="204" class="b" text-anchor="middle">1</text><text x="38" y="221" class="mut" text-anchor="end">12</text><text x="56" y="221" class="mut" font-size="10.5">Q=6 D=8</text><text x="156" y="221" class="mut" font-size="10.5">Q=2 D=16</text><text x="256" y="221" class="mut" font-size="10.5">R=2 C=16</text><text x="356" y="221" class="mut" font-size="10.5">R=3 C=16</text><text x="470" y="221" class="mut">right</text><text x="552" y="221" class="b" text-anchor="middle">1</text></svg>
```

**Figure 20.3.** Twelve builds with a clock that is off by a few percent. Colored field: the kernel with the mistake.

A build counts two things for each choice: that a kernel was used at all, and that it was used in this place. After the third build both are suspects. Either `R=3 C=16, packed` is wrong, or it is wrong only for matrix product 2. The builds 4 to 10 cannot tell the two apart. In build 11 the same kernel is chosen for matrix product 1, and the engine is wrong again. So it is the kernel, and not the place.

How many builds are needed is a matter of luck. The rarer the kernel, the longer one waits for the first wrong engine. Polygraphy does this too: `debug build` builds again and again and sorts the choices into good and bad ones ([Polygraphy](lab:demo?id=polyflaky)). The timing cache of §10.5 is useful here in another way. If it is kept with every engine, the wrong engine can be built again exactly as it was.

> **Try it.** In [Find the mistake](lab:play?id=hunt) a compiler contains one of eight mistakes, and you have the tools of this chapter. How many uses do you need?

## 20.6 So that it stays right

A mistake that has been found is worth something. The small graph goes into the collection of tests and is checked from now on after every change. This is a **regression test**: it makes sure that something that worked once does not stop working.

Over twenty chapters a number of checks have come together. Each finds something that the others miss.

| check | finds | since |
|---|---|---|
| verifier | graphs that break a rule of the IR | §3.8 |
| random networks against the interpreter | mistakes in rules and kernels | §3.7, §4.5 |
| every candidate of the tuner against the plain kernel | mistakes that a lucky build hides | here |
| destroying memory that is free | a plan that lets a block die too early | §14.7 |
| random orders of calls | missing events between streams | §16.8 |
| scores of a real network against another program | mistakes in the import, and misunderstandings of a format | §2.8 |
| old small graphs | mistakes that come back | here |

The third row is the answer to §20.5. A compiler that tests only the engines it builds tests only the winners. It must test all candidates.

Speed needs a guard as well. No test fails if a change makes an engine 20 % slower. So the time of a few engines is measured after every change and compared with the last one. The limit for an alarm must be larger than the noise of the clock. How large is that?

## 20.7 A fair comparison

I compared an engine with itself. Two copies of the same engine, the same picture, a hundred runs each. The ratio of the two times should be 1. This was repeated {{fair.tries}} times.

<!-- fig:20-validate/fair -->
```svg
<svg viewBox="0 0 650 212" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<line x1="200" y1="16" x2="200" y2="168" class="hair" stroke-width="1"/><text x="200" y="186" class="mut" text-anchor="middle" font-size="10">20 % faster</text><line x1="288.9" y1="16" x2="288.9" y2="168" class="hair" stroke-width="1"/><text x="288.9" y="186" class="mut" text-anchor="middle" font-size="10">10 % faster</text><line x1="377.8" y1="16" x2="377.8" y2="168" class="mut" stroke-width="1"/><text x="377.8" y="186" class="mut" text-anchor="middle" font-size="10">equal</text><line x1="466.7" y1="16" x2="466.7" y2="168" class="hair" stroke-width="1"/><text x="466.7" y="186" class="mut" text-anchor="middle" font-size="10">10 % slower</text><line x1="555.6" y1="16" x2="555.6" y2="168" class="hair" stroke-width="1"/><text x="555.6" y="186" class="mut" text-anchor="middle" font-size="10">20 % slower</text><rect x="333.3" y="16" width="88.9" height="152" class="f-fill" stroke="none"/><text x="186" y="39" text-anchor="end">first one, then the other</text><circle cx="375.8" cy="26" r="1.7" class="f-ink"/><circle cx="361.9" cy="41" r="1.7" class="f-ink"/><circle cx="200" cy="37" r="1.7" class="f-acc"/><circle cx="394.7" cy="33" r="1.7" class="f-ink"/><circle cx="375.4" cy="29" r="1.7" class="f-ink"/><circle cx="476.3" cy="44" r="1.7" class="f-acc"/><circle cx="364.8" cy="40" r="1.7" class="f-ink"/><circle cx="323.5" cy="36" r="1.7" class="f-acc"/><circle cx="368.8" cy="32" r="1.7" class="f-ink"/><circle cx="339.9" cy="28" r="1.7" class="f-ink"/><circle cx="404.1" cy="43" r="1.7" class="f-ink"/><circle cx="417.7" cy="39" r="1.7" class="f-ink"/><circle cx="388.3" cy="35" r="1.7" class="f-ink"/><circle cx="371.5" cy="31" r="1.7" class="f-ink"/><circle cx="436.7" cy="27" r="1.7" class="f-acc"/><circle cx="313.6" cy="42" r="1.7" class="f-acc"/><circle cx="427.7" cy="38" r="1.7" class="f-acc"/><circle cx="382.3" cy="34" r="1.7" class="f-ink"/><circle cx="424.7" cy="30" r="1.7" class="f-acc"/><circle cx="429.7" cy="26" r="1.7" class="f-acc"/><circle cx="367.1" cy="41" r="1.7" class="f-ink"/><circle cx="427.8" cy="37" r="1.7" class="f-acc"/><circle cx="377.4" cy="33" r="1.7" class="f-ink"/><circle cx="350.2" cy="29" r="1.7" class="f-ink"/><circle cx="360.1" cy="44" r="1.7" class="f-ink"/><circle cx="348.3" cy="40" r="1.7" class="f-ink"/><circle cx="366.6" cy="36" r="1.7" class="f-ink"/><circle cx="379" cy="32" r="1.7" class="f-ink"/><circle cx="404.6" cy="28" r="1.7" class="f-ink"/><circle cx="333.8" cy="43" r="1.7" class="f-ink"/><circle cx="351.3" cy="39" r="1.7" class="f-ink"/><circle cx="414.1" cy="35" r="1.7" class="f-ink"/><circle cx="400.3" cy="31" r="1.7" class="f-ink"/><circle cx="410.5" cy="27" r="1.7" class="f-ink"/><circle cx="383.7" cy="42" r="1.7" class="f-ink"/><circle cx="383.6" cy="38" r="1.7" class="f-ink"/><circle cx="403" cy="34" r="1.7" class="f-ink"/><circle cx="232.1" cy="30" r="1.7" class="f-acc"/><circle cx="272.3" cy="26" r="1.7" class="f-acc"/><circle cx="476.4" cy="41" r="1.7" class="f-acc"/><circle cx="387.6" cy="37" r="1.7" class="f-ink"/><circle cx="364.5" cy="33" r="1.7" class="f-ink"/><circle cx="295" cy="29" r="1.7" class="f-acc"/><circle cx="469.9" cy="44" r="1.7" class="f-acc"/><circle cx="440.3" cy="40" r="1.7" class="f-acc"/><circle cx="378.6" cy="36" r="1.7" class="f-ink"/><circle cx="348.5" cy="32" r="1.7" class="f-ink"/><circle cx="381.2" cy="28" r="1.7" class="f-ink"/><circle cx="376.6" cy="43" r="1.7" class="f-ink"/><circle cx="376.1" cy="39" r="1.7" class="f-ink"/><circle cx="383.8" cy="35" r="1.7" class="f-ink"/><circle cx="496.8" cy="31" r="1.7" class="f-acc"/><circle cx="381.2" cy="27" r="1.7" class="f-ink"/><circle cx="375.6" cy="42" r="1.7" class="f-ink"/><circle cx="463.9" cy="38" r="1.7" class="f-acc"/><circle cx="254.5" cy="34" r="1.7" class="f-acc"/><circle cx="380.4" cy="30" r="1.7" class="f-ink"/><circle cx="365.4" cy="26" r="1.7" class="f-ink"/><circle cx="379.6" cy="41" r="1.7" class="f-ink"/><circle cx="390.1" cy="37" r="1.7" class="f-ink"/><circle cx="406.3" cy="33" r="1.7" class="f-ink"/><circle cx="359.5" cy="29" r="1.7" class="f-ink"/><circle cx="393.7" cy="44" r="1.7" class="f-ink"/><circle cx="426.8" cy="40" r="1.7" class="f-acc"/><circle cx="445.5" cy="36" r="1.7" class="f-acc"/><circle cx="394.4" cy="32" r="1.7" class="f-ink"/><circle cx="308.5" cy="28" r="1.7" class="f-acc"/><circle cx="385.2" cy="43" r="1.7" class="f-ink"/><circle cx="343.5" cy="39" r="1.7" class="f-ink"/><circle cx="390.2" cy="35" r="1.7" class="f-ink"/><circle cx="351.4" cy="31" r="1.7" class="f-ink"/><circle cx="459.1" cy="27" r="1.7" class="f-acc"/><circle cx="372.7" cy="42" r="1.7" class="f-ink"/><circle cx="422.3" cy="38" r="1.7" class="f-acc"/><circle cx="363.4" cy="34" r="1.7" class="f-ink"/><circle cx="362.4" cy="30" r="1.7" class="f-ink"/><circle cx="247.6" cy="26" r="1.7" class="f-acc"/><circle cx="418" cy="41" r="1.7" class="f-ink"/><circle cx="423.8" cy="37" r="1.7" class="f-acc"/><circle cx="335.1" cy="33" r="1.7" class="f-ink"/><text x="186" y="77" text-anchor="end">taking turns</text><circle cx="419.9" cy="64" r="1.7" class="f-ink"/><circle cx="436.4" cy="79" r="1.7" class="f-acc"/><circle cx="361.3" cy="75" r="1.7" class="f-ink"/><circle cx="408.3" cy="71" r="1.7" class="f-ink"/><circle cx="392.9" cy="67" r="1.7" class="f-ink"/><circle cx="379.1" cy="82" r="1.7" class="f-ink"/><circle cx="380.4" cy="78" r="1.7" class="f-ink"/><circle cx="384.6" cy="74" r="1.7" class="f-ink"/><circle cx="324.3" cy="70" r="1.7" class="f-acc"/><circle cx="283.3" cy="66" r="1.7" class="f-acc"/><circle cx="305.4" cy="81" r="1.7" class="f-acc"/><circle cx="454.9" cy="77" r="1.7" class="f-acc"/><circle cx="406.8" cy="73" r="1.7" class="f-ink"/><circle cx="452.8" cy="69" r="1.7" class="f-acc"/><circle cx="380.4" cy="65" r="1.7" class="f-ink"/><circle cx="342" cy="80" r="1.7" class="f-ink"/><circle cx="426.9" cy="76" r="1.7" class="f-acc"/><circle cx="443.2" cy="72" r="1.7" class="f-acc"/><circle cx="333.4" cy="68" r="1.7" class="f-ink"/><circle cx="392.4" cy="64" r="1.7" class="f-ink"/><circle cx="340.6" cy="79" r="1.7" class="f-ink"/><circle cx="345.5" cy="75" r="1.7" class="f-ink"/><circle cx="385.5" cy="71" r="1.7" class="f-ink"/><circle cx="475.2" cy="67" r="1.7" class="f-acc"/><circle cx="372.7" cy="82" r="1.7" class="f-ink"/><circle cx="396.1" cy="78" r="1.7" class="f-ink"/><circle cx="253.2" cy="74" r="1.7" class="f-acc"/><circle cx="295.3" cy="70" r="1.7" class="f-acc"/><circle cx="406.8" cy="66" r="1.7" class="f-ink"/><circle cx="388.2" cy="81" r="1.7" class="f-ink"/><circle cx="234.7" cy="77" r="1.7" class="f-acc"/><circle cx="516.2" cy="73" r="1.7" class="f-acc"/><circle cx="345.1" cy="69" r="1.7" class="f-ink"/><circle cx="358.5" cy="65" r="1.7" class="f-ink"/><circle cx="322.3" cy="80" r="1.7" class="f-acc"/><circle cx="406.7" cy="76" r="1.7" class="f-ink"/><circle cx="497.9" cy="72" r="1.7" class="f-acc"/><circle cx="392.4" cy="68" r="1.7" class="f-ink"/><circle cx="380.2" cy="64" r="1.7" class="f-ink"/><circle cx="394.4" cy="79" r="1.7" class="f-ink"/><circle cx="381.9" cy="75" r="1.7" class="f-ink"/><circle cx="369.2" cy="71" r="1.7" class="f-ink"/><circle cx="420.8" cy="67" r="1.7" class="f-ink"/><circle cx="353.8" cy="82" r="1.7" class="f-ink"/><circle cx="381.2" cy="78" r="1.7" class="f-ink"/><circle cx="362.7" cy="74" r="1.7" class="f-ink"/><circle cx="376.5" cy="70" r="1.7" class="f-ink"/><circle cx="337" cy="66" r="1.7" class="f-ink"/><circle cx="427.5" cy="81" r="1.7" class="f-acc"/><circle cx="350.6" cy="77" r="1.7" class="f-ink"/><circle cx="343" cy="73" r="1.7" class="f-ink"/><circle cx="386.8" cy="69" r="1.7" class="f-ink"/><circle cx="521.6" cy="65" r="1.7" class="f-acc"/><circle cx="355.2" cy="80" r="1.7" class="f-ink"/><circle cx="413.6" cy="76" r="1.7" class="f-ink"/><circle cx="376" cy="72" r="1.7" class="f-ink"/><circle cx="389" cy="68" r="1.7" class="f-ink"/><circle cx="471.7" cy="64" r="1.7" class="f-acc"/><circle cx="370.1" cy="79" r="1.7" class="f-ink"/><circle cx="342.6" cy="75" r="1.7" class="f-ink"/><circle cx="352.4" cy="71" r="1.7" class="f-ink"/><circle cx="279.2" cy="67" r="1.7" class="f-acc"/><circle cx="468.2" cy="82" r="1.7" class="f-acc"/><circle cx="331.6" cy="78" r="1.7" class="f-acc"/><circle cx="276.6" cy="74" r="1.7" class="f-acc"/><circle cx="319.2" cy="70" r="1.7" class="f-acc"/><circle cx="449.2" cy="66" r="1.7" class="f-acc"/><circle cx="552.8" cy="81" r="1.7" class="f-acc"/><circle cx="457.7" cy="77" r="1.7" class="f-acc"/><circle cx="337.2" cy="73" r="1.7" class="f-ink"/><circle cx="560.8" cy="69" r="1.7" class="f-acc"/><circle cx="411.8" cy="65" r="1.7" class="f-ink"/><circle cx="405.8" cy="80" r="1.7" class="f-ink"/><circle cx="257.5" cy="76" r="1.7" class="f-acc"/><circle cx="390.8" cy="72" r="1.7" class="f-ink"/><circle cx="383.5" cy="68" r="1.7" class="f-ink"/><circle cx="372.7" cy="64" r="1.7" class="f-ink"/><circle cx="333.5" cy="79" r="1.7" class="f-ink"/><circle cx="342.4" cy="75" r="1.7" class="f-ink"/><circle cx="397.1" cy="71" r="1.7" class="f-ink"/><text x="186" y="115" text-anchor="end">taking turns, the best of 20</text><circle cx="387.6" cy="102" r="1.7" class="f-ink"/><circle cx="380.3" cy="117" r="1.7" class="f-ink"/><circle cx="412" cy="113" r="1.7" class="f-ink"/><circle cx="308.7" cy="109" r="1.7" class="f-acc"/><circle cx="380.6" cy="105" r="1.7" class="f-ink"/><circle cx="357.2" cy="120" r="1.7" class="f-ink"/><circle cx="474.3" cy="116" r="1.7" class="f-acc"/><circle cx="369.1" cy="112" r="1.7" class="f-ink"/><circle cx="327.4" cy="108" r="1.7" class="f-acc"/><circle cx="427.5" cy="104" r="1.7" class="f-acc"/><circle cx="440.1" cy="119" r="1.7" class="f-acc"/><circle cx="430.3" cy="115" r="1.7" class="f-acc"/><circle cx="407.4" cy="111" r="1.7" class="f-ink"/><circle cx="461" cy="107" r="1.7" class="f-acc"/><circle cx="368.6" cy="103" r="1.7" class="f-ink"/><circle cx="594.8" cy="118" r="1.7" class="f-acc"/><circle cx="310.4" cy="114" r="1.7" class="f-acc"/><circle cx="332.3" cy="110" r="1.7" class="f-acc"/><circle cx="275.4" cy="106" r="1.7" class="f-acc"/><circle cx="405.3" cy="102" r="1.7" class="f-ink"/><circle cx="353.7" cy="117" r="1.7" class="f-ink"/><circle cx="395.6" cy="113" r="1.7" class="f-ink"/><circle cx="356.9" cy="109" r="1.7" class="f-ink"/><circle cx="352.2" cy="105" r="1.7" class="f-ink"/><circle cx="346.7" cy="120" r="1.7" class="f-ink"/><circle cx="422.6" cy="116" r="1.7" class="f-acc"/><circle cx="375.4" cy="112" r="1.7" class="f-ink"/><circle cx="407.9" cy="108" r="1.7" class="f-ink"/><circle cx="361" cy="104" r="1.7" class="f-ink"/><circle cx="409.9" cy="119" r="1.7" class="f-ink"/><circle cx="378" cy="115" r="1.7" class="f-ink"/><circle cx="407.8" cy="111" r="1.7" class="f-ink"/><circle cx="317.4" cy="107" r="1.7" class="f-acc"/><circle cx="347.1" cy="103" r="1.7" class="f-ink"/><circle cx="451.8" cy="118" r="1.7" class="f-acc"/><circle cx="200" cy="114" r="1.7" class="f-acc"/><circle cx="400.9" cy="110" r="1.7" class="f-ink"/><circle cx="397.2" cy="106" r="1.7" class="f-ink"/><circle cx="428.8" cy="102" r="1.7" class="f-acc"/><circle cx="348.1" cy="117" r="1.7" class="f-ink"/><circle cx="497.1" cy="113" r="1.7" class="f-acc"/><circle cx="325" cy="109" r="1.7" class="f-acc"/><circle cx="348.5" cy="105" r="1.7" class="f-ink"/><circle cx="319.8" cy="120" r="1.7" class="f-acc"/><circle cx="411.9" cy="116" r="1.7" class="f-ink"/><circle cx="510.2" cy="112" r="1.7" class="f-acc"/><circle cx="381.9" cy="108" r="1.7" class="f-ink"/><circle cx="363.7" cy="104" r="1.7" class="f-ink"/><circle cx="247.9" cy="119" r="1.7" class="f-acc"/><circle cx="407.4" cy="115" r="1.7" class="f-ink"/><circle cx="366.6" cy="111" r="1.7" class="f-ink"/><circle cx="342.7" cy="107" r="1.7" class="f-ink"/><circle cx="430.9" cy="103" r="1.7" class="f-acc"/><circle cx="407.2" cy="118" r="1.7" class="f-ink"/><circle cx="322.6" cy="114" r="1.7" class="f-acc"/><circle cx="441.7" cy="110" r="1.7" class="f-acc"/><circle cx="370.1" cy="106" r="1.7" class="f-ink"/><circle cx="337.4" cy="102" r="1.7" class="f-ink"/><circle cx="364.9" cy="117" r="1.7" class="f-ink"/><circle cx="358.3" cy="113" r="1.7" class="f-ink"/><circle cx="480.3" cy="109" r="1.7" class="f-acc"/><circle cx="303.5" cy="105" r="1.7" class="f-acc"/><circle cx="412.2" cy="120" r="1.7" class="f-ink"/><circle cx="358.6" cy="116" r="1.7" class="f-ink"/><circle cx="359.6" cy="112" r="1.7" class="f-ink"/><circle cx="600" cy="108" r="1.7" class="f-acc"/><circle cx="329.5" cy="104" r="1.7" class="f-acc"/><circle cx="286.1" cy="119" r="1.7" class="f-acc"/><circle cx="200" cy="115" r="1.7" class="f-acc"/><circle cx="351.5" cy="111" r="1.7" class="f-ink"/><circle cx="451.6" cy="107" r="1.7" class="f-acc"/><circle cx="444.4" cy="103" r="1.7" class="f-acc"/><circle cx="328.9" cy="118" r="1.7" class="f-acc"/><circle cx="319.1" cy="114" r="1.7" class="f-acc"/><circle cx="353.9" cy="110" r="1.7" class="f-ink"/><circle cx="300.1" cy="106" r="1.7" class="f-acc"/><circle cx="430.3" cy="102" r="1.7" class="f-acc"/><circle cx="423.2" cy="117" r="1.7" class="f-acc"/><circle cx="505.5" cy="113" r="1.7" class="f-acc"/><circle cx="450.8" cy="109" r="1.7" class="f-acc"/><text x="186" y="153" class="b" text-anchor="end">with a gauge, the best</text><circle cx="378.7" cy="140" r="1.7" class="f-ink"/><circle cx="365.2" cy="155" r="1.7" class="f-ink"/><circle cx="374.7" cy="151" r="1.7" class="f-ink"/><circle cx="396.3" cy="147" r="1.7" class="f-ink"/><circle cx="402.2" cy="143" r="1.7" class="f-ink"/><circle cx="389" cy="158" r="1.7" class="f-ink"/><circle cx="374.7" cy="154" r="1.7" class="f-ink"/><circle cx="384.9" cy="150" r="1.7" class="f-ink"/><circle cx="362.9" cy="146" r="1.7" class="f-ink"/><circle cx="383.7" cy="142" r="1.7" class="f-ink"/><circle cx="389.7" cy="157" r="1.7" class="f-ink"/><circle cx="384.1" cy="153" r="1.7" class="f-ink"/><circle cx="373.8" cy="149" r="1.7" class="f-ink"/><circle cx="370.2" cy="145" r="1.7" class="f-ink"/><circle cx="390" cy="141" r="1.7" class="f-ink"/><circle cx="390.4" cy="156" r="1.7" class="f-ink"/><circle cx="402.2" cy="152" r="1.7" class="f-ink"/><circle cx="379.9" cy="148" r="1.7" class="f-ink"/><circle cx="373.2" cy="144" r="1.7" class="f-ink"/><circle cx="397.8" cy="140" r="1.7" class="f-ink"/><circle cx="358.5" cy="155" r="1.7" class="f-ink"/><circle cx="387.8" cy="151" r="1.7" class="f-ink"/><circle cx="425.7" cy="147" r="1.7" class="f-acc"/><circle cx="379.1" cy="143" r="1.7" class="f-ink"/><circle cx="383.4" cy="158" r="1.7" class="f-ink"/><circle cx="381" cy="154" r="1.7" class="f-ink"/><circle cx="392.5" cy="150" r="1.7" class="f-ink"/><circle cx="389.4" cy="146" r="1.7" class="f-ink"/><circle cx="381.3" cy="142" r="1.7" class="f-ink"/><circle cx="398.7" cy="157" r="1.7" class="f-ink"/><circle cx="377.4" cy="153" r="1.7" class="f-ink"/><circle cx="358.9" cy="149" r="1.7" class="f-ink"/><circle cx="368.9" cy="145" r="1.7" class="f-ink"/><circle cx="392.9" cy="141" r="1.7" class="f-ink"/><circle cx="360.8" cy="156" r="1.7" class="f-ink"/><circle cx="371.5" cy="152" r="1.7" class="f-ink"/><circle cx="359.3" cy="148" r="1.7" class="f-ink"/><circle cx="380.6" cy="144" r="1.7" class="f-ink"/><circle cx="377" cy="140" r="1.7" class="f-ink"/><circle cx="376.4" cy="155" r="1.7" class="f-ink"/><circle cx="383.7" cy="151" r="1.7" class="f-ink"/><circle cx="381.1" cy="147" r="1.7" class="f-ink"/><circle cx="383" cy="143" r="1.7" class="f-ink"/><circle cx="403.6" cy="158" r="1.7" class="f-ink"/><circle cx="388" cy="154" r="1.7" class="f-ink"/><circle cx="383.1" cy="150" r="1.7" class="f-ink"/><circle cx="371.8" cy="146" r="1.7" class="f-ink"/><circle cx="368.3" cy="142" r="1.7" class="f-ink"/><circle cx="389.2" cy="157" r="1.7" class="f-ink"/><circle cx="374.8" cy="153" r="1.7" class="f-ink"/><circle cx="366.7" cy="149" r="1.7" class="f-ink"/><circle cx="375.3" cy="145" r="1.7" class="f-ink"/><circle cx="373.6" cy="141" r="1.7" class="f-ink"/><circle cx="401.8" cy="156" r="1.7" class="f-ink"/><circle cx="381.2" cy="152" r="1.7" class="f-ink"/><circle cx="381.5" cy="148" r="1.7" class="f-ink"/><circle cx="380.1" cy="144" r="1.7" class="f-ink"/><circle cx="381.6" cy="140" r="1.7" class="f-ink"/><circle cx="200" cy="155" r="1.7" class="f-acc"/><circle cx="600" cy="151" r="1.7" class="f-acc"/><circle cx="600" cy="147" r="1.7" class="f-acc"/><circle cx="376.5" cy="143" r="1.7" class="f-ink"/><circle cx="379.9" cy="158" r="1.7" class="f-ink"/><circle cx="371.1" cy="154" r="1.7" class="f-ink"/><circle cx="340.9" cy="150" r="1.7" class="f-ink"/><circle cx="409.1" cy="146" r="1.7" class="f-ink"/><circle cx="372.3" cy="142" r="1.7" class="f-ink"/><circle cx="376.1" cy="157" r="1.7" class="f-ink"/><circle cx="397.2" cy="153" r="1.7" class="f-ink"/><circle cx="368.4" cy="149" r="1.7" class="f-ink"/><circle cx="370.5" cy="145" r="1.7" class="f-ink"/><circle cx="387.6" cy="141" r="1.7" class="f-ink"/><circle cx="377.7" cy="156" r="1.7" class="f-ink"/><circle cx="371.2" cy="152" r="1.7" class="f-ink"/><circle cx="413.2" cy="148" r="1.7" class="f-ink"/><circle cx="385" cy="144" r="1.7" class="f-ink"/><circle cx="375.5" cy="140" r="1.7" class="f-ink"/><circle cx="387.4" cy="155" r="1.7" class="f-ink"/><circle cx="380.1" cy="151" r="1.7" class="f-ink"/><circle cx="389.1" cy="147" r="1.7" class="f-ink"/></svg>
```

**Figure 20.4.** An engine against itself. Every dot is one comparison. Red: more than 5 % away from the truth.

If the first copy runs a hundred times and then the second, {{pct(fair.facts.after.off)}} of the comparisons are wrong by more than 5 %. An article could report an improvement from such numbers, and there is none. On this machine the clock drifts, and other programs disturb. Taking turns does not help much here, and the best of twenty short measurements does not either. What helps is the method of this book since Chapter 6. A fixed loop, the gauge, runs before and after each sample. If the gauge is slow, the sample does not count. Then only {{pct(fair.facts.gauge.off)}} are off by more than 5 %.

On a quiet machine all of these would be better. But one has to know it, and one finds out by comparing something with itself. It costs a minute, and it is the most honest number in any report.

Machines have more tricks. In a famous study the authors showed that a program can become several percent faster or slower merely because its files were linked in another order, or because an environment variable was longer. Both move things in memory. They looked at 133 papers, and none had taken care of it ([Mytkowicz and others](lab:demo?id=wrongdata)).

The clock is only half of it. The other half is whether the same thing is being measured at all. Another paper with a good title collects what goes wrong in comparisons ([Raasveldt and others](lab:demo?id=fairbench)). For engines, its list comes down to the following questions.

- **Do both do the same work?** The same network, the same input, the same accuracy. Does the time include copying the input? Are the results right? A wrong engine can be very fast.
- **Do both have the same means?** The same number of threads, the same kind of numbers, the same size of batch.
- **Was the other one set up as well as your own?** You know all switches of your engine. Of the other you have read the first page of the manual.
- **Was the first run treated separately?** The first run of our own engine is about {{n(fair.cold, 0)}} times as slow as the later ones, and right after the start of the program it was eight times (§15.3). For PyTorch's compiler it takes seconds.
- **Is one number enough?** §1.3 showed how a median and a p99 differ, and §16.1 that both depend on the load.
- **Could somebody else repeat it?** Machine, versions, programs and inputs belong to the result.

> **Try it.** With [this sketch](lab:sketch?id=20-validate/fair) you can compare two programs on a restless machine. Program B is 3 % faster. How many runs do you need until the comparison says so reliably?

## 20.8 The report

Here are the four networks of the book, each in four programs, on one core of the same processor. All four do the same work with 32-bit numbers, and all give the same number of right answers.

<!-- fig:20-validate/report -->
```svg
<svg viewBox="0 0 650 306" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<line x1="150" y1="14" x2="150" y2="278" class="hair" stroke-width="1"/><text x="150" y="296" class="mut" text-anchor="middle" font-size="10">0.1 µs</text><line x1="245.5" y1="14" x2="245.5" y2="278" class="hair" stroke-width="1"/><text x="245.5" y="296" class="mut" text-anchor="middle" font-size="10">1 µs</text><line x1="340.9" y1="14" x2="340.9" y2="278" class="hair" stroke-width="1"/><text x="340.9" y="296" class="mut" text-anchor="middle" font-size="10">10 µs</text><line x1="436.4" y1="14" x2="436.4" y2="278" class="hair" stroke-width="1"/><text x="436.4" y="296" class="mut" text-anchor="middle" font-size="10">100 µs</text><line x1="531.8" y1="14" x2="531.8" y2="278" class="hair" stroke-width="1"/><text x="531.8" y="296" class="mut" text-anchor="middle" font-size="10">1 ms</text><text x="138" y="52" class="b" text-anchor="end" font-size="10.5">digits (Chapter 1)</text><rect x="150" y="20" width="48.4" height="11" class="f-acc" stroke="currentColor" stroke-width="0.6"/><text x="203.4" y="29.5" font-size="9.5">0.3 µs</text><text x="246.4" y="29.5" class="mut" font-size="9.5">our engine</text><rect x="150" y="33.5" width="161.6" height="11" class="f-ink" stroke="currentColor" stroke-width="0.6"/><text x="316.6" y="43" font-size="9.5">4.9 µs</text><text x="359.6" y="43" class="mut" font-size="9.5">ONNX Runtime</text><rect x="150" y="47" width="209" height="11" class="f-fill2" stroke="currentColor" stroke-width="0.6"/><text x="364" y="56.5" font-size="9.5">15 µs</text><text x="407" y="56.5" class="mut" font-size="9.5">torch.compile</text><rect x="150" y="60.5" width="171" height="11" class="f-paper" stroke="currentColor" stroke-width="0.6"/><text x="326" y="70" font-size="9.5">6.2 µs</text><text x="369" y="70" class="mut" font-size="9.5">PyTorch</text><text x="138" y="118" class="b" text-anchor="end" font-size="10.5">pictures (Chapter 4)</text><rect x="150" y="86" width="304.1" height="11" class="f-acc" stroke="currentColor" stroke-width="0.6"/><text x="459.1" y="95.5" font-size="9.5">153 µs</text><rect x="150" y="99.5" width="319.6" height="11" class="f-ink" stroke="currentColor" stroke-width="0.6"/><text x="474.6" y="109" font-size="9.5">223 µs</text><rect x="150" y="113" width="366.9" height="11" class="f-fill2" stroke="currentColor" stroke-width="0.6"/><text x="521.9" y="122.5" font-size="9.5">697 µs</text><rect x="150" y="126.5" width="368.6" height="11" class="f-paper" stroke="currentColor" stroke-width="0.6"/><text x="523.6" y="136" font-size="9.5">728 µs</text><text x="138" y="184" class="b" text-anchor="end" font-size="10.5">noisy digits (Chapter 18)</text><rect x="150" y="152" width="301.5" height="11" class="f-acc" stroke="currentColor" stroke-width="0.6"/><text x="456.5" y="161.5" font-size="9.5">144 µs</text><text x="155" y="175" class="mut" font-size="9.5">ONNX Runtime: cannot load it</text><rect x="150" y="179" width="362.5" height="11" class="f-fill2" stroke="currentColor" stroke-width="0.6"/><text x="517.5" y="188.5" font-size="9.5">627 µs</text><rect x="150" y="192.5" width="375.3" height="11" class="f-paper" stroke="currentColor" stroke-width="0.6"/><text x="530.3" y="202" font-size="9.5">855 µs</text><text x="138" y="250" class="b" text-anchor="end" font-size="10.5">text, 128 characters</text><rect x="150" y="218" width="397.8" height="11" class="f-acc" stroke="currentColor" stroke-width="0.6"/><text x="552.8" y="227.5" font-size="9.5">1471 µs</text><rect x="150" y="231.5" width="404" height="11" class="f-ink" stroke="currentColor" stroke-width="0.6"/><text x="559" y="241" font-size="9.5">1710 µs</text><rect x="150" y="245" width="389.1" height="11" class="f-fill2" stroke="currentColor" stroke-width="0.6"/><text x="544.1" y="254.5" font-size="9.5">1191 µs</text><rect x="150" y="258.5" width="400.2" height="11" class="f-paper" stroke="currentColor" stroke-width="0.6"/><text x="555.2" y="268" font-size="9.5">1556 µs</text></svg>
```

**Figure 20.5.** One request. The axis is logarithmic. The numbers for PyTorch and ONNX Runtime with the digit network are those of Chapter 1.

| network | our engine | ONNX Runtime | torch.compile | PyTorch |
|---|---:|---:|---:|---:|
| digits, 2,410 weights | {{us(report.nets.digits.minirt.us, 1)}} | {{us(report.nets.digits.ort.us, 1)}} | {{us(report.nets.digits.compiled.us, 0)}} | {{us(report.nets.digits.eager.us, 1)}} |
| pictures, 9,116 weights | {{us(report.nets.pictures.minirt.us, 0)}} | {{us(report.nets.pictures.ort.us, 0)}} | {{us(report.nets.pictures.compiled.us, 0)}} | {{us(report.nets.pictures.eager.us, 0)}} |
| noisy digits, 8,882 weights | {{us(report.nets.mine.minirt.us, 0)}} | cannot load it | {{us(report.nets.mine.compiled.us, 0)}} | {{us(report.nets.mine.eager.us, 0)}} |
| text, 128 characters, 114,176 weights | {{ms(report.nets.text.minirt.us / 1000, 2)}} | {{ms(report.nets.text.ort.us / 1000, 2)}} | {{ms(report.nets.text.compiled.us / 1000, 2)}} | {{ms(report.nets.text.eager.us / 1000, 2)}} |

ONNX Runtime {{report.ort}}, PyTorch {{report.torch.split('+')[0]}}, one thread each. For our engines: WebAssembly in Node.

Before you are pleased, apply the questions of the last section.

*The networks are ours.* They are tiny, and we have worked on the second one for ten chapters. In the first row, the arithmetic takes a few hundred nanoseconds. Everything else is overhead, which grows with the number of calls and not with the size of the network. In this discipline a small engine beats a large one easily. torch.compile is even slower than PyTorch itself there, because it checks its guards at every call (§18.9), and there is hardly any work with which it could earn that back.

*The larger the matrices, the smaller our lead.* For the text network it has gone. torch.compile is faster than we are. And for a product of two matrices with 512 × 512 numbers, PyTorch computes about {{n(report.native.torch512, 0)}} GFLOP/s on this core and our best kernel less than 30.

*ONNX Runtime was started as the manual says.* It has switches that I have not tried. And it was built for hundreds of operators, dozens of processors, and networks that nobody has seen before. Our engine knows eleven operators, and a few more that we have added since.

*What is missing in this table is TensorRT.* This book was written on a machine without an NVIDIA GPU, so every statement about it comes from the documentation. A survey of 2026 has measured PyTorch's compiler on a GPU. It found speedups of up to 8 for networks that can be fused well and little for others, and that it can take thousands of requests until the time for compiling has been earned back ([Wen and others](lab:demo?id=dlsurvey)).

What can one say, then? That the methods of this book are real. Knowing everything beforehand, fusing, choosing kernels by the clock and planning the memory lead to an engine that is in the same range as programs on which many people have worked for years, and far ahead where overhead dominates. It does not show that our engine is better.

## 20.9 A server

The report measures one request at a time. But an engine is built for a server with many clients, and Chapters 14 to 16 have made all parts of one: an arena for each context, a file, a runtime that shares the weights, and a queue. They have never worked together. So let us end with a server.

It loads the engine file of the picture network once, into memory that all threads can see. Each thread gets a context. There is one queue for all, and it is a single number, the number of the next request that nobody has taken:

<!-- code:lib/server.js#thread -->
```js
// what every thread does. at[i]: when request i comes. next: the number
// of the next request that nobody has taken. done[i]: when i is answered
function thread(context, { at, next, done, picture, answer, now }) {
  for (;;) {
    const i = Atomics.add(next, 0, 1);      // take a number
    if (i >= at.length) return;
    while (now() < at[i]);                  // it has not come yet
    const scores = context.run(picture(i));
    answer[i] = scores.indexOf(Math.max(...scores));
    done[i] = now();
  }
}
```

`Atomics.add` adds 1 and returns the old value, and no other thread can come in between. So every request is taken exactly once. (The waiting loop keeps a core busy while there is nothing to do. A real server would let the thread sleep.) There are no batches, because on this processor they would save nothing (§17.7).

The requests come at random times, as in §16.1, {{n(server.n, 0)}} for each point of the figure. After each run the answers are compared with those of a single engine. They were all equal.

<!-- fig:20-validate/server -->
```svg
<svg viewBox="0 0 640 254" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<line x1="64" y1="214" x2="564" y2="214" class="hair" stroke-width="1"/><text x="56" y="218" class="mut" text-anchor="end">0.1 ms</text><line x1="64" y1="134" x2="564" y2="134" class="mut" stroke-width="1" stroke-dasharray="4 3"/><text x="56" y="138" class="mut" text-anchor="end">1 ms</text><line x1="64" y1="54.1" x2="564" y2="54.1" class="hair" stroke-width="1"/><text x="56" y="58.1" class="mut" text-anchor="end">10 ms</text><text x="64" y="231" class="mut" text-anchor="middle">0</text><text x="144" y="231" class="mut" text-anchor="middle">2,000</text><text x="224" y="231" class="mut" text-anchor="middle">4,000</text><text x="304" y="231" class="mut" text-anchor="middle">6,000</text><text x="384" y="231" class="mut" text-anchor="middle">8,000</text><text x="464" y="231" class="mut" text-anchor="middle">10,000</text><text x="544" y="231" class="mut" text-anchor="middle">12,000</text><path d="M104,140.3 L124,139.9 L144,119.8 L164,106.2 L184,77 L204,54 L224,45.4 L244,39.5 L264,30" class="ink" stroke-width="2" fill="none" /><circle cx="104" cy="140.3" r="2.6" class="f-ink"/><circle cx="124" cy="139.9" r="2.6" class="f-ink"/><circle cx="144" cy="119.8" r="2.6" class="f-ink"/><circle cx="164" cy="106.2" r="2.6" class="f-ink"/><circle cx="184" cy="77" r="2.6" class="f-ink"/><circle cx="204" cy="54" r="2.6" class="f-ink"/><circle cx="224" cy="45.4" r="2.6" class="f-ink"/><circle cx="244" cy="39.5" r="2.6" class="f-ink"/><path d="M84,177.7 L94,176.8 L104,174.6 L114,170.6 L124,168 L134,165.8 L144,163.9 L154,160.7 L164,158.2 L174,155.7 L184,152.7 L194,149.6 L204,146.7 L214,143.5 L224,139.9 L234,136.5 L244,132.1 L254,127.6 L264,122.6 L274,117.9 L284,112.4 L294,105.6 L304,94.5 L314,81.9 L324,65.6 L334,30" class="ink" stroke-width="1" fill="none" stroke-dasharray="2 3"/><text x="196" y="42.4" class="b" text-anchor="end">one context</text><path d="M104,155.2 L144,149.6 L184,141.2 L224,135.2 L264,100.1 L304,96 L344,94.9 L384,76 L424,30" class="acc" stroke-width="2" fill="none" /><circle cx="104" cy="155.2" r="2.6" class="f-acc"/><circle cx="144" cy="149.6" r="2.6" class="f-acc"/><circle cx="184" cy="141.2" r="2.6" class="f-acc"/><circle cx="224" cy="135.2" r="2.6" class="f-acc"/><circle cx="264" cy="100.1" r="2.6" class="f-acc"/><circle cx="304" cy="96" r="2.6" class="f-acc"/><circle cx="344" cy="94.9" r="2.6" class="f-acc"/><circle cx="384" cy="76" r="2.6" class="f-acc"/><path d="M84,200.1 L94,200.1 L104,200.1 L114,193.7 L124,190 L134,187.5 L144,185.7 L154,184.4 L164,183.4 L174,182.4 L184,181.6 L194,180.8 L204,180.1 L214,179.5 L224,178.7 L234,178.1 L244,177.5 L254,176.7 L264,175.2 L274,173.8 L284,172.4 L294,171.3 L304,170.2 L314,168.8 L324,167.7 L334,166.7 L344,165.7 L354,164.1 L364,162.5 L374,160.9 L384,159.2 L394,157.8 L404,156.7 L414,154.9 L424,153.2 L434,150.8 L444,148.5 L454,146.3 L464,144.2 L474,142 L484,139.5 L494,137.3 L504,134.5 L514,131.5 L524,128.2 L534,123.8 L544,117.5 L554,111.2 L564,105.2" class="acc" stroke-width="1" fill="none" stroke-dasharray="2 3"/><text x="430" y="42.4" class="acc b">two contexts</text><line x1="64" y1="214" x2="564" y2="214" class="ink" stroke-width="1"/><text x="64" y="16" class="mut">p99 of the latency</text><text x="564" y="248" class="mut" text-anchor="end">requests per second</text><text x="570" y="138" class="mut">the limit</text></svg>
```

**Figure 20.6.** The slowest percent against the rate of requests. Solid: measured, the best of eight runs. Dotted: calculated for a machine without disturbances.

What can this server do? Chapter 16 has given the question a precise form: how many requests per second, if 99 of 100 are to be answered within 1 ms?

| | on paper | measured |
|---|---:|---:|
| one context | {{n(Math.round(server.paper[1] / 100) * 100, 0)}} | {{n(server.within[1], 0)}} |
| two contexts on two cores | {{n(Math.round(server.paper[2] / 100) * 100, 0)}} | {{n(server.within[2], 0)}} |

(The measured numbers are not exact. In other runs I got values that were 1,000 higher or lower.) The second column is much smaller than the first. The reason is not in our program. This machine is shared with others, and now and then a core is taken away for some milliseconds. The median hardly notices. But while a core is gone for 4 ms, everybody waits who comes in this time. At 2,000 requests per second it takes only 20 late ones to break the limit, and two or three such pauses are enough for that.

A second context helps more than twice as much, on paper and even more so in the measurement. With one context, everybody waits behind a request that is late. With two, the other thread goes on. This is why a server with a limit for its latency should have some contexts more than its average load needs.

> **Try it.** [This sketch](lab:sketch?id=20-validate/server) is the calculation of the dotted lines, with pauses. Set the length of a pause to 4 ms. How many of them per second does it take until one thread reaches less than 40 % of what it could do at most? What does a second thread change?

## 20.10 Where the rest of the time is

How far is our engine from what the processor could do? The picture network needs 6.6 million operations. In {{us(report.nets.pictures.minirt.us, 0)}} that would be {{n(6634122 / report.nets.pictures.minirt.us / 1000, 0)}} GFLOP/s. This is more than the 30 GFLOP/s that Chapter 6 found to be the peak. The solution is that Winograd's method gets by with fewer multiplications than the definition asks for.

With WebAssembly there is not much more to gain. But the processor has more to offer:

- **Wider vectors.** WebAssembly's vectors hold 4 numbers. The processor of this book has registers for 16. PyTorch uses them, and that is where most of its {{n(report.native.torch512, 0)}} GFLOP/s come from. Another backend for the same loops would be enough: the schedules stay as they are, and only the last step of Chapter 6 changes.
- **Multiply and add in one instruction.** The processor can do it, and WebAssembly does not promise it.
- **More cores.** Everything here runs on one. A kernel could be divided along its outermost loop, and each part given to a thread. The tuner would have to time this as well, since for small kernels starting the threads costs more than it brings.
- **Smaller numbers with their own instructions.** In Chapter 13 our 8-bit kernels were not faster than those with 32 bits. The processor has instructions that multiply and add 64 numbers of 8 bits at once.

None of this changes the design. It changes the constants in it, and with them what the tuner chooses. That is the reason for having a tuner.

## 20.11 What is missing

First, something is missing within the book. There is not one compiler in it but four programs that build engines, and each was written for one question.

| network | built by | file | contexts | open size | keeps something | library |
|---|---|---|---|---|---|---|
| digits, pictures | `lib/compile.js` (§15.10) | yes | yes | no | no | no |
| pictures in batches | `lib/openpictures.js` (§17.7) | no | no | yes | no | no |
| text, reading | `lib/openengine.js` (§17.12) | yes | yes | yes | no | no |
| noisy digits | `lib/partition.js` (§18.10) | no | no | no | no | yes |
| text, writing | `lib/cached.js` (§19.12) | no | one arena, many texts | yes | yes | no |

A real compiler has a yes in every field of one row. Nothing speaks against it. The file of an open engine already has a list of programs with names for sizes. It would need a name for each persistent block, as in §19.4, more than one entry for a client to start, and a kind of call that asks the library for a function by its name. Each of these is a field in the header and a line in the runtime. It is work, but no new idea.

And how far is the compiler from TensorRT? Here are the parts, side by side.

| part | here | TensorRT has in addition |
|---|---|---|
| import | 11 operators, 4 more in Chapter 18 | most of ONNX, conditions and loops in the graph |
| rewriting | 13 rules | many more, and special patterns for known networks |
| fusion | chains, one result | several results in one kernel, fusion into hand-written kernels |
| kernels | generated from schedules, a few by hand | thousands written by hand for every GPU, and generators |
| choice | by the clock, for the whole graph | the same, with layouts and types of numbers mixed |
| quantization | 8 bits, by calibration or by marks in the graph | also 4 bits and 8-bit floating point |
| memory | one plan, reuse in place | also weights that are loaded in parts when memory is short |
| engine file | weights, kernels, plan, checks | the same, and engines for several GPUs |
| runtime | contexts, streams on paper | real streams, several GPUs |
| dynamic shapes | one named dimension | several, and sizes that depend on the data |
| plugins | a line of index notation or a kernel | a stable interface for foreign code |

There is more in the right column than in the left. But hardly anything in it needs a new idea. For each entry you know where it would go, which part would have to change, and how one would check it. That was the aim of the book.

## 20.12 What to build next

If you want to go on, here are projects. The first joins what the book has left apart. The others go from small to large.

1. **One compiler.** Make one row of the first table in §20.11: a file that holds an open network with several programs, persistent memory and calls to a library, and a server that writes several texts with it.
2. **One more operator.** Take a network that you like, and see what `minirt build` says. Add what is missing, as a rule, as a line of index notation or as a plugin.
3. **A tactic of your own.** Choose the slowest kernel of a network and write a schedule for it. The tuner will tell you whether it is good.
4. **Threads.** Divide the outermost loop among several workers with shared memory. Which kernels gain from it?
5. **A better fusion.** Allow two results in one kernel, and find the networks for which it pays.
6. **Kernels for the GPU.** Chapter 5 has the first ones in WGSL, and Chapter 6 prints any loop in it. Connect them with the tuner, and time them in the browser.
7. **A backend for real machine code.** The printer for JavaScript in Chapter 6 is short, and C looks almost the same. Print the loops as C, compile them with the widest vectors that your processor has, and compare again with Figure 20.5.
8. **CUDA.** With an NVIDIA GPU, everything from Chapter 5 on can be repeated on the real device: kernels in Triton or CUDA, streams, captured graphs, and at the end the comparison with TensorRT that is missing here.

## 20.13 Toward a reusable API

```js
// lib/debug.js: from the outside
judge(engine, { inputs, labels, scores })     // → { right, changed, far }
layers(engine, fn, x, { own })     // → for each kernel: how far off?
bisect(n, bad)                     // → { step, tries }
cut(fn, out, known)                // → a piece of a graph, with inputs
reduce(fn, x, fails)               // → the smallest piece that fails
suspects(good, bad)                // → what only the bad ones chose
// lib/server.js: a file, some threads, one queue
start({ file, threads, pictures }) // → { run(times), stop() }
```

## 20.14 The first question, once more

Chapter 1 asked why a network whose arithmetic takes one percent of the time needs the other 99. The answer was that the program finds out for every request what it could have known before. Everything after that was the attempt to know it before.

§1.6 showed an engine that answers a request in {{us(steps.wasm / 1000, 2)}}. Chapter 1 could only show it, and not say where it came from. Now you have built the program that makes it, and it can do the same for networks that nobody had thought of when you wrote it.

## Key points

- The number of right answers is a bad test for a compiler. Compare scores, and choose the limit between rounding and mistakes.
- Comparing kernel by kernel, once with the kernel's own inputs and once with the right ones, separates mistakes in kernels, in memory and in the graph.
- If a compiler can be stopped after k steps, a few tests find the wrong step among many.
- A failing network should be cut down until only the mistake is left. The rest becomes a regression test.
- A tuner makes mistakes come and go. Test all candidates and not only the winners.
- Compare something with itself before you compare it with something else.
- A server is judged by the requests per second that it answers within a limit. Pauses of the machine count there more than the time of a kernel.
- A report says what was measured, on what, with which means, and what is missing.

## Further reading

- [Polygraphy: Debugging Accuracy Issues](lab:demo?id=polyaccuracy) is a plan for the day on which a TensorRT engine is wrong.
- [Polygraphy: Debugging Flaky Tactics](lab:demo?id=polyflaky) treats mistakes that depend on the choice of kernels.
- [Producing Wrong Data Without Doing Anything Obviously Wrong](lab:demo?id=wrongdata) will change how you look at measurements.
- [Fair Benchmarking Considered Difficult](lab:demo?id=fairbench) has a checklist on its last page.
- [NNSmith](lab:demo?id=nnsmith) finds mistakes in real compilers with random networks, TensorRT among them.
- [Deep Learning Compilers: a survey](lab:demo?id=dlsurvey) describes the field as it is today, and measures.
