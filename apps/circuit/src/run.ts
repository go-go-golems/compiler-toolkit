// run.ts — drive compiled kernels: `simulate` steps through time
// and `respond` walks over frequencies, for one circuit or for as
// many settings of it as there are lanes.

import { Engine } from './host.ts';
import type { Part } from './net.ts';
import { VT, keyOf } from './net.ts';
import { slopesAt } from './laws/derive.ts';
import { lawOf } from './laws/devices.ts';
import { otaAt } from './ota.ts';

/**
 * the knob values of a netlist, for a kernel compiled from one of
 * the same structure
 */
export function knobsOf(
  parts: Part[],
  named = false
): Record<string, number> {
  const out: Record<string, number> = {};
  parts.forEach((e, i) => {
    const key = keyOf(e, i, named);
    if (typeof e.v === 'number') out[key] = e.v;
    if (e.g !== undefined)
      for (const [k, x] of Object.entries(e.v))
        if (typeof x === 'number') out[`${key}.${k}`] = x;
    if (e.rails) {
      out[`${key}.lo`] = e.rails[0];
      out[`${key}.hi`] = e.rails[1];
    }
    if (e.lag) out[`${key}.lag`] = e.lag;
    if (e.gbw) out[`${key}.gbw`] = e.gbw;
  });
  return out;
}

/**
 * what a small signal sees of diodes, transistors, JFETs and
 * triodes: their slopes at the voltages where the circuit rests,
 * one per node. They are further knobs of a plane kernel
 */
export function slopesOf(
  parts: Part[],
  volts: ArrayLike<number>,
  named = false
): Record<string, number> {
  const out: Record<string, number> = {};
  parts.forEach((e, i) => {
    const key = keyOf(e, i, named);
    const v = (node: number) => (node ? volts[node] : 0);
    if (e.kind === 'D') {
      const vt = e.v.n * VT;
      const rise = Math.exp((v(e.a) - v(e.b)) / vt);
      out[`${key}.g`] = (e.v.Is / vt) * rise + 1e-12;
    }
    if (e.kind === 'A') {
      const at = otaAt(e.v, v(e.p!) - v(e.m!), v(e.c!) - v(e.b));
      for (const k of ['gc', 'go', 'gm'] as const)
        out[`${key}.${k}`] = at[k];
    }
    const law = lawOf(e);
    if (!law) return;
    const c = v(e.g!);
    const at = slopesAt(law, e.v, c - v(e.b), c - v(e.a));
    for (const [k, x] of Object.entries(at)) out[`${key}.${k}`] = x;
  });
  return out;
}

/**
 * where a run begins: the state and the guesses of a time kernel.
 * With `volts`, one per node, the circuit starts at these voltages,
 * with the current amps(i) in the coil that is part i. Without
 * them nothing is charged
 */
export function startOf(
  parts: Part[],
  volts?: ArrayLike<number>,
  amps: (i: number) => number = () => 0
): { state: number[]; guess: number[] } {
  const state: number[] = [];
  const guess: number[] = [];
  const at = (a: number, b: number) =>
    volts ? (a && volts[a]) - (b && volts[b]) : 0;
  // no junction starts so far up that its current overflows
  const junction = (v: number, n: number) => Math.min(v, 1.2 * n);
  parts.forEach((e, i) => {
    const v = at(e.a, e.b);
    if (e.kind === 'C') state.push(volts ? v : (e.v0 ?? 0), 0);
    if (e.kind === 'L') state.push(0, volts ? amps(i) : (e.i0 ?? 0));
    if (e.kind === 'D') guess.push(junction(v, e.v.n));
    if (e.kind === 'A')
      guess.push(at(e.p!, e.m!), junction(at(e.c!, e.b), e.v.n));
    const law = lawOf(e);
    if (law)
      for (const end of [e.b, e.a]) {
        const x = (e.v.p ? -1 : 1) * at(e.g!, end);
        guess.push(law.steps === 'full' ? x : junction(x, 1));
      }
    if (e.rails) {
      const [lo, hi] = e.rails;
      const o = Math.max(lo + 1e-6, Math.min(hi - 1e-6, v));
      guess.push(volts ? o : (e.start ?? (lo + hi) / 2));
      if (e.lag) state.push(guess.at(-1)!);
    }
  });
  return { state, guess };
}

