// circuits.ts — circuits from guitar pedals and synthesizers, small
// to large. `knobs` gives each control its middle and its two ends;
// the tests turn them one at a time.
import { DEVICES } from './reference.ts';
import type { Circuit } from './reference.ts';

export interface Example {
  knobs: Record<string, [middle: number, lo: number, hi: number]>;
  /** adds the parts between 'in' and ground; returns the output */
  build(c: Circuit, k: Record<string, number>): string;
}

const turn: [number, number, number] = [0.5, 0, 1];
// a potentiometer's track never reaches 0 Ω
const track = (r: number, x: number) => Math.max(1, r * x);

/** the pickup of a guitar and the cable behind it */
const guitar = (c: Circuit, out: string, cable = 620e-12) => {
  c.R('in', 'coil', 6e3);
  c.L('coil', out, 2.4);
  c.C(out, '0', cable);
  c.R(out, '0', 250e3);
};

const gain = (c: Circuit, a: string, o: string, r: number) => {
  c.OA(a, `${o}-`, o, { rails: [-4.2, 4.2] });
  c.R(o, `${o}-`, r);
  c.R(`${o}-`, '0', 1e3);
};

const clip = (c: Circuit, a: string, o: string, r: number) => {
  c.R(a, o, r);
  c.D(o, '0');
  c.D('0', o);
};

const muff = (c: Circuit, a: string, o: string, x: number) => {
  c.R(a, `${o}l`, 39e3);
  c.C(`${o}l`, '0', 10e-9);
  c.C(a, `${o}h`, 4e-9);
  c.R(`${o}h`, '0', 22e3);
  c.R(`${o}l`, o, track(100e3, 1 - x));
  c.R(o, `${o}h`, track(100e3, x));
};

const volume = (c: Circuit, a: string, o: string, x: number) => {
  c.R(a, o, track(100e3, 1 - x));
  c.R(o, '0', track(100e3, x));
  c.R(o, '0', 1e6);
};

