// 60-inputs.ts — what dependents read of a workspace, beyond the default (all of it but its tests and documents), and
// the engines whose suites run only when asked for.

import type { GateConfig } from '@go-go-golems/ctk-gate';

export default (g: GateConfig) => {
  // the corpora's runners are not part of the compiler its dependents import
  g.inputRule('apps/c', ['!corpus/**']);
  // the benchmark results and the P4 firmware are apps/wasm's own (its sources import p4/host, the board's host side)
  g.inputRule('apps/wasm', ['!bench/results/**', '!p4/firmware/**']);
  // native only by default (the user, 2026-12-07: "skip the rv32 emulator and interpreter unless explicitly requested",
  // "native only by default"): a suite on the interpreter or the RV32 emulator runs only with `--engines
  // interp,rv32emu` or by its exact name in `--suites`. Their runs are the slow ones (the real-world ladder's took 35
  // minutes of a full run; its native runs take about three). What that costs: the interpreter is where C's facts are
  // checked (a program with undefined behaviour stops with a UBError), and the emulator runs RV32 code before it reaches
  // the ESP32-P4. Ask for them when a change touches those: mid's facts or interpreter, RV32 lowering, or a release.
  g.onRequest(['interp', 'rv32emu']);
};
