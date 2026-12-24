// devices.ts — parts with three ends: transistors, JFETs, tubes.
// In each a current flows from a to b, and the voltage at the
// control g decides how much of it. Two voltages say where such a
// part is: u from the control to b, and w from the control to a.
//
//                a           g         b
//   Q transistor collector   base      emitter
//   J JFET       drain       gate      source
//   T triode     plate       grid      cathode
//   P pentode    plate       grid      cathode, and its screen at a
//                                      fixed voltage above it
//
// A part comes with its values in v. Those of Q and J with `p` are
// the same parts with every voltage and current turned around.

import { VT } from './net.ts';

/** Ebers and Moll's transistor, with the Early voltage `va` */
export interface Transistor {
  Is: number;
  bf: number;
  br: number;
  va: number;
  p?: boolean;
}
/** the square law, and a diode at each side of the gate */
export interface Jfet {
  Idss: number;
  Vp: number;
  la: number;
  Is: number;
  p?: boolean;
}
/** Koren's triode; the grid conducts like a diode behind `rgi` */
export interface Triode {
  mu: number;
  ex: number;
  kg: number;
  kp: number;
  kvb: number;
  rgi: number;
}

/** the same with a screen at `vs` volts, whose current is left out */
export interface Pentode extends Triode {
  vs: number;
}

/** the numbers of each kind, in the order of its knobs */
export const VALUES: Record<string, Record<string, string>> = {
  Q: {
    Is: 'saturation current', bf: 'current gain',
    br: 'current gain, turned around', va: 'Early voltage',
  },
  J: {
    Idss: 'current at 0 V', Vp: 'pinch-off voltage',
    la: 'slope with the drain voltage', Is: 'gate leakage',
  },
  T: {
    mu: 'amplification', ex: 'exponent', kg: 'size of the current',
    kp: 'softness of the cutoff', kvb: 'knee of the plate',
    rgi: 'resistance of the grid',
  },
  P: {
    mu: 'amplification of the screen', ex: 'exponent',
    kg: 'size of the current', kp: 'softness of the cutoff',
    kvb: 'knee of the plate', rgi: 'resistance of the grid',
    vs: 'voltage of the screen',
  },
};

/**
 * the arithmetic these laws are written in: the front end's, on
 * symbols, or plain numbers
 */
export interface Arith<N> {
  k(x: number): N;
  add(a: N, b: N): N;
  sub(a: N, b: N): N;
  mul(a: N, b: N): N;
  neg(a: N): N;
  inv(a: N): N;
  op(kind: string, ...a: N[]): N;
  name(v: N, n: string): N;
}

/**
 * a current, and how fast it grows with u and with w; null where
 * it does not depend on one
 */
export type Flow<N> = [i: N, du: N | null, dw: N | null];

/**
 * the currents from a to b, from the control to b, and from the
 * control to a (none for a tube)
 */
