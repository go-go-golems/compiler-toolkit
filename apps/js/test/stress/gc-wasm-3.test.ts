// gc-wasm-3.test.ts — share 3 of the whole programs under the collector's stress mode on WebAssembly (gc-helpers.ts)
import { gcTests } from './gc-helpers.ts';

gcTests('wasm', 3);
