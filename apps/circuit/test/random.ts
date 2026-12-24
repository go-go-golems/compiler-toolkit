// random.ts — circuits nobody designed: a number gives the same
// circuit every time, so a failure can be made again. `check` runs
// one of them compiled and on the reference.
import * as ck from '../src/index.ts';
import { DEVICES, circuit } from './reference.ts';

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

/**
 * transistors, JFETs and tubes between a supply and ground, wired at
 * random: some amplify, some are upside down or shorted
 */
export function randomStages(seed: number) {
  const r = generator(seed * 104729 + 7);
  const pick = <T,>(xs: T[]): T => xs[Math.floor(r() * xs.length)];
  const log = (a: number, b: number) => a * (b / a) ** r();
  const c = circuit();
  const f = log(60, 2000);
  const tubes = r() < 0.3;
  const level = log(0.01, tubes ? 20 : 3);
  c.V('in', '0', (t) => level * Math.sin(2 * Math.PI * f * t));
  c.V('top', '0', tubes ? log(100, 350) : log(3, 20));
  const at = ['in'];
  const count = 1 + Math.floor(r() * 4);
  const size = tubes ? 10 : 1;
  for (let i = 0; i < count; i++) {
    const [x, g, y] = [`x${i}`, `g${i}`, `y${i}`];
    // the control gets a signal through a resistor or a capacitor
    if (r() < 0.6) c.R(pick(at), g, log(1e3, 1e6));
    else c.C(pick(at), g, log(1e-9, 1e-6));
    c.R(g, pick(['0', '0', 'top', x]), log(1e4, 2e6));
    const n = r();
    const bjt = { ...DEVICES.npn, bf: log(30, 800) };
    const flip = !tubes && r() < 0.4;
    const [up, down] = flip ? ['0', 'top'] : ['top', '0'];
    c.R(up, x, log(500, 5e4) * size);
    if (r() < 0.7) c.R(y, down, log(10, 5e3) * size);
    else c.R(y, down, 1);
    if (r() < 0.3) c.C(y, down, log(1e-7, 1e-5));
    if (tubes && r() < 0.4) c.P(x, g, y);
    else if (tubes) c.T(x, g, y);
    else if (n < 0.6) c.Q(x, g, y, { ...bjt, p: flip });
    else if (n < 0.7) c.Q(x, g, y, { ...DEVICES.germanium, p: flip });
    else c.J(x, g, y, { ...DEVICES.jfet, p: flip });
    if (r() < 0.25) c.C(x, g, log(1e-12, 1e-9));
    if (r() < 0.2) {
      c.D(x, g);
      c.D(g, x);
    }
    at.push(r() < 0.8 ? x : y);
  }
  // the last one, without its steady voltage or with it
  const last = at.at(-1)!;
  if (r() < 0.6) c.C(last, 'out', log(1e-8, 1e-5));
  else c.R(last, 'out', log(100, 1e5));
  c.R('out', '0', log(1e3, 1e6));
  return c;
}

export const MAKERS = { mixed: randomCircuit, stages: randomStages };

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

/** a kernel and its 64-bit code; null if it is refused */
function compiled(net: ck.Net, plane: boolean) {
  try {
    const opts = { probe: ['out'] };
    const g = ck.compiler({ net, opts, ...(plane && { plane }) });
    return new ck.Engine(g.get('opt').kernel, g.get('wasm'));
  } catch (e) {
    if (e instanceof ck.Singular) return null;
    throw e;
  }
}

/** how far two rows of numbers are apart, against their peak */
function judge(
  got: ArrayLike<number>,
  want: ArrayLike<number>,
  settled: boolean,
  { floor, limit, tries }: Record<'floor' | 'limit' | 'tries', number>
): Verdict {
  let peak = floor;
  let off = 0;
  for (let i = 0; i < want.length; i++) {
    peak = Math.max(peak, Math.abs(want[i]));
    const d = Math.abs(got[i] - want[i]);
    if (!(d <= off)) off = d;
  }
  const what = !(settled && peak < 1e6)
    ? 'unsettled'
    : off / peak < limit
      ? 'same'
      : 'differs';
  return { what, off: off / peak, tries };
}

const NOT = { off: 0, tries: 0 };

export function check(
  seed: number,
  make: keyof typeof MAKERS = 'mixed',
  n = 2400
): Verdict {
  const c = MAKERS[make](seed);
  const net = c.net();
  const engine = compiled(net, false);
  if (!engine) return { what: 'refused', ...NOT };
  let want: ReturnType<typeof c.run>;
  try {
    want = c.run({ fs: 48000, n, probe: ['out'] });
  } catch {
    return { what: 'unsettled', ...NOT };
  }
  const { out, tries } = ck.simulate(
    engine,
    [ck.knobsOf(net.parts)],
    { V0: net.parts[0].v },
    { fs: 48000, n }
  );
  return judge(out[0][0], want.out.out, !want.stuck, {
    floor: 1e-3, limit: 1e-3, tries,
  });
}

const W = Array.from(
  { length: 13 },
  (_, i) => 2 * Math.PI * 20 * 1000 ** (i / 12)
);

/** the same for a small signal, around the point where it rests */
export function checkSmall(
  seed: number,
  make: keyof typeof MAKERS = 'mixed'
): Verdict {
  const c = MAKERS[make](seed);
  const net = c.net();
  const engine = compiled(net, true);
  if (!engine) return { what: 'refused', ...NOT };
  let rest: ReturnType<typeof c.rest>;
  let want: number[];
  try {
    rest = c.rest();
    want = c.ac(W.map((w) => w / 2 / Math.PI), 'out', rest.volts).flat();
  } catch {
    return { what: 'unsettled', ...NOT };
  }
  const { volts, settled } = rest;
  const [[re, im]] = ck.respond(
    engine,
    [{ ...ck.knobsOf(net.parts), ...ck.slopesOf(net.parts, volts) }],
    { re: W.map(() => 0), im: W }
  );
  return judge(W.flatMap((_, i) => [re[i], im[i]]), want, settled, {
    floor: 1e-6, limit: 1e-4, tries: 0,
  });
}