export function flows<N>(
  kind: string,
  s: Arith<N>,
  par: (name: string) => N,
  u: N,
  w: N,
  nm = ''
): Flow<N>[] {
  const vt = s.k(1 / VT);
  const leak = s.k(1e-12);
  const e = (x: N) => s.op('exp', x);
  const pos = (x: N) => s.op('max', x, s.k(0));
  if (kind === 'Q') {
    const Is = par('Is');
    const ibf = s.inv(par('bf'));
    const ibr = s.inv(par('br'));
    const iva = s.inv(par('va'));
    const F = s.name(s.mul(Is, e(s.mul(u, vt))), `f_${nm}`);
    const R = s.name(s.mul(Is, e(s.mul(w, vt))), `r_${nm}`);
    const more = s.sub(s.k(1), s.mul(w, iva));
    const net = s.sub(F, R);
    const gF = s.mul(F, vt);
    const gR = s.mul(R, vt);
    return [
      [
        s.mul(net, more),
        s.name(s.mul(gF, more), `gm_${nm}`),
        s.neg(s.add(s.mul(gR, more), s.mul(net, iva))),
      ],
      [s.mul(s.sub(F, Is), ibf), s.add(s.mul(gF, ibf), leak), null],
      [s.mul(s.sub(R, Is), ibr), null, s.add(s.mul(gR, ibr), leak)],
    ];
  }
  if (kind === 'J') {
    const [Idss, Vp, la, Is] = ['Idss', 'Vp', 'la', 'Is'].map(par);
    const B = s.op('div', Idss, s.mul(Vp, Vp));
    // the difference of two squares, each zero below pinch-off
    const A = s.name(pos(s.sub(u, Vp)), `u_${nm}`);
    const D = s.name(pos(s.sub(w, Vp)), `w_${nm}`);
    const i = s.mul(B, s.sub(s.mul(A, A), s.mul(D, D)));
    const uw = s.sub(u, w);
    const more = s.add(s.k(1), s.mul(la, s.op('abs', uw)));
    const li = s.mul(la, i);
    const t = s.op('select', s.op('lt', uw, s.k(0)), s.neg(li), li);
    const twice = s.mul(s.mul(s.k(2), B), more);
    const F = s.mul(Is, e(s.mul(u, vt)));
    const R = s.mul(Is, e(s.mul(w, vt)));
    return [
      [
        s.mul(i, more),
        s.name(s.add(s.mul(twice, A), t), `gm_${nm}`),
        s.neg(s.add(s.mul(twice, D), t)),
      ],
      [s.sub(F, Is), s.add(s.mul(F, vt), leak), null],
      [s.sub(R, Is), null, s.add(s.mul(R, vt), leak)],
    ];
  }
  const [mu, ex, kg, kp, kvb, rgi] = [
    'mu', 'ex', 'kg', 'kp', 'kvb', 'rgi',
  ].map(par);
  // ln(1 + e^z), and its slope
  const soft = (z: N) =>
    s.add(
      pos(z),
      s.op('log', s.add(s.k(1), e(s.neg(s.op('abs', z)))))
    );
  const rise = (z: N) => s.inv(s.add(s.k(1), e(s.neg(z))));
  const v = s.name(pos(s.sub(u, w)), `vp_${nm}`);
  const ig = s.inv(rgi);
  const on = s.op('log', s.mul(s.k(VT * 1e9), ig));
  const q = s.sub(s.mul(u, vt), on);
  const own: Flow<N> = [
    s.mul(s.mul(s.k(VT), ig), soft(q)),
    s.add(s.mul(ig, rise(q)), leak),
    null,
  ];
  const power = (E: N) =>
    s.mul(
      s.op('div', s.k(2), kg),
      e(s.mul(ex, s.op('log', E)))
    );
  if (kind === 'P') {
    // the screen pulls, and the plate only collects: a knee, then
    // almost level. Koren writes the knee as an arctangent; this
    // one has the same slope at 0 V and the same height
    const vs = par('vs');
    const z = s.name(
      s.mul(kp, s.add(s.inv(mu), s.op('div', u, vs))),
      `z_${nm}`
    );
    const E = s.op(
      'max',
      s.mul(s.op('div', vs, kp), soft(z)),
      s.k(1e-30)
    );
    const x = s.op('div', v, kvb);
    const bend = s.mul(x, s.k(2 / Math.PI));
    const r = s.inv(
      s.op('sqrt', s.add(s.k(1), s.mul(bend, bend)))
    );
    const top = s.name(power(E), `top_${nm}`);
    const i = s.name(s.mul(top, s.mul(x, r)), `ip_${nm}`);
    const dg = s.name(
      s.op('div', s.mul(s.mul(ex, i), rise(z)), E),
      `gm_${nm}`
    );
    // nothing flows, and nothing changes, below the cathode
    const dp = s.add(
      s.op(
        'select',
        s.op('lt', s.k(0), v),
        s.op('div', s.mul(top, s.mul(r, s.mul(r, r))), kvb),
        s.k(0)
      ),
      s.k(1e-12)
    );
    return [[i, s.add(dg, dp), s.neg(dp)], own];
  }
  const ir = s.inv(s.op('sqrt', s.add(kvb, s.mul(v, v))));
  const ur = s.mul(u, ir);
  const ikp = s.inv(kp);
  const z = s.name(s.mul(kp, s.add(s.inv(mu), ur)), `z_${nm}`);
  const sz = soft(z);
  const E = s.op('max', s.mul(s.mul(v, ikp), sz), s.k(1e-30));
  const i = s.name(power(E), `ip_${nm}`);
  const d = s.op('div', s.mul(ex, i), E);
  const at = s.mul(s.mul(v, ir), rise(z));
  const dg = s.name(s.mul(d, at), `gm_${nm}`);
  const dp = s.add(
    s.mul(
      d,
      s.sub(s.mul(sz, ikp), s.mul(at, s.mul(s.mul(v, ir), ur)))
    ),
    s.k(1e-12)
  );
  return [[i, s.add(dg, dp), s.neg(dp)], own];
}

const OPS: Record<string, (...a: number[]) => number> = {
  exp: Math.exp,
  log: Math.log,
  sqrt: Math.sqrt,
  abs: Math.abs,
  max: Math.max,
  div: (a, b) => a / b,
  lt: (a, b) => +(a < b),
  select: (c, a, b) => (c ? a : b),
};
const NUMBERS: Arith<number> = {
  k: (x) => x,
  add: (a, b) => a + b,
  sub: (a, b) => a - b,
  mul: (a, b) => a * b,
  neg: (a) => -a,
  inv: (a) => 1 / a,
  op: (kind, ...a) => OPS[kind](...a),
  name: (v) => v,
};

/**
 * the slopes of a part that rests at u and w: of the current from a
 * to b with u and with w, and of the currents at the control
 */
export function slopesAt(kind: string, v: any, u: number, w: number) {
  const s = v.p ? -1 : 1;
  const f = flows(kind, NUMBERS, (k) => v[k], s * u, s * w);
  return { u: f[0][1]!, w: f[0][2]!, gb: f[1][1]!, ga: f[2]?.[2] ?? 0 };
}

/**
 * settings at which a pivot is tried: where such parts are at rest,
 * hard on, hard off, and turned around
 */
export const PLACES: Record<string, [number, number][]> = {
  Q: [
    [0, 0], [0.62, -4], [0.65, -1], [0.6, -8], [0.68, 0.5],
    [0.7, 0.66], [0.3, -9], [-0.5, -9], [-3, -12], [0.2, -4],
    [0.55, 0.1], [0.64, -20],
  ],
  J: [
    [0, 0], [-0.7, -5], [-0.4, -8], [-1.2, -6], [0, -0.1],
    [-0.5, -0.6], [-4, -9], [-2, -2], [0.4, -3], [-0.9, -12],
    [-0.2, 0.3], [-0.6, -20],
  ],
  T: [
    [0, 0], [-1.5, -200], [-1, -150], [-2, -260], [-0.5, -90],
    [0.3, -60], [-4, -300], [-20, -310], [1, -40], [-1.2, -180],
    [-3, -240], [0, -120],
  ],
  P: [
    [0, 0], [-40, -400], [-30, -200], [-50, -450], [-20, -100],
    [-10, -40], [-70, -700], [-90, -500], [0.4, -60], [-35, -330],
    [-60, -420], [-5, -300],
  ],
};