export interface SimOptions {
  fs: number;
  n: number;
  over?: number;
  method?: 'trap' | 'be';
  /**
   * one [state, guess] per copy, when the run does not start from
   * rest
   */
  from?: { state?: ArrayLike<number>; guess?: ArrayLike<number> }[];
}

/**
 * run every copy; signals[key](t) are shared. Returns
 * out[copy][probe] and the mean number of tries per step
 */
export function simulate(
  e: Engine,
  knobs: Record<string, number>[],
  signals: Record<string, (t: number) => number>,
  o: SimOptions
): { out: Float64Array[][]; tries: number } {
  const {
    k,
    low: { layout },
  } = e;
  const over = o.over ?? 1;
  const rate = o.fs * over;
  const copies = knobs.length;
  const total = o.n * over;
  const lanes = layout.lanes;
  e.reset();
  knobs.forEach((q, j) => {
    e.set({ ...q, fs: rate, q: 1 }, j);
    const f = o.from?.[j];
    if (f?.state)
      for (let i = 0; i < k.shape.state.length; i++)
        e.state[i * lanes + j] = f.state[i];
    if (f?.guess)
      for (let i = 0; i < k.shape.guess.length; i++)
        e.guess[i * lanes + j] = f.guess[i];
  });
  const out = knobs.map(() =>
    k.shape.outputs.map(() => new Float64Array(o.n))
  );
  const ins = k.shape.inputs.map(
    (key, i) => [signals[key], e.input(i)] as const
  );
  const outs = k.shape.outputs.map((_, i) => e.output(i));
  let tries = 0;
  for (let at = 0; at < total;) {
    // the first step is backward Euler, alone
    const n = at === 0 ? 1 : Math.min(layout.block, total - at);
    for (const [f, buf] of ins)
      for (let i = 0; i < n; i++) buf[i] = f((at + i) / rate);
    tries += e.run(n);
    for (
      let i = (over - 1 - (at % over) + over) % over;
      i < n;
      i += over
    )
      for (let c = 0; c < copies; c++)
        for (let p = 0; p < outs.length; p++)
          out[c][p][(at + i - over + 1) / over] =
            outs[p][i * lanes + c];
    if (at === 0 && o.method !== 'be')
      for (let j = 0; j < lanes; j++) e.set({ q: 2 }, j);
    at += n;
  }
  return { out, tries: tries / total };
}

/**
 * H(s) at each point, for each copy: out[copy][probe] = [re, im]
 * arrays
 */
export function respond(
  e: Engine,
  knobs: Record<string, number>[],
  s: { re: ArrayLike<number>; im: ArrayLike<number> }
): Float64Array[][] {
  const {
    k,
    low: { layout },
  } = e;
  const N = s.im.length;
  const copies = layout.pack === 'copies' ? layout.lanes : 1;
  e.reset();
  knobs.forEach((q, j) => e.set(q, j));
  const out = knobs.map(() =>
    k.shape.outputs.map(() => new Float64Array(N))
  );
  for (let at = 0; at < N; at += layout.block) {
    const n = Math.min(layout.block, N - at);
    for (let i = 0; i < n; i++) {
      e.input(0)[i] = s.re[at + i];
      e.input(1)[i] = s.im[at + i];
    }
    e.run(n);
    knobs.forEach((_, c) =>
      k.shape.outputs.forEach((_o, p) => {
        const v = e.output(p);
        for (let i = 0; i < n; i++)
          out[c][p][at + i] = v[i * copies + c];
      })
    );
  }
  return out;
}
