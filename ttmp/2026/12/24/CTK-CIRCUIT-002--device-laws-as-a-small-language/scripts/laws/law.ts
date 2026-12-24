// law.ts — prototype: device laws as text. Two surfaces, one AST;
// the slopes are derived while the law is built.
import type { Arith, Flow } from './devices.ts';
import { VT } from './net.ts';

/** a number, a name, or [operation, ...arguments] */
export type E = number | string | E[];
export interface Law {
  name: string; pins: string[]; params: Record<string, string>;
  fns: Record<string, [string, E]>; lets: [string, E][];
  currents: [from: string, to: string, i: E][];
}
const empty = (name: string, pins: string[]): Law =>
  ({ name, pins, params: {}, fns: {}, lets: [], currents: [] });

// ---- surface 1: infix ----
const LEVEL: Record<string, number> =
  { '<': 1, '<=': 1, '+': 2, '-': 2, '*': 3, '/': 3, '^': 5 };
export function infix(src: string): Law[] {
  const re = /\s+|#.*|("[^"]*"|[A-Za-z_]\w*|\d+\.?\d*(?:e[+-]?\d+)?|<=|[-+*/^<=(){},])|(.)/gy;
  const toks: { t: string; line: number }[] = [];
  let line = 1;
  for (const m of src.matchAll(re)) {
    if (m[2]) throw new Error(`${line}: unexpected ${m[2]}`);
    if (m[1]) toks.push({ t: m[1], line });
    line += m[0].split('\n').length - 1;
  }
  let p = 0;
  const peek = () => toks[p]?.t ?? '<end>';
  const fail = (what: string): never => {
    throw new Error(`${toks[p]?.line ?? line}: expected ${what}, found ${peek()}`);
  };
  const take = (t: string) => peek() === t && !!++p;
  const need = (t: string) => { if (!take(t)) fail(t); };
  const name = () => /^[A-Za-z_]/.test(peek()) ? toks[p++].t : fail('a name');
  const text = () => peek()[0] === '"' ? toks[p++].t.slice(1, -1) : '';
  const list = <T>(f: () => T): T[] => {
    need('(');
    const xs = [f()];
    while (take(',')) xs.push(f());
    need(')');
    return xs;
  };
  const atom = (): E => {
    if (take('-')) return ['-', expr(4)];
    if (take('(')) { const e = expr(); need(')'); return e; }
    if (take('if')) {
      const c = expr(); need('then'); const a = expr(); need('else');
      return ['if', c, a, expr()];
    }
    if (/^\d/.test(peek())) return Number(toks[p++].t);
    const n = name();
    return peek() === '(' ? [n, ...list(() => expr())] : n;
  };
  const expr = (min = 1): E => {
    let a = atom();
    for (let q; (q = LEVEL[peek()]) >= min;) {
      const op = toks[p++].t;
      a = [op, a, expr(op === '^' ? q : q + 1)];
    }
    return a;
  };
  const laws: Law[] = [];
  while (p < toks.length) {
    need('device');
    const law = empty(name(), []);
    text();
    law.pins = list(name);
    need('{');
    while (!take('}')) {
      if (take('param')) { law.params[name()] = text(); continue; }
      const n = name();
      const args = peek() === '(' ? list(name) : null;
      need('=');
      const e = expr();
      if (!args) law.lets.push([n, e]);
      else if (n === 'I') law.currents.push([args[0], args[1], e]);
      else law.fns[n] = [args[0], e];
    }
    laws.push(law);
  }
  return laws;
}

