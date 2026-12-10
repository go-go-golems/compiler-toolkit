// generic-programs-wasm.test.ts — the numbers-only corpus programs with every function but the top level compiled to
// WebAssembly (generic.ts)
import { programsTest } from './generic.ts';

programsTest('wasm', false);
