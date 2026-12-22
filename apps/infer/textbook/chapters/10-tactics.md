# Tactics and the auto-tuner

By now there are more ways to compute a kernel than anyone wants to compare by hand. For the second convolution of our network, the tactics of the last chapter give {{tune.steps[2].candidates}} different kernels. This chapter lets the compiler try them all, on the machine on which the engine will run, and keep the fastest. TensorRT works like this, and it is the reason why building an engine with it can take minutes.

Trying things and reading a clock sounds simple, and the program is short. The difficulty is that a clock does not tell the truth every time. Two kernels that differ by three percent change places from one measurement to the next. So a good part of this chapter is about measuring little, measuring fairly, and remembering what was measured.

## 10.1 A list of ways

A **tactic** is a way to compute a kernel, together with the sizes that are worth trying. The word is TensorRT's. In our compiler, a tactic is a name, a list of sizes, and a function that makes a schedule or a recipe from them:

<!-- code:lib/tuner.js#tactics -->
```js
// a tactic: a name, the sizes to try, and a function from sizes to
// (kernel) → schedule or recipe, or null if it does not apply
const TACTICS = [
  { name: 'direct', make: C.direct, sizes: [{ D: 1, Q: 16 },
    { D: 1, Q: 8 }, { D: 2, Q: 8 }, { D: 4, Q: 4 }] },
  { name: 'im2col', make: C.im2col, sizes: [{ D: 2, Q: 16 },
    { D: 1, Q: 16 }, { D: 3, Q: 12 }, { D: 2, Q: 8 }, { D: 4, Q: 8 }] },
  { name: 'winograd', make: ({ m }) => C.winograd(m),
    sizes: [{ m: 2 }, { m: 4 }] },
  { name: 'channels last', make: C.channelsLast, sizes: [
    { Q: 4, D: 8 }, { Q: 2, D: 16 }, { Q: 1, D: 16 }, { Q: 6, D: 8 }] },
  { name: 'matmul', make: matmul, sizes: [1, 2, 3, 4].flatMap((R) =>
    [8, 12, 16].filter((C) => R * C <= 48).flatMap((C) =>
      [false, true].map((packed) => ({ R, C, packed })))) },
  { name: 'reduce', make: reduce, sizes: [{ W: 16 }, { W: 8 }] },
  { name: 'walk', make: walk, sizes: [{ W: 8 }, { W: 4 }] },
  { name: 'plain', make: () => () => null, sizes: [{}] },
];
```

A tactic decides itself whether it applies. If a kernel has no filter of 3 × 3, `winograd` returns null. All that apply, with all their sizes, are the candidates for a kernel:

<!-- code:lib/tuner.js#candidates -->
```js
function candidates(kernel, tactics = TACTICS) {
  const list = [];
  for (const t of tactics)
    for (const s of t.sizes) {
      const choice = t.make(s)(kernel);
      if (choice || t.name === 'plain')
        list.push({ name: label(t, s), tactic: t.name, choice });
    }
  return list;
}
```

The last tactic, `plain`, always applies. It takes the loops as they come. So there is always at least one candidate, and a new kind of kernel works before anyone has thought about it. For the 11 kernels of our network the list gives {{tune.candidates}} candidates.

This arrangement has a pleasant property. If somebody has an idea for a faster kernel, he adds a tactic to the list. If the idea is good, engines become faster. If it is bad, the builds take a little longer, and nothing else happens.

## 10.2 Reading the clock

Each candidate is built alone, with a memory of its own. The weights are the real ones, and the other inputs are filled with numbers between −1 and 1. Then it runs repeatedly, and one sample is the average over enough runs to move the clock by a millisecond:

<!-- code:lib/tuner.js#clock -->
```js
// one sample: repeat until the clock has moved far enough; µs per run
function sample(run, { atLeast = 1 } = {}) {
  let n = 1;
  for (;;) {
    const start = performance.now();
    for (let i = 0; i < n; i++) run();
    const ms = performance.now() - start;
    if (ms >= atLeast) return 1000 * ms / n;
    n = Math.ceil(n * Math.max(2, 1.2 * atLeast / Math.max(ms, 0.01)));
  }
}
```

What does such a sample say? Here are 600 runs of one kernel, each timed by itself: the fastest took {{us(tune.spread.min, 1)}}, the median is {{us(tune.spread.median, 1)}}, one in a hundred took more than {{us(tune.spread.p99, 0)}}, and the slowest {{us(tune.spread.max, 0)}}.

