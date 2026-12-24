// netlist.ts — from a circuit to a kernel. The front end runs the
// simulator's own algorithm (write Kirchhoff's current law at every
// node, eliminate the unknowns, step capacitors with the
// trapezoidal rule, iterate on the nonlinear parts) with symbols
// where the simulator has numbers. The wiring is known now, so
// every loop over parts, rows and columns runs now; what is left is
// straight-line arithmetic on values, stamped with the rate each
// can change at.
//
// Two choices are made here that a numeric solver makes afresh for
// every sample.
//
// The order of elimination. Eliminating an unknown costs one
// multiply-subtract per pair of remaining entries, at the rate of
// the fastest value in the pair. So the order that touches
// nonlinear entries last leaves the smallest system inside Newton's
// loop, the one a person would derive by hand as "the ports of the
// diodes". The front end finds it greedily: at each step the pivot
// whose elimination costs least, weighted by rate.
//
// The pivots' safety. A numeric solver compares magnitudes as it
// goes. Here every value also carries what it comes to at a dozen
// settings (nominal, and knobs and guesses scattered around it),
// and a pivot has to be large enough within its row or its column
// at all of them.

import { NAME, evalOp } from './ir.ts';
import type { V } from './ir.ts';
import { buildKernel } from './kernel.ts';
import type { Kernel, Knob, Roots, Shape } from './kernel.ts';

export * from './net.ts';
import { VT, isSignal, keyOf, sourceOf } from './net.ts';
import { lawOf } from './laws/devices.ts';
import type { Law } from './laws/index.ts';
import { SLOPES, flowsOf, hasSlope } from './laws/derive.ts';
import type { Flow } from './laws/derive.ts';
import { OTA_TRIALS, ota } from './ota.ts';
import type {
  Net, NetOptions, Part, PlaneOptions,
} from './net.ts';

const RATE: Record<string, number> = {
  const: 0, bool: 0, knob: 1, input: 2, state: 2, s: 2, guess: 3,
};

const WEIGHT = [0, 0.02, 1, 40];
const TRIES = 12;

function rng(seed: number): () => number {
  let s = seed;
  return () =>
    ((s = (Math.imul(s, 1664525) + 1013904223) | 0) >>> 0)
    / 2 ** 32;
}

/**
 * symbolic values that also know their rate and what they come to
 * at the trial settings
 */
class Sym {
  declare b: any;
  rate = new Map<V, number>();
  tries = new Map<V, Float64Array>();
  leaves = new Map<string, V>();
  r = rng(11);
  constructor(b: any) {
    this.b = b;
  }
  private note(
    v: V,
    rate: number,
    t: (k: number) => number,
    name?: string
  ): V {
    this.rate.set(v, rate);
    this.tries.set(
      v,
      Float64Array.from({ length: TRIES }, (_, k) => t(k))
    );
    if (name) NAME.set(v, name);
    return v;
  }
  k(x: number): V {
    const key = `k${Object.is(x, -0) ? '-0' : x}`;
    let v = this.leaves.get(key);
    if (!v)
      this.leaves.set(
        key,
        (v = this.note(this.b.const(x), 0, () => x))
      );
    return v;
  }
  leaf(
    kind: 'knob' | 'input' | 'state' | 'guess' | 's',
    at: string | number,
    t: (k: number) => number,
    name: string
  ): V {
    const key = `${kind}${at}`;
    let v = this.leaves.get(key);
    if (!v)
      this.leaves.set(
        key,
        (v = this.note(this.b[kind](at), RATE[kind], t, name))
      );
    return v;
  }
  op(kind: string, ...a: V[]): V {
    const v = this.b[kind](...a);
    const ts = a.map((x) => this.tries.get(x)!);
    return this.note(
      v,
      Math.max(...a.map((x) => this.rate.get(x)!)),
      (k) =>
        +(evalOp(
          v,
          ts.map((t) => t[k]),
          null
        ) as number)
    );
  }
  add(a: V, b: V): V {
    return this.op('add', a, b);
  }
  sub(a: V, b: V): V {
    return this.op('sub', a, b);
  }
  mul(a: V, b: V): V {
    if (a.kind === 'const' && Math.abs(a.attrs.value) === 1)
      return a.attrs.value === 1 ? b : this.neg(b);
    if (b.kind === 'const' && Math.abs(b.attrs.value) === 1)
      return b.attrs.value === 1 ? a : this.neg(a);
    return this.op('mul', a, b);
  }
  neg(a: V): V {
    return a.kind === 'const'
      ? this.k(-a.attrs.value)
      : this.op('neg', a);
  }
  inv(a: V): V {
    if (a.kind === 'const' && Math.abs(a.attrs.value) === 1)
      return a;
    return this.op('div', this.k(1), a);
  }
  /**
   * a sum, slowest terms first, so that as much of it as possible
   * leaves the loop
   */
  sum(xs: V[]): V | null {
    const ys = xs
      .map((x, i) => [this.rate.get(x)!, i, x] as const)
      .sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    let s: V | null = null;
    for (const [, , x] of ys) s = s ? this.add(s, x) : x;
    return s;
  }
  name(v: V, n: string): V {
    if (!NAME.get(v)) NAME.set(v, n);
    return v;
  }
}

/**
 * arithmetic on matrix entries: real numbers for time steps,
 * complex ones for a frequency response
 */
