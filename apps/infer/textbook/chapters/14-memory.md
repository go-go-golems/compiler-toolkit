# Planning memory

The engine of Chapter 11 answers a request in {{us(progress.rows[7].us, 0)}}. While it does so, it fills {{kb(memory.engines.tuned.rows.apart.arena)}} of memory with pictures that nobody will ever look at. The picture that comes in has 4 KB, and the answer has 40 bytes.

Since Chapter 2, every tensor has had a place of its own. That was simple, and with five tensors nobody minded. This chapter gives places to all of them again. It first finds out when each piece of memory is needed, and then lets pieces that are never needed at the same time share the same bytes. The kernels stay as they are, and they do not become faster. But the same engine will do with {{kb(memory.engines.tuned.rows.improved.arena)}}, and on a device with many models, or one with little memory, that decides whether it can run at all.

<!-- fig:14-memory/map -->
```svg
<svg viewBox="0 0 680 264" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="14" y="18" class="lbl mut">build phase: once, for one network and one device</text><text x="14" y="56" class="b">pictures.onnx</text><line x1="94" y1="52" x2="109" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="112" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="160" y="50" class="b" text-anchor="middle">read ONNX</text><text x="160" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 2</text><rect x="226" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="274" y="50" class="b" text-anchor="middle">IR</text><text x="274" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 3</text><line x1="208" y1="52" x2="223" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="340" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="388" y="50" class="b" text-anchor="middle">rewrite</text><text x="388" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 4</text><line x1="322" y1="52" x2="337" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="454" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="502" y="50" class="b" text-anchor="middle">fewer bits</text><text x="502" y="65" class="mut" text-anchor="middle" font-size="10">Chapters 12, 13</text><line x1="436" y1="52" x2="451" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="568" y="32" width="96" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="616" y="50" class="b" text-anchor="middle">fuse</text><text x="616" y="65" class="mut" text-anchor="middle" font-size="10">Chapter 7</text><line x1="550" y1="52" x2="565" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="226" y="84" width="438" height="28" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="445" y="102" text-anchor="middle" font-size="10.5">checked after every step: verifier, interpreter, random networks (Chapter 3)</text><line x1="274" y1="72" x2="274" y2="84" class="mut dash" stroke-width="1"/><line x1="388" y1="72" x2="388" y2="84" class="mut dash" stroke-width="1"/><line x1="502" y1="72" x2="502" y2="84" class="mut dash" stroke-width="1"/><line x1="616" y1="72" x2="616" y2="84" class="mut dash" stroke-width="1"/><path d="M664,52 H672 V122 H171 V126" class="ink" stroke-width="1" fill="none"/><line x1="171" y1="122" x2="171" y2="135" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="112" y="138" width="118" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="171" y="156" class="b" text-anchor="middle">choose kernels</text><text x="171" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 10, 11</text><rect x="254" y="138" width="118" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="313" y="156" class="b" text-anchor="middle">generate code</text><text x="313" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 6, 8, 9</text><line x1="230" y1="158" x2="251" y2="158" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="396" y="138" width="118" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><rect x="396" y="138" width="118" height="40" fill="none" class="acc" stroke-width="2"/><text x="455" y="156" class="b acc" text-anchor="middle">execution plan</text><text x="455" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 2, 14</text><line x1="372" y1="158" x2="393" y2="158" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="538" y="138" width="118" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="597" y="156" class="b" text-anchor="middle">write the file</text><text x="597" y="171" class="mut" text-anchor="middle" font-size="10">Chapters 2, 15</text><line x1="514" y1="158" x2="535" y2="158" class="ink" stroke-width="1" marker-end="url(#ar)"/><path d="M597,178 V192 H345 V194" class="acc" stroke-width="1.4" fill="none"/><line x1="345" y1="192" x2="345" y2="211" class="acc" stroke-width="1.4" marker-end="url(#ara)"/><text x="357" y="207" class="acc b">pictures.engine</text><line x1="14" y1="198" x2="330" y2="198" class="mut dash" stroke-width="1"/><line x1="462" y1="198" x2="666" y2="198" class="mut dash" stroke-width="1"/><text x="14" y="232" class="lbl mut">run phase: for every request</text><rect x="254" y="214" width="182" height="40" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="345" y="232" class="b" text-anchor="middle">runtime</text><text x="345" y="247" class="mut" text-anchor="middle" font-size="10">Chapters 2, 15, 16</text><line x1="176" y1="246" x2="250" y2="246" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="170" y="250" text-anchor="end">x [1, 32, 32, 1]</text><line x1="436" y1="234" x2="506" y2="234" class="ink" stroke-width="1" marker-end="url(#ar)"/><text x="514" y="238">y [1, 10]</text></svg>
```

**Figure 14.0.** The map. The plan has existed since Chapter 2. Now it says where everything goes.

## 14.1 What fills the memory

An engine makes a series of **calls**. A kernel with a simple schedule is one call, and a recipe is several, one for each of its parts. The engine of Chapter 11 has 11 kernels and {{memory.engines.tuned.calls}} calls. Together they use {{memory.engines.tuned.blocks}} pieces of memory. Let us call such a piece a block. A block belongs to one tensor, or to one workspace inside a recipe, or it holds weights.

| what | how much |
|---|---:|
| pictures and other results, and the input | {{kb(memory.engines.tuned.tensors)}} |
| workspace inside recipes | {{kb(memory.engines.tuned.workspace)}} |
| weights, as the kernels want them | {{kb(memory.engines.tuned.weights)}} |

The workspace is the largest part by far. Chapter 9 chose Winograd's method because it is fast, and did not ask what it costs in memory. Convolution 2 reads a picture of 32 KB and writes one of 32 KB. On the way it fills four workspaces of 51, 72, 72 and 48 KB.

