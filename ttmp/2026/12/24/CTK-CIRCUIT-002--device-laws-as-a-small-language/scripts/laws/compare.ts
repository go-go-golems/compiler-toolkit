// The derived slopes against the hand-written ones, on plain numbers.
// Each figure is the largest relative difference; below 1e-9 A or S it
// is taken relative to 1e-9.
import { flowsHand, flows, NUMBERS } from './src/devices.ts';
import { derive, infix, scheme } from './src/law.ts';
import I from './src/laws-infix.ts';
import S from './src/laws-scheme.ts';
import { DEVICES } from './test/reference.ts';
import assert from 'node:assert';
assert.deepStrictEqual(scheme(S)[0], infix(I).find((l) => l.name === 'J'));
console.log('J: the Scheme text and the infix text give the same AST');
const D: any = DEVICES;
const V: any = { Q: D.npn, J: D.jfet, T: D.triode, P: D.pentode };
const R: any = { Q: [[-5, 0.75], [-20, 0.75]], J: [[-6, 0.6], [-20, 0.6]], T: [[-20, 2], [-350, 20]], P: [[-90, 2], [-700, 20]] };
let seed = 7; const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) | 0) >>> 0) / 2 ** 32;
for (const kind of 'QJTP') {
  const worst: Record<string, number> = {};
  for (let t = 0; t < 100000; t++) {
    const [u, w] = R[kind].map(([a, b]: number[]) => a + (b - a) * rnd());
    const a = flowsHand(kind, NUMBERS, (k) => V[kind][k], u, w);
    const b = flows(kind, NUMBERS, (k) => V[kind][k], u, w);
    a.forEach((f, i) => f.forEach((x, j) => {
      const y = b[i][j]!;
      if (x === null) return assert(y === null);
      // 1 pA and 1 pS are the trace that both sides add
      const e = Math.abs(x - y) / Math.max(Math.abs(x), 1e-9);
      const key = `${['main', 'g-b', 'g-a'][i]}.${['i', 'du', 'dw'][j]}`;
      worst[key] = Math.max(worst[key] ?? 0, e);
    }));
  }
  console.log(kind, Object.entries(worst).map(([k, x]) => `${k} ${x.toExponential(1)}`).join('  '));
}
// a main current that one of the two voltages does not move
const [, du, dw] = derive(infix(`device S (d, s, g) {
  I(d, s) = pos(V(g, s))^2
  I(g, s) = 0 * V(g, s)
}`)[0], NUMBERS, () => 0, 3, 1, '')[0];
assert.deepStrictEqual([du, dw], [6 + 1e-12, -1e-12]);
console.log('a slope that is absent: ok');
