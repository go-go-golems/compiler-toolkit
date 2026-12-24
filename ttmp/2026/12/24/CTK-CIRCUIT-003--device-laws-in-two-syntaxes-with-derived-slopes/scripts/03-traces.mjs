// The traces in the report: what the laws do, in numbers and in
// operations, from the code itself.
//
//   node --conditions=ctk-source 03-traces.mjs APP
//
// APP is apps/circuit, here or in another commit.
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const app = (p) => import(pathToFileURL(resolve(process.argv[2], 'src', p)).href);
const { parseLaws } = await app('laws/index.ts');
const { NUMBERS } = await app('laws/arith.ts');
const { flowsOf } = await app('laws/derive.ts');

const [mosfet] = parseLaws(`
device M "MOSFET" (drain, source, gate) {
  param k  "size of the current"
  param Vt "threshold"
  on(v) = pos(v - Vt)^2
  I(drain, source) = k * (on(V(gate, source)) - on(V(gate, drain)))
}`);
const v = { k: 2e-3, Vt: 1.5 };
const mA = (x) => (x * 1e3).toFixed(3);

// 9 V, 1 kΩ to the drain, 4 V at the gate: find the drain voltage
function newton(title, slope) {
  console.log(title);
  let out = 9;
  for (let n = 1; n <= 12; n++) {
    const [[i, , dw]] = flowsOf(mosfet, NUMBERS, (k) => v[k], 4, 4 - out);
    // at the drain, dI/dout = −dI/dw
    const g = slope ? -dw : 0;
    const next = (9 / 1e3 - i + g * out) / (1 / 1e3 + g);
    console.log(`  try ${n}: guess ${out.toFixed(6)} V, current ${mA(i)} mA, slope ${mA(g)} mS, next ${next.toFixed(6)} V`);
    if (Math.abs(next - out) < 1e-9 || Math.abs(next) > 1e6) return;
    out = next;
  }
}
newton('with the slope', true);
newton('with a slope of 0', false);

/** one line for every operation; ! marks a value that moves */
function written(law) {
  const lines = [];
  const moves = new Set(['u', 'w']);
  const put = (text, ...from) => {
    const name = `t${lines.length}`;
    const m = from.some((x) => moves.has(x));
    if (m) moves.add(name);
    lines.push(`  ${m ? 'loop ' : 'once '} ${name} = ${text}`);
    return name;
  };
  const s = {
    k: String,
    add: (a, b) => put(`${a} + ${b}`, a, b),
    sub: (a, b) => put(`${a} - ${b}`, a, b),
    mul: (a, b) => (a === '1' ? b : b === '1' ? a : put(`${a} * ${b}`, a, b)),
    neg: (a) => put(`-${a}`, a),
    inv: (a) => put(`1 / ${a}`, a),
    op: (kind, ...a) => put(`${kind}(${a.join(', ')})`, ...a),
    name: (x) => x,
  };
  const out = flowsOf(law, s, (k) => k, 'u', 'w');
  console.log(lines.join('\n'));
  console.log('  current', out[0][0], ' slope with u', out[0][1], ' slope with w', out[0][2]);
}
console.log('Is * exp(V(g, b) / VT), operation by operation');
written(parseLaws(`device D "junction" (a, b, g) {
  param Is "size"
  I(a, b) = Is * exp(V(g, b) / VT)
}`)[0]);

// a guess that follows a gate from 0 V to 5 V
const VT = 0.025693;
const climb = (to, old) => {
  const from = Math.max(old, 0);
  return to > from ? from + VT * Math.log(1 + (to - from) / VT) : to;
};
let u = 0;
const path = [];
while (Math.abs(5 - u) > 1e-6 && path.length < 200) path.push((u = climb(5, u)));
console.log(`small steps from 0 V to 5 V: ${path.length} tries: ${path.slice(0, 4).map((x) => x.toFixed(3)).join(', ')}, …, ${path.slice(-3).map((x) => x.toFixed(3)).join(', ')}`);