Weights are different from the rest. They are needed for every request, so their place can never be given to anything else. A second look at them pays nevertheless. Recipes prepare their weights when the engine is built: Winograd's method transforms the filters, and a packed product stores them in tiles. After that, no kernel reads the original weights any more. Up to now our engines kept them all the same, {{kb(memory.engines.tuned.unused)}} that no call uses. A list of all calls with their blocks shows such things at once, and in the table they are already gone.

## 14.2 When is a block needed?

The result of convolution 1 is written in call 2. Convolution 2 reads it, and over the shortcut convolution 3 needs it again, in the last of its five parts, which is call 12. Before call 2 there is nothing in this block, and after call 12 nobody will ask for it. The time from the first call that uses a block to the last is its **lifetime**.

<!-- fig:14-memory/lives -->
```svg
<svg viewBox="0 0 700 309" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<rect x="191" y="18" width="33" height="18" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="207.5" y="31" text-anchor="middle" font-size="10.5">prep.</text><rect x="226" y="18" width="33" height="18" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="242.5" y="31" text-anchor="middle" font-size="10.5">1</text><rect x="261" y="18" width="173" height="18" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="347.5" y="31" text-anchor="middle" font-size="10.5">convolution 2</text><rect x="436" y="18" width="173" height="18" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="522.5" y="31" text-anchor="middle" font-size="10.5">convolution 3</text><rect x="611" y="18" width="33" height="18" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="627.5" y="31" text-anchor="middle" font-size="10.5">4</text><text x="14" y="31" class="lbl mut">calls</text><text x="182" y="62" text-anchor="end">input</text><rect x="192" y="51" width="31" height="14" class="f-ink"/><text x="229" y="62" class="mut" font-size="10">4 KB</text><text x="182" y="81" text-anchor="end">result of prep.</text><rect x="192" y="70" width="66" height="14" class="f-ink"/><text x="264" y="81" class="mut" font-size="10">4 KB</text><text x="182" y="100" class="b acc" text-anchor="end">result of conv 1</text><rect x="227" y="89" width="381" height="14" class="f-acc"/><text x="614" y="100" class="mut" font-size="10">32 KB</text><text x="182" y="119" text-anchor="end">v of conv 2</text><rect x="262" y="108" width="66" height="14" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="334" y="119" class="mut" font-size="10">51 KB</text><text x="182" y="138" text-anchor="end">u of conv 2</text><rect x="297" y="127" width="66" height="14" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="369" y="138" class="mut" font-size="10">72 KB</text><text x="182" y="157" text-anchor="end">x of conv 2</text><rect x="332" y="146" width="66" height="14" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="404" y="157" class="mut" font-size="10">72 KB</text><text x="182" y="176" text-anchor="end">z of conv 2</text><rect x="367" y="165" width="66" height="14" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="439" y="176" class="mut" font-size="10">48 KB</text><text x="182" y="195" text-anchor="end">result of conv 2</text><rect x="402" y="184" width="66" height="14" class="f-ink"/><text x="474" y="195" class="mut" font-size="10">32 KB</text><text x="182" y="214" text-anchor="end">v of conv 3</text><rect x="437" y="203" width="66" height="14" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="509" y="214" class="mut" font-size="10">51 KB</text><text x="182" y="233" text-anchor="end">u of conv 3</text><rect x="472" y="222" width="66" height="14" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="544" y="233" class="mut" font-size="10">72 KB</text><text x="182" y="252" text-anchor="end">x of conv 3</text><rect x="507" y="241" width="66" height="14" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="579" y="252" class="mut" font-size="10">72 KB</text><text x="182" y="271" text-anchor="end">z of conv 3</text><rect x="542" y="260" width="66" height="14" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="614" y="271" class="mut" font-size="10">48 KB</text><text x="182" y="290" text-anchor="end">result of conv 3</text><rect x="577" y="279" width="66" height="14" class="f-ink"/><text x="649" y="290" class="mut" font-size="10">32 KB</text><line x1="190" y1="40" x2="190" y2="297" class="hair" stroke-width="1"/><line x1="225" y1="40" x2="225" y2="297" class="hair" stroke-width="1"/><line x1="260" y1="40" x2="260" y2="297" class="hair" stroke-width="1"/><line x1="295" y1="40" x2="295" y2="297" class="hair" stroke-width="1"/><line x1="330" y1="40" x2="330" y2="297" class="hair" stroke-width="1"/><line x1="365" y1="40" x2="365" y2="297" class="hair" stroke-width="1"/><line x1="400" y1="40" x2="400" y2="297" class="hair" stroke-width="1"/><line x1="435" y1="40" x2="435" y2="297" class="hair" stroke-width="1"/><line x1="470" y1="40" x2="470" y2="297" class="hair" stroke-width="1"/><line x1="505" y1="40" x2="505" y2="297" class="hair" stroke-width="1"/><line x1="540" y1="40" x2="540" y2="297" class="hair" stroke-width="1"/><line x1="575" y1="40" x2="575" y2="297" class="hair" stroke-width="1"/><line x1="610" y1="40" x2="610" y2="297" class="hair" stroke-width="1"/><line x1="645" y1="40" x2="645" y2="297" class="hair" stroke-width="1"/></svg>
```

**Figure 14.1.** The blocks of the first three convolutions, one line each, and the calls during which they are needed. Black and red: results. Grey: workspaces. The red block waits for the end of the shortcut.

Most lifetimes are short. A workspace is written by one part and read by the next, and then it is over. The picture on the shortcut is the exception.