interface Field<E extends object> {
  rate(e: E): number;
  /** the magnitude of a sum at trial k */
  size(sum: E[], k: number): number;
  neg(a: E): E;
  mul(a: E, b: E): E;
  inv(a: E): E;
  /**
   * the sum, slowest terms first: constants fold, knob terms leave
   * the loops
   */
  sum(xs: E[]): E;
  nil(e: E): boolean;
}

interface System<E extends object> {
  n: number;
  rows: Map<number, E[]>[];
  rhs: E[][];
}
const system = <E extends object>(n: number): System<E> => ({
  n,
  rows: Array.from({ length: n }, () => new Map()),
  rhs: Array.from({ length: n }, () => []),
});

const put = <E extends object>(
  S: System<E>,
  r: number,
  c: number,
  e: E
): void => {
  if (r < 0 || c < 0) return;
  const row = S.rows[r];
  row.get(c)?.push(e) ?? row.set(c, [e]);
};

const conduct = <E extends object>(
  S: System<E>,
  a: number,
  b: number,
  g: E,
  minus: E
): void => {
  put(S, a - 1, a - 1, g);
  put(S, b - 1, b - 1, g);
  if (a && b) {
    put(S, a - 1, b - 1, minus);
    put(S, b - 1, a - 1, minus);
  }
};

export class Singular extends Error {}

/**
 * the table before one elimination: every entry as [row, column,
 * rate], the right sides as [row, rate], and the pivot chosen
 */
export interface Step {
  cells: [number, number, number][];
  right: [number, number][];
  pivot: [number, number] | null;
}

/**
 * Eliminate, cheapest pivot first; returns a function that gives
 * the value of an unknown, built when asked for. An entry
 * stays a list of terms until its last use, when no more can
 * arrive: added up then, its constants meet and fold.
 */
function solve<E extends object>(
  F: Field<E>,
  S: System<E>,
  order: string[],
  names: string[],
  trace: Step[] = []
): (c: number) => E | null {
  const A = S.rows.map(
    (row) =>
      new Map(
        [...row]
          .map(
            ([c, es]) => [c, es.filter((e) => !F.nil(e))] as const
          )
          .filter(([, es]) => es.length)
      )
  );
  const z = S.rhs.map((es) => es.slice());
  const rows = new Set(A.keys());
  const cols = new Set(A.keys());
  const steps: {
    row: Map<number, E>;
    z: E | null;
    c: number;
    inv: E;
  }[] = [];
  const rate = (es: E[]) => Math.max(0, ...es.map(F.rate));
  const w = (...rs: number[]) => WEIGHT[Math.max(...rs)];
  const look = (pivot: [number, number] | null): Step => ({
    cells: [...rows].flatMap((r) =>
      [...A[r]].map(
        ([c, es]) => [r, c, rate(es)] as [number, number, number]
      )
    ),
    right: [...rows]
      .filter((r) => z[r].length)
      .map((r) => [r, rate(z[r])] as [number, number]),
    pivot,
  });
  while (cols.size) {
    let best: { r: number; c: number; cost: number } | null = null;
    for (const TH of [0.03, 1e-4, 1e-9]) {
      for (const r of rows)
        for (const [c, e] of A[r]) {
          let safe = true;
          for (let k = 0; k < TRIES && safe; k++) {
            const p = F.size(e, k);
            let row = 0;
            let col = 0;
            for (const x of A[r].values())
              row = Math.max(row, F.size(x, k));
            for (const i of rows) {
              const x = A[i].get(c);
              if (x) col = Math.max(col, F.size(x, k));
            }
            safe = p > 1e-30 && (p >= TH * col || p >= TH * row);
          }
          if (!safe) continue;
          let cost = 0;
          const p = rate(e);
          for (const i of rows) {
            const f = i !== r && A[i].get(c);
            if (!f) continue;
            const q = Math.max(p, rate(f));
            cost += w(q) + 1e-3;
            for (const [j, x] of A[r])
              if (j !== c) cost += w(q, rate(x)) + 1e-3;
            if (z[r].length) cost += w(q, rate(z[r]));
          }
          for (const [j, x] of A[r])
            if (j !== c) cost += 0.1 * w(p, rate(x));
          if (!best || cost < best.cost) best = { r, c, cost };
        }
      if (best) break;
    }
    if (!best)
      throw new Singular(
        'no safe pivot for '
          + `${[...cols].map((c) => names[c]).join(', ')}: some `
          + 'voltage has nothing to set it, or two sources fight '
          + 'over a node'
      );
    const { r, c } = best;
    const row = new Map([...A[r]].map(([j, es]) => [j, F.sum(es)]));
    const zr = z[r].length ? F.sum(z[r]) : null;
    const inv = F.inv(row.get(c)!);
    trace.push(look([r, c]));
    order.push(names[c]);
    rows.delete(r);
    cols.delete(c);
    row.delete(c);
    for (const i of rows) {
      const f0 = A[i].get(c);
      if (!f0) continue;
      A[i].delete(c);
      const f = F.neg(F.mul(F.sum(f0), inv));
      for (const [j, x] of row) {
        const t = F.mul(f, x);
        A[i].get(j)?.push(t) ?? A[i].set(j, [t]);
      }
      if (zr) z[i].push(F.mul(f, zr));
    }
    steps.push({ row, z: zr, c, inv });
  }
  const got = new Map<number, E | null>();
  const at = new Map(steps.map((s, i) => [s.c, i]));
  const value = (c: number): E | null => {
    if (got.has(c)) return got.get(c)!;
    const { row, z: zr, inv } = steps[at.get(c)!];
    const terms = zr ? [zr] : [];
    for (const [j, x] of row) {
      const v = value(j);
      if (v) terms.push(F.neg(F.mul(x, v)));
    }
    const v = terms.length ? F.mul(F.sum(terms), inv) : null;
    got.set(c, v);
    return v;
  };
  return value;
}