// ---- surface 2: s-expressions ----
export function scheme(src: string): Law[] {
  const toks = src.replace(/;.*/g, '').match(/"[^"]*"|[()]|[^\s()"]+/g)!;
  let p = 0;
  const read = (): any => {
    const t = toks[p++];
    if (t !== '(') return t === undefined || t === ')' ? null : Number.isNaN(+t) ? t : +t;
    const xs = [];
    while (toks[p] !== ')') xs.push(read());
    p++;
    return xs;
  };
  const e = (x: any): E => {
    if (!Array.isArray(x)) return x;
    const [op, ...a] = [x[0], ...x.slice(1).map(e)] as [string, ...E[]];
    if (op === 'expt') return ['^', ...a];
    return '+*-/'.includes(op) && a.length > 2
      ? a.slice(1).reduce((l: E, r: E): E => [op, l, r], a[0]) : [op, ...a];
  };
  const laws: Law[] = [];
  while (p < toks.length) {
    const [, name, pins, ...items] = read();
    const law = empty(name, pins);
    for (const [k, x, y, z] of items) {
      if (k === 'param') law.params[x] = y.slice(1, -1);
      else if (k === 'current') law.currents.push([x, y, e(z)]);
      else if (Array.isArray(x)) law.fns[x[0]] = [x[1], e(y)];
      else law.lets.push([x, e(y)]);
    }
    laws.push(law);
  }
  return laws;
}