<!-- code:lib/memory.js#lifetimes -->
```js
// for every block: the first and the last call that uses it
function lifetimes({ blocks, calls, input, output }) {
  const life = blocks.map(() => null);
  calls.forEach((c, t) => {
    for (const b of c.uses) life[b] = [life[b]?.[0] ?? t, t];
  });
  // the client writes the input before the first call,
  // and reads the output after the last one
  life[input][0] = 0;
  life[output][1] = calls.length - 1;
  return life;
}
const meet = (p, q) => p[0] <= q[1] && q[0] <= p[1];
```

The input and the output need care. The client writes the input before call 1, and reads the output after the last call. So the lifetime of the output reaches to the end, even if the last calls have nothing to do with it.

> **Exercise.** A network computes two results. The first is ready after call 5 of 20, and nobody reads it later. How long does its block live? To the end, since the client looks at it only after the last call.

Two blocks may have the same bytes if their lifetimes have no call in common. If they do have one in common, they must not share a single byte. Note that touching is already too much: if one block is read for the last time in the same call in which another is written, both are needed during that call. §14.6 comes back to this.

## 14.3 One arena

Reserve one large piece of memory, the **arena**, and give every block a position in it. For each block that is a single number, the distance from the start of the arena.

How large must the arena be? For every call, add up the blocks that are alive. The largest of these sums is a lower bound (§11.6). At that moment, all these blocks have to be there side by side, and no plan can change that.

<!-- code:lib/memory.js#needed -->
```js
// the most that is alive at the same time. No plan can use less
function needed(sizes, life) {
  let most = 0, when = 0;
  const end = Math.max(...life.map(([, to]) => to));
  for (let t = 0; t <= end; t++) {
    let sum = 0;
    life.forEach(([from, to], b) => {
      if (from <= t && t <= to) sum += sizes[b];
    });
    if (sum > most) [most, when] = [sum, t];
  }
  return { bytes: most, when };
}
```

For our engine it is {{kb(memory.engines.tuned.rows.apart.needed)}}, in call 5, the third part of convolution 2. Two workspaces of 72 KB are alive there, one read and one written, together with the picture on the shortcut. All other calls need less. This is less than a fifth of what the engine uses now.

A lower bound is not yet a plan. The blocks must be placed so that the arena really ends there. That is a matter of packing, and packing can go wrong:

<!-- fig:14-memory/arena -->
```svg
<svg viewBox="0 0 690 348.875" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="58" y="18" class="b">an allocator that is asked while the engine runs: 235 KB</text><rect x="58" y="170.4" width="22.6" height="2.5" class="f-fill" stroke="currentColor" stroke-width="0.8"/><rect x="58" y="167.9" width="45.2" height="2.5" class="f-fill" stroke="currentColor" stroke-width="0.8"/><rect x="80.6" y="147.9" width="248.6" height="20" class="f-acc"/><text x="204.9" y="161.9" text-anchor="middle" font-size="10" style="fill:#fff" class="b">1</text><rect x="193.6" y="97.9" width="45.2" height="20" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="216.2" y="111.9" text-anchor="middle" font-size="10">2</text><rect x="103.2" y="116" width="45.2" height="31.9" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="125.8" y="135.9" text-anchor="middle" font-size="10">v</text><rect x="125.8" y="71" width="45.2" height="45" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="148.4" y="97.5" text-anchor="middle" font-size="10">u</text><rect x="148.4" y="26" width="45.2" height="45" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="171" y="52.5" text-anchor="middle" font-size="10">x</text><rect x="171" y="117.9" width="45.2" height="30" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="193.6" y="136.9" text-anchor="middle" font-size="10">z</text><rect x="306.6" y="97.9" width="45.2" height="20" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="329.2" y="111.9" text-anchor="middle" font-size="10">3</text><rect x="216.2" y="66" width="45.2" height="31.9" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="238.8" y="85.9" text-anchor="middle" font-size="10">v</text><rect x="238.8" y="102.9" width="45.2" height="45" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="261.4" y="129.4" text-anchor="middle" font-size="10">u</text><rect x="261.4" y="57.9" width="45.2" height="45" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="284" y="84.4" text-anchor="middle" font-size="10">x</text><rect x="284" y="117.9" width="45.2" height="30" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="306.6" y="136.9" text-anchor="middle" font-size="10">z</text><rect x="329.2" y="162.9" width="248.6" height="10" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="453.5" y="171.9" text-anchor="middle" font-size="10">4</text><rect x="442.2" y="137.9" width="45.2" height="10" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="464.8" y="146.9" text-anchor="middle" font-size="10">5</text><rect x="351.8" y="146" width="45.2" height="16.9" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="374.4" y="158.4" text-anchor="middle" font-size="10">v</text><rect x="374.4" y="123.5" width="45.2" height="22.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="397" y="138.8" text-anchor="middle" font-size="10">u</text><rect x="397" y="101" width="45.2" height="22.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="419.6" y="116.3" text-anchor="middle" font-size="10">x</text><rect x="419.6" y="147.9" width="45.2" height="15" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="442.2" y="159.4" text-anchor="middle" font-size="10">z</text><rect x="555.2" y="137.9" width="45.2" height="10" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="577.8" y="146.9" text-anchor="middle" font-size="10">6</text><rect x="464.8" y="121" width="45.2" height="16.9" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="487.4" y="133.4" text-anchor="middle" font-size="10">v</text><rect x="487.4" y="140.4" width="45.2" height="22.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="510" y="155.6" text-anchor="middle" font-size="10">u</text><rect x="510" y="117.9" width="45.2" height="22.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="532.6" y="133.1" text-anchor="middle" font-size="10">x</text><rect x="532.6" y="147.9" width="45.2" height="15" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="555.2" y="159.4" text-anchor="middle" font-size="10">z</text><rect x="577.8" y="152.9" width="45.2" height="20" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="600.4" y="166.9" text-anchor="middle" font-size="10">m1</text><rect x="600.4" y="132.9" width="45.2" height="20" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="623" y="146.9" text-anchor="middle" font-size="10">m2</text><rect x="623" y="172.8" width="45.2" height="0.1" class="f-fill" stroke="currentColor" stroke-width="0.8"/><rect x="645.6" y="172.8" width="22.6" height="0" class="f-fill" stroke="currentColor" stroke-width="0.8"/><line x1="58" y1="172.9" x2="668.2" y2="172.9" class="ink" stroke-width="1"/><line x1="54" y1="62.9" x2="672.2" y2="62.9" class="acc dash" stroke-width="1"/><text x="668.2" y="57.9" class="acc" text-anchor="end">needed at once: 176 KB</text><text x="52" y="175.9" class="mut" text-anchor="end">0</text><text x="52" y="34" class="mut" text-anchor="end">235 KB</text><text x="58" y="200.9" class="b">planned: 176 KB</text><rect x="58" y="316.4" width="22.6" height="2.5" class="f-fill" stroke="currentColor" stroke-width="0.8"/><rect x="58" y="313.9" width="45.2" height="2.5" class="f-fill" stroke="currentColor" stroke-width="0.8"/><rect x="80.6" y="208.9" width="248.6" height="20" class="f-acc"/><text x="204.9" y="222.9" text-anchor="middle" font-size="10" style="fill:#fff" class="b">1</text><rect x="193.6" y="267" width="45.2" height="20" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="216.2" y="281" text-anchor="middle" font-size="10">2</text><rect x="103.2" y="242" width="45.2" height="31.9" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="125.8" y="261.9" text-anchor="middle" font-size="10">v</text><rect x="125.8" y="273.9" width="45.2" height="45" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="148.4" y="300.4" text-anchor="middle" font-size="10">u</text><rect x="148.4" y="228.9" width="45.2" height="45" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="171" y="255.4" text-anchor="middle" font-size="10">x</text><rect x="171" y="288.9" width="45.2" height="30" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="193.6" y="307.9" text-anchor="middle" font-size="10">z</text><rect x="306.6" y="298.9" width="45.2" height="20" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="329.2" y="312.9" text-anchor="middle" font-size="10">3</text><rect x="216.2" y="287" width="45.2" height="31.9" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="238.8" y="306.9" text-anchor="middle" font-size="10">v</text><rect x="238.8" y="228.9" width="45.2" height="45" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="261.4" y="255.4" text-anchor="middle" font-size="10">u</text><rect x="261.4" y="273.9" width="45.2" height="45" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="284" y="300.4" text-anchor="middle" font-size="10">x</text><rect x="284" y="243.9" width="45.2" height="30" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="306.6" y="262.9" text-anchor="middle" font-size="10">z</text><rect x="329.2" y="247" width="248.6" height="10" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="453.5" y="256" text-anchor="middle" font-size="10">4</text><rect x="442.2" y="292" width="45.2" height="10" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="464.8" y="301" text-anchor="middle" font-size="10">5</text><rect x="351.8" y="302" width="45.2" height="16.9" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="374.4" y="314.4" text-anchor="middle" font-size="10">v</text><rect x="374.4" y="279.5" width="45.2" height="22.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="397" y="294.8" text-anchor="middle" font-size="10">u</text><rect x="397" y="257" width="45.2" height="22.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="419.6" y="272.3" text-anchor="middle" font-size="10">x</text><rect x="419.6" y="303.9" width="45.2" height="15" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="442.2" y="315.4" text-anchor="middle" font-size="10">z</text><rect x="555.2" y="271.4" width="45.2" height="10" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="577.8" y="280.4" text-anchor="middle" font-size="10">6</text><rect x="464.8" y="302" width="45.2" height="16.9" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="487.4" y="314.4" text-anchor="middle" font-size="10">v</text><rect x="487.4" y="273.9" width="45.2" height="22.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="510" y="289.1" text-anchor="middle" font-size="10">u</text><rect x="510" y="296.4" width="45.2" height="22.5" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="532.6" y="311.6" text-anchor="middle" font-size="10">x</text><rect x="532.6" y="281.4" width="45.2" height="15" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="555.2" y="292.9" text-anchor="middle" font-size="10">z</text><rect x="577.8" y="298.9" width="45.2" height="20" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="600.4" y="312.9" text-anchor="middle" font-size="10">m1</text><rect x="600.4" y="278.9" width="45.2" height="20" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="623" y="292.9" text-anchor="middle" font-size="10">m2</text><rect x="623" y="318.8" width="45.2" height="0.1" class="f-fill" stroke="currentColor" stroke-width="0.8"/><rect x="645.6" y="318.8" width="22.6" height="0" class="f-fill" stroke="currentColor" stroke-width="0.8"/><line x1="58" y1="318.9" x2="668.2" y2="318.9" class="ink" stroke-width="1"/><line x1="54" y1="208.9" x2="672.2" y2="208.9" class="acc dash" stroke-width="1"/><text x="52" y="321.9" class="mut" text-anchor="end">0</text><text x="52" y="216.9" class="mut" text-anchor="end">176 KB</text><text x="58" y="340.9" class="mut">call 1</text><text x="668.2" y="340.9" class="mut" text-anchor="end">call 27</text><text x="340" y="340.9" class="mut" text-anchor="middle">time →</text></svg>
```

**Figure 14.2.** The arena during one request. Every rectangle is a block: from left to right its lifetime, from bottom to top its bytes. Dark: workspaces. Red: the picture on the first shortcut. Above, every block goes to the first place that is free when it is needed. Below, all are placed by the plan of §14.4. No two rectangles overlap in either.