<!-- fig:10-tactics/spread -->
```svg
<svg viewBox="0 0 680 204" font-size="11">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>
<text x="20" y="18" class="b">600 runs of one kernel</text><rect x="26.5" y="53.8" width="5.5" height="124.2" class="f-acc" /><rect x="33" y="48" width="5.5" height="130" class="f-ink" style="fill-opacity:0.6"/><rect x="39.6" y="141.4" width="5.5" height="36.6" class="f-ink" style="fill-opacity:0.6"/><rect x="46.1" y="156.4" width="5.5" height="21.6" class="f-ink" style="fill-opacity:0.6"/><rect x="52.6" y="147.4" width="5.5" height="30.6" class="f-ink" style="fill-opacity:0.6"/><rect x="59.1" y="154.9" width="5.5" height="23.1" class="f-ink" style="fill-opacity:0.6"/><rect x="65.7" y="159.7" width="5.5" height="18.3" class="f-ink" style="fill-opacity:0.6"/><rect x="72.2" y="158" width="5.5" height="20" class="f-ink" style="fill-opacity:0.6"/><rect x="78.7" y="159.7" width="5.5" height="18.3" class="f-ink" style="fill-opacity:0.6"/><rect x="85.2" y="166.4" width="5.5" height="11.6" class="f-ink" style="fill-opacity:0.6"/><rect x="91.7" y="161.7" width="5.5" height="16.3" class="f-ink" style="fill-opacity:0.6"/><rect x="104.8" y="169.8" width="5.5" height="8.2" class="f-ink" style="fill-opacity:0.6"/><rect x="111.3" y="169.8" width="5.5" height="8.2" class="f-ink" style="fill-opacity:0.6"/><rect x="124.3" y="163.8" width="5.5" height="14.2" class="f-ink" style="fill-opacity:0.6"/><rect x="137.4" y="161.7" width="5.5" height="16.3" class="f-ink" style="fill-opacity:0.6"/><rect x="143.9" y="159.7" width="5.5" height="18.3" class="f-ink" style="fill-opacity:0.6"/><rect x="150.4" y="158" width="5.5" height="20" class="f-ink" style="fill-opacity:0.6"/><rect x="157" y="159.7" width="5.5" height="18.3" class="f-ink" style="fill-opacity:0.6"/><rect x="163.5" y="161.7" width="5.5" height="16.3" class="f-ink" style="fill-opacity:0.6"/><rect x="189.6" y="169.8" width="5.5" height="8.2" class="f-ink" style="fill-opacity:0.6"/><rect x="202.6" y="169.8" width="5.5" height="8.2" class="f-ink" style="fill-opacity:0.6"/><rect x="209.1" y="169.8" width="5.5" height="8.2" class="f-ink" style="fill-opacity:0.6"/><rect x="215.7" y="166.4" width="5.5" height="11.6" class="f-ink" style="fill-opacity:0.6"/><rect x="228.7" y="169.8" width="5.5" height="8.2" class="f-ink" style="fill-opacity:0.6"/><rect x="287.4" y="169.8" width="5.5" height="8.2" class="f-ink" style="fill-opacity:0.6"/><rect x="293.9" y="169.8" width="5.5" height="8.2" class="f-ink" style="fill-opacity:0.6"/><rect x="307" y="169.8" width="5.5" height="8.2" class="f-ink" style="fill-opacity:0.6"/><rect x="313.5" y="156.4" width="5.5" height="21.6" class="f-ink" style="fill-opacity:0.6"/><line x1="20" y1="178" x2="320" y2="178" class="ink" stroke-width="1"/><text x="20" y="194" class="acc b">24.2 µs</text><text x="320" y="194" class="mut" text-anchor="end">53 µs and more</text><text x="320" y="40" class="mut" text-anchor="end" font-size="9.5">heights: square root of the count</text><text x="380" y="18" class="b">the first 60 runs of another</text><rect x="380" y="50.3" width="3.6" height="127.7" class="f-acc"/><rect x="384.7" y="61.6" width="3.6" height="116.4" class="f-ink" style="fill-opacity:0.6"/><rect x="389.3" y="105.9" width="3.6" height="72.1" class="f-ink" style="fill-opacity:0.6"/><rect x="394" y="108" width="3.6" height="70" class="f-ink" style="fill-opacity:0.6"/><rect x="398.7" y="108.1" width="3.6" height="69.9" class="f-ink" style="fill-opacity:0.6"/><rect x="403.3" y="105.8" width="3.6" height="72.2" class="f-ink" style="fill-opacity:0.6"/><rect x="408" y="107.3" width="3.6" height="70.7" class="f-ink" style="fill-opacity:0.6"/><rect x="412.7" y="106.6" width="3.6" height="71.4" class="f-ink" style="fill-opacity:0.6"/><rect x="417.3" y="107.9" width="3.6" height="70.1" class="f-ink" style="fill-opacity:0.6"/><rect x="422" y="106.6" width="3.6" height="71.4" class="f-ink" style="fill-opacity:0.6"/><rect x="426.7" y="105.9" width="3.6" height="72.1" class="f-ink" style="fill-opacity:0.6"/><rect x="431.3" y="108.7" width="3.6" height="69.3" class="f-ink" style="fill-opacity:0.6"/><rect x="436" y="110.2" width="3.6" height="67.8" class="f-ink" style="fill-opacity:0.6"/><rect x="440.7" y="107.9" width="3.6" height="70.1" class="f-ink" style="fill-opacity:0.6"/><rect x="445.3" y="108.3" width="3.6" height="69.7" class="f-ink" style="fill-opacity:0.6"/><rect x="450" y="109.3" width="3.6" height="68.7" class="f-ink" style="fill-opacity:0.6"/><rect x="454.7" y="109.4" width="3.6" height="68.6" class="f-ink" style="fill-opacity:0.6"/><rect x="459.3" y="76" width="3.6" height="102" class="f-ink" style="fill-opacity:0.6"/><rect x="464" y="76.1" width="3.6" height="101.9" class="f-ink" style="fill-opacity:0.6"/><rect x="468.7" y="85.9" width="3.6" height="92.1" class="f-ink" style="fill-opacity:0.6"/><rect x="473.3" y="107.9" width="3.6" height="70.1" class="f-ink" style="fill-opacity:0.6"/><rect x="478" y="107.9" width="3.6" height="70.1" class="f-ink" style="fill-opacity:0.6"/><rect x="482.7" y="106.9" width="3.6" height="71.1" class="f-ink" style="fill-opacity:0.6"/><rect x="487.3" y="109.4" width="3.6" height="68.6" class="f-ink" style="fill-opacity:0.6"/><rect x="492" y="106.9" width="3.6" height="71.1" class="f-ink" style="fill-opacity:0.6"/><rect x="496.7" y="106.6" width="3.6" height="71.4" class="f-ink" style="fill-opacity:0.6"/><rect x="501.3" y="109.3" width="3.6" height="68.7" class="f-ink" style="fill-opacity:0.6"/><rect x="506" y="108" width="3.6" height="70" class="f-ink" style="fill-opacity:0.6"/><rect x="510.7" y="109.4" width="3.6" height="68.6" class="f-ink" style="fill-opacity:0.6"/><rect x="515.3" y="107.6" width="3.6" height="70.4" class="f-ink" style="fill-opacity:0.6"/><rect x="520" y="109.4" width="3.6" height="68.6" class="f-ink" style="fill-opacity:0.6"/><rect x="524.7" y="107.4" width="3.6" height="70.6" class="f-ink" style="fill-opacity:0.6"/><rect x="529.3" y="106.3" width="3.6" height="71.7" class="f-ink" style="fill-opacity:0.6"/><rect x="534" y="107.9" width="3.6" height="70.1" class="f-ink" style="fill-opacity:0.6"/><rect x="538.7" y="107.4" width="3.6" height="70.6" class="f-ink" style="fill-opacity:0.6"/><rect x="543.3" y="108.6" width="3.6" height="69.4" class="f-ink" style="fill-opacity:0.6"/><rect x="548" y="104.4" width="3.6" height="73.6" class="f-ink" style="fill-opacity:0.6"/><rect x="552.7" y="100.7" width="3.6" height="77.3" class="f-ink" style="fill-opacity:0.6"/><rect x="557.3" y="87.6" width="3.6" height="90.4" class="f-ink" style="fill-opacity:0.6"/><rect x="562" y="110" width="3.6" height="68" class="f-ink" style="fill-opacity:0.6"/><rect x="566.7" y="108.3" width="3.6" height="69.7" class="f-ink" style="fill-opacity:0.6"/><rect x="571.3" y="107.9" width="3.6" height="70.1" class="f-ink" style="fill-opacity:0.6"/><rect x="576" y="107.7" width="3.6" height="70.3" class="f-ink" style="fill-opacity:0.6"/><rect x="580.7" y="107" width="3.6" height="71" class="f-ink" style="fill-opacity:0.6"/><rect x="585.3" y="107.9" width="3.6" height="70.1" class="f-ink" style="fill-opacity:0.6"/><rect x="590" y="97.2" width="3.6" height="80.8" class="f-ink" style="fill-opacity:0.6"/><rect x="594.7" y="106" width="3.6" height="72" class="f-ink" style="fill-opacity:0.6"/><rect x="599.3" y="108.4" width="3.6" height="69.6" class="f-ink" style="fill-opacity:0.6"/><rect x="604" y="106.7" width="3.6" height="71.3" class="f-ink" style="fill-opacity:0.6"/><rect x="608.7" y="110" width="3.6" height="68" class="f-ink" style="fill-opacity:0.6"/><rect x="613.3" y="107.4" width="3.6" height="70.6" class="f-ink" style="fill-opacity:0.6"/><rect x="618" y="107" width="3.6" height="71" class="f-ink" style="fill-opacity:0.6"/><rect x="622.7" y="108" width="3.6" height="70" class="f-ink" style="fill-opacity:0.6"/><rect x="627.3" y="106.5" width="3.6" height="71.5" class="f-ink" style="fill-opacity:0.6"/><rect x="632" y="105.9" width="3.6" height="72.1" class="f-ink" style="fill-opacity:0.6"/><rect x="636.7" y="106.9" width="3.6" height="71.1" class="f-ink" style="fill-opacity:0.6"/><rect x="641.3" y="100.9" width="3.6" height="77.1" class="f-ink" style="fill-opacity:0.6"/><rect x="646" y="38" width="3.6" height="140" class="f-ink" style="fill-opacity:0.6"/><rect x="650.7" y="106.5" width="3.6" height="71.5" class="f-ink" style="fill-opacity:0.6"/><rect x="655.3" y="106.3" width="3.6" height="71.7" class="f-ink" style="fill-opacity:0.6"/><line x1="380" y1="178" x2="660" y2="178" class="ink" stroke-width="1"/><text x="380" y="194" class="acc b">first: 91 µs</text><text x="660" y="194" class="mut" text-anchor="end">run 60</text></svg>
```

