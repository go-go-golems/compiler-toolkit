// kernel.ts — a kernel: a CK function and what its roots mean. Both
// front ends (netlist.ts, front.ts) produce one.

import { CK } from './ir.ts';
import type { V } from './ir.ts';

export interface Knob {
  key: string;
  value: number;
  lo?: number;
  hi?: number;
  label?: string;
}

/**
 * the roots of a kernel, in the order the `out` terminator lists
 * them
 */
export interface Shape {
  /**
   * 'time' steps through samples; 'plane' maps a complex frequency
   * s to complex outputs
   */
  kind: 'time' | 'plane';
  knobs: Knob[];
  inputs: string[];
  /** initial values of the state */
  state: number[];
  stateNames: string[];
  /** where Newton's method starts; none for a linear kernel */
  guess: number[];
  outputs: string[];
}

export interface Kernel {
  name: string;
  mod: any;
  fn: string;
  shape: Shape;
}

/** slices of the terminator's arguments */
export interface Roots {
  done: V | null;
  guess: V[];
  state: V[];
  out: V[];
}

export function rootsOf(k: Kernel): Roots {
  const args = k.mod.fn(k.fn).entry.terminator.args as V[];
  const { guess, state } = k.shape;
  let at = 0;
  const done = guess.length ? args[at++] : null;
  const g = args.slice(at, (at += guess.length));
  const s = args.slice(at, (at += state.length));
  return { done, guess: g, state: s, out: args.slice(at) };
}

/** make a kernel from a function that builds its roots */
export function buildKernel(
  name: string,
  shape: Shape,
  body: (b: any) => Roots
): Kernel {
  const mod = CK.module();
  const fn = `k_${name}`;
  mod.fn(fn, [], (b: any) => {
    const r = body(b);
    b.out(
      ...(r.done ? [r.done] : []),
      ...r.guess,
      ...r.state,
      ...r.out
    );
  });
  return { name, mod, fn, shape };
}