The upper picture shows what an **allocator** does, a program that hands out memory while others run, such as `malloc` in C. When a block is needed, it looks for a gap. The first gap that is large enough is taken. The result is not bad, {{kb(memory.engines.tuned.rows.first.arena)}}. But several times there are gaps which together would be large enough for the next block, and none of them is large enough alone. This waste is called **fragmentation**.

> **Try it.** [This sketch](lab:sketch?id=14-memory/plan&method=asked%20at%20run%20time&step=5) shows the arena call by call. Compare the methods, and point at blocks to see what they are.

## 14.4 The largest first

An allocator cannot do better, because it does not know what comes. We know everything. The calls are the same for every request, so all sizes and lifetimes are known when the engine is built. Then nothing forces us to place the blocks in the order in which they are needed.

It is better to begin with the largest. A large block that comes late finds only small gaps. A small one still finds a gap when all others have been placed. For each block, look at those already placed that live at the same time, and take the smallest gap between them that is large enough. If there is none, go above them all.

<!-- code:lib/memory.js#place -->
```js
// give every block a position, in the given order: the smallest gap
// between blocks that live at the same time, or else above them all
function place(sizes, life, order) {
  const at = [], done = [];
  for (const b of order) {
    const others = done.filter((o) => meet(life[o], life[b]))
      .sort((o, p) => at[o] - at[p]);
    let free = 0, best = null;           // free: above all others so far
    for (const o of others) {
      const gap = at[o] - free;
      if (gap >= sizes[b] && !(best?.gap <= gap)) best = { gap, free };
      free = Math.max(free, at[o] + sizes[o]);
    }
    at[b] = best ? best.free : free;
    done.push(b);
  }
  return at;
}
const largestFirst = (sizes, life) => place(sizes, life,
  sizes.map((_, b) => b).sort((b, c) => sizes[c] - sizes[b]));
```

Here are both ways with five small blocks:

<!-- walk:14-memory/five -->

**Walkthrough 14.1.** Five blocks. Each lives for the calls under it. Red is the one that was placed last, and the dashed line is the most that is needed at once.

The method was described by [Pisarchyk and Lee, 2020](lab:demo?id=pisarchyk) for networks on phones, and AITemplate plans its memory this way ([its planner](lab:demo?id=aitmemory)). It is greedy: it never moves a block that has been placed. So it can miss the best plan, and for our engine it does. It needs {{kb(memory.engines.tuned.rows.largest.arena)}}, and the bound is {{kb(memory.engines.tuned.rows.largest.needed)}}.

Everything depends on the order in which the blocks are placed. So the method can be improved without a new idea: change the order a little, place all blocks again, and keep the new order if the arena has not grown.

<!-- code:lib/memory.js#improve -->
```js
// start with the largest first. Then take one block out of the order,
// put it back somewhere else, and keep the new order if it is no worse
function improve(sizes, life, { tries = 2000, random } = {}) {
  let order = sizes.map((_, b) => b).sort((b, c) => sizes[c] - sizes[b]);
  let at = place(sizes, life, order);
  const goal = needed(sizes, life).bytes;
  for (let i = 0; i < tries && total(sizes, at) > goal; i++) {
    const next = [...order];
    const [b] = next.splice(Math.floor(random() * next.length), 1);
    next.splice(Math.floor(random() * (next.length + 1)), 0, b);
    const moved = place(sizes, life, next);
    if (total(sizes, moved) <= total(sizes, at))
      [order, at] = [next, moved];
  }
  return at;
}
```

For our engine, a handful of moves is enough. After them the arena is as large as the bound, {{kb(memory.engines.tuned.rows.improved.arena)}}, and the search stops, because there is nothing left to find. All of it takes a few milliseconds, once, while the engine is built.

> **Exercise.** Five blocks have the sizes 2, 4, 5, 5 and 3. In the same order, they live in calls 3–4, 5, 4, 2 and 2–3. Place them, the largest first. The two blocks with 5 and the one with 4 never meet, so all three start at 0. The block with 3 goes above the 5 of call 2, from 5 to 8. The block with 2 meets it in call 3, and the other 5 in call 4, so it has to go above 8. The arena ends at 10, but at most 8 are needed at once. Now find a better order. Begin with the 3.

> **Try it.** In [the packing playground](lab:play?id=memory) you can drag the blocks yourself, or write a method that beats the book's.

## 14.5 Is an allocator good enough?

One may object that a good allocator needs only a third more than the plan here, and that it saves a chapter. Two things speak against it.

The first is that it depends on luck. These are the results for 400 random series of calls, with 10 to 40 blocks each:

| | above the bound, on average | worst case | exactly at the bound |
|---|---:|---:|---:|
| allocator, first gap that fits | {{pct(memory.random.first.mean)}} | {{pct(memory.random.first.worst)}} | {{pct(memory.random.first.exact)}} |
| allocator, smallest gap that fits | {{pct(memory.random.best.mean)}} | {{pct(memory.random.best.worst)}} | {{pct(memory.random.best.exact)}} |
| planned, the largest first | {{pct(memory.random.largest.mean)}} | {{pct(memory.random.largest.worst)}} | {{pct(memory.random.largest.exact)}} |
| planned, order improved | {{pct(memory.random.improved.mean)}} | {{pct(memory.random.improved.worst)}} | {{pct(memory.random.improved.exact)}} |

The second is more important. An allocator works during every request, and it may fail during any of them. A plan is made once, and its result is a number that is known before the engine is delivered. Whoever runs the engine can reserve exactly that much, and will not be surprised at night.

## 14.6 Overwriting the input

The last part of convolution 3 adds the picture from the shortcut:

`y[n,p,q,d] = max(e[0,p,q,d] + …, 0)`

