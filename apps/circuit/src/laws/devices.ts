// devices.ts — the laws of the devices that every netlist can use:
// Ebers and Moll's transistor with the Early effect, the square law
// of a JFET, Koren's triode, and his pentode.
//
// These are the only descriptions of the four. With `p` a Q or a J
// is the same device with every voltage and current turned around;
// netlist.ts does that, and no law knows of it.

import { check } from './check.ts';
import { infix } from './infix.ts';
import type { Law } from './law.ts';
import type { Part } from '../net.ts';

const TEXT = `
device Q "transistor" (collector, emitter, base) {
  param Is "saturation current"
  param bf "current gain"
  param br "current gain, turned around"
  param va "Early voltage"

  f = Is * exp(V(base, emitter) / VT)
  r = Is * exp(V(base, collector) / VT)

  I(collector, emitter) = (f - r) * (1 - V(base, collector) / va)
  I(base, emitter)      = (f - Is) / bf
  I(base, collector)    = (r - Is) / br

  # at rest, hard on, hard off, and turned around
  trials (0, 0), (0.62, -4), (0.65, -1), (0.6, -8), (0.68, 0.5),
    (0.7, 0.66), (0.3, -9), (-0.5, -9), (-3, -12), (0.2, -4),
    (0.55, 0.1), (0.64, -20)
}

device J "JFET" (drain, source, gate) {
  param Idss "current at 0 V"
  param Vp   "pinch-off voltage"
  param la   "slope with the drain voltage"
  param Is   "gate leakage"

  half(v)     = pos(v - Vp)^2     # zero below pinch-off
  junction(v) = Is * (exp(v / VT) - 1)

  I(drain, source) = Idss / Vp^2
                   * (half(V(gate, source)) - half(V(gate, drain)))
                   * (1 + la * abs(V(drain, source)))
  I(gate, source)  = junction(V(gate, source))
  I(gate, drain)   = junction(V(gate, drain))

  trials (0, 0), (-0.7, -5), (-0.4, -8), (-1.2, -6), (0, -0.1),
    (-0.5, -0.6), (-4, -9), (-2, -2), (0.4, -3), (-0.9, -12),
    (-0.2, 0.3), (-0.6, -20)
}

device T "triode" (plate, cathode, grid) {
  param mu  "amplification"
  param ex  "exponent"
  param kg  "size of the current"
  param kp  "softness of the cutoff"
  param kvb "knee of the plate"
  param rgi "resistance of the grid"

  # nothing flows with the plate below the cathode
  vp = pos(V(plate, cathode))
  e  = vp / kp
     * softplus(kp * (1 / mu + V(grid, cathode) / sqrt(kvb + vp^2)))
  # the grid conducts like a diode behind a resistor
  on = VT * log(VT / (1e-9 * rgi))

  I(plate, cathode) = 2 / kg * e^ex
  I(grid, cathode)  = VT / rgi * softplus((V(grid, cathode) - on) / VT)

  trials (0, 0), (-1.5, -200), (-1, -150), (-2, -260), (-0.5, -90),
    (0.3, -60), (-4, -300), (-20, -310), (1, -40), (-1.2, -180),
    (-3, -240), (0, -120)
  steps plate
}

device P "pentode" (plate, cathode, grid) {
  param mu  "amplification of the screen"
  param ex  "exponent"
  param kg  "size of the current"
  param kp  "softness of the cutoff"
  param kvb "knee of the plate"
  param rgi "resistance of the grid"
  param vs  "voltage of the screen"

  # the screen pulls, and its current is left out
  e = vs / kp * softplus(kp * (1 / mu + V(grid, cathode) / vs))
  # the plate only collects: a knee, then almost level. Koren writes
  # an arctangent; this has the same slope at 0 V and the same height
  knee = pi / 2 * level(2 / pi / kvb * pos(V(plate, cathode)))
  on   = VT * log(VT / (1e-9 * rgi))

  I(plate, cathode) = 2 / kg * e^ex * knee
  I(grid, cathode)  = VT / rgi * softplus((V(grid, cathode) - on) / VT)

  trials (0, 0), (-40, -400), (-30, -200), (-50, -450), (-20, -100),
    (-10, -40), (-70, -700), (-90, -500), (0.4, -60), (-35, -330),
    (-60, -420), (-5, -300)
  steps plate
}
`;

/** the devices that every netlist can use, by kind */
export const LAWS: Record<string, Law> = Object.fromEntries(
  infix(TEXT).map((d) => [d.kind, check(d)])
);

/** the law a part follows: its own, or that of its kind */
export const lawOf = (e: Part): Law | undefined =>
  e.law ?? (Object.hasOwn(LAWS, e.kind) ? LAWS[e.kind] : undefined);
