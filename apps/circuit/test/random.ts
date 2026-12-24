// random.ts — circuits nobody designed: a number gives the same
// circuit every time, so a failure can be made again. `check` runs
// one of them compiled and on the reference.
import * as ck from '../src/index.ts';
import { circuit } from './reference.ts';

function generator(start: number) {
  let seed = start | 0;
  const next = () =>
    ((seed = (Math.imul(seed, 1664525) + 1013904223) | 0) >>> 0)
    / 2 ** 32;
  for (let i = 0; i < 4; i++) next();
  return next;
}

/** resistors, capacitors, coils, diodes and op amps with feedback */
export function randomCircuit(seed: number) {
  const r = generator(seed * 7919);
  const pick = <T,>(xs: T[]): T => xs[Math.floor(r() * xs.length)];
  const log = (a: number, b: number) => a * (b / a) ** r();
  const c = circuit();
  const f = log(60, 2000);
  const level = log(0.05, 5);
  c.V('in', '0', (t) => level * Math.sin(2 * Math.PI * f * t));
  const at = ['in'];
  const any = () => pick([...at, '0']);
  // every node hangs on something
  const n = 2 + Math.floor(r() * 6);
  for (let i = 0; i < n; i++) {
    c.R(pick(at), `n${i}`, log(100, 1e6));
    at.push(`n${i}`);
  }
  for (let i = 0; i < n + 2; i++) {
    const a = any();
    const b = any();
    if (a === b) continue;
    const k = r();
    if (k < 0.35) c.R(a, b, log(100, 1e6));
    else if (k < 0.7) c.C(a, b, log(1e-10, 1e-5));
    else if (k < 0.78) c.L(a, b, log(0.01, 5));
    else c.D(a, b, pick(['silicon', 'schottky', 'led']));
  }
  for (let i = 0; i < Math.floor(r() * 3); i++) {
    const [o, m] = [`o${i}`, `m${i}`];
    const rail = log(2, 15);
    const plus = any();
    const rails = r() < 0.7;
    c.OA(plus, m, o, rails ? { rails: [-rail, rail] } : {});
    // some of it to the other input, and it may latch
    if (rails && r() < 0.3) c.R(o, plus, log(1e3, 1e6));
    c.R(o, m, log(1e3, 1e6));
    c.R(m, r() < 0.7 ? '0' : any(), log(1e3, 1e5));
    if (r() < 0.4) c.C(o, m, log(1e-11, 1e-8));
    at.push(o);
  }
  c.R(pick(at.slice(1)), 'out', log(100, 1e5));
  c.R('out', '0', log(1e3, 1e6));
  return c;
}

export interface Verdict {
  /**
   * 'unsettled': the reference itself finds no answer, because
   * its tries do not agree or the voltages run away
   */
  what: 'same' | 'differs' | 'unsettled' | 'refused';
  /** the largest difference, as a part of the peak */
  off: number;
  tries: number;
}

export function check(seed: number, n = 2400): Verdict {
  const c = randomCircuit(seed);
  const net = c.net();
  let kernel: ck.Kernel;
  let low: ck.Lowered;
  try {
    const g = ck.compiler({ net, opts: { probe: ['out'] } });
    kernel = g.get('opt').kernel;
    low = g.get('wasm');
  } catch (e) {
    if (e instanceof ck.Singular)
      return { what: 'refused', off: 0, tries: 0 };
    throw e;
  }
  let want: ReturnType<typeof c.run>;
  try {
    want = c.run({ fs: 48000, n, probe: ['out'] });
  } catch {
    return { what: 'unsettled', off: 0, tries: 0 };
  }
  const got = ck.simulate(
    new ck.Engine(kernel, low),
    [ck.knobsOf(net.parts)],
    { V0: net.parts[0].v },
    { fs: 48000, n }
  );
  let peak = 1e-3;
  let off = 0;
  want.out.out.forEach((v, i) => {
    peak = Math.max(peak, Math.abs(v));
    const d = Math.abs(got.out[0][0][i] - v);
    if (!(d <= off)) off = d;
  });
  const settled = peak < 1e6 && !want.stuck;
  return {
    what: !settled
      ? 'unsettled'
      : off / peak < 1e-3
        ? 'same'
        : 'differs',
    off: off / peak,
    tries: got.tries,
  };
}