const label = (net: Net, e: Part): string => {
  const node = (i: number) =>
    net.names[i] === '0' ? 'ground' : net.names[i];
  return `${e.kind} ${node(e.a)}–${node(e.b)}`;
};

/**
 * A netlist in JavaScript meets no type checker, and what it lacks
 * would come out as NaN or as silence. So it is refused here, by
 * the name of the part
 */
function check(net: Net, opts: NetOptions): void {
  const refuse = (why: string): never => {
    throw new Error(why);
  };
  const number = (x: unknown) =>
    typeof x === 'number' && !Number.isNaN(x);
  for (const p of opts.probe)
    if (!net.names.includes(p)) refuse(`no node is called ${p}`);
  net.parts.forEach((e, i) => {
    const name = keyOf(e, i, opts.named);
    const law = lawOf(e);
    if (e.law && KINDS.includes(e.kind))
      refuse(`${name}: a part of kind ${e.kind} cannot have a law`);
    if (e.law && e.law.kind !== e.kind)
      refuse(`${name}: its law is for parts of kind ${e.law.kind}`);
    if (!law && !KINDS.includes(e.kind))
      refuse(`${name}: there is no part of kind ${e.kind}`);
    const more = law ? ['g'] : MORE[e.kind] ?? [];
    for (const end of ['a', 'b', ...more])
      if (net.names[(e as any)[end]] === undefined)
        refuse(`${name}: its end ${end} is at no node`);
    const curve = e.kind === 'D' || e.kind === 'A';
    const inside = law
      ? Object.fromEntries(law.params.map((p) => [p.name, p.what]))
      : curve
        ? DIODE
        : {};
    for (const [k, what] of Object.entries(inside))
      if (!number(e.v?.[k]))
        refuse(`${name}: it lacks the number ${k} (${what})`);
    const own = !law && !curve && e.kind !== 'OA';
    if (own && !number(e.v) && !isSignal(e.v))
      refuse(`${name}: it lacks its value v`);
  });
}
/** the kinds with a stamp of their own. All others follow a law */
const KINDS = ['R', 'C', 'L', 'V', 'I', 'D', 'OA', 'X', 'A'];
/** the ends that such a part has beside a and b */
const MORE: Record<string, string[]> = {
  X: ['p', 'm'], A: ['p', 'm', 'c'],
};
const DIODE = { Is: 'saturation current', n: 'ideality' };

function unknowns(
  net: Net,
  currents: (e: Part) => boolean = () => false
): { n: number; branch: number[]; names: string[] } {
  let k = net.names.length - 1;
  const names = net.names.slice(1).map((s) => `v_${s}`);
  const branch = net.parts.map((e, i) => {
    if (
      e.kind !== 'V'
      && e.kind !== 'L'
      && e.kind !== 'OA'
      && e.kind !== 'X'
      && !currents(e)
    )
      return -1;
    names.push(`i_${keyOf(e, i)}`);
    return k++;
  });
  return { n: k, branch, names };
}

/**
 * the settings a pivot is tried at: nominal first, then each knob
 * within a factor of ten either way
 */
const around = (s: Sym, x: number) => {
  const f = Array.from({ length: TRIES }, (_, k) =>
    k ? 10 ** (2 * s.r() - 1) : 1
  );
  return (k: number) => x * f[k];
};

/**
 * settings for a slope at rest. A closed diode has 1 pS and a
 * transistor that is wide open 0.1 S, so a pivot that holds for
 * one of them may not hold for the other
 */
const anySlope = (s: Sym, sign: number) => {
  const f = Array.from(
    { length: TRIES },
    () => sign * 10 ** (11 * s.r() - 12)
  );
  return (k: number) => f[k];
};

/**
 * where a pivot is tried when a law does not say: the voltages from
 * the control to b and to a of a device at rest, open, closed, and
 * turned around
 */
const TRIALS: Law['trials'] = [
  [0, 0], [0.6, -4], [1.5, -5], [-1, -6], [3, -1], [5, -4], [5, 3],
  [-5, -20], [0.3, 0.1], [1, 2], [2.5, -12], [-0.4, 0.5],
];

/**
 * a resistance that cannot reach zero: by what is known about it,
 * else by a limit in the code
 */
const ohms = (s: Sym, e: Part, r: V): V =>
  r.kind === 'const'
    ? s.k(Math.max(1e-3, r.attrs.value))
    : (e.lo ?? 0) >= 1e-3
      ? r
      : s.op('max', s.k(1e-3), r);

export interface NetKernel extends Kernel {
  order: string[];
  unknowns: string[];
  trace: Step[];
  net: Net;
  opts: NetOptions;
}

/**
 * one time step of a circuit: inputs are the sources that change
 * with time
 */