**Figure 10.1.** Left, the times of 600 runs of one kernel. Most lie close together, and the others are slower. Right, the first 60 runs of another kernel, just after it was built.

Everything that disturbs a measurement makes it longer: another program, the operating system, a cache that was emptied. Nothing makes the arithmetic faster than it is. So for the comparison of kernels, the smallest time is the most useful one. It is the time that is least disturbed. For promises to users, it would be the wrong choice (§1.3).

The right half of the figure shows a trap. The first run took {{us(tune.cold[0], 0)}}, later ones about {{us(tune.cold[20], 0)}}. The browser translates WebAssembly quickly at first, into code that is not very good, and improves it while the kernel is already running. The first version of our tuner took one sample per candidate and chose bad kernels, because it compared how fast candidates were in their first millisecond. Now each candidate runs for a few milliseconds before the clock counts. On a GPU, the first launch of a kernel is slow for other reasons, with the same consequence.

> **Exercise.** Two kernels take 20.0 and 20.4 µs. A sample is disturbed with a probability of 10 %, and is then 5 % longer. You take one sample of each and keep the faster. How often do you choose the wrong one? The slower one wins only if the faster is disturbed and the slower is not: 0.1 · 0.9 = 9 %. With the smaller of two samples each, it needs both samples of the faster to be disturbed and not both of the slower: 0.01 · 0.99, about 1 %.

