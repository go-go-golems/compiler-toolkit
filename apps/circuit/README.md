# Circuits and audio kernels

[Applications](../README.md) · [Mid](../../packages/mid/README.md) · [Wasm backend](../../packages/backend/README.md)

A circuit simulator solves the same system of equations for every sample of sound, and again for every try of Newton's method. The wiring never changes, so the path through the elimination never changes either. This compiler walks that path once, on symbols, and keeps the arithmetic. A second front end takes audio kernels in checked JavaScript. Both produce the same IR, and one lowering writes code for five targets.

| Target | From | Used for |
| --- | --- | --- |
| WebAssembly, one 64-bit lane | any kernel | an AudioWorklet: a pedal that plays while its knobs turn |
| WebAssembly SIMD, `f64x2` or `f32x4` | any kernel; `f32x4` for plane kernels | several settings of a circuit, or successive frequencies, at once |
| GLSL ES 3.00 | circuits, for a small signal | `vec2 H(vec2 s)` for a fragment shader: one solution per pixel |
| WGSL | the same | a compute shader, one invocation per copy of the circuit |
| JavaScript | any kernel | reading, and a reference with the same bits |

`npm run -s example -w apps/circuit` compiles a diode clipper with a volume control and prints what runs once per knob, per sample and per try.

## A resistor and a diode

```js
import { compiler, Engine, simulate } from '@go-go-golems/ctk-circuit';

// 2.2 kΩ into a silicon diode; node 0 is ground
const net = {
  names: ['0', 'in', 'out'],
  parts: [
    { kind: 'V', a: 1, b: 0, v: 'signal' },
    { kind: 'R', a: 1, b: 2, v: 2200 },
    { kind: 'D', a: 2, b: 0, v: { Is: 2.52e-9, n: 1.752 } },
  ],
};
const g = compiler({ net, opts: { probe: ['out'] } });
const engine = new Engine(g.get('opt').kernel, g.get('wasm'));
const V0 = (t) => 2 * Math.sin(2 * Math.PI * 440 * t);

const peak = (R1) => {
  const o = { fs: 48000, n: 480 };
  const { out } = simulate(engine, [{ R1 }], { V0 }, o);
  return Math.max(...out[0][0]).toFixed(3);
};
console.log(peak(2200), peak(22e3)); // 0.561 0.461
```

Save it at the repository root as `clip.mjs` and run `node --conditions=ctk-source clip.mjs`. The resistor is a knob, so its second value compiles nothing. Parts are called by their kind and their place in the list (`V0`, `R1`), unless they bring a name of their own and `named: true` asks for it.

