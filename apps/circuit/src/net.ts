// net.ts — circuits as data, and what decides whether two of them
// can share a compiled kernel. No compiler in here: a page can tell
// that it already has the right kernel without loading one.

import type { Law } from './laws/law.ts';

export const VT = 0.025693;
export type Kind =
  | 'R' | 'C' | 'L' | 'V' | 'I' | 'D' | 'OA'
  // an ideal transformer: v turns from a to b for one from p to m
  | 'X'
  // three ends: a, b and the control g (laws/devices.ts)
  | 'Q' | 'J' | 'T' | 'P'
  // a transconductance amplifier: inputs p and m, output a, the
  // control current goes in at c and out at the supply b
  | 'A';
/** a part between the nodes a and b, by number: 0 is ground */
export interface Part {
  /** one of these, or the name of the part's own law */
  kind: Kind | (string & {});
  a: number;
  b: number;
  p?: number;
  m?: number;
  /** the control of a part with three ends: base, gate, grid */
  g?: number;
  /** where the control current of a transconductance amplifier enters */
  c?: number;
  /**
   * the law of a part with three ends, if it is not one of the four
   * above: one of the laws that parseLaws (laws/index.ts) returns
   */
  law?: Law;
  /**
   * a number, a function of time or 'signal' for a value that
   * arrives sample by sample, the { Is, n } of a diode or of the
   * control input of a transconductance amplifier, or the values
   * of a part with three ends
   */
  v?: any;
  /**
   * what to call the part in listings, when its place in the list
   * is not good enough: R, C1
   */
  as?: string;
  /**
   * the smallest value a knob can give this part: proof that a
   * resistor never reaches 0 Ω
   */
  lo?: number;
  v0?: number;
  i0?: number;
  ac?: number;
  rails?: [number, number];
  A?: number;
  finite?: boolean;
  gbw?: number;
  /**
   * for a saturating op amp with positive feedback: how strongly
   * its output holds on to its last value, so that it moves from
   * rail to rail over a few steps. 0 or absent without feedback
   */
  lag?: number;
  /**
   * where a saturating op amp's output is before the first step.
   * Default: halfway between the rails
   */
  start?: number;
}
export interface Net {
  names: string[];
  parts: Part[];
}

export interface NetOptions {
  /** node names whose voltages the kernel reports */
  probe: string[];
  /**
   * which component values stay adjustable after compiling; the
   * rest are folded in. Default: all of them
   */
  live?: (part: Part, index: number) => boolean;
  name?: string;
  /**
   * the trickle to ground at every node that keeps loose ends
   * solvable, in siemens. Default 1e-12
   */
  leak?: number;
  /**
   * settings to fold in instead of leaving them adjustable: steps
   * per second, and the rule (2 is trapezoidal)
   */
  fixed?: { fs?: number; q?: 1 | 2 };
  /**
   * call the knobs by the parts' own names (`as`) and not by their
   * places in the list. For a program that people read
   */
  named?: boolean;
}

/** what a kernel over frequencies can be told besides */
export interface PlaneOptions extends NetOptions {
  /** Unit source index. Defaults to the first V with ac !== 0. */
  source?: number;
  /** s = jω only */
  axis?: boolean;
  /**
   * resistors whose current is an unknown of its own (default:
   * all). 1 Ω beside 1 MΩ then enters as 1 and not as a
   * conductance a million times its neighbour's, whose sum 32-bit
   * lanes cannot hold
   */
  currents?: (part: Part) => boolean;
}

export const isSignal = (v: unknown): boolean =>
  typeof v === 'function' || v === 'signal';

// Keep the implicit excitation used for the matrix and its cache key identical.
export function sourceOf(net: Net, opts: PlaneOptions): number {
  return opts.source
    ?? net.parts.findIndex((e) => e.kind === 'V' && e.ac !== 0);
}

/**
 * a key two requests share exactly when one compiled kernel serves
 * both: same wiring and options, different values. Requests of one
 * kind: kernels over time and kernels over frequencies differ. The
 * values a run starts from (v0, i0, start) are not part of it,
 * since a run can be given others
 */
export function structure(net: Net, opts: PlaneOptions): string {
  const parts = net.parts.map((e, i) => {
    const sig = isSignal(e.v);
    const live = opts.live ? opts.live(e, i) : true;
    return [
      e.kind,
      e.a,
      e.b,
      e.p,
      e.m,
      e.g,
      e.c,
      sig ? 'f' : '',
      e.kind === 'D' || e.kind === 'A'
        ? `${e.v.Is},${e.v.n}`
        : e.g !== undefined
          ? (e.v.p ? 'p' : 'n') + (live ? '' : JSON.stringify(e.v))
          : live || sig || e.kind === 'OA'
          ? ''
          : e.v,
      e.rails ? (live ? 'r' : e.rails.join()) : '',
      e.finite === false ? 'i' : '',
      e.finite ? 'a' : '',
      e.gbw ? 'g' : '',
      e.lag ? 'l' : '',
      live ? 'k' : '',
      // folded in: the gain of an op amp, and whether a resistor
      // is known to stay above 0 Ω
      e.kind === 'OA' ? (e.A ?? '') : '',
      e.kind === 'R' && (e.lo ?? 0) >= 1e-3 ? 'p' : '',
      opts.named ? (e.as ?? '') : '',
      // its formulas, wherever they stood in their text
      e.law
        ? JSON.stringify(e.law, (k, x) => (k === 'at' ? undefined : x))
        : '',
      opts.currents?.(e) ? 'i' : '',
    ].join(':');
  });
  const { fixed, leak, named, axis, currents } = opts;
  const rest = [
    opts.probe.map((p) => net.names.indexOf(p)),
    fixed?.fs, fixed?.q, leak, named, sourceOf(net, opts), axis, !!currents,
  ];
  return `${parts.join(' ')}|${rest.join(';')}`;
}

/** what a part's knob or signal is called in a compiled kernel */
export const keyOf = (e: Part, i: number, named = false): string =>
  (named && e.as) || `${e.kind}${i}`;

/**
 * a netlist that can cross to a worker: functions of time become
 * 'signal'
 */
export const portable = (net: Net): Net => ({
  names: net.names.slice(),
  parts: net.parts.map((e) => {
    const {
      kind, a, b, p, m, g, c, law, v, as, lo, v0, i0, ac, rails, A,
      finite, gbw, lag, start,
    } = e;
    return {
      kind, a, b, p, m, g, c, law,
      v: isSignal(v) ? 'signal' : v,
      as, lo, v0, i0, ac, rails, A, finite, gbw, lag, start,
    };
  }),
});
