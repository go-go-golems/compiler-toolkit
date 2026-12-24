// circuits.ts — circuits from guitar pedals and synthesizers, small
// to large. `knobs` gives each control its middle and its two ends;
// the tests turn them one at a time.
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