## 10.3 Too close to call

How reliable is the choice? For the larger matrix product of the network there are {{tune.repeat.matmul.n}} candidates. The choice was repeated twenty times, once with a single short sample for each, and once with four more samples for those that came near the best:

| | chosen, and how often | worst loss |
|---|---|---:|
| one short sample | {{choices(tune.repeat.matmul.once)}} | {{pct(tune.repeat.matmul.once.loss)}} |
| more for the best | {{choices(tune.repeat.matmul.careful)}} | {{pct(tune.repeat.matmul.careful.loss)}} |

The loss says how much slower the worst of the twenty choices is than the best candidate. The choice changes all the time, and it hardly matters. Kernels that take turns at the top are equally fast.

It is different when one candidate is clearly better. For the fifth convolution, the choice from {{tune.repeat.conv.n}} candidates was: {{choices(tune.repeat.conv.careful)}}.

This suggests how to treat ties. If several candidates lie within two percent of the best, the tuner takes the one that comes first in the list. Then small disturbances do not change the choice as often, and simpler tactics, which stand first, win if they are as good.

> **Try it.** In [the noise sketch](lab:sketch?id=10-tactics/noise&difference=3&samples=1) two kernels with a known difference are compared again and again under realistic disturbances. See how many samples it takes until the faster one wins 99 times in 100, and compare the smallest time with the average.

