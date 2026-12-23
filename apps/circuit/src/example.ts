// A diode clipper with a volume control, from the netlist to one
// block of samples: npm run -s example -w apps/circuit
import {
  compiler, Engine, fold, LEVELS, simulate,
} from './index.ts';
import type { Net } from './index.ts';

const [ground, input, clip, out] = [0, 1, 2, 3];
const silicon = { Is: 2.52e-9, n: 1.752 };

const net: Net = {
  names: ['0', 'in', 'clip', 'out'],
  parts: [
    { kind: 'V', a: input, b: ground, v: 'signal' },
    { kind: 'R', a: input, b: clip, v: 2200 },
    { kind: 'D', a: clip, b: ground, v: silicon },
    { kind: 'D', a: ground, b: clip, v: silicon },
    { kind: 'R', a: clip, b: out, v: 30e3, as: 'upper', lo: 1 },
    { kind: 'R', a: out, b: ground, v: 70e3, as: 'lower', lo: 1 },
  ],
};

// the two halves of the potentiometer stay adjustable; everything
// else is folded in
const g = compiler({
  net,
  opts: { probe: ['out'], live: (part) => part.as !== undefined },
});

const { kernel, report } = g.get('opt');
const plan = g.get('plan');
const low = g.get('wasm');

console.log(
  `${report.built} values built, ${report.kept} kept; operations `
    + `per knob/point/try/after: ${plan.counts.join('/')}; `
    + `${low.wasm.length} bytes\n`
);

for (const line of g.get('listing'))
  fold(`${line.name} = ${line.text}`, 60).forEach((text, i) => {
    const level = i ? '' : LEVELS[line.level];
    console.log(`${level.padEnd(6)} ${text}`);
  });

const {
  out: [[y]],
  tries,
} = simulate(
  new Engine(kernel, low),
  [{}],
  { V0: (t) => 2 * Math.sin(2 * Math.PI * 440 * t) },
  { fs: 48000, n: 48000 }
);

console.log(
  '\n'
    + `one second of a 2 V sine: peak ${Math.max(...y).toFixed(3)} `
    + `V at the output, ${tries.toFixed(2)} tries per sample`
);
