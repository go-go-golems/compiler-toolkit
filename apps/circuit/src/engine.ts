// engine.ts — the part of the compiler a page needs to run kernels
// it already has: no toolkit, no passes, 14 KB.
export { Engine, hasSimd } from './host.ts';
export type { Compiled } from './host.ts';
export {
  knobsOf, respond, simulate, slopesOf, startOf,
} from './run.ts';
export { VT, isSignal, keyOf, portable, structure } from './net.ts';