## 10.4 Not everything has to be measured

{{tune.candidates}} candidates with five samples each would be {{tune.fullSamples}} samples. Two observations save more than half of them.

**Some candidates cannot win.** A kernel that does 1.2 million operations cannot take less than 39 µs on a core that does 30 GFLOP/s. If Winograd's method has already been measured with 27 µs, there is no need to build the direct kernel. This bound is computed from the description, without running anything:

<!-- code:lib/tuner.js#bound -->
```js
// no kernel is faster than its arithmetic at the peak rate
function atLeast(kernel, choice, peak) {
  const parts = choice?.parts ?? [{ d: kernel.d }];
  let flop = 0;
  for (const p of parts) {
    const d = p.d ?? N.parse(p.text);
    if (!d.sum || p.literals) continue;     // count only the products
    const shapes = { ...kernel.shapes, ...choice?.temps,
      ...constShapes(choice), ...p.shapes };
    const n = Object.values(extents(d, shapes));
    flop += 2 * n.reduce((a, b) => a * b, 1);
  }
  return flop / (peak * 1e3);                // µs
}
```

It is a safe argument: a skipped candidate would really have been slower. Only the peak rate has to be right, and it was itself measured. The tuner takes 40 GFLOP/s to be on the safe side. With 30, the fastest kernel for the average would seem to break the limit. The model of §7.6 could be used in the same way, but it only estimates. A good candidate that the model misjudges would be lost.

**Most are far from the best.** One sample is enough to see that a kernel is twice as slow. Only those within 30 % of the best get more samples.

<!-- code:lib/tuner.js#tune -->
```js
// choose for one kernel. First one short sample each, then more for
// those that came close to the best
function tune(kernel, { peak = 40, near = 1.3, rounds = 4,
  time = sample, tactics = TACTICS } = {}) {
  const all = candidates(kernel, tactics).map((c) =>
    ({ ...c, bound: atLeast(kernel, c.choice, peak), us: Infinity }));
  let best = Infinity, runs = 0;
  const measure = (c, options) => {
    if (!c.step) {
      c.step = alone(kernel, c.choice);
      time(c.step.run, { atLeast: 5 });   // warm up; not counted
    }
    c.us = Math.min(c.us, time(c.step.run, options));
    best = Math.min(best, c.us);
    runs++;
  };
  for (const c of all)
    if (c.bound < best) measure(c, { atLeast: 0.5 });
    else c.skipped = true;
  const close = all.filter((c) => c.us < near * best);
  for (let r = 0; r < rounds; r++)
    for (const c of close) measure(c);
  const order = all.filter((c) => !c.skipped)
    .sort((a, b) => a.us - b.us);
  // of those that cannot be told apart, take the first in the list
  const winner = all.find((c) => c.us <= 1.02 * order[0].us);
  return { winner, order, all, runs };
}
```

For our network, {{tune.skipped}} candidates were skipped and {{tune.samples}} samples taken.

> **Try it.** [The tuner](lab:sketch?id=10-tactics/tune&kernel=convolution%205) runs in this page. Choose a kernel and watch the candidates being built, timed and dropped on your own machine. The winner may not be the book's. In [the tactics playground](lab:play?id=tuner) you can write a tactic of your own and enter it in the contest.

## 10.5 What was measured once

Networks repeat themselves. A large one may contain the same convolution forty times, with other weights. And the same network is built again after every change. Measuring the same kernel again would be a waste. So the results are kept in a **timing cache**:

