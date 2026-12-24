export default `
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
}

device J "JFET" (drain, source, gate) {
  param Idss "current at 0 V"
  param Vp   "pinch-off voltage"
  param la   "slope with the drain voltage"
  param Is   "gate leakage"

  half(v)     = pos(v - Vp)^2          # zero below pinch-off
  junction(v) = Is * (exp(v / VT) - 1)

  I(drain, source) = Idss / Vp^2 * (half(V(gate, source)) - half(V(gate, drain)))
                   * (1 + la * abs(V(drain, source)))
  I(gate, source)  = junction(V(gate, source))
  I(gate, drain)   = junction(V(gate, drain))
}

device T "triode" (plate, cathode, grid) {
  param mu  "amplification"
  param ex  "exponent"
  param kg  "size of the current"
  param kp  "softness of the cutoff"
  param kvb "knee of the plate"
  param rgi "resistance of the grid"

  v  = pos(V(plate, cathode))
  e  = v / kp * softplus(kp * (1 / mu + V(grid, cathode) / sqrt(kvb + v^2)))
  on = VT * log(VT / (1e-9 * rgi))

  I(plate, cathode) = 2 / kg * e^ex
  I(grid, cathode)  = VT / rgi * softplus((V(grid, cathode) - on) / VT)
}

device P "pentode" (plate, cathode, grid) {
  param mu  "amplification of the screen"
  param ex  "exponent"
  param kg  "size of the current"
  param kp  "softness of the cutoff"
  param kvb "knee of the plate"
  param rgi "resistance of the grid"
  param vs  "voltage of the screen"

  e    = vs / kp * softplus(kp * (1 / mu + V(grid, cathode) / vs))
  knee = pi / 2 * level(2 / pi * pos(V(plate, cathode)) / kvb)
  on   = VT * log(VT / (1e-9 * rgi))

  I(plate, cathode) = 2 / kg * e^ex * knee
  I(grid, cathode)  = VT / rgi * softplus((V(grid, cathode) - on) / VT)
}
`;
