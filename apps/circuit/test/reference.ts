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

const at = (v: Value, t: number) =>
  typeof v === 'function' ? v(t) : v;

const ohms = (v: Value) => 1 / Math.max(1e-3, at(v, 0));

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
      e.k = ['V', 'L', 'OA'].includes(e.kind) ? k++ : -1;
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
      const bent = parts.filter((e) => e.kind === 'D' || e.rails);
      for (const e of parts) {
        e.x = 0; // a capacitor's voltage or a coil's current
        e.y = 0; // the other one of the two
        e.g = e.start ?? 0; // the last guess
        e.last = e.g;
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
          if (e.kind === 'V') z[e.k] = at(e.v, t);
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
            if (e.kind === 'D') {
              const vt = e.v.n * VT;
              const i = e.v.Is * Math.exp(e.g / vt);
              const G = i / vt + 1e-12;
              between(M, n, e.a, e.b, G);
              into(b, e.a, -(i - e.v.Is - G * e.g));
              into(b, e.b, i - e.v.Is - G * e.g);
            } else {
              const [lo, hi] = e.rails;
              const s = (hi - lo) / 2;
              const u = (e.g - (hi + lo) / 2) / s;
              const d = 1 / e.A / (1 - u * u);
              M[e.k * n + e.a - 1] -= d + e.lag;
              b[e.k] +=
                (s / e.A) * Math.atanh(u) - d * e.g - e.lag * e.last;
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
            const was = e.g;
            if (e.kind === 'D') {
              // an exponential overshoots: near and above its
              // knee, move by the logarithm of the step
              const vt = e.v.n * VT;
              const v = V(e.a) - V(e.b);
              const knee = vt * Math.log(vt / (Math.SQRT2 * e.v.Is));
              e.g = v;
              if (v > knee && Math.abs(v - was) > 2 * vt) {
                const r = (v - was) / vt;
                e.g =
                  was > 0
                    ? was + vt * Math.sign(r) * Math.log(1 + Math.abs(r))
                    : vt * Math.log(Math.max(v, vt) / vt);
                ok = false;
              }
              if (v < -80 * vt) e.g = Math.max(v, was - 5);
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
              e.g = v + m;
              if (e.g !== was && slope * Math.abs(V(e.a) - was) > 1e-8)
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
          if (e.rails) e.last = e.g;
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

    /**
     * the voltage at a node per volt of the source, one [re, im]
     * per frequency. Complex numbers as pairs of real equations
     */
    ac(freqs: number[], probe: string) {
      const n = layout();
      const row = names.indexOf(probe) - 1;
      return freqs.map((f) => {
        const w = 2 * Math.PI * f;
        const R = new Float64Array(n * n);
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