It reads the block `e` for the last time and writes `y`. Both are pictures of 32 KB, and both have to be there during this call. But look at the indices. To compute the result at `p`, `q`, `d`, the kernel needs exactly one number of `e`, the one at the same place. Once it has been read, nobody needs it any more. So the result could be written over it. Such a kernel works **in place**.

When is this allowed? Three conditions can be read off from the plan and from the description of the kernel: it is the last use of `e`, both blocks have the same size and type, and every read of `e` has the same indices as the result.

> **Careful.** There is a fourth condition, and it is not in the description. A kernel may add up its sums in memory. Then its first step is to set all of `y` to 0 (§6.2). If `y` lies on top of `e`, that destroys the picture before it is read. The same formula is safe with one schedule and wrong with another. So the generator has to say whether a kernel writes each result only once, at the very end.

<!-- code:lib/memory.js#inPlace -->
```js
// may the result of a call overwrite e? Yes, if e is not used later,
// has the same size, and result number i needs only number i of e
function mayOverwrite({ blocks, calls }, life, t, e) {
  const c = calls[t], y = c.writes;
  return blocks[e].kind !== 'weight' && life[e][1] === t
    && blocks[e].bytes === blocks[y].bytes
    && blocks[e].type === blocks[y].type
    && c.once && elementwise(c, e);
}
```

If a call may overwrite its input, the two blocks become one, with a lifetime from the first use of the one to the last use of the other. The planner does not need to know more.

In our engine three calls can do it: the preparation, which overwrites the input, and the ends of both shortcuts. The arena stays as large as before, because it was convolution 2 that needed the most, and there is nothing to overwrite. Whether it helps depends on the kernels. If the same network is built with one plain kernel for each convolution, without workspaces, it helps a lot:

| | a place for each | planned | planned, in place |
|---|---:|---:|---:|
| plain kernels | {{kb(memory.engines.plain.rows.apart.arena)}} | {{kb(memory.engines.plain.rows.improved.arena)}} | {{kb(memory.engines.plain.rows["improved+"].arena)}} |
| tuned kernels | {{kb(memory.engines.tuned.rows.apart.arena)}} | {{kb(memory.engines.tuned.rows.improved.arena)}} | {{kb(memory.engines.tuned.rows["improved+"].arena)}} |

With 64 KB, the plain engine holds just two pictures at a time, the one that is read and the one that is written.

The table shows a second thing. The tuned kernels are about three times as fast as the plain ones, and they need almost three times the memory. If memory is what is missing, the choice of Chapter 11 should count it. TensorRT lets the user set a limit for the workspace, and kernels that need more are not considered ([NVIDIA](lab:demo?id=trthow)).

## 14.7 Another order

So far, the order of the calls was given. In our network there is no choice, since every kernel needs the result of the one before. A network with branches can be different:

<!-- fig:14-memory/order -->
```svg
<svg viewBox="0 0 690 180" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="14" y="18" class="lbl mut">the graph</text><line x1="42" y1="80" x2="65" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><line x1="92" y1="52" x2="115" y2="52" class="ink" stroke-width="1" marker-end="url(#ar)"/><line x1="42" y1="80" x2="65" y2="108" class="ink" stroke-width="1" marker-end="url(#ar)"/><line x1="92" y1="108" x2="115" y2="108" class="ink" stroke-width="1" marker-end="url(#ar)"/><line x1="142" y1="52" x2="165" y2="80" class="ink" stroke-width="1" marker-end="url(#ar)"/><line x1="142" y1="108" x2="165" y2="80" class="ink" stroke-width="1" marker-end="url(#ar)"/><rect x="17" y="68" width="26" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="30" y="84" text-anchor="middle" class="b">x</text><rect x="67" y="40" width="26" height="24" class="f-ink"/><text x="80" y="56" text-anchor="middle" class="b" style="fill:var(--paper,#fff)">A</text><rect x="117" y="40" width="26" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="130" y="56" text-anchor="middle" class="b">a</text><rect x="67" y="96" width="26" height="24" class="f-ink"/><text x="80" y="112" text-anchor="middle" class="b" style="fill:var(--paper,#fff)">B</text><rect x="117" y="96" width="26" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="130" y="112" text-anchor="middle" class="b">b</text><rect x="167" y="68" width="26" height="24" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="180" y="84" text-anchor="middle" class="b">y</text><text x="14" y="150" class="mut" font-size="10.5">A and B: 32 KB, the others 4 KB</text><text x="240" y="18" class="b">one branch after the other</text><line x1="240" y1="158" x2="440" y2="158" class="ink" stroke-width="1"/><rect x="243" y="151" width="27" height="7" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="256.5" y="172" text-anchor="middle">x</text><rect x="276" y="151" width="27" height="7" class="f-fill" stroke="currentColor" stroke-width="0.8"/><rect x="276" y="95" width="27" height="56" class="f-ink"/><text x="289.5" y="127" text-anchor="middle" style="fill:var(--paper,#fff)">A</text><text x="289.5" y="172" text-anchor="middle">A</text><rect x="309" y="151" width="27" height="7" class="f-fill" stroke="currentColor" stroke-width="0.8"/><rect x="309" y="95" width="27" height="56" class="f-ink"/><text x="322.5" y="127" text-anchor="middle" style="fill:var(--paper,#fff)">A</text><rect x="309" y="88" width="27" height="7" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="322.5" y="172" text-anchor="middle">a</text><rect x="342" y="151" width="27" height="7" class="f-fill" stroke="currentColor" stroke-width="0.8"/><rect x="342" y="144" width="27" height="7" class="f-fill" stroke="currentColor" stroke-width="0.8"/><rect x="342" y="88" width="27" height="56" class="f-ink"/><text x="355.5" y="120" text-anchor="middle" style="fill:var(--paper,#fff)">B</text><text x="355.5" y="172" text-anchor="middle">B</text><rect x="375" y="151" width="27" height="7" class="f-fill" stroke="currentColor" stroke-width="0.8"/><rect x="375" y="95" width="27" height="56" class="f-ink"/><text x="388.5" y="127" text-anchor="middle" style="fill:var(--paper,#fff)">B</text><rect x="375" y="88" width="27" height="7" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="388.5" y="172" text-anchor="middle">b</text><rect x="408" y="151" width="27" height="7" class="f-fill" stroke="currentColor" stroke-width="0.8"/><rect x="408" y="144" width="27" height="7" class="f-fill" stroke="currentColor" stroke-width="0.8"/><rect x="408" y="137" width="27" height="7" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="421.5" y="172" text-anchor="middle">y</text><line x1="240" y1="88" x2="440" y2="88" class="acc dash" stroke-width="1"/><text x="440" y="83" class="acc b" text-anchor="end">40 KB</text><text x="470" y="18" class="b">both branches at once</text><line x1="470" y1="158" x2="670" y2="158" class="ink" stroke-width="1"/><rect x="473" y="151" width="27" height="7" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="486.5" y="172" text-anchor="middle">x</text><rect x="506" y="151" width="27" height="7" class="f-fill" stroke="currentColor" stroke-width="0.8"/><rect x="506" y="95" width="27" height="56" class="f-ink"/><text x="519.5" y="127" text-anchor="middle" style="fill:var(--paper,#fff)">A</text><text x="519.5" y="172" text-anchor="middle">A</text><rect x="539" y="151" width="27" height="7" class="f-fill" stroke="currentColor" stroke-width="0.8"/><rect x="539" y="95" width="27" height="56" class="f-ink"/><text x="552.5" y="127" text-anchor="middle" style="fill:var(--paper,#fff)">A</text><rect x="539" y="39" width="27" height="56" class="f-ink"/><text x="552.5" y="71" text-anchor="middle" style="fill:var(--paper,#fff)">B</text><text x="552.5" y="172" text-anchor="middle">B</text><rect x="572" y="102" width="27" height="56" class="f-ink"/><text x="585.5" y="134" text-anchor="middle" style="fill:var(--paper,#fff)">A</text><rect x="572" y="46" width="27" height="56" class="f-ink"/><text x="585.5" y="78" text-anchor="middle" style="fill:var(--paper,#fff)">B</text><rect x="572" y="39" width="27" height="7" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="585.5" y="172" text-anchor="middle">a</text><rect x="605" y="102" width="27" height="56" class="f-ink"/><text x="618.5" y="134" text-anchor="middle" style="fill:var(--paper,#fff)">B</text><rect x="605" y="95" width="27" height="7" class="f-fill" stroke="currentColor" stroke-width="0.8"/><rect x="605" y="88" width="27" height="7" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="618.5" y="172" text-anchor="middle">b</text><rect x="638" y="151" width="27" height="7" class="f-fill" stroke="currentColor" stroke-width="0.8"/><rect x="638" y="144" width="27" height="7" class="f-fill" stroke="currentColor" stroke-width="0.8"/><rect x="638" y="137" width="27" height="7" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="651.5" y="172" text-anchor="middle">y</text><line x1="470" y1="39" x2="670" y2="39" class="acc dash" stroke-width="1"/><text x="670" y="34" class="acc b" text-anchor="end">68 KB</text></svg>
```

**Figure 14.3.** Two branches, each with a large result in the middle that is soon made small. Below the names of the calls in their order. The columns are the blocks that are alive.

If one branch is finished before the other begins, only one of the large results has to be there. If both are computed side by side, both are. The answer is the same, and the arena is almost twice as large.

Finding the best order is like the problem of §11.4. How much is alive depends only on which calls are done, and not on the order in which they were done. So of all orders that lead to the same set of calls, only the one with the lowest peak has to be kept.

<!-- code:lib/order.js#bestOrder -->
```js
// nodes: { bytes, reads: [numbers of other nodes] }. What is alive
// depends only on which nodes are done, not on their order. So of all
// ways to the same set of nodes, keep the one with the lowest peak
function bestOrder(nodes) {
  const has = (set, i) => (set >> i) & 1;
  const alive = (set) => nodes.reduce((sum, node, i) => {
    const readers = nodes.filter((r) => r.reads.includes(i));
    const wanted = !readers.length
      || readers.some((r) => !has(set, nodes.indexOf(r)));
    return sum + (has(set, i) && wanted ? node.bytes : 0);
  }, 0);
  let ways = new Map([[0, { peak: 0, order: [] }]]);
  for (const _ of nodes) {
    const next = new Map();
    for (const [set, way] of ways) nodes.forEach((node, i) => {
      if (has(set, i) || node.reads.some((r) => !has(set, r))) return;
      const peak = Math.max(way.peak, alive(set) + node.bytes);
      const key = set | (1 << i);
      if (!(next.get(key)?.peak <= peak))
        next.set(key, { peak, order: [...way.order, i] });
    });
    ways = next;
  }
  return [...ways.values()][0];
}
```

The number of such sets grows quickly with the number of branches, but a network with a few of them is no problem. For larger ones there are approximations. [Steiner et al., 2022](lab:demo?id=olla) choose the order and the positions together, by solving a large system of inequalities, and report that training then takes about a third less memory on average.

> **Try it.** [This graph](lab:sketch?id=14-memory/order&branches=3) has three branches. Click the calls in an order of your own and see the peak. What is the worst that you can do?

## 14.8 How do we know that it is right?

A mistake in a memory plan is unpleasant. Nothing stops. One kernel writes over the numbers of another, and the answer is a little wrong, or very wrong, or right by chance. So the plan is checked twice.