export const EXAMPLES: Record<string, Example> = {
  'one resistor and one capacitor': {
    knobs: { R: [15e3, 1e3, 100e3], C: [22e-9, 1e-9, 1e-6] },
    build(c, k) {
      c.R('in', 'out', k.R);
      c.C('out', '0', k.C);
      return 'out';
    },
  },
  'a coupling capacitor': {
    knobs: { C: [100e-9, 1e-9, 1e-6] },
    build(c, k) {
      c.C('in', 'out', k.C);
      c.R('out', '0', 100e3);
      return 'out';
    },
  },
  'a pickup, its cable and an amplifier': {
    knobs: { load: [1e6, 2e3, 10e6], cable: [620e-12, 1e-10, 2e-9] },
    build(c, k) {
      guitar(c, 'out', k.cable);
      c.R('out', '0', k.load);
      return 'out';
    },
  },
  'a tone control with one knob': {
    knobs: { tone: turn },
    build(c, k) {
      muff(c, 'in', 'out', k.tone);
      c.R('out', '0', 1e6);
      return 'out';
    },
  },
  'a tone stack with three knobs': {
    knobs: { treble: turn, bass: turn, middle: turn },
    build(c, k) {
      c.C('in', 'a', 250e-12);
      c.R('a', 'out', track(250e3, 1 - k.treble));
      c.R('out', 'b', track(250e3, k.treble));
      c.R('in', 'x', 56e3);
      c.C('x', 'b', 20e-9);
      c.C('x', 'e', 20e-9);
      c.R('b', 'd', track(1e6, k.bass));
      c.R('d', 'e', track(25e3, 1 - k.middle));
      c.R('e', '0', track(25e3, k.middle));
      c.R('out', '0', 10e6);
      return 'out';
    },
  },
  'four low-pass stages with feedback': {
    knobs: { cutoff: [800, 50, 8e3], feedback: [2, 0, 3.9] },
    build(c, k) {
      // the sum of the input and −feedback × the last stage
      c.OA('0', 's-', 's');
      c.R('in', 's-', 10e3);
      c.R('back', 's-', 10e3);
      c.R('s', 's-', 10e3);
      let from = 's';
      for (const i of [1, 2, 3, 4]) {
        c.R(from, `n${i}`, 10e3);
        c.C(`n${i}`, '0', 1 / (2 * Math.PI * k.cutoff * 10e3));
        c.OA(`n${i}`, `o${i}`, `o${i}`);
        from = `o${i}`;
      }
      c.OA('0', 'i-', 'i');
      c.R('o4', 'i-', 10e3);
      c.R('i', 'i-', 10e3 * k.feedback + 1e-3);
      c.OA('0', 'b-', 'back');
      c.R('i', 'b-', 10e3);
      c.R('back', 'b-', 10e3);
      return 'o4';
    },
  },
  'a booster between two rails': {
    knobs: { gain: [70e3, 1, 990e3], bias: [4.5, 1, 8] },
    build(c, k) {
      c.C('in', 'p', 100e-9);
      c.V('bias', '0', k.bias);
      c.R('p', 'bias', 1e6);
      c.OA('p', 'm', 'o', { rails: [0.3, 8.7] });
      c.R('o', 'm', k.gain);
      c.R('m', 'g', 10e3);
      c.C('g', '0', 100e-6);
      c.C('o', 'out', 1e-6);
      c.R('out', '0', 100e3);
      return 'out';
    },
  },
  'a second-order filter that saturates': {
    knobs: { C: [20e-9, 3e-9, 160e-9], K: [12e3, 1, 21e3] },
    build(c, k) {
      c.R('in', 'a', 10e3);
      c.R('a', 'p', 10e3);
      c.C('p', '0', k.C);
      c.C('a', 'out', k.C);
      c.OA('p', 'm', 'out', { rails: [-3, 3] });
      c.R('out', 'm', k.K);
      c.R('m', '0', 10e3);
      return 'out';
    },
  },
  'an oscillator with a square and a triangle': {
    knobs: { rate: [22e3, 4.7e3, 220e3] },
    build(c, k) {
      // a comparator with hysteresis charges its own capacitor
      c.OA('p', 'm', 'out', { rails: [-5, 5] });
      c.R('out', 'p', 47e3);
      c.R('p', '0', 47e3);
      c.R('out', 'm', k.rate);
      c.C('m', '0', 10e-9);
      c.R('in', 'm', 1e6);
      return 'out';
    },
  },
  'two diodes against each other': {
    knobs: { R: [2.2e3, 100, 47e3] },
    build(c, k) {
      clip(c, 'in', 'out', k.R);
      c.C('out', '0', 10e-9);
      return 'out';
    },
  },
  'a gate: diodes that a current opens': {
    knobs: { I: [200e-6, 1e-9, 1e-3] },
    build(c, k) {
      // the current splits between two diodes; the signal passes
      // through both, by the slope each has at its share
      c.C('in', 'a', 1e-6);
      c.R('a', '0', 10e3);
      c.D('top', 'a');
      c.D('top', 'out');
      c.I('0', 'top', k.I);
      c.R('out', '0', 10e3);
      return 'out';
    },
  },
  'a voltage doubler': {
    knobs: { load: [100e3, 1e3, 1e6] },
    build(c, k) {
      c.C('in', 'a', 1e-6);
      c.D('0', 'a', 'schottky');
      c.D('a', 'out', 'schottky');
      c.C('out', '0', 100e-9);
      c.R('out', '0', k.load);
      return 'out';
    },
  },
  'diodes in the feedback of an op amp': {
    knobs: { drive: [250e3, 1, 500e3] },
    build(c, k) {
      c.OA('in', 'm', 'out', { rails: [-4.2, 4.2] });
      c.R('out', 'm', 51e3 + k.drive);
      c.C('out', 'm', 51e-12);
      c.D('out', 'm');
      c.D('m', 'out');
      c.R('m', 'g', 4.7e3);
      c.C('g', '0', 47e-9);
      return 'out';
    },
  },
  'a transistor that clips in its own feedback': {
    knobs: { feedback: [470e3, 100e3, 2e6], gain: [150, 10, 1e3] },
    build(c, k) {
      // the middle stage of a Big Muff
      c.V('vcc', '0', 9);
      c.C('in', 'x', 100e-9);
      c.R('x', 'b', 10e3);
      c.R('b', '0', 100e3);
      c.R('c', 'b', k.feedback);
      c.C('c', 'b', 470e-12);
      c.C('c', 'y', 1e-6);
      c.D('y', 'b');
      c.D('b', 'y');
      c.R('vcc', 'c', 10e3);
      c.R('e', '0', k.gain);
      c.Q('c', 'b', 'e');
      c.C('c', 'out', 100e-9);
      c.R('out', '0', 100e3);
      return 'out';
    },
  },
  'a fuzz of two germanium transistors': {
    knobs: { fuzz: [0.9, 0, 1], volume: turn },
    build(c, k) {
      const ge = DEVICES.germanium;
      c.V('neg', '0', -9);
      c.C('in', 'b', 2.2e-6);
      c.Q('c1', 'b', '0', ge);
      c.R('neg', 'c1', 33e3);
      c.Q('c2', 'c1', 'e', { ...ge, bf: 120 });
      c.R('neg', 'm', 470);
      c.R('m', 'c2', 8.2e3);
      c.R('e', 'b', 100e3);
      // the pot from the emitter to ground, a capacitor at its wiper
      c.R('e', 'w', track(1e3, k.fuzz));
      c.R('w', '0', track(1e3, 1 - k.fuzz));
      c.C('w', '0', 20e-6);
      c.C('m', 'o', 10e-9);
      volume(c, 'o', 'out', k.volume);
      return 'out';
    },
  },
  'a pair with a mirror': {
    knobs: { tail: [11.3e3, 1e3, 1e6], load: [10e3, 100, 1e6] },
    build(c, k) {
      const pnp = { ...DEVICES.npn, p: true };
      c.V('vp', '0', 12);
      c.V('vn', '0', -12);
      c.R('in', 'x', 100e3);
      c.R('x', '0', 1e3);
      c.Q('a', 'x', 'e');
      c.Q('out', '0', 'e');
      c.Q('a', 'a', 'vp', pnp);
      c.Q('out', 'a', 'vp', pnp);
      c.R('e', 'vn', k.tail);
      c.R('out', '0', k.load);
      return 'out';
    },
  },
  'a field-effect transistor as a resistor': {
    knobs: { gate: [-0.9, -3, 0.2], C: [10e-9, 1e-9, 1e-6] },
    build(c, k) {
      c.V('gate', '0', k.gate);
      c.R('gate', 'g', 1e6);
      // half of the signal at the gate straightens the channel
      c.R('out', 'g', 1e6);
      c.R('in', 'out', 10e3);
      c.J('out', 'g', '0');
      c.C('out', '0', k.C);
      return 'out';
    },
  },
  'a signal across all three, in both directions': {
    knobs: { control: [0.6, -1, 1], R: [10e3, 100, 300e3] },
    build(c, k) {
      c.V('g', '0', k.control);
      c.R('g', 'b', 10e3);
      c.R('in', 'q', k.R);
      c.Q('q', 'b', '0');
      c.R('in', 'j', k.R);
      c.J('j', 'b', '0');
      c.R('in', 't', k.R);
      c.T('t', 'b', '0');
      for (const end of ['q', 'j', 't']) c.R(end, 'out', 100e3);
      c.R('out', '0', 100e3);
      return 'out';
    },
  },
  'two field-effect stages': {
    knobs: { drain: [4.7e3, 500, 47e3], source: [1e3, 100, 10e3] },
    build(c, k) {
      const p = { ...DEVICES.jfet, p: true };
      c.V('vcc', '0', 9);
      c.R('in', 'g', 1e6);
      c.J('d', 'g', 's');
      c.R('vcc', 'd', k.drain);
      c.R('s', '0', k.source);
      c.C('s', '0', 1e-6);
      c.J('out', 'd', 'vcc', p);
      c.R('out', '0', 2.2e3);
      return 'out';
    },
  },
  'two triodes in a row': {
    knobs: { drive: [1e6, 1, 5e6], cathode: [1.5e3, 200, 20e3] },
    build(c, k) {
      c.V('b', '0', 300);
      c.R('in', 'g1', 68e3);
      c.T('p1', 'g1', 'k1');
      c.C('p1', 'g1', 2.4e-12);
      c.R('b', 'p1', 100e3);
      c.R('k1', '0', k.cathode);
      c.C('k1', '0', 1e-6);
      c.C('p1', 'x', 22e-9);
      c.R('x', 'g2', 470e3 + k.drive);
      c.R('g2', '0', 1e6);
      c.T('p2', 'g2', 'k2');
      c.R('b', 'p2', 100e3);
      c.R('k2', '0', 1.5e3);
      c.C('p2', 'out', 22e-9);
      c.R('out', '0', 1e6);
      return 'out';
    },
  },
  'a transformer and a loudspeaker': {
    knobs: { turns: [30, 5, 100], source: [2e3, 100, 40e3] },
    build(c, k) {
      c.R('in', 'p', k.source);
      // what is left of the core when the current in both windings
      // cancels, and what the windings do not share
      c.L('p', '0', 40);
      c.X('p', '0', 's', '0', k.turns);
      c.L('s', 't', 50e-6);
      // the coil, and the cone on its spring
      c.R('t', 'u', 6.5);
      c.L('u', 'v', 0.6e-3);
      c.R('v', '0', 50);
      c.L('v', '0', 25e-3);
      c.C('v', '0', 160e-6);
      return 't';
    },
  },
  'a volume set by a current': {
    knobs: {
      amount: [47e3, 1e4, 1e7],
      attenuate: [1000, 100, 1e5],
    },
    build(c, k) {
      c.V('low', '0', -12);
      c.R('in', 'x', 1e5);
      c.R('x', '0', k.attenuate);
      c.R('0', 'ctl', k.amount);
      c.A('x', '0', 'i', 'ctl', 'low');
      c.R('i', 'out', 47e3);
      c.C('i', 'out', 47e-12);
      c.OA('0', 'i', 'out', { rails: [-10.5, 10.5] });
      return 'out';
    },
  },
  'two integrators in a loop': {
    knobs: {
      current: [1e5, 1e4, 1e7],
      damping: [4.7e4, 2.2e3, 1e6],
    },
    build(c, k) {
      c.V('low', '0', -12);
      c.R('0', 'c1', k.current);
      c.R('0', 'c2', k.current);
      // the input, minus the low-pass, minus some of the band-pass
      c.R('in', 's', 1e5);
      c.R('lp', 's', 1e5);
      c.R('bp', 's', k.damping);
      c.R('s', 'hp', 1e5);
      c.OA('0', 's', 'hp', { rails: [-10.5, 10.5] });
      const stage = (from: string, ctl: string, to: string) => {
        c.R(from, `${to}x`, 1e5);
        c.R(`${to}x`, '0', 470);
        c.A(`${to}x`, '0', `${to}i`, ctl, 'low');
        c.C(`${to}i`, '0', 1e-9);
        c.OA(`${to}i`, to, to);
      };
      stage('hp', 'c1', 'bp');
      stage('bp', 'c2', 'lp');
      return 'lp';
    },
  },
  'a follower that its input speeds up, on a soft supply': {
    knobs: {
      amount: [1e5, 1e4, 1e7],
      supply: [1000, 10, 1e4],
    },
    build(c, k) {
      c.V('low', '0', -12);
      c.R('vee', 'low', k.supply);
      c.C('vee', '0', 1e-7);
      // the signal reaches the control as well as an input
      c.R('0', 'ctl', k.amount);
      c.R('in', 'ctl', 1e5);
      c.A('in', 'i', 'i', 'ctl', 'vee');
      c.C('i', '0', 1e-9);
      c.R('i', 'vee', 1e6);
      return 'i';
    },
  },
  'two pentodes in turn': {
    knobs: { bias: [-30, -60, -5], drive: [20, 2, 80] },
    build(c, k) {
      c.V('b', '0', 400);
      c.V('bias', '0', k.bias);
      // one grid up, the other one down
      c.X('in', '0', 'x', 'bias', 1 / k.drive);
      c.X('in', '0', 'bias', 'y', 1 / k.drive);
      c.R('x', 'g1', 4.7e3);
      c.R('y', 'g2', 4.7e3);
      c.P('p1', 'g1', '0');
      c.P('p2', 'g2', '0');
      c.X('p1', 'b', 's', '0', 12);
      c.X('b', 'p2', 's', '0', 12);
      c.R('s', 't', 6.5);
      c.L('t', '0', 0.6e-3);
      c.R('s', '0', 200);
      return 's';
    },
  },
  'guitar, booster, clipper, tone, volume': {
    knobs: {
      gain: [52e3, 110, 180e3],
      R: [2.5e3, 550, 46e3],
      tone: turn,
      level: turn,
    },
    build(c, k) {
      guitar(c, 'a');
      c.R('a', '0', 1e6);
      gain(c, 'a', 'b', k.gain);
      clip(c, 'b', 'c', k.R);
      muff(c, 'c', 'd', k.tone);
      volume(c, 'd', 'out', k.level);
      return 'out';
    },
  },
  'the same with a buffer between the stages': {
    knobs: { gain: [52e3, 110, 180e3], tone: turn },
    build(c, k) {
      const buffer = (a: string) => {
        c.OA(a, `${a}'`, `${a}'`);
        return `${a}'`;
      };
      guitar(c, 'a');
      gain(c, buffer('a'), 'b', k.gain);
      clip(c, buffer('b'), 'c', 2.5e3);
      muff(c, buffer('c'), 'd', k.tone);
      volume(c, buffer('d'), 'out', 0.7);
      return 'out';
    },
  },
};

/** the settings of an example: the middle, then one knob at an end */
export function settings(e: Example): Record<string, number>[] {
  const middle = Object.fromEntries(
    Object.entries(e.knobs).map(([k, [m]]) => [k, m])
  );
  return [
    middle,
    ...Object.entries(e.knobs).flatMap(([k, [, lo, hi]]) => [
      { ...middle, [k]: lo },
      { ...middle, [k]: hi },
    ]),
  ];
}

/** a chord that fades in and has a click in it */
export const signal = (t: number) =>
  (1 - Math.exp(-t / 0.002))
    * (0.9 * Math.sin(2 * Math.PI * 196 * t)
      + 0.5 * Math.sin(2 * Math.PI * 294 * t + 1)
      + 0.2 * Math.sin(2 * Math.PI * 3100 * t))
  + (t > 0.01 && t < 0.0102 ? 0.5 : 0);