// ---- meaning: a value and its slopes with u and w ----
interface D<N> { v: N; d: (N | null)[]; raw?: (N | null)[] }
export function derive<N>(
  law: Law, s: Arith<N>, par: (n: string) => N, u: N, w: N, nm: string
): Flow<N>[] {
  const k = (x: number): D<N> => ({ v: s.k(x), d: [null, null] });
  const zip = (a: D<N>, b: D<N>, f: (x: N | null, y: N | null) => N | null) =>
    a.d.map((x, i) => f(x, b.d[i]));
  // null is "does not move". A slope of 0 is a number like any
  // other, and falsy in JavaScript, so null is tested by name
  const plus = (x: N | null, y: N | null) =>
    x === null ? y : y === null ? x : s.add(x, y);
  const less = (x: N | null, y: N | null) =>
    y === null ? x : x === null ? s.neg(y) : s.sub(x, y);
  const by = (a: D<N>, f: (x: N) => N) => a.d.map((x) => x === null ? null : f(x));
  const still = (a: D<N>) => a.d.every((x) => x === null);
  const zero = s.k(0), one = s.k(1);
  // a function of one number: its slope is computed once and then
  // multiplied by how the argument moves in each direction
  const fn = (a: D<N>, v: N, slope: () => N): D<N> => {
    if (still(a)) return { v, d: [null, null] };
    const f = slope();
    return { v, d: by(a, (x) => s.mul(f, x)) };
  };
  const PRIM: Record<string, (...a: D<N>[]) => D<N>> = {
    '+': (a, b) => ({ v: s.add(a.v, b.v), d: zip(a, b, plus) }),
    '-': (a, b) => b ? { v: s.sub(a.v, b.v), d: zip(a, b, less) }
      : { v: s.neg(a.v), d: by(a, s.neg) },
    '*': (a, b) => ({
      v: s.mul(a.v, b.v),
      d: zip(a, b, (x, y) => plus(
        x === null ? null : s.mul(x, b.v), y === null ? null : s.mul(a.v, y))),
    }),
    // a divisor that does not move is inverted once, outside the loop
    '/': (a, b) => {
      const r = s.inv(b.v);
      if (still(b)) return { v: s.mul(a.v, r), d: by(a, (x) => s.mul(x, r)) };
      const q = s.mul(a.v, r);
      return { v: q, d: zip(a, b, (x, y) => {
        const t = less(x, y === null ? null : s.mul(q, y));
        return t === null ? null : s.mul(t, r);
      }) };
    },
    exp: (a) => { const v = s.op('exp', a.v); return fn(a, v, () => v); },
    log: (a) => fn(a, s.op('log', a.v), () => s.inv(a.v)),
    sqrt: (a) => {
      const v = s.op('sqrt', a.v);
      return fn(a, v, () => s.op('div', s.k(0.5), v));
    },
    abs: (a) => fn(a, s.op('abs', a.v), () =>
      s.op('select', s.op('lt', a.v, zero), s.k(-1), one)),
    pos: (a) => ({
      ...fn(a, s.op('max', a.v, zero), () =>
        s.op('select', s.op('lt', zero, a.v), one, zero)),
      raw: a.d,
    }),
    // ln(1 + e^z), whose slope is the logistic curve
    softplus: (a) => fn(a,
      s.add(s.op('max', a.v, zero),
        s.op('log', s.add(one, s.op('exp', s.neg(s.op('abs', a.v)))))),
      () => s.inv(s.add(one, s.op('exp', s.neg(a.v))))),
    // x / sqrt(1 + x²), with its slope 1 / sqrt(1 + x²)³
    level: (a) => {
      const r = s.inv(s.op('sqrt', s.add(one, s.mul(a.v, a.v))));
      return fn(a, s.mul(a.v, r), () => s.mul(r, s.mul(r, r)));
    },
    '<': (a, b) => ({ v: s.op('lt', a.v, b.v), d: [null, null] }),
    if: (c, a, b) => ({
      v: s.op('select', c.v, a.v, b.v),
      d: zip(a, b, (x, y) => x === null && y === null ? null
        : s.op('select', c.v, x ?? zero, y ?? zero)),
    }),
  };
  const power = (a: D<N>, n: E, b: D<N>): D<N> => {
    // pos(x)² has the slope 2 pos(x) x′ on both sides of 0
    if (n === 2) return fn({ v: a.v, d: a.raw ?? a.d }, s.mul(a.v, a.v), () => s.mul(s.k(2), a.v));
    if (!still(b)) throw new Error(`${law.name}: an exponent cannot depend on a voltage`);
    const x0 = s.op('max', a.v, s.k(1e-30));
    const v = s.op('exp', s.mul(b.v, s.op('log', x0)));
    return fn(a, v, () => s.op('div', s.mul(b.v, v), x0));
  };
  const [a, b, g] = law.pins;
  const U: D<N> = { v: u, d: [one, null] };
  const W: D<N> = { v: w, d: [null, one] };
  const volts: Record<string, () => D<N>> = {
    [`${g},${b}`]: () => U, [`${g},${a}`]: () => W, [`${a},${b}`]: () => PRIM['-'](U, W),
  };
  const env = new Map<string, D<N>>([
    ['VT', k(VT)], ['pi', k(Math.PI)],
  ]);
  const ev = (e: E, env: Map<string, D<N>>): D<N> => {
    if (typeof e === 'number') return k(e);
    if (typeof e === 'string') {
      const got = env.get(e);
      if (got) return got;
      if (!(e in law.params)) throw new Error(`${law.name}: ${e} is not defined`);
      const p = { v: par(e), d: [null, null] };
      env.set(e, p);
      return p;
    }
    const [op, ...args] = e as [string, ...E[]];
    if (op === 'V') return volts[args.join()]();
    if (law.fns[op]) {
      const [x, body] = law.fns[op];
      return ev(body, new Map(env).set(x, ev(args[0], env)));
    }
    if (op === '^') return power(ev(args[0], env), args[1], ev(args[1], env));
    if (!PRIM[op]) throw new Error(`${law.name}: there is no function ${op}`);
    return PRIM[op](...args.map((x) => ev(x, env)));
  };
  for (const [n, e] of law.lets) {
    const d = ev(e, env);
    env.set(n, { ...d, v: s.name(d.v, `${n}_${nm}`) });
  }
  // every branch keeps a trace of slope, also in a direction in
  // which its current does not move
  const leak = s.k(1e-12);
  const up = (x: N | null) => x === null ? leak : s.add(x, leak);
  const down = (x: N | null) => x === null ? s.neg(leak) : s.sub(x, leak);
  return law.currents.map(([from, to, e], j) => {
    const { v, d: [du, dw] } = ev(e, env);
    if (j === 1) return [v, up(du), null];
    if (j === 2) return [v, null, up(dw)];
    return [v, s.name(up(du), `gm_${nm}`), down(dw)];
  }) as Flow<N>[];
}