The first check looks at the plan alone. For every pair of blocks with a call in common, it asks whether they share bytes. It does not matter how the plan was made. This check would also find a mistake in the planner.

<!-- code:lib/memory.js#overlaps -->
```js
// pairs of blocks that live at the same time and share bytes
function overlaps(sizes, life, at) {
  const bad = [];
  for (let b = 0; b < at.length; b++)
    for (let c = 0; c < b; c++)
      if (meet(life[b], life[c])
        && at[b] < at[c] + sizes[c] && at[c] < at[b] + sizes[b])
        bad.push([c, b]);
  return bad;
}
```

It relies on the lifetimes, though. If these are wrong, for example because somebody forgot the shortcut, the check is content with a plan that is broken. So the second check lets the engine run and makes the worst of every mistake. Before each call it fills all bytes that belong to no living block with NaN, the value that means *not a number*. Everything that is computed from a NaN is NaN again. If the engine reads a byte that it should not need any more, its scores are NaN.

<!-- code:lib/memory.js#poison -->
```js
// before every call, fill all bytes that belong to no living block with
// NaN. A block that is still needed and was forgotten is destroyed
function poison(program, plan) {
  const { life, at } = plan, { blocks } = program;
  return (t, when, memory) => {
    if (when === 'after') return;
    const bytes = new Uint8Array(memory.buffer);
    const saved = blocks.flatMap((b, i) => (b.kind !== 'weight'
      && life[i][0] <= t && t <= life[i][1]
      ? [[at[i], bytes.slice(at[i], at[i] + b.bytes)]] : []));
    bytes.fill(0xff, plan.base, plan.end);       // four 0xff are a NaN
    for (const [p, data] of saved) bytes.set(data, p);
  };
}
```

Our engine passes both. If the lifetime of the shortcut is shortened by hand to the end of convolution 2, the first check still passes, and the second finds it with the first picture. Both take a moment, and both belong in the test that every engine goes through (§3.7).

There was once a mistake that such a test would have found at once. An exercise in §9.7 speaks of a border that has to be 0. In fresh memory it is 0 by chance. In an arena, no memory is fresh.

## 14.9 What it brings

| | blocks | one request |
|---|---:|---:|
| a place for each block | {{kb(memory.engines.tuned.rows.apart.arena)}} | {{us(memory.us.apart, 0)}} |
| planned | {{kb(memory.engines.tuned.rows["improved+"].arena)}} | {{us(memory.us.planned, 0)}} |

The time is the same. Both arenas are larger than the first cache of the core and smaller than the second, so the kernels find their numbers equally fast. An engine whose blocks no longer fit into a cache can gain time as well.

It is useful to keep four kinds of memory apart, since each has its own owner and its own lifetime.

- **Weights** live as long as the engine. They are only read, so many requests can share them.
- **Tensors between kernels** live for a few calls. They go into the arena.
- **Workspace** lives inside one kernel. It goes into the arena too.
- **Persistent memory** is written during one request and read by the next. Our network has none. A network that writes text, word by word, has a lot of it (Chapter 19). It must not go into the arena.

The next chapter needs exactly this distinction. If two requests are to be answered at the same time, they can share the weights, and each needs an arena.

On a GPU the idea is the same, and memory is more often what is missing. One detail differs. The start of a block must be a multiple of a number that the device prescribes, in WebGPU usually 256 bytes, while our blocks start at multiples of 64, the length of a cache line. The planner rounds up all sizes, and the positions follow.

### Where the compiler stands

From here on the table begins with the engine of Chapter 11, which is still the fastest one, and shows the memory for everything but weights.

```text
$ minirt time pictures.onnx --chapter 14
{{stand(14)}}
```

## 14.10 Toward a reusable API

```js
// lib/program.js: calls and blocks, before anything has a place
programOf(problem, chosen, { param, result, types })
                          // → { blocks, calls, kernels, … }
runner(program, at)       // → run(input); at: position of each block
// lib/memory.js
lifetimes(program)                  // → [first, last] for each
planOf(program, { method, share })  // → { at, arena, needed, … }
overlaps(sizes, life, at)           // → pairs that must not be
poison(program, plan)               // for runner(…, { watch })
// lib/order.js
bestOrder(nodes)                    // → { peak, order }
```

The engine is now a list of calls, a list of kernels, a few numbers and the weights. All of this can be written into a file. In Chapter 2 it was, and since Chapter 6 it no longer is. The next chapter makes up for it.

## Key points

- A block of memory is needed from the first call that uses it to the last. Blocks whose lifetimes have no call in common may share bytes.
- The most that is alive at the same time is a lower bound for every plan. In our engine it is less than a fifth of all blocks together.
- A compiler knows all future requests for memory. It can place the largest blocks first, which an allocator cannot.
- A kernel may overwrite its input if result number i needs only number i of it, and if the schedule writes each result once.
- Workspace belongs into the same plan. In our engine it is three quarters of everything.
- A plan needs two tests: one for overlaps, and one that destroys dead memory while the engine runs.

## Further reading

- [Efficient Memory Management for Deep Neural Net Inference](lab:demo?id=pisarchyk) compares ways to share memory between tensors, among them the largest first.
- [OLLA](lab:demo?id=olla) chooses order and positions together, exactly.
- [AITemplate’s memory planner](lab:demo?id=aitmemory) is a few hundred lines of Python and can be read in one go. It treats weights, workspace and views apart.
- [How TensorRT Works](lab:demo?id=trthow) says which memory an engine takes when it is built, loaded and run.
- [Dynamic Storage Allocation](lab:demo?id=wilson) surveys the allocators that do not know the future, and why fragmentation is hard to predict.