`compiler` returns a [stage graph](../../packages/toolkit/docs/guide.md#15-the-stage-graph). A page that draws a frequency response asks for a shader and never builds an audio kernel:

```js
const plane = { net: filter, opts: { probe: ['out'] }, plane: true };
compiler(plane).get('glsl').source;  // vec2 H(vec2 s) { … }
compiler({ js: source }).get('wasm'); // a kernel in JavaScript

const outputs = g.stages().filter((s) => s.label !== undefined);
outputs.map((s) => [s.name, s.help().summary, s.runs]); // compiles nothing
```

## Rates

The IR has one block and no control flow. What a value costs depends on how often it can change:

| Level | Leaves | Runs |
| --- | --- | --- |
| `knob` | component values, controls | once per block of samples |
| `point` | inputs, remembered state, or the frequency `s` | once per sample, or per frequency |
| `try` | the voltage a nonlinear part is linearized at | once per Newton iteration |
| `after` | values of the loop that only outputs and state need | once the iteration agrees |

A value has the highest rate among its arguments ([`levels.ts`](src/levels.ts)). No annotation says so. In a kernel such as

```js
let cutoff = 800;   // @knob 20 .. 20000
let v = 0;          // assigned in the kernel, so it is state

function tick(x) {
  'use kernel';
  // moves to the knob level by itself
  const a = 1 - Math.exp(-2 * Math.PI * cutoff / FS);
  v += a * (x - v);
  return v;
}
```

the exponential leaves the sample loop because nothing in it is faster than the knob.

## The order of elimination

[`netlist.ts`](src/netlist.ts) stamps the parts of a circuit into a table of symbolic entries and eliminates unknowns. Two decisions that a numeric solver makes again for every sample are made here, once.

- **Which unknown next.** The one whose elimination costs least, where an operation in the Newton loop counts forty times one in the sample loop. Linear rows go first, so what stays inside the loop is the smallest system there is, usually one equation per nonlinear voltage. A guitar with a booster, a clipper, a tone control and a volume has thirteen unknowns, and a try solves for two of them.
- **Whether a pivot is safe.** Every entry carries what it comes to at twelve settings: nominal, and knobs and guesses scattered around it. A pivot has to be large within its row or its column at all twelve.

Entries stay lists of terms until their last use. Added up then, slowest first, their constants meet and fold.

For the shaders, whose numbers have 24 bits, resistor currents are unknowns of their own. A 1 Ω resistor then enters as 1, and not as a conductance a million times its neighbour's. Far below the loudest setting fewer digits are left. With its volume at zero, the fuzz in the tests is off by up to 1 %.

## Transistors, JFETs and tubes

A part with three ends takes a control `g` beside its ends `a` and `b`, and its numbers in `v`: `{ kind: 'Q', a: collector, b: emitter, g: base, v: { Is: 1e-14, bf: 200, br: 2, va: 75 } }`. With `p: true` all voltages and currents are turned around, for a PNP transistor or a P-channel JFET. Each number is a knob of its own (`Q3.bf`), so another transistor of the same polarity compiles nothing. A netlist that lacks one is refused: `Q3: it lacks the number va (Early voltage)`.

[`laws/devices.ts`](src/laws/devices.ts) has the laws as text: Ebers and Moll with the Early effect, the square law, Koren's triode, and his pentode with a screen at a fixed voltage and a simpler knee. A law gives up to three currents. In the loop, every current is the plane that touches it at the last guess, and its slopes are derived from the formula ([below](#a-device-of-your-own)).

A small signal sees only these slopes. `slopesOf(parts, volts)` returns them, for diodes too, at the voltages where the circuit rests, as the knobs that a plane kernel asks for.

`A` is a transconductance amplifier such as half of an LM13700: `a` is its output, `p` and `m` are its inputs, `c` its control input and `b` the supply below. The current that flows in at `c` through a diode `{ Is, n }` is the most that the output gives, and tanh of the input voltage says how much of it. Its input currents and the limits of its output are left out. It has five ends, so its formulas are in [`ota.ts`](src/ota.ts) and not a text, and no law of your own can be called `A`.

This program finds where a stage with one transistor rests, and how much louder it makes a quiet tone. Two kernels serve all three transistors.

```js
import {
  compiler, Engine, knobsOf, respond, simulate, slopesOf,
} from '@go-go-golems/ctk-circuit';

// 9 V, 10 kΩ at the collector, 1 kΩ at the emitter
const names = ['0', 'in', 'base', 'out', 'emitter', 'supply'];
const npn = { Is: 1e-14, bf: 200, br: 2, va: 75 };
const parts = [
  { kind: 'V', a: 1, b: 0, v: 'signal' },
  { kind: 'V', a: 5, b: 0, v: 9 },
  { kind: 'C', a: 1, b: 2, v: 100e-9 },
  { kind: 'R', a: 3, b: 2, v: 1e6 },
  { kind: 'R', a: 5, b: 3, v: 10e3 },
  { kind: 'R', a: 4, b: 0, v: 1e3 },
  { kind: 'Q', a: 3, b: 4, g: 2, v: npn },
];
const engine = (opts, plane) => {
  const g = compiler({ net: { names, parts }, opts, plane });
  return new Engine(g.get('opt').kernel, g.get('wasm'));
};
const time = engine({ probe: names.slice(1) });
const plane = engine({ probe: ['out'] }, true);

const stage = (bf) => {
  npn.bf = bf; // a knob: nothing is compiled again
  const knobs = knobsOf(parts);
  // a second of silence gives the voltages where it rests
  const o = { fs: 8000, n: 8000 };
  const { out } = simulate(time, [knobs], { V0: () => 0 }, o);
  const rest = [0, ...out[0].map((v) => v.at(-1))];
  // around them, the gain for a quiet tone of 440 Hz
  const small = { ...knobs, ...slopesOf(parts, rest) };
  const s = { re: [0], im: [2 * Math.PI * 440] };
  const [[re, im]] = respond(plane, [small], s);
  return [rest[3], Math.hypot(re[0], im[0])];
};
for (const bf of [50, 200, 800]) {
  const [volts, gain] = stage(bf);
  console.log(bf, volts.toFixed(2), gain.toFixed(2));
}
// 50 6.14 8.83
// 200 3.71 9.34
// 800 2.17 9.48
```

## A device of your own

The law of a device is a short text. This one is a MOSFET that turns on above a threshold, and conducts in both directions:

```js
import {
  compiler, Engine, knobsOf, parseLaws, printLaw, simulate,
} from '@go-go-golems/ctk-circuit';

const [mosfet] = parseLaws(`
device M "MOSFET" (drain, source, gate) {
  param k  "size of the current"
  param Vt "threshold"
  on(v) = pos(v - Vt)^2
  I(drain, source) = k * (on(V(gate, source)) - on(V(gate, drain)))
}`);

// 9 V, 1 kΩ at the drain, and the input straight at the gate
const v = { k: 2e-3, Vt: 1.5 };
const net = {
  names: ['0', 'in', 'supply', 'out'],
  parts: [
    { kind: 'V', a: 1, b: 0, v: 'signal' },
    { kind: 'V', a: 2, b: 0, v: 9 },
    { kind: 'R', a: 2, b: 3, v: 1e3 },
    { kind: 'M', law: mosfet, a: 3, b: 0, g: 1, v },
  ],
};
const g = compiler({ net, opts: { probe: ['out'] } });
const engine = new Engine(g.get('opt').kernel, g.get('wasm'));
const V0 = (t) => t; // one volt more with every step
const o = { fs: 1, n: 5 };
const { out } = simulate(engine, [knobsOf(net.parts)], { V0 }, o);
console.log([...out[0][0]].map((x) => x.toFixed(2)).join(' '));
// 9.00 9.00 8.50 4.50 1.00

mosfet.params.map((p) => `${p.name}: ${p.what}`);
// [ 'k: size of the current', 'Vt: threshold' ]
printLaw(mosfet, 'scheme');
```

The last line gives the same law in the other syntax. `parseLaws` reads both, and tells them apart by the first parenthesis:

```scheme
(device M "MOSFET" (drain source gate)
  (param k "size of the current")
  (param Vt "threshold")
  (define (on v) (expt (pos (- v Vt)) 2))
  (current drain source (* k (- (on (V gate source)) (on (V gate drain)))))
  (steps full))
```

| Item | Meaning |
| --- | --- |
| `device M "…" (a, b, g)` | its kind, what it is, and its three ends. The last one is the control `g` of a part |
| `param k "…"` | a number that a part brings in `v`, and a knob |
| `x = …`, `f(x, y) = …` | a value; a function, written out wherever it is used |
| `I(a, b) = …` | the main current. `I(g, b)` and `I(g, a)` are optional |
| `V(x, y)` | the voltage from one end to another |
| `+ - * / ^`, `if x < y then … else …` | a power whose exponent is not a whole number needs a base above 0 |
| `exp log sqrt abs pos softplus level` | `FUNCTIONS` says what each of them is; `VT` and `pi` are numbers |
| `steps junction`, `plate` or `full` | how far a guess may move at once. Without it: `junction` if there is an exponential of a voltage, else `full` |
| `trials (0, 0), (5, -4)` | `V(g, b)` and `V(g, a)` where pivots are tried. Without it: twelve general settings |

A mistake is refused with its line and column: ``5:19: `Vth` is not defined here``. No slope is written anywhere. Every value in the law carries how fast it grows with each voltage it depends on ([`derive.ts`](src/laws/derive.ts)), on symbols for the loop and on numbers for `slopesOf`. A part that brings its law works in both analyses, crosses to a worker, and has the law in its cache key. `Q`, `J`, `T` and `P` can be given another law; the kinds without one, such as `R`, cannot.

## In a page

Options decide what is folded in. `live(part, index)` says which values stay adjustable (all of them by default), `fixed: { fs, q }` folds in the step rate and the integration rule. The generated text keeps to 66 columns ([`fold.ts`](src/fold.ts)), because people read it.

`npm run build -w apps/circuit` writes two files. `dist/circuit.cjs` is the whole compiler for a page or a worker. `dist/engine.cjs` (35 KB) only runs kernels that are already compiled, and has the laws for `slopesOf`: `structure(net, opts)` gives a key that two circuits share exactly when one kernel serves both, so turning a knob never compiles anything. `portable(net)` and `compileFor(source, target)` make a request and an answer that cross to a worker. `hasSimd()` says whether this engine runs the SIMD kernels.

A kernel imports nothing. `exp`, `log` and `sin` are written once over an abstract arithmetic ([`algebra.ts`](src/algebra.ts)). The interpreter runs them on numbers, the lowering on a Mid builder, the JavaScript printer on text. That is why the results agree to the bit, and why a SIMD lane has an exponential at all.

## What is checked

`npm test -w apps/circuit` compares every target with something that shares no code with it.

- **Circuits** ([`circuits.test.ts`](test/circuits.test.ts)): twenty-seven circuits from guitar pedals, synthesizers and amplifiers ([`circuits.ts`](test/circuits.ts)), with every knob in the middle and at both ends, against [a dense simulator](test/reference.ts) that factors its matrix afresh for every try. Over time, linear circuits agree within 10⁻¹⁰ of the peak and the others within 10⁻⁶. Over frequency, each circuit is compared around the point where it rests. The IR interpreter, the JavaScript text, scalar Wasm and each SIMD lane agree bit for bit.
- **Kernels** ([`kernels.test.ts`](test/kernels.test.ts)): each source runs as the JavaScript it is and compiled. They may differ in the last digits, because `Math.exp` is not this `exp`. Small sources probe the corners: helpers that write state under a condition, remainders, powers of negative numbers. Sources outside the subset have to be refused with the line and the reason.
- **Random circuits** ([`random.test.ts`](test/random.test.ts)): networks of resistors, capacitors, coils, diodes and op amps that nobody designed, and random stages of transistors, JFETs and tubes. Both are compared over time, and over frequency around their resting point. `npm run -s fuzz -w apps/circuit -- 2000 1` runs two thousand of the first kind from number 1. With `stages` behind it, it runs the second kind, and `stages small` compares those over frequency.
- **Small signals** ([`compile.test.ts`](test/compile.test.ts)): a stage at rest, fed with a tenth of a millivolt in time, has the gain and phase that the plane kernel gives with its slopes.
- **Laws** ([`laws.test.ts`](test/laws.test.ts), [`slopes.test.ts`](test/slopes.test.ts), [`own-law.test.ts`](test/own-law.test.ts)): the four devices are the same in both syntaxes, and random laws survive being printed and read again. Every function and every device has the slopes that differences of its currents give. Two devices that come with their part agree with the reference simulator, which has their currents as functions.
- **The rest** ([`compile.test.ts`](test/compile.test.ts)): what a request computes, what a page learns without compiling, where values are placed, and the last digits of `exp`, `log` and `sin`.

`npm run test:gpu -w apps/circuit` runs the shaders of all twenty-seven circuits on Chrome's software adapters and compares the numbers they write with 64-bit WebAssembly. It needs a browser, which `npm ci` does not install ([`gpu.mjs`](test/gpu.mjs) says how). `npm run -s bench -w apps/circuit` reports times and gates nothing.

## Limits

- The parts are resistors, capacitors, coils, voltage and current sources, ideal transformers, diodes, op amps with or without rails, transistors, JFETs, triodes, pentodes, transconductance amplifiers, and devices with three ends and a law of their own. The capacitances inside a transistor or a tube are left to the netlist, and so is temperature.
- Newton's loop stops after 80 tries. An ideal source straight across a diode gives a large current instead of a refusal.
- The largest number of samples per call (`block`, 1024) is fixed when compiling. Values at the knob level change only between calls, so a host that wants smooth knobs makes short calls.
- Cache keys are specific to the analysis kind. Keep time and frequency kernels in separate caches. For frequency analysis, `sourceOf(net, opts)` selects `opts.source` or the first voltage source whose `ac` is nonzero or omitted. A change in that selection changes `structure(net, opts)`. A change to a live knob leaves the key alone.
- Kernels in JavaScript have no memory beyond short state arrays with indices known when compiling. Delay lines need a memory operation in the IR. A second name for an array is refused. A helper can return its own local array or an explicit copy such as `[z[0], z[1]]`. Returning the global array `z` itself would let a caller change persistent data through an alias.
- `Math.log` of 0 or less gives −690.8, and `Math.exp` stops at e^±708, so a slip stays finite instead of filling the sound with NaN. For finite inputs and a nonzero divisor, the remainder follows JavaScript while the magnitudes of the dividend and quotient are below 2⁵³. The sign of a zero result is unspecified.
- Shaders compute what a circuit does with a small signal. In time each sample needs the one before it, and no shader does that.

## Read the source

| File | Role |
| --- | --- |
| [`ir.ts`](src/ir.ts) | CK, the IR: one block, JavaScript meaning in every `eval`, leaves that name their rate |
| [`net.ts`](src/net.ts), [`netlist.ts`](src/netlist.ts) | circuits as data, and the front end that eliminates |
| [`laws/`](src/laws/index.ts) | the laws of devices: [`infix.ts`](src/laws/infix.ts) and [`scheme.ts`](src/laws/scheme.ts) read them, [`derive.ts`](src/laws/derive.ts) gives currents and slopes, [`devices.ts`](src/laws/devices.ts) has the four that are built in |
| [`ota.ts`](src/ota.ts) | the transconductance amplifier, whose five ends no law can name |
| [`front.ts`](src/front.ts) | the front end for JavaScript kernels, on Acorn |
| [`passes.ts`](src/passes.ts), [`levels.ts`](src/levels.ts) | folding, identities, signs, common subexpressions; placement |
| [`lower.ts`](src/lower.ts) | CK to Mid, one emitter for one, two or four lanes |
| [`print.ts`](src/print.ts), [`fold.ts`](src/fold.ts) | JavaScript, GLSL, WGSL and the listing, in short lines |
| [`compile.ts`](src/compile.ts), [`host.ts`](src/host.ts), [`run.ts`](src/run.ts) | the stage graph, memory layout, and driving a kernel |

## Embedding a sample in a larger Wasm loop

A caller that owns frame order and linear memory can lower just the
arithmetic for one sample. By default each input supplies one value to
both channels. Each control supplies a pair of values. A function
with only scalar arguments can also be called directly from JavaScript.

```js
import { compiler, lowerSample } from '@go-go-golems/ctk-circuit';
const g = compiler({js: 'function tick(x) {"use kernel"; return x*x;}'});
const {wasm, midText} = lowerSample(g.get('opt').kernel);
const mod = new WebAssembly.Module(wasm);
const {memory, sample} = new WebAssembly.Instance(mod).exports;
sample(0, 16, 3);
console.log([...new Float64Array(memory.buffer, 16, 2)]); // 9, 9
console.log(midText);
```

The generated function has two i32 byte offsets for state and output,
followed by ordinary inputs and then knobs in declaration order.
The default signature has one f64 per input and one v128 per knob. A Wasm caller can bind the two lanes of a knob independently.
Allocate separate ranges for state and output with 16 bytes per
element. Initialize the state lanes before starting a new signal.
The function reads the current state and writes outputs and next
state, one f64x2 per element. There is no return value. Inline or
link this function in a module with enough space for the caller's
layout. The method accepts time kernels without solver iterations.

### Binding two independent inputs

A pair of voices can use different step increments at every sample.
A Wasm caller must supply a v128 for each name in `perInstance`.
Keep inputs in source order, including unused arguments. The axis
records what a lane means to the enclosing loop.

```js
import { sampleBinding } from '@go-go-golems/ctk-circuit';
const kernel = g.get('opt').kernel;
const voices = {axis: 'voice', perInstance: new Set(['x'])};
const layout = sampleBinding(kernel, voices); // no Wasm emission
console.log(layout.inputs[0]); // x, slot 0, v128, perInstance
const pair = lowerSample(kernel, voices);
const single = lowerSample(kernel, {...voices, shape: 'f64'});
console.log(pair.binding.stateNames, single.binding.shape);
```

With `shape: 'f64'` one call advances one instance. All ordinary
arguments and knobs use f64, and state and output fields take eight
bytes each. With `shape: 'f64x2'` (the default), every state, output
and knob holds a pair. The binding snapshots the ordered inputs,
knobs, state and output names. Check them and the actual function
signature before linking. WebAssembly cannot tell voices from channels.
The caller in [sample.test.ts](test/sample.test.ts) imports the actual
function and loads two independent numbers from staging memory.

Use `optimizeMid: false` to omit the optional Mid pipeline on this
path. Both paths verify the IR and use the same Wasm emitter.

A kernel can expose the sign of a zero through its output. Set
`strictZero` on a JavaScript source to omit the two CK sign rewrites
that can reverse a zero. Both `-(x-y)` and `-x-y` must keep their own
evaluation order when the inputs cancel. The default circuit
optimization still assumes the sign of these zeros is unobservable.

```js
const js = 'function tick(x,y) {"use kernel"; return -(x-y);}';
const g = compiler({ js, strictZero: true });
const { origins, midText } = lowerSample(g.get('opt').kernel);
console.log(origins, midText);
```

Each origin gives a one-based starting position, an exclusive end
position and the path of calls that expanded the operation. Common
subexpression elimination combines the origins of merged instructions.
The serializable `origins` list uses the surviving Mid references.
Inspect `ORIGINS.get(value)` to read a CK value's annotations directly.

### Planning a paired prefix and a scalar suffix

Use `sampleSchedule` for two finite runs of one optimized, solver-free
time kernel. The caller owns both histories and commits results in the
original order. The powers in this example use private outputs. There
are no external reads and no other observable effects.

```js
import {sampleSchedule} from '@go-go-golems/ctk-circuit';
const run = (allocation, steps) => ({
  steps, accesses: [{allocation, start: 0, end: 8*steps, mode: 'write'}]
});
const trial = {
  axis: 'voice', perInstance: ['x'], packing: 'trial',
  copies: [run('a', 5), run('b', 3)], ordered: []
};
const plan = sampleSchedule(kernel, trial);
plan.stages().get('decision').help({fn: 'tick'}); // no compilation
plan.get('binding').inputs; // proposed pair, even if grouping is refused
plan.get('variation'); // dependence on instance and local time by CK value
plan.get('decision'); // pair 3, then copy 0 at local step 3 for 2 steps
const vector = plan.get('pair');
const suffix = plan.get('single');
plan.set('trial', {...trial, ordered: ['shared random stream']});
plan.get('pair'); // null
plan.get('decision').reason; // shared random stream
```

The inputs are trusted, immutable compiler records. Replace a trial
with `set` when anything changes. Supply both runs' complete memory
accesses as half-open byte ranges in named allocations. Include external
history, buffers, shared tables and any caller scratch. Include unresolved
effects in `ordered`. Treat state as private to each voice. An algorithm
where point B reads the previous point's result must keep that state in
the kernel or declare the dependency in the caller. On the `point` axis
any CK history prevents grouping. Unknown calls belong in `ordered`.
A vector step assumes space for both lanes. Bounds, initial values,
ordered preparation, and the eventual mix remain with the caller.

`packing: 'off'` keeps the two runs in order. `'trial'` selects a legal
pair even when it may cost more. `'estimate'` needs a `cost` record for
this workload. Provide observed `single`, `pair` and `tail` costs per
iteration and a total `setup` cost, all in the same units. The planner
compares `single*(a+b)` with `setup+pair*min(a,b)+tail*abs(a-b)`.
Missing observations, ties and losses keep the scalar order. Estimates
never override an effect or storage conflict.

The generated modules each implement one step. For the `pair` count,
feed two values per distinct argument. For a suffix, copy the surviving
lane of each state field into scalar state before running the remaining
local indices. For a rejected pair follow the two `singles` spans in
order, retaining any cross-run state required by the original program.
Unused emitters return null. The graph reuses compiled steps across
changes to span lengths that leave the required shapes unchanged.