<!-- code:lib/tuner.js#timings -->
```js
// timings are kept under everything that they depend on
class TimingCache {
  constructor(machine, entries = {}) {
    Object.assign(this, { machine, entries, hits: 0, misses: 0 });
  }
  key(kernel) {
    return JSON.stringify([VERSION, this.machine, kernel.text,
      kernel.shapes]);
  }
  tune(kernel, options) {
    const k = this.key(kernel);
    if (this.entries[k]) this.hits++;
    else {
      this.misses++;
      const { winner, order } = tune(kernel, options);
      this.entries[k] = { name: winner.name,
        times: order.map((c) => [c.name, c.us]) };
    }
    return this.entries[k];
  }
  // for build() of lib/engine7.js
  choose(options) {
    return (kernel) => {
      const { name } = this.tune(kernel, options);
      return candidates(kernel).find((c) => c.name === name).choice;
    };
  }
}
```

The important part is the key. It has to contain everything on which the result depends. If something is missing, the cache answers with a time that belongs to another situation, and nobody notices. The engine still gives right answers, only more slowly. These have to be in it:

- the description of the kernel with its epilogue, and all shapes;
- the machine, down to the browser or the driver, since these translate the code;
- the version of the tactics, which must change whenever one of them does.

The weights are not in the key. Their values do not change the time. There is one exception to keep in mind: numbers that are written into the code as literals (§9.4), and very small numbers, which some processors handle slowly.

With an empty cache, the build of our engine took {{n(tune.build / 1000, 1)}} seconds. Repeated with the filled cache, it took {{ms(tune.again, 0)}}. TensorRT has a cache of the same kind and can write it to a file, and its documentation says for which changes it becomes invalid ([NVIDIA](lab:demo?id=trtcache)).

## 10.6 What the tuner chose

| kernel | tactic | time | best of another tactic |
|---|---|---:|---|
| convolution 1 | {{tune.steps[1].name}} | {{us(tune.steps[1].us, 0)}} | {{tune.steps[1].second[0]}}, {{us(tune.steps[1].second[1], 0)}} |
| convolution 2 | {{tune.steps[2].name}} | {{us(tune.steps[2].us, 0)}} | {{tune.steps[2].second[0]}}, {{us(tune.steps[2].second[1], 0)}} |
| convolution 3 | {{tune.steps[3].name}} | {{us(tune.steps[3].us, 0)}} | {{tune.steps[3].second[0]}}, {{us(tune.steps[3].second[1], 0)}} |
| convolution 4 | {{tune.steps[4].name}} | {{us(tune.steps[4].us, 0)}} | {{tune.steps[4].second[0]}}, {{us(tune.steps[4].second[1], 0)}} |
| convolution 5 | {{tune.steps[5].name}} | {{us(tune.steps[5].us, 0)}} | {{tune.steps[5].second[0]}}, {{us(tune.steps[5].second[1], 0)}} |
| convolution 6 | {{tune.steps[6].name}} | {{us(tune.steps[6].us, 0)}} | {{tune.steps[6].second[0]}}, {{us(tune.steps[6].second[1], 0)}} |
| matrix product 1 | {{tune.steps[7].name}} | {{us(tune.steps[7].us, 0)}} | {{tune.steps[7].second[0]}}, {{us(tune.steps[7].second[1], 0)}} |
| matrix product 2 | {{tune.steps[8].name}} | {{us(tune.steps[8].us, 0)}} | {{tune.steps[8].second[0]}}, {{us(tune.steps[8].second[1], 0)}} |
| average | {{tune.steps[9].name}} | {{us(tune.steps[9].us, 1)}} | {{tune.steps[9].second[0]}}, {{us(tune.steps[9].second[1], 1)}} |

The engine with the schedules of Chapter 6 took {{us(tune.hand, 0)}} per request. The tuned one takes {{us(tune.tuned, 0)}}.

The average at the end of the network is worth a look. Nobody had paid attention to it, because it is a small kernel. The tuner found that it runs many times faster if the channels are its vector loop. A program that tries everything does not get tired of small things.

One warning. The sum of the times in the table is not the time of the engine. A kernel that is timed alone finds its inputs in the cache, since it has just used them. In the engine, other kernels have run in between and have used the cache for themselves. A recipe with a large workspace suffers more from this than a direct kernel, and the tuner does not see it.

