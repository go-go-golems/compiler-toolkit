// own-law.test.ts — a part that brings its law along, in either
// syntax, against the reference simulator, which gets the currents
// of the same device as a function.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as ck from '../src/index.ts';
import { circuit } from './reference.ts';
import { signal } from './circuits.ts';

const INFIX = `
device M "MOSFET" (drain, source, gate) {
  param k  "size of the current"
  param Vt "threshold"
  param la "slope with the drain voltage"
  on(v) = pos(v - Vt)^2
  I(drain, source) = k * (on(V(gate, source)) - on(V(gate, drain)))
                       * (1 + la * abs(V(drain, source)))
}`;
const SCHEME = `
(device M "MOSFET" (drain source gate)
  (param k "size of the current")
  (param Vt "threshold")
  (param la "slope with the drain voltage")
  (define (on v) (expt (pos (- v Vt)) 2))
  (current drain source
    (* k (- (on (V gate source)) (on (V gate drain)))
       (+ 1 (* la (abs (V drain source)))))))`;
const [mosfet] = ck.parseLaws(INFIX);
const values = { k: 2e-3, Vt: 1.5, la: 0.02 };
const currents = ({ k, Vt, la }: any, u: number, w: number) => {
  const on = (x: number) => (x > Vt ? (x - Vt) ** 2 : 0);
  return [k * (on(u) - on(w)) * (1 + la * Math.abs(u - w))];
};

/**
 * a device that nobody sells: its control takes a part of the main
 * current, so that current depends on both voltages
 */
const [leaky] = ck.parseLaws(`
device H "leaky valve" (a, b, g) {
  param s "size of the current"
  main = s * softplus(4 * V(g, b)) * level(V(a, b))
  I(a, b) = main
  I(g, b) = main / 20 + s / 50 * V(g, b)
  I(g, a) = s / 100 * V(g, a) * level(V(g, b))^2
}`);
const leaks = ({ s }: any, u: number, w: number) => {
  const level = (x: number) => x / Math.hypot(1, x);
  const main = s * Math.log1p(Math.exp(4 * u)) * level(u - w);
  return [main, main / 20 + (s / 50) * u, (s / 100) * w * level(u) ** 2];
};

/** an amplifier, and a follower that is the other way up */
function amplifier(k = 2e-3, law = mosfet) {
  const c = circuit();
  c.V('in', '0', signal);
  c.V('vcc', '0', 12);
  c.C('in', 'g', 1e-7);
  c.R('vcc', 'g', 1e6);
  c.R('g', '0', 330e3);
  c.device('d', 'g', 's', { ...values, k }, law, currents);
  c.R('vcc', 'd', 4.7e3);
  c.R('s', '0', 1e3);
  c.C('s', '0', 1e-6);
  const p = { ...values, p: true };
  c.device('0', 'd', 'out', p, law, currents);
  c.R('vcc', 'out', 2.2e3);
  return c;
}
function valve() {
  const c = circuit();
  c.V('in', '0', signal);
  c.V('vcc', '0', 9);
  c.R('in', 'g', 10e3);
  c.device('out', 'g', '0', { s: 1e-3 }, leaky, leaks);
  c.R('vcc', 'out', 4.7e3);
  c.C('out', 'g', 1e-9);
  return c;
}

const largest = (xs: ArrayLike<number>) =>
  Array.from(xs).reduce((m, x) => Math.max(m, Math.abs(x)), 0);
const off = (a: ArrayLike<number>, b: ArrayLike<number>) =>
  largest(Array.from(a, (x, i) => x - b[i])) / largest(b);

const opts = { probe: ['out'] };

