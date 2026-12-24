// reference.ts — a circuit simulator with nothing clever in it, to
// compare the compiler with. It shares no code with src/. Every
// step fills a dense matrix part by part and eliminates with
// partial pivoting, again for every try of Newton's method.
//
//   const c = circuit();
//   c.V('in', '0', (t) => Math.sin(2 * Math.PI * 440 * t));
//   c.R('in', 'out', 10e3);
//   c.C('out', '0', 100e-9);
//   c.run({ fs: 48000, n: 480, probe: ['out'] }).out;
//   c.ac([100, 1000], 'out');  // one [re, im] per frequency
//
// Unknowns: a voltage per node (ground is '0'), then a current per
// voltage source, coil and op amp.

const VT = 0.025693; // kT/q at 25 °C, in volts

export const DIODES = {
  silicon: { Is: 2.52e-9, n: 1.752 },
  schottky: { Is: 1e-7, n: 1.05 },
  led: { Is: 1e-18, n: 1.9 },
};

type Value = number | ((t: number) => number);

export interface RunOptions {
  fs: number;
  n: number;
  probe: string[];
  over?: number;
  method?: 'trap' | 'be';
}

const now = (v: Value, t: number) =>
  typeof v === 'function' ? v(t) : v;

const ohms = (v: Value) => 1 / Math.max(1e-3, now(v, 0));

/**
 * parts with three ends, by their currents alone: from a to b, from
 * the control to b, and from the control to a, for the voltages u
 * (control to b) and w (control to a). Slopes come from differences
 */
const LAWS: Record<string, (v: any, u: number, w: number) => number[]> =
  {
    Q({ Is, bf, br, va }, u, w) {
      const f = Is * (Math.exp(u / VT) - 1);
      const b = Is * (Math.exp(w / VT) - 1);
      return [(f - b) * (1 - w / va), f / bf, b / br];
    },
    J({ Idss, Vp, la, Is }, u, w) {
      const half = (x: number) =>
        x > Vp ? Idss * (1 - x / Vp) ** 2 : 0;
      return [
        (half(u) - half(w)) * (1 + la * Math.abs(u - w)),
        Is * (Math.exp(u / VT) - 1),
        Is * (Math.exp(w / VT) - 1),
      ];
    },
    T({ mu, ex, kg, kp, kvb, rgi }, u, w) {
      const ln1 = (z: number) =>
        z > 34 ? z : Math.log1p(Math.exp(z));
      const plate = Math.max(0, u - w);
      const drive =
        (plate / kp)
        * ln1(kp * (1 / mu + u / Math.sqrt(kvb + plate * plate)));
      const on = VT * Math.log(VT / (1e-9 * rgi));
      return [
        (2 * drive ** ex) / kg,
        (VT / rgi) * ln1((u - on) / VT),
      ];
    },
    P({ mu, ex, kg, kp, kvb, rgi, vs }, u, w) {
      const ln1 = (z: number) =>
        z > 34 ? z : Math.log1p(Math.exp(z));
      const x = Math.max(0, u - w) / kvb;
      const drive = (vs / kp) * ln1(kp * (1 / mu + u / vs));
      const on = VT * Math.log(VT / (1e-9 * rgi));
      return [
        ((2 * drive ** ex) / kg)
          * (x / Math.hypot(1, (2 * x) / Math.PI)),
        (VT / rgi) * ln1((u - on) / VT),
      ];
    },
  };

export const DEVICES = {
  npn: { Is: 1e-14, bf: 200, br: 2, va: 75 },
  germanium: { Is: 5e-7, bf: 90, br: 6, va: 40, p: true },
  jfet: { Idss: 3e-3, Vp: -1.5, la: 0.01, Is: 1e-14 },
  triode: {
    mu: 100, ex: 1.4, kg: 1060, kp: 600, kvb: 300, rgi: 2000,
  },
  pentode: {
    mu: 7.9, ex: 1.35, kg: 890, kp: 60, kvb: 24, rgi: 1000,
    vs: 300,
  },
};