## 10.7 Two builds, two engines

If the choice depends on a clock, then two builds of the same network can give two different engines. Both are correct, but not to the same bit, since Winograd's method rounds differently from the direct way. For somebody who tests with fixed expected values this looks like a mistake that comes and goes. NVIDIA's documentation warns that repeated builds will typically not return bit-identical results ([NVIDIA](lab:demo?id=trtdeterminism)).

There are three ways to live with it:

- **Compare with tolerances.** The tests of this book do so since §2.8.
- **Keep the choices.** The names of the chosen tactics are written into the engine file or kept in the timing cache. Whoever needs the same engine again builds it from them.
- **Build once.** The engine that was tested is the one that is delivered. It is not built again on every machine, unless the machines differ.

## 10.8 When the list is too long

Our tactics try a few sizes each. There could be many more. A schedule for a convolution has six loops that can be ordered in 720 ways, each with tiles of various sizes. Nobody can time them all.

One way to search is to start anywhere and to walk to the best neighbour as long as there is a better one:

<!-- code:lib/tuner.js#climb -->
```js
// start somewhere; go to the best neighbour as long as it is better
function climb(start, neighbours, time) {
  const seen = new Map();
  const look = (p) => {
    const k = String(p);
    if (!seen.has(k)) seen.set(k, time(p));
    return seen.get(k);
  };
  const path = [start];
  for (let here = start; ;) {
    const next = neighbours(here).reduce((a, b) =>
      (look(b) < look(a) ? b : a), here);
    if (next === here) return { best: here, path, tried: seen.size };
    path.push(here = next);
  }
}
```

Take the register tiles of Figure 8.2. Neighbours of a tile are those with one row or one vector more or less. Starting from a single row and a single vector, the search timed {{tune.climb.tried}} of the {{tune.climb.all}} tiles and stopped at {{tune.climb.best[0]}} × {{tune.climb.best[1]}}, which reaches {{pct(tune.climb.share)}} of the speed of the best tile.

Such a walk can end on a small hill, where all neighbours are worse although a better tile exists further away. Common remedies are to start from several places, or to keep the best few instead of one, which is called beam search. AutoTVM trains a small model on the times measured so far and lets it choose what to time next ([Chen et al., 2018](lab:demo?id=autotvm)). They all rest on the same loop: propose, generate, measure, remember.

> **Try it.** [This sketch](lab:sketch?id=10-tactics/climb&rows=1&vectors=1) walks over the measured tiles from any start. Find a start from which it does not reach the best one.

## 10.9 Toward a reusable API

```js
// lib/tuner.js
TACTICS                          // [{ name, sizes, make }]
candidates(kernel, tactics)      // → [{ name, choice }]
tune(kernel, { peak, near, rounds })
                                 // → { winner, order, all, runs }
new TimingCache(machine, entries)
cache.choose()                   // for build() of lib/engine7.js
climb(start, neighbours, time)   // → { best, path, tried }
```

The tuner decides for each kernel as if it were alone. If it chooses channels last for one convolution, it accepts that the picture is converted to this layout and back. If the next kernel would like channels last too, two conversions could be saved. The next chapter decides for all kernels together.

## Key points

- A tactic is a way to compute a kernel with the sizes that are worth trying. The compiler builds and times all candidates.
- Disturbances only make measurements longer, so candidates are compared by their smallest times, after a warm-up.
- Candidates that lie closer together than the noise cannot be told apart, and need not be.
- A lower bound for the time excludes candidates without measuring them. One quick sample excludes most of the others.
- Timings are kept under a key that contains everything they depend on.
- Two builds may choose differently. If that matters, keep the choices.

## Further reading

- [ATLAS](lab:demo?id=atlas) did this for matrix products in the 1990s: it generated kernels, timed them on the user's machine, and kept the best.
- [Learning to Optimize Tensor Programs](lab:demo?id=autotvm) replaces most measurements by predictions of a model that learns while it searches.
- [Optimizing Builder Performance](lab:demo?id=trtcache) describes TensorRT's timing cache and how to limit the search.
- [Algorithm Selection and Reproducible Builds](lab:demo?id=trtdeterminism) explains how to get the same engine twice.
- [Producing Wrong Data Without Doing Anything Obviously Wrong!](lab:demo?id=wrongdata) shows how measurements of programs mislead, with examples that are hard to believe.