for (const [name, make] of [
  ['a MOSFET, both ways up', amplifier],
  ['a control that takes a part of the main current', valve],
] as const)
  test(`${name}, over time and over frequency`, () => {
    const c = make();
    const net = c.net();
    const g = ck.compiler({ net, opts });
    const time = new ck.Engine(g.get('opt').kernel, g.get('wasm'));
    const knobs = ck.knobsOf(net.parts);
    const o = { fs: 48000, n: 1000 };
    const got = ck.simulate(time, [knobs], { V0: signal }, o);
    const want = c.run({ ...o, probe: ['out'] });
    assert.equal(want.stuck, 0);
    const far = off(got.out[0][0], want.out.out);
    assert.ok(far < 1e-6, `over time: ${far}`);
    // the steps suit the law: it does not creep
    assert.ok(got.tries < 5, `${got.tries} tries`);

    const { volts } = c.rest();
    const f = [20, 300, 2000, 9000];
    const im = f.map((x) => 2 * Math.PI * x);
    const p = ck.compiler({ net, opts, plane: true });
    const plane = new ck.Engine(p.get('opt').kernel, p.get('wasm'));
    const slopes = ck.slopesOf(net.parts, volts);
    // a plane kernel asks for the slopes that slopesOf gives
    assert.deepEqual(
      p.get('kernel').shape.knobs
        .map((q) => q.key).filter((k) => /\d\.(u|w|g)/.test(k)).sort(),
      Object.keys(slopes).sort()
    );
    const s = { re: im.map(() => 0), im };
    const [[re, i]] = ck.respond(plane, [{ ...knobs, ...slopes }], s);
    const flat = f.flatMap((_, j) => [re[j], i[j]]);
    const small = off(flat, c.ac(f, 'out', volts).flat());
    assert.ok(small < 1e-5, `over frequency: ${small}`);
  });

test('steps suit the law: a gate that jumps does not creep', () => {
  // 5 V up and down, straight at the gate, every fourth sample
  const tries = (law: ck.Law) => {
    const c = circuit();
    c.V('in', '0', signal);
    c.V('vcc', '0', 12);
    c.R('in', 'g', 1e3);
    c.device('vcc', 'g', 'out', values, law, currents);
    c.R('out', '0', 1e3);
    const net = c.net();
    const g = ck.compiler({ net, opts });
    const engine = new ck.Engine(g.get('opt').kernel, g.get('wasm'));
    const V0 = (t: number) => (Math.round(t * 48000) % 8 < 4 ? 0 : 5);
    const o = { fs: 48000, n: 400 };
    return ck.simulate(engine, [ck.knobsOf(net.parts)], { V0 }, o).tries;
  };
  const [small] = ck.parseLaws(INFIX.replace(/}$/, '  steps junction\n}'));
  assert.equal(mosfet.steps, 'full');
  const [full, slow] = [tries(mosfet), tries(small)];
  assert.ok(full < 5, `${full} tries`);
  assert.ok(slow > 2 * full, `${slow} tries with small steps`);
});

test('both syntaxes ask for the same kernel, another law for another', () => {
  const key = (law: ck.Law, k = 2e-3) =>
    ck.structure(amplifier(k, law).net(), opts);
  const [lists] = ck.parseLaws(SCHEME);
  assert.equal(key(lists), key(mosfet));
  assert.equal(key(mosfet, 5e-3), key(mosfet));
  const [other] = ck.parseLaws(INFIX.replace('^2', '^3'));
  assert.notEqual(key(other), key(mosfet));
});

test('a netlist with its laws crosses to a worker', () => {
  const net = structuredClone(ck.portable(amplifier().net()));
  const here = ck.compiler({ net: amplifier().net(), opts });
  const there = ck.compileFor({ net, opts });
  assert.deepEqual(there.wasm, here.get('wasm').wasm);
});

test('a run can start where such a part works', () => {
  const c = amplifier();
  const { volts } = c.rest();
  const { parts } = c.net();
  const { guess } = ck.startOf(parts, volts);
  const m = parts.find((e) => e.kind === 'M')!;
  assert.equal(guess[0], volts[m.g!] - volts[m.b]);
  assert.ok(guess[0] > 1.5);
});

test('a law and its part have to agree', () => {
  const part = (more: object) => () => {
    const net: any = {
      names: ['0', 'in', 'out'],
      parts: [
        { kind: 'V', a: 1, b: 0, v: 1 },
        { kind: 'R', a: 1, b: 2, v: 1e3 },
        { kind: 'M', a: 2, b: 0, g: 1, v: values, law: mosfet, ...more },
      ],
    };
    ck.compiler({ net, opts }).get('kernel');
  };
  assert.doesNotThrow(part({}));
  for (const [more, message] of [
    [{ law: undefined }, 'M2: there is no part of kind M'],
    [{ kind: 'N' }, 'N2: its law is for parts of kind M'],
    [{ kind: 'R' }, 'R2: a part of kind R cannot have a law'],
    [{ v: { k: 1, Vt: 1 } }, 'M2: it lacks the number la (slope with the drain voltage)'],
    [{ g: undefined }, 'M2: its end g is at no node'],
  ] as const)
    assert.throws(part(more), { message });
  // one of the four can be another law
  const [q] = ck.parseLaws(INFIX.replace('device M', 'device Q'));
  assert.doesNotThrow(part({ kind: 'Q', law: q }));
});