/** dense, column by column; null when a pivot vanishes */
function solve(A: Float64Array, b: Float64Array, n: number) {
  for (let k = 0; k < n; k++) {
    let m = k;
    for (let i = k + 1; i < n; i++)
      if (Math.abs(A[i * n + k]) > Math.abs(A[m * n + k])) m = i;
    if (Math.abs(A[m * n + k]) < 1e-18) return null;
    if (m !== k) {
      for (let j = k; j < n; j++) {
        const t = A[k * n + j];
        A[k * n + j] = A[m * n + j];
        A[m * n + j] = t;
      }
      const t = b[k];
      b[k] = b[m];
      b[m] = t;
    }
    for (let i = k + 1; i < n; i++) {
      const f = A[i * n + k] / A[k * n + k];
      if (!f) continue;
      for (let j = k; j < n; j++) A[i * n + j] -= f * A[k * n + j];
      b[i] -= f * b[k];
    }
  }
  const x = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let s = b[i];
    for (let j = i + 1; j < n; j++) s -= A[i * n + j] * x[j];
    x[i] = s / A[i * n + i];
  }
  return x;
}

export function circuit() {
  const names = ['0'];
  const parts: any[] = [];

  const node = (s: string) => {
    if (!names.includes(s)) names.push(s);
    return names.indexOf(s);
  };

  const add = (kind: string, a: string, b: string, v: any, o = {}) =>
    void parts.push({ kind, a: node(a), b: node(b), v, ...o });

  /** numbers the current unknowns; returns how many there are */
  const layout = () => {
    let k = names.length - 1;
    for (const e of parts)
      e.k = ['V', 'L', 'OA', 'X'].includes(e.kind) ? k++ : -1;
    return k;
  };

  /** a conductance G between nodes a and c of an n × n matrix */
  const between = (
    M: Float64Array,
    n: number,
    a: number,
    c: number,
    G: number
  ) => {
    if (a) M[(a - 1) * n + a - 1] += G;
    if (c) M[(c - 1) * n + c - 1] += G;
    if (!a || !c) return;
    M[(a - 1) * n + c - 1] -= G;
    M[(c - 1) * n + a - 1] -= G;
  };

  /** the ±1 entries of a part whose current is an unknown */
  const branch = (M: Float64Array, n: number, e: any) => {
    if (e.a) M[(e.a - 1) * n + e.k]++;
    if (e.b) M[(e.b - 1) * n + e.k]--;
    if (e.kind === 'OA') {
      if (e.p) M[e.k * n + e.p - 1]++;
      if (e.m) M[e.k * n + e.m - 1]--;
      return;
    }
    if (e.a) M[e.k * n + e.a - 1]++;
    if (e.b) M[e.k * n + e.b - 1]--;
    if (e.kind !== 'X') return;
    // the other winding of a transformer
    for (const [node, turns] of [[e.p, -e.v], [e.m, e.v]]) {
      if (!node) continue;
      M[(node - 1) * n + e.k] += turns;
      M[e.k * n + node - 1] += turns;
    }
  };

  /**
   * what a volt at the output of a saturating op amp does to the
   * difference of its inputs while capacitors hold their charge.
   * Above 0 the feedback is positive
   */
  const loop = (op: any) => {
    const n = layout();
    const A = new Float64Array(n * n);
    const z = new Float64Array(n);
    for (let i = 0; i < names.length - 1; i++)
      A[i * n + i] += 1e-12;
    for (const e of parts) {
      if (e.kind === 'R') between(A, n, e.a, e.b, ohms(e.v));
      if (e.kind === 'C') between(A, n, e.a, e.b, 1e3);
      if (e.kind === 'L') A[e.k * n + e.k] = 1;
      if (e === op) {
        // its output is a source of 1 V
        A[(e.a - 1) * n + e.k]++;
        A[e.k * n + e.a - 1]++;
        z[e.k] = 1;
      } else if (e.k >= 0 && e.kind !== 'L') branch(A, n, e);
    }
    const x = solve(A, z, n);
    if (!x) return 0;
    return (op.p ? x[op.p - 1] : 0) - (op.m ? x[op.m - 1] : 0);
  };

  const three = (e: any) => e.currents || e.kind in LAWS;

  /**
   * the currents of a part with three ends at u and w, and how
   * fast each of them grows with both
   */
  const flows = (e: any, u: number, w: number) => {
    const law = e.currents ?? LAWS[e.kind];
    const I = (u: number, w: number): number[] => law(e.v, u, w);
    const d = 1e-6;
    const mid = I(u, w);
    const [u0, u1] = [I(u - d, w), I(u + d, w)];
    const [w0, w1] = [I(u, w - d), I(u, w + d)];
    return mid.map((i, k) => ({
      from: k ? e.g : e.a,
      to: k === 2 ? e.a : e.b,
      i,
      // a junction keeps a trace of slope, as a diode does
      du: (u1[k] - u0[k]) / 2 / d + (k === 1 ? 1e-12 : 0),
      dw: (w1[k] - w0[k]) / 2 / d + (k === 2 ? 1e-12 : 0),
    }));
  };

  /**
   * the two currents of a transconductance amplifier, x across its
   * inputs and c from its control input to the supply: into c, and
   * out of the output. Their slopes come from differences too
   */
  const gm = (e: any, x: number, c: number) => {
    const I = (x: number, c: number) => {
      const i = e.v.Is * (Math.exp(c / (e.v.n * VT)) - 1);
      return [i, i * Math.tanh(x / (2 * VT))];
    };
    const d = 1e-6;
    const mid = I(x, c);
    const [x0, x1] = [I(x - d, c), I(x + d, c)];
    const [c0, c1] = [I(x, c - d), I(x, c + d)];
    const by = [0, 1].map((k) => ({
      i: mid[k],
      dx: (x1[k] - x0[k]) / 2 / d,
      dc: (c1[k] - c0[k]) / 2 / d + (k ? 0 : 1e-12),
    }));
    return [
      { from: e.c, to: e.b, ...by[0] },
      { from: e.b, to: e.a, ...by[1] },
    ];
  };
  const leanGm = (
    M: Float64Array,
    n: number,
    e: any,
    f: ReturnType<typeof gm>[0]
  ) => {
    for (const [node, out] of [[f.from, 1], [f.to, -1]]) {
      if (!node) continue;
      const r = (node - 1) * n - 1;
      if (e.p) M[r + e.p] += out * f.dx;
      if (e.m) M[r + e.m] -= out * f.dx;
      if (e.c) M[r + e.c] += out * f.dc;
      if (e.b) M[r + e.b] -= out * f.dc;
    }
  };

  /** the slopes of such a current in an n × n matrix */
  const lean = (
    M: Float64Array,
    n: number,
    e: any,
    f: ReturnType<typeof flows>[0]
  ) => {
    for (const [node, out] of [[f.from, 1], [f.to, -1]]) {
      if (!node) continue;
      const r = (node - 1) * n - 1;
      if (e.g) M[r + e.g] += out * (f.du + f.dw);
      if (e.b) M[r + e.b] -= out * f.du;
      if (e.a) M[r + e.a] -= out * f.dw;
    }
  };

  const C = {
    names,
    parts,
    R: (a: string, b: string, v: number) => add('R', a, b, v),
    C: (a: string, b: string, v: number) => add('C', a, b, v),
    L: (a: string, b: string, v: number) => add('L', a, b, v),
    V: (a: string, b: string, v: Value) => add('V', a, b, v),
    /** pushes its current out of b, into the circuit */
    I: (a: string, b: string, v: number) => add('I', a, b, v),
    D: (a: string, b: string, t: keyof typeof DIODES = 'silicon') =>
      add('D', a, b, DIODES[t]),
    /** a transistor: collector, base, emitter */
    Q: (c: string, g: string, e: string, v: any = DEVICES.npn) =>
      add('Q', c, e, v, { g: node(g) }),
    /** a JFET: drain, gate, source */
    J: (d: string, g: string, e: string, v: any = DEVICES.jfet) =>
      add('J', d, e, v, { g: node(g) }),
    /** a triode: plate, grid, cathode */
    T: (p: string, g: string, k: string, v: any = DEVICES.triode) =>
      add('T', p, k, v, { g: node(g) }),
    /** a pentode with its screen at v.vs: plate, grid, cathode */
    P: (p: string, g: string, k: string, v: any = DEVICES.pentode) =>
      add('P', p, k, v, { g: node(g) }),
    /**
     * a device of the test's own, between a and b with the control
     * g: its law for the compiler, and its currents for this one
     */
    device: (
      a: string,
      g: string,
      b: string,
      v: any,
      law: { kind: string },
      currents: (v: any, u: number, w: number) => number[]
    ) => add(law.kind, a, b, v, { g: node(g), law, currents }),
    /** an ideal transformer: n turns a–b for one turn c–d */
    X: (a: string, b: string, c: string, d: string, n: number) =>
      add('X', a, b, n, { p: node(c), m: node(d) }),
    /**
     * a transconductance amplifier: inputs + and −, output, control
     * input, and the supply below
     */
    A: (p: string, m: string, o: string, ctl: string, low: string) =>
      add('A', o, low, { Is: 1e-14, n: 2 }, {
        p: node(p), m: node(m), c: node(ctl),
      }),
    /** an op amp: inputs + and −, output; ideal without rails */
    OA: (
      p: string,
      m: string,
      o: string,
      opt: { rails?: [number, number] } = {}
    ) => {
      const pins = { p: node(p), m: node(m) };
      add('OA', o, '0', undefined, { ...pins, A: 1e5, ...opt });
    },

    /**
     * the circuit as the compiler takes it. A saturating op amp
     * also says where its output starts and whether it lags: with
     * positive feedback it moves over a few steps
     */
    net() {
      for (const e of parts) {
        if (!e.rails) continue;
        const [lo, hi] = e.rails;
        const m = (lo + hi) / 2;
        const b = loop(e);
        const plus = b > 1e-6;
        e.start = plus ? m + 0.3 * (hi - m) : m;
        e.lag = plus ? b / 0.8 : 0;
      }
      return { names: [...names], parts: parts.map((e) => ({ ...e })) };
    },

    /**
     * voltages over time, one array per probe; the mean number of
     * tries, and the steps that ended before two tries agreed
     */
    run(o: RunOptions) {
      C.net();
      const n = layout();
      const nodes = names.length - 1;
      const over = o.over ?? 1;
      const h = 1 / (o.fs * over);
      let x = new Float64Array(n);
      let tries = 0;
      let stuck = 0;
      let rule = 0;
      const V = (i: number) => (i ? x[i - 1] : 0);
      const bent = parts.filter(
        (e) =>
          e.kind === 'D' || e.kind === 'A' || e.rails || three(e)
      );
      for (const e of parts) {
        e.x = 0; // a capacitor's voltage or a coil's current
        e.y = 0; // the other one of the two
        // the last guess
        e.at = three(e) || e.kind === 'A' ? [0, 0] : (e.start ?? 0);
        e.last = e.at;
      }

      const A = new Float64Array(n * n);
      const M = new Float64Array(n * n);
      const z = new Float64Array(n);
      const b = new Float64Array(n);
      const into = (v: Float64Array, a: number, i: number) => {
        if (a) v[a - 1] += i;
      };

      /** everything straight: the same matrix for every step */
      const fill = (q: number) => {
        A.fill(0);
        for (let i = 0; i < nodes; i++) A[i * n + i] += 1e-12;
        for (const e of parts) {
          const G = (q * e.v) / h;
          if (e.k >= 0) branch(A, n, e);
          if (e.kind === 'R') between(A, n, e.a, e.b, ohms(e.v));
          if (e.kind === 'C') between(A, n, e.a, e.b, G);
          if (e.kind === 'L') A[e.k * n + e.k] -= G;
        }
      };

      const step = (t: number, q: number) => {
        if (q !== rule) fill((rule = q));
        z.fill(0);
        for (const e of parts) {
          if (e.kind === 'V') z[e.k] = now(e.v, t);
          if (e.kind === 'I') {
            into(z, e.a, -e.v);
            into(z, e.b, e.v);
          }
          const past = ((q * e.v) / h) * e.x + (q === 2 ? e.y : 0);
          if (e.kind === 'C') {
            into(z, e.a, past);
            into(z, e.b, -past);
          }
          if (e.kind === 'L') z[e.k] = -past;
        }
        for (let it = 0; it < 80; it++) {
          M.set(A);
          b.set(z);
          for (const e of bent)
            if (three(e)) {
              const [u, w] = e.at;
              const sign = e.v.p ? -1 : 1;
              for (const f of flows(e, u, w)) {
                lean(M, n, e, f);
                const rest = sign * (f.i - f.du * u - f.dw * w);
                into(b, f.from, -rest);
                into(b, f.to, rest);
              }
            } else if (e.kind === 'A') {
              const [x, c] = e.at;
              for (const f of gm(e, x, c)) {
                leanGm(M, n, e, f);
                const rest = f.i - f.dx * x - f.dc * c;
                into(b, f.from, -rest);
                into(b, f.to, rest);
              }
            } else if (e.kind === 'D') {
              const vt = e.v.n * VT;
              const i = e.v.Is * Math.exp(e.at / vt);
              const G = i / vt + 1e-12;
              between(M, n, e.a, e.b, G);
              into(b, e.a, -(i - e.v.Is - G * e.at));
              into(b, e.b, i - e.v.Is - G * e.at);
            } else {
              const [lo, hi] = e.rails;
              const s = (hi - lo) / 2;
              const u = (e.at - (hi + lo) / 2) / s;
              const d = 1 / e.A / (1 - u * u);
              M[e.k * n + e.a - 1] -= d + e.lag;
              b[e.k] +=
                (s / e.A) * Math.atanh(u) - d * e.at - e.lag * e.last;
            }
          const y = solve(M, b, n);
          if (!y) throw new Error('no unique solution');
          let ok = true;
          for (let i = 0; i < nodes; i++)
            if (
              Math.abs(y[i] - x[i])
              > 1e-7 + 1e-7 * Math.abs(y[i])
            )
              ok = false;
          x = y;
          tries++;
          for (const e of bent) {
            const was = e.at;
            // a step up along the line that touches the curve goes
            // far too high: take the current there, and the voltage
            // at which the junction carries it
            const climb = (v: number, old: number, vt: number) => {
              const from = Math.max(old, 0);
              return v > from
                ? from + vt * Math.log(1 + (v - from) / vt)
                : v;
            };
            if (three(e)) {
              const sign = e.v.p ? -1 : 1;
              const at = [e.b, e.a].map(
                (node) => sign * (V(e.g) - V(node))
              );
              let to = at;
              if (e.kind === 'Q' || e.kind === 'J')
                to = at.map((v, j) => climb(v, was[j], VT));
              if (e.kind === 'P' || e.kind === 'T') {
                // not too far across the knee in one step
                const old = was[0] - was[1];
                let v = at[0] - at[1];
                if (old > 2e-3) v = Math.max(v, old / 4 - 2, 1e-3);
                v = Math.min(v, 4 * Math.max(old, 0) + 40);
                to = [at[0], at[0] - v];
              }
              to.forEach((next, j) => {
                if (
                  Math.abs(next - at[j]) > 1e-7 * (1 + Math.abs(next))
                  || Math.abs(next - was[j])
                    > 1e-6 * (1 + Math.abs(next))
                )
                  ok = false;
              });
              e.at = to;
            } else if (e.kind === 'A') {
              const at = [V(e.p) - V(e.m), V(e.c) - V(e.b)];
              // the output is at its end 50 mV out: come back slowly
              const s = was[0] < 0 ? -1 : 1;
              const far = Math.abs(was[0]);
              const low = far > 0.05 ? far / 4 : -4 * far - 0.1;
              const high = far < 0.3 ? 4 * far + 0.1 : 1e6;
              const x = Math.min(high, Math.max(low, s * at[0]));
              const to = [s * x, climb(at[1], was[1], e.v.n * VT)];
              to.forEach((next, j) => {
                if (
                  Math.abs(next - at[j]) > 1e-7
                  || Math.abs(next - was[j]) > 1e-6
                )
                  ok = false;
              });
              e.at = to;
            } else if (e.kind === 'D') {
              const v = V(e.a) - V(e.b);
              e.at = climb(v, was, e.v.n * VT);
              if (Math.abs(e.at - v) > 1e-7) ok = false;
            } else {
              const [lo, hi] = e.rails;
              const m = (hi + lo) / 2;
              const s = (hi - lo) / 2;
              const lim = s * (1 - 1e-9);
              const slope = 1 / e.A / (1 - ((was - m) / s) ** 2);
              let v = V(e.a) - m;
              if (Math.abs(v) > lim) {
                // past a rail the straight line is no guide: go
                // forward from the inputs
                v = s * Math.tanh((e.A * (V(e.p) - V(e.m))) / s);
                v = Math.max(-lim, Math.min(lim, v));
              }
              e.at = v + m;
              if (e.at !== was && slope * Math.abs(V(e.a) - was) > 1e-8)
                ok = false;
            }
          }
          if (ok) break;
          if (it === 79) stuck++;
        }
        for (const e of parts) {
          if (e.kind === 'C') {
            const v = V(e.a) - V(e.b);
            const i = ((q * e.v) / h) * (v - e.x);
            e.y = i - (q === 2 ? e.y : 0);
            e.x = v;
          }
          if (e.kind === 'L') {
            e.x = x[e.k];
            e.y = V(e.a) - V(e.b);
          }
          if (e.rails) e.last = e.at;
        }
      };

      const out: Record<string, Float64Array> = {};
      for (const p of o.probe) out[p] = new Float64Array(o.n);
      for (let i = 0; i < o.n; i++) {
        for (let k = 0; k < over; k++) {
          const s = i * over + k;
          // the first step is backward Euler, so that a start that
          // does not fit the circuit does not ring
          step(s * h, s && o.method !== 'be' ? 2 : 1);
        }
        for (const p of o.probe) out[p][i] = V(names.indexOf(p));
      }
      return { out, stuck, tries: tries / (o.n * over) };
    },

    /** the voltages of the nodes while the source is at 0 V */
    rest() {
      const [{ v }] = parts;
      parts[0].v = () => 0;
      // sixty steps of a thousand seconds
      const o = { fs: 1e-3, n: 60, method: 'be' } as const;
      const { out, stuck } = C.run({ ...o, probe: names.slice(1) });
      parts[0].v = v;
      const volts = names.map((name) => out[name]?.at(-1) ?? 0);
      const calm = volts.every((x) => Math.abs(x) < 1e6);
      return { volts, settled: !stuck && calm };
    },

    /**
     * the voltage at a node per volt of the source, one [re, im]
     * per frequency, for a signal so small that every curve is
     * straight around `volts`, where the nodes rest. Complex
     * numbers as pairs of real equations
     */
    ac(freqs: number[], probe: string, volts?: number[]) {
      const n = layout();
      const row = names.indexOf(probe) - 1;
      const slopes = new Float64Array(n * n);
      const v = (i: number) => volts![i];
      for (const e of parts)
        if (e.kind === 'D') {
          const vt = e.v.n * VT;
          const g = Math.exp((v(e.a) - v(e.b)) / vt) * (e.v.Is / vt);
          between(slopes, n, e.a, e.b, g + 1e-12);
        } else if (e.kind === 'A') {
          const x = v(e.p) - v(e.m);
          for (const f of gm(e, x, v(e.c) - v(e.b)))
            leanGm(slopes, n, e, f);
        } else if (three(e)) {
          const sign = e.v.p ? -1 : 1;
          const u = sign * (v(e.g) - v(e.b));
          const w = sign * (v(e.g) - v(e.a));
          for (const f of flows(e, u, w)) lean(slopes, n, e, f);
        }
      return freqs.map((f) => {
        const w = 2 * Math.PI * f;
        const R = slopes.slice();
        const J = new Float64Array(n * n);
        const b = new Float64Array(2 * n);
        for (let i = 0; i < names.length - 1; i++)
          R[i * n + i] += 1e-12;
        for (const e of parts) {
          if (e.k >= 0) branch(R, n, e);
          if (e.kind === 'R') between(R, n, e.a, e.b, ohms(e.v));
          if (e.kind === 'C') between(J, n, e.a, e.b, w * e.v);
          if (e.kind === 'L') J[e.k * n + e.k] -= w * e.v;
          if (e.kind === 'V' && typeof e.v === 'function') b[e.k] = 1;
        }
        const M = new Float64Array(4 * n * n);
        for (let i = 0; i < n; i++)
          for (let j = 0; j < n; j++) {
            M[i * 2 * n + j] = R[i * n + j];
            M[(i + n) * 2 * n + j + n] = R[i * n + j];
            M[i * 2 * n + j + n] = -J[i * n + j];
            M[(i + n) * 2 * n + j] = J[i * n + j];
          }
        const x = solve(M, b, 2 * n);
        if (!x) throw new Error('no unique solution');
        return [x[row], x[row + n]] as const;
      });
    },
  };
  return C;
}

export type Circuit = ReturnType<typeof circuit>;