export function timeKernel(net: Net, opts: NetOptions): NetKernel {
  check(net, opts);
  const { n, branch, names } = unknowns(net);
  const order: string[] = [];
  const trace: Step[] = [];
  const shape: Shape = {
    kind: 'time', knobs: [], inputs: [], state: [], stateNames: [],
    guess: [],
    outputs: opts.probe.slice(),
  };
  const k = buildKernel(
    opts.name ?? 'step',
    shape,
    (b: any): Roots => {
      const s = new Sym(b);
      const knob = (
        key: string,
        value: number,
        lab: string,
        name = key,
        at = around(s, value)
      ): V => {
        if (!shape.knobs.some((q) => q.key === key))
          shape.knobs.push({ key, value, label: lab } as Knob);
        return s.leaf('knob', key, at, name);
      };
      const state = (name: string, value: number): V => {
        shape.state.push(value);
        shape.stateNames.push(name);
        return s.leaf(
          'state',
          shape.state.length - 1,
          () => value,
          name
        );
      };
      const signal = (
        key: string,
        t: (k: number) => number,
        name = key
      ): V => {
        if (!shape.inputs.includes(key)) shape.inputs.push(key);
        return s.leaf('input', key, t, name);
      };
      const F: Field<V> = {
        rate: (e) => s.rate.get(e)!,
        size: (es, t) =>
          Math.abs(es.reduce((x, e) => x + s.tries.get(e)![t], 0)),
        neg: (a) => s.neg(a),
        mul: (a, x) => s.mul(a, x),
        inv: (a) => s.inv(a),
        sum: (xs) => s.sum(xs)!,
        nil: (e) => e.kind === 'const' && e.attrs.value === 0,
      };
      const fixed = opts.fixed ?? {};
      const one = s.k(1);
      const fs = fixed.fs
        ? s.k(fixed.fs)
        : knob('fs', 48000, 'steps per second');
      const q = fixed.q
        ? s.k(fixed.q)
        : knob('q', 2, 'rule: 1 backward Euler, 2 trapezoidal');
      const S = system<V>(n);
      const nodes = net.names.length - 1;
      if (opts.leak !== 0)
        for (let i = 0; i < nodes; i++)
          put(S, i, i, s.k(opts.leak ?? 1e-12));
      const inject = (node: number, i: V) => {
        if (node) S.rhs[node - 1].push(i);
      };
      const nextState: V[] = [];
      const late: (() => void)[] = [];
      const guessUpdates: { ok: V; next: V }[] = [];
      let volt: (c: number) => V | null = () => null;
      const V_ = (node: number): V =>
        node ? (volt(node - 1) ?? s.k(0)) : s.k(0);
      const across = (e: Part): V =>
        e.b === 0
          ? V_(e.a)
          : e.a === 0
            ? s.neg(V_(e.b))
            : s.sub(V_(e.a), V_(e.b));
      const tol = (next: V, old: V, part = 1e-6) =>
        s.op(
          'le',
          s.op('abs', s.sub(next, old)),
          s.add(s.k(1e-6), s.mul(s.k(part), s.op('abs', next)))
        );

      /**
       * the next guess for a junction whose current grows by e for
       * each vt. Where its curve is about to rise, the line that
       * touches it is still flat, and a step up along it goes far
       * too high. The current on the line is the better guide: go
       * to where the junction carries it. Below 0 V the curve has
       * no rise to follow
       */
      const climb = (v: V, old: V, vt: number): V => {
        const from = s.op('max', old, s.k(0));
        const steps = s.mul(s.sub(v, from), s.k(1 / vt));
        const rise = s.mul(
          s.k(vt),
          s.op('log', s.add(one, steps))
        );
        return s.op(
          'select',
          s.op('lt', from, v),
          s.add(from, rise),
          v
        );
      };

      net.parts.forEach((e, i) => {
        const key = keyOf(e, i, opts.named);
        const nm = e.as ?? key;
        const live = opts.live ? opts.live(e, i) : true;
        const value = (x: any, t: (k: number) => number): V =>
          isSignal(x)
            ? signal(key, t, nm)
            : live
              ? knob(key, x, label(net, e), nm)
              : s.k(x);
        const law = lawOf(e);
        if (law) {
          const c = e.g!;
          const turn = (x: V) => (e.v.p ? s.neg(x) : x);
          const par = (name: string): V =>
            live
              ? knob(
                  `${key}.${name}`,
                  e.v[name],
                  law.params.find((q) => q.name === name)!.what,
                  `${name}_${nm}`,
                  () => e.v[name]
                )
              : s.k(e.v[name]);
          const trials = law.trials.length ? law.trials : TRIALS;
          const at = shape.guess.length;
          shape.guess.push(0, 0);
          const at0 = ['u', 'w'].map((q, j) =>
            s.leaf(
              'guess',
              at + j,
              (t) => trials[t % trials.length][j],
              `${q}0_${nm}`
            )
          );
          const [u0, w0] = at0;
          // each current as the plane that touches it at the
          // guess
          const line = (from: number, to: number, f: Flow<V>) => {
            const [i, du, dw] = f;
            const start = s.sum([
              i,
              ...(du ? [s.neg(s.mul(du, u0))] : []),
              ...(dw ? [s.neg(s.mul(dw, w0))] : []),
            ])!;
            for (const [node, out] of [
              [from, true],
              [to, false],
            ] as const) {
              if (!node) continue;
              const add = (x: number, g: V) =>
                x && put(S, node - 1, x - 1, out ? g : s.neg(g));
              if (du) {
                add(c, du);
                add(e.b, s.neg(du));
              }
              if (dw) {
                add(c, dw);
                add(e.a, s.neg(dw));
              }
              inject(node, turn(out ? s.neg(start) : start));
            }
          };
          /**
           * from the plate to the cathode of a tube: below the
           * knee of a pentode, or of a triode whose grid is
           * positive, the current falls to zero within a few
           * volts, and above it hardly changes. A full step from
           * one side would land far out on the other. Below 0 V
           * the curve is flat, so the last stop on the way down is
           * just above, where it still has its slope
           */
          const knee = (u: V, w: V): V => {
            const old = s.sub(u0, w0);
            const v = s.sub(u, w);
            const low = s.op(
              'max',
              s.sub(s.mul(old, s.k(0.25)), s.k(2)),
              s.k(1e-3)
            );
            const high = s.add(
              s.mul(s.op('max', old, s.k(0)), s.k(4)),
              s.k(40)
            );
            return s.op(
              'min',
              high,
              s.op(
                'select',
                // well above that stop, so that rounding cannot
                // hold the search there
                s.op('lt', s.k(2e-3), old),
                s.op('max', low, v),
                v
              )
            );
          };
          const [main, gb, ga] = flowsOf(law, s, par, u0, w0, nm);
          line(e.a, e.b, main);
          if (gb) line(c, e.b, gb);
          if (ga) line(c, e.a, ga);
          late.push(() => {
            const [u, w] = [e.b, e.a].map((node, j) =>
              s.name(
                turn(s.sub(V_(c), V_(node))),
                `${'uw'[j]}_${nm}′`
              )
            );
            // the current of a tube grows no faster than a power
            // of its grid voltage, so that one needs no help
            const next = {
              junction: () => [climb(u, u0, VT), climb(w, w0, VT)],
              plate: () => [u, s.sub(u, knee(u, w))],
              full: () => [u, w],
            }[law.steps]();
            next.forEach((v, j) => {
              const name = s.name(v, `${'uw'[j]}1_${nm}`);
              guessUpdates[at + j] = {
                next: name,
                // hundreds of volts, and a knee of a few
                ok: tol(
                  name,
                  at0[j],
                  law.steps === 'plate' ? 1e-8 : 1e-6
                ),
              };
            });
          });
          return;
        }
        const row = branch[i];
        const kcl = () => {
          put(S, e.a - 1, row, one);
          put(S, e.b - 1, row, s.k(-1));
        };
        switch (e.kind) {
          case 'R': {
            const g = s.name(
              s.inv(ohms(s, e, value(e.v, around(s, 1e4)))),
              `g_${nm}`
            );
            conduct(S, e.a, e.b, g, s.neg(g));
            return;
          }
          case 'C': {
            // the capacitor for one step: a conductance …
            const g = s.name(
              s.mul(
                s.mul(q, fs),
                value(e.v, () => 1e-8)
              ),
              `g_${nm}`
            );
            const v = state(`v_${nm}`, e.v0 ?? 0);
            const c = state(`i_${nm}`, 0);
            const at = nextState.length;
            nextState.push(v, c);
            conduct(S, e.a, e.b, g, s.neg(g));
            // … and a current that carries the past
            const past = s.name(
              s.add(s.mul(g, v), s.mul(s.sub(q, one), c)),
              `past_${nm}`
            );
            inject(e.a, past);
            inject(e.b, s.neg(past));
            late.push(() => {
              const u = s.name(across(e), `v_${nm}′`);
              nextState[at] = u;
              nextState[at + 1] = s.name(
                s.sub(s.mul(g, u), past),
                `i_${nm}′`
              );
            });
            return;
          }
          case 'L': {
            const r = s.name(
              s.mul(
                s.mul(q, fs),
                value(e.v, () => 1)
              ),
              `r_${nm}`
            );
            const v = state(`v_${nm}`, 0);
            const c = state(`i_${nm}`, e.i0 ?? 0);
            const at = nextState.length;
            nextState.push(v, c);
            kcl();
            put(S, row, e.a - 1, one);
            put(S, row, e.b - 1, s.k(-1));
            put(S, row, row, s.neg(r));
            S.rhs[row].push(
              s.neg(
                s.name(
                  s.add(s.mul(r, c), s.mul(s.sub(q, one), v)),
                  `past_${nm}`
                )
              )
            );
            late.push(() => {
              nextState[at] = s.name(across(e), `v_${nm}′`);
              nextState[at + 1] = s.name(volt(row)!, `i_${nm}′`);
            });
            return;
          }
          case 'V':
            kcl();
            put(S, row, e.a - 1, one);
            put(S, row, e.b - 1, s.k(-1));
            S.rhs[row].push(value(e.v, () => 1));
            return;
          case 'X': {
            // the voltages stand in the ratio of the turns, the
            // currents the other way round
            const n = value(e.v, around(s, e.v));
            kcl();
            put(S, e.p! - 1, row, s.neg(n));
            put(S, e.m! - 1, row, n);
            put(S, row, e.a - 1, one);
            put(S, row, e.b - 1, s.k(-1));
            put(S, row, e.p! - 1, s.neg(n));
            put(S, row, e.m! - 1, n);
            return;
          }
          case 'I': {
            const v = value(e.v, () => 1e-3);
            inject(e.a, s.neg(v));
            inject(e.b, v);
            return;
          }
          case 'D': {
            const vt = e.v.n * VT;
            const at = shape.guess.length;
            shape.guess.push(0);
            const v0 = s.leaf(
              'guess',
              at,
              (t) =>
                ([
                  0, 0.3, 0.55, 0.62, 0.68, 0.5, -0.5, -3, 0.2,
                  0.45, 0.6, 0.65,
                ][t]
                  * e.v.n)
                / 1.752,
              `v0_${nm}`
            );
            const ex = s.name(
              s.mul(
                s.k(e.v.Is),
                s.op('exp', s.mul(v0, s.k(1 / vt)))
              ),
              `e_${nm}`
            );
            // its slope at the guess …
            const g = s.name(
              s.add(s.mul(ex, s.k(1 / vt)), s.k(1e-12)),
              `g_${nm}`
            );
            // … and where that line starts
            const c = s.name(
              s.sub(s.sub(ex, s.k(e.v.Is)), s.mul(g, v0)),
              `c_${nm}`
            );
            conduct(S, e.a, e.b, g, s.neg(g));
            inject(e.a, s.neg(c));
            inject(e.b, c);
            late.push(() => {
              const v = s.name(across(e), `v_${nm}`);
              const next = s.name(climb(v, v0, vt), `v1_${nm}`);
              guessUpdates[at] = { next, ok: tol(next, v0) };
            });
            return;
          }
          case 'A': {
            const at = shape.guess.length;
            shape.guess.push(0, 0);
            const [x0, c0] = ['x', 'c'].map((q, j) =>
              s.leaf(
                'guess',
                at + j,
                (t) => OTA_TRIALS[t][j],
                `${q}0_${nm}`
              )
            );
            const f = ota(s, e.v, x0, c0, nm);
            const [p, m, c] = [e.p!, e.m!, e.c!];
            const line = (node: number, g: V, hi: number, lo: number) => {
              if (!node) return;
              put(S, node - 1, hi - 1, g);
              put(S, node - 1, lo - 1, s.neg(g));
            };
            // out of c and into b
            const rest = s.name(
              s.sub(f.ic, s.mul(f.gc, c0)),
              `rest_${nm}`
            );
            conduct(S, c, e.b, f.gc, s.neg(f.gc));
            inject(c, s.neg(rest));
            inject(e.b, rest);
            // out of b and into a
            const start = s.name(
              s.sub(f.io, s.add(s.mul(f.gm, x0), s.mul(f.go, c0))),
              `start_${nm}`
            );
            line(e.a, s.neg(f.gm), p, m);
            line(e.a, s.neg(f.go), c, e.b);
            inject(e.a, start);
            line(e.b, f.gm, p, m);
            line(e.b, f.go, c, e.b);
            inject(e.b, s.neg(start));
            /**
             * the inputs. Beyond some 50 mV the output is at its
             * end and the line is flat, so it says little about
             * the way back: a try comes back by a factor of four,
             * and goes out by no more
             */
            const back = (x: V): V => {
              const less = s.op('lt', x0, s.k(0));
              const u = s.op('select', less, s.neg(x), x);
              const far = s.op('abs', x0);
              const out = s.add(s.mul(far, s.k(4)), s.k(0.1));
              const low = s.op(
                'select',
                s.op('lt', s.k(0.05), far),
                s.mul(far, s.k(0.25)),
                s.neg(out)
              );
              const high = s.op(
                'select',
                s.op('lt', far, s.k(0.3)),
                out,
                s.k(1e6)
              );
              const to = s.op('min', high, s.op('max', low, u));
              return s.op('select', less, s.neg(to), to);
            };
            late.push(() => {
              const x = s.name(s.sub(V_(p), V_(m)), `x_${nm}′`);
              const v = s.name(s.sub(V_(c), V_(e.b)), `c_${nm}′`);
              [back(x), climb(v, c0, e.v.n * VT)].forEach((v, j) => {
                const next = s.name(v, `${'xc'[j]}1_${nm}`);
                guessUpdates[at + j] = {
                  next, ok: tol(next, j ? c0 : x0),
                };
              });
            });
            return;
          }
          case 'OA': {
            put(S, e.a - 1, row, one);
            if (e.p) put(S, row, e.p - 1, one);
            if (e.m) put(S, row, e.m - 1, s.k(-1));
            const A = e.A ?? 1e5;
            if (!e.rails) {
              if (Number.isFinite(A) && e.finite)
                put(S, row, e.a - 1, s.k(-1 / A));
              return;
            }
            const [lo, hi] = e.rails;
            const at = shape.guess.length;
            const start = e.start ?? (lo + hi) / 2;
            const LO = live
              ? knob(`${key}.lo`, lo, 'lowest output')
              : s.k(lo);
            const HI = live
              ? knob(`${key}.hi`, hi, 'highest output')
              : s.k(hi);
            const m = s.name(
              s.mul(s.add(LO, HI), s.k(0.5)),
              `mid_${nm}`
            );
            const h = s.name(
              s.mul(s.sub(HI, LO), s.k(0.5)),
              `half_${nm}`
            );
            shape.guess.push(start);
            const o0 = s.leaf(
              'guess',
              at,
              (t) =>
                (lo + hi) / 2
                + ((hi - lo) / 2)
                  * [
                    0, 0.5, -0.5, 0.9, -0.9, 0.99, -0.99, 0.3, -0.3,
                    0.999, -0.999, 0.7,
                  ][t],
              `o0_${nm}`
            );
            const u = s.op('div', s.sub(o0, m), h);
            const ia = s.k(1 / A);
            // the inputs differ by what this output needs: atanh,
            // steep near the rails
            const f = s.mul(
              s.mul(h, ia),
              s.mul(
                s.k(0.5),
                s.op(
                  'log',
                  s.op('div', s.add(one, u), s.sub(one, u))
                )
              )
            );
            const d = s.op('div', ia, s.sub(one, s.mul(u, u)));
            put(S, row, e.a - 1, s.neg(d));
            S.rhs[row].push(
              s.name(s.sub(f, s.mul(d, o0)), `c_${nm}`)
            );
            let slot = -1;
            if (e.lag) {
              const lag = knob(
                `${key}.lag`,
                e.lag,
                'pull towards the last output'
              );
              const last = state(`o_${nm}`, start);
              slot = nextState.length;
              nextState.push(last);
              put(S, row, e.a - 1, s.neg(lag));
              S.rhs[row].push(s.neg(s.mul(lag, last)));
            }
            late.push(() => {
              const o = s.sub(V_(e.a), m);
              const lim = s.mul(h, s.k(1 - 1e-9));
              const over = s.op('lt', lim, s.op('abs', o));
              // past a rail the straight line is no guide: go
              // forward instead, from the inputs to what tanh
              // allows
              const drive = s.op(
                'div',
                s.mul(
                  s.sub(V_(e.p ?? 0), V_(e.m ?? 0)),
                  s.k(2 * A)
                ),
                h
              );
              const th = s.sub(
                one,
                s.op('div', s.k(2), s.add(s.op('exp', drive), one))
              );
              const forward = s.op(
                'max',
                s.neg(lim),
                s.op('min', lim, s.mul(h, th))
              );
              const next = s.name(
                s.add(s.op('select', over, forward, o), m),
                `o1_${nm}`
              );
              // near a rail a tiny step of the output is a large
              // one of the inputs: both have to be small. Hard
              // against it, the guess repeats
              const small = s.op(
                'le',
                s.mul(d, s.op('abs', s.sub(V_(e.a), o0))),
                s.k(1e-7)
              );
              guessUpdates[at] = {
                next,
                ok: s.op(
                  'or',
                  s.op('eq', next, o0),
                  s.op('and', small, tol(V_(e.a), o0))
                ),
              };
              if (slot >= 0) nextState[slot] = next;
            });
          }
        }
      });
      volt = solve(F, S, order, names, trace);
      late.forEach((f) => f());
      const out = opts.probe.map((p) => {
        const v = V_(net.names.indexOf(p));
        s.name(v, `v_${p}`);
        return v;
      });
      let done: V | null = null;
      for (const g of guessUpdates)
        done = done ? s.op('and', done, g.ok) : g.ok;
      if (done) NAME.set(done, 'close enough');
      return {
        done,
        guess: guessUpdates.map((g) => g.next),
        state: nextState, out,
      };
    }
  );
  return Object.assign(k, {
    order, unknowns: names, trace, net, opts,
  });
}

