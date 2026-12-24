// ota.ts — a transconductance amplifier such as half of an LM13700.
//
// It has five ends, and the laws of laws/ are for parts with three.
// So its two currents and their slopes are written down here, for
// the front end on symbols and for slopesOf on numbers.

import { NUMBERS } from './laws/arith.ts';
import type { Arith } from './laws/arith.ts';
import { VT } from './net.ts';

/**
 * a transconductance amplifier at the guess: x across its inputs,
 * c from the control input to the supply. The control current is
 * that of a diode { Is, n }, and tanh(x / 2VT) of it leaves at the
 * output. Returns the control current, the output current, and
 * their slopes: gc and go with c, gm with x
 */
export function ota<N>(
  s: Arith<N>,
  { Is, n }: { Is: number; n: number },
  x: N,
  c: N,
  nm = ''
) {
  const vt = n * VT;
  const e = s.name(
    s.mul(s.k(Is), s.op('exp', s.mul(c, s.k(1 / vt)))),
    `e_${nm}`
  );
  const gc = s.name(
    s.add(s.mul(e, s.k(1 / vt)), s.k(1e-12)),
    `gc_${nm}`
  );
  const ic = s.name(s.sub(e, s.k(Is)), `ic_${nm}`);
  // tanh by its distance to ±1, so that nothing overflows
  const E = s.name(
    s.op('exp', s.mul(s.op('abs', x), s.k(-1 / VT))),
    `far_${nm}`
  );
  const r = s.inv(s.add(s.k(1), E));
  const t0 = s.mul(s.sub(s.k(1), E), r);
  const t = s.name(
    s.op('select', s.op('lt', x, s.k(0)), s.neg(t0), t0),
    `t_${nm}`
  );
  const gm = s.name(
    s.mul(s.mul(ic, s.k(2 / VT)), s.mul(E, s.mul(r, r))),
    `gm_${nm}`
  );
  return {
    ic, gc, gm,
    io: s.name(s.mul(ic, t), `io_${nm}`),
    go: s.name(s.mul(gc, t), `go_${nm}`),
  };
}

export const otaAt = (
  v: { Is: number; n: number },
  x: number,
  c: number
) => ota(NUMBERS, v, x, c);

/**
 * where a pivot is tried: the voltage across the inputs, and that
 * from the control input to the supply
 */
export const OTA_TRIALS: [number, number][] = [
  [0, 0], [0, 1.2], [0.02, 1.25], [-0.05, 1.1], [0.1, 1.3],
  [-0.3, 1.2], [2, 1.15], [0.01, 0.9], [-0.02, 1.35], [0, 0.6],
  [0.05, -0.5], [-5, 1.25],
];
