// derive.ts — from a law to its currents and how fast each of them
// grows. The tree is walked once, and every value on the way brings
// its slopes along (arith.ts): nobody writes a derivative down.
//
// A slope is kept for each of the three voltages a law can name,
// though two of them would do. What depends on the voltage from a
// to b alone then has one slope and not two of opposite sign. Only
// at the end does V(a, b) = V(g, b) − V(g, a) make two of three.

import { VT } from '../net.ts';
import { Calculus, NUMBERS, ONE } from './arith.ts';
import type { Arith, Dual } from './arith.ts';
import { FUNCTIONS } from './functions.ts';
import type { Expr, Law } from './law.ts';

/**
 * a current, and how fast it grows with the voltage from the
 * control to b (u) and from the control to a (w); null where it
 * does not depend on one
 */
export type Flow<N> = [i: N, du: N | null, dw: N | null];

/** from a to b, from the control to b, from the control to a */
export type Flows<N> = [
  main: Flow<N>,
  gb: Flow<N> | null,
  ga: Flow<N> | null,
];

/**
 * every current runs beside a resistor of 10^12 ohms, but only in
 * its slope: a closed part would leave a node without an equation
 */
const TRACE = 1e-12;

/** a whole number written as one, with or without a sign */
function whole(e: Expr): number | null {
  if (e.is === 'number') return Number.isInteger(e.value) ? e.value : null;
  if (e.is !== 'call' || e.f !== '-' || e.args.length > 1) return null;
  const n = whole(e.args[0]);
  return n === null ? null : -n;
}

export function flowsOf<N>(
  law: Law,
  s: Arith<N>,
  par: (name: string) => N,
  u: N,
  w: N,
  nm = ''
): Flows<N> {
  const c = new Calculus(s);
  const [a, b, g] = law.ends;
  type Local = Map<string, Dual<N>>;
  const volts = new Map<string, Dual<N>>();
  const volt = (from: string, to: string): Dual<N> => {
    const key = `${from},${to}`;
    let v = volts.get(key);
    if (v) return v;
    if (from === g)
      v = to === b
        ? { v: u, d: [ONE, null, null] }
        : { v: w, d: [null, ONE, null] };
    else if (from === a && to === b)
      v = { v: s.sub(u, w), d: [null, null, ONE] };
    else v = c.neg(volt(to, from));
    volts.set(key, v);
    return v;
  };

  const values: Local = new Map([
    ['VT', c.k(VT)], ['pi', c.k(Math.PI)],
  ]);
  const functions = new Map<string, { args: string[]; value: Expr }>();
  const params = new Set(law.params.map((p) => p.name));

  const build = (e: Expr, local: Local): Dual<N> => {
    if (e.is === 'number') return c.k(e.value);
    if (e.is === 'name') {
      const got = local.get(e.name) ?? values.get(e.name);
      if (got) return got;
      if (!params.has(e.name))
        throw new Error(`${law.kind}: \`${e.name}\` is not defined`);
      const p = c.still(par(e.name));
      values.set(e.name, p);
      return p;
    }
    const { f, args } = e;
    if (f === 'V') {
      const [from, to] = args as { name: string }[] & Expr[];
      return volt(from.name, to.name);
    }
    if (f === '^') {
      const x = build(args[0], local);
      const n = whole(args[1]);
      return n !== null
        ? c.repeat(x, n)
        : c.power(x, build(args[1], local));
    }
    const x = args.map((y) => build(y, local));
    const own = functions.get(f);
    if (own)
      // its body sees its arguments, not those of its caller
      return build(own.value, new Map(own.args.map((n, i) => [n, x[i]])));
    switch (f) {
      case '+':
        return c.add(x[0], x[1]);
      case '-':
        return x[1] ? c.sub(x[0], x[1]) : c.neg(x[0]);
      case '*':
        return c.mul(x[0], x[1]);
      case '/':
        return c.div(x[0], x[1]);
      case '<':
        return c.still(s.op('lt', x[0].v, x[1].v));
      case '<=':
        return c.still(s.op('le', x[0].v, x[1].v));
      case 'if':
        return c.choose(x[0], x[1], x[2]);
      default:
        return FUNCTIONS[f].rule(c, x[0]);
    }
  };

  const none: Local = new Map();
  const out: [Flow<N> | null, Flow<N> | null, Flow<N> | null] = [
    null, null, null,
  ];
  for (const it of law.items) {
    if (it.is === 'function') {
      functions.set(it.name, it);
      continue;
    }
    const x = build(it.value, none);
    if (it.is === 'value') {
      if (!c.isStill(x)) s.name(x.v, `${it.name}_${nm}`);
      values.set(it.name, x);
      continue;
    }
    // the trace stands on the current's own voltage
    const at = it.from === a ? 2 : it.to === b ? 0 : 1;
    const d = x.d.slice() as typeof x.d;
    d[at] = c.plus(d[at], { still: s.k(TRACE), moving: null });
    const [du, dw, dv] = d.map((y) =>
      // one number, shared by the two sums below
      y && { still: null, moving: c.whole(y) }
    );
    const up = c.plus(du, dv);
    const down = c.minus(dw, dv);
    const gm = up && c.whole(up);
    if (at === 2 && gm !== null) s.name(gm, `gm_${nm}`);
    out[[1, 2, 0][at]] = [x.v, gm, down && c.whole(down)];
  }
  return out as Flows<N>;
}

/**
 * the slopes that a small signal can meet, and the knobs of a plane
 * kernel for them: how the current from one end to another grows
 * with the voltage from the control to the end `low`
 */
export const SLOPES = [
  { key: 'u', from: 'a', to: 'b', low: 'b', at: [0, 1] },
  { key: 'w', from: 'a', to: 'b', low: 'a', at: [0, 2] },
  { key: 'gb', from: 'g', to: 'b', low: 'b', at: [1, 1] },
  { key: 'gbw', from: 'g', to: 'b', low: 'a', at: [1, 2] },
  { key: 'gau', from: 'g', to: 'a', low: 'b', at: [2, 1] },
  { key: 'ga', from: 'g', to: 'a', low: 'a', at: [2, 2] },
] as const;
export type Slope = (typeof SLOPES)[number];

const pick = (f: Flows<number>, { at: [i, j] }: Slope) =>
  f[i]?.[j] ?? null;

/** whether a law has a slope at all. No number decides that */
export const hasSlope = (law: Law, way: Slope): boolean =>
  pick(flowsOf(law, NUMBERS, () => 1, 0, 0), way) !== null;

/** the slopes of a part that rests at u and w, by their keys */
export function slopesAt(
  law: Law,
  v: any,
  u: number,
  w: number
): Record<string, number> {
  const s = v.p ? -1 : 1;
  const f = flowsOf(law, NUMBERS, (k) => v[k], s * u, s * w);
  const out: Record<string, number> = {};
  for (const way of SLOPES) {
    const x = pick(f, way);
    if (x !== null) out[way.key] = x;
  }
  return out;
}