interface Cx {
  re: V | null;
  im: V | null;
}

/**
 * the circuit's response to a unit source at a complex frequency s:
 * two outputs, re and im, per probe
 */
export function planeKernel(
  net: Net,
  opts: PlaneOptions
): NetKernel {
  check(net, opts);
  const { n, branch, names } = unknowns(
    net,
    opts.currents ?? ((e) => e.kind === 'R')
  );
  const order: string[] = [];
  const trace: Step[] = [];
  const source = sourceOf(net, opts);
  const shape: Shape = {
    kind: 'plane', knobs: [], inputs: [], state: [], stateNames: [],
    guess: [],
    outputs: opts.probe.flatMap((p) => [`${p}.re`, `${p}.im`]),
  };
  const k = buildKernel(
    opts.name ?? 'plane',
    shape,
    (b: any): Roots => {
      const s = new Sym(b);
      const knob = (
        key: string,
        value: number,
        lab: string,
        at = around(s, value)
      ): V => {
        shape.knobs.push({ key, value, label: lab } as Knob);
        return s.leaf('knob', key, at, key);
      };
      /** one of slopesOf's numbers: how a current grows at rest */
      const slope = (key: string, value: number, lab: string): Cx =>
        re(knob(key, value, lab, anySlope(s, Math.sign(value))));
      const opt = (
        f: 'add' | 'sub',
        a: V | null,
        x: V | null
      ): V | null =>
        a && x
          ? s[f](a, x)
          : (a ?? (x && f === 'sub' ? s.neg(x) : x));
      const mul = (a: V | null, x: V | null): V | null =>
        a && x ? s.mul(a, x) : null;
      const neg = (c: Cx): Cx => ({
        re: c.re && s.neg(c.re),
        im: c.im && s.neg(c.im),
      });
      const F: Field<Cx> = {
        rate: (e) =>
          Math.max(
            e.re ? s.rate.get(e.re)! : 0,
            e.im ? s.rate.get(e.im)! : 0
          ),
        size: (es, t) =>
          Math.hypot(
            ...(['re', 'im'] as const).map((part) =>
              es.reduce(
                (x, e) =>
                  x + (e[part] ? s.tries.get(e[part]!)![t] : 0),
                0
              )
            )
          ),
        neg: (a) => neg(a),
        mul: (a, x) => ({
          re: opt('sub', mul(a.re, x.re), mul(a.im, x.im)),
          im: opt('add', mul(a.re, x.im), mul(a.im, x.re)),
        }),
        inv: (a) => {
          if (!a.im) return { re: s.inv(a.re!), im: null };
          // 1 / (a + jb) = (a − jb) / (a² + b²)
          const d = s.inv(
            opt('add', mul(a.re, a.re), mul(a.im, a.im))!
          );
          return { re: mul(a.re, d), im: s.neg(mul(a.im, d)!) };
        },
        sum: (xs) => {
          const re = xs.flatMap((x) => (x.re ? [x.re] : []));
          const im = xs.flatMap((x) => (x.im ? [x.im] : []));
          return { re: s.sum(re), im: s.sum(im) };
        },
        nil: (e) => !e.re && !e.im,
      };
      const om = Array.from(
        { length: TRIES },
        (_, t) => 2 * Math.PI * 20 * 1000 ** (t / (TRIES - 1))
      );
      const sigma = opts.axis
        ? null
        : s.leaf('s', 0, (t) => ((t % 3) - 1) * om[t] * 0.4, 'σ');
      const omega = s.leaf('s', 1, (t) => om[t], 'ω');
      const re = (v: V): Cx => ({ re: v, im: null });
      const one = re(s.k(1));
      const minus = re(s.k(-1));
      const times = (v: V): Cx => ({
        re: sigma && s.mul(sigma, v),
        im: s.mul(omega, v),
      });
      const S = system<Cx>(n);
      if (opts.leak !== 0)
        for (let i = 0; i < net.names.length - 1; i++)
          put(S, i, i, re(s.k(opts.leak ?? 1e-12)));
      net.parts.forEach((e, i) => {
        const key = keyOf(e, i, opts.named);
        const live = opts.live ? opts.live(e, i) : true;
        const row = branch[i];
        const law = lawOf(e);
        if (law) {
          // its currents, straight around where the part rests
          const node = { a: e.a, b: e.b, g: e.g! };
          const [a, b, g] = law.ends;
          const called = { a, b, g };
          for (const way of SLOPES) {
            if (!hasSlope(law, way)) continue;
            const { from, to, low } = way;
            // a higher voltage at a gives more current, and so a
            // lower one from the control to a
            const usual = way.key === 'w' ? -1e-4 : 1e-4;
            const q = slope(
              `${key}.${way.key}`,
              usual,
              `slope of I(${called[from]}, ${called[to]}) with `
                + `V(${g}, ${called[low]})`
            );
            for (const [at, x] of [
              [node[from], q],
              [node[to], neg(q)],
            ] as const) {
              put(S, at - 1, node.g - 1, x);
              put(S, at - 1, node[low] - 1, neg(x));
            }
          }
          return;
        }
        const value = (x: any): V =>
          live ? knob(key, x, label(net, e)) : s.k(x);
        switch (e.kind) {
          case 'R': {
            const r = ohms(
              s,
              e,
              value(
                typeof e.v === 'function'
                  ? e.v(0)
                  : e.v === 'signal'
                    ? 1e4
                    : e.v
              )
            );
            if (row >= 0) {
              put(S, e.a - 1, row, one);
              put(S, e.b - 1, row, minus);
              put(S, row, e.a - 1, one);
              put(S, row, e.b - 1, minus);
              put(S, row, row, re(s.neg(r)));
              return;
            }
            const g = s.name(s.inv(r), `g${i}`);
            conduct(S, e.a, e.b, re(g), re(s.neg(g)));
            return;
          }
          case 'C': {
            const y = times(value(e.v));
            conduct(S, e.a, e.b, y, neg(y));
            return;
          }
          case 'D': {
            const g = slope(
              `${key}.g`,
              1e-6,
              'slope of the diode at its resting voltage'
            );
            conduct(S, e.a, e.b, g, neg(g));
            return;
          }
          case 'X': {
            const n = value(e.v);
            const less = re(s.neg(n));
            put(S, e.a - 1, row, one);
            put(S, e.b - 1, row, minus);
            put(S, e.p! - 1, row, less);
            put(S, e.m! - 1, row, re(n));
            put(S, row, e.a - 1, one);
            put(S, row, e.b - 1, minus);
            put(S, row, e.p! - 1, less);
            put(S, row, e.m! - 1, re(n));
            return;
          }
          case 'A': {
            const [gm, gc, go] = [
              ['gm', 'output, by the inputs'],
              ['gc', 'control input'],
              ['go', 'output, by the control'],
            ].map(([k, what]) =>
              slope(`${key}.${k}`, 1e-4, `slope: ${what}`)
            );
            conduct(S, e.c!, e.b, gc, neg(gc));
            for (const [g, hi, lo] of [
              [gm, e.p!, e.m!],
              [go, e.c!, e.b],
            ] as const)
              for (const [node, q] of [
                [e.a, neg(g)],
                [e.b, g],
              ] as const) {
                put(S, node - 1, hi - 1, q);
                put(S, node - 1, lo - 1, neg(q));
              }
            return;
          }
          case 'I':
            return;
          default: {
            put(S, e.a - 1, row, one);
            if (e.kind !== 'OA') {
              put(S, e.b - 1, row, minus);
              put(S, row, e.a - 1, one);
              put(S, row, e.b - 1, minus);
              if (e.kind === 'L')
                put(S, row, row, neg(times(value(e.v))));
              else if (i === source) S.rhs[row].push(one);
              return;
            }
            if (e.p) put(S, row, e.p - 1, one);
            if (e.m) put(S, row, e.m - 1, minus);
            if (e.gbw) {
              const w = s.name(
                s.inv(
                  s.mul(
                    s.k(2 * Math.PI),
                    knob(
                      `${key}.gbw`,
                      e.gbw,
                      'gain–bandwidth product'
                    )
                  )
                ),
                `τ${i}`
              );
              put(S, row, e.a - 1, re(s.k(-1 / (e.A ?? 1e5))));
              put(S, row, e.a - 1, neg(times(w)));
            }
          }
        }
      });
      const volt = solve(F, S, order, names, trace);
      const out = opts.probe.flatMap((p) => {
        const at = net.names.indexOf(p);
        const h = at > 0 ? volt(at - 1) : null;
        const r = h?.re ?? s.k(0);
        const i = h?.im ?? s.k(0);
        s.name(r, `H.re`);
        s.name(i, `H.im`);
        return [r, i];
      });
      return { done: null, guess: [], state: [], out };
    }
  );
  return Object.assign(k, {
    order, unknowns: names, trace, net, opts,
  });
}
